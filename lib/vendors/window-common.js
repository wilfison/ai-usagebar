// A vendor's usage windows, declared once in `<vendor>/windows.js` and read
// by its section, notifications, peak and placeholders. An entry is
// `{key, icon, label, name?, notifyKey?, shared?, fallbackMs?, suffixes?}`:
// `key` is the snapshot field, `label` takes the translator (so the literal
// stays inside `_()`), `name` the placeholder name, `shared` the cross-vendor
// `session` / `weekly` keys it also fills, `suffixes` its own token suffixes.
import {pacedWindowRow} from './section-common.js';
import {windowFields, setWindowPlaceholders, peakOf, windowOf, missingFields, checkMissing, SHARED_SUFFIXES, WINDOW_SUFFIXES} from './placeholder-common.js';

function present(windows, snapshot) {
    return windows.map(def => [def, snapshot[def.key]]).filter(([, win]) => win);
}

// One popup row per window the snapshot carries; `ctx` is the render context
// (renderCtx), plus `footnote`.
export function windowRows(windows, snapshot, {now, theme, _, footnote = true}) {
    return present(windows, snapshot)
        .map(([def, win]) => pacedWindowRow({icon: def.icon, title: def.label(_), win, now, theme, _, footnote}));
}

// `needsReset` keeps only the windows that state when they reset.
export function windowNotifyRows(windows, snapshot, {_}, {needsReset = false} = {}) {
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
    return missingFields(missing, now, def.fallbackMs);
}

// `<prefix>_<name>_*` (`suffixes`) for every window, then the shared keys
// (`sharedSuffixes`) of those with `shared`. A window the snapshot lacks
// reads as `missing` (see Missing; required, as it is public); the shared
// keys may differ through `sharedMissing`.
export function windowPlaceholders(m, windows, snapshot, {now}, {prefix, missing, sharedMissing = missing, suffixes = WINDOW_SUFFIXES, sharedSuffixes = SHARED_SUFFIXES}) {
    // Checked on every call, not only when a window is absent, so a vendor
    // that forgets it fails in its first test.
    checkMissing(missing);
    checkMissing(sharedMissing);
    for (const def of windows)
        setWindowPlaceholders(m, `${prefix}_${def.name ?? def.key}`, fieldsOf(def, snapshot[def.key], now, missing), def.suffixes ?? suffixes);
    for (const def of windows.filter(d => d.shared))
        setWindowPlaceholders(m, def.shared, fieldsOf(def, snapshot[def.key], now, sharedMissing), sharedSuffixes);
}
