// Mistral: what the shell and the prefs process both need to know.
import {keyGroup} from '../../prefs-rows.js';

export const META = Object.freeze({
    id: 'mistral',
    label: 'Mistral',
    brandColor: '#fa520f',
    dashboardUrl: 'https://console.mistral.ai/usage',
    detectable: ['key'],
    secrets: ['mistral-api-key'],
    config: r => r.keyed(),
    prefs: _ => [{
        // Translators: "Mistral" is a brand name, usually keep untranslated.
        ...keyGroup('mistral', _('Mistral'), _, {optIn: true}),
        description: _('Disabled by default. The key must be allowed to read billing usage: the organization needs the see_org_inference_usage permission.'),
    }],
});
