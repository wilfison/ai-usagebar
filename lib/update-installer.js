// Downloads the latest release, checks it and installs it with
// `gnome-extensions install --force`. The rules live in lib/update-install.js.
import {request} from './http.js';
import {isSuccess} from './http-util.js';
import {parseJsonObject} from './json.js';
import {parseVersion} from './update-check.js';
import {
    MAX_SHA256_BYTES, MAX_ZIP_BYTES, REDIRECT_HOSTS, SHA256_URL, ZIP_NAME, ZIP_TIMEOUT_MS, ZIP_URL,
    canSelfUpdate, checkZipMetadata, parseSha256File, zipMetadataEntry,
} from './update-install.js';
import {updateIo} from './update-io.js';

// Module state, not the instance's: it outlives disable() and enable(), so a
// click after the screen lock joins the install still running.
let _inFlight = null;
// The version a fake install put "on disk" (AI_USAGEBAR_FAKE_UPDATE).
let _fakeDisk = null;

function fail(reason, status = 0) {
    // A category and a status only: the asset URLs carry a signed query.
    console.warn(`ai-usagebar: update install failed: ${reason}${status ? ` (HTTP ${status})` : ''}`);
    return {ok: false, reason};
}

class Failure extends Error {
    constructor(reason, status = 0) {
        super(reason);
        this.reason = reason;
        this.status = status;
    }
}

export class Updater {
    // `cancellable` is the extension's, cancelled in disable(); `shellMajor`
    // the running shell's major version; `devFetch` carries the fake update,
    // `http` and `io` are for the tests.
    constructor({extensionDir, cancellable, shellMajor, devFetch = null, http = request, io = updateIo}) {
        this._shellMajor = shellMajor;
        this._devFetch = devFetch?.fakeUpdate ? devFetch : null;
        this._dir = extensionDir;
        this._cancellable = cancellable;
        this._http = http;
        this._io = io;
        this._isSymlink = null;
        this._isCheckout = null;
        this._ready = null;
    }

    // Settles once the symlink check is done; canInstall() is false until then.
    ready() {
        this._ready ??= this._devFetch ? Promise.resolve().then(() => {
            this._isSymlink = false;
            this._isCheckout = false;
        }) : this._probe();
        return this._ready;
    }

    // A symlink, or a git checkout cloned in place: `install --force` would
    // delete either.
    async _probe() {
        [this._isSymlink, this._isCheckout] = await Promise.all([
            this._io.isSymlink(this._dir), this._io.exists(`${this._dir}/.git`),
        ]);
    }

    canInstall() {
        if (this._devFetch)
            return this._isSymlink !== null;
        return canSelfUpdate({
            extensionDir: this._dir,
            userExtensionsDir: this._io.userExtensionsDir(),
            isSymlink: this._isSymlink,
            isCheckout: this._isCheckout,
        });
    }

    // The version-name on disk, or null (also mid `install --force`).
    async diskVersion() {
        if (this._devFetch && _fakeDisk !== null)
            return _fakeDisk;
        const version = parseJsonObject(await this._io.readText(`${this._dir}/metadata.json`))?.['version-name'];
        return parseVersion(version) ? version : null;
    }

    get installing() {
        return _inFlight !== null;
    }

    // `{ok: true, version}` or `{ok: false, reason}`; never rejects. Every
    // caller, of any instance, shares the install in progress.
    install(runningVersion) {
        _inFlight ??= (this._devFetch ? this._fakeInstall() : this._install(runningVersion))
            .catch(e => (e instanceof Failure ? fail(e.reason, e.status) : fail('error')))
            .finally(() => {
                _inFlight = null;
            });
        return _inFlight;
    }

    removeStale() {
        return this._io.removeStale().catch(e => console.debug(`ai-usagebar: stale update dirs: ${e}`));
    }

    async _fakeInstall() {
        const result = await this._devFetch.fakeInstall(this._cancellable);
        if (result.ok)
            _fakeDisk = result.version;
        return result.ok ? result : fail(result.reason);
    }

    async _install(runningVersion) {
        await this._probe();
        if (!this.canInstall())
            throw new Failure('symlink');
        const shaText = new TextDecoder().decode(await this._download(SHA256_URL, MAX_SHA256_BYTES));
        const zip = await this._download(ZIP_URL, MAX_ZIP_BYTES, ZIP_TIMEOUT_MS);
        const published = parseSha256File(shaText, ZIP_NAME);
        if (zip.length === 0)
            throw new Failure('http');
        if (published === null || this._io.sha256(zip) !== published)
            throw new Failure('checksum');
        const version = await this._zipVersion(zip, runningVersion);
        if (this._cancellable?.is_cancelled())
            throw new Failure('cancelled');
        await this._run(zip);
        if (await this.diskVersion() !== version)
            throw new Failure('verify');
        return {ok: true, version};
    }

    async _download(url, maxBytes, timeoutMs) {
        const res = await this._http({
            url, maxBytes, timeoutMs, redirectHosts: [...REDIRECT_HOSTS], cancellable: this._cancellable,
        });
        const kind = res.error?.kind;
        if (kind === 'too_large' || kind === 'cancelled')
            throw new Failure(kind);
        if (res.error || !isSuccess(res.status))
            throw new Failure('http', res.status);
        return res.bodyBytes;
    }

    // The version-name of the zip's metadata.json, once it is ours and newer.
    async _zipVersion(zip, runningVersion) {
        const entry = zipMetadataEntry(zip);
        const bytes = entry?.method === 8 ? await this._io.inflateRaw(entry.compressedBytes) : entry?.compressedBytes;
        if (!bytes)
            throw new Failure('zip');
        const text = new TextDecoder().decode(bytes);
        const reason = checkZipMetadata(text, runningVersion, this._shellMajor, await this.diskVersion());
        if (reason !== null)
            throw new Failure(reason === 'json' ? 'zip' : reason);
        return JSON.parse(text)['version-name'];
    }

    async _run(zip) {
        const dir = this._io.makeTmpDir();
        try {
            const zipPath = `${dir}/${ZIP_NAME}`;
            await this._io.writeFile(zipPath, zip);
            const binary = this._io.findProgram('gnome-extensions');
            if (!binary)
                throw new Failure('no_binary');
            const {status, output} = await this._io.run([binary, 'install', '--force', zipPath]);
            if (status !== 0) {
                console.warn(`ai-usagebar: gnome-extensions install exited ${status}: ${output}`);
                throw new Failure('subprocess');
            }
        } finally {
            await this._io.removeTree(dir).catch(() => { /* best-effort */ });
        }
    }
}
