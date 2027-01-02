import system from 'system';

import {parseUsage, codec, targetKey} from '../../../../lib/vendors/custom/parser.js';
import {requestHeaders, requestKey} from '../../../../lib/vendors/custom/mapping.js';
import {fetchSnapshot} from '../../../../lib/vendors/custom/main.js';
import {customAdapter, looksLikeToken} from '../../../../lib/vendors/custom/adapter.js';
import {errorText} from '../../../../lib/vendors/error-text.js';
import {describe, it, assertEqual, summary} from '../../../_assert.js';
import {runSync, httpStub, res, backdate, withCacheHome, describeKeyBoundCache, retryArmed} from '../../../_harness.js';

const URL = 'https://api.example.com/usage';
const MAPPING = {planPath: '/account/tier', metrics: [{label: 'Requests', used: '/usage/used', limit: '/usage/limit'}]};
const LIVE = JSON.stringify({account: {tier: 'Team', email: 'someone@example.com'}, usage: {used: 42, limit: 100}});
const SEED = JSON.stringify({account: {tier: 'Seed'}, usage: {used: 10, limit: 100}});
const HEADERS = requestHeaders({authHeader: 'Authorization', authScheme: 'Bearer', extraHeaders: {'X-Team': 'core'}}, 'k');
const cached = (raw, key) => codec.encode({...parseUsage(raw, MAPPING), name: 'Team API'}, targetKey(URL, key));

const withTemp = fn => withCacheHome('custom', fn);

function deps(cache, http, extra = {}) {
    return {cache, http, url: URL, allowHttp: false, headers: HEADERS, mapping: MAPPING, name: 'Team API', ...extra};
}

describe('fetchSnapshot (custom)', () => {
    it('live 200 GETs the URL with the configured headers and projects the mapping', withTemp(({cache}) => {
        const http = httpStub(res(200, LIVE));
        const r = runSync(fetchSnapshot(deps(cache, http)));
        assertEqual(http.calls.length, 1);
        assertEqual(http.calls[0].method, 'GET');
        assertEqual(http.calls[0].url, URL);
        assertEqual(http.calls[0].headers.Authorization, 'Bearer k');
        assertEqual(http.calls[0].headers['X-Team'], 'core');
        assertEqual(http.calls[0].headers.Accept, 'application/json');
        assertEqual(r.ok, true);
        assertEqual(r.snapshot.plan, 'Team');
        assertEqual(r.snapshot.metrics[0].pct, 42);
        assertEqual(r.snapshot.name, 'Team API');
    }));

    it('the cache holds only the projected snapshot', withTemp(({cache}) => {
        runSync(fetchSnapshot(deps(cache, httpStub(res(200, LIVE)))));
        const onDisk = new TextDecoder().decode(runSync(cache.maybePayload()));
        assertEqual(onDisk.includes('someone@example.com'), false);
    }));

    it('an http:// URL without allow-http → error, no request', withTemp(({cache}) => {
        const http = httpStub(res(200, LIVE));
        const r = runSync(fetchSnapshot(deps(cache, http, {url: 'http://localhost:8765/usage'})));
        assertEqual(http.calls.length, 0);
        assertEqual(r.ok, false);
        assertEqual(r.kind, 'error');
        assertEqual(r.message.includes('localhost'), false);
    }));

    it('an http:// URL with allow-http is fetched', withTemp(({cache}) => {
        const http = httpStub(res(200, LIVE));
        const r = runSync(fetchSnapshot(deps(cache, http, {url: 'http://localhost:8765/usage', allowHttp: true})));
        assertEqual(http.calls.length, 1);
        assertEqual(r.ok, true);
    }));

    it('allow-http turned off refuses at once, fresh cache or not', withTemp(({cache}) => {
        const url = 'http://localhost:8765/usage';
        runSync(fetchSnapshot(deps(cache, httpStub(res(200, LIVE)), {url, allowHttp: true})));
        const http = httpStub(res(200, LIVE));
        const r = runSync(fetchSnapshot(deps(cache, http, {url})));
        assertEqual(http.calls.length, 0);
        assertEqual(r.kind, 'error');
    }));

    it('a URL with user:pass@ → error, no request', withTemp(({cache}) => {
        const http = httpStub(res(200, LIVE));
        const r = runSync(fetchSnapshot(deps(cache, http, {url: 'https://me:pw@api.example.com/usage'})));
        assertEqual(http.calls.length, 0);
        assertEqual(r.ok, false);
        assertEqual(JSON.stringify(r).includes('pw'), false);
    }));

    it('a pointer that does not resolve → error, then stale over a cache', withTemp(({cache}) => {
        const r = runSync(fetchSnapshot(deps(cache, httpStub(res(200, '{"usage":{}}')))));
        assertEqual(r.ok, false);
        assertEqual(r.message.includes('/account/tier is missing'), true);
        runSync(cache.writePayload(cached(SEED)));
        backdate(cache, 120);
        const stale = runSync(fetchSnapshot(deps(cache, httpStub(res(200, '{"usage":{}}')))));
        assertEqual(stale.ok, true);
        assertEqual(stale.stale, true);
        assertEqual(stale.snapshot.plan, 'Seed');
    }));

    it('an HTTP error text is sanitized and capped at 300 characters', withTemp(({cache}) => {
        const r = runSync(fetchSnapshot(deps(cache, httpStub(res(500, `boom \u001b[31m${'x'.repeat(400)}`)))));
        assertEqual(r.ok, false);
        const err = runSync(cache.readLastError());
        assertEqual(err.status, 500);
        assertEqual(err.detail.length, 300);
        assertEqual(err.detail.includes('\u001b'), false);
    }));

    it('an extra header value echoed in an error body is redacted', withTemp(({cache}) => {
        const r = runSync(fetchSnapshot(deps(cache, httpStub(res(500, 'bad X-Team tok-secret-9')), {headerSecrets: ['tok-secret-9']})));
        assertEqual(r.ok, false);
        assertEqual(JSON.stringify(r).includes('tok-secret-9'), false);
        assertEqual(JSON.stringify(runSync(cache.readLastError())).includes('tok-secret-9'), false);
    }));

    describe('a token in the query of the URL', () => {
        const failWith = (cache, url, message) => {
            const http = httpStub(res(404, JSON.stringify({message})));
            const r = runSync(fetchSnapshot(deps(cache, http, {url, apiKey: 'sk-9876543210zyxw'})));
            return [errorText(r), runSync(cache.readLastError()).detail];
        };

        it('is redacted from an answer that quotes the path, the rest kept', withTemp(({cache}) => {
            const texts = failWith(cache, 'https://h.example/usage?token=abcdefghijklmnop', 'Cannot GET /usage?token=abcdefghijklmnop');
            assertEqual(texts[0], 'custom provider returned HTTP 404: Cannot GET /usage?token=[key]');
            assertEqual(texts[1], 'Cannot GET /usage?token=[key]');
        }));

        it('is redacted when it is quoted percent-decoded', withTemp(({cache}) => {
            for (const text of failWith(cache, 'https://h.example/usage?token=abcd%2Fefgh%2Bijkl', 'no such token: abcd/efgh+ijkl'))
                assertEqual(text.endsWith('no such token: [key]'), true, text);
        }));

        it('never costs a message that does not quote it', withTemp(({cache}) => {
            for (const text of failWith(cache, 'https://h.example/usage?region=us-east-1x', 'organization disabled'))
                assertEqual(text.endsWith('organization disabled'), true, text);
        }));
    });

    it('a 401 never keeps its body', withTemp(({cache}) => {
        const r = runSync(fetchSnapshot(deps(cache, httpStub(res(401, 'token=do-not-leak')))));
        assertEqual(r.code, 'auth-rejected');
        assertEqual(runSync(cache.readLastError()).detail, undefined);
    }));
});

describe('customAdapter.fetchSnapshot', () => {
    const config = over => ({vendors: {custom: {
        name: 'Team API', url: URL, allowHttp: false, apiKeyEnv: null, apiKey: 'k',
        authHeader: 'Authorization', authScheme: 'Bearer', extraHeaders: {}, mapping: MAPPING, ...over,
    }}});

    it('an invalid mapping → invalid-mapping error, no request', withTemp(({cache}) => {
        const http = httpStub(res(200, LIVE));
        const r = runSync(customAdapter.fetchSnapshot({config: config({mapping: null}), cache, http}));
        assertEqual(http.calls.length, 0);
        assertEqual(r.ok, false);
        assertEqual(r.code, 'invalid-mapping');
    }));

    it('invalid extra headers → invalid-mapping error, no request', withTemp(({cache}) => {
        const http = httpStub(res(200, LIVE));
        const r = runSync(customAdapter.fetchSnapshot({config: config({extraHeaders: null}), cache, http}));
        assertEqual(http.calls.length, 0);
        assertEqual(r.code, 'invalid-mapping');
    }));

    it('a valid config fetches with the inline key', withTemp(({cache}) => {
        const http = httpStub(res(200, LIVE));
        const r = runSync(customAdapter.fetchSnapshot({config: config({}), cache, http}));
        assertEqual(r.ok, true);
        assertEqual(http.calls[0].headers.Authorization, 'Bearer k');
    }));

    it('the badge comes from the name', () => {
        assertEqual(customAdapter.shortCode(config({name: 'My Tool'})), 'MYT');
    });
});

describeKeyBoundCache('custom', {
    seed: key => cached(SEED, key),
    fetch: (cache, http, apiKey) => fetchSnapshot(deps(cache, http, {apiKey})),
    live: () => httpStub(res(200, LIVE)),
});

describe('looksLikeToken (which extra header values are redacted)', () => {
    it('a long value with a digit', () => assertEqual(looksLikeToken('tok-secret-9abc'), true));
    it('not a short or wordy one, which would mangle error text', () => {
        assertEqual(looksLikeToken('2'), false);
        assertEqual(looksLikeToken('core'), false);
        assertEqual(looksLikeToken('application/json'), false);
    });
});

describe('fetchSnapshot (custom): scale', () => {
    const scaled = scale => ({metrics: [{label: 'Requests', used: '/usage/used', limit: '/usage/limit', ...scale === null ? {} : {scale}}]});
    const fetch = (cache, http, scale) => runSync(fetchSnapshot(deps(cache, http, {mapping: scaled(scale)})));
    const used = r => r.snapshot.metrics[0].amount.used;

    it('a changed scale is fetched again inside the TTL, the same one is served from the cache', withTemp(({cache}) => {
        assertEqual(used(fetch(cache, httpStub(res(200, LIVE)), 0.01)), 0.42);
        const same = httpStub(res(200, LIVE));
        assertEqual(used(fetch(cache, same, 0.01)), 0.42);
        assertEqual(same.calls.length, 0);
        const changed = httpStub(res(200, LIVE));
        const r = fetch(cache, changed, 0.1);
        assertEqual(changed.calls.length, 1);
        assertEqual(r.stale, false);
        assertEqual(Math.round(used(r) * 10), 42);
        const removed = httpStub(res(200, LIVE));
        assertEqual(used(fetch(cache, removed, null)), 42);
        assertEqual(removed.calls.length, 1);
    }));

    it('a failure under a changed scale never falls back to the old units', withTemp(({cache}) => {
        fetch(cache, httpStub(res(200, LIVE)), 0.01);
        backdate(cache, 120);
        const same = fetch(cache, httpStub(res(500, 'x')), 0.01);
        assertEqual(same.stale, true);
        assertEqual(used(same), 0.42);
        for (const other of [0.1, null]) {
            const r = fetch(cache, httpStub(res(500, 'x')), other);
            assertEqual(r.ok, false, String(other));
            assertEqual(r.status, 500, String(other));
        }
    }));

    it('a changed scale waits out an active 429 backoff', withTemp(({cache}) => {
        fetch(cache, httpStub(res(200, LIVE)), 0.01);
        backdate(cache, 120);
        assertEqual(fetch(cache, httpStub(res(429, '{}')), 0.01).stale, true);
        assertEqual(retryArmed(cache), true);
        const held = httpStub(res(200, LIVE));
        const r = fetch(cache, held, 0.1);
        assertEqual(held.calls.length, 0);
        assertEqual(r.ok, false);
        assertEqual(r.code, 'rate-limited');
        const back = fetch(cache, httpStub(res(200, LIVE)), 0.01);
        assertEqual(back.stale, true);
        assertEqual(used(back), 0.42);
    }));
});

describe('fetchSnapshot (custom): an edited mapping', () => {
    const usd = {metrics: [{label: 'Requests', used: '/usage/used', limit: '/usage/limit', currency: 'USD'}]};
    const eur = {metrics: [{label: 'Requests', used: '/usage/used', limit: '/usage/limit', currency: 'EUR'}]};
    const fetch = (cache, http, mapping) => runSync(fetchSnapshot(deps(cache, http, {mapping})));

    it('is fetched again inside the TTL and never falls back to the old projection', withTemp(({cache}) => {
        fetch(cache, httpStub(res(200, LIVE)), usd);
        const http = httpStub(res(200, LIVE));
        const r = fetch(cache, http, eur);
        assertEqual(http.calls.length, 1);
        assertEqual(r.snapshot.metrics[0].amount.currency, 'EUR');
        backdate(cache, 120);
        assertEqual(fetch(cache, httpStub(res(500, 'x')), usd).ok, false);
        assertEqual(fetch(cache, httpStub(res(500, 'x')), eur).stale, true);
    }));
});

describe('fetchSnapshot (custom): edited headers', () => {
    const cfg = extraHeaders => ({authHeader: 'Authorization', authScheme: 'Bearer', extraHeaders});
    const fetch = (cache, http, c) => runSync(fetchSnapshot(deps(cache, http, {headers: requestHeaders(c, 'k'), request: requestKey(c)})));
    const core = cfg({'X-Team': 'core-team-secret-1'});
    const ops = cfg({'X-Team': 'ops'});

    it('are fetched again inside the TTL, the same ones are served from the cache', withTemp(({cache}) => {
        fetch(cache, httpStub(res(200, LIVE)), core);
        const same = httpStub(res(200, LIVE));
        assertEqual(fetch(cache, same, core).ok, true);
        assertEqual(same.calls.length, 0);
        for (const c of [ops, {...ops, authScheme: 'Token'}]) {
            const http = httpStub(res(200, LIVE));
            fetch(cache, http, c);
            assertEqual(http.calls.length, 1);
        }
    }));

    it('never fall back to a reading fetched with other headers', withTemp(({cache}) => {
        fetch(cache, httpStub(res(200, LIVE)), core);
        backdate(cache, 120);
        assertEqual(fetch(cache, httpStub(res(500, 'x')), ops).ok, false);
        assertEqual(fetch(cache, httpStub(res(500, 'x')), core).stale, true);
    }));

    it('the cache holds no header value', withTemp(({cache}) => {
        fetch(cache, httpStub(res(200, LIVE)), core);
        const onDisk = new TextDecoder().decode(runSync(cache.maybePayload()));
        assertEqual(onDisk.includes('core-team-secret-1'), false);
    }));
});

system.exit(summary());
