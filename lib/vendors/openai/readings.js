// What the panel label, the notifications and the severity read from a snapshot.
import {formatDecimal, resetsAvailableText} from '../../format.js';
import {Missing} from '../placeholder-common.js';
import {windowNotifyRows, windowPeak, windowPlaceholders} from '../window-common.js';
import {WINDOWS, SESSION, WEEKLY, SPEND} from './windows.js';
import {limitPeak} from './limits.js';

// A credit balance as shown: the snapshot keeps the number, or the text sent.
export function creditText(balance) {
    return typeof balance === 'number' ? formatDecimal(balance) : balance;
}

// Peak utilization over the windows present and the spending limit, and the
// resets_at of the one that produced it.
export function peakUsage(snapshot) {
    return windowPeak(WINDOWS, snapshot);
}

export function placeholders(snapshot, ctx) {
    const {ngettext} = ctx;
    const m = new Map();
    const {codeReview, credits} = snapshot;

    m.set('plan', snapshot.plan);
    m.set('oai_plan', snapshot.plan);
    // An absent window renders empty, never an invented 0%.
    windowPlaceholders(m, [SESSION, WEEKLY], snapshot, ctx, {prefix: 'oai', missing: Missing.BLANK});
    windowPlaceholders(m, [SPEND], snapshot, ctx, {prefix: 'oai', missing: Missing.BLANK});
    // With no 5h or 7d window the limit is the account's one reading, so the
    // default label shows it. It has no length, hence no pace.
    if (snapshot.spendLimit && !snapshot.session && !snapshot.weekly) {
        m.set('session_pct', m.get('oai_spend_pct'));
        m.set('session_reset', m.get('oai_spend_reset'));
    }
    m.set('oai_code_review_pct', String(codeReview ? codeReview.utilizationPct : 0));
    m.set('oai_credit_balance', credits ? creditText(credits.balance) : 'n/a');
    m.set('oai_local_msgs', credits && credits.approxLocalMessages
        ? `${credits.approxLocalMessages[0]}-${credits.approxLocalMessages[1]}` : '');
    m.set('oai_cloud_msgs', credits && credits.approxCloudMessages
        ? `${credits.approxCloudMessages[0]}-${credits.approxCloudMessages[1]}` : '');

    m.set('oai_extra_limits', (snapshot.additionalLimits ?? []).map(l => `${l.name} ${limitPeak(l)}%`).join(' · '));
    m.set('oai_unavailable_models', (snapshot.unavailableModels ?? []).map(u => u.model).join(', '));

    const resets = snapshot.resetCredits?.available ?? 0;
    m.set('oai_resets_available', String(resets));
    m.set('oai_resets', resetsAvailableText(resets, ngettext));

    return m;
}

export function notifyRows(snapshot, ctx) {
    return windowNotifyRows(WINDOWS, snapshot, ctx);
}

export function resetCredits(snapshot) {
    return snapshot.resetCredits?.credits ?? [];
}
