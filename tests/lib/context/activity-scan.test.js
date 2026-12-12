import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import system from 'system';

import {scanActivity, readProcStat} from '../../../lib/context/activity-scan.js';
import {isRunning} from '../../../lib/context/activity.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../../_assert.js';
import {runSync, writeText, withTempDir, failingNextFiles} from '../../_harness.js';

const START = '7322237';
const session = (pid, status, extra = {}) => JSON.stringify({pid, kind: 'interactive', status, procStart: START, ...extra});
const put = (dir, name, text) => writeText(GLib.build_filenamev([dir, name]), text);
// A probe where only `alive` pids run, all started at START.
const probe = (...alive) => pid => Promise.resolve(alive.includes(pid) ? `${pid} (claude) S ${'0 '.repeat(18)}${START} 0` : null);
const scan = (dir, readStat, extra = {}) => runSync(scanActivity({dir, readStat, ...extra}));

describe('scanActivity', () => {
    it('counts the live sessions by status', withTempDir(({dir}) => {
        put(dir, '101.json', session(101, 'busy'));
        put(dir, '102.json', session(102, 'busy'));
        put(dir, '103.json', session(103, 'waiting'));
        put(dir, '104.json', session(104, 'idle'));
        assertDeepEqual(scan(dir, probe(101, 102, 103, 104)), {working: 2, waiting: 1});
    }));

    it('a session whose process is gone, or whose pid was recycled, does not count', withTempDir(({dir}) => {
        put(dir, '101.json', session(101, 'busy'));
        put(dir, '102.json', session(102, 'busy'));
        put(dir, '103.json', session(103, 'waiting', {procStart: '1'}));
        assertDeepEqual(scan(dir, probe(101, 103)), {working: 1, waiting: 0});
    }));

    it('only a busy or waiting session is checked against its process', withTempDir(({dir}) => {
        put(dir, '101.json', session(101, 'idle'));
        put(dir, '102.json', session(102, 'busy', {entrypoint: 'sdk-cli'}));
        put(dir, '103.json', session(103, 'waiting'));
        const probed = [];
        scan(dir, pid => {
            probed.push(pid);
            return Promise.resolve(null);
        });
        assertDeepEqual(probed, [103]);
    }));

    it('malformed, oversized and foreign files are skipped without hiding the others', withTempDir(({dir}) => {
        put(dir, '101.json', session(101, 'busy'));
        put(dir, '102.json', '{not json');
        put(dir, '103.json', session(103, 'busy', {pad: 'x'.repeat(8 * 1024)}));
        put(dir, '104.json', JSON.stringify({pid: '104', status: 'busy'}));
        put(dir, 'notes.json', session(105, 'busy'));
        put(dir, '106.json.tmp', session(106, 'busy'));
        GLib.mkdir_with_parents(GLib.build_filenamev([dir, '107.json']), 0o755);
        assertDeepEqual(scan(dir, probe(101, 102, 103, 104, 105, 106, 107)), {working: 1, waiting: 0});
    }));

    it('a symlinked session file is not followed', withTempDir(({dir}) => {
        const target = put(dir, 'real.txt', session(108, 'busy'));
        Gio.File.new_for_path(GLib.build_filenamev([dir, '108.json'])).make_symbolic_link(target, null);
        assertDeepEqual(scan(dir, probe(108)), {working: 0, waiting: 0});
    }));

    it('a crowded directory is read only up to the cap', withTempDir(({dir}) => {
        const pids = Array.from({length: 276}, (_v, i) => 1000 + i);
        for (const pid of pids)
            put(dir, `${pid}.json`, session(pid, 'busy'));
        assertEqual(scan(dir, probe(...pids)).working, 256);
    }));

    it('a missing directory is no activity', withTempDir(({dir}) => {
        assertDeepEqual(scan(GLib.build_filenamev([dir, 'nope']), probe()), {working: 0, waiting: 0});
    }));

    it('a listing that fails midway rejects rather than undercounting', withTempDir(({dir}) => {
        put(dir, '101.json', session(101, 'busy'));
        let error = null;
        try {
            failingNextFiles(2, () => scan(dir, probe(101)));
        } catch (e) {
            error = e;
        }
        assertEqual(error?.message, 'injected');
    }));

    it('a cancelled scan rejects with CANCELLED', withTempDir(({dir}) => {
        put(dir, '101.json', session(101, 'busy'));
        const cancellable = new Gio.Cancellable();
        cancellable.cancel();
        let cancelled = false;
        try {
            scan(dir, probe(101), {cancellable});
        } catch (e) {
            cancelled = e?.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED) === true;
        }
        assertEqual(cancelled, true);
    }));
});

describe('readProcStat', () => {
    it('reads the stat line of a running process', () => {
        const pid = new Gio.Credentials().get_unix_pid();
        assertEqual(isRunning(runSync(readProcStat(pid)), null), true);
    });
    it('a process that is gone reads as null', () => assertEqual(runSync(readProcStat(4294967295)), null));
});

system.exit(summary());
