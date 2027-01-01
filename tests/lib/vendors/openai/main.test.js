import GLib from 'gi://GLib';
import system from 'system';

import {parseUsage, codec, CACHE_VERSION} from '../../../../lib/vendors/openai/parser.js';
import {fetchSnapshot, resetCreditsUrl, USAGE_URL, USER_AGENT} from '../../../../lib/vendors/openai/main.js';
import {TOKEN_URL} from '../../../../lib/oauth/openai.js';
import {accountTarget} from '../../../../lib/oauth/identity.js';
import {describe, it, assertEqual, summary} from '../../../_assert.js';
import {runSync, httpStub, res, resTransport, chmod, backdate, readText, writeText, withCacheHome, fakeJwt, retryArmed, describeKeyBoundCache} from '../../../_harness.js';

const USAGE = JSON.stringify({
    plan_type: 'plus',
    rate_limit: {
        primary_window: {used_percent: 1, limit_window_seconds: 18000, reset_at: 1779597324},
        secondary_window: {used_percent: 0, limit_window_seconds: 604800, reset_at: 1780184124},
    },
});
const CACHED = JSON.stringify({
    plan_type: 'pro',
    rate_limit: {primary_window: {used_percent: 50, limit_window_seconds: 18000}},
});

// The test credentials name workspace `acc` and no user.
const cached = (raw, identity = '|acc') => codec.encode(parseUsage(raw, null), accountTarget(identity));

function writeAuth(path, {accessToken = 'AT', refreshToken = 'RT', idToken}) {
    const doc = {tokens: {access_token: accessToken, refresh_token: refreshToken, id_token: idToken, account_id: 'acc'}};
    return writeText(path, JSON.stringify(doc));
}

const withTemp = fn => withCacheHome('openai', fn, {
    setup: dir => ({
        credsPath: writeAuth(GLib.build_filenamev([dir, 'auth.json']), {
            idToken: fakeJwt({exp: Math.trunc(Date.now() / 1000) + 3600, 'https://api.openai.com/auth': {chatgpt_plan_type: 'plus'}}),
        }),
    }),
});

function expiredCreds(dir, rel) {
    return writeAuth(GLib.build_filenamev([dir, rel]), {idToken: fakeJwt({exp: 1})});
}

describe('fetchSnapshot (openai)', () => {
    it('live 200 returns a snapshot with the Codex headers, non-stale', withTemp(({cache, credsPath}) => {
        const http = httpStub(res(200, USAGE));
        const r = runSync(fetchSnapshot({cache, http, credsPath}));
        assertEqual(http.calls.length, 1);
        assertEqual(http.calls[0].url, USAGE_URL);
        assertEqual(http.calls[0].headers.Authorization, 'Bearer AT');
        assertEqual(http.calls[0].headers['User-Agent'], USER_AGENT);
        assertEqual(http.calls[0].headers['ChatGPT-Account-Id'], 'acc');
        assertEqual(r.ok, true);
        assertEqual(r.stale, false);
        assertEqual(r.snapshot.plan, 'ChatGPT Plus');
        assertEqual(r.snapshot.session.utilizationPct, 1);
    }));

    it('the cache holds the projected snapshot: no email, user_id or account_id', withTemp(({cache, credsPath}) => {
        const body = JSON.stringify(Object.assign(JSON.parse(USAGE),
            {email: 'someone@example.com', user_id: 'user-123', account_id: 'acct-456'}));
        runSync(fetchSnapshot({cache, http: httpStub(res(200, body)), credsPath}));
        const onDisk = new TextDecoder().decode(runSync(cache.maybePayload()));
        for (const needle of ['email', 'someone@example.com', 'user_id', 'user-123', 'account_id', 'acct-456'])
            assertEqual(onDisk.includes(needle), false, needle);
        assertEqual(JSON.parse(onDisk).cacheVersion, CACHE_VERSION);
    }));

    it('a raw body cached by an older release is refetched, not served', withTemp(({cache, credsPath}) => {
        runSync(cache.writePayload(USAGE));
        const http = httpStub(res(200, USAGE));
        const r = runSync(fetchSnapshot({cache, http, credsPath}));
        assertEqual(http.calls.length, 1);
        assertEqual(r.ok, true);
        assertEqual(r.stale, false);
    }));

    it('fresh cache skips the network', withTemp(({cache, credsPath}) => {
        runSync(cache.writePayload(cached(USAGE)));
        const http = httpStub(res(200, USAGE));
        const r = runSync(fetchSnapshot({cache, http, credsPath}));
        assertEqual(http.calls.length, 0);
        assertEqual(r.ok, true);
        assertEqual(r.stale, false);
    }));

    it('HTTP 500 falls back to stale cache with lastError.code 500', withTemp(({cache, credsPath}) => {
        runSync(cache.writePayload(cached(CACHED)));
        backdate(cache, 120);
        const http = httpStub(res(500, '{"error":{"message":"upstream"}}'));
        const r = runSync(fetchSnapshot({cache, http, credsPath}));
        assertEqual(r.ok, true);
        assertEqual(r.stale, true);
        assertEqual(r.snapshot.session.utilizationPct, 50);
        assertEqual(r.lastError.status, 500);
    }));

    it('transient failure with cache → stale, naming it', withTemp(({cache, credsPath}) => {
        runSync(cache.writePayload(cached(CACHED)));
        backdate(cache, 120);
        const r = runSync(fetchSnapshot({cache, http: httpStub(resTransport()), credsPath}));
        assertEqual(r.ok, true);
        assertEqual(r.stale, true);
        assertEqual(r.lastError.code, 'network');
    }));

    it('a refresh without a new id_token persists expires_at so the next poll skips refresh', withTemp(({cache, dir}) => {
        const credsPath = expiredCreds(dir, 'auth.json');
        const token = res(200, JSON.stringify({access_token: 'AT2', expires_in: 3600}));
        const http = httpStub([token, res(200, USAGE)]);
        const r = runSync(fetchSnapshot({cache, http, credsPath, cacheTtlMs: 0}));
        assertEqual(r.ok, true);
        const saved = JSON.parse(readText(credsPath)).tokens;
        assertEqual(saved.access_token, 'AT2');
        assertEqual(typeof saved.expires_at, 'string');

        const http2 = httpStub(res(200, USAGE));
        runSync(fetchSnapshot({cache, http: http2, credsPath, cacheTtlMs: 0}));
        assertEqual(http2.calls.length, 1);
        assertEqual(http2.calls[0].url, USAGE_URL);
    }));

    it('an unsaved rotated refresh token is an auth error with stale fallback', withTemp(({cache, dir}) => {
        runSync(cache.writePayload(cached(CACHED)));
        backdate(cache, 120);
        const credsPath = expiredCreds(dir, 'ro/auth.json');
        chmod(GLib.path_get_dirname(credsPath), 0o555);
        try {
            const token = res(200, JSON.stringify({access_token: 'AT2', refresh_token: 'RT2', expires_in: 3600}));
            const http = httpStub([token, res(200, USAGE)]);
            const r = runSync(fetchSnapshot({cache, http, credsPath}));
            assertEqual(http.calls.length, 1);
            assertEqual(r.ok, true);
            assertEqual(r.stale, true);
            assertEqual(r.snapshot.session.utilizationPct, 50);
            assertEqual(r.lastError.message.startsWith('refreshed token could not be saved'), true);
        } finally {
            chmod(GLib.path_get_dirname(credsPath), 0o755);
        }
    }));

    it('a retired refresh token still fetches the live usage', withTemp(({cache, dir}) => {
        runSync(cache.writePayload(cached(CACHED)));
        backdate(cache, 120);
        const credsPath = expiredCreds(dir, 'auth.json');
        const retired = res(401, '{"error":{"message":"Token reused","code":"refresh_token_reused"}}');
        const http = httpStub([retired, res(200, USAGE)]);
        const r = runSync(fetchSnapshot({cache, http, credsPath}));
        assertEqual(http.calls.length, 2);
        assertEqual(http.calls[0].url, TOKEN_URL);
        assertEqual(http.calls[1].url, USAGE_URL);
        assertEqual(http.calls[1].headers.Authorization, 'Bearer AT');
        assertEqual(r.ok, true);
        assertEqual(r.stale, false);
        assertEqual(r.snapshot.session.utilizationPct, 1);
        assertEqual(r.lastError, null);
        assertEqual(runSync(cache.readLastError()), null);
    }));

    it('a token-endpoint 503 with no cache is an HTTP error, not a login prompt', withTemp(({cache, dir}) => {
        const credsPath = expiredCreds(dir, 'auth.json');
        const http = httpStub([res(503, 'down'), res(200, USAGE)]);
        const r = runSync(fetchSnapshot({cache, http, credsPath}));
        assertEqual(http.calls.length, 1);
        assertEqual(r.ok, false);
        assertEqual(r.code, 'http');
        assertEqual(r.status, 503);
        assertEqual(r.message, 'token refresh failed (HTTP 503)');
    }));

    it('a retired refresh token records no error when usage cannot connect', withTemp(({cache, dir}) => {
        runSync(cache.writePayload(cached(CACHED)));
        backdate(cache, 120);
        const credsPath = expiredCreds(dir, 'auth.json');
        const http = httpStub([res(400, '{"error":"invalid_grant","error_description":"Refresh token expired"}'), resTransport()]);
        const r = runSync(fetchSnapshot({cache, http, credsPath}));
        assertEqual(http.calls.length, 2);
        assertEqual(r.ok, true);
        assertEqual(r.stale, true);
        assertEqual(r.snapshot.session.utilizationPct, 50);
        assertEqual(r.lastError.code, 'network', 'not the refused refresh');
        assertEqual(runSync(cache.readLastError()), null);
        assertEqual(retryArmed(cache), false);
    }));

    it('a token-endpoint 429 makes no usage request and arms the backoff', withTemp(({cache, dir}) => {
        runSync(cache.writePayload(cached(CACHED)));
        backdate(cache, 120);
        const credsPath = expiredCreds(dir, 'auth.json');
        const http = httpStub([res(429, '{"error":{"message":"slow down"}}'), res(200, USAGE)]);
        const r = runSync(fetchSnapshot({cache, http, credsPath}));
        assertEqual(http.calls.length, 1);
        assertEqual(r.stale, true);
        assertEqual(r.snapshot.session.utilizationPct, 50);
        assertEqual(r.lastError.status, 429);
        assertEqual(retryArmed(cache), true);
    }));

    it('an unsaved access token alone stays best-effort', withTemp(({cache, dir}) => {
        const credsPath = expiredCreds(dir, 'ro/auth.json');
        chmod(GLib.path_get_dirname(credsPath), 0o555);
        try {
            const token = res(200, JSON.stringify({access_token: 'AT2', expires_in: 3600}));
            const http = httpStub([token, res(200, USAGE)]);
            const r = runSync(fetchSnapshot({cache, http, credsPath}));
            assertEqual(http.calls.length, 2);
            assertEqual(http.calls[1].headers.Authorization, 'Bearer AT2');
            assertEqual(r.ok, true);
            assertEqual(r.stale, false);
        } finally {
            chmod(GLib.path_get_dirname(credsPath), 0o755);
        }
    }));

    it('missing credentials → error, no fetch', withTemp(({cache}) => {
        const http = httpStub(res(200, USAGE));
        const r = runSync(fetchSnapshot({cache, http, credsPath: '/nonexistent/auth.json'}));
        assertEqual(http.calls.length, 0);
        assertEqual(r.ok, false);
        assertEqual(r.kind, 'error');
    }));
});

describe('fetchSnapshot (openai): reset credit details', () => {
    const withCount = n => JSON.stringify(Object.assign(JSON.parse(USAGE), {rate_limit_reset_credits: {available_count: n}}));
    const DETAIL = JSON.stringify({
        available_count: 5,
        credits: [
            {id: 'c1', status: 'available', title: 'Full reset', expires_at: '2026-07-17T00:00:00Z'},
            {id: 'c2', status: 'available', title: 'Full reset', expires_at: '2026-07-20T00:00:00Z'},
        ],
    });

    it('derives the detail URL from the usage URL', () => {
        assertEqual(resetCreditsUrl(USAGE_URL), 'https://chatgpt.com/backend-api/wham/rate-limit-reset-credits');
    });

    it('a count > 0 makes a second GET with the same headers and merges the credits', withTemp(({cache, credsPath}) => {
        const http = httpStub([res(200, withCount(2)), res(200, DETAIL)]);
        const r = runSync(fetchSnapshot({cache, http, credsPath}));
        assertEqual(http.calls.length, 2);
        assertEqual(http.calls[1].url, resetCreditsUrl(USAGE_URL));
        assertEqual(http.calls[1].headers.Authorization, 'Bearer AT');
        assertEqual(http.calls[1].headers['User-Agent'], USER_AGENT);
        assertEqual(http.calls[1].headers['ChatGPT-Account-Id'], 'acc');
        assertEqual(r.snapshot.resetCredits.available, 2);
        assertEqual(r.snapshot.resetCredits.credits.length, 2);
    }));

    it('the merged credits are cached without their ids', withTemp(({cache, credsPath}) => {
        runSync(fetchSnapshot({cache, http: httpStub([res(200, withCount(2)), res(200, DETAIL)]), credsPath}));
        const onDisk = new TextDecoder().decode(runSync(cache.maybePayload()));
        assertEqual(onDisk.includes('Full reset'), true);
        assertEqual(onDisk.includes('"c1"'), false);
    }));

    it('a failing second call is silent: count kept, no detail, no lastError', withTemp(({cache, credsPath}) => {
        const http = httpStub([res(200, withCount(2)), res(500, '{"detail":"account acct-456 broke"}')]);
        const r = runSync(fetchSnapshot({cache, http, credsPath}));
        assertEqual(r.ok, true);
        assertEqual(r.stale, false);
        assertEqual(r.lastError, null);
        assertEqual(r.snapshot.resetCredits.available, 2);
        assertEqual(r.snapshot.resetCredits.credits.length, 0);
        assertEqual(runSync(cache.readLastError()), null);
    }));

    it('a transport failure on the second call is silent too', withTemp(({cache, credsPath}) => {
        const r = runSync(fetchSnapshot({cache, http: httpStub([res(200, withCount(1)), resTransport()]), credsPath}));
        assertEqual(r.ok, true);
        assertEqual(r.snapshot.resetCredits.credits.length, 0);
    }));

    it('an unparseable detail body is ignored', withTemp(({cache, credsPath}) => {
        const r = runSync(fetchSnapshot({cache, http: httpStub([res(200, withCount(1)), res(200, 'nope')]), credsPath}));
        assertEqual(r.ok, true);
        assertEqual(r.snapshot.resetCredits.available, 1);
    }));

    it('a count of 0 makes no second call', withTemp(({cache, credsPath}) => {
        const http = httpStub(res(200, withCount(0)));
        runSync(fetchSnapshot({cache, http, credsPath}));
        assertEqual(http.calls.length, 1);
    }));
});


function signedOutCreds(dir, {accessToken, refreshToken, exp}) {
    return writeAuth(GLib.build_filenamev([dir, 'signed-out.json']), {accessToken, refreshToken, idToken: fakeJwt({exp})});
}

describe('fetchSnapshot (openai): a signed-out credentials file', () => {
    const future = Math.trunc(Date.now() / 1000) + 3600;

    it('a blank access token makes no request and asks to log in', withTemp(({cache, dir}) => {
        const http = httpStub(res(429, 'slow down'));
        const credsPath = signedOutCreds(dir, {accessToken: '', refreshToken: 'RT', exp: future});
        const r = runSync(fetchSnapshot({cache, http, credsPath}));
        assertEqual(http.calls.length, 0);
        assertEqual(r.ok, false);
        assertEqual(r.message, 'no access token; run `codex login` to log in');
        assertEqual(retryArmed(cache), false, 'no 429 backoff is armed');
    }));

    it('an expired token with an empty refresh token is never POSTed', withTemp(({cache, dir}) => {
        const http = httpStub(res(200, USAGE));
        const credsPath = signedOutCreds(dir, {accessToken: 'AT', refreshToken: '  ', exp: 1});
        const r = runSync(fetchSnapshot({cache, http, credsPath}));
        assertEqual(http.calls.length, 1);
        assertEqual(http.calls[0].url, USAGE_URL);
        assertEqual(r.ok, true);
    }));

    it('both tokens blank: no POST, no GET, the login hint', withTemp(({cache, dir}) => {
        const http = httpStub(res(200, USAGE));
        const credsPath = signedOutCreds(dir, {accessToken: '', refreshToken: '', exp: 1});
        const r = runSync(fetchSnapshot({cache, http, credsPath}));
        assertEqual(http.calls.length, 0);
        assertEqual(r.message, 'no access token; run `codex login` to log in');
        assertEqual(retryArmed(cache), false);
    }));
});

describe('fetchSnapshot (openai): a failure that quotes the token', () => {
    const TOKEN = 'eyJ-access-abcdefgh12345678';

    it('neither the result nor .last_error carries the access token', withCacheHome('openai', ({cache, dir}) => {
        const credsPath = writeAuth(GLib.build_filenamev([dir, 'auth.json']), {
            accessToken: TOKEN,
            idToken: fakeJwt({exp: Math.trunc(Date.now() / 1000) + 3600}),
        });
        const r = runSync(fetchSnapshot({cache, http: httpStub(res(500, `bad token ${TOKEN}`)), credsPath}));
        assertEqual(r.ok, false);
        assertEqual(JSON.stringify(r).includes(TOKEN), false);
        const onDisk = runSync(cache.readLastError());
        assertEqual(onDisk.detail.includes(TOKEN), false);
        assertEqual(onDisk.detail.includes('[key]'), true);
    }));
});

// The "key" is the ChatGPT user in workspace `acc`, with a fresh token each time.
let logins = 0;
describeKeyBoundCache('openai', {
    seed: user => cached(CACHED, `${user}|acc`),
    fetch: (cache, http, user, dir) => {
        ++logins;
        const credsPath = writeAuth(GLib.build_filenamev([dir, 'auth.json']), {
            accessToken: `AT-${logins}`, refreshToken: `RT-${logins}`,
            idToken: fakeJwt({exp: Math.trunc(Date.now() / 1000) + 3600, 'https://api.openai.com/auth': {chatgpt_user_id: user}}),
        });
        return fetchSnapshot({cache, http, credsPath});
    },
    live: () => httpStub(res(200, USAGE)),
});

system.exit(summary());
