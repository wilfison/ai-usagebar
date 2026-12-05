import system from 'system';

import {fetchSnapshot} from '../../../../lib/vendors/minimax/main.js';
import {parseRemains, codec, remainsUrl} from '../../../../lib/vendors/minimax/parser.js';
import {keyTarget} from '../../../../lib/vendors/parse-common.js';
import {describe, it, assertEqual, summary} from '../../../_assert.js';
import {runSync, httpStub, res, backdate, withCacheHome} from '../../../_harness.js';
import {LIVE_BODY} from './fixtures.js';

const withTemp = fn => withCacheHome('minimax', fn);
const seventySeven = () => {
    const s = parseRemains(LIVE_BODY);
    return {...s, session: {...s.session, utilizationPct: 77}};
};

describe('fetchSnapshot (minimax)', () => {
    it('reads both pools from the global instance', withTemp(({cache}) => {
        const http = httpStub(res(200, LIVE_BODY));
        const r = runSync(fetchSnapshot({cache, http, apiKey: 'mm-test', region: 'global'}));
        assertEqual(http.calls[0].url, 'https://api.minimax.io/v1/token_plan/remains');
        assertEqual(http.calls[0].headers.Authorization, 'Bearer mm-test');
        assertEqual(r.ok, true);
        assertEqual(r.stale, false);
        assertEqual(r.snapshot.session.utilizationPct, 1);
        assertEqual(r.snapshot.weekly.utilizationPct, 20);
        assertEqual(r.snapshot.videoSession.utilizationPct, 0);
    }));

    it('an in-band auth failure is reported as 401', withTemp(({cache}) => {
        const r = runSync(fetchSnapshot({cache, http: httpStub(res(200, '{"base_resp":{"status_code":2049,"status_msg":"invalid api key"}}')), apiKey: 'k', region: 'cn'}));
        assertEqual(r.ok, false);
        assertEqual(r.status, 401);
        assertEqual(r.message.includes('invalid api key'), false);
    }));

    it('a cache from the other instance is refetched', withTemp(({cache}) => {
        runSync(cache.writePayload(codec.encode(seventySeven(), keyTarget(remainsUrl('cn'), 'k'))));
        const http = httpStub(res(200, LIVE_BODY));
        const r = runSync(fetchSnapshot({cache, http, apiKey: 'k', region: 'global'}));
        assertEqual(http.calls.length, 1);
        assertEqual(r.snapshot.session.utilizationPct, 1);
    }));

    it('a cache from another key is refetched and the key never cached', withTemp(({cache}) => {
        runSync(cache.writePayload(codec.encode(seventySeven(), keyTarget(remainsUrl('global'), 'old-key'))));
        const r = runSync(fetchSnapshot({cache, http: httpStub(res(200, LIVE_BODY)), apiKey: 'new-key', region: 'global'}));
        assertEqual(r.snapshot.session.utilizationPct, 1);
        assertEqual(new TextDecoder().decode(runSync(cache.maybePayload())).includes('new-key'), false);
    }));

    it('an HTTP error falls back to the matching cache', withTemp(({cache}) => {
        const s = parseRemains(LIVE_BODY);
        runSync(cache.writePayload(codec.encode({...s, session: {...s.session, utilizationPct: 42}}, keyTarget(remainsUrl('global'), 'k'))));
        backdate(cache, 120);
        const r = runSync(fetchSnapshot({cache, http: httpStub(res(500, '<html>secret</html>')), apiKey: 'k', region: 'global'}));
        assertEqual(r.ok, true);
        assertEqual(r.stale, true);
        assertEqual(r.snapshot.session.utilizationPct, 42);
        assertEqual(r.lastError.status, 500);
        assertEqual(JSON.stringify(r.lastError).includes('secret'), false);
    }));
});

system.exit(summary());
