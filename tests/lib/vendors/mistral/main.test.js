import system from 'system';

import {fetchSnapshot, PERMISSION_MESSAGE} from '../../../../lib/vendors/mistral/main.js';
import {parseBudget, codec, BUDGET_URL, SUBSCRIPTION_URL} from '../../../../lib/vendors/mistral/parser.js';
import {keyTarget} from '../../../../lib/vendors/parse-common.js';
import {BILLING_PERMISSION} from '../../../../lib/vendors/mistral/errors.js';
import {mistralAdapter} from '../../../../lib/vendors/mistral/adapter.js';
import {describe, it, assertEqual, summary} from '../../../_assert.js';
import {runSync, routeStub, res, resTransport, backdate, withCacheHome} from '../../../_harness.js';
import {budget, OTHER_BUDGET, SUBSCRIPTION} from './fixtures.js';

const withTemp = fn => withCacheHome('mistral', fn);
const routes = (b, s = res(200, SUBSCRIPTION)) => routeStub({[BUDGET_URL]: b, [SUBSCRIPTION_URL]: s});
const prime = (cache, key, body = JSON.stringify(OTHER_BUDGET)) =>
    runSync(cache.writePayload(codec.encode(parseBudget(body), keyTarget(BUDGET_URL, key))));

describe('fetchSnapshot (mistral)', () => {
    it('sends the Bearer key and parses both budgets with the plan', withTemp(({cache}) => {
        const http = routes(res(200, budget()));
        const r = runSync(fetchSnapshot({cache, http, apiKey: 'mk'}));
        assertEqual(http.calls.length, 2);
        assertEqual(http.calls[0].headers.Authorization, 'Bearer mk');
        assertEqual(r.ok, true);
        assertEqual(r.snapshot.api.utilizationPct, 16);
        assertEqual(r.snapshot.plan, 'EDU');
    }));

    it('a failed subscription still returns the budgets', withTemp(({cache}) => {
        const r = runSync(fetchSnapshot({cache, http: routes(res(200, budget()), res(500, 'x')), apiKey: 'k'}));
        assertEqual(r.ok, true);
        assertEqual(r.snapshot.plan, null);
        assertEqual(r.snapshot.vibe.utilizationPct, 0);
    }));

    it('a server error keeps the last good snapshot stale', withTemp(({cache}) => {
        prime(cache, 'k');
        backdate(cache, 120);
        const r = runSync(fetchSnapshot({cache, http: routes(res(500, 'boom')), apiKey: 'k'}));
        assertEqual(r.ok, true);
        assertEqual(r.stale, true);
        assertEqual(r.snapshot.currency, 'EUR');
    }));

    it('a transport failure keeps the last good snapshot stale', withTemp(({cache}) => {
        prime(cache, 'k');
        backdate(cache, 120);
        const r = runSync(fetchSnapshot({cache, http: routes(resTransport()), apiKey: 'k'}));
        assertEqual(r.ok, true);
        assertEqual(r.stale, true);
    }));

    for (const status of [401, 403]) {
        it(`HTTP ${status} keeps the matching cache stale, body redacted`, withTemp(({cache}) => {
            prime(cache, 'k');
            backdate(cache, 120);
            const r = runSync(fetchSnapshot({cache, http: routes(res(status, '{"detail":"secret body"}')), apiKey: 'k'}));
            assertEqual(r.ok, true);
            assertEqual(r.stale, true);
            assertEqual(r.lastError.status, status);
            assertEqual(r.lastError.code, status === 403 ? BILLING_PERMISSION : 'auth-rejected');
            assertEqual(JSON.stringify(r.lastError).includes('secret body'), false);
        }));
    }

    it('a stale fallback after a 403 explains the billing permission', withTemp(({cache}) => {
        prime(cache, 'k');
        backdate(cache, 120);
        const r = runSync(fetchSnapshot({cache, http: routes(res(403, 'x')), apiKey: 'k'}));
        assertEqual(r.lastError.code, BILLING_PERMISSION);
        const row = mistralAdapter.buildSection(r.snapshot, {lastError: r.lastError, fetchedAt: new Date()}).rows
            .find(x => x.kind === 'http-error');
        assertEqual(row.status, PERMISSION_MESSAGE);
    }));

    it('a stale fallback after a 401 stays an auth error', withTemp(({cache}) => {
        prime(cache, 'k');
        backdate(cache, 120);
        const r = runSync(fetchSnapshot({cache, http: routes(res(401, 'x')), apiKey: 'k'}));
        assertEqual(r.lastError.code, 'auth-rejected');
    }));

    it('a 403 with no cache explains the billing permission', withTemp(({cache}) => {
        const r = runSync(fetchSnapshot({cache, http: routes(res(403, 'secret body')), apiKey: 'k'}));
        assertEqual(r.ok, false);
        assertEqual(r.code, BILLING_PERMISSION);
        assertEqual(mistralAdapter.errorText(r), PERMISSION_MESSAGE);
    }));

    it('a 401 with no cache stays an auth error', withTemp(({cache}) => {
        const r = runSync(fetchSnapshot({cache, http: routes(res(401, 'x')), apiKey: 'k'}));
        assertEqual(r.ok, false);
        assertEqual(r.status, 401);
        assertEqual(r.code === BILLING_PERMISSION, false);
    }));

    it('a cache from another key is neither reused nor a stale fallback', withTemp(({cache}) => {
        prime(cache, 'old');
        const fresh = runSync(fetchSnapshot({cache, http: routes(res(200, budget())), apiKey: 'new'}));
        assertEqual(fresh.snapshot.currency, 'USD');
        prime(cache, 'old');
        backdate(cache, 120);
        const failed = runSync(fetchSnapshot({cache, http: routes(res(500, 'x')), apiKey: 'new'}));
        assertEqual(failed.ok, false);
    }));

    it('a malformed budget is a schema error', withTemp(({cache}) => {
        const r = runSync(fetchSnapshot({cache, http: routes(res(200, '{"api_budget":{}}')), apiKey: 'k'}));
        assertEqual(r.ok, false);
        assertEqual(r.kind, 'error');
    }));
});

system.exit(summary());
