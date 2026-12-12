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

    it('keeps the path and query escaped as they were sent', () => {
        for (const [location, target] of [
            ['/a%2Fb?x=1%262', '/a%2Fb?x=1%262'],
            ['/a%3Fb%23c?x=%23%2B%3D', '/a%3Fb%23c?x=%23%2B%3D'],
            ['/100%25?x=%2541', '/100%25?x=%2541'],
            ['/caf%E9%00', '/caf%E9%00'],
            ['/%2Fevil.example/', '/%2Fevil.example/'],
            ['?y=%26', '/v1/usage?y=%26'],
            ['/a b?x=c d', '/a%20b?x=c%20d'],
            ['/x/%2e%2e/b', '/b'],
        ])
            assertEqual(follow(location), `https://api.example.com${target}`, location);
        assertEqual(follow('?y=1', 302, {...sent, url: 'https://api.example.com/a%2Fb?x=1'}),
            'https://api.example.com/a%2Fb?y=1', 'the path of the request');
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

    it('an escaped host is compared decoded', () => {
        for (const location of ['https://api%2Eexample.com/v2', 'https://%61pi.example.com/v2'])
            assertEqual(follow(location), 'https://api.example.com/v2', location);
        for (const location of [
            'https://api.example.com%2Eevil.example/', 'https://api.example.com%00.evil.example/', 'https://api.example.com%00/',
            'https://api.example.com%2Fevil.example/', 'https://api.example.com%2F@evil.example/',
            'https://api.example.com%40evil.example/', 'https://api.example.com%3A443/', 'https://api.example.com%3A8443/',
            'https://api.example.com%5C.evil.example/', 'https://api.example.com%3F.evil.example/',
            'https://api.example.com%23.evil.example/', 'https://api.example.com%20/', 'https://api.example.com%25/',
            'https://api%252Eexample.com/',
        ])
            assertEqual(follow(location), null, location);
    });

    it('a userinfo or a backslash never passes another host off as ours', () => {
        for (const location of [
            'https://api.example.com:443@evil.example/', 'https://api.example.com%40@evil.example/',
            'https://api.example.com%5C@evil.example/', 'https://api.example.com\\@evil.example/',
            'https://api.example.com\\.evil.example/', 'https:\\\\evil.example/',
            '///evil.example/', 'https:/evil.example/', 'https:evil.example/',
        ])
            assertEqual(follow(location), null, location);
        // Ours all the same: what looks like a host is a userinfo or a path.
        assertEqual(follow('https://evil.example%2F@api.example.com/'), 'https://evil.example%2F@api.example.com/');
        assertEqual(follow('https://evil.example%40@api.example.com/'), 'https://evil.example%40@api.example.com/');
        assertEqual(follow('/\\evil.example/')?.startsWith('https://api.example.com/'), true);
        assertEqual(follow('\\\\evil.example/')?.startsWith('https://api.example.com/v1/'), true);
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
