import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {anthropicCredsPath, codexAuthPath, readConfig} from '../lib/config.js';
import {detect, DETECTABLE} from '../lib/detect.js';

// A regular file the user can read; any failure reads as absent.
function readable(path) {
    return new Promise(resolve => {
        try {
            Gio.File.new_for_path(path).query_info_async('standard::type,access::can-read',
                Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, null, (file, res) => {
                    try {
                        const info = file.query_info_finish(res);
                        resolve(info.get_file_type() === Gio.FileType.REGULAR &&
                            info.get_attribute_boolean('access::can-read'));
                    } catch (_) {
                        resolve(false);
                    }
                });
        } catch (_) {
            resolve(false);
        }
    });
}

// One detection pass (lib/detect.js): turns on the vendors found with a local
// credential and records every vendor considered. Never rejects.
export async function autoEnable(settings) {
    try {
        const config = readConfig(settings);
        // A vendor the user switched off before detection existed counts as
        // already considered, so the first pass after an upgrade keeps it off.
        const optedOut = DETECTABLE.filter(id => settings.get_user_value(`${id}-enabled`)?.get_boolean() === false);
        const plan = await detect({
            known: [...settings.get_strv('detected-vendors'), ...optedOut],
            config,
            getenv: GLib.getenv,
            readable,
            files: {anthropic: anthropicCredsPath(config), openai: codexAuthPath(config)},
        });
        for (const id of plan.enable)
            settings.set_boolean(`${id}-enabled`, true);
        settings.set_strv('detected-vendors', plan.known);
        if (plan.enable.length)
            console.debug(`ai-usagebar: auto-enabled ${plan.enable.join(', ')}`);
    } catch (e) {
        console.warn(`ai-usagebar: vendor detection failed: ${e}`);
    }
}
