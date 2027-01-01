import system from 'system';

import {
    validateMapping, mappingKey, providerName, urlProblem, urlQuerySecrets, urlHasQuery, isHeaderName, parseExtraHeaders, parseMapping, requestHeaders, requestKey, authHeaderOf,
    DEFAULT_AUTH_HEADER,
} from '../../../../lib/vendors/custom/mapping.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../../../_assert.js';

describe('validateMapping', () => {
    const valid = {metrics: [{label: 'Requests', used: '/u', limit: '/l', windowSecs: 3600}], texts: [{label: 'Region', value: '/r'}]};

    it('accepts a valid mapping', () => assertDeepEqual(validateMapping(valid), []));

    it('needs at least one metric or text', () => {
        assertEqual(validateMapping({}).length, 1);
        assertEqual(validateMapping({metrics: [], texts: []}).length, 1);
        assertEqual(validateMapping(null).length, 1);
    });

    it('rejects invalid pointers', () => {
        assertEqual(validateMapping({metrics: [{label: 'A', percent: 'p'}]}).length > 0, true);
        assertEqual(validateMapping({planPath: '', texts: [{label: 'A', value: '/v'}]}).length > 0, true);
        assertEqual(validateMapping({texts: [{label: 'A', value: ''}]}).length > 0, true);
    });

    it('percent cannot coexist with used/limit, and one of them is required', () => {
        assertEqual(validateMapping({metrics: [{label: 'A', percent: '/p', used: '/u', limit: '/l'}]}).length > 0, true);
        assertEqual(validateMapping({metrics: [{label: 'A', used: '/u'}]}).length > 0, true);
    });

    it('labels are 1–64 characters, without controls, and unique', () => {
        assertEqual(validateMapping({texts: [{label: '', value: '/v'}]}).length > 0, true);
        assertEqual(validateMapping({texts: [{label: 'x'.repeat(65), value: '/v'}]}).length > 0, true);
        assertEqual(validateMapping({texts: [{label: 'a\tb', value: '/v'}]}).length > 0, true);
        const dup = validateMapping({metrics: [{label: 'Same', percent: '/p'}], texts: [{label: 'Same', value: '/v'}]});
        assertEqual(dup.some(e => e.includes('used twice')), true);
    });

    it('windowSecs must be an integer of at least 60', () => {
        assertEqual(validateMapping({metrics: [{label: 'A', percent: '/p', windowSecs: 59}]}).length > 0, true);
        assertEqual(validateMapping({metrics: [{label: 'A', percent: '/p', windowSecs: 90.5}]}).length > 0, true);
        assertDeepEqual(validateMapping({metrics: [{label: 'A', percent: '/p', windowSecs: 60}]}), []);
    });
});

describe('providerName', () => {
    it('trims, defaults to Custom, caps at 48', () => {
        assertEqual(providerName('  Team API  '), 'Team API');
        assertEqual(providerName(''), 'Custom');
        assertEqual(providerName('é'.repeat(50)).length, 48);
    });
});

describe('isHeaderName', () => {
    it('accepts a token and refuses anything else', () => {
        assertEqual(isHeaderName('X-Api-Key'), true);
        assertEqual(isHeaderName('Authorization'), true);
        assertEqual(isHeaderName('X Api Key'), false);
        assertEqual(isHeaderName('X-Key:'), false);
        assertEqual(isHeaderName(''), false);
    });
});

describe('urlProblem', () => {
    it('accepts https', () => assertEqual(urlProblem('https://api.example.com/usage', false), null));
    it('refuses http unless allowed', () => {
        assertEqual(urlProblem('http://localhost:8765/usage', false).includes('http://'), true);
        assertEqual(urlProblem('http://localhost:8765/usage', true), null);
    });
    it('refuses other schemes, user:pass@ and a missing host', () => {
        assertEqual(urlProblem('ftp://example.com', true) !== null, true);
        assertEqual(urlProblem('https://user:pass@example.com/x', false).includes('user name'), true);
        assertEqual(urlProblem('https://token@example.com/x', false) !== null, true);
        assertEqual(urlProblem('https:///usage', false).includes('host'), true);
        assertEqual(urlProblem('https://:443/usage', false).includes('host'), true);
    });
    it('refuses a relative or empty URL', () => {
        assertEqual(urlProblem('', false) !== null, true);
        assertEqual(urlProblem('example.com/usage', false) !== null, true);
    });
    it('never echoes the URL', () => {
        assertEqual(urlProblem('https://secret:pw@example.com', false).includes('secret'), false);
    });
});

describe('urlQuerySecrets', () => {
    const CASES = [
        ['one value', 'https://h.example/u?token=abcdefghijkl', ['abcdefghijkl']],
        ['two values', 'https://h.example/u?key=abcdefghijkl&team=mnopqrstuv', ['abcdefghijkl', 'mnopqrstuv']],
        ['a repeated value, once', 'https://h.example/u?a=abcdefgh&b=abcdefgh', ['abcdefgh']],
        ['a short value is left out', 'https://h.example/u?page=2&k=abcdefg', []],
        ['a value with an = in it', 'https://h.example/u?t=abcdefgh==', ['abcdefgh==', 'abcdefgh%3D%3D']],
        ['a query with no =', 'https://h.example/u?abcdefghijkl', ['abcdefghijkl']],
        ['a bare token beside a pair', 'https://h.example/u?abcdefghijkl&page=2', ['abcdefghijkl']],
        ['a percent-encoded value, both forms', 'https://h.example/u?t=abcd%2Fefgh%3D', ['abcd%2Fefgh%3D', 'abcd/efgh=']],
        ['lower-case escapes, sent in upper case', 'https://h.example/u?t=abcd%2fefgh', ['abcd%2fefgh', 'abcd%2Fefgh', 'abcd/efgh']],
        ['a +, which a form reads as a space', 'https://h.example/u?t=abcd+efgh', ['abcd+efgh', 'abcd efgh', 'abcd%2Befgh']],
        ['a bare token with its padding', 'https://h.example/u?dG9rZW4xMjM0==', ['dG9rZW4xMjM0==', 'dG9rZW4xMjM0%3D%3D']],
        ['a decoded form too short to redact', 'https://h.example/u?t=%41%42%43', ['%41%42%43']],
        ['a non-ASCII character beside a reserved one', 'https://h.example/u?t=ab/cdçefgh', ['ab/cdçefgh', 'ab/cd%C3%A7efgh', 'ab%2Fcd%C3%A7efgh']],
        ['an escape of a plain character, sent decoded', 'https://h.example/u?t=abcd%7eef%2fgh', ['abcd%7eef%2fgh', 'abcd~ef%2Fgh', 'abcd~ef/gh']],
        ['a malformed %', 'https://h.example/u?t=abcdefgh%zz', ['abcdefgh%zz']],
        ['no query', 'https://h.example/usage/abcdefghijkl', []],
        ['a lone ?', 'https://h.example/u?', []],
        ['a ? in the fragment', 'https://h.example/u#frag?t=abcdefghijkl', []],
        ['a fragment after the query', 'https://h.example/u?t=abcdefgh#ijklmnopqr', ['abcdefgh']],
        ['no URL', null, []],
    ];
    for (const [name, url, expected] of CASES)
        it(name, () => assertDeepEqual(urlQuerySecrets(url), expected));
});

describe('urlHasQuery', () => {
    for (const [url, expected] of [
        ['https://h.example/u?a=b', true],
        ['https://h.example/u?token', true],
        ['https://h.example/u?', false],
        ['https://h.example/u?#frag', false],
        ['https://h.example/u#frag?x', false],
        ['https://h.example/u', false],
        ['', false],
    ])
        it(`${url || 'an empty URL'} -> ${expected}`, () => assertEqual(urlHasQuery(url), expected));
});

describe('parseExtraHeaders', () => {
    it('empty is none', () => assertDeepEqual(parseExtraHeaders('  ', 'Authorization'), {}));
    it('an object of strings', () => assertDeepEqual(parseExtraHeaders('{"X-Team":"core"}', 'Authorization'), {'X-Team': 'core'}));
    it('invalid JSON, a non-object, non-string values or bad names → null', () => {
        for (const bad of ['{', '[]', '"x"', '{"X":1}', '{"Bad Name":"x"}', '{"X":"a\\nb"}'])
            assertEqual(parseExtraHeaders(bad, 'Authorization'), null, bad);
    });
    it('repeating the auth header (any case) → null', () => {
        assertEqual(parseExtraHeaders('{"authorization":"x"}', 'Authorization'), null);
        assertEqual(parseExtraHeaders('{"X-Api-Key":"x"}', 'x-api-key'), null);
    });
});

describe('parseMapping', () => {
    it('a valid mapping', () => assertEqual(parseMapping('{"texts":[{"label":"R","value":"/r"}]}').texts.length, 1));
    it('empty, invalid JSON or an invalid mapping → null', () => {
        for (const bad of ['', '{', '[]', '{"metrics":[]}', '{"metrics":[{"label":"A","percent":"x"}]}'])
            assertEqual(parseMapping(bad), null, bad);
    });
});

describe('requestHeaders', () => {
    const cfg = {authHeader: 'Authorization', authScheme: 'Bearer', extraHeaders: {'X-Team': 'core'}};
    it('Accept, the extras and the scheme-prefixed key', () =>
        assertDeepEqual(requestHeaders(cfg, 'k'), {Accept: 'application/json', 'X-Team': 'core', Authorization: 'Bearer k'}));
    it('an empty scheme sends the key bare, in the chosen header', () =>
        assertEqual(requestHeaders({...cfg, authHeader: 'X-Api-Key', authScheme: ''}, 'k')['X-Api-Key'], 'k'));
    it('no key → no auth header', () => assertEqual('Authorization' in requestHeaders(cfg, null), false));
});

describe('authHeaderOf', () => {
    it('a blank pref is the default header', () => {
        assertEqual(authHeaderOf(''), DEFAULT_AUTH_HEADER);
        assertEqual(authHeaderOf('   '), 'Authorization');
        assertEqual(authHeaderOf(null), 'Authorization');
    });
    it('a set header is trimmed', () => assertEqual(authHeaderOf('  X-Api-Key '), 'X-Api-Key'));
});

describe('scale', () => {
    const metric = scale => ({metrics: [{label: 'M', used: '/u', limit: '/l', scale}]});
    const text = scale => ({texts: [{label: 'T', value: '/v', scale}]});

    it('accepts a positive number on a metric and on a text', () => {
        for (const ok of [0.01, 100, 1])
            assertDeepEqual([validateMapping(metric(ok)), validateMapping(text(ok))], [[], []], String(ok));
        assertDeepEqual(validateMapping({metrics: [{label: 'P', percent: '/p', scale: 100}]}), []);
    });
    it('rejects zero, a negative, a non-finite number and a non-number, naming the row', () => {
        for (const bad of [0, -1.5, Infinity, NaN, '0.01', true]) {
            assertDeepEqual(validateMapping(metric(bad)), ['metrics[0].scale: must be a positive, finite number'], String(bad));
            assertDeepEqual(validateMapping(text(bad)), ['texts[0].scale: must be a positive, finite number'], String(bad));
        }
    });
    it('mappingKey follows any edit and holds none of the text', () => {
        const key = mappingKey(metric(0.01));
        assertEqual(key, mappingKey(metric(0.01)));
        assertEqual(/^[0-9a-f]{8}$/u.test(key), true);
        assertEqual(key === mappingKey(metric(0.1)), false);
        assertEqual(key === mappingKey(metric(undefined)), false);
        assertEqual(mappingKey({texts: [{label: 'A', value: '/a'}]}) === mappingKey({texts: [{label: 'A', value: '/b'}]}), false);
    });

    it('requestKey follows the headers, not their order, and holds none of them', () => {
        const base = {authHeader: 'Authorization', authScheme: 'Bearer', extraHeaders: {'X-Team': 'core', 'X-Org': 'acme'}};
        const key = requestKey(base);
        assertEqual(/^[0-9a-f]{8}$/u.test(key), true);
        assertEqual(key, requestKey({...base, extraHeaders: {'X-Org': 'acme', 'X-Team': 'core'}}));
        for (const edit of [{authHeader: 'X-Api-Key'}, {authScheme: 'Token'}, {extraHeaders: {'X-Team': 'ops', 'X-Org': 'acme'}}, {extraHeaders: {}}])
            assertEqual(key === requestKey({...base, ...edit}), false, JSON.stringify(edit));
    });
});

system.exit(summary());
