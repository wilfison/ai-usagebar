// A vendor with no credential sends nothing, whatever the vendor: the headless
// shell is started without fake data on the strength of this.
import GLib from 'gi://GLib';
import system from 'system';

import {readConfig} from '../../../lib/config.js';
import {VENDORS} from '../../../lib/vendors.js';
import {getAdapter} from '../../../lib/vendors/registry.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../../_assert.js';
import {httpStub, memCache, res, runSync, testSettings, withTempDir, writeText} from '../../_harness.js';

const LOGIN_KEYS = {anthropic: 'anthropic-credentials-path', openai: 'openai-codex-auth-path', kimi: 'kimi-credentials-path'};

function run(id, overrides) {
    const http = httpStub(res(200, '{}'));
    const cache = memCache();
    const r = runSync(getAdapter(id).fetchSnapshot({
        config: readConfig(testSettings(overrides)), cache, http, signal: null, getenv: () => null,
    }));
    return {r, http, cache};
}

// Every login path points into the temp dir, never at the real home.
const pathsIn = dir => Object.fromEntries(Object.values(LOGIN_KEYS).map(k => [k, GLib.build_filenamev([dir, k])]));

describe('a vendor with no credential', () => {
    for (const {id} of VENDORS.filter(v => v.id !== 'custom')) {
        it(`${id}: a coded error, no request and nothing recorded`, withTempDir(({dir}) => {
            const {r, http, cache} = run(id, pathsIn(dir));
            assertEqual(r.ok, false);
            assertEqual(r.code, id === 'anthropic' || id === 'openai' ? 'not-logged-in' : 'no-api-key');
            assertEqual(typeof r.message, 'string');
            assertEqual(http.calls.length, 0);
            assertDeepEqual(cache.log, []);
        }));
    }

    for (const [id, key] of Object.entries(LOGIN_KEYS)) {
        it(`${id}: an unreadable login is a coded error too, with the file and the command`, withTempDir(({dir}) => {
            const path = writeText(GLib.build_filenamev([dir, 'login']), 'not json');
            const {r, http} = run(id, {[key]: path});
            assertEqual(r.code, 'credentials-unreadable');
            assertEqual(r.credsPath, path);
            assertEqual(typeof r.loginCommand, 'string');
            assertEqual(r.detail.startsWith('JSON.parse: '), true, r.detail);
            assertEqual(r.message.includes('JSON.parse'), false);
            assertEqual(http.calls.length, 0);
        }));
    }

    it('openai: a file without the tokens is unreadable', withTempDir(({dir}) => {
        const path = writeText(GLib.build_filenamev([dir, 'login']), '{}');
        const {r, http} = run('openai', {[LOGIN_KEYS.openai]: path});
        assertDeepEqual([r.code, r.detail, http.calls.length], ['credentials-unreadable', 'missing tokens object', 0]);
    }));

    it('kimi: the login command is kept for the copy button', withTempDir(({dir}) => {
        assertEqual(run('kimi', pathsIn(dir)).r.loginCommand, 'kimi');
    }));
});

system.exit(summary());
