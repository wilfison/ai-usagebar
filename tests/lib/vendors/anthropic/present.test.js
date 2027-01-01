import system from 'system';

import {extraPercent, formatMinor, formatExtraAmount} from '../../../../lib/vendors/anthropic/present.js';
import {describe, it, assertEqual, summary} from '../../../_assert.js';

describe('extraPercent', () => {
    it('is the truncated share of the limit spent', () => {
        assertEqual(extraPercent({spentCents: 2500, limitCents: 10000}), 25);
        assertEqual(extraPercent({spentCents: 1999, limitCents: 10000}), 19);
        assertEqual(extraPercent({spentCents: 15000, limitCents: 10000}), 150);
    });

    it('no limit, or a zero or negative one, is 0', () => {
        for (const limitCents of [null, 0, -100])
            assertEqual(extraPercent({spentCents: 500, limitCents}), 0, String(limitCents));
    });
});

describe('formatMinor', () => {
    it('formats legacy cents as $D.CC', () => {
        assertEqual(formatMinor(0, 2), '$0.00');
        assertEqual(formatMinor(50, 2), '$0.50');
        assertEqual(formatMinor(5000, 2), '$50.00');
    });

    it('formats negative amounts with the sign ahead of the symbol', () => {
        assertEqual(formatMinor(-150, 2), '-$1.50');
        assertEqual(formatMinor(-1, 2, 'EUR'), '-€0.01');
    });

    it('writes the symbol or the code of the currency, at the scale of the API', () => {
        assertEqual(formatMinor(14157, 2, 'BRL'), 'R$141.57');
        assertEqual(formatMinor(350, 2, 'GBP'), '£3.50');
        assertEqual(formatMinor(1200, 0, 'JPY'), '¥1,200');
        assertEqual(formatMinor(99, 2, 'CNY'), 'CN¥0.99');
        assertEqual(formatMinor(12345, 3, 'KWD'), 'KWD\u00a012.345');
    });
});

describe('formatExtraAmount', () => {
    const fmt = (currency, decimalPlaces, minor) => formatExtraAmount({currency, decimalPlaces}, minor);

    it('both fields → that scale and currency', () => assertEqual(fmt('BRL', 2, 14157), 'R$141.57'));
    it('currency without decimal_places → raw minor units', () => assertEqual(fmt('BRL', null, 14157), '14157 minor units BRL'));
    it('the minor-units wording is translated', () =>
        assertEqual(formatExtraAmount({currency: 'BRL', decimalPlaces: null}, -5, s => `[${s}]`), '[-5 minor units BRL]'));
    it('decimal_places without currency → that scale with $', () => assertEqual(fmt(null, 3, 14157), '$14.157'));
    it('neither → legacy $ cents', () => assertEqual(fmt(null, null, 14157), '$141.57'));
    it('a snapshot built without the fields reads as legacy', () =>
        assertEqual(formatExtraAmount({limitCents: 1, spentCents: 250}, 250), '$2.50'));
});

system.exit(summary());
