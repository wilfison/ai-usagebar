// Moonshot: what the shell and the prefs process both need to know.
import {keyGroup, regionRow, tankRow} from '../../prefs-rows.js';

export const META = Object.freeze({
    id: 'moonshot',
    label: 'Moonshot',
    dashboardUrl: {global: 'https://platform.kimi.ai/console', cn: 'https://platform.kimi.com/console'},
    detectable: ['key'],
    secrets: ['moonshot-api-key'],
    refetchOn: ['moonshot-region'],
    config: r => ({...r.keyed(), region: r.str('region'), displayLimit: r.tank()}),
    prefs: _ => [
        // Translators: "Moonshot" is a brand name, usually keep untranslated.
        keyGroup('moonshot', _('Moonshot'), _, {optIn: true, extra: [regionRow('moonshot', _), tankRow('moonshot', _)]}),
    ],
});
