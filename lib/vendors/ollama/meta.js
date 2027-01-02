// Ollama: what the shell and the prefs process both need to know.
import {entry, keyGroup} from '../../prefs-rows.js';

export const META = Object.freeze({
    id: 'ollama',
    label: 'Ollama',
    dashboardUrl: 'https://ollama.com/settings',
    detectable: ['key'],
    secrets: ['ollama-api-key'],
    config: r => ({...r.keyed(), plan: r.optStr('plan')}),
    prefs: _ => [
        // Translators: "Ollama" is a brand name, usually keep untranslated.
        keyGroup('ollama', _('Ollama Cloud'), _, {optIn: true, extra: [entry('ollama-plan', _('Plan name (optional)'))]}),
    ],
});
