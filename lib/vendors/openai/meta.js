// OpenAI: what the shell and the prefs process both need to know.
import {sw, entry} from '../../prefs-rows.js';

export const META = Object.freeze({
    id: 'openai',
    label: 'OpenAI',
    dashboardUrl: 'https://chatgpt.com/codex/settings/usage',
    detectable: ['login'],
    config: r => ({enabled: r.bool('enabled'), codexAuthPath: r.optStr('codex-auth-path')}),
    prefs: _ => [{
        // Translators: "OpenAI" is a brand name, usually keep untranslated.
        title: _('OpenAI'),
        description: _('Codex auth path: empty uses ~/.codex/auth.json.'),
        rows: [sw('openai-enabled', _('Enabled')), entry('openai-codex-auth-path', _('Codex auth path'))],
    }],
});
