// The login of the Kimi Code CLI (`~/.kimi-code`): its credentials file, its
// region marker and its token refresh. auth.kimi.com rotates the refresh token
// on every grant, so the new pair must go back to the CLI's own file, under the
// CLI's own lock (dir-lock.js), or the CLI is logged out.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {loadBytesAsync} from '../gio-file.js';
import {readJsonCredentials, updateJsonCredentials} from './creds-file.js';
import {decodeExpiresIn, postTokenRefresh} from './refresh.js';

export const CLIENT_ID = '17e5f671-d194-4dfb-9706-5516cb48c098';
export const LOGIN_COMMAND = 'kimi';
// The access token lives 15 minutes: a wider margin would refresh on most polls.
export const REFRESH_BUFFER_SECS = 120;
const TOKEN_LIFE_SECS = 900;

// The names of the region marker file, as the CLI writes them.
const MARKERS = Object.freeze({'mainland-cn': 'cn', global: 'global'});

const defaultHome = () => GLib.build_filenamev([GLib.get_home_dir(), '.kimi-code']);

export function defaultCredsPath() {
    return GLib.build_filenamev([defaultHome(), 'credentials', 'kimi-code.json']);
}

// The CLI home a credentials file belongs to (`<home>/credentials/<file>`).
export function homeOf(credsPath) {
    const dir = GLib.path_get_dirname(credsPath);
    return GLib.path_get_basename(dir) === 'credentials' ? GLib.path_get_dirname(dir) : defaultHome();
}

export function lockTarget(home) {
    return GLib.build_filenamev([home, 'oauth', 'kimi-code']);
}

// The region the CLI was installed for, or null. Never throws.
export async function readRegionMarker(home) {
    try {
        const bytes = await loadBytesAsync(Gio.File.new_for_path(GLib.build_filenamev([home, 'region'])));
        const marker = new TextDecoder().decode(bytes).trim();
        return Object.hasOwn(MARKERS, marker) ? MARKERS[marker] : null;
    } catch (_) {
        return null;
    }
}

// A signed-out CLI keeps the file, with both tokens empty.
export async function readLogin(path) {
    const raw = await readJsonCredentials(path, LOGIN_COMMAND);
    const text = v => (typeof v === 'string' ? v.trim() : '');
    return {
        accessToken: text(raw.access_token),
        refreshToken: text(raw.refresh_token),
        expiresAtSecs: Number.isFinite(raw.expires_at) ? raw.expires_at : 0,
    };
}

export function isUsable(login, nowSecs) {
    return login.accessToken !== '' && login.expiresAtSecs >= nowSecs + REFRESH_BUFFER_SECS;
}

// The server's error text may name the account, so only the status is kept.
export async function refresh(http, refreshToken, {endpoint, cancellable}) {
    const form = {client_id: CLIENT_ID, grant_type: 'refresh_token', refresh_token: refreshToken};
    const rr = await postTokenRefresh(http, {
        endpoint,
        headers: {'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json'},
        body: Object.entries(form).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&'),
        cancellable,
        label: 'kimi token response',
    });
    if (rr.kind === 'http')
        return {...rr, body: `token endpoint returned HTTP ${rr.status}`};
    if (!rr.ok)
        return rr;
    if (rr.accessToken.trim() === '')
        return {ok: false, kind: 'schema', message: 'kimi token response: empty access_token'};
    return rr;
}

// Folds a successful refresh into `login` and saves the pair.
export async function saveRefresh(path, login, {accessToken, payload}, nowSecs) {
    const rotated = typeof payload.refresh_token === 'string' && payload.refresh_token.trim() !== '';
    const expiresIn = decodeExpiresIn(payload.expires_in);
    // An odd lifetime must not cost the pair: the old refresh token is spent.
    const lifeSecs = expiresIn > 0 ? expiresIn : TOKEN_LIFE_SECS;
    login.accessToken = accessToken;
    if (rotated)
        login.refreshToken = payload.refresh_token;
    login.expiresAtSecs = nowSecs + lifeSecs;

    const restated = Object.fromEntries(['scope', 'token_type']
        .filter(k => typeof payload[k] === 'string').map(k => [k, payload[k]]));
    const saved = await updateJsonCredentials(path, existing => ({
        ...existing,
        ...restated,
        access_token: login.accessToken,
        refresh_token: login.refreshToken,
        expires_at: login.expiresAtSecs,
        expires_in: lifeSecs,
    }));
    return {rotated, saved};
}
