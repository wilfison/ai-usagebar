// Kimi: what the shell and the prefs process both need to know.
import {entry, keyGroup, regionRow} from '../../prefs-rows.js';

export const META = Object.freeze({
    id: 'kimi',
    label: 'Kimi',
    // `auto` as in endpointsOf(): mainland China unless the CLI says otherwise.
    dashboardUrl: {
        global: 'https://www.kimi.ai/code/console',
        cn: 'https://www.kimi.com/code/console',
        auto: 'https://www.kimi.com/code/console',
    },
    detectable: ['key', 'login'],
    secrets: ['kimi-api-key'],
    config: r => ({...r.keyed(), credentialsPath: r.optStr('credentials-path'), region: r.str('region')}),
    refetchOn: ['kimi-region'],
    prefs: _ => [{
        // Translators: "Kimi" is a brand name, usually keep untranslated.
        ...keyGroup('kimi', _('Kimi'), _, {
            optIn: true,
            extra: [entry('kimi-credentials-path', _('Credentials path')), regionRow('kimi', _, {auto: true})],
        }),
        // Translators: "Kimi Code" is a command line tool, usually keep untranslated.
        description: _('Disabled by default. Needs an API key or, without one, a Kimi Code login. Credentials path: empty uses ~/.kimi-code/credentials/kimi-code.json. The automatic region follows Kimi Code.'),
    }],
});
