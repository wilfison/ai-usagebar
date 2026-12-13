import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import system from 'system';

import {
    CLIENT_ID, homeOf, isUsable, lockTarget, readLogin, readRegionMarker, refresh, saveRefresh,
} from '../../../lib/oauth/kimi.js';
import {describe, it, assertEqual, assertThrows, summary} from '../../_assert.js';
import {runSync, httpStub, res, readText, withTempDir as withTempDirIn, writeText} from '../../_harness.js';

const NOW = 1_800_000_000;
const ENDPOINT = 'https://auth.kimi.com/api/oauth/token';
const FILE = {access_token: 'at', refresh_token: 'rt', expires_at: NOW + 900, expires_in: 900, scope: 'kimi-code', token_type: 'Bearer'};

const withTempDir = fn => withTempDirIn(fn, {setup: dir => ({path: GLib.build_filenamev([dir, 'kimi-code.json'])})});

describe('kimi CLI layout', () => {
    it('the home and the lock follow a credentials file that moved', () => {
        assertEqual(homeOf('/srv/kimi/credentials/kimi-code.json'), '/srv/kimi');
        assertEqual(lockTarget('/srv/kimi'), '/srv/kimi/oauth/kimi-code');
    });

    it('a file outside a credentials directory belongs to the default home', () =>
        assertEqual(homeOf('/srv/kimi.json'), GLib.build_filenamev([GLib.get_home_dir(), '.kimi-code'])));

    it('reads the region marker, ignoring an unknown or a missing one', withTempDir(({dir}) => {
        const marker = GLib.build_filenamev([dir, 'region']);
        assertEqual(runSync(readRegionMarker(dir)), null);
        for (const [text, region] of [['global\n', 'global'], ['mainland-cn', 'cn'], ['atlantis', null], ['toString', null]]) {
            writeText(marker, text);
            assertEqual(runSync(readRegionMarker(dir)), region, text);
        }
    }));
});

describe('readLogin / isUsable (kimi)', () => {
    it('reads the CLI file', withTempDir(({path}) => {
        writeText(path, JSON.stringify(FILE));
        const login = runSync(readLogin(path));
        assertEqual(JSON.stringify(login), JSON.stringify({accessToken: 'at', refreshToken: 'rt', expiresAtSecs: NOW + 900}));
    }));

    it('a signed-out file has blank tokens', withTempDir(({path}) => {
        writeText(path, JSON.stringify({...FILE, access_token: '', refresh_token: '', expires_at: 0}));
        const login = runSync(readLogin(path));
        assertEqual(login.refreshToken, '');
        assertEqual(isUsable(login, NOW), false);
    }));

    it('a missing or malformed file throws', withTempDir(({path}) => {
        assertThrows(() => runSync(readLogin(path)));
        writeText(path, '{ not json');
        assertThrows(() => runSync(readLogin(path)));
    }));

    it('a token is good until two minutes before it expires, and never blank', () => {
        const login = (secs, accessToken = 'at') => ({accessToken, refreshToken: 'rt', expiresAtSecs: NOW + secs});
        assertEqual(isUsable(login(119), NOW), false);
        assertEqual(isUsable(login(121), NOW), true);
        assertEqual(isUsable(login(900, ''), NOW), false);
    });
});

describe('refresh (kimi)', () => {
    it('posts the form the CLI posts', () => {
        const http = httpStub(res(200, '{"access_token":"new-at","refresh_token":"new-rt","expires_in":900}'));
        const rr = runSync(refresh(http, 'old+rt/=', {endpoint: ENDPOINT}));
        assertEqual(rr.ok, true);
        assertEqual(http.calls[0].url, ENDPOINT);
        assertEqual(http.calls[0].headers['Content-Type'], 'application/x-www-form-urlencoded');
        assertEqual(http.calls[0].body, `client_id=${CLIENT_ID}&grant_type=refresh_token&refresh_token=old%2Brt%2F%3D`);
    });

    it('a rejection keeps the status, never the body', () => {
        const rr = runSync(refresh(httpStub(res(401, '{"error_description":"sensitive"}')), 'rt', {endpoint: ENDPOINT}));
        assertEqual(rr.kind, 'http');
        assertEqual(rr.status, 401);
        assertEqual(JSON.stringify(rr).includes('sensitive'), false);
    });

    it('a blank access token is not a refresh', () =>
        assertEqual(runSync(refresh(httpStub(res(200, '{"access_token":" "}')), 'rt', {endpoint: ENDPOINT})).kind, 'schema'));
});

describe('saveRefresh (kimi)', () => {
    const save = (path, payload) => {
        writeText(path, JSON.stringify({...FILE, future: {kept: true}}));
        const login = runSync(readLogin(path));
        const r = runSync(saveRefresh(path, login, {accessToken: payload.access_token, payload}, NOW));
        return {r, login, file: JSON.parse(readText(path))};
    };

    it('writes the rotated pair back, owner-only, keeping what it does not know', withTempDir(({path}) => {
        const {r, login, file} = save(path, {access_token: 'at2', refresh_token: 'rt2', expires_in: 600, scope: 'wide'});
        assertEqual(r.rotated, true);
        assertEqual(r.saved.ok, true);
        assertEqual(login.accessToken, 'at2');
        assertEqual(JSON.stringify([file.access_token, file.refresh_token, file.expires_at, file.expires_in, file.scope, file.token_type]),
            JSON.stringify(['at2', 'rt2', NOW + 600, 600, 'wide', 'Bearer']));
        assertEqual(file.future.kept, true);
        const mode = Gio.File.new_for_path(path).query_info('unix::mode', Gio.FileQueryInfoFlags.NONE, null).get_attribute_uint32('unix::mode');
        assertEqual(mode & 0o777, 0o600);
    }));

    it('without a new refresh token the old one stays', withTempDir(({path}) => {
        const {r, file} = save(path, {access_token: 'at2', expires_in: 900});
        assertEqual(r.rotated, false);
        assertEqual(file.refresh_token, 'rt');
    }));

    it('an odd lifetime still saves the pair', withTempDir(({path}) => {
        for (const expires_in of [undefined, '900', 0, -1]) {
            const {file} = save(path, {access_token: 'at2', refresh_token: 'rt2', expires_in});
            assertEqual(file.refresh_token, 'rt2');
            assertEqual(file.expires_at, NOW + 900);
        }
    }));
});

system.exit(summary());
