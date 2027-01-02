import system from 'system';

import {wrapWords, httpErrorRow, errorText, ICON_ERR_SERVER, ICON_ERR_CLIENT} from '../../../lib/vendors/error-text.js';
import {kimiAdapter} from '../../../lib/vendors/kimi/adapter.js';
import {PARTIAL_ECHO_NOTE} from '../../../lib/format.js';
import {NO_ACCESS_TOKEN, TOKEN_REFRESH_FAILED} from '../../../lib/fetch-error.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../../_assert.js';

const theme = {red: '#red', orange: '#orange'};
const bracket = s => `[${s}]`;

describe('wrapWords', () => {
    it('empty string → []', () => {
        assertDeepEqual(wrapWords('', 10), []);
    });

    it('whitespace-only → []', () => {
        assertDeepEqual(wrapWords('   \n\t ', 10), []);
    });

    it('null/undefined → []', () => {
        assertDeepEqual(wrapWords(null, 10), []);
        assertDeepEqual(wrapWords(undefined, 10), []);
    });

    it('packs words greedily up to width', () => {
        assertDeepEqual(wrapWords('aa bb cc dd', 5), ['aa bb', 'cc dd']);
    });

    it('a word exactly at width stays on its line', () => {
        assertDeepEqual(wrapWords('abcde fg', 5), ['abcde', 'fg']);
    });

    it('a single over-long word gets its own line', () => {
        assertDeepEqual(wrapWords('xxxxxxxx yy', 5), ['xxxxxxxx', 'yy']);
    });

    it('collapses runs of whitespace', () => {
        assertDeepEqual(wrapWords('aa   bb', 10), ['aa bb']);
    });

    it('all words fit on one line', () => {
        assertDeepEqual(wrapWords('a b c', 80), ['a b c']);
    });
});

describe('httpErrorRow', () => {
    it('returns null when there is no error', () => {
        assertEqual(httpErrorRow({lastError: null}, theme), null);
    });

    it('returns null for transport/schema errors (code 0)', () => {
        assertEqual(httpErrorRow({lastError: {code: 'failed', message: 'x'}}, theme), null);
    });

    it('server error (>= 500) uses red + server icon', () => {
        const row = httpErrorRow({lastError: {code: 'http', status: 503, detail: 'down'}}, theme);
        assertEqual(row.kind, 'http-error');
        assertEqual(row.icon, ICON_ERR_SERVER);
        assertEqual(row.color, theme.red);
        assertEqual(row.code, 'http');
        assertEqual(row.status, 'HTTP 503');
        assertDeepEqual(row.lines, ['down']);
    });

    it('client error (< 500) uses orange + client icon', () => {
        const row = httpErrorRow({lastError: {code: 'http', status: 404, detail: 'nope'}}, theme);
        assertEqual(row.icon, ICON_ERR_CLIENT);
        assertEqual(row.color, theme.orange);
        assertEqual(row.status, 'HTTP 404');
    });

    it('wraps a long body to multiple lines', () => {
        const body = 'the quick brown fox jumps over the lazy dog again and again';
        const row = httpErrorRow({lastError: {code: 'http', status: 500, detail: body}}, theme);
        assertEqual(row.lines.length > 1, true);
    });

    it('an empty message leaves the status alone, with no blank line', () => {
        const row = httpErrorRow({lastError: {code: 'http', status: 500, detail: ''}}, theme);
        assertEqual(row.status, 'HTTP 500');
        assertDeepEqual(row.lines, []);
    });

    it('injected translator localizes the status label', () => {
        const row = httpErrorRow({lastError: {code: 'http', status: 500, detail: 'x'}}, theme, bracket);
        assertEqual(row.status, '[HTTP 500]');
    });
});

describe('rate-limited backoff', () => {
    it('renders a rate-limited lastError as a client-side row with the countdown', () => {
        const row = httpErrorRow({lastError: {code: 'rate-limited', retryInMs: 4 * 60 * 1000 + 1}}, theme);
        assertEqual(row.kind, 'http-error');
        assertEqual(row.icon, ICON_ERR_CLIENT);
        assertEqual(row.color, '#orange');
        assertEqual(row.status, 'rate limited; next attempt in 5m');
        assertDeepEqual(row.lines, []);
    });

    it('errorText translates the rate-limited code and passes other messages through', () => {
        assertEqual(errorText({ok: false, kind: 'error', code: 'rate-limited', retryInMs: 30 * 1000}),
            'rate limited; next attempt in 30s');
        assertEqual(errorText({ok: false, kind: 'error', code: 'rate-limited', retryInMs: 30 * 1000}, bracket),
            '[rate limited; next attempt in [30s]]');
        assertEqual(errorText({ok: false, kind: 'error', message: 'boom'}), 'boom');
    });
});

describe('auth-rejected', () => {
    it('a 401/403 lastError shows the translated notice and never its body', () => {
        const row = httpErrorRow({lastError: {code: 'http', status: 401, detail: '{"access_token":"secret"}'}}, theme);
        assertEqual(row.status, 'HTTP 401: authentication rejected; credentials may be missing, expired, or invalid');
        assertDeepEqual(row.lines, []);
        assertEqual(httpErrorRow({lastError: {code: 'http', status: 403, detail: 'x'}}, theme, bracket).status,
            '[HTTP 403: authentication rejected; credentials may be missing, expired, or invalid]');
    });

    it('a stale auth-rejected row says how to sign in again when it knows', () => {
        const row = httpErrorRow({lastError: {code: 'auth-rejected', status: 401, loginCommand: 'claude'}}, theme);
        assertEqual(row.status, 'HTTP 401: authentication rejected; credentials may be missing, expired, or invalid. Run `claude` to sign in again.');
        assertDeepEqual(row.lines, []);
        assertEqual(row.copyText, 'claude');
        const plain = httpErrorRow({lastError: {code: 'auth-rejected', status: 401}}, theme);
        assertEqual(plain.status.includes('Run'), false);
        assertEqual('copyText' in plain, false);
    });

    it('other bodies are sanitized at render', () => {
        const row = httpErrorRow({lastError: {code: 'http', status: 500, detail: 'bad‮gateway'}}, theme);
        assertDeepEqual(row.lines, ['badgateway']);
    });

    it('errorText translates an auth-rejected result', () =>
        assertEqual(errorText({ok: false, kind: 'error', code: 'auth-rejected', status: 403, message: 'x'}, bracket),
            '[HTTP 403: authentication rejected; credentials may be missing, expired, or invalid]'));
});

describe('network', () => {
    const e = {code: 'network', message: 'could not reach the server', detail: 'Error resolving “api.example.co”'};
    it('errorText names the failure, translated, then the system\'s reason', () => {
        assertEqual(errorText({ok: false, kind: 'error', ...e}, bracket), '[Could not reach the server]: Error resolving “api.example.co”');
        assertEqual(errorText({ok: false, kind: 'error', ...e, detail: ''}, bracket), '[Could not reach the server]');
    });
    it('a stale card has a row for it, with the reason below', () => {
        const row = httpErrorRow({lastError: e}, theme, bracket);
        assertEqual(row.status, '[Could not reach the server]');
        assertEqual(row.lines.join(' '), e.detail);
        assertEqual(row.icon, ICON_ERR_CLIENT);
    });
});

describe('errorText: invalid mapping', () => {
    it('translates the invalid-mapping code', () => {
        const text = errorText({ok: false, kind: 'error', code: 'invalid-mapping', message: 'x'}, bracket);
        assertEqual(text.startsWith('[The custom provider mapping'), true);
    });
});

describe('errorText / httpErrorRow: translated prose', () => {
    it('the key-echo note is translated, as a message and as a body', () => {
        assertEqual(errorText({ok: false, kind: 'error', message: PARTIAL_ECHO_NOTE}, bracket), `[${PARTIAL_ECHO_NOTE}]`);
        const row = httpErrorRow({lastError: {code: 'http', status: 500, detail: PARTIAL_ECHO_NOTE}}, theme, bracket);
        assertEqual(row.lines.join(' '), `[${PARTIAL_ECHO_NOTE}]`);
    });
    it('the provider\'s reason follows our text, and a note in its place keeps the status', () => {
        const e = {ok: false, kind: 'error', code: 'http', status: 500, message: 'request failed (HTTP 500)'};
        assertEqual(errorText({...e, detail: 'no credits'}, bracket), 'request failed (HTTP 500): no credits');
        assertEqual(errorText({...e, detail: PARTIAL_ECHO_NOTE}, bracket), `request failed (HTTP 500): [${PARTIAL_ECHO_NOTE}]`);
        assertEqual(errorText({...e, detail: ''}, bracket), 'request failed (HTTP 500)');
    });
    it('a signed-out credentials file names the login command', () =>
        assertEqual(errorText({ok: false, kind: 'error', code: NO_ACCESS_TOKEN, loginCommand: 'claude', message: 'x'}, bracket),
            '[No access token: run %s to log in.]'.replace('%s', '`claude`')));
    it('a rejected OAuth token names the login command', () => {
        const text = errorText({ok: false, kind: 'error', code: 'auth-rejected', status: 401, loginCommand: 'claude', message: 'x'}, bracket);
        assertEqual(text.endsWith('. [Run %s to sign in again.]'.replace('%s', '`claude`')), true, text);
        assertEqual(errorText({ok: false, kind: 'error', code: 'auth-rejected', status: 401, message: 'x'}, bracket).includes('Run'), false);
    });
    it('a failed refresh names the login command', () =>
        assertEqual(errorText({ok: false, kind: 'error', code: TOKEN_REFRESH_FAILED, loginCommand: 'codex login', message: 'x'}, bracket),
            '[Token refresh failed: run %s to sign in again.]'.replace('%s', '`codex login`')));
});

describe('errorText: a missing credential', () => {
    const err = fields => ({ok: false, kind: 'error', message: 'x', ...fields});
    const LOGIN = {loginCommand: 'claude', credsPath: '/home/u/creds.json'};
    it('no API key, with the variable or without', () => {
        assertEqual(errorText(err({code: 'no-api-key', envName: 'ZAI_API_KEY'}), bracket),
            '[No API key: paste one in the preferences or set the ZAI_API_KEY variable.]');
        assertEqual(errorText(err({code: 'no-api-key'}), bracket), '[No API key: paste one in the preferences.]');
    });
    it('no login names the file and the command', () =>
        assertEqual(errorText(err({code: 'not-logged-in', ...LOGIN}), bracket),
            '[Not signed in: no login found at /home/u/creds.json. Run `claude` to log in.]'));
    it('an unreadable login ends in the system\'s reason, when there is one', () => {
        const text = '[Could not read the login at /home/u/creds.json. Run `claude` to sign in again.]';
        assertEqual(errorText(err({code: 'credentials-unreadable', ...LOGIN, detail: 'why'}), bracket), `${text} (why)`);
        assertEqual(errorText(err({code: 'credentials-unreadable', ...LOGIN}), bracket), text);
    });
    it('Kimi takes a key or a login, and says so', () =>
        assertEqual(kimiAdapter.errorText(err({code: 'no-api-key', loginCommand: 'kimi', envName: 'K'}), bracket),
            '[No API key and no Kimi Code login: paste a key in the preferences or run `kimi` to log in.]'));
});

system.exit(summary());
