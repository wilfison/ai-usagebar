import system from 'system';

import {keyFingerprint} from '../../lib/key-fingerprint.js';
import {describe, it, assertEqual, summary} from '../_assert.js';

describe('keyFingerprint', () => {
    it('is eight hex digits, never the key', () => {
        const f = keyFingerprint('sk-secret');
        assertEqual(/^[0-9a-f]{8}$/.test(f), true);
        assertEqual(f.includes('secret'), false);
    });
    it('is stable for a key and differs between keys', () => {
        assertEqual(keyFingerprint('a'), keyFingerprint('a'));
        assertEqual(keyFingerprint('a') === keyFingerprint('b'), false);
    });
    it('is FNV-1a', () => assertEqual(keyFingerprint(''), '811c9dc5'));
});

system.exit(summary());
