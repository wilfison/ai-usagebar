import system from 'system';

import {settleRefresh, authorizeOAuth} from '../../../lib/vendors/oauth-authorize.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../../_assert.js';
import {runSync, memCache} from '../../_harness.js';
import {RETRY_AFTER_MS} from '../../../lib/vendors/fetch-common.js';

const writes = cache => cache.log.filter(e => e[0] !== 'fresh?');

describe('settleRefresh', () => {
    const settle = (rr, cache, apply = () => Promise.resolve({rotated: false, saved: {ok: true}})) =>
        runSync(settleRefresh(rr, cache, {loginCommand: 'claude', apply}));

    it('a saved refresh is no failure', () => {
        const cache = memCache();
        let applied = null;
        const r = settle({ok: true, accessToken: 'n'}, cache, rr => {
            applied = rr;
            return Promise.resolve({rotated: true, saved: {ok: true}});
        });
        assertEqual(r, null);
        assertEqual(applied.accessToken, 'n');
        assertDeepEqual(writes(cache), []);
    });
    it('a newer login on disk stops the fetch without an error', () => {
        const cache = memCache();
        const r = settle({ok: true}, cache, () => Promise.resolve({rotated: true, saved: {ok: true, superseded: true}}));
        assertDeepEqual(r, {ok: false, kind: 'loading'});
        assertDeepEqual(writes(cache), []);
    });
    it('an unsaved access token alone is best-effort', () => {
        assertEqual(settle({ok: true}, memCache(), () => Promise.resolve({rotated: false, saved: {ok: false, message: 'ro'}})), null);
    });
    it('an unsaved rotated refresh token fails and says so', () => {
        const cache = memCache();
        const r = settle({ok: true}, cache, () => Promise.resolve({rotated: true, saved: {ok: false, message: 'EACCES'}}));
        assertDeepEqual(writes(cache), [['lastError', {code: 'failed', message:
            'refreshed token could not be saved (EACCES); the rotated refresh token is lost; re-run `claude`'}]]);
        assertDeepEqual(r, {ok: false, kind: 'error', code: 'token-refresh-failed', loginCommand: 'claude', message: 'token refresh failed; run `claude` to re-authenticate'});
    });
    it('an HTTP refusal records its status', () => {
        const cache = memCache();
        const r = settle({ok: false, kind: 'http', status: 400, body: 'invalid_grant'}, cache);
        assertDeepEqual(writes(cache), [['lastError', {code: 'http', status: 400, detail: 'invalid_grant'}]]);
        assertDeepEqual(r, {ok: false, kind: 'error', code: 'token-refresh-failed', loginCommand: 'claude', message: 'token refresh failed; run `claude` to re-authenticate', status: 400});
    });
    it('a 429 refusal backs off the given scope, on the given clock', () => {
        const cache = memCache();
        const now = new Date(1_800_000_000_000);
        const r = runSync(settleRefresh({ok: false, kind: 'http', status: 429, body: 'slow'}, cache,
            {loginCommand: 'claude', apply: () => null, retryScope: 'acct', now}));
        assertDeepEqual(writes(cache)[0], ['retryAfter', now.getTime() + RETRY_AFTER_MS, 'acct']);
        assertEqual(r.code, 'http');
    });
    it('a 429 refusal never takes the long pause of a Retry-After', () => {
        const cache = memCache();
        const now = new Date(1_800_000_000_000);
        runSync(settleRefresh({ok: false, kind: 'http', status: 429, body: '', retryAfter: '900'}, cache,
            {loginCommand: 'claude', apply: () => null, now}));
        assertDeepEqual(writes(cache)[0], ['retryAfter', now.getTime() + RETRY_AFTER_MS, null]);
    });
    for (const status of [408, 429, 500, 503]) {
        it(`a ${status} is an HTTP failure, not a lost login`, () => {
            const cache = memCache();
            const r = settle({ok: false, kind: 'http', status, body: 'busy'}, cache);
            assertDeepEqual(r, {ok: false, kind: 'error', code: 'http', status, detail: 'busy', message: `token refresh failed (HTTP ${status})`});
            assertDeepEqual(writes(cache).at(-1), ['lastError', {code: 'http', status, detail: 'busy'}]);
        });
    }
    it('a 401 refusal keeps no body', () => {
        const cache = memCache();
        settle({ok: false, kind: 'http', status: 401, body: 'secret'}, cache);
        assertDeepEqual(writes(cache), [['lastError', {code: 'auth-rejected', status: 401}]]);
    });
    it('a transport failure is a network error that records nothing', () => {
        const cache = memCache();
        const r = settle({ok: false, kind: 'transport', message: 'x'}, cache);
        assertDeepEqual(r, {ok: false, kind: 'error', code: 'network', message: 'could not reach the server', detail: 'x'});
        assertDeepEqual(writes(cache), []);
    });
    it('a cancelled refresh is silent loading', () => {
        const cache = memCache();
        const r = settle({ok: false, kind: 'cancelled', message: 'x'}, cache);
        assertDeepEqual(r, {ok: false, kind: 'loading'});
        assertEqual(Object.isFrozen(r), false);
        assertDeepEqual(writes(cache), []);
    });
    it('a schema failure is its own error, not a lost login', () => {
        const cache = memCache();
        const r = settle({ok: false, kind: 'schema', message: 'missing access_token'}, cache);
        assertDeepEqual(writes(cache), [['lastError', {code: 'failed', message: 'missing access_token'}]]);
        assertDeepEqual(r, {ok: false, kind: 'error', code: 'failed', message: 'missing access_token'});
    });
});

describe('authorizeOAuth', () => {
    const NOW = 1_000_000;
    const run = ({accessToken = 'AT', refreshToken = 'RT', expiresAtSecs = NOW + 3600, rr = {ok: true, accessToken: 'NEW'}, retiredRefreshContinues = false, cache = memCache()} = {}) => {
        const tokens = {accessToken, refreshToken};
        const calls = [];
        const r = runSync(authorizeOAuth({
            tokens,
            expiresAtSecs,
            nowSecs: NOW,
            cache,
            retiredRefreshContinues,
            loginCommand: 'claude',
            extras: {plan: 'Pro'},
            refresh: token => {
                calls.push(token);
                return Promise.resolve(rr);
            },
            apply: got => {
                tokens.accessToken = got.accessToken;
                return Promise.resolve({rotated: false, saved: {ok: true}});
            },
        }));
        return {r, calls, tokens};
    };

    it('a valid token needs nothing', () => {
        const {r, calls} = run();
        assertEqual(r, null);
        assertEqual(calls.length, 0);
    });
    it('an expiring token is refreshed and applied', () => {
        const {r, calls, tokens} = run({expiresAtSecs: NOW});
        assertEqual(r, null);
        assertDeepEqual(calls, ['RT']);
        assertEqual(tokens.accessToken, 'NEW');
    });
    it('an empty refresh token is never sent', () => {
        const {r, calls} = run({expiresAtSecs: NOW, refreshToken: '  '});
        assertEqual(r, null);
        assertEqual(calls.length, 0);
    });
    it('a blank access token asks to log in, with the extras', () => {
        const {r} = run({accessToken: ' '});
        assertEqual(r.kind, 'error');
        assertEqual(r.code, 'no-access-token');
        assertEqual(r.loginCommand, 'claude');
        assertEqual(r.message, 'no access token; run `claude` to log in');
        assertEqual(r.plan, 'Pro');
    });
    it('an unusable refresh answer stops the fetch with the extras, without a login hint', () => {
        const {r} = run({expiresAtSecs: NOW, rr: {ok: false, kind: 'schema', message: 'nope'}});
        assertEqual(r.kind, 'error');
        assertEqual(r.code, 'failed');
        assertEqual(r.message, 'nope');
        assertEqual('loginCommand' in r, false);
        assertEqual(r.plan, 'Pro');
    });
    it('a transport failure carries the extras, a cancelled one does not', () => {
        assertEqual(run({expiresAtSecs: NOW, rr: {ok: false, kind: 'transport'}}).r.plan, 'Pro');
        assertEqual(run({expiresAtSecs: NOW, rr: {ok: false, kind: 'cancelled'}}).r.plan, undefined);
    });
    it('a retired refresh token stops the fetch by default', () => {
        const {r} = run({expiresAtSecs: NOW, rr: {ok: false, kind: 'http', status: 400, body: 'expired'}});
        assertEqual(r.code, 'token-refresh-failed');
    });
    it('a retired refresh token goes on with the current token when asked, clearing the error', () => {
        const cache = memCache();
        const {r, tokens} = run({expiresAtSecs: NOW, retiredRefreshContinues: true, cache,
            rr: {ok: false, kind: 'http', status: 400, body: 'Refresh token expired'}});
        assertEqual(r, null);
        assertEqual(tokens.accessToken, 'AT');
        assertDeepEqual(writes(cache), [['clearLastError']]);
    });
    it('a retired refresh token with a blank access token still asks to log in', () => {
        const {r} = run({expiresAtSecs: NOW, retiredRefreshContinues: true, accessToken: '',
            rr: {ok: false, kind: 'http', status: 401, body: 'no'}});
        assertEqual(r.code, 'no-access-token');
        assertEqual(r.plan, 'Pro');
    });
    for (const status of [408, 429, 500]) {
        it(`a token-endpoint ${status} still stops the fetch when asked to go on`, () => {
            const {r} = run({expiresAtSecs: NOW, retiredRefreshContinues: true,
                rr: {ok: false, kind: 'http', status, body: 'x'}});
            assertEqual(r.code, 'http');
            assertEqual(r.status, status);
            assertEqual(r.plan, 'Pro');
        });
    }
});

system.exit(summary());
