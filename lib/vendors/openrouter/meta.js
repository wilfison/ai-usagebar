// OpenRouter: what the shell and the prefs process both need to know.
import {entry, password, keyGroup} from '../../prefs-rows.js';

export const META = Object.freeze({
    id: 'openrouter',
    label: 'OpenRouter',
    dashboardUrl: 'https://openrouter.ai/activity',
    detectable: true,
    secrets: ['openrouter-api-key', 'openrouter-management-key'],
    config: r => ({
        ...r.keyed(),
        managementKeyEnv: r.optStr('management-key-env'),
        managementKey: r.optStr('management-key'),
    }),
    prefs: _ => [
        // Translators: "OpenRouter" is a brand name, usually keep untranslated.
        keyGroup('openrouter', _('OpenRouter'), _),
        {
            title: _('Recent models'),
            description: _('Optional. A management key lists the two most recently used models; it is sent only to the activity endpoint, never with usage requests.'),
            rows: [
                entry('openrouter-management-key-env', _('Management key env var')),
                password('openrouter-management-key', _('Management key (inline)')),
            ],
        },
    ],
});
