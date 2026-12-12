import {clampPct, fakePct, fakeKindWindow} from '../fake.js';
import {sanitizeUntrusted, checkedResetTitle} from '../../format.js';
import {targetedCodec} from '../snapshot-cache.js';
import {
    SchemaError, isObject, isFiniteNumber, decodeJsonObject, parseInstant, capitalize, SESSION_MS, WEEKLY_MS,
} from '../parse-common.js';
import {parseExtraUsage, parseCloudCredits, parseUsageCredits} from './credits.js';

export {SchemaError, SESSION_MS, WEEKLY_MS};

export const ICON = '󰚩';
export const VENDOR_SHORT = 'cld';
// Verified Ultra accounts have no five-hour limit; the endpoint says so with
// `five_hour: null`.
export const ULTRA = 'Ultra';

// Anthropic renamed Max 20x to Ultra and Max 5x to Max (October 2026), but the
// credentials keep the old ids, so the tier is what tells Ultra apart. Ultra is
// claimed only for a `max` subscription: the label decides what a missing
// `five_hour` means (see parseUsage).
export function credsPlanLabel(oauth) {
    const type = oauth?.subscriptionType ?? '';
    if (type.toLowerCase() === 'max' && (oauth?.rateLimitTier ?? '').includes('20x'))
        return ULTRA;
    return capitalize(type) || 'Unknown';
}

function roundUtil(v) {
    if (v === undefined || v === null)
        return 0;
    if (!isFiniteNumber(v))
        throw new SchemaError(`utilization: expected number, got ${typeof v}`);
    return Math.round(v);
}

function toWindow(w) {
    if (w === undefined || w === null)
        return {utilizationPct: 0, resetsAt: null};
    if (!isObject(w))
        throw new SchemaError('usage window: expected object');
    return {utilizationPct: roundUtil(w.utilization), resetsAt: parseInstant(w.resets_at)};
}

// Model-scoped weekly caps (e.g. Fable) live only inside `limits[]` as
// `weekly_scoped` entries labelled by `scope.model.display_name`; there is no
// dedicated `seven_day_<model>` field. Everything else in the array duplicates
// five_hour/seven_day, so we lift only labelled weekly_scoped entries.
function parseScopedLimits(limits) {
    if (!Array.isArray(limits))
        return [];
    const scoped = [];
    for (const l of limits) {
        if (!isObject(l))
            continue;
        if (l.kind !== 'weekly_scoped')
            continue;
        const label = l.scope?.model?.display_name;
        if (typeof label !== 'string' || label.length === 0)
            continue;
        scoped.push({
            label: sanitizeUntrusted(label, 64),
            utilizationPct: roundUtil(l.percent),
            resetsAt: parseInstant(l.resets_at),
        });
    }
    return scoped;
}

// Banked "launch resets". Only grants redeemable right now count; the grant
// `id` is the handle that spends a reset, so it is never read.
function parseResetGrants(block) {
    if (!isObject(block) || block.eligible !== true)
        return [];
    if (!Array.isArray(block.grants))
        return [];
    const resets = [];
    for (const g of block.grants) {
        if (!isObject(g))
            continue;
        if (g.usable_now !== true || g.paused === true)
            continue;
        if (!Number.isInteger(g.resets_left) || g.resets_left <= 0)
            continue;
        resets.push({label: checkedResetTitle(g.label), resetsLeft: g.resets_left, endsAt: parseInstant(g.ends_at)});
    }
    return resets;
}

export function parseUsage(bytesOrText, planLabel) {
    const obj = decodeJsonObject(bytesOrText, 'usage response');
    const extra = parseExtraUsage(obj.extra_usage);
    const noSessionLimit = planLabel === ULTRA && (obj.five_hour === undefined || obj.five_hour === null);
    return {
        plan: planLabel,
        session: noSessionLimit ? null : toWindow(obj.five_hour),
        weekly: toWindow(obj.seven_day),
        sonnet: obj.seven_day_sonnet === undefined || obj.seven_day_sonnet === null
            ? null
            : toWindow(obj.seven_day_sonnet),
        scoped: parseScopedLimits(obj.limits),
        extra,
        resets: parseResetGrants(obj.cedar_ember),
        cloudCredits: parseCloudCredits(obj.iguana_necktie),
        usageCredits: parseUsageCredits(obj.spend),
    };
}

// Dev-only synthetic snapshot at a fixed percentage (AI_USAGEBAR_FAKE_PCT
// and its per-kind AI_USAGEBAR_FAKE_PCT_<KIND> overrides),
// used to verify rendering without a live fetch. Each window shows its kind's pct.
export function fakeSnapshot(pct, now = new Date()) {
    return {
        plan: 'Max (fake)',
        session: fakeKindWindow(pct, 'session', SESSION_MS, now),
        weekly: fakeKindWindow(pct, 'weekly', WEEKLY_MS, now),
        sonnet: fakeKindWindow(pct, 'sonnet', WEEKLY_MS, now),
        scoped: [{label: 'Fable', ...fakeKindWindow(pct, 'scoped', WEEKLY_MS, now)}],
        extra: null,
        resets: [{label: 'Launch reset (fake)', resetsLeft: 1, endsAt: new Date(now.getTime() + WEEKLY_MS)}],
        cloudCredits: {limitCents: 25000, remainingCents: Math.round(25000 * (100 - clampPct(fakePct(pct, 'credits'))) / 100), expiresAt: new Date(now.getTime() + WEEKLY_MS), locked: false},
        usageCredits: {amountMinor: 750, decimalPlaces: 2, currency: 'USD', autoReload: true},
    };
}

// Bound to the account (lib/oauth/identity.js), never to a token.
export const CACHE_VERSION = 4;

export const codec = targetedCodec(CACHE_VERSION);
