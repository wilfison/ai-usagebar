import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import system from 'system';

import {
    UUID, ZIP_NAME, ZIP_URL, SHA256_URL, REDIRECT_HOSTS, MAX_ZIP_BYTES, MAX_SHA256_BYTES, ZIP_TIMEOUT_MS,
    parseSha256File, canSelfUpdate, zipMetadataEntry, checkZipMetadata, updateView,
    updateOfferNotification, installedNotification, failedNotification, updateItemLabel,
} from '../../lib/update-install.js';
import {STATE_VERSION} from '../../lib/update-check.js';
import {Urgency} from '../../lib/notify.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';

const HASH = 'ABCDEF0123456789abcdef0123456789abcdef0123456789abcdef0123456789';
const HOME = '/home/u/.local/share/gnome-shell/extensions';

// Gio only reads the fixture: the module under test is pure.
function fixture(name) {
    const dir = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
    const [, bytes] = Gio.File.new_for_path(`${dir}/../fixtures/update/${name}`).load_contents(null);
    return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
}

describe('constants', () => {
    it('always the latest release', () => {
        assertEqual(UUID, 'ai-usagebar@wilfison');
        assertEqual(ZIP_URL, `https://github.com/wilfison/ai-usagebar/releases/latest/download/${ZIP_NAME}`);
        assertEqual(SHA256_URL, `${ZIP_URL}.sha256`);
        assertDeepEqual([...REDIRECT_HOSTS], ['release-assets.githubusercontent.com']);
        assertEqual(MAX_ZIP_BYTES, 20 * 1024 * 1024);
        assertEqual(MAX_SHA256_BYTES, 4096);
        assertEqual(ZIP_TIMEOUT_MS, 120_000);
    });
});

describe('parseSha256File', () => {
    it('two spaces or a star, hash in lower case', () => {
        assertEqual(parseSha256File(`${HASH}  ${ZIP_NAME}\n`, ZIP_NAME), HASH.toLowerCase());
        assertEqual(parseSha256File(`${HASH} *${ZIP_NAME}\n`, ZIP_NAME), HASH.toLowerCase());
    });
    it('CRLF and a last line without newline', () => {
        assertEqual(parseSha256File(`x\r\n${HASH}  ${ZIP_NAME}\r\n`, ZIP_NAME), HASH.toLowerCase());
        assertEqual(parseSha256File(`${HASH}  ${ZIP_NAME}`, ZIP_NAME), HASH.toLowerCase());
    });
    it('the line of the right file among others', () => {
        const other = '1'.repeat(64);
        assertEqual(parseSha256File(`${other}  other.zip\n${HASH}  ${ZIP_NAME}\n`, ZIP_NAME), HASH.toLowerCase());
    });
    it('null for anything else', () => {
        for (const [text, label] of [
            ['', 'empty'],
            [`${HASH.slice(1)}  ${ZIP_NAME}`, 'short hash'],
            [`${HASH}0  ${ZIP_NAME}`, 'long hash'],
            [`${'g'.repeat(64)}  ${ZIP_NAME}`, 'not hex'],
            [`${HASH}  other.zip`, 'other name'],
            [`${HASH} ${ZIP_NAME}`, 'one space'],
            [null, 'not a string'],
            [42, 'number'],
        ])
            assertEqual(parseSha256File(text, ZIP_NAME), null, label);
    });
});

describe('canSelfUpdate', () => {
    const can = (extensionDir, userExtensionsDir = HOME, isSymlink = false) =>
        canSelfUpdate({extensionDir, userExtensionsDir, isSymlink, isCheckout: false});
    it('the user extensions dir', () => assertEqual(can(`${HOME}/${UUID}`), true));
    it('a trailing slash on either', () => {
        assertEqual(can(`${HOME}/${UUID}/`), true);
        assertEqual(can(`${HOME}/${UUID}`, `${HOME}/`), true);
    });
    it('a custom XDG_DATA_HOME', () =>
        assertEqual(can(`/data/x/gnome-shell/extensions/${UUID}`, '/data/x/gnome-shell/extensions'), true));
    it('a symlink', () => assertEqual(can(`${HOME}/${UUID}`, HOME, true), false));
    it('an unknown symlink state', () =>
        assertEqual(canSelfUpdate({extensionDir: `${HOME}/${UUID}`, userExtensionsDir: HOME, isCheckout: false}), false));
    it('a git checkout cloned in place, or an unknown one', () => {
        for (const isCheckout of [true, undefined])
            assertEqual(canSelfUpdate({extensionDir: `${HOME}/${UUID}`, userExtensionsDir: HOME, isSymlink: false, isCheckout}), false);
    });
    it('a system install', () => assertEqual(can(`/usr/share/gnome-shell/extensions/${UUID}`), false));
    it('a checkout elsewhere', () => assertEqual(can('/home/u/Projects/ai-usagebar'), false));
    it('another uuid in the right dir', () => assertEqual(can(`${HOME}/other@x`), false));
});

describe('zipMetadataEntry', () => {
    it('a stored entry', () => {
        const entry = zipMetadataEntry(fixture('stored.zip'));
        assertEqual(entry.method, 0);
        const meta = JSON.parse(new TextDecoder().decode(entry.compressedBytes));
        assertEqual(meta['version-name'], '9.0.0');
        assertEqual(entry.size, entry.compressedBytes.length);
    });
    it('a deflate entry, at the root, not lib/metadata.json', () => {
        const entry = zipMetadataEntry(fixture('deflate.zip'));
        assertEqual(entry.method, 8);
        assertEqual(entry.size > 0, true);
        assertEqual(entry.compressedBytes.length > 0, true);
    });
    it('no root metadata.json', () => assertEqual(zipMetadataEntry(fixture('no-metadata.zip')), null));
    it('a truncated zip', () => {
        const bytes = fixture('stored.zip');
        assertEqual(zipMetadataEntry(bytes.subarray(0, bytes.length - 30)), null);
        assertEqual(zipMetadataEntry(bytes.subarray(0, 100)), null);
    });
    it('random bytes', () => {
        const bytes = new Uint8Array(4096);
        let seed = 7;
        for (let i = 0; i < bytes.length; i++) {
            seed = (seed * 1103515245 + 12345) & 0x7fffffff;
            bytes[i] = seed & 0xff;
        }
        assertEqual(zipMetadataEntry(bytes), null);
    });
    it('not bytes', () => {
        assertEqual(zipMetadataEntry(null), null);
        assertEqual(zipMetadataEntry(new Uint8Array(0)), null);
    });
});

describe('checkZipMetadata', () => {
    const meta = obj => JSON.stringify({'shell-version': ['50', '51'], ...obj});
    const check = (obj, running, shell = '51') => checkZipMetadata(meta(obj), running, shell);
    it('ours and newer', () => assertEqual(checkZipMetadata(meta({uuid: UUID, 'version-name': '1.20.0'}), '1.19.0', '51'), null));
    it('a shell-version that lists the running shell, by its major', () => {
        assertEqual(check({uuid: UUID, 'version-name': '1.20.0'}, '1.19.0', '50'), null);
        assertEqual(check({uuid: UUID, 'version-name': '1.20.0', 'shell-version': ['3.38', '51.1']}, '1.19.0'), null);
    });
    it('a shell-version without the running shell', () => {
        assertEqual(check({uuid: UUID, 'version-name': '1.20.0'}, '1.19.0', '47'), 'shell');
        assertEqual(check({uuid: UUID, 'version-name': '1.20.0', 'shell-version': ['510']}, '1.19.0'), 'shell');
    });
    it('a missing or malformed shell-version, or no running shell', () => {
        for (const shells of [undefined, '51', [51], []])
            assertEqual(check({uuid: UUID, 'version-name': '1.20.0', 'shell-version': shells}, '1.19.0'), 'shell', String(shells));
        assertEqual(check({uuid: UUID, 'version-name': '1.20.0'}, '1.19.0', null), 'shell');
    });
    it('another uuid', () => assertEqual(checkZipMetadata(meta({uuid: 'x@y', 'version-name': '1.20.0'}), '1.19.0'), 'uuid'));
    it('same or older version', () => {
        assertEqual(checkZipMetadata(meta({uuid: UUID, 'version-name': '1.19.0'}), '1.19.0'), 'version');
        assertEqual(checkZipMetadata(meta({uuid: UUID, 'version-name': '1.18.0'}), '1.19.0'), 'version');
        assertEqual(checkZipMetadata(meta({uuid: UUID}), '1.19.0'), 'version');
    });
    for (const [running, disk, zip, expected] of [
        ['1.0', '1.0', '1.1', null],
        ['1.0', '1.2', '1.1', 'version'],
        ['1.0', '1.2', '1.2', null],
        ['1.0', '1.2', '1.3', null],
        ['1.0', '1.0', '1.0', 'version'],
        ['1.0', null, '1.1', null],
    ]) {
        it(`running ${running}, ${disk} on disk, zip ${zip} -> ${expected ?? 'installs'}`, () =>
            assertEqual(checkZipMetadata(meta({uuid: UUID, 'version-name': zip}), running, '51', disk), expected));
    }
    it('not a JSON object', () => {
        assertEqual(checkZipMetadata('{', '1.19.0'), 'json');
        assertEqual(checkZipMetadata('[1]', '1.19.0'), 'json');
    });
});

describe('updateView', () => {
    const state = latest => latest === null ? null : {version: STATE_VERSION, nextCheckAt: 0, latest, notified: null};
    const view = (latest, running, disk, installable) => updateView({state: state(latest), running, disk, installable});
    for (const [latest, running, disk, installable, kind, version] of [
        ['1.20.0', '1.19.0', '1.19.0', true, 'offer', '1.20.0'],
        ['1.20.0', '1.19.0', '1.19.0', false, 'link', '1.20.0'],
        ['1.20.0', '1.19.0', '1.20.0', true, 'restart', '1.20.0'],
        ['1.21.0', '1.19.0', '1.20.0', true, 'offer', '1.21.0'],
        [null, '1.19.0', '1.20.0', true, 'restart', '1.20.0'],
        ['1.19.0', '1.19.0', null, true, 'none', null],
        ['1.20.0', '1.19.0', null, true, 'offer', '1.20.0'],
        ['1.18.0', '1.19.0', '1.19.0', true, 'none', null],
    ]) {
        it(`${latest} / ${running} / ${disk} / ${installable} -> ${kind}`, () =>
            assertDeepEqual(view(latest, running, disk, installable), {kind, version}));
    }
});

describe('notifications', () => {
    const upper = s => s.toUpperCase();
    it('the offer: title, body and the two actions in order', () => {
        assertDeepEqual(updateOfferNotification('1.20.0'), {
            title: 'Update available: 1.20.0',
            body: 'A new version is ready to install.',
            urgency: Urgency.NORMAL,
            actions: ['Update', "What's new"],
        });
        assertDeepEqual(updateOfferNotification('1.20.0', upper).actions, ['UPDATE', "WHAT'S NEW"]);
    });
    it('installed', () => {
        const n = installedNotification('1.20.0');
        assertEqual(n.title, 'Updated to 1.20.0');
        assertEqual(n.body, 'Log out and back in to finish.');
    });
    it('failed', () => {
        const n = failedNotification();
        assertEqual(n.title, 'Update failed');
        assertEqual(n.body, 'Could not install the update. Click to open the release page.');
        assertEqual(failedNotification(upper).title, 'UPDATE FAILED');
    });
});

describe('updateItemLabel', () => {
    it('offer: Update to X, or Updating… while installing', () => {
        assertDeepEqual(updateItemLabel({kind: 'offer', version: '1.20.0'}, false), {text: 'Update to 1.20.0', sensitive: true});
        assertDeepEqual(updateItemLabel({kind: 'offer', version: '1.20.0'}, true), {text: 'Updating…', sensitive: false});
    });
    it('restart: the log-out reminder, insensitive', () =>
        assertDeepEqual(updateItemLabel({kind: 'restart', version: '1.20.0'}, false),
            {text: 'Updated to 1.20.0: log out to finish', sensitive: false}));
    it('link: the plain item', () =>
        assertDeepEqual(updateItemLabel({kind: 'link', version: '1.20.0'}, false), {text: 'Update available: 1.20.0', sensitive: true}));
    it('none: nothing', () => assertEqual(updateItemLabel({kind: 'none', version: null}, false), null));
});

system.exit(summary());
