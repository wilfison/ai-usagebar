// A vendor's usage windows, declared once in `<vendor>/windows.js` and read
// by its section, notifications, peak and placeholders. An entry is
// `{key, icon, label, name?, notifyKey?, shared?, fallbackMs?}`: `key` is the
// snapshot field, `label` takes the translator (so the literal stays inside
// `_()`), `name` the placeholder name, `shared` the cross-vendor `session` /
// `weekly` keys it also fills.
import {pacedWindowRow} from './section-common.js';
import {windowFields, setWindowPlaceholders, peakOf, windowOf, NO_WINDOW, EMPTY_FIELDS, SHARED_SUFFIXES} from './placeholder-common.js';

function present(windows, snapshot) {
    return windows.map(def => [def, snapshot[def.key]]).filter(([, win]) => win);
}

// One popup row per window the snapshot carries.
export function windowRows(windows, snapshot, {now, theme, _ = (s) => s, footnote = true}) {
    return present(windows, snapshot)
        .map(([def, win]) => pacedWindowRow({icon: def.icon, title: def.label(_), win, now, theme, _, footnote}));
}

// `needsReset` keeps only the windows that state when they reset.
export function windowNotifyRows(windows, snapshot, _ = (s) => s, {needsReset = false} = {}) {
    return present(windows, snapshot)
        .filter(([, win]) => !needsReset || win.resetsAt)
        .map(([def, win]) => ({key: def.notifyKey ?? def.key, label: def.label(_), percent: win.utilizationPct, resetsAt: win.resetsAt, ...windowOf(win)}));
}

// The highest window. With `skipZero` a window at 0% never wins, so an
// all-zero peak has no reset; without it the first window present does.
export function windowPeak(windows, snapshot, {skipZero = false} = {}) {
    return peakOf(present(windows, snapshot)
        .filter(([, win]) => !skipZero || win.utilizationPct > 0)
        .map(([, win]) => ({percent: win.utilizationPct, resetsAt: win.resetsAt})));
}

function fieldsOf(def, win, now, missing) {
    if (win)
        return windowFields(win, now, win.windowMs ?? def.fallbackMs);
    return missing === 'zero' ? windowFields(NO_WINDOW, now, def.fallbackMs) : EMPTY_FIELDS;
}

// `<prefix>_<name>_*` for every window, then the shared keys. A window the
// snapshot lacks is `missing`: 'blank' (empty strings) or 'zero' (0%, no
// reset); the shared keys may differ through `sharedMissing`.
export function windowPlaceholders(m, windows, snapshot, now, {prefix, missing = 'blank', sharedMissing = missing, sharedSuffixes = SHARED_SUFFIXES}) {
    for (const def of windows)
        setWindowPlaceholders(m, `${prefix}_${def.name ?? def.key}`, fieldsOf(def, snapshot[def.key], now, missing));
    for (const def of windows.filter(d => d.shared))
        setWindowPlaceholders(m, def.shared, fieldsOf(def, snapshot[def.key], now, sharedMissing), sharedSuffixes);
}
