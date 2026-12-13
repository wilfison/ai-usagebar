import system from 'system';
import GLib from 'gi://GLib';

import {warnOnFailure} from '../../lib/log.js';
import {describe, it, assertDeepEqual, summary} from '../_assert.js';

describe('warnOnFailure', () => {
    it('logs what failed and why, and does not throw', () => {
        const logged = [];
        // `console` is frozen in GJS, so the message is read from GLib's log.
        GLib.log_set_writer_func((level, fields) => {
            logged.push([level, new TextDecoder().decode(fields.MESSAGE)]);
            return GLib.LogWriterOutput.HANDLED;
        });
        warnOnFailure('refresh')(new Error('boom'));
        GLib.log_set_writer_default();
        assertDeepEqual(logged, [[GLib.LogLevelFlags.LEVEL_WARNING, 'ai-usagebar: refresh failed: Error: boom']]);
    });
});

system.exit(summary());
