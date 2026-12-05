import {withCurrency, vformat} from '../../format.js';

export function extraPercent(extra) {
    if (extra.limitCents === null || extra.limitCents <= 0)
        return 0;
    return Math.trunc((extra.spentCents * 100) / extra.limitCents);
}

// Integer minor units at the currency's own scale; `currency` null is legacy USD.
export function formatMinor(minor, decimalPlaces, currency = null) {
    const sign = minor < 0 ? '-' : '';
    const abs = Math.abs(minor);
    const scale = 10 ** decimalPlaces;
    const number = decimalPlaces === 0
        ? String(abs)
        : `${Math.trunc(abs / scale)}.${String(abs % scale).padStart(decimalPlaces, '0')}`;
    return withCurrency(sign, number, currency);
}

// A currency code alone does not fix its minor-unit exponent, so the amount
// is shown as raw minor units rather than divided by a guessed scale.
export function formatExtraAmount(extra, minor, _ = s => s) {
    const currency = extra.currency ?? null;
    const decimalPlaces = extra.decimalPlaces ?? null;
    if (decimalPlaces !== null)
        return formatMinor(minor, decimalPlaces, currency);
    if (currency !== null)
        // Translators: "14157 minor units BRL": an amount in the currency's smallest unit.
        return vformat(_('%s minor units %s'), `${minor < 0 ? '-' : ''}${Math.abs(minor)}`, currency);
    return formatMinor(minor, 2);
}
