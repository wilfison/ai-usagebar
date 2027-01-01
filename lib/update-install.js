// What the self-update decides: which release asset, whether this copy may
// replace itself, whether a downloaded zip is ours, and what the UI shows.
// Pure; lib/update-installer.js does the IO.
import {vformat} from './format.js';
import {parseJsonObject} from './json.js';
import {Urgency} from './notify.js';
import {availableUpdate, isNewer, updateTitle} from './update-check.js';

export const UUID = 'ai-usagebar@wilfison';
export const ZIP_NAME = 'ai-usagebar@wilfison.shell-extension.zip';
// Always the latest release, never the version a notification named.
export const ZIP_URL = `https://github.com/wilfison/ai-usagebar/releases/latest/download/${ZIP_NAME}`;
export const SHA256_URL = `${ZIP_URL}.sha256`;
// Where github.com sends the asset downloads, seen with curl on 2026-12-22.
export const REDIRECT_HOSTS = Object.freeze(['release-assets.githubusercontent.com']);
export const MAX_ZIP_BYTES = 20 * 1024 * 1024;
export const MAX_SHA256_BYTES = 4096;
export const ZIP_TIMEOUT_MS = 120_000;

const SHA256_LINE_RE = /^([0-9a-fA-F]{64}) [ *](.+)$/;

// The hash `sha256sum` wrote for `fileName`, in lower case, or null.
export function parseSha256File(text, fileName) {
    if (typeof text !== 'string' || typeof fileName !== 'string')
        return null;
    for (const line of text.split(/\r?\n/)) {
        const match = SHA256_LINE_RE.exec(line);
        if (match && match[2] === fileName)
            return match[1].toLowerCase();
    }
    return null;
}

const trimSlashes = path => String(path ?? '').replace(/\/+$/, '');

// Only a real directory in the user's extensions dir that is not a git
// checkout: `install --force` deletes the target first, which would wipe a
// symlinked or cloned checkout, and a system copy is not ours.
export function canSelfUpdate({extensionDir, userExtensionsDir, isSymlink, isCheckout}) {
    if (isSymlink !== false || isCheckout !== false || !extensionDir || !userExtensionsDir)
        return false;
    return trimSlashes(extensionDir) === `${trimSlashes(userExtensionsDir)}/${UUID}`;
}

const EOCD_SIG = 0x06054b50;
const CENTRAL_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;
const EOCD_SIZE = 22;
const MAX_COMMENT = 0xffff;

function findEndOfCentralDir(view) {
    const last = view.byteLength - EOCD_SIZE;
    for (let at = last; at >= 0 && at >= last - MAX_COMMENT; at--) {
        if (view.getUint32(at, true) === EOCD_SIG)
            return at;
    }
    return -1;
}

function entryAt(view, bytes, at) {
    if (at + 46 > view.byteLength || view.getUint32(at, true) !== CENTRAL_SIG)
        return null;
    const nameLength = view.getUint16(at + 28, true);
    const next = at + 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (next > view.byteLength)
        return null;
    return {
        name: new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)),
        method: view.getUint16(at + 10, true),
        compressedSize: view.getUint32(at + 20, true),
        size: view.getUint32(at + 24, true),
        localAt: view.getUint32(at + 42, true),
        next,
    };
}

function entryData(view, bytes, entry) {
    const at = entry.localAt;
    if (at + 30 > view.byteLength || view.getUint32(at, true) !== LOCAL_SIG)
        return null;
    const start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
    const end = start + entry.compressedSize;
    return end <= view.byteLength ? bytes.subarray(start, end) : null;
}

// The root `metadata.json` of a zip, still compressed: `{method,
// compressedBytes, size}` with method 0 (stored) or 8 (deflate), or null.
export function zipMetadataEntry(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length < EOCD_SIZE)
        return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const eocd = findEndOfCentralDir(view);
    if (eocd < 0)
        return null;
    const count = view.getUint16(eocd + 10, true);
    let at = view.getUint32(eocd + 16, true);
    for (let i = 0; i < count; i++) {
        const entry = entryAt(view, bytes, at);
        if (entry === null)
            return null;
        if (entry.name === 'metadata.json') {
            if (entry.method !== 0 && entry.method !== 8)
                return null;
            const compressedBytes = entryData(view, bytes, entry);
            if (compressedBytes === null || (entry.method === 0 && entry.size !== entry.compressedSize))
                return null;
            return {method: entry.method, compressedBytes, size: entry.size};
        }
        at = entry.next;
    }
    return null;
}

// Null when the zip's metadata.json is this extension at a version newer than
// the running one and no older than the one on disk (`diskVersion`, null when
// unreadable), that lists the running shell's major (`shellMajor`, e.g. '51');
// else why not: 'json', 'uuid', 'version' or 'shell'. The disk is ahead of the
// running version between an install and the log-out, when a release taken
// back would be a downgrade. `install --force` checks none
// of it and deletes the working copy first, so a release that dropped this
// shell would leave no extension after the log-out.
export function checkZipMetadata(text, runningVersion, shellMajor, diskVersion = null) {
    const meta = parseJsonObject(text);
    if (meta === null)
        return 'json';
    if (meta.uuid !== UUID)
        return 'uuid';
    if (!isNewer(meta['version-name'], runningVersion) || isNewer(diskVersion, meta['version-name']))
        return 'version';
    const shells = meta['shell-version'];
    if (!shellMajor || !Array.isArray(shells) ||
        !shells.some(v => typeof v === 'string' && v.split('.')[0] === String(shellMajor)))
        return 'shell';
    return null;
}

// What the popup and the notification show: `{kind, version}`.
// 'offer' a newer release to install, 'link' one that can only be linked,
// 'restart' a version installed on disk that is not running yet, or 'none'.
export function updateView({state, running, disk, installable}) {
    const latest = state ? availableUpdate(state, running) : null;
    const onDisk = isNewer(disk, running) ? disk : null;
    if (latest !== null && (onDisk === null || isNewer(latest, onDisk)))
        return {kind: installable ? 'offer' : 'link', version: latest};
    if (onDisk !== null)
        return {kind: 'restart', version: onDisk};
    return {kind: 'none', version: null};
}

export function updateOfferNotification(version, _ = s => s) {
    return {
        title: updateTitle(version, _),
        // Translators: the body of the "Update available" notification when it can install.
        body: _('A new version is ready to install.'),
        urgency: Urgency.NORMAL,
        // Translators: buttons of the "Update available" notification.
        actions: [_('Update'), _("What's new")],
    };
}

export function installedNotification(version, _ = s => s) {
    return {
        // Translators: %s is the version number just installed (e.g. "1.20.0").
        title: vformat(_('Updated to %s'), version),
        body: _('Log out and back in to finish.'),
        urgency: Urgency.NORMAL,
    };
}

export function failedNotification(_ = s => s) {
    return {
        title: _('Update failed'),
        body: _('Could not install the update. Click to open the release page.'),
        urgency: Urgency.NORMAL,
    };
}

// The popup's first update item for a view: `{text, sensitive}`, or null
// when there is nothing to show. What's new sits beside it for 'offer' and
// 'restart'.
export function updateItemLabel({kind, version}, installing, _ = s => s) {
    if (kind === 'link')
        return {text: updateTitle(version, _), sensitive: true};
    if (kind === 'restart') {
        // Translators: a disabled popup item; %s is the version installed but not running yet.
        return {text: vformat(_('Updated to %s: log out to finish'), version), sensitive: false};
    }
    if (kind !== 'offer')
        return null;
    if (installing)
        return {text: _('Updating…'), sensitive: false};
    // Translators: a popup item that installs the newer release; %s is its version.
    return {text: vformat(_('Update to %s'), version), sensitive: true};
}
