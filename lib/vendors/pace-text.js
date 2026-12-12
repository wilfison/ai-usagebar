import {vformat} from '../format.js';
import {format as formatCountdown} from '../countdown.js';
import {severityColor, severityFor} from '../severity.js';
import {paceGlyph, PaceState, PaceVerdict} from '../pacing.js';
import {fillColors} from '../pace-fill.js';
import {isFiniteNumber} from './parse-common.js';

// The warning beside a paced window's title, empty while the pace is calm.
// The raw English labels of pacing.js never reach the UI.
export function paceAlert(pacing, _ = (s) => s) {
    if (pacing.state === PaceState.LIMIT)
        return _('Limit reached');
    if (pacing.state !== PaceState.OK)
        return '';
    if (pacing.verdict === PaceVerdict.CRITICAL && pacing.runsOutAt)
        // Translators: "Limit in 1h 04m": when the window runs out at the current pace.
        return vformat(_('Limit in %s'), formatCountdown(pacing.runsOutAt, pacing.now, _));
    if (pacing.verdict === PaceVerdict.OVER || pacing.verdict === PaceVerdict.CRITICAL)
        // Translators: "~20% over pace": projected usage at the reset beyond 100%.
        return vformat(_('~%d%% over pace'), Math.round(pacing.projectedPct - 100));
    return '';
}

// The line under a paced window: how far through it we are, and by how much
// usage leads or trails that.
export function paceFootnote(pacing, _ = (s) => s) {
    if (pacing.state === PaceState.ESTIMATING)
        return _('Estimating…');
    if (pacing.state !== PaceState.OK)
        return '';
    let label = _('on track');
    if (pacing.delta > 0)
        label = vformat(_('%dpts ahead'), pacing.delta);
    else if (pacing.delta < 0)
        label = vformat(_('%dpts under'), -pacing.delta);
    const projected = projectedPct(pacing);
    if (projected !== null)
        // Translators: "42% elapsed · 3pts ahead · on pace for 79%": how much of the window
        // has passed, the pace, then the usage at the reset if that pace holds.
        return vformat(_('%d%% elapsed · %s · on pace for %d%%'), pacing.elapsedPct, label, projected);
    // Translators: "42% elapsed · 3pts ahead": how much of the window has passed, then the pace.
    return vformat(_('%d%% elapsed · %s'), pacing.elapsedPct, label);
}

// Withheld for the first tenth of the window, as upstream does: an early
// reading projects four-digit figures. A zero projection means no usage yet.
const PROJECTION_MIN_ELAPSED = 10;
const PROJECTION_MAX = 999;

// Rounded like paceAlert(), so "~20% over pace" sits with "on pace for 120%".
function projectedPct(pacing) {
    const projected = pacing.projectedPct;
    if (!isFiniteNumber(projected) || projected <= 0)
        return null;
    if (pacing.elapsedPct < PROJECTION_MIN_ELAPSED)
        return null;
    return Math.min(PROJECTION_MAX, Math.round(projected));
}

// The colour and pace fields of a window row. `pace` null means the window
// is not paced at all; a marker is drawn only while pace is meaningful.
export function paceFields(pct, pace, theme, _ = (s) => s, {footnote = true} = {}) {
    if (!pace)
        return {color: severityColor(severityFor(pct), theme), paceGlyph: ''};
    const marked = pace.state === PaceState.OK || pace.state === PaceState.ESTIMATING;
    const {base, over} = fillColors(pct, pace.verdict ?? null, theme);
    const fields = {color: base, paceGlyph: paceGlyph(pace.ratioPace, pace.state)};
    if (marked) {
        fields.elapsedPct = pace.elapsedPct;
        if (over)
            fields.paceColor = over;
    }
    if (footnote) {
        fields.paceAlert = paceAlert(pace, _);
        fields.paceFootnote = paceFootnote(pace, _);
    }
    return fields;
}
