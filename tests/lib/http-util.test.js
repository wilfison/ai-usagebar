import system from 'system';

import {isSuccess, bodyText, retryAfterMs, validateHeaders, encodeBody, headersToObject, bytesToU8} from '../../lib/http-util.js';
import {describe, it, assertEqual, assertDeepEqual, assertThrows, summary} from '../_assert.js';
import {res} from '../_harness.js';

describe('isSuccess', () => {
    it('is 2xx only', () => assertDeepEqual([199, 200, 204, 299, 300, 404].map(isSuccess), [false, true, true, true, false, false]));
});

describe('bodyText', () => {
    it('decodes the body', () => assertEqual(bodyText(res(500, 'oops')), 'oops'));
    it('is empty when the body is absent', () => {
        assertEqual(bodyText({bodyBytes: null}), '');
        assertEqual(bodyText({}), '');
    });
});

describe('retryAfterMs', () => {
    const now = new Date('2026-10-21T07:28:00Z');
    it('reads whole seconds and an HTTP date', () => {
        assertEqual(retryAfterMs('120', now), 120_000);
        assertEqual(retryAfterMs(' 0 ', now), 0);
        assertEqual(retryAfterMs('Wed, 21 Oct 2026 07:38:00 GMT', now), 600_000);
        assertEqual(retryAfterMs('Wed, 21 Oct 2026 07:18:00 GMT', now), 0, 'a past date');
    });
    it('is null for anything else', () => {
        for (const bad of [undefined, null, '', '-5', '1.5', 'soon', '2026-10-21', 'not a date GMT'])
            assertEqual(retryAfterMs(bad, now), null, String(bad));
    });
});

describe('validateHeaders / encodeBody', () => {
    it('headers are a plain object or nothing', () => {
        assertDeepEqual(validateHeaders(undefined), {});
        assertDeepEqual(validateHeaders({A: 'b'}), {A: 'b'});
        for (const bad of [['A'], 'A: b', new Map()])
            assertThrows(() => validateHeaders(bad));
    });

    it('a body is text, bytes or nothing', () => {
        const bytes = new Uint8Array([1, 2]);
        assertEqual(encodeBody(null), null);
        assertEqual(encodeBody(bytes), bytes);
        assertDeepEqual([...encodeBody('é')], [0xc3, 0xa9]);
        assertThrows(() => encodeBody({}));
    });
});

describe('headersToObject / bytesToU8', () => {
    it('lower-cases the names', () => {
        const soup = {foreach: fn => [['Retry-After', '5'], ['ETag', 'x']].forEach(([k, v]) => fn(k, v))};
        assertDeepEqual(headersToObject(soup), {'retry-after': '5', etag: 'x'});
    });

    it('no bytes are an empty body', () => {
        assertEqual(bytesToU8(null).length, 0);
        assertEqual(bytesToU8({get_data: () => null}).length, 0);
        assertDeepEqual([...bytesToU8({get_data: () => [1, 2]})], [1, 2]);
    });
});

system.exit(summary());
