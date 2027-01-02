// Grok (xAI): what the shell and the prefs process both need to know.
import {keyGroup, entry, tankRow} from '../../prefs-rows.js';
import {isTeamId} from './team.js';

// `validate` gives the row an apply button, so the id is saved (and fetched,
// see `refetchOn`) whole instead of letter by letter.
function teamRow(_) {
    return {
        ...entry('grok-team-id', _('Team ID (organization keys only)')),
        validate: text => (text === '' || isTeamId(text) ? [] : [_('Not a team ID: it must be a UUID.')]),
    };
}

export const META = Object.freeze({
    id: 'grok',
    label: 'Grok (xAI)',
    dashboardUrl: 'https://console.x.ai/team/default/billing',
    detectable: ['key'],
    secrets: ['grok-api-key'],
    refetchOn: ['grok-team-id'],
    config: r => ({...r.keyed(), teamId: r.optStr('team-id'), displayLimit: r.tank()}),
    prefs: _ => [
        {
            // Translators: "Grok (xAI)" is a brand name, usually keep untranslated.
            ...keyGroup('grok', _('Grok (xAI)'), _, {extra: [teamRow(_), tankRow('grok', _)]}),
            // Translators: "Settings" and "Management Keys" are pages of the xAI console, in English there.
            description: _('Disabled by default; requires an xAI management key (console.x.ai, Settings, Management Keys), not an inference API key.'),
        },
    ],
});
