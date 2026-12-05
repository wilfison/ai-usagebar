// Kimi: what the shell and the prefs process both need to know.
import {keyGroup} from '../../prefs-rows.js';

export const META = Object.freeze({
    id: 'kimi',
    label: 'Kimi',
    detectable: true,
    secrets: ['kimi-api-key'],
    config: r => r.keyed(),
    // Translators: "Kimi" is a brand name, usually keep untranslated.
    prefs: _ => [keyGroup('kimi', _('Kimi'), _, {optIn: true})],
});
