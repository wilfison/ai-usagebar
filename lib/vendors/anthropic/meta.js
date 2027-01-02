// Anthropic: what the shell and the prefs process both need to know.
import {validateModelWindows} from '../../context/parser.js';
import {sw, entry, RowType} from '../../prefs-rows.js';

export const META = Object.freeze({
    id: 'anthropic',
    label: 'Anthropic',
    brandColor: '#d97757',
    dashboardUrl: 'https://claude.ai/settings/usage',
    detectable: ['login'],
    config: r => ({enabled: r.bool('enabled'), credentialsPath: r.optStr('credentials-path')}),
    prefs: _ => [
        {
            // Translators: "Anthropic" is a brand name, usually keep untranslated.
            title: _('Anthropic'),
            description: _('Credentials path: empty uses ~/.claude/.credentials.json.'),
            rows: [sw('anthropic-enabled', _('Enabled')), entry('anthropic-credentials-path', _('Credentials path'))],
        },
        {
            title: _('Context monitor'),
            description: _('Lists recent Claude Code sessions in the Claude section, with how much of the context window each one used, and how many are working or waiting for you. Transcripts and session states are read only while this is on.'),
            rows: [
                sw('context-enabled', _('Show session context')),
                entry('context-projects-path', _('Projects directory (empty: ~/.claude/projects)')),
                {
                    type: RowType.SPIN,
                    key: 'context-window-tokens',
                    title: _('Default context window (tokens)'),
                    subtitle: _('0 shows raw token counts instead of a percentage'),
                    step: 1000,
                    page: 100000,
                },
                {
                    ...entry('context-model-windows', _('Window per model (JSON, e.g. {"claude-opus-5": 1000000})')),
                    validate: validateModelWindows,
                },
            ],
        },
    ],
});
