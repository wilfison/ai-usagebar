import system from 'system';

import {isObject, parseJsonObject} from '../../lib/json.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';

describe('isObject', () => {
    it('is a non-null object that is not an array', () => {
        assertEqual(isObject({}), true);
        for (const v of [null, undefined, [], 'x', 1, true])
            assertEqual(isObject(v), false, String(v));
    });
});

describe('parseJsonObject', () => {
    it('gives the top-level object', () => {
        assertDeepEqual(parseJsonObject('{"a":{"b":1}}'), {a: {b: 1}});
    });

    it('is null for any other value, and for text that is not JSON', () => {
        for (const text of ['null', '[]', '"x"', '1', 'true', '', '{', undefined, null])
            assertEqual(parseJsonObject(text), null, String(text));
    });
});

system.exit(summary());
