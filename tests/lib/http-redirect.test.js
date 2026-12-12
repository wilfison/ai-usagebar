import system from 'system';

import {redirectOf} from '../../lib/http-redirect.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';

const sent = {url: 'https://api.example.com/v1/usage?x=1', method: 'POST', bodyBytes: new Uint8Array([1]), hops: 0};
const follow = (location, status = 302, from = sent) => redirectOf({status, headers: {location}}, from)?.url ?? null;

describe('redirectOf', () => {
    it('resolves the Location against the request', () => {
        assertEqual(follow('/v2/usage'), 'https://api.example.com/v2/usage');
        assertEqual(follow('other'), 'https://api.example.com/v1/other');
        assertEqual(follow('https://api.example.com/v2'), 'https://api.example.com/v2');
    });

    it('an explicit default port or another letter case is the same origin', () => {
        assertEqual(follow('https://api.example.com:443/v2') !== null, true);
        assertEqual(follow('https://API.example.com/v2') !== null, true);
        assertEqual(follow('/v2', 302, {...sent, url: 'https://api.example.com:443/v1'}) !== null, true);
    });

    it('another host, port or scheme is not followed', () => {
        for (const location of [
            'https://evil.example/', '//evil.example/', 'https://api.example.com.evil.example/', 'https://example.com/',
            'https://api.example.com:8443/', 'http://api.example.com/', 'http://api.example.com:443/',
            'https://api.example.com@evil.example/', 'file:///etc/passwd',
        ])
            assertEqual(follow(location), null, location);
    });

    it('a missing or broken Location is not followed', () => {
        for (const location of [undefined, '', 'https://[broken'])
            assertEqual(follow(location), null, String(location));
    });

    it('only the redirect statuses count', () => {
        for (const status of [301, 302, 303, 307, 308])
            assertEqual(follow('/v2', status) !== null, true, String(status));
        for (const status of [200, 300, 304, 404])
            assertEqual(follow('/v2', status), null, String(status));
    });

    it('keeps the method and body, except for a 303', () => {
        assertDeepEqual(redirectOf({status: 307, headers: {location: '/b'}}, sent),
            {url: 'https://api.example.com/b', method: 'POST', bodyBytes: sent.bodyBytes, hops: 1});
        assertDeepEqual(redirectOf({status: 303, headers: {location: '/b'}}, sent),
            {url: 'https://api.example.com/b', method: 'GET', bodyBytes: null, hops: 1});
    });

    it('gives up after ten hops', () => {
        assertEqual(follow('/b', 302, {...sent, hops: 9}) !== null, true);
        assertEqual(follow('/b', 302, {...sent, hops: 10}), null);
    });
});

system.exit(summary());
