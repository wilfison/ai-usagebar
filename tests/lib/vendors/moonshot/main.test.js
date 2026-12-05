import system from 'system';

import {fetchSnapshot, balanceUrl} from '../../../../lib/vendors/moonshot/main.js';
import {codec, targetKey} from '../../../../lib/vendors/moonshot/parser.js';
import {encodeTargeted} from '../../../../lib/vendors/snapshot-cache.js';
import {describe, it, assertEqual, summary} from '../../../_assert.js';
import {runSync, httpStub, res, backdate, withCacheHome} from '../../../_harness.js';

// From upstream src/moonshot/fetch.rs.
const LIVE = '{"code":0,"data":{"available_balance":49.58894,"voucher_balance":46.58893,"cash_balance":3.00001},"scode":"0x0","status":true}';
const withTemp = fn => withCacheHome('moonshot', fn);
const GLOBAL = targetKey(balanceUrl('global'), 'USD', 'k');

describe('fetchSnapshot (moonshot)', () => {
    it('reads the available balance from the global host in USD', withTemp(({cache}) => {
        const http = httpStub(res(200, LIVE));
        const r = runSync(fetchSnapshot({cache, http, apiKey: 'ms-test', region: 'global'}));
        assertEqual(http.calls[0].url, 'https://api.moonshot.ai/v1/users/me/balance');
        assertEqual(http.calls[0].headers.Authorization, 'Bearer ms-test');
        assertEqual(r.ok, true);
        assertEqual(r.stale, false);
        assertEqual(r.snapshot.balance, 49.58894);
        assertEqual(r.snapshot.currency, 'USD');
    }));

    it('the cn region reads .cn in CNY', withTemp(({cache}) => {
        const http = httpStub(res(200, LIVE));
        const r = runSync(fetchSnapshot({cache, http, apiKey: 'k', region: 'cn'}));
        assertEqual(http.calls[0].url, 'https://api.moonshot.cn/v1/users/me/balance');
        assertEqual(r.snapshot.currency, 'CNY');
    }));

    it('a cache from before the balance field is fetched again, never read', withTemp(({cache}) => {
        runSync(cache.writePayload(encodeTargeted({available: 99, voucher: 0, cash: 99, currency: 'USD'}, 1, GLOBAL)));
        const http = httpStub(res(200, LIVE));
        const r = runSync(fetchSnapshot({cache, http, apiKey: 'k', region: 'global'}));
        assertEqual(http.calls.length, 1);
        assertEqual(r.snapshot.balance, 49.58894);
        assertEqual(codec.decode(runSync(cache.maybePayload()), GLOBAL).balance, 49.58894);
    }));

    it('an HTTP error falls back to the cache of the same region', withTemp(({cache}) => {
        runSync(cache.writePayload(codec.encode({balance: 49, voucher: 46, cash: 3, currency: 'USD'}, GLOBAL)));
        backdate(cache, 120);
        const r = runSync(fetchSnapshot({cache, http: httpStub(res(401, '{"error":"auth"}')), apiKey: 'k', region: 'global'}));
        assertEqual(r.ok, true);
        assertEqual(r.stale, true);
        assertEqual(r.snapshot.balance, 49);
        assertEqual(r.lastError.status, 401);
    }));

    it('an in-band failure on 200 is an error, not a zero balance', withTemp(({cache}) => {
        const body = '{"code":40100,"data":{"available_balance":0.0,"voucher_balance":0.0,"cash_balance":0.0},"status":false,"scode":"0x1"}';
        const r = runSync(fetchSnapshot({cache, http: httpStub(res(200, body)), apiKey: 'k', region: 'global'}));
        assertEqual(r.ok, false);
        assertEqual(r.kind, 'error');
    }));

    it('switching region refetches instead of reusing the cache', withTemp(({cache}) => {
        const cn = targetKey(balanceUrl('cn'), 'CNY', 'k');
        runSync(cache.writePayload(codec.encode({balance: 99, voucher: 0, cash: 99, currency: 'CNY'}, cn)));
        const http = httpStub(res(200, '{"code":0,"data":{"available_balance":12.0,"voucher_balance":0.0,"cash_balance":12.0},"status":true}'));
        const r = runSync(fetchSnapshot({cache, http, apiKey: 'k', region: 'global'}));
        assertEqual(http.calls.length, 1);
        assertEqual(r.snapshot.balance, 12);
        assertEqual(r.snapshot.currency, 'USD');
    }));

    it('another key\'s cache is refetched, never shown, and the key never cached', withTemp(({cache}) => {
        runSync(cache.writePayload(codec.encode({balance: 99, voucher: 0, cash: 99, currency: 'USD'}, targetKey(balanceUrl('global'), 'USD', 'old-key'))));
        const r = runSync(fetchSnapshot({cache, http: httpStub(res(200, LIVE)), apiKey: 'new-key', region: 'global'}));
        assertEqual(r.snapshot.balance, 49.58894);
        assertEqual(new TextDecoder().decode(runSync(cache.maybePayload())).includes('new-key'), false);
    }));

    it('a failed fetch never shows the other region\'s cache', withTemp(({cache}) => {
        const cn = targetKey(balanceUrl('cn'), 'CNY', 'k');
        runSync(cache.writePayload(codec.encode({balance: 99, voucher: 0, cash: 99, currency: 'CNY'}, cn)));
        const r = runSync(fetchSnapshot({cache, http: httpStub(res(500, 'x')), apiKey: 'k', region: 'global'}));
        assertEqual(r.ok, false);
    }));
});

system.exit(summary());
