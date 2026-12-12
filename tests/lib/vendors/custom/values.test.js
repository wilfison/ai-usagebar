import system from 'system';

import {
    clean, typeName, lookup, readNumber, readScaled, readTimestamp, MAX_STRING_CHARS,
} from '../../../../lib/vendors/custom/values.js';
import {describe, it, assertEqual, assertThrows, summary} from '../../../_assert.js';

describe('clean / typeName', () => {
    it('keeps one capped line', () => {
        assertEqual(clean('a\nb'), 'a b');
        assertEqual(clean('x'.repeat(MAX_STRING_CHARS + 50)).length <= MAX_STRING_CHARS, true);
    });

    it('names null and arrays, which typeof calls objects', () => {
        assertEqual(typeName(null), 'null');
        assertEqual(typeName([]), 'an array');
        assertEqual(typeName(true), 'a boolean');
    });
});

describe('lookup', () => {
    it('finds null and false, which are not missing', () => {
        assertEqual(lookup({a: null}, '/a'), null);
        assertEqual(lookup({a: false}, '/a'), false);
    });

    it('a pointer to nothing throws', () => assertThrows(() => lookup({a: 1}, '/b')));
});

describe('readNumber / readScaled', () => {
    it('reads numbers and numeric strings', () => {
        assertEqual(readNumber({a: 1.5}, '/a'), 1.5);
        assertEqual(readNumber({a: ' -2e1 '}, '/a'), -20);
    });

    it('rejects anything else', () => {
        for (const a of ['1,234', 'inf', '0x10', '', '1e999', null, true, [1]])
            assertThrows(() => readNumber({a}, '/a'), `value: ${JSON.stringify(a)}`);
    });

    it('scales, and rejects an overflow', () => {
        assertEqual(readScaled({a: 1250}, '/a', 0.01), 12.5);
        assertEqual(readScaled({a: 7}, '/a', undefined), 7);
        assertThrows(() => readScaled({a: 1e308}, '/a', 100));
    });
});

describe('readTimestamp', () => {
    const at = a => readTimestamp({a}, '/a').toISOString();

    it('reads RFC 3339, seconds and milliseconds as the same instant', () => {
        assertEqual(at('2026-06-06T00:00:00Z'), '2026-06-06T00:00:00.000Z');
        assertEqual(at(1780704000), '2026-06-06T00:00:00.000Z');
        assertEqual(at('1780704000000'), '2026-06-06T00:00:00.000Z');
    });

    it('rejects a negative epoch, a bare date and other types', () => {
        for (const a of [-1, '2026-06-06', 'soon', '2026-13-40T00:00:00Z', null, {}])
            assertThrows(() => readTimestamp({a}, '/a'), `value: ${JSON.stringify(a)}`);
    });
});

system.exit(summary());
