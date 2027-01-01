import {fakeKindWindow, fakePct, clampPct} from '../fake.js';
import {targetedCodec} from '../snapshot-cache.js';
import {SchemaError, isFiniteNumber, decodeJson, SESSION_MS, keyTarget} from '../parse-common.js';
import {keyFingerprint} from '../../key-fingerprint.js';
import {mappingKey} from './mapping.js';
import {clean, typeName, lookup, readNumber, scaled, readScaled, readTimestamp} from './values.js';

export {SchemaError};

export const ICON = '󰒓';
export const VENDOR_SHORT = 'cst';

function projectMetric(body, spec, now) {
    let pct;
    let amount = null;
    if (spec.percent) {
        pct = clampPct(readScaled(body, spec.percent, spec.scale));
    } else {
        const used = readNumber(body, spec.used);
        const limit = readNumber(body, spec.limit);
        if (limit <= 0)
            throw new SchemaError(`custom: ${spec.limit} must be greater than zero`);
        // From the numbers as sent: 0.09 / 0.4 is 22.4999, 9 / 40 is 22.5.
        pct = clampPct((used / limit) * 100);
        amount = {
            used: scaled(used, spec.used, spec.scale),
            limit: scaled(limit, spec.limit, spec.scale),
            currency: spec.currency ?? null,
        };
    }

    let resetsAt = null;
    if (spec.resetsAt) {
        resetsAt = readTimestamp(body, spec.resetsAt);
    } else if (spec.resetsAfterSeconds) {
        const secs = readNumber(body, spec.resetsAfterSeconds);
        if (secs < 0)
            throw new SchemaError(`custom: ${spec.resetsAfterSeconds} cannot be negative`);
        resetsAt = new Date(now.getTime() + secs * 1000);
    }

    return {
        label: clean(spec.label),
        pct,
        amount,
        resetsAt,
        windowMs: Number.isInteger(spec.windowSecs) ? spec.windowSecs * 1000 : null,
    };
}

function projectText(body, spec) {
    // A currency or a scale makes the row a number; any other row shows what it finds.
    const numeric = spec.currency || typeof spec.scale === 'number';
    const v = numeric ? readScaled(body, spec.value, spec.scale) : lookup(body, spec.value);
    let value;
    if (!numeric && Number.isInteger(v))
        value = String(v);      // an account number or a year, not an amount
    else if (isFiniteNumber(v))
        value = v;      // worded by the section: a snapshot holds no formatted text
    else if (typeof v === 'string')
        value = clean(v);
    else if (typeof v === 'boolean')
        value = String(v);
    else
        throw new SchemaError(`custom: ${spec.value} is ${typeName(v)}, expected a string, number, or boolean`);
    return {label: clean(spec.label), value, currency: spec.currency ?? null};
}

// A pointer that does not resolve, or resolves to the wrong type, fails the
// whole projection so the fetch falls back to the stale cache.
export function parseUsage(bytesOrText, mapping, now = new Date()) {
    const body = decodeJson(bytesOrText, 'custom response');

    let plan = null;
    if (mapping.planPath) {
        const v = lookup(body, mapping.planPath);
        if (typeof v !== 'string')
            throw new SchemaError(`custom: ${mapping.planPath} is ${typeName(v)}, expected a string`);
        plan = clean(v);
    } else if (typeof mapping.plan === 'string' && mapping.plan !== '') {
        plan = clean(mapping.plan);
    }

    return {
        plan,
        mapping: mappingKey(mapping),
        metrics: (mapping.metrics ?? []).map(m => projectMetric(body, m, now)),
        texts: (mapping.texts ?? []).map(t => projectText(body, t)),
    };
}

// Dev-only synthetic snapshot at a fixed percentage (AI_USAGEBAR_FAKE_PCT; the
// 5h metric follows its _SESSION override, the money one _CREDITS): one paced
// 5h metric, one money metric and one text, like a typical mapping. The
// adapter adds the configured name, as main.js does for a real fetch.
export function fakeSnapshot(pctVal, now = new Date()) {
    const {utilizationPct: pct, resetsAt, windowMs} = fakeKindWindow(pctVal, 'session', SESSION_MS, now);
    const budget = clampPct(fakePct(pctVal, 'credits'));
    return {
        plan: 'Custom (fake)',
        metrics: [
            {label: 'Requests', pct, amount: null, resetsAt, windowMs},
            {label: 'Budget', pct: budget, amount: {used: budget / 2, limit: 50, currency: 'USD'}, resetsAt: null, windowMs: null},
        ],
        texts: [{label: 'Tier', value: 'fake', currency: null}],
    };
}

// Bound to the account (and endpoint) it was fetched for.
export const CACHE_VERSION = 6;

// The URL may carry a token, so only its fingerprint is stored.
export function targetKey(url, apiKey) {
    return keyTarget(`url:${keyFingerprint(String(url ?? '').trim())}`, apiKey ?? '');
}

export const codec = targetedCodec(CACHE_VERSION);
