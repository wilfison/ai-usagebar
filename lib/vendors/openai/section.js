import {vformat, resetsAvailableText} from '../../format.js';
import {closingRows, noWindowsRow, groupHeading, resetCreditRows, ICON_SESSION, ICON_WEEKLY} from '../section-common.js';
import {windowRows} from '../window-common.js';
import {SESSION, WEEKLY, CODE_REVIEW} from './windows.js';

const ICON_CREDITS = 'utilities-system-monitor-symbolic';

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

export function buildSection(snapshot, meta, now, theme, _ = (s) => s, ngettext) {
    const rows = [];
    const ctx = {now, theme, _};

    if (!snapshot.session && !snapshot.weekly) {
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
    rows.push(...windowRows([CODE_REVIEW], snapshot, ctx));

    const c = snapshot.credits;
    if (c) {
        rows.push({kind: 'text', icon: ICON_CREDITS, text: _('Credits'), tone: 'fg'});
        rows.push({kind: 'text', text: vformat(_('balance: %s'), c.unlimited ? _('unlimited') : groupThousands(c.balance)), tone: 'dim'});
    }

    rows.push(...resetRows(snapshot.resetCredits, now, _, ngettext));

    rows.push(...closingRows(meta, theme, _));

    return {title: snapshot.plan, plan: snapshot.plan, rows};
}
