import system from 'system';

import {filePid, parseSessionFile, statFields, isRunning, isIdle, noActivity, sameActivity, sessionsDirOf} from '../../../lib/context/activity.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../../_assert.js';

const file = (extra = {}, pid = 101) => JSON.stringify({pid, sessionId: 's', cwd: '/w', kind: 'interactive', status: 'busy', ...extra});
const stat = (state, start, comm = 'claude') => `4242 (${comm}) ${state} 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 ${start} 20 21`;

describe('filePid', () => {
    it('reads the pid of a <digits>.json name', () => {
        assertEqual(filePid('101.json'), 101);
        assertEqual(filePid('4294967295.json'), 4294967295);
    });
    it('any other name is not a session file', () => {
        for (const name of ['notes.json', '106.json.tmp', '.json', '-1.json', '1e3.json', '4294967296.json', '١٢.json', '007.json'])
            assertEqual(filePid(name), null, name);
    });
});

describe('parseSessionFile', () => {
    it('busy is working and waiting is waiting', () => {
        assertDeepEqual(parseSessionFile(file({status: 'busy', procStart: '77'}), 101), {status: 'working', procStart: '77'});
        assertDeepEqual(parseSessionFile(file({status: 'waiting'}), 101), {status: 'waiting', procStart: null});
    });
    it('idle, shell, an unknown status and none count as nothing', () => {
        for (const status of ['idle', 'shell', 'something-new', undefined, 'toString'])
            assertEqual(parseSessionFile(file({status}), 101), null, String(status));
    });
    it('agent SDK and print runs do not count, editor and legacy sessions do', () => {
        assertEqual(parseSessionFile(file({entrypoint: 'sdk-cli'}), 101), null);
        assertEqual(parseSessionFile(file({kind: 'print'}), 101), null);
        assertEqual(parseSessionFile(file({entrypoint: 'claude-vscode'}), 101).status, 'working');
        assertEqual(parseSessionFile(JSON.stringify({pid: 101, status: 'waiting'}), 101).status, 'waiting');
    });
    it('a session written on another operating system does not count', () => {
        assertEqual(parseSessionFile(file({pidDomain: 'plan9:someone'}), 101), null);
        assertEqual(parseSessionFile(file({pidDomain: 'linux:abc:pid:[4026531836]'}), 101).status, 'working');
    });
    it('a file named for another pid, or with a pid that is not a number, is ignored', () => {
        assertEqual(parseSessionFile(file({}, 101), 202), null);
        assertEqual(parseSessionFile(file({pid: '101'}), 101), null);
    });
    it('malformed JSON and a non-object are skipped', () => {
        for (const text of ['{', '[]', 'null', '7'])
            assertEqual(parseSessionFile(text, 101), null, text);
    });
    it('a field of the wrong type reads as absent', () => {
        assertDeepEqual(parseSessionFile(file({procStart: 77}), 101), {status: 'working', procStart: null});
        assertEqual(parseSessionFile(file({kind: {}, entrypoint: 5, pidDomain: 1}), 101).status, 'working');
        assertEqual(parseSessionFile(file({status: 5}), 101), null);
    });
});

describe('statFields', () => {
    it('are counted from the last parenthesis', () => {
        assertDeepEqual(statFields(stat('S', '7322237', 'my (odd) cmd')), {state: 'S', startTime: '7322237'});
    });
    it('a truncated or empty line has none', () => {
        for (const bad of ['4242 (claude) S 1 2 3', '4242 (claude)', '4242 claude S', '', null])
            assertEqual(statFields(bad), null, String(bad));
    });
});

describe('isRunning', () => {
    it('a live process with the recorded start time, or none recorded', () => {
        assertEqual(isRunning(stat('S', '77'), '77'), true);
        assertEqual(isRunning(stat('R', '77'), null), true);
    });
    it('a recycled pid, a zombie, a dead process and garbage are not the session', () => {
        assertEqual(isRunning(stat('S', '78'), '77'), false);
        assertEqual(isRunning(stat('Z', '77'), '77'), false);
        assertEqual(isRunning(stat('X', '77'), null), false);
        assertEqual(isRunning(null, null), false);
        assertEqual(isRunning('garbage', null), false);
    });
});

describe('isIdle', () => {
    it('no reading or two zeroes', () => {
        assertEqual(isIdle(null), true);
        assertEqual(isIdle({working: 0, waiting: 0}), true);
        assertEqual(isIdle({working: 0, waiting: 1}), false);
    });
});

describe('sameActivity', () => {
    it('compares both counts', () => {
        assertEqual(sameActivity(noActivity(), {working: 0, waiting: 0}), true);
        assertEqual(sameActivity(noActivity(), {working: 1, waiting: 0}), false);
        assertEqual(sameActivity({working: 1, waiting: 1}, {working: 1, waiting: 2}), false);
    });
});

describe('sessionsDirOf', () => {
    it('sits beside the credentials file', () => {
        assertEqual(sessionsDirOf('/home/u/.claude/.credentials.json'), '/home/u/.claude/sessions');
        assertEqual(sessionsDirOf('/other/creds.json'), '/other/sessions');
    });
    it('a bare file name names no directory', () => assertEqual(sessionsDirOf('.credentials.json'), null));
});

system.exit(summary());
