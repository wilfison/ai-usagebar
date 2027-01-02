import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {loginPath, readConfig} from '../lib/config.js';
import {detect, DETECTABLE, DETECT_REVISION, DETECT_REVISION_KEY} from '../lib/detect.js';
import {exists, isCancelled} from '../lib/gio-file.js';

// Whether the login file is there; its content is never read. One that cannot
// be told counts as absent, and does not stop the others.
async function hasLogin(id, config, cancellable) {
    try {
        return await exists(Gio.File.new_for_path(loginPath(id, config)), cancellable);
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
export async function autoEnable(settings, cancellable, isUnread) {
    const isTouched = id => settings.get_user_value(`${id}-enabled`) !== null;
    try {
        const config = readConfig(settings);
        const plan = await detect({
            known: settings.get_strv('detected-vendors'),
            revision: settings.get_int(DETECT_REVISION_KEY),
            touched: DETECTABLE.filter(isTouched),
            config,
            getenv: GLib.getenv,
            hasLogin: id => hasLogin(id, config, cancellable),
            isUnread,
        });
        if (cancellable.is_cancelled())
            return;
        // A switch used while the files were looked up is the user's.
        const enable = plan.enable.filter(id => !isTouched(id));
        for (const id of enable)
            settings.set_boolean(`${id}-enabled`, true);
        settings.set_strv('detected-vendors', plan.known);
        settings.set_int(DETECT_REVISION_KEY, DETECT_REVISION);
        if (enable.length)
            console.debug(`ai-usagebar: auto-enabled ${enable.join(', ')}`);
    } catch (e) {
        if (!isCancelled(e))
            console.warn(`ai-usagebar: vendor detection failed: ${e}`);
    }
}
