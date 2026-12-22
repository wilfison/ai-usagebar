import {vformat, resetsAvailableText} from '../../format.js';
import {format as formatCountdown} from '../../countdown.js';
import {closingRows, noWindowsRow, groupHeading, resetCreditRows, pacedWindowRow, ICON_SESSION, ICON_WEEKLY} from '../section-common.js';
import {windowRows} from '../window-common.js';
import {SESSION, WEEKLY, SPEND, CODE_REVIEW} from './windows.js';

const ICON_CREDITS = 'utilities-system-monitor-symbolic';
const ICON_UNAVAILABLE = 'dialog-warning-symbolic';

// "62500" → "62,500"; anything that is not a plain number passes through.
export function groupThousands(count) {
    const m = /^(-?)(\d+)(\.\d+)?$/u.exec(count);
    if (!m)
        return count;
    return `${m[1]}${m[2].replace(/\B(?=(\d{3})+(?!\d))/gu, ',')}${m[3] ?? ''}`;
}

// The count rides on every usage response; the per-credit detail needs a
// second call, so a failed one leaves just the count. A null block was not
// reported at all; a stated zero is said out loud.
function resetRows(resetCredits, now, _, ngettext) {
    if (!resetCredits)
        return [];
    if (resetCredits.available === 0)
        return [groupHeading(_('Resets')), {kind: 'text', text: _('None available'), tone: 'dim'}];
    if (resetCredits.credits.length === 0)
        return [groupHeading(_('Resets')), {kind: 'text', text: resetsAvailableText(resetCredits.available, ngettext)}];
    return resetCreditRows(resetCredits.credits, now, _, _('Reset credit'));
}

// The name is the API's own, kept verbatim; only the window length is ours.
function namedLimitRows(limit, {now, theme, _}) {
    const rows = [];
    if (limit.session)
        // Translators: a named Codex limit and its window, like "GPT-5.3-Codex-Spark (5h)".
        rows.push(pacedWindowRow({icon: ICON_SESSION, title: vformat(_('%s (5h)'), limit.name), win: limit.session, now, theme, _}));
    if (limit.weekly)
        // Translators: a named Codex limit and its window, like "gpt-reserve (7d)".
        rows.push(pacedWindowRow({icon: ICON_WEEKLY, title: vformat(_('%s (7d)'), limit.name), win: limit.weekly, now, theme, _}));
    return rows;
}

// No percentage shows a model Codex refuses to dispatch to, so it is said.
function unavailableRow({model, availableAt}, {now, theme, _}) {
    const back = availableAt && availableAt.getTime() > now.getTime();
    return {
        kind: 'text',
        icon: ICON_UNAVAILABLE,
        text: model,
        // Translators: "Back in 2h 05m": when an unavailable model returns.
        subtitle: back ? vformat(_('Back in %s'), formatCountdown(availableAt, now, _)) : _('At capacity'),
        color: theme.red,
    };
}

export function buildSection(snapshot, meta, ctx) {
    const {now, _, ngettext} = ctx;
    const rows = [];

    if (!snapshot.session && !snapshot.weekly) {
        if (!snapshot.spendLimit)
            rows.push(noWindowsRow(_));
    } else {
        // With only one window, the other is named so its absence reads as the
        // response's, not ours.
        if (!snapshot.session)
            rows.push({kind: 'text', icon: ICON_SESSION, text: _('Codex 5h: not reported'), tone: 'dim'});
        rows.push(...windowRows([SESSION, WEEKLY], snapshot, ctx));
        if (!snapshot.weekly)
            rows.push({kind: 'text', icon: ICON_WEEKLY, text: _('Codex weekly: not reported'), tone: 'dim'});
    }
    rows.push(...windowRows([SPEND, CODE_REVIEW], snapshot, ctx));
    for (const limit of snapshot.additionalLimits ?? [])
        rows.push(...namedLimitRows(limit, ctx));
    for (const model of snapshot.unavailableModels ?? [])
        rows.push(unavailableRow(model, ctx));

    const c = snapshot.credits;
    // Business can say it has credits with no balance to show.
    if (c && (c.unlimited || c.balance.trim() !== '')) {
        rows.push({kind: 'text', icon: ICON_CREDITS, text: _('Credits'), tone: 'fg'});
        rows.push({kind: 'text', text: vformat(_('balance: %s'), c.unlimited ? _('unlimited') : groupThousands(c.balance)), tone: 'dim'});
    }

    rows.push(...resetRows(snapshot.resetCredits, now, _, ngettext));

    rows.push(...closingRows(meta, ctx));

    return {title: snapshot.plan, plan: snapshot.plan, rows};
}
