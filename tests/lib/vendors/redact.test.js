import system from 'system';

import {redactingCache, redactResult} from '../../../lib/vendors/redact.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../../_assert.js';
import {runSync, memCache} from '../../_harness.js';

const KEY = 'sk-abcdefgh12345678';

describe('redactingCache', () => {
    it('scrubs every .last_error write and delegates the rest', () => {
        const cache = {...memCache(), readLastError: () => 'x'};
        const wrapped = redactingCache(cache, [KEY]);
        runSync(wrapped.writeLastError({code: 'failed', message: `zai: API reported failure: bad key ${KEY}`}));
        assertDeepEqual(cache.log, [['lastError', {code: 'failed', message: 'zai: API reported failure: bad key [key]'}]]);
        assertEqual(wrapped.dir, '/mem');
        assertEqual(wrapped.readLastError(), 'x');
    });

    it('an error without a message is written as is', () => {
        const cache = memCache();
        runSync(redactingCache(cache, [KEY]).writeLastError({code: 'auth-rejected', status: 401}));
        assertDeepEqual(cache.log, [['lastError', {code: 'auth-rejected', status: 401}]]);
    });

    it('every other call runs on the cache itself, so its state outlives the wrapper', () => {
        const cache = {
            ready: false,
            ensureDir() {
                this.ready = true;
            },
            get dir() {
                return `/d/${this.ready}`;
            },
        };
        const wrapped = redactingCache(cache, [KEY]);
        wrapped.ensureDir();
        assertEqual(cache.ready, true);
        assertEqual(wrapped.dir, '/d/true');
    });

    it('reads the secrets at each write', () => {
        const cache = memCache();
        const secrets = [];
        const wrapped = redactingCache(cache, secrets);
        secrets.push(KEY);
        runSync(wrapped.writeLastError({code: 'failed', message: KEY}));
        assertEqual(cache.log[0][1].message, '[key]');
    });
});

describe('redactResult', () => {
    it('scrubs the message and the stale lastError message', () => {
        assertEqual(redactResult({ok: false, kind: 'error', code: 'failed', message: `no ${KEY}`}, [KEY]).message, 'no [key]');
        const stale = redactResult({ok: true, stale: true, lastError: {code: 'http', status: 500, detail: KEY}}, [KEY]);
        assertEqual(stale.lastError.detail, '[key]');
        assertEqual(redactResult({ok: false, kind: 'loading'}, [KEY]).kind, 'loading');
    });

    it('an exact value is removed only where it is whole', () => {
        const msg = message => redactResult({ok: false, kind: 'error', code: 'http', detail: message}, [KEY], ['us-east-1x', 'us-east-1x-long']).detail;
        assertEqual(msg('bad us-east-1x, us-east-1x-long'), 'bad [key], [key]');
        assertEqual(msg('bad us-east-1'), 'bad us-east-1');
        assertEqual(msg(`bad ${KEY}`), 'bad [key]');
    });

    it('a query value that is part of the key does not split it', () => {
        const key = 'sk-12-monthly-99';
        const detail = text => redactResult({ok: false, kind: 'error', code: 'http', detail: text}, [key], ['-monthly', `id:${key}`]).detail;
        assertEqual(detail(`bad key ${key}`), 'bad key [key]');
        assertEqual(detail(`bad id:${key}`), 'bad [key]');
    });

    it('a value is removed whole before the text is capped', () => {
        const detail = (text, secrets, exact) => redactResult({ok: false, kind: 'error', code: 'http', detail: text}, secrets, exact).detail;
        const pad = 'x'.repeat(289);
        assertEqual(detail(`${pad} supersecret tokenvalue`, [], ['supersecret tokenvalue']), `${pad} [key]`);
        assertEqual(detail(`${pad} ${KEY}`, [KEY], []), `${pad} [key]`);
        assertEqual(detail('y'.repeat(400), [], []), 'y'.repeat(300));
        assertEqual(detail(`${'y'.repeat(299)} z`, [], []), 'y'.repeat(299));
    });

    it('an exact value stays in the extension\'s own words', () => {
        const exact = ['remaining', 'provider'];
        const own = {ok: false, kind: 'error', code: 'failed', message: 'custom: /data/remaining is missing'};
        assertEqual(redactResult(own, [], exact).message, own.message);
        assertEqual(redactResult({ok: true, stale: true, lastError: {code: 'failed', message: own.message}}, [], exact).lastError.message, own.message);
        const http = redactResult({ok: false, kind: 'error', code: 'http', message: 'custom provider returned HTTP 404', detail: 'no remaining'}, [], exact);
        assertEqual(http.message, 'custom provider returned HTTP 404');
        assertEqual(http.detail, 'no [key]');
    });

    it('blank secrets are skipped', () => {
        assertEqual(redactResult({ok: false, kind: 'error', code: 'failed', message: 'plain'}, ['', null]).message, 'plain');
    });
});

system.exit(summary());
