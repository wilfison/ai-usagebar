import system from 'system';

import {httpError, errorResult, loading, parseFetchError, serializeFetchError, CODES, isCode} from '../../lib/fetch-error.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';

const TOKEN_BODY = JSON.stringify({error: 'invalid_token', access_token: 'sk-ant-secret-123'});

describe('httpError', () => {
    it('a 401/403 keeps only the status', () => {
        for (const status of [401, 403])
            assertDeepEqual(httpError(status, TOKEN_BODY), {code: 'auth-rejected', status});
    });

    it('any other status keeps a sanitized, capped body', () => {
        const e = httpError(500, `boom‮${'x'.repeat(5000)}`);
        assertEqual(e.code, 'http');
        assertEqual(e.status, 500);
        assertEqual(e.message.startsWith('boom'), true);
        assertEqual(e.message.includes('‮'), false);
        assertEqual(Array.from(e.message).length, 4096);
    });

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
