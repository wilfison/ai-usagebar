import system from 'system';

import {encodeSnapshot, decodeSnapshot, encodeTargeted, decodeTargeted, targetedCodec, cachedWindow} from '../../../lib/vendors/snapshot-cache.js';
import {SchemaError} from '../../../lib/vendors/parse-common.js';
import {describe, it, assertEqual, assertDeepEqual, assertThrows, summary} from '../../_assert.js';

const SNAP = {
    plan: 'Pro',
    session: {utilizationPct: 42, resetsAt: new Date('2026-06-05T12:00:00Z'), windowMs: 18_000_000},
    weekly: null,
    scoped: [{label: 'Fable', resetsAt: null}],
};

describe('encodeSnapshot / decodeSnapshot', () => {
    it('round-trips a snapshot, reviving dates', () => {
        const back = decodeSnapshot(encodeSnapshot(SNAP, 1), 1);
        assertEqual(back.session.resetsAt instanceof Date, true);
        assertEqual(back.session.resetsAt.getTime(), SNAP.session.resetsAt.getTime());
        assertDeepEqual(back.scoped, SNAP.scoped);
        assertEqual(back.weekly, null);
    });

    it('accepts Uint8Array bytes', () => {
        const bytes = new TextEncoder().encode(encodeSnapshot(SNAP, 3));
        assertEqual(decodeSnapshot(bytes, 3).plan, 'Pro');
    });

    it('rejects another version, a missing version and a raw body', () => {
        const thrown = (text) => {
            try {
                decodeSnapshot(text, 2);
            } catch (e) {
                return e instanceof SchemaError;
            }
            return false;
        };
        assertEqual(thrown(encodeSnapshot(SNAP, 1)), true);
        assertEqual(thrown(JSON.stringify({snapshot: SNAP})), true);
        assertEqual(thrown('{"five_hour":{"utilization":42}}'), true);
        assertEqual(thrown('not json'), true);
        assertEqual(thrown('{"cacheVersion":2,"snapshot":null}'), true);
    });

    it('leaves ordinary objects alone', () =>
        assertDeepEqual(decodeSnapshot(encodeSnapshot({a: {b: 1}}, 1), 1), {a: {b: 1}}));

    it('throws on unparseable text', () => assertThrows(() => decodeSnapshot('{', 1)));
});

describe('encodeTargeted / decodeTargeted', () => {
    it('round-trips for the same target and drops the target field', () => {
        const back = decodeTargeted(encodeTargeted({a: 1}, 2, 'url|key:ab'), 2, 'url|key:ab');
        assertDeepEqual(back, {a: 1});
    });
    it('another target throws like a corrupt cache', () =>
        assertThrows(() => decodeTargeted(encodeTargeted({a: 1}, 2, 'x'), 2, 'y')));
    it('a cache without a target throws', () =>
        assertThrows(() => decodeTargeted(encodeSnapshot({a: 1}, 2), 2, 'x')));
});

describe('targetedCodec', () => {
    it('round-trips at its version and target', () => {
        const codec = targetedCodec(3);
        assertDeepEqual(codec.decode(codec.encode({a: 1}, 't'), 't'), {a: 1});
        assertDeepEqual(decodeTargeted(codec.encode({a: 1}, 't'), 3, 't'), {a: 1});
        assertThrows(() => codec.decode(codec.encode({a: 1}, 't'), 'u'));
        assertThrows(() => targetedCodec(4).decode(codec.encode({a: 1}, 't'), 't'));
    });
    it('validate checks and rebuilds what was read', () => {
        const codec = targetedCodec(1, v => {
            if (typeof v.a !== 'number')
                throw new SchemaError('bad a');
            return {a: v.a};
        });
        assertDeepEqual(codec.decode(codec.encode({a: 1, junk: true}, 't'), 't'), {a: 1});
        assertThrows(() => codec.decode(codec.encode({a: 'x'}, 't'), 't'));
    });
});

describe('cachedWindow', () => {
    const win = {utilizationPct: 42, resetsAt: new Date(0), windowMs: 1000};

    it('keeps only the window fields', () => {
        assertDeepEqual(cachedWindow({...win, junk: 1}, 'x'), win);
        assertDeepEqual(cachedWindow({...win, resetsAt: null, windowMs: null}, 'x'), {utilizationPct: 42, resetsAt: null, windowMs: null});
    });
    it('is null for a window the snapshot lacked', () => {
        assertEqual(cachedWindow(null, 'x'), null);
        assertEqual(cachedWindow(undefined, 'x'), null);
    });
    it('throws on a broken field', () => {
        for (const bad of ['x', [], {}, {...win, utilizationPct: '42'}, {...win, resetsAt: 0}, {...win, windowMs: 0}, {...win, windowMs: undefined}])
            assertThrows(() => cachedWindow(bad, 'x'));
    });
});

system.exit(summary());
