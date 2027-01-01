import system from 'system';

import {
    substitute,
    vformat,
    localTimeHm,
    localTimeHms,
    localDateHm,
    setNumberLocale,
    formatMoney,
    formatDecimal,
    sanitizeUntrusted,
    checkedResetTitle,
    resetsAvailableText,
    redactSecret,
    withPaceArrow,
    panelLabel,
    PARTIAL_ECHO_NOTE,
    pluralEn,
} from '../../lib/format.js';
import {describe, it, assertEqual, summary} from '../_assert.js';

describe('substitute', () => {
    it('empty template', () => {
        assertEqual(substitute('', {a: '1'}), '');
    });

    it('no placeholders', () => {
        assertEqual(substitute('plain text', {}), 'plain text');
    });

    it('single substitution', () => {
        assertEqual(substitute('{name}', {name: 'cld'}), 'cld');
    });

    it('multiple substitutions', () => {
        assertEqual(substitute('{a}/{b}', {a: '1', b: '2'}), '1/2');
    });

    it('unknown placeholder passes through literal', () => {
        assertEqual(substitute('{unknown}', {}), '{unknown}');
    });

    it('single-pass: replacement containing {x} is not re-scanned', () => {
        assertEqual(substitute('{a}', {a: '{b}', b: 'X'}), '{b}');
    });

    it('unmatched left brace stays literal', () => {
        assertEqual(substitute('{a', {a: '1'}), '{a');
    });

    it('unmatched right brace stays literal', () => {
        assertEqual(substitute('a}', {a: '1'}), 'a}');
    });

    it('UTF-8 keys and values', () => {
        assertEqual(substitute('{ключ}', {'ключ': 'значение'}), 'значение');
    });

    it('Map input', () => {
        assertEqual(substitute('{a}', new Map([['a', '1']])), '1');
    });
});

describe('time formatting', () => {
    // Local-time anchor; relative offsets are computed off this.
    const anchor = new Date(2026, 5, 5, 14, 7, 3);

    it('localTimeHms zero-pads seconds', () => {
        assertEqual(localTimeHms(new Date(2026, 0, 1, 9, 5, 7)), '09:05:07');
    });

    it('localTimeHm zero-pads minutes', () => {
        assertEqual(localTimeHm(new Date(2026, 0, 1, 9, 5)), '09:05');
    });

    it('localTimeHm at anchor', () => {
        assertEqual(localTimeHm(anchor), '14:07');
    });
});

describe('formatMoney', () => {
    it('defaults to USD with two decimals', () => {
        assertEqual(formatMoney(5), '$5.00');
        assertEqual(formatMoney(12.345), '$12.35');
    });

    it('puts the sign ahead of the symbol', () => {
        assertEqual(formatMoney(-5.71), '-$5.71');
        assertEqual(formatMoney(-1.5, 'EUR'), '-€1.50');
        assertEqual(formatMoney(-12.3, 'XYZ'), '-XYZ\u00a012.30');
    });

    it('never renders -$0.00', () => {
        assertEqual(formatMoney(-0), '$0.00');
        assertEqual(formatMoney(-0.001), '$0.00');
        assertEqual(formatMoney(-0.004, 'BRL'), 'R$0.00');
    });

    it('writes each currency its own way', () => {
        assertEqual(formatMoney(3.5, 'USD'), '$3.50');
        assertEqual(formatMoney(3.5, 'EUR'), '€3.50');
        assertEqual(formatMoney(3.5, 'GBP'), '£3.50');
        assertEqual(formatMoney(141.57, 'BRL'), 'R$141.57');
        assertEqual(formatMoney(1200, 'JPY'), '¥1,200');
        assertEqual(formatMoney(20, 'CNY'), 'CN¥20.00');
    });

    it('groups thousands, and `digits` overrides the decimals', () => {
        assertEqual(formatMoney(1234.5), '$1,234.50');
        assertEqual(formatMoney(0.1234, 'USD', 3), '$0.123');
        assertEqual(formatMoney(5, null), '$5.00');
    });

    it('an unknown code leads, a malformed one trails', () => {
        assertEqual(formatMoney(12.3, 'XYZ'), 'XYZ\u00a012.30');
        assertEqual(formatMoney(-1234.5, 'CREDITS'), '-1,234.50 CREDITS');
        assertEqual(formatMoney(-0.001, 'CREDITS'), '0.00 CREDITS');
    });
});

describe('sanitizeUntrusted', () => {
    it('keeps newlines and turns \t and \r into spaces', () =>
        assertEqual(sanitizeUntrusted('a\tb\r\nc'), 'a b \nc'));

    it('removes C0/C1 controls and DEL', () =>
        assertEqual(sanitizeUntrusted('a\u0000b\u001bc\u007fd\u0085e\u009ff'), 'abcdef'));

    it('removes bidi marks, overrides and isolates', () =>
        assertEqual(sanitizeUntrusted('Pro‮gnp.exe‎‏‪⁦⁩'), 'Prognp.exe'));

    it('truncates by characters, not UTF-16 units', () => {
        assertEqual(sanitizeUntrusted('abcdef', 3), 'abc');
        assertEqual(sanitizeUntrusted('😀😀😀', 2), '😀😀');
    });

    it('turns null and non-strings into text', () => {
        assertEqual(sanitizeUntrusted(null), '');
        assertEqual(sanitizeUntrusted(42), '42');
    });
});

describe('vformat', () => {
    it('substitutes %s in order', () => {
        assertEqual(vformat('%s of %s', '$1', '$2'), '$1 of $2');
    });

    it('substitutes %d (truncating to integer)', () => {
        assertEqual(vformat('Minimum %d s', 300), 'Minimum 300 s');
    });

    it('zero-pads with %02d', () => {
        assertEqual(vformat('%dh %02dm', 1, 5), '1h 05m');
    });

    it('does not pad a wide %02d value', () => {
        assertEqual(vformat('%02d', 123), '123');
    });

    it('renders a literal %% as %', () => {
        assertEqual(vformat('%s used (%s%%)', '$1', 26), '$1 used (26%)');
    });

    it('leaves a template with no conversions untouched', () => {
        assertEqual(vformat('plain'), 'plain');
    });
});

describe('checkedResetTitle', () => {
    it('trims a plausible title', () => {
        assertEqual(checkedResetTitle('  Full reset  '), 'Full reset');
    });

    it('drops a blank, non-string or over-80-character title', () => {
        assertEqual(checkedResetTitle('   '), null);
        assertEqual(checkedResetTitle(null), null);
        assertEqual(checkedResetTitle(42), null);
        assertEqual(checkedResetTitle('x'.repeat(81)), null);
    });

    it('keeps exactly 80 characters, counted as code points', () => {
        assertEqual(checkedResetTitle('é'.repeat(80)), 'é'.repeat(80));
    });

    it('drops a title with a control character', () => {
        assertEqual(checkedResetTitle('a\u0007b'), null);
        assertEqual(checkedResetTitle('a\nb'), null);
    });
});

describe('resetsAvailableText', () => {
    it('pluralizes in English by default', () => {
        assertEqual(resetsAvailableText(0), '0 resets available');
        assertEqual(resetsAvailableText(1), '1 reset available');
        assertEqual(resetsAvailableText(3), '3 resets available');
    });

    it('uses the injected ngettext', () => {
        const ngettext = (one, many, n) => (n === 1 ? `[${one}]` : `[${many}]`);
        assertEqual(resetsAvailableText(1, ngettext), '[1 reset available]');
    });
});


describe('redactSecret', () => {
    const KEY = 'sk-abcdefgh12345678';

    it('replaces each exact copy with [key]', () =>
        assertEqual(redactSecret(`bad key ${KEY}, again ${KEY}`, KEY), 'bad key [key], again [key]'));
    it('a partial echo of 8+ characters replaces the whole text', () =>
        assertEqual(redactSecret('key sk-abcdefgh… is invalid', KEY), PARTIAL_ECHO_NOTE));
    it('a partial echo from the middle of the key counts too', () =>
        assertEqual(redactSecret('fragment efgh1234 seen', KEY), PARTIAL_ECHO_NOTE));
    it('seven characters are not an echo', () =>
        assertEqual(redactSecret('prefix sk-abcd only', KEY), 'prefix sk-abcd only'));
    it('an empty or missing secret leaves the text alone', () => {
        assertEqual(redactSecret('anything', ''), 'anything');
        assertEqual(redactSecret('anything', null), 'anything');
    });
    it('a short secret is only removed when exact', () =>
        assertEqual(redactSecret('pin 1234 and 123', '1234'), 'pin [key] and 123'));
    it('counts code points, not UTF-16 units', () => {
        const emojiKey = '😀😀😀😀😀😀😀😀x';
        assertEqual(redactSecret('says 😀😀😀😀😀😀😀😀', emojiKey), PARTIAL_ECHO_NOTE);
        assertEqual(redactSecret('says 😀😀😀😀😀😀😀', emojiKey), 'says 😀😀😀😀😀😀😀');
    });
    it('non-string text passes through', () => assertEqual(redactSecret(null, KEY), null));
});

describe('withPaceArrow', () => {
    const values = new Map([['session_pace', '↑'], ['weekly_pace', '↓']]);

    it('appends the session arrow', () => assertEqual(withPaceArrow('42% · 1h', '{session_pct}% · {session_reset}', values), '42% · 1h ↑'));
    it('a plain object of values works too', () => assertEqual(withPaceArrow('x', '{plan}', {session_pace: '→'}), 'x →'));
    it('no session_pace, no arrow', () => assertEqual(withPaceArrow('$5', '{or_balance}', new Map()), '$5'));
    it('an empty session_pace (estimating, no window), no arrow', () =>
        assertEqual(withPaceArrow('% · ', '{session_pct}% · {session_reset}', new Map([['session_pace', '']])), '% · '));
    it('a format that already has a pace token is left alone', () => {
        for (const fmt of ['{session_pct}% {session_pace}', '{weekly_pace}', '{oai_session_pace_indicator}', '{zai_weekly_pace}'])
            assertEqual(withPaceArrow('t', fmt, values), 't', fmt);
    });
    it('other tokens ending in pace-like words do not count', () =>
        assertEqual(withPaceArrow('t', '{session_pace_pct}', values), 't ↑'));
});

describe('panelLabel', () => {
    const FMT = '{session_pct}% · {session_reset}';
    const values = new Map([['session_pct', '86'], ['session_reset', '1h 12m'], ['session_pace', '↑']]);

    it('the bar format alone when the switch is off', () => assertEqual(panelLabel(FMT, values), '86% · 1h 12m'));
    it('the switch on ends the label with the session arrow', () =>
        assertEqual(panelLabel(FMT, values, {paceArrows: true}), '86% · 1h 12m ↑'));
    it('the stale mark comes after the arrow', () =>
        assertEqual(panelLabel(FMT, values, {paceArrows: true, stale: true}), '86% · 1h 12m ↑ ⏸'));
    it('no arrow while estimating (empty session_pace)', () =>
        assertEqual(panelLabel(FMT, new Map([['session_pct', '5'], ['session_reset', '4h'], ['session_pace', '']]), {paceArrows: true}), '5% · 4h'));
    it('no arrow for a vendor without session_pace', () =>
        assertEqual(panelLabel('{or_balance}', new Map([['or_balance', '$5.00']]), {paceArrows: true}), '$5.00'));
    it('no second arrow when the format already has one', () =>
        assertEqual(panelLabel('{session_pct}% {session_pace}', values, {paceArrows: true}), '86% ↑'));
    it('the critical mark sits between the arrow and the stale mark', () => {
        assertEqual(panelLabel(FMT, values, {critical: true}), '86% · 1h 12m !');
        assertEqual(panelLabel(FMT, values, {paceArrows: true, critical: true, stale: true}), '86% · 1h 12m ↑ ! ⏸');
    });
    it('a part with nothing to show is left out with its separator', () => {
        for (const reset of ['-', ''])
            assertEqual(panelLabel(FMT, {session_pct: '40', session_reset: reset}), '40%', JSON.stringify(reset));
        assertEqual(panelLabel('{a} · {b} · {c}', {a: '1', b: '-', c: '3'}), '1 · 3');
        assertEqual(panelLabel('{session_pct}% · {session_reset}', {session_pct: '40', session_reset: '2h 29m'}), '40% · 2h 29m');
    });
    it('a part with a value, a literal or an unknown token stays', () => {
        assertEqual(panelLabel('{a} {b} · x', {a: '-', b: '2'}), '- 2 · x');
        assertEqual(panelLabel('AI · {a}', {a: ''}), 'AI');
        assertEqual(panelLabel('{nope} · {a}', {a: '1'}), '{nope} · 1');
    });
    it('a dash when no part has anything to show', () => {
        const none = {session_pct: '', session_reset: ''};
        assertEqual(panelLabel(FMT, none), '-');
        assertEqual(panelLabel('', none, {stale: true}), '⏸', 'an empty format');
        assertEqual(panelLabel(FMT, none, {critical: true, stale: true}), '- ! ⏸');
    });
    it('only the separator of the default format is known', () =>
        assertEqual(panelLabel('{a} | {b}', {a: '1', b: '-'}), '1 | -'));
});

describe('pluralEn', () => {
    it('picks the singular for exactly one', () => assertEqual(pluralEn('%d req', '%d reqs', 1), '%d req'));
    it('picks the plural otherwise', () => {
        assertEqual(pluralEn('a', 'b', 0), 'b');
        assertEqual(pluralEn('a', 'b', 2), 'b');
    });
});

describe('formatDecimal', () => {
    it('keeps at most two decimals and drops trailing zeros', () => {
        const cases = [[100, '100'], [0, '0'], [2.5, '2.5'], [1 / 3, '0.33'], [2.0, '2'], [1.05, '1.05'], [1234567, '1,234,567'], [-2.5, '-2.5']];
        for (const [n, text] of cases)
            assertEqual(formatDecimal(n), text);
    });
    it('never reads as a negative zero', () => {
        assertEqual(formatDecimal(-0.001), '0');
        assertEqual(formatDecimal(-0), '0');
    });
});

// The fixed format is put back after each.
describe('setNumberLocale', () => {
    const late = new Date(2026, 0, 8, 20, 36, 7), midnight = new Date(2026, 0, 8, 0, 5, 7);
    const plain = text => text.replace(/[\u00a0\u202f]/gu, ' ');
    const inLocale = (format, name, fn) => it(name, () => {
        setNumberLocale(format);
        try {
            fn();
        } finally {
            setNumberLocale();
        }
    });

    inLocale({locale: 'en-US', hour12: false}, 'en-US, 24 h', () => {
        assertEqual(localTimeHm(late), '20:36');
        assertEqual(localTimeHm(midnight), '00:05');
        assertEqual(localDateHm(late), 'Jan 8, 20:36');
        assertEqual(localDateHm(midnight), 'Jan 8, 00:05');
    });
    inLocale({locale: 'en-US', hour12: true}, 'en-US, 12 h', () => {
        assertEqual(plain(localTimeHm(late)), '8:36 PM');
        assertEqual(plain(localTimeHms(late)), '8:36:07 PM');
        assertEqual(plain(localTimeHm(midnight)), '12:05 AM');
        assertEqual(plain(localDateHm(late)), 'Jan 8, 8:36 PM');
    });
    inLocale({locale: 'pt-BR', hour12: false}, 'pt-BR, 24 h', () => {
        assertEqual(localTimeHm(late), '20:36');
        assertEqual(localTimeHms(midnight), '00:05:07');
        assertEqual(localDateHm(late), '8 de jan., 20:36');
        assertEqual(localDateHm(midnight), '8 de jan., 00:05');
        assertEqual(formatMoney(7.5), 'US$\u00a07,50');
        assertEqual(formatMoney(1234.5, 'BRL'), 'R$\u00a01.234,50');
        assertEqual(formatMoney(3, 'CREDITS'), '3,00 CREDITS');
        assertEqual(formatDecimal(62500.25), '62.500,25');
    });
    inLocale({locale: 'en-US', dateLocale: 'pt-BR', hour12: false}, 'the dates may have a locale of their own', () => {
        assertEqual(localDateHm(late), '8 de jan., 20:36');
        assertEqual(formatMoney(7.5), '$7.50');
    });
    // An `LC_TIME=C` beside Japanese numbers.
    inLocale({locale: 'ja-JP', dateLocale: undefined, hour12: false}, 'an undefined date locale is the one of the process', () => {
        const month = new Intl.DateTimeFormat(undefined, {month: 'short', day: 'numeric'}).format(late);
        assertEqual(localDateHm(late).startsWith(month), true);
    });
    it('no argument goes back to the fixed format', () => {
        assertEqual(localTimeHm(late), '20:36');
        assertEqual(formatMoney(7.5), '$7.50');
    });
});

system.exit(summary());
