const PLACEHOLDER = /\{([^{}]+)\}/gu;

const CONVERSION = /%([0-9]*)([sd%])/gu;

export function vformat(template, ...args) {
    let i = 0;
    return String(template).replace(CONVERSION, (_whole, width, spec) => {
        if (spec === '%')
            return '%';
        const v = args[i++];
        if (spec === 'd') {
            let s = String(Math.trunc(Number(v)));
            if (width)
                s = s.padStart(Number(width), width.startsWith('0') ? '0' : ' ');
            return s;
        }
        return String(v);
    });
}

export function substitute(template, values) {
    const get = values instanceof Map
        ? (k) => (values.has(k) ? values.get(k) : null)
        : (k) => (Object.hasOwn(values, k) ? values[k] : null);

    return template.replace(PLACEHOLDER, (whole, key) => {
        const v = get(key);
        return v === null || v === undefined ? whole : String(v);
    });
}

const PACE_TOKEN = /\{[a-z0-9_]*_pace(?:_indicator)?\}/u;

// The session pace arrow after the label, unless there is none to show or the
// format already places a pace token itself.
export function withPaceArrow(text, barFormat, values) {
    const arrow = values instanceof Map ? values.get('session_pace') : values?.session_pace;
    if (!arrow || PACE_TOKEN.test(barFormat ?? ''))
        return text;
    return `${text} ${arrow}`;
}

// The signs of a state, short and untranslated.
export const CRITICAL_MARK = '!';
export const STALE_MARK = '⏸';
export const LOADING_MARK = '…';
export const ERROR_MARK = '⚠';

const SEPARATOR = ' · ';
const NOTHING = ['', '-'];

// A part of the format whose every placeholder has nothing to show.
function isBlankPart(part, values) {
    const tokens = part.match(PLACEHOLDER);
    return tokens !== null && tokens.every(token => NOTHING.includes(substitute(token, values)));
}

// The panel label text: the bar format filled in, without its blank parts,
// then the optional pace arrow, the critical mark and the stale mark. With
// no part left it is a dash, so that a reading never looks like a broken label.
export function panelLabel(barFormat, values, {paceArrows = false, critical = false, stale = false} = {}) {
    const parts = barFormat.split(SEPARATOR).filter(part => !isBlankPart(part, values));
    let text = parts.length > 0 ? substitute(parts.join(SEPARATOR), values) : '-';
    if (paceArrows)
        text = withPaceArrow(text, barFormat, values);
    return [text, critical && CRITICAL_MARK, stale && STALE_MARK].filter(Boolean).join(' ');
}

export function tooltipRows(template, values) {
    if (template === null || template === undefined || template.trim() === '')
        return [];

    const lines = substitute(template, values).split('\n');
    if (lines.length && lines[0] === '')
        lines.shift();
    if (lines.length && lines[lines.length - 1] === '')
        lines.pop();

    return lines.map(text => ({kind: 'text', text}));
}

// How the session writes clocks and numbers. Module state, as the formatters
// are called all over the pure modules; extension.js sets it. Without that
// call the output does not depend on the machine.
const FIXED_FORMAT = Object.freeze({locale: 'en-US', hour12: false});
let sessionFormat = FIXED_FORMAT;

// `locale` writes the numbers and `dateLocale` the dates (the same when left
// out), undefined being the process's own; no argument goes back to the fixed format.
export function setNumberLocale(format = FIXED_FORMAT) {
    sessionFormat = format;
}

// A new one each time: a DateTimeFormat holds on to the time zone it was made in.
function formatDate(date, fields) {
    // A default value would also take the place of an explicit undefined.
    const {dateLocale, hour12} = {dateLocale: sessionFormat.locale, ...sessionFormat};
    return new Intl.DateTimeFormat(dateLocale, {
        ...fields,
        hour: hour12 ? 'numeric' : '2-digit',
        minute: '2-digit',
        // Not `hour12: false`, which may write midnight as 24:05.
        hourCycle: hour12 ? 'h12' : 'h23',
    }).format(date);
}

export function localTimeHm(date) {
    return formatDate(date, {});
}

export function localTimeHms(date) {
    return formatDate(date, {second: '2-digit'});
}

export function localDateHm(date) {
    return formatDate(date, {day: 'numeric', month: 'short'});
}

// 'negative' signs the rounded value, so neither -0 nor a sub-cent debt reads as -0.
function formatNumber(n, options) {
    return new Intl.NumberFormat(sessionFormat.locale, {signDisplay: 'negative', ...options}).format(n);
}

// `currency` null is legacy USD; `digits` overrides the decimals the currency
// has. Intl refuses a malformed code ("CREDITS"), which then trails the number.
export function formatMoney(amount, currency = 'USD', digits = null) {
    const decimals = digits === null ? {} : {minimumFractionDigits: digits, maximumFractionDigits: digits};
    try {
        return formatNumber(amount, {style: 'currency', currency: currency ?? 'USD', ...decimals});
    } catch (e) {
        if (!(e instanceof RangeError))
            throw e;
        return `${formatNumber(amount, {minimumFractionDigits: 2, maximumFractionDigits: 2, ...decimals})} ${currency}`;
    }
}

// At most two decimals, without trailing zeros: 3, 2.5, 0.33, 62,500.
export function formatDecimal(n) {
    return formatNumber(n, {maximumFractionDigits: 2});
}

// Direction overrides and isolates that could reorder the surrounding layout.
const BIDI_CONTROLS = /[‎‏‪-‮⁦-⁩]/gu;
// C0 and C1 controls plus DEL, except \n (kept) and \t / \r (become spaces).
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const OTHER_CONTROLS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/gu;

// Text from a vendor (a response body, a plan or model name) is data, not a
// terminal or layout program: strip what could restyle or reorder the popup.
export function sanitizeUntrusted(s, max = 4096) {
    const clean = String(s ?? '')
        .replace(/[\t\r]/gu, ' ')
        .replace(OTHER_CONTROLS, '')
        .replace(BIDI_CONTROLS, '');
    return Array.from(clean).slice(0, max).join('');
}

export const PARTIAL_ECHO_NOTE = "The provider's answer quoted the key, so it is not shown.";
const ECHO_WINDOW = 8;

// A provider can quote the key it was sent (Z.AI puts it in `msg`). Exact
// copies become `[key]`; if any 8 consecutive characters of it survive, the
// answer quoted it in part, so the whole text is replaced.
export function redactSecret(text, secret) {
    if (typeof text !== 'string' || !secret)
        return text;
    const redacted = text.split(secret).join('[key]');
    const chars = Array.from(secret);
    for (let i = 0; i + ECHO_WINDOW <= chars.length; i++) {
        if (redacted.includes(chars.slice(i, i + ECHO_WINDOW).join('')))
            return PARTIAL_ECHO_NOTE;
    }
    return redacted;
}

const MAX_RESET_TITLE_CHARS = 80;
const CONTROL_CHAR = /\p{Cc}/u;

// A reset grant's title is shown only when it is plausible; a long or
// control-bearing one is dropped rather than trimmed.
export function checkedResetTitle(v) {
    if (typeof v !== 'string')
        return null;
    const title = v.trim();
    if (title === '' || Array.from(title).length > MAX_RESET_TITLE_CHARS || CONTROL_CHAR.test(title))
        return null;
    return sanitizeUntrusted(title);
}

// The English plural rule, the default where no ngettext is injected.
export const pluralEn = (singular, plural, n) => (n === 1 ? singular : plural);

export function resetsAvailableText(n, ngettext = pluralEn) {
    return vformat(ngettext('%d reset available', '%d resets available', n), n);
}
