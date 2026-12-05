// DeepSeek: what the shell and the prefs process both need to know.
import {keyGroup, tankRow} from '../../prefs-rows.js';

export const META = Object.freeze({
    id: 'deepseek',
    label: 'DeepSeek',
    detectable: true,
    secrets: ['deepseek-api-key'],
    config: r => ({...r.keyed(), displayLimit: r.tank()}),
    // Translators: "DeepSeek" is a brand name, usually keep untranslated.
    prefs: _ => [keyGroup('deepseek', _('DeepSeek'), _, {optIn: true, extra: [tankRow('deepseek', _)]})],
});
