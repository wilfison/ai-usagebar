import GLib from 'gi://GLib';

import {readConfig} from '../lib/config.js';
import {detect, DETECTABLE} from '../lib/detect.js';

// One detection pass (lib/detect.js): turns on the vendors found with a local
// credential and records every vendor considered. Synchronous and local
// (env vars and settings only), so enable() runs it before the first poll.
// Never throws.
export function autoEnable(settings) {
    try {
        // A vendor the user switched off before detection existed counts as
        // already considered, so the first pass after an upgrade keeps it off.
        const optedOut = DETECTABLE.filter(id => settings.get_user_value(`${id}-enabled`)?.get_boolean() === false);
        const plan = detect({
            known: [...settings.get_strv('detected-vendors'), ...optedOut],
            config: readConfig(settings),
            getenv: GLib.getenv,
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
