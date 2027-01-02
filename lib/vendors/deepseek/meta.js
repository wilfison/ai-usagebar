// DeepSeek: what the shell and the prefs process both need to know.
import {keyGroup, currencyRow, tankRow} from '../../prefs-rows.js';

export const META = Object.freeze({
    id: 'deepseek',
    label: 'DeepSeek',
    brandColor: '#4d6bfe',
    dashboardUrl: 'https://platform.deepseek.com/usage',
    detectable: ['key'],
    secrets: ['deepseek-api-key'],
    refetchOn: ['deepseek-currency'],
    config: r => ({...r.keyed(), currency: r.str('currency'), displayLimit: r.tank()}),
    // Translators: "DeepSeek" is a brand name, usually keep untranslated.
    prefs: _ => [keyGroup('deepseek', _('DeepSeek'), _, {optIn: true, extra: [currencyRow('deepseek', _), tankRow('deepseek', _)]})],
});
