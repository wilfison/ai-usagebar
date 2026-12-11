import system from 'system';

import {
    parseUsage, placeholders, peakUsage, formatNumber, SchemaError,
    shortCode, notifyRows, codec, fakeSnapshot, CACHE_VERSION,
} from '../../../../lib/vendors/custom/parser.js';
import {validateMapping} from '../../../../lib/vendors/custom/mapping.js';
import {amountText} from '../../../../lib/vendors/custom/section.js';
import {customAdapter} from '../../../../lib/vendors/custom/adapter.js';
import {Severity} from '../../../../lib/severity.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../../../_assert.js';
import {renderCtx} from '../../../../lib/vendors/section-common.js';

const NOW = new Date('2026-06-05T12:00:00Z');

const BODY = JSON.stringify({
    account: {tier: 'Team'},
    usage: {used: 12, limit: 100, pct: '42.6', reset_ms: 1_780_000_000_000, reset_s: '1780000000',
        reset_iso: '2026-06-06T00:00:00Z', left: 3600},
    status: {ok: true, region: 'eu', count: 7, ratio: 0.125},
});

function parse(mapping, body = BODY) {
    return parseUsage(body, mapping, NOW);
}

function schemaError(fn) {
    try {
        fn();
    } catch (e) {
        return e instanceof SchemaError ? e.message : `wrong error: ${e}`;
    }
    return null;
}

const metric = (extra) => ({metrics: [Object.assign({label: 'Requests'}, extra)]});

describe('parseUsage: metrics', () => {
    it('used + limit → rounded, clamped percent, keeping the raw amount', () => {
        const m = parse(metric({used: '/usage/used', limit: '/usage/limit'})).metrics[0];
        assertEqual(m.pct, 12);
        assertDeepEqual(m.amount, {used: 12, limit: 100, currency: null});
        assertEqual(parse(metric({used: '/a', limit: '/b'}), '{"a":2,"b":3}').metrics[0].pct, 67);
        assertEqual(parse(metric({used: '/a', limit: '/b'}), '{"a":250,"b":100}').metrics[0].pct, 100);
    });

    it('a limit of 0 or less is a SchemaError', () => {
        assertEqual(schemaError(() => parse(metric({used: '/a', limit: '/b'}), '{"a":1,"b":0}')) !== null, true);
        assertEqual(schemaError(() => parse(metric({used: '/a', limit: '/b'}), '{"a":1,"b":-5}')) !== null, true);
    });

    it('percent alone is used directly (numeric strings accepted), with no amount', () => {
        const m = parse(metric({percent: '/usage/pct'})).metrics[0];
        assertEqual(m.pct, 43);
        assertEqual(m.amount, null);
    });

    it('rejects number-like strings that are not plain numbers', () => {
        for (const bad of ['"1,234"', '"inf"', '"0x10"', '""'])
            assertEqual(schemaError(() => parse(metric({percent: '/p'}), `{"p":${bad}}`)) !== null, true);
    });

    it('resetsAt accepts epoch ms, epoch s (number or string) and RFC 3339', () => {
        assertEqual(parse(metric({percent: '/usage/pct', resetsAt: '/usage/reset_ms'})).metrics[0].resetsAt.getTime(), 1_780_000_000_000);
        assertEqual(parse(metric({percent: '/usage/pct', resetsAt: '/usage/reset_s'})).metrics[0].resetsAt.getTime(), 1_780_000_000_000);
        assertEqual(parse(metric({percent: '/usage/pct', resetsAt: '/usage/reset_iso'})).metrics[0].resetsAt.toISOString(),
            '2026-06-06T00:00:00.000Z');
    });

    it('a negative or unreadable timestamp is a SchemaError', () => {
        assertEqual(schemaError(() => parse(metric({percent: '/p', resetsAt: '/r'}), '{"p":1,"r":-1}')) !== null, true);
        assertEqual(schemaError(() => parse(metric({percent: '/p', resetsAt: '/r'}), '{"p":1,"r":"tomorrow"}')) !== null, true);
        assertEqual(schemaError(() => parse(metric({percent: '/p', resetsAt: '/r'}), '{"p":1,"r":true}')) !== null, true);
    });

    it('resetsAfterSeconds is relative to now', () => {
        const m = parse(metric({percent: '/usage/pct', resetsAfterSeconds: '/usage/left'})).metrics[0];
        assertEqual(m.resetsAt.getTime(), NOW.getTime() + 3600 * 1000);
    });

    it('when both resolve, resetsAt wins', () => {
        const m = parse(metric({percent: '/usage/pct', resetsAt: '/usage/reset_ms', resetsAfterSeconds: '/usage/left'})).metrics[0];
        assertEqual(m.resetsAt.getTime(), 1_780_000_000_000);
    });

    it('windowSecs becomes windowMs; absent is null', () => {
        assertEqual(parse(metric({percent: '/usage/pct', windowSecs: 3600})).metrics[0].windowMs, 3_600_000);
        assertEqual(parse(metric({percent: '/usage/pct'})).metrics[0].windowMs, null);
    });

    it('a pointer that does not resolve fails the whole projection', () => {
        const msg = schemaError(() => parse(metric({used: '/usage/used', limit: '/usage/nope'})));
        assertEqual(msg.includes('/usage/nope'), true);
    });

    it('a wrong type is a SchemaError', () => {
        assertEqual(schemaError(() => parse(metric({percent: '/usage'}))) !== null, true);
        assertEqual(schemaError(() => parse(metric({percent: '/status/ok'}))) !== null, true);
    });
});

describe('parseUsage: plan and texts', () => {
    it('planPath wins over plan', () => {
        assertEqual(parse({plan: 'Static', planPath: '/account/tier', texts: [{label: 'x', value: '/status/region'}]}).plan, 'Team');
        assertEqual(parse({plan: 'Static', texts: [{label: 'x', value: '/status/region'}]}).plan, 'Static');
        assertEqual(parse({texts: [{label: 'x', value: '/status/region'}]}).plan, null);
    });

    it('texts accept strings, numbers and booleans', () => {
        const s = parse({texts: [
            {label: 'Region', value: '/status/region'},
            {label: 'Count', value: '/status/count'},
            {label: 'Ratio', value: '/status/ratio'},
            {label: 'OK', value: '/status/ok'},
        ]});
        assertDeepEqual(s.texts.map(t => t.value), ['eu', '7', '0.13', 'true']);
    });

    it('a text of another type is a SchemaError', () =>
        assertEqual(schemaError(() => parse({texts: [{label: 'x', value: '/usage'}]})) !== null, true));

    it('sanitizes and caps every string at 200 characters', () => {
        const body = JSON.stringify({name: `ev‮il\u0007${'x'.repeat(300)}`, plan: 'Pro‏'});
        const s = parse({planPath: '/plan', texts: [{label: 'Name', value: '/name'}]}, body);
        assertEqual(s.plan, 'Pro');
        assertEqual(s.texts[0].value.startsWith('evil'), true);
        assertEqual(Array.from(s.texts[0].value).length, 200);
    });

    it('an unparseable body is a SchemaError', () =>
        assertEqual(schemaError(() => parse(metric({percent: '/p'}), 'not json')) !== null, true));
});

describe('placeholders / peak / severity', () => {
    const s = parse({planPath: '/account/tier', metrics: [
        {label: 'A', used: '/usage/used', limit: '/usage/limit', resetsAfterSeconds: '/usage/left'},
        {label: 'B', percent: '/usage/pct'},
        {label: 'C', percent: '/status/count'},
    ]});

    it('indexes every metric and aliases the first two', () => {
        const m = placeholders(s, renderCtx({now: NOW}));
        assertEqual(m.get('custom_plan'), 'Team');
        assertEqual(m.get('custom_0_pct'), '12');
        assertEqual(m.get('custom_1_pct'), '43');
        assertEqual(m.get('custom_2_pct'), '7');
        assertEqual(m.get('custom_0_reset'), '1h 00m');
        assertEqual(m.get('session_pct'), '12');
        assertEqual(m.get('weekly_pct'), '43');
    });

    it('session_elapsed/weekly_elapsed: 0 without a window to pace against', () => {
        const m = placeholders(s, renderCtx({now: NOW}));
        assertEqual(m.get('session_elapsed'), '0');
        assertEqual(m.get('weekly_elapsed'), '0');
    });

    it('session_elapsed follows a paced first metric', () => {
        const paced = parse({metrics: [
            {label: 'A', used: '/usage/used', limit: '/usage/limit', resetsAfterSeconds: '/usage/left', windowSecs: 7200},
        ]});
        const m = placeholders(paced, renderCtx({now: NOW}));
        assertEqual(m.get('session_elapsed'), '50');
        assertEqual(m.get('session_pace').length > 0, true);
        // One metric: the weekly alias reads blank, never a literal token.
        for (const suffix of ['pct', 'reset', 'elapsed', 'pace'])
            assertEqual(m.get(`weekly_${suffix}`), '', suffix);
    });

    it('session_pace/weekly_pace are blank without a window to pace against', () => {
        const m = placeholders(s, renderCtx({now: NOW}));
        assertEqual(m.get('session_pace'), '');
        assertEqual(m.get('weekly_pace'), '');
    });

    it('peak and severity follow the highest metric', () => {
        assertEqual(peakUsage(s).percent, 43);
        assertEqual(customAdapter.severity(s), Severity.LOW);
        assertEqual(peakUsage({metrics: []}).percent, null);
    });
});

describe('formatNumber', () => {
    it('integers verbatim, fractions to at most 2 places', () => {
        assertEqual(formatNumber(100), '100');
        assertEqual(formatNumber(2.5), '2.5');
        assertEqual(formatNumber(1 / 3), '0.33');
        assertEqual(formatNumber(2.0), '2');
    });
});

describe('shortCode', () => {
    it('first three ASCII letters, upper-cased', () => assertEqual(shortCode('My Tool'), 'MYT'));
    it('folds accents and skips punctuation and digits', () => {
        assertEqual(shortCode('Café-Pro'), 'CAF');
        assertEqual(shortCode('9 Ö.k!y'), 'OKY');
    });
    it('keeps what there is when shorter', () => assertEqual(shortCode('AI'), 'AI'));
    it('falls back to CST', () => {
        assertEqual(shortCode('42 !!'), 'CST');
        assertEqual(shortCode(''), 'CST');
        assertEqual(shortCode(undefined), 'CST');
    });
});

describe('notifyRows / cache / vendor_short', () => {
    const s = {...parse({metrics: [{label: 'A', percent: '/usage/pct'}]}), name: 'My Tool'};

    it('one notify row per metric', () => {
        assertDeepEqual(notifyRows(s, renderCtx()), [{key: 'metric:A', label: 'A', percent: 43, resetsAt: null}]);
    });

    it('round-trips through the cache', () => {
        assertDeepEqual(codec.decode(codec.encode(s)), s);
    });

    it('{vendor_short} comes from the name', () => {
        assertEqual(placeholders(s, renderCtx({now: NOW})).get('vendor_short'), 'myt');
        assertEqual(placeholders({...s, name: undefined}, renderCtx({now: NOW})).get('vendor_short'), 'cst');
    });
});

describe('currency', () => {
    const body = JSON.stringify({spend: {used: 12.5, limit: '60'}, wallet: 7, name: 'x'});
    const now = new Date('2026-10-01T00:00:00Z');
    const metric = extra => ({label: 'Spend', used: '/spend/used', limit: '/spend/limit', ...extra});

    const text = extra => amountText(parseUsage(body, {metrics: [metric(extra)]}, now).metrics[0].amount);

    it('formats used and limit as money', () => assertEqual(text({currency: 'USD'}), '$12.50 of $60.00'));
    it('uses the currency\'s own symbol, or the code after an unknown one', () => {
        assertEqual(text({currency: 'EUR'}), '€12.50 of €60.00');
        assertEqual(text({currency: 'CHF'}), '12.50 CHF of 60.00 CHF');
    });
    it('without currency the bare numbers stay', () => assertEqual(text({}), '12.5 of 60'));
    it('the "of" is translated', () =>
        assertEqual(amountText({used: 1, limit: 2, currency: null}, s => s.replace('of', 'de')), '1 de 2'));
    it('a cache from before the raw amount is refused', () => {
        assertEqual(CACHE_VERSION, 4);
        let threw = false;
        try {
            codec.decode(JSON.stringify({cacheVersion: 1, snapshot: {metrics: [], texts: []}}));
        } catch (_) {
            threw = true;
        }
        assertEqual(threw, true);
    });
    it('a text with currency is money', () =>
        assertEqual(parseUsage(body, {texts: [{label: 'Wallet', value: '/wallet', currency: 'USD'}]}, now).texts[0].value, '$7.00'));
    it('a text with currency must be numeric', () => {
        let threw = false;
        try {
            parseUsage(body, {texts: [{label: 'Name', value: '/name', currency: 'USD'}]}, now);
        } catch (e) {
            threw = e.name === 'SchemaError';
        }
        assertEqual(threw, true);
    });
    it('validateMapping rejects a malformed code, naming the item', () => {
        for (const bad of ['usd', 'US', 'USDT', 5, ''])
            assertEqual(validateMapping({metrics: [metric({currency: bad})]}).some(e => e.startsWith('metrics[0].currency')), true, String(bad));
        assertEqual(validateMapping({texts: [{label: 'W', value: '/w', currency: 'eur'}]}).some(e => e.startsWith('texts[0].currency')), true);
    });
    it('validateMapping rejects currency on a percent metric', () =>
        assertEqual(validateMapping({metrics: [{label: 'P', percent: '/p', currency: 'USD'}]}).some(e => e.includes('currency cannot be combined with percent')), true));
    it('a valid currency passes validation', () => {
        assertDeepEqual(validateMapping({metrics: [metric({currency: 'USD'})], texts: [{label: 'W', value: '/w', currency: 'BRL'}]}), []);
    });
});

describe('fakeSnapshot', () => {
    const s = fakeSnapshot(84.4, NOW);
    it('both metrics at the rounded percentage', () => assertDeepEqual(s.metrics.map(m => m.pct), [84, 84]));
    it('the same shape as a parsed metric (no amount on the paced one, no name)', () => {
        assertEqual(s.metrics[0].amount, null);
        assertDeepEqual(s.metrics[1].amount, {used: s.metrics[1].pct / 2, limit: 50, currency: 'USD'});
        assertEqual('name' in s, false);
    });
    it('a non-numeric percentage reads as 0', () => assertEqual(fakeSnapshot('x', NOW).metrics[0].pct, 0));
    it('a paced 5h window on the first metric', () => {
        assertEqual(s.metrics[0].windowMs, 5 * 3600_000);
        assertEqual(s.metrics[0].resetsAt.getTime() - NOW.getTime(), 5 * 3600_000);
    });
    it('round-trips through the cache', () =>
        assertDeepEqual(codec.decode(codec.encode(s)).metrics.map(m => m.label), ['Requests', 'Budget']));
    it('feeds placeholders and severity', () => {
        assertEqual(placeholders(s, renderCtx({now: NOW})).get('session_pct'), '84');
        assertEqual(customAdapter.severity(fakeSnapshot(95, NOW)), Severity.CRITICAL);
    });
});

describe('fakeSnapshot: per-kind percentages', () => {
    it('Requests follows session, Budget credits', () => {
        const s = fakeSnapshot({base: 0, session: 70, credits: 40}, NOW);
        assertDeepEqual(s.metrics.map(m => m.pct), [70, 40]);
        assertEqual(s.metrics[1].amount.used, 20);
    });
});

describe('scale', () => {
    const body = JSON.stringify({used: 1250, limit: 5000, u: 9, l: 40, frac: 0.71, cents: 1250, flag: true, huge: 1e300, left: 3600});
    const amount = extra => parse({metrics: [{label: 'M', used: '/used', limit: '/limit', ...extra}]}, body).metrics[0];

    it('converts used and limit without moving the percentage', () => {
        const m = amount({scale: 0.01});
        assertEqual(m.pct, 25);
        assertEqual(amountText(m.amount), '12.5 of 50');
        assertEqual(amountText(amount({scale: 0.01, currency: 'USD'}).amount), '$12.50 of $50.00');
    });
    it('the percentage comes from the numbers as sent', () => {
        const m = parse({metrics: [{label: 'M', used: '/u', limit: '/l', scale: 0.01}]}, body).metrics[0];
        assertEqual(m.pct, 23);
        assertEqual(amountText(m.amount), '0.09 of 0.4');
    });
    it('turns a fraction into a percentage', () =>
        assertEqual(parse({metrics: [{label: 'P', percent: '/frac', scale: 100}]}, body).metrics[0].pct, 71));
    it('converts a text, as money or as a bare number', () => {
        const text = extra => parse({texts: [{label: 'T', value: '/cents', scale: 0.01, ...extra}]}, body).texts[0].value;
        assertEqual(text({currency: 'USD'}), '$12.50');
        assertEqual(text({}), '12.5');
    });
    it('a scaled text must be numeric', () =>
        assertEqual(schemaError(() => parse({texts: [{label: 'T', value: '/flag', scale: 2}]}, body)).includes('/flag is a boolean'), true));
    it('applies only to the row it is written on', () => {
        const s = parse({metrics: [
            {label: 'A', used: '/u', limit: '/l'},
            {label: 'B', used: '/u', limit: '/l', scale: 10},
        ]}, body);
        assertDeepEqual(s.metrics.map(m => amountText(m.amount)), ['9 of 40', '90 of 400']);
    });
    it('a result too large is a schema error naming the pointer', () =>
        assertEqual(schemaError(() => amount({used: '/huge', scale: 1e300})).includes('/huge is too large for its scale'), true));
    it('never touches the reset', () => {
        const m = amount({scale: 100, resetsAfterSeconds: '/left'});
        assertEqual(m.resetsAt.getTime(), NOW.getTime() + 3600 * 1000);
    });
    it('the snapshot records the scales it was read under', () => {
        assertEqual(amount({scale: 0.01}).pct, 25);
        assertEqual(parse({metrics: [{label: 'M', used: '/used', limit: '/limit', scale: 0.01}]}, body).scales, '[["M",0.01]]');
        assertEqual(parse({metrics: [{label: 'M', used: '/used', limit: '/limit'}]}, body).scales, null);
    });
});

system.exit(summary());
