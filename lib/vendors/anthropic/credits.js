// The money blocks of the usage response: extra usage, cloud session credits
// and prepaid usage credits.
import {SchemaError, isObject, isFiniteNumber, isCurrencyCode, parseInstant} from '../parse-common.js';

// Minor units; absent stays null so an incomplete block never shows a made-up zero.
function optCents(v, field) {
    if (v === undefined || v === null)
        return null;
    if (!isFiniteNumber(v))
        throw new SchemaError(`${field}: expected number or null, got ${typeof v}`);
    if (v < 0)
        throw new SchemaError(`${field}: cents cannot be negative`);
    return Math.trunc(v);
}

// Embedded verbatim in the label, so only a plausible ISO 4217 alpha code passes.
function optCurrency(v) {
    if (v === undefined || v === null)
        return null;
    if (!isCurrencyCode(v))
        throw new SchemaError(`extra_usage.currency ${JSON.stringify(v)} is not an ISO 4217 alpha code`);
    return v;
}

function optDecimalPlaces(v) {
    if (v === undefined || v === null)
        return null;
    if (!Number.isInteger(v) || v < 0 || v > 6)
        throw new SchemaError('extra_usage.decimal_places must be an integer in 0..=6');
    return v;
}

// Exact decimal walk over the number's own digits, ties rounded up: 1.005
// dollars is 101 cents, which float multiplication would get wrong. Negative,
// non-finite or past 1e13 dollars is not a figure the meter can use.
export function dollarsToCents(v) {
    if (!isFiniteNumber(v) || v < 0 || v > 1e13)
        return null;
    if (v === 0)
        return 0;
    const text = String(v);
    if (/e/iu.test(text))
        return Math.round(v * 100);
    const [intPart, frac = ''] = text.split('.');
    const digit = i => (i < frac.length ? frac.charCodeAt(i) - 48 : 0);
    const halfUp = frac.length > 2 && digit(2) >= 5 ? 1 : 0;
    return Number(intPart) * 100 + digit(0) * 10 + digit(1) + halfUp;
}

// An integral JSON number (`500.0` included) within the exact-integer range.
function jsonInt(v) {
    return typeof v === 'number' && Number.isInteger(v) && Math.abs(v) <= 2 ** 53 ? v : null;
}

// `iguana_necktie`: the credit Claude Code's cloud sessions draw from. Each
// field is read leniently; a block that does not add up is dropped alone, and
// `locked_reason` is reduced to a flag so its text never leaves the parser.
export function parseCloudCredits(block) {
    if (!isObject(block))
        return null;
    const limitCents = dollarsToCents(block.limit_dollars);
    const remainingCents = dollarsToCents(block.remaining_dollars);
    if (limitCents === null || remainingCents === null || limitCents <= 0)
        return null;
    return {
        limitCents,
        remainingCents,
        expiresAt: parseInstant(block.resets_at),
        locked: typeof block.locked_reason === 'string' && block.locked_reason !== '',
    };
}

// `spend.balance` in one of the two shapes seen: `{amount_minor, exponent,
// currency}`, or `{amount, currency: "USD"}` in cents. Anything else is a
// balance we cannot state, so it is absent rather than $0.
export function parseUsageCredits(spend) {
    if (!isObject(spend) || !isObject(spend.balance))
        return null;
    const balance = spend.balance;
    const currency = isCurrencyCode(balance.currency) ? balance.currency : null;
    let amount = null, decimalPlaces = null;
    const exponent = jsonInt(balance.exponent);
    if (jsonInt(balance.amount_minor) !== null && exponent !== null && exponent >= 0 && exponent <= 4 && currency !== null) {
        amount = balance.amount_minor;
        decimalPlaces = exponent;
    } else if (jsonInt(balance.amount) !== null && currency === 'USD') {
        amount = balance.amount;
        decimalPlaces = 2;
    } else {
        return null;
    }
    let autoReload = null;
    if (typeof spend.auto_reload?.enabled === 'boolean')
        autoReload = spend.auto_reload.enabled;
    else if (typeof balance.auto_reload_settings?.enabled === 'boolean')
        autoReload = balance.auto_reload_settings.enabled;
    return {amountMinor: amount, decimalPlaces, currency, autoReload};
}

export const ExtraStatus = Object.freeze({
    ACTIVE: 'active',
    OUT_OF_CREDITS: 'out-of-credits',
    MONTHLY_LIMIT_REACHED: 'monthly-limit-reached',
    UNAVAILABLE: 'unavailable',
});

// Extra usage switched off by the provider is still worth showing: that is
// when its spend matters most. Switched off by the user, it is hidden.
function extraStatus(eu, spentCents) {
    if (eu.is_enabled === true)
        return ExtraStatus.ACTIVE;
    if (eu.user_disabled === true)
        return null;
    if (eu.disabled_reason === 'out_of_credits')
        return ExtraStatus.OUT_OF_CREDITS;
    if (eu.disabled_reason === 'monthly_limit_reached' || eu.disabled_reason === 'spend_limit_reached' || eu.spend_limit_reached === true)
        return ExtraStatus.MONTHLY_LIMIT_REACHED;
    if (eu.credits_ever_enabled === true && (spentCents ?? 0) > 0)
        return ExtraStatus.UNAVAILABLE;
    return null;
}

// The `extra_usage` block, or null when there is nothing to show.
export function parseExtraUsage(eu) {
    if (eu === undefined || eu === null)
        return null;
    if (!isObject(eu))
        throw new SchemaError('extra_usage: expected object');
    const limitCents = optCents(eu.monthly_limit, 'extra_usage.monthly_limit');
    const spentCents = optCents(eu.used_credits, 'extra_usage.used_credits');
    const currency = optCurrency(eu.currency);
    const decimalPlaces = optDecimalPlaces(eu.decimal_places);
    // `monthly_limit: null` means no spending cap (e.g. Pro), not drift;
    // without the spend there is nothing to show.
    const status = extraStatus(eu, spentCents);
    if (status === null || spentCents === null)
        return null;
    return {limitCents, spentCents, currency, decimalPlaces, status};
}
