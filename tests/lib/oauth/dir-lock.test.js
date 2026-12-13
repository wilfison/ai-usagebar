import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import system from 'system';

import {withDirLock} from '../../../lib/oauth/dir-lock.js';
import {describe, it, assertEqual, summary} from '../../_assert.js';
import {runSync, withTempDir, writeText} from '../../_harness.js';

const BUSY = 'busy';
const FAST = {busy: () => BUSY, pollMs: 5, timeoutMs: 60, heartbeatMs: 10};

const sleep = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));
const age = (path, secs) => Gio.File.new_for_path(path)
    .set_attribute_uint64('time::modified', Math.floor(Date.now() / 1000) - secs, Gio.FileQueryInfoFlags.NONE, null);
const isDir = path => GLib.file_test(path, GLib.FileTest.IS_DIR);

const withLockDir = fn => withTempDir(fn, {setup: dir => ({
    target: GLib.build_filenamev([dir, 'oauth', 'kimi-code']),
    lock: GLib.build_filenamev([dir, 'oauth', 'kimi-code.lock']),
})});

describe('withDirLock', () => {
    it('holds <target>.lock, empty, while fn runs, and removes it after', withLockDir(({target, lock}) => {
        const seen = runSync(withDirLock(target, () => {
            const en = Gio.File.new_for_path(lock).enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
            return Promise.resolve([isDir(lock), en.next_file(null)]);
        }, FAST));
        assertEqual(seen[0], true);
        assertEqual(seen[1], null, 'a file inside would break the rmdir of the CLI');
        assertEqual(isDir(lock), false);
    }));

    it('creates every missing directory above the lock', withTempDir(({dir}) => {
        const target = GLib.build_filenamev([dir, 'no-home', 'oauth', 'kimi-code']);
        assertEqual(runSync(withDirLock(target, () => 'won', FAST)), 'won');
    }));

    it('is released when fn throws', withLockDir(({target, lock}) => {
        let message = null;
        try {
            runSync(withDirLock(target, () => Promise.reject(new Error('boom')), FAST));
        } catch (e) {
            message = e.message;
        }
        assertEqual(message, 'boom');
        assertEqual(isDir(lock), false);
    }));

    it('a live lock of another holder is waited for, never taken', withLockDir(({target, lock}) => {
        GLib.mkdir_with_parents(lock, 0o700);
        let ran = false;
        const r = runSync(withDirLock(target, () => {
            ran = true;
        }, FAST));
        assertEqual(r, BUSY);
        assertEqual(ran, false);
        assertEqual(isDir(lock), true);
    }));

    it('a lock released meanwhile is won', withLockDir(({target, lock}) => {
        GLib.mkdir_with_parents(lock, 0o700);
        const waiting = withDirLock(target, () => 'won', {...FAST, timeoutMs: 2000});
        sleep(20).then(() => GLib.rmdir(lock));
        assertEqual(runSync(waiting), 'won');
    }));

    it('a stale lock is taken, with the marker files a crash left', withLockDir(({target, lock}) => {
        GLib.mkdir_with_parents(lock, 0o700);
        writeText(GLib.build_filenamev([lock, '.ai-usagebar-owner']), 'x');
        age(lock, 60);
        assertEqual(runSync(withDirLock(target, () => 'won', FAST)), 'won');
        assertEqual(isDir(lock), false);
    }));

    it('the heartbeat keeps a slow holder from looking stale', withLockDir(({target}) => {
        const slow = withDirLock(target, () => sleep(400).then(() => 'slow'), {...FAST, staleMs: 150});
        const other = sleep(20).then(() => withDirLock(target, () => 'other', {...FAST, staleMs: 150, timeoutMs: 250}));
        assertEqual(JSON.stringify(runSync(Promise.all([slow, other]))), JSON.stringify(['slow', BUSY]));
    }));

    it('a holder whose lock was taken leaves the new one alone', withLockDir(({target, lock}) => {
        runSync(withDirLock(target, () => {
            GLib.rmdir(lock);
            GLib.mkdir_with_parents(lock, 0o700);
            age(lock, 1);
        }, {...FAST, heartbeatMs: 1000}));
        assertEqual(isDir(lock), true);
    }));

    it('a cancelled wait ends at once', withLockDir(({target, lock}) => {
        GLib.mkdir_with_parents(lock, 0o700);
        const cancellable = new Gio.Cancellable();
        const started = GLib.get_monotonic_time();
        const waiting = withDirLock(target, () => 'won', {busy: () => BUSY, pollMs: 5000, cancellable});
        sleep(20).then(() => cancellable.cancel());
        assertEqual(runSync(waiting), BUSY);
        assertEqual(GLib.get_monotonic_time() - started < 2_000_000, true);
    }));
});

system.exit(summary());
