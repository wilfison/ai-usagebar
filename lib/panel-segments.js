import {ERROR_MARK, LOADING_MARK, panelLabel, pluralEn} from './format.js';
import {Severity} from './severity.js';

export const Tone = Object.freeze({SEVERITY: 'severity', PLAIN: 'plain'});

// What one panel segment shows for a vendor's FetchResult (or undefined
// before its first fetch). `alone` is true when it is the only segment.
// `spoken` is the text for a screen reader, where a mark alone says nothing.
export function segmentModel(res, {adapter, barFormat, paceArrows = false, alone = true, now = new Date()},
    _ = s => s, ngettext = pluralEn) {
    if (res?.ok) {
        const values = adapter.placeholders(res.snapshot, {now, ngettext});
        const severity = adapter.severity(res.snapshot);
        const critical = severity === Severity.CRITICAL;
        const spoken = [panelLabel(barFormat, values, {paceArrows})];
        if (critical)
            // Translators: said by a screen reader after a usage figure close to its limit.
            spoken.push(_('critical'));
        if (res.stale)
            // Translators: said by a screen reader after a usage figure that is not of the last refresh.
            spoken.push(_('old reading'));
        return {
            text: panelLabel(barFormat, values, {paceArrows, critical, stale: res.stale}),
            spoken: spoken.filter(Boolean).join(', '),
            tone: Tone.SEVERITY,
            severity,
        };
    }
    if (res?.kind === 'error')
        return {text: ERROR_MARK, spoken: _('Error'), tone: Tone.SEVERITY, severity: Severity.CRITICAL};
    // Beside other segments a short mark, so N vendors loading don't spell it N times.
    const spoken = _('Loading…');
    return {text: alone ? spoken : LOADING_MARK, spoken, tone: Tone.PLAIN, severity: null};
}

// The accessible name of the whole panel button; `segments` are `{name, spoken}`.
export function panelName(segments) {
    return segments.length > 0 ? `AI Usage Bar: ${segments.map(({name, spoken}) => `${name} ${spoken}`).join(', ')}` : 'AI Usage Bar';
}

// The id of the span holding `x`, else of the horizontally nearest one (a
// click in a gap or the button's padding still means a segment); null with
// no spans. Spans are half-open, so a shared edge belongs to the right one.
export function nearestSegment(x, spans) {
    let best = null;
    let bestDistance = Infinity;
    for (const s of spans) {
        const distance = x < s.x ? s.x - x : Math.max(0, x - (s.x + s.width) + 1);
        if (distance < bestDistance) {
            best = s.id;
            bestDistance = distance;
        }
    }
    return best;
}
