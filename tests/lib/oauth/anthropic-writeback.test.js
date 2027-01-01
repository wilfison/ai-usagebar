import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import system from 'system';

import {writeBack, readCreds} from '../../../lib/oauth/anthropic.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../../_assert.js';
import {runSync, readText, writeText as writeFile, withTempDir as withTempDirIn} from '../../_harness.js';

const withTempDir = fn => withTempDirIn(fn, {setup: dir => ({path: GLib.build_filenamev([dir, '.credentials.json'])})});

const writeText = (path, text) => writeFile(path, text, {private: true});

const baseOauth = {
    accessToken: 'NEW',
    refreshToken: 'NEW-RT',
    expiresAtMs: 1735000000000,
    subscriptionType: 'max',
    rateLimitTier: 'default_claude_max_5x',
    scopes: null,
};

describe('writeBack', () => {
    it('preserves unknown top-level fields through a round-trip', withTempDir(({path}) => {
        writeText(path, JSON.stringify({
            claudeAiOauth: {
                accessToken: 'OLD', refreshToken: 'OLD-RT',
                expiresAt: 1, subscriptionType: 'max', rateLimitTier: '',
            },
            someOtherField: 'keep me',
            mcpOAuth: {x: 1},
        }));

        const result = runSync(writeBack(path, {...baseOauth, expiresAtMs: 999}));
        assertEqual(result.ok, true);

        const round = JSON.parse(readText(path));
        assertEqual(round.someOtherField, 'keep me');
        assertEqual(round.mcpOAuth.x, 1);
        assertEqual(round.claudeAiOauth.accessToken, 'NEW');
        assertEqual(round.claudeAiOauth.expiresAt, 999);
    }));

    it('preserves unknown fields inside claudeAiOauth and adds no empty plan fields', withTempDir(({path}) => {
        writeText(path, JSON.stringify({
            claudeAiOauth: {
                accessToken: 'OLD', refreshToken: 'OLD-RT', expiresAt: 0,
                accountUuid: 'acc', scopes: ['user:inference'],
            },
        }));

        const {oauth} = runSync(readCreds(path));
        const result = runSync(writeBack(path, {
            ...oauth, accessToken: 'NEW', refreshToken: 'NEW-RT', expiresAtMs: 1234,
        }));
        assertEqual(result.ok, true);

        assertDeepEqual(JSON.parse(readText(path)).claudeAiOauth, {
            accessToken: 'NEW', refreshToken: 'NEW-RT', expiresAt: 1234,
            accountUuid: 'acc', scopes: ['user:inference'],
        });
    }));

    it('refreshTokenExpiresAt follows the refresh token it belongs to', withTempDir(({path}) => {
        const expiryAfter = fields => {
            writeText(path, JSON.stringify({claudeAiOauth: {
                accessToken: 'OLD', refreshToken: 'OLD-RT', expiresAt: 0, refreshTokenExpiresAt: 111,
            }}));
            runSync(writeBack(path, {...baseOauth, ...fields}));
            return JSON.parse(readText(path)).claudeAiOauth.refreshTokenExpiresAt;
        };
        assertEqual(expiryAfter({refreshToken: 'OLD-RT'}), 111);
        assertEqual(expiryAfter({refreshToken: 'NEW-RT'}), undefined);
        assertEqual(expiryAfter({refreshToken: 'NEW-RT', refreshExpiresAtMs: 222}), 222);
        assertEqual(expiryAfter({refreshToken: 'OLD-RT', refreshExpiresAtMs: 222}), 222);
    }));

    it('non-object claudeAiOauth is replaced', withTempDir(({path}) => {
        writeText(path, JSON.stringify({claudeAiOauth: ['x'], mcpOAuth: {x: 1}}));
        runSync(writeBack(path, {...baseOauth, subscriptionType: '', rateLimitTier: ''}));
        assertDeepEqual(JSON.parse(readText(path)), {
            claudeAiOauth: {accessToken: 'NEW', refreshToken: 'NEW-RT', expiresAt: 1735000000000},
            mcpOAuth: {x: 1},
        });
    }));

    it('missing file is OK: creates with just claudeAiOauth', withTempDir(({path}) => {
        // path is in a fresh tmpdir; no file there.
        const result = runSync(writeBack(path, baseOauth));
        assertEqual(result.ok, true);
        const {oauth, raw} = runSync(readCreds(path));
        assertEqual(oauth.accessToken, 'NEW');
        assertDeepEqual(Object.keys(raw), ['claudeAiOauth']);
    }));

    it('a file that cannot be parsed is not overwritten without the object read before', withTempDir(({path}) => {
        for (const text of ['not json', '[1,2,3]']) {
            writeText(path, text);
            const result = runSync(writeBack(path, baseOauth));
            assertEqual(result.ok, false);
            assertEqual(result.kind, 'io');
            assertEqual(readText(path), text);
        }
    }));

    it('a truncated file keeps the other fields of the object read before', withTempDir(({path}) => {
        const raw = {claudeAiOauth: {accessToken: 'OLD', refreshToken: 'OLD-RT', expiresAt: 1, accountUuid: 'u'}, mcpOAuth: {server: {accessToken: 'mcp'}}};
        writeText(path, JSON.stringify(raw).slice(0, 30));
        const result = runSync(writeBack(path, baseOauth, {raw, spentRefreshToken: 'OLD-RT'}));
        assertEqual(result.ok, true);
        const round = JSON.parse(readText(path));
        assertDeepEqual(round.mcpOAuth, raw.mcpOAuth);
        assertEqual(round.claudeAiOauth.refreshToken, 'NEW-RT');
        assertEqual(round.claudeAiOauth.accountUuid, 'u');
    }));

    it('a newer login on disk is left alone', withTempDir(({path}) => {
        const text = JSON.stringify({claudeAiOauth: {accessToken: 'OTHER', refreshToken: 'OTHER-RT', expiresAt: 5}});
        writeText(path, text);
        const result = runSync(writeBack(path, baseOauth, {spentRefreshToken: 'OLD-RT'}));
        assertDeepEqual(result, {ok: true, superseded: true});
        assertEqual(readText(path), text);
    }));

    it('the spent refresh token still on disk is replaced', withTempDir(({path}) => {
        writeText(path, JSON.stringify({claudeAiOauth: {accessToken: 'OLD', refreshToken: 'OLD-RT', expiresAt: 5}}));
        assertDeepEqual(runSync(writeBack(path, baseOauth, {spentRefreshToken: 'OLD-RT'})), {ok: true});
        assertEqual(JSON.parse(readText(path)).claudeAiOauth.refreshToken, 'NEW-RT');
    }));

    it('scopes round-trip: null adds no key, non-null persists, null then keeps it', withTempDir(({path}) => {
        const writeScopes = scopes => {
            runSync(writeBack(path, {...baseOauth, scopes}));
            return JSON.parse(readText(path)).claudeAiOauth;
        };
        assertEqual('scopes' in writeScopes(null), false);
        assertDeepEqual(writeScopes(['user:inference']).scopes, ['user:inference']);
        assertDeepEqual(writeScopes(null).scopes, ['user:inference']);
    }));

    it('atomic: no leftover tempfile on success', withTempDir(({dir, path}) => {
        runSync(writeBack(path, baseOauth));
        const en = Gio.File.new_for_path(dir).enumerate_children(
            'standard::name', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null
        );
        let leftover = false;
        let child;
        while ((child = en.next_file(null))) {
            const name = child.get_name();
            if (name.includes('.tmp-'))
                leftover = true;
        }
        en.close(null);
        assertEqual(leftover, false);
    }));

    it('permission denied returns failure, does not throw, file unchanged', withTempDir(({dir, path}) => {
        writeText(path, JSON.stringify({claudeAiOauth: {
            accessToken: 'OLD', refreshToken: 'OLD-RT',
            expiresAt: 1, subscriptionType: 'max', rateLimitTier: '',
        }}));
        const original = readText(path);

        // 0o500: readable + executable but not writable, so tempfile creation fails.
        const dirFile = Gio.File.new_for_path(dir);
        dirFile.set_attribute_uint32('unix::mode', 0o500, Gio.FileQueryInfoFlags.NONE, null);
        try {
            const result = runSync(writeBack(path, baseOauth));
            assertEqual(result.ok, false);
            assertEqual(result.kind, 'io');
            if (!result.message || result.message.length === 0)
                throw new Error('expected non-empty error message');
            assertEqual(readText(path), original);
        } finally {
            dirFile.set_attribute_uint32('unix::mode', 0o700, Gio.FileQueryInfoFlags.NONE, null);
        }
    }));

    it('output is pretty-printed (2-space indent)', withTempDir(({path}) => {
        runSync(writeBack(path, baseOauth));
        const raw = readText(path);
        if (!raw.includes('\n  "claudeAiOauth"'))
            throw new Error(`expected 2-space indent before claudeAiOauth; got:\n${raw}`);
    }));

    it('concurrent writes settle to exactly one of the two complete documents', withTempDir(({path}) => {
        const a = {...baseOauth, accessToken: 'A'};
        const b = {...baseOauth, accessToken: 'B'};
        const loop = GLib.MainLoop.new(null, false);
        Promise.all([
            Promise.resolve().then(() => writeBack(path, a)),
            Promise.resolve().then(() => writeBack(path, b)),
        ]).then(() => loop.quit());
        loop.run();
        const round = JSON.parse(readText(path));
        if (round.claudeAiOauth.accessToken !== 'A' && round.claudeAiOauth.accessToken !== 'B')
            throw new Error(`expected A or B; got ${round.claudeAiOauth.accessToken}`);
    }));
});

system.exit(summary());
