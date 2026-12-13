import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import system from 'system';

import {accountTarget} from '../../../../lib/oauth/identity.js';
import {codec, parseUsage} from '../../../../lib/vendors/kimi/parser.js';
import {endpointsOf, fetchSnapshot, ME_URL, TOKEN_URL, USAGES_URL} from '../../../../lib/vendors/kimi/main.js';
import {kimiAdapter} from '../../../../lib/vendors/kimi/adapter.js';
import {readConfig} from '../../../../lib/config.js';
import {_debug, disposeSession, request} from '../../../../lib/http.js';
import {startServer} from '../../../_http-server.js';
import {describe, it, assertEqual, summary} from '../../../_assert.js';
import {
    runSync, res, resTransport, readText, writeText, fakeJwt, routeStub, testSettings, withCacheHome, describeKeyBoundCache,
} from '../../../_harness.js';

const NOW = new Date('2026-06-05T12:00:00Z');
const SECS = NOW.getTime() / 1000;
const LIVE = JSON.stringify({usage: {limit: 100, used: 42, remaining: 58}});
const FRESH_PAIR = res(200, '{"access_token":"at2","refresh_token":"rt2","expires_in":900}');

const writeLogin = (path, login) => writeText(path, JSON.stringify({
    access_token: 'at1', refresh_token: 'rt1', expires_at: SECS + 900, ...login,
}), {private: true});

const withHome = fn => withCacheHome('kimi', fn, {setup: dir => {
    const home = GLib.build_filenamev([dir, 'kimi-home']);
    GLib.mkdir_with_parents(GLib.build_filenamev([home, 'credentials']), 0o700);
    return {
        home,
        credsPath: GLib.build_filenamev([home, 'credentials', 'kimi-code.json']),
        lock: GLib.build_filenamev([home, 'oauth', 'kimi-code.lock']),
    };
}});

const routes = (extra = {}) => routeStub({[USAGES_URL]: res(200, LIVE), [ME_URL]: res(404, ''), [TOKEN_URL]: FRESH_PAIR, ...extra});
const urls = http => http.calls.map(c => c.url);
const bearerOf = (http, url) => http.calls.find(c => c.url === url)?.headers.Authorization;
const run = (cache, http, credsPath, deps = {}) => runSync(fetchSnapshot({cache, http, credsPath, apiKey: null, now: NOW, ...deps}));

describe('fetchSnapshot (kimi): the Kimi Code login', () => {
    it('a live token is sent as it is, to both endpoints', withHome(({cache, credsPath, lock}) => {
        writeLogin(credsPath);
        const http = routes();
        const r = run(cache, http, credsPath);
        assertEqual(r.ok, true);
        assertEqual(r.snapshot.weekly.utilizationPct, 42);
        assertEqual(bearerOf(http, USAGES_URL), 'Bearer at1');
        assertEqual(bearerOf(http, ME_URL), 'Bearer at1');
        assertEqual(urls(http).includes(TOKEN_URL), false);
        assertEqual(GLib.file_test(lock, GLib.FileTest.EXISTS), false);
    }));

    it('an API key wins over the login', withHome(({cache, credsPath}) => {
        writeLogin(credsPath, {expires_at: 0});
        const http = routes();
        run(cache, http, credsPath, {apiKey: 'sk'});
        assertEqual(bearerOf(http, USAGES_URL), 'Bearer sk');
        assertEqual(urls(http).includes(TOKEN_URL), false);
    }));

    it('an expiring token is refreshed, saved to the CLI file and the lock released', withHome(({cache, credsPath, lock}) => {
        writeLogin(credsPath, {expires_at: SECS + 60});
        const http = routes();
        const r = run(cache, http, credsPath);
        assertEqual(r.ok, true);
        assertEqual(bearerOf(http, USAGES_URL), 'Bearer at2');
        const file = JSON.parse(readText(credsPath));
        assertEqual(file.refresh_token, 'rt2');
        assertEqual(file.expires_at, SECS + 900);
        assertEqual(GLib.file_test(lock, GLib.FileTest.EXISTS), false);
    }));

    it('a pair the CLI rotated while this waited is used, not refreshed again', withHome(({cache, credsPath, lock}) => {
        writeLogin(credsPath, {expires_at: 0});
        GLib.mkdir_with_parents(lock, 0o700);
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 40, () => {
            writeLogin(credsPath, {access_token: 'from-cli', refresh_token: 'rt-cli'});
            GLib.rmdir(lock);
            return GLib.SOURCE_REMOVE;
        });
        const http = routes();
        const r = run(cache, http, credsPath, {lockTimings: {pollMs: 5}});
        assertEqual(r.ok, true);
        assertEqual(bearerOf(http, USAGES_URL), 'Bearer from-cli');
        assertEqual(urls(http).includes(TOKEN_URL), false);
    }));

    it('a lock the CLI keeps is no error: nothing is sent', withHome(({cache, credsPath, lock}) => {
        writeLogin(credsPath, {expires_at: 0});
        GLib.mkdir_with_parents(lock, 0o700);
        const http = routes();
        const r = run(cache, http, credsPath, {lockTimings: {pollMs: 5, timeoutMs: 30}});
        assertEqual(r.kind, 'loading');
        assertEqual(http.calls.length, 0);
    }));

    it('a disable() during the refresh still saves the rotated pair, and asks nothing more', withHome(({cache, credsPath, lock}) => {
        writeLogin(credsPath, {expires_at: 0});
        const signal = new Gio.Cancellable();
        const seen = [];
        const {url, stop} = runSync(startServer(req => {
            seen.push(req.path);
            signal.cancel();
            disposeSession();
            return {status: 200, body: '{"access_token":"at2","refresh_token":"rt2","expires_in":900}', delayMs: 50};
        }));
        try {
            const endpoints = {usages: `${url}/usages`, me: `${url}/me`, token: `${url}/token`};
            assertEqual(run(cache, request, credsPath, {signal, endpoints}).kind, 'loading');
        } finally {
            stop();
        }
        assertEqual(JSON.stringify(seen), '["/token"]');
        assertEqual(JSON.parse(readText(credsPath)).refresh_token, 'rt2');
        assertEqual(GLib.file_test(lock, GLib.FileTest.EXISTS), false);
        assertEqual(JSON.stringify(_debug()), JSON.stringify({activeTimeouts: 0, pendingCancellables: 0, finishing: 0, sessionExists: false}));
    }));

    it('a refused refresh ends in the sign-in hint', withHome(({cache, credsPath}) => {
        writeLogin(credsPath, {expires_at: 0});
        const http = routes({[TOKEN_URL]: res(400, '{"error_description":"sensitive"}'), [USAGES_URL]: res(401, 'sensitive')});
        const r = run(cache, http, credsPath);
        assertEqual(r.code, 'auth-rejected');
        assertEqual(r.loginCommand, 'kimi');
        assertEqual(JSON.stringify([r, runSync(cache.readLastError())]).includes('sensitive'), false);
    }));

    it('a token endpoint that is down or unreachable is no lost login', withHome(({cache, credsPath}) => {
        writeLogin(credsPath, {expires_at: 0});
        const down = run(cache, routes({[TOKEN_URL]: res(503, '')}), credsPath);
        assertEqual(down.code, 'http');
        assertEqual(down.status, 503);
        assertEqual(run(cache, routes({[TOKEN_URL]: resTransport()}), credsPath).kind, 'loading');
        assertEqual(JSON.parse(readText(credsPath)).refresh_token, 'rt1');
    }));

    it('a signed-out CLI says how to log in and sends nothing', withHome(({cache, credsPath}) => {
        writeLogin(credsPath, {access_token: '', refresh_token: '', expires_at: 0});
        const http = routes();
        const r = run(cache, http, credsPath);
        assertEqual(r.code, 'no-access-token');
        assertEqual(r.loginCommand, 'kimi');
        assertEqual(http.calls.length, 0);
    }));

    it('no key and no login names both and the file looked for', withHome(({cache, credsPath}) => {
        const r = run(cache, routes(), credsPath);
        assertEqual(r.kind, 'error');
        for (const part of ['API key', credsPath, '`kimi`'])
            assertEqual(r.message.includes(part), true, part);
    }));

    it('it names the environment variable too, when there is one', withHome(({cache, credsPath}) => {
        const config = readConfig(testSettings({'kimi-credentials-path': credsPath}));
        const r = runSync(kimiAdapter.fetchSnapshot({config, cache, http: routes()}));
        assertEqual(r.message.includes('export KIMI_API_KEY'), true);
    }));

    it('no token reaches the cache', withHome(({cache, credsPath}) => {
        writeLogin(credsPath, {access_token: 'secret-at', refresh_token: 'secret-rt'});
        run(cache, routes(), credsPath);
        assertEqual(new TextDecoder().decode(runSync(cache.maybePayload())).includes('secret-'), false);
    }));
});

describe('fetchSnapshot (kimi): region', () => {
    it('each region has its own hosts', () => {
        assertEqual(endpointsOf('global').usages, 'https://api.kimi.ai/coding/v1/usages');
        assertEqual(endpointsOf('global').token, 'https://auth.kimi.ai/api/oauth/token');
        assertEqual(endpointsOf('cn').usages, 'https://api.kimi.com/coding/v1/usages');
    });

    it('auto follows the CLI marker, China without one; a set region wins', withHome(({cache, home, credsPath}) => {
        const hostFor = region => {
            const http = routeStub({}, {fallback: res(500, '')});
            run(cache, http, credsPath, {apiKey: 'sk', region});
            return http.calls[0].url.split('/')[2];
        };
        assertEqual(hostFor('auto'), 'api.kimi.com');
        writeText(GLib.build_filenamev([home, 'region']), 'global\n');
        assertEqual(hostFor('auto'), 'api.kimi.ai');
        assertEqual(hostFor('cn'), 'api.kimi.com');
    }));
});

describe('kimiAdapter', () => {
    it('takes the key, the path and the region from the settings', withHome(({cache, credsPath}) => {
        writeLogin(credsPath, {expires_at: Math.floor(Date.now() / 1000) + 900});
        const config = readConfig(testSettings({'kimi-credentials-path': credsPath, 'kimi-region': 'global'}));
        const http = routeStub({}, {fallback: res(200, LIVE)});
        const r = runSync(kimiAdapter.fetchSnapshot({config, cache, http}));
        assertEqual(r.ok, true);
        assertEqual(bearerOf(http, endpointsOf('global').usages), 'Bearer at1');
        const keyed = routeStub({}, {fallback: res(200, LIVE)});
        runSync(kimiAdapter.fetchSnapshot({config, cache, http: keyed, getenv: name => (name === 'KIMI_API_KEY' ? 'sk-env' : null)}));
        assertEqual(bearerOf(keyed, endpointsOf('global').usages), 'Bearer sk-env');
    }));
});

const jwtOf = user => fakeJwt({sub: user});
describeKeyBoundCache('kimi', {
    seed: user => codec.encode(parseUsage(LIVE), `${USAGES_URL}|${accountTarget(user)}`),
    fetch: (cache, http, user, dir) => {
        const credsPath = GLib.build_filenamev([dir, 'kimi-code.json']);
        writeLogin(credsPath, {access_token: jwtOf(user), expires_at: Math.floor(Date.now() / 1000) + 900});
        return fetchSnapshot({cache, http, credsPath, apiKey: null, region: 'cn'});
    },
    live: () => routeStub({}, {fallback: res(200, LIVE)}),
});

system.exit(summary());
