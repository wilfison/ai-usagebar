// What the GSettings keys changed in one main-loop turn (a reset, a prefs
// page writing two keys) ask of the indicator, each at most once.
// `primary-vendor` is handled before this: it first forces `active-vendor`,
// whose own change lands here. Any other key re-resolves the poll set and
// repaints the cards (sync); a color also rebuilds the theme.
export function settingsEffects(keys) {
    const out = {interval: false, updateCheck: false, sync: false, rebuildTheme: false};
    for (const key of keys) {
        if (key === 'refresh-interval') {
            out.interval = true;
        } else if (key === 'update-check-enabled') {
            out.updateCheck = true;
        } else {
            out.sync = true;
            out.rebuildTheme ||= key.startsWith('color-');
        }
    }
    return out;
}
