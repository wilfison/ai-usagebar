import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {request as defaultRequest} from '../http.js';
import {readJsonCredentials, updateJsonCredentials, supersededBy} from './creds-file.js';
import {postTokenRefresh, decodeExpiresIn} from './refresh.js';
import {loadBytesAsync} from '../gio-file.js';
import {isObject} from '../json.js';
import {claudeIdentity, claudeJsonCandidates} from './identity.js';

export {needsRefresh, parseErrorBody, REFRESH_BUFFER_SECS} from './refresh.js';

export const TOKEN_URL = 'https://platform.claude.com/v1/oauth/token';
export const CLIENT_ID = '9d1c250a-e61b-44d9-88ed-5944d1962f5e';
export const BETA_HEADER = 'oauth-2025-04-20';
export const USER_AGENT = 'claude-cli/1.0';

export function defaultCredsPath() {
    return GLib.build_filenamev([GLib.get_home_dir(), '.claude', '.credentials.json']);
}

function toMsEpoch(v) {
    // Accept integer or float; floats truncate toward zero.
    if (typeof v !== 'number' || !Number.isFinite(v))
        throw new Error('expiresAt must be a number');
    return Math.trunc(v);
}

function normalize(raw) {
    const block = raw?.claudeAiOauth;
    if (!isObject(block))
        throw new Error('claudeAiOauth missing or not an object');

    const accessToken = block.accessToken;
    const refreshToken = block.refreshToken;
    if (typeof accessToken !== 'string' || typeof refreshToken !== 'string')
        throw new Error('accessToken/refreshToken must be strings');

    return {
        accessToken,
        refreshToken,
        expiresAtMs: toMsEpoch(block.expiresAt),
        subscriptionType: typeof block.subscriptionType === 'string' ? block.subscriptionType : '',
        rateLimitTier: typeof block.rateLimitTier === 'string' ? block.rateLimitTier : '',
        scopes: block.scopes ?? null,
    };
}

export async function readCreds(path) {
    const raw = await readJsonCredentials(path, 'claude');
    try {
        return {oauth: normalize(raw), raw};
    } catch (e) {
        throw new Error(`could not parse ${path}: ${e?.message ?? e}. Run \`claude\` to re-authenticate.`, {cause: e});
    }
}

// The login's account from the CLI's `.claude.json`, or null when no
// candidate names one. Never throws: an unknown account only loses the binding.
export async function readClaudeIdentity(credsPath) {
    for (const path of claudeJsonCandidates(credsPath, GLib.get_home_dir())) {
        try {
            const bytes = await loadBytesAsync(Gio.File.new_for_path(path));
            const identity = bytes === null ? null : claudeIdentity(JSON.parse(new TextDecoder().decode(bytes)));
            if (identity)
                return identity;
        } catch (_) {
            // Unreadable or not JSON: try the next one.
        }
    }
    return null;
}

export async function refresh(http, refreshToken, opts = {}) {
    const rr = await postTokenRefresh(http ?? defaultRequest, {
        endpoint: opts.endpoint ?? TOKEN_URL,
        headers: {
            'Content-Type': 'application/json',
            'anthropic-beta': BETA_HEADER,
            'User-Agent': USER_AGENT,
        },
        body: JSON.stringify({grant_type: 'refresh_token', client_id: CLIENT_ID, refresh_token: refreshToken}),
        timeoutMs: opts.timeoutMs,
        cancellable: opts.cancellable,
        label: 'token refresh response',
        httpFallback: status => (status < 500 ? 'Refresh failed' : 'Invalid refresh response'),
    });
    if (!rr.ok)
        return rr;
    const expiresIn = decodeExpiresIn(rr.payload.expires_in);
    if (expiresIn === null)
        return {ok: false, kind: 'schema', message: 'token refresh response: missing or non-numeric expires_in'};
    const newRefresh = typeof rr.payload.refresh_token === 'string' ? rr.payload.refresh_token : null;
    const refreshExpiresIn = decodeExpiresIn(rr.payload.refresh_token_expires_in);
    return {ok: true, accessToken: rr.accessToken, refreshToken: newRefresh, expiresIn, refreshExpiresIn};
}

// Folds a successful refresh into `oauth`; `rotated` means a new refresh
// token exists only in memory until writeBack persists it.
export function applyRefresh(oauth, rr, nowMs) {
    oauth.accessToken = rr.accessToken;
    if (rr.refreshToken)
        oauth.refreshToken = rr.refreshToken;
    oauth.expiresAtMs = nowMs + rr.expiresIn * 1000;
    if (rr.refreshExpiresIn > 0)
        oauth.refreshExpiresAtMs = nowMs + rr.refreshExpiresIn * 1000;
    return {rotated: Boolean(rr.refreshToken)};
}

// `raw` is the file as the fetch read it, merged into when it cannot be read
// again; with `spentRefreshToken`, a file holding another refresh token by
// now is left alone (`superseded`).
export function writeBack(path, newOauth, {raw = null, spentRefreshToken = null} = {}) {
    return updateJsonCredentials(path, existing => {
        const existingBlock = isObject(existing.claudeAiOauth) ? existing.claudeAiOauth : {};
        if (supersededBy(existingBlock.refreshToken, spentRefreshToken))
            return null;
        const oauthBlock = {
            ...existingBlock,
            accessToken: newOauth.accessToken,
            refreshToken: newOauth.refreshToken,
            expiresAt: Math.trunc(newOauth.expiresAtMs),
        };
        // The expiry on disk is that of the token on disk, not of a rotated one.
        if (newOauth.refreshExpiresAtMs)
            oauthBlock.refreshTokenExpiresAt = Math.trunc(newOauth.refreshExpiresAtMs);
        else if (existingBlock.refreshToken !== newOauth.refreshToken)
            delete oauthBlock.refreshTokenExpiresAt;
        if (newOauth.subscriptionType)
            oauthBlock.subscriptionType = newOauth.subscriptionType;
        if (newOauth.rateLimitTier)
            oauthBlock.rateLimitTier = newOauth.rateLimitTier;
        if (newOauth.scopes !== null && newOauth.scopes !== undefined)
            oauthBlock.scopes = newOauth.scopes;
        return {...existing, claudeAiOauth: oauthBlock};
    }, {fallback: raw});
}
