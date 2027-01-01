import system from 'system';

import {systemLocale} from '../../lib/system-locale.js';
import {describe, it, assertEqual, summary} from '../_assert.js';

const of = (env, category = 'LC_NUMERIC') => systemLocale(category, name => env[name] ?? null);

describe('systemLocale', () => {
    it('LC_ALL, then the category, then LANG', () => {
        const env = {LANG: 'en_US.UTF-8', LC_NUMERIC: 'pt_BR.UTF-8', LC_TIME: 'de_DE.UTF-8'};
        assertEqual(of(env), 'pt-BR');
        assertEqual(of(env, 'LC_TIME'), 'de-DE');
        assertEqual(of({LANG: 'en_US.UTF-8'}), 'en-US');
        assertEqual(of({...env, LC_ALL: 'fr_FR.UTF-8'}), 'fr-FR');
        assertEqual(of({LANG: 'en_US.UTF-8', LC_NUMERIC: ''}), 'en-US');
    });
    it('drops the codeset and keeps the script of the modifier', () => {
        assertEqual(of({LANG: 'de_DE@euro'}), 'de-DE');
        assertEqual(of({LANG: 'sr_RS.UTF-8@latin'}), 'sr-Latn-RS');
        assertEqual(of({LANG: 'sr_RS@latin'}), 'sr-Latn-RS');
        assertEqual(of({LANG: 'sr_RS.UTF-8'}), 'sr-RS');
        assertEqual(of({LANG: 'eo'}), 'eo');
    });
    it('no usable locale leaves it to Intl', () => {
        for (const LANG of ['C', 'C.UTF-8', 'POSIX', '', 'not a locale'])
            assertEqual(of({LANG}), undefined, LANG);
        assertEqual(of({}), undefined);
    });
});

system.exit(summary());
