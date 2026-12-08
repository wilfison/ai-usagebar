import system from 'system';

import {fetchSnapshot, BALANCE_URL} from '../../../../lib/vendors/deepseek/main.js';
import {codec} from '../../../../lib/vendors/deepseek/parser.js';
import {keyTarget} from '../../../../lib/vendors/parse-common.js';
import {describe, it, assertEqual, summary} from '../../../_assert.js';
import {runSync, httpStub, res, backdate, withCacheHome, describeKeyBoundCache} from '../../../_harness.js';

const LIVE = JSON.stringify({
    is_available: true,
    balance_infos: [{currency: 'USD', total_balance: '5.00', granted_balance: '5.00', topped_up_balance: '0.00'}],
});
const seed = (key = 'k') => codec.encode({isAvailable: true, balance: 3.0, granted: 3.0, toppedUp: 0.0, currency: 'USD'}, keyTarget(BALANCE_URL, key));
const SEED = seed();

const withTemp = fn => withCacheHome('deepseek', fn);

describe('fetchSnapshot (deepseek)', () => {
    it('live 200 returns the USD balance, non-stale', withTemp(({cache}) => {
        const http = httpStub(res(200, LIVE));
        const r = runSync(fetchSnapshot({cache, http, apiKey: 'sk-test'}));
        assertEqual(http.calls[0].url, BALANCE_URL);
        assertEqual(http.calls[0].headers.Authorization, 'Bearer sk-test');
        assertEqual(http.calls[0].headers.Accept, 'application/json');
        assertEqual(r.ok, true);
        assertEqual(r.stale, false);
        assertEqual(r.snapshot.isAvailable, true);
        assertEqual(r.snapshot.balance, 5);
        assertEqual(r.snapshot.currency, 'USD');
    }));

    it('an unsupported currency is an error, keeps the good cache and is not cached', withTemp(({cache}) => {
        runSync(cache.writePayload(SEED));
        backdate(cache, 120);
        const eur = JSON.stringify({is_available: true, balance_infos: [
            {currency: 'EUR', total_balance: '9.00', granted_balance: '9.00', topped_up_balance: '0.00'}]});
        const r = runSync(fetchSnapshot({cache, http: httpStub(res(200, eur)), apiKey: 'k'}));
        assertEqual(r.ok, true);
        assertEqual(r.stale, true);
        assertEqual(r.snapshot.balance, 3);
        assertEqual(new TextDecoder().decode(runSync(cache.maybePayload())), SEED);
    }));

    it('a corrupt fresh cache triggers a live fetch', withTemp(({cache}) => {
        runSync(cache.writePayload('{"is_available":true}'));
        const http = httpStub(res(200, LIVE));
        const r = runSync(fetchSnapshot({cache, http, apiKey: 'k'}));
        assertEqual(http.calls.length, 1);
        assertEqual(r.ok, true);
        assertEqual(r.snapshot.balance, 5);
    }));

    it('a cache older than 7 days is not served: the real error surfaces', withTemp(({cache}) => {
        runSync(cache.writePayload(seed('bad')));
        backdate(cache, 8 * 86400);
        const r = runSync(fetchSnapshot({cache, http: httpStub(res(401, '{"error":"invalid api key"}')), apiKey: 'bad'}));
        assertEqual(r.ok, false);
        assertEqual(r.kind, 'error');
        assertEqual(r.status, 401);
    }));

    it('HTTP 401 falls back to seeded cache with lastError.code 401', withTemp(({cache}) => {
        runSync(cache.writePayload(seed('bad')));
        backdate(cache, 120);
        const http = httpStub(res(401, '{"error":"invalid api key"}'));
        const r = runSync(fetchSnapshot({cache, http, apiKey: 'bad'}));
        assertEqual(r.ok, true);
        assertEqual(r.stale, true);
        assertEqual(r.snapshot.balance, 3);
        assertEqual(r.lastError.status, 401);
    }));
});

const BOTH = JSON.stringify({
    is_available: true,
    balance_infos: [
        {currency: 'USD', total_balance: '2.00', granted_balance: '0.00', topped_up_balance: '2.00'},
        {currency: 'CNY', total_balance: '12.00', granted_balance: '0.00', topped_up_balance: '12.00'},
    ],
});

describe('fetchSnapshot (deepseek): the balance currency', () => {
    const fetch = (cache, http, currency) => runSync(fetchSnapshot({cache, http, apiKey: 'k', currency}));

    it('a changed choice is fetched again inside the TTL, then served from the cache', withTemp(({cache}) => {
        assertEqual(fetch(cache, httpStub(res(200, BOTH)), 'auto').snapshot.currency, 'USD');
        const http = httpStub(res(200, BOTH));
        const cny = fetch(cache, http, 'cny');
        assertEqual(http.calls.length, 1);
        assertEqual(cny.stale, false);
        assertEqual(cny.snapshot.currency, 'CNY');
        assertEqual(cny.snapshot.balance, 12);
        const again = httpStub(res(200, BOTH));
        assertEqual(fetch(cache, again, 'cny').snapshot.currency, 'CNY');
        assertEqual(again.calls.length, 0);
    }));

    it('a changed choice keeps the 429 backoff and never shows the old currency', withTemp(({cache}) => {
        fetch(cache, httpStub(res(200, BOTH)), 'auto');
        backdate(cache, 120);
        assertEqual(fetch(cache, httpStub(res(429, '{}')), 'auto').stale, true);
        const held = httpStub(res(200, BOTH));
        const r = fetch(cache, held, 'cny');
        assertEqual(held.calls.length, 0);
        assertEqual(r.ok, false);
        assertEqual(r.code, 'rate-limited');
        const same = fetch(cache, httpStub(res(200, BOTH)), 'auto');
        assertEqual(same.stale, true);
        assertEqual(same.snapshot.currency, 'USD');
    }));

    it('a failure under a new choice does not fall back to the other currency', withTemp(({cache}) => {
        fetch(cache, httpStub(res(200, BOTH)), 'auto');
        backdate(cache, 120);
        assertEqual(fetch(cache, httpStub(res(500, 'x')), 'cny').ok, false);
    }));

    it('a chosen currency the account lacks is an error and is not cached', withTemp(({cache}) => {
        const r = fetch(cache, httpStub(res(200, LIVE)), 'cny');
        assertEqual(r.ok, false);
        assertEqual(r.message.includes('no CNY balance'), true);
        assertEqual(runSync(cache.maybePayload()), null);
    }));
});

describeKeyBoundCache('deepseek', {
    seed,
    fetch: (cache, http, apiKey) => fetchSnapshot({cache, http, apiKey}),
    live: () => httpStub(res(200, LIVE)),
});

system.exit(summary());
