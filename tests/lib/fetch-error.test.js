import system from 'system';

import {
    httpError, errorResult, errorMessageOf, MAX_ERROR_MESSAGE_CHARS, loading, parseFetchError, serializeFetchError, CODES, isCode,
} from '../../lib/fetch-error.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';

const TOKEN_BODY = JSON.stringify({error: 'invalid_token', access_token: 'sk-ant-secret-123'});

describe('httpError', () => {
    it('a 401/403 keeps only the status', () => {
        for (const status of [401, 403])
            assertDeepEqual(httpError(status, TOKEN_BODY), {code: 'auth-rejected', status});
    });

    it('any other status keeps a sanitized, capped message', () => {
        const e = httpError(500, `boom‮${'x'.repeat(5000)}`);
        assertEqual(e.code, 'http');
        assertEqual(e.status, 500);
        assertEqual(e.message.startsWith('boom'), true);
        assertEqual(e.message.includes('‮'), false);
        assertEqual(Array.from(e.message).length, MAX_ERROR_MESSAGE_CHARS);
    });

    it('a JSON body leaves its message and nothing else', () =>
        assertDeepEqual(httpError(402, '{"error":{"message":"insufficient credits","account":"acct_1"}}'),
            {code: 'http', status: 402, message: 'insufficient credits'}));

    it('classify names a status, keeping no body', () => {
        const classify = st => (st === 403 ? 'billing-permission' : null);
        assertDeepEqual(httpError(403, TOKEN_BODY, classify), {code: 'billing-permission', status: 403});
        assertEqual(httpError(500, 'x', classify).code, 'http');
    });

    it('a malformed classified code is ignored, as it would not read back', () => {
        for (const bad of ['Quota', 'quota exhausted', 42, ''])
            assertDeepEqual(httpError(402, 'x', () => bad), {code: 'http', status: 402, message: 'x'}, String(bad));
    });
});

describe('errorMessageOf', () => {
    const LONG = 'x'.repeat(MAX_ERROR_MESSAGE_CHARS);
    const CASES = [
        ['error.message', '{"error":{"message":"no credits","code":"c"},"message":"other"}', 'no credits'],
        ['error as a string', '{"error":"bad region","message":"other"}', 'bad region'],
        ['an empty error.message gives way to message', '{"error":{"message":""},"message":"real"}', 'real'],
        ['a blank one too', '{"error":{"message":" \\n"},"message":"real"}', 'real'],
        ['msg', '{"code":500,"msg":"busy"}', 'busy'],
        ['detail', '{"detail":"not found"}', 'not found'],
        ['error_description', '{"error_description":"expired"}', 'expired'],
        ['a field that is not a string is skipped', '{"error":{"message":{"a":1}},"message":7,"detail":"d"}', 'd'],
        ['an object with no known field', '{"request_id":"req_1","account":"acct_1"}', ''],
        ['an array at the top', '[{"message":"m"}]', ''],
        ['an HTML page', '\n<!doctype html><html><body>502</body></html>', ''],
        ['a line of text', 'upstream down', 'upstream down'],
        ['lines of text become one', ' upstream\r\n\n  down\t now ', 'upstream down now'],
        ['JSON cut short', '{"error":{"message":"no credits","account":"acc', ''],
        ['an extracted message that is a page', '{"message":"<html>x</html>"}', ''],
        ['an extracted message that is JSON', '{"message":"{\\"account\\":1}"}', ''],
        ['a redacted key at the start', '[key] is not a valid key', '[key] is not a valid key'],
        ['controls are stripped', 'boom \u001b[31m\u202e', 'boom [31m'],
        ['exactly the cap', LONG, LONG],
        ['over the cap', `${LONG}y`, LONG],
        ['a cap that falls on a space', `${LONG.slice(1)} y`, LONG.slice(1)],
        ['an empty body', '', ''],
    ];
    for (const [name, text, expected] of CASES)
        it(name, () => assertEqual(errorMessageOf(text), expected));

    it('is idempotent', () => {
        for (const [name, text] of CASES)
            assertEqual(errorMessageOf(errorMessageOf(text)), errorMessageOf(text), name);
    });
});

describe('errorResult', () => {
    it('a failed error carrying the message of an Error or a string', () => {
        assertDeepEqual(errorResult(new Error('no key')), {ok: false, kind: 'error', code: 'failed', message: 'no key'});
        assertDeepEqual(errorResult('plain'), {ok: false, kind: 'error', code: 'failed', message: 'plain'});
    });
});

describe('parseFetchError / serializeFetchError', () => {
    it('round-trips every field of a FetchError and nothing else', () => {
        const e = {code: 'token-refresh-failed', status: 400, message: 'm', loginCommand: 'claude', retryInMs: 5};
        assertDeepEqual(parseFetchError(serializeFetchError({...e, ok: false, kind: 'error', plan: 'Max'})), e);
        assertDeepEqual(parseFetchError(serializeFetchError({code: 'failed'})), {code: 'failed'});
    });

    it('anything else is null: a malformed code, a non-object, junk', () => {
        for (const text of ['', 'junk\n503', '{"code":"No pe"}', '{"code":7}', '{"status":500}', '[1]', 'null', '"http"'])
            assertEqual(parseFetchError(text), null, text);
    });

    it('a vendor code reads back', () =>
        assertDeepEqual(parseFetchError('{"code":"billing-permission","status":403}'), {code: 'billing-permission', status: 403}));

    it('every built-in code is one', () => assertEqual(CODES.every(isCode), true));

    it('an older release\'s "<status>\\n<body>" reads as the FetchError written today', () => {
        assertDeepEqual(parseFetchError('503\nupstream down'), {code: 'http', status: 503, message: 'upstream down'});
        assertDeepEqual(parseFetchError('401\n{"access_token":"secret"}'), {code: 'auth-rejected', status: 401});
        assertDeepEqual(parseFetchError('0\nparse failed'), {code: 'failed', message: 'parse failed'});
        assertDeepEqual(parseFetchError('0\n'), {code: 'failed', message: ''});
        assertDeepEqual(parseFetchError('500'), {code: 'http', status: 500, message: ''});
    });

    it('a whole body an older release stored is reduced to its message', () => {
        const body = JSON.stringify({error: {message: 'no credits', account: 'acct_1', pad: 'x'.repeat(5000)}});
        assertDeepEqual(parseFetchError(JSON.stringify({code: 'http', status: 500, message: body.slice(0, 4096)})),
            {code: 'http', status: 500, message: ''});
        assertDeepEqual(parseFetchError(JSON.stringify({code: 'http', status: 500, message: body})),
            {code: 'http', status: 500, message: 'no credits'});
        assertDeepEqual(parseFetchError('500\n<html><body>proxy</body></html>'), {code: 'http', status: 500, message: ''});
    });

    it('the extension\'s own text is read as it was written', () => {
        const message = `{could not parse}\nline two ${'x'.repeat(400)}`;
        assertDeepEqual(parseFetchError(JSON.stringify({code: 'failed', message})), {code: 'failed', message});
    });

    it('an HTTP error reads back with the message it was written with', () => {
        const e = httpError(500, `{"message":"first\\nsecond ${'y'.repeat(5000)}"}`);
        assertDeepEqual(parseFetchError(serializeFetchError(e)), e);
    });

    it('fields of the wrong type are dropped', () => {
        assertDeepEqual(parseFetchError('{"code":"http","status":"500","message":3}'), {code: 'http'});
    });

    it('every code is distinct', () => assertEqual(new Set(CODES).size, CODES.length));
});

describe('loading', () => {
    it('is a fresh, writable result each time', () => {
        const a = loading();
        assertDeepEqual(a, {ok: false, kind: 'loading'});
        assertEqual(a === loading(), false);
        assertEqual(Object.isFrozen(a), false);
    });
});

system.exit(summary());
