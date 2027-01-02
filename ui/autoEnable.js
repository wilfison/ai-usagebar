import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {loginPath, readConfig} from '../lib/config.js';
import {detect, DETECTABLE, DETECT_REVISION, DETECT_REVISION_KEY} from '../lib/detect.js';
import {exists, isCancelled} from '../lib/gio-file.js';
import {sleep} from '../lib/oauth/dir-lock.js';

// A path on a network mount may never answer, and the first poll waits.
const LOOKUP_MS = 3000;

// Whether the login file is there; its content is never read. One that cannot
// be told by the time `late` resolves counts as absent, and does not stop the others.
async function hasLogin(id, path, {lookup, late, cancellable}) {
    try {
        const found = await Promise.race([lookup(Gio.File.new_for_path(path), cancellable), late]);
        if (found === undefined && !cancellable.is_cancelled())
            throw new Error('no answer');
        return found === true;
    } catch (e) {
        if (isCancelled(e))
            throw e;
        console.warn(`ai-usagebar: looking for the login of ${id} failed: ${e.message}`);
        return false;
    }
}

// One detection pass (lib/detect.js): turns on the vendors found with a local
// credential and records the ones considered. Local (env vars, settings and
// whether a file exists), so enable() waits for it before the first poll.
// `isUnread` as detect() takes it. Never rejects; once cancelled it writes nothing.
export async function autoEnable(settings, cancellable, isUnread, {lookup = exists, lookupMs = LOOKUP_MS} = {}) {
    const isTouched = id => settings.get_user_value(`${id}-enabled`) !== null;
    const record = () => ({known: settings.get_strv('detected-vendors'), revision: settings.get_int(DETECT_REVISION_KEY)});
    try {
        const config = readConfig(settings);
        const before = record();
        const late = sleep(lookupMs, cancellable);
        const plan = await detect({
            ...before,
            touched: DETECTABLE.filter(isTouched),
            config,
            getenv: GLib.getenv,
            hasLogin: id => hasLogin(id, loginPath(id, config), {lookup, late, cancellable}),
            isUnread,
        });
        if (cancellable.is_cancelled())
            return;
        // Reset while the files were looked up: the plan is of settings now gone.
        if (JSON.stringify(record()) !== JSON.stringify(before)) {
            await autoEnable(settings, cancellable, isUnread, {lookup, lookupMs});
            return;
        }
        // A switch used meanwhile is the user's.
        const enable = plan.enable.filter(id => !isTouched(id));
        for (const id of enable)
            settings.set_boolean(`${id}-enabled`, true);
        if (plan.known.join() !== before.known.join())
            settings.set_strv('detected-vendors', plan.known);
        if (before.revision !== DETECT_REVISION)
            settings.set_int(DETECT_REVISION_KEY, DETECT_REVISION);
        if (enable.length)
            console.debug(`ai-usagebar: auto-enabled ${enable.join(', ')}`);
    } catch (e) {
        if (!isCancelled(e))
            console.warn(`ai-usagebar: vendor detection failed: ${e}`);
    }
}
