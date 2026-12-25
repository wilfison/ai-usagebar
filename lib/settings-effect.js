// The keys only the desktop widget's drawing reads.
const REPAINT_ONLY = new Set([
    'widget-layout', 'widget-show-details', 'widget-corner', 'widget-monitor', 'widget-margin-x', 'widget-margin-y',
]);

// What the GSettings keys changed in one main-loop turn (a reset, a prefs
// page writing two keys) ask of the controller, each at most once.
// `primary-vendor` is handled before this: it first forces `active-vendor`,
// whose own change lands here. Any other key re-resolves the poll set and
// repaints the cards (sync), but for those that only change how the desktop
// widget is drawn (repaint).
export function settingsEffects(keys) {
    const out = {interval: false, updateCheck: false, sync: false, repaint: false};
    for (const key of keys) {
        if (key === 'refresh-interval')
            out.interval = true;
        else if (key === 'update-check-enabled' || key === 'update-install-enabled')
            out.updateCheck = true;
        else if (REPAINT_ONLY.has(key))
            out.repaint = true;
        else
            out.sync = true;
    }
    return out;
}
