import system from 'system';

import {fetchSnapshot, balanceUrl, BASE_URL, VALIDATION_URL} from '../../../../lib/vendors/grok/main.js';
import {codec, targetKey} from '../../../../lib/vendors/grok/parser.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../../../_assert.js';
import {runSync, httpStub, routeStub, res, resTransport, backdate, withCacheHome, describeKeyBoundCache} from '../../../_harness.js';

// Payloads from upstream src/grok/fetch.rs.
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const VALIDATION = JSON.stringify({scopeId: uuid(1), teamId: uuid(1)});
const BALANCE = '{"changes":[],"total":{"val":"-2500"}}';
const withTemp = fn => withCacheHome('grok', fn);
const seed = (key, team = null, balance = 12) => codec.encode({balance, currency: 'USD'}, targetKey(BASE_URL, team, key));
const live = () => routeStub({[VALIDATION_URL]: res(200, VALIDATION)}, {fallback: res(200, BALANCE)});
const urls = http => http.calls.map(c => c.url);

describe('fetchSnapshot (grok)', () => {
    it('resolves the team from the key, then reads its balance', withTemp(({cache}) => {
        const http = live();
        const r = runSync(fetchSnapshot({cache, http, apiKey: 'xai-mgmt'}));
        assertDeepEqual(urls(http), [
            'https://management-api.x.ai/auth/management-keys/validation',
            `https://management-api.x.ai/v1/billing/teams/${uuid(1)}/prepaid/balance`,
        ]);
        assertEqual(http.calls.every(c => c.headers.Authorization === 'Bearer xai-mgmt'), true);
        assertEqual(r.ok, true);
        assertEqual(r.snapshot.balance, 25);
    }));

    it('a configured team skips the validation', withTemp(({cache}) => {
        const http = live();
        runSync(fetchSnapshot({cache, http, apiKey: 'k', teamId: uuid(2)}));
        assertDeepEqual(urls(http), [balanceUrl(uuid(2))]);
        const pasted = live();
        runSync(fetchSnapshot({cache, http: pasted, apiKey: 'k', teamId: ` ${uuid(3)} `, cacheTtlMs: 0}));
        assertDeepEqual(urls(pasted), [balanceUrl(uuid(3))]);
    }));

    it('a team id that is not a UUID is never asked for', withTemp(({cache}) => {
        const http = live();
        const r = runSync(fetchSnapshot({cache, http, apiKey: 'k', teamId: '..'}));
        assertEqual(http.calls.length, 0);
        assertEqual(r.ok, false);
        assertEqual(r.message.includes('Team ID'), true);
    }));

    it('an organization key with no team says what to set, and asks for no balance', withTemp(({cache}) => {
        const http = httpStub(res(200, '{"scope":"SCOPE_ORGANIZATION","scopeId":"org-1"}'));
        const r = runSync(fetchSnapshot({cache, http, apiKey: 'k'}));
        assertEqual(http.calls.length, 1);
        assertEqual(r.ok, false);
        assertEqual(r.message.includes('Team ID'), true);
    }));

    it('a refused key stops at the validation', withTemp(({cache}) => {
        const http = httpStub(res(401, '{"error":"bad key"}'));
        const r = runSync(fetchSnapshot({cache, http, apiKey: 'k'}));
        assertEqual(http.calls.length, 1);
        assertEqual(r.code, 'auth-rejected');
    }));

    it('a validation that never answers keeps the last balance', withTemp(({cache}) => {
        runSync(cache.writePayload(seed('k')));
        backdate(cache, 120);
        const http = httpStub(resTransport());
        const r = runSync(fetchSnapshot({cache, http, apiKey: 'k'}));
        assertEqual(http.calls.length, 1);
        assertEqual(r.stale, true);
        assertEqual(r.snapshot.balance, 12);
    }));

    it('an HTTP 404 falls back to the cache of the same team', withTemp(({cache}) => {
        runSync(cache.writePayload(seed('k', uuid(4))));
        backdate(cache, 120);
        const r = runSync(fetchSnapshot({cache, http: httpStub(res(404, '{"error":"no team"}')), apiKey: 'k', teamId: uuid(4)}));
        assertEqual(r.stale, true);
        assertEqual(r.snapshot.balance, 12);
        assertEqual(r.lastError.status, 404);
    }));

    it('another team is fetched, and its failure never shows the old one', withTemp(({cache}) => {
        runSync(cache.writePayload(seed('k', uuid(5))));
        assertEqual(runSync(fetchSnapshot({cache, http: httpStub(res(500, 'x')), apiKey: 'k', teamId: uuid(6)})).ok, false);
        assertEqual(runSync(fetchSnapshot({cache, http: live(), apiKey: 'k', teamId: uuid(6)})).snapshot.balance, 25);
    }));

    it('a 200 with no total is an error, not a zero balance', withTemp(({cache}) => {
        const r = runSync(fetchSnapshot({cache, http: httpStub(res(200, '{"error":"x"}')), apiKey: 'k', teamId: uuid(4)}));
        assertEqual(r.ok, false);
        assertEqual(runSync(cache.maybePayload()), null);
    }));
});

describeKeyBoundCache('grok', {
    seed,
    fetch: (cache, http, apiKey) => fetchSnapshot({cache, http, apiKey}),
    live,
});

system.exit(summary());
