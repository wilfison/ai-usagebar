import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';

import {decide, parseState, serializeState, Urgency, NOTIFIED_FILE} from '../lib/notify.js';
import {Mood} from '../lib/mood.js';
import {vendorLabel} from '../lib/vendors.js';
import {mascotIcon} from './extensionIcon.js';

// Desktop notifications: usage thresholds, expiring reset credits and, through
// deliver(), a new release. Owned by the extension, not the indicator, so a
// panel move keeps the delivered ones.
export class Notifier {
    // `onOpenVendor(id)` runs when a usage notification is clicked.
    constructor(extensionPath, onOpenVendor) {
        this._path = extensionPath;
        this._onOpenVendor = onOpenVendor;
        this._source = null;
        this._shown = new Set();    // the `once` keys delivered
        this._destroyed = false;
    }

    // Only a fresh fetch notifies: a stale fallback or the TTL fast path
    // re-reports numbers that were already judged.
    // `trend` is the vendor's usage trend before this reading, or null.
    async maybeNotify(adapter, cache, res, config, trend = null) {
        if (!res.ok || !res.fromNetwork || !config.notifications.enabled)
            return;
        try {
            const vendor = vendorLabel(adapter.id, config);
            const {fired, state} = decide({
                vendor,
                rows: adapter.notifyRows(res.snapshot, {_}),
                credits: adapter.resetCredits(res.snapshot),
                threshold: config.notifications.threshold,
                unusedAlert: config.notifications.unusedAlert,
                trend,
                previous: parseState(await cache.readText(NOTIFIED_FILE)),
                now: new Date(),
                _,
            });
            await this.deliver(fired, {
                save: () => cache.writeText(NOTIFIED_FILE, serializeState(state)),
                onActivate: () => this._onOpenVendor(adapter.id),
            });
        } catch (e) {
            console.warn(`ai-usagebar: notification check failed: ${e}`);
        }
    }

    // Shows `notifications` ({title, body, urgency, mood}) after `save()` has stored
    // the caller's dedupe state, so a failed save throws and skips them instead
    // of repeating them on every poll. One of them carries the sound for the
    // lot, which the shell plays with its banner. `onActivate` runs when a
    // notification is clicked, and each of `actions` ({label, onActivate}) is a
    // button. Two callers racing with the same `once` key (the view is rebuilt
    // mid-save) show it one time.
    async deliver(notifications, {save, onActivate = null, actions = [], once = null}) {
        if (this._destroyed)
            return;
        await save();
        // The save is async: disable() may have run meanwhile.
        if (this._destroyed || (once !== null && this._shown.has(once)))
            return;
        if (once !== null)
            this._shown.add(once);
        // A critical one first: the shell shows it, alone, in Do Not Disturb.
        const loud = Math.max(0, notifications.findIndex(({urgency}) => urgency === Urgency.CRITICAL));
        for (const [i, {title, body, urgency, mood = Mood.HAPPY}] of notifications.entries()) {
            const source = this._notificationSource();
            const notification = new MessageTray.Notification({
                source,
                title,
                body,
                gicon: mascotIcon(this._path, mood),
                urgency: urgency === Urgency.CRITICAL ? MessageTray.Urgency.CRITICAL : MessageTray.Urgency.NORMAL,
                sound: i === loud ? new MessageTray.Sound(null, 'message-new-instant') : null,
            });
            if (onActivate)
                notification.connect('activated', () => onActivate());
            // A button destroys the notification without 'activated'.
            for (const action of actions)
                notification.addAction(action.label, () => action.onActivate());
            source.addNotification(notification);
        }
    }

    // One tray source for the extension; the shell destroys it once its last
    // notification is gone, so it is rebuilt on demand.
    _notificationSource() {
        if (!this._source) {
            this._source = new MessageTray.Source({title: 'AI Usage Bar', icon: this._sourceIcon()});
            this._source.connect('destroy', () => {
                this._source = null;
            });
            Main.messageTray.add(this._source);
        }
        return this._source;
    }

    _sourceIcon() {
        return mascotIcon(this._path, Mood.HAPPY, {symbolic: true});
    }

    destroy() {
        this._destroyed = true;
        this._source?.destroy();
        this._source = null;
    }
}
