import {
    readAuth, expiresAtSecs, planType, refresh, applyRefresh, writeBack, TOKEN_URL,
} from '../../oauth/openai.js';
import {accountTarget, chatgptIdentity} from '../../oauth/identity.js';
import {vendorFetch, httpGet, optionalRequest, runFetch} from '../fetch-common.js';
import {errorResult, LoginCommand} from '../../fetch-error.js';
import {authorizeOAuth} from '../oauth-authorize.js';
import {parseUsage, parseResetCredits, mergeResetCredits, codec} from './parser.js';

export const USAGE_URL = 'https://chatgpt.com/backend-api/wham/usage';
export const USER_AGENT = 'codex-cli';

export function resetCreditsUrl(usageUrl) {
    return usageUrl.replace(/\/usage$/u, '/rate-limit-reset-credits');
}
// Optional detail: its failure never reaches the user, and its body is
// discarded so an account-identifying error never lands in a log.
function withResetDetails(snapshot, deps, url, headers) {
    if (!snapshot.resetCredits || snapshot.resetCredits.available === 0)
        return Promise.resolve(snapshot);
    return optionalRequest(httpGet(deps, url, headers), res => mergeResetCredits(snapshot, parseResetCredits(res.bodyBytes)), snapshot);
}

function usageHeaders(tokens) {
    const headers = {Authorization: `Bearer ${tokens.accessToken}`, 'User-Agent': USER_AGENT};
    if (tokens.accountId)
        headers['ChatGPT-Account-Id'] = tokens.accountId;
    return headers;
}

async function doFetch(deps) {
    const {http, credsPath} = deps;
    const endpoints = deps.endpoints ?? {usage: USAGE_URL, token: TOKEN_URL};
    const now = deps.now ?? new Date();
    const signal = deps.signal ?? undefined;

    let auth;
    try {
        auth = await readAuth(credsPath);
    } catch (e) {
        return errorResult(e);
    }
    const planHint = planType(auth.tokens);
    const target = accountTarget(chatgptIdentity(auth.tokens.idToken, auth.tokens.accountId));

    const {cache, secrets} = deps;
    secrets.push(auth.tokens.accessToken, auth.tokens.refreshToken, auth.tokens.idToken);
    return runFetch({...deps, now}, {
        target,
        codec,
        // Under a 429 backoff runFetch never gets here: no token refresh either.
        authorize: ({retryScope}) => authorizeOAuth({
            retryScope,
            tokens: auth.tokens,
            expiresAtSecs: expiresAtSecs(auth.tokens),
            nowSecs: Math.trunc(now.getTime() / 1000),
            cache,
            loginCommand: LoginCommand.CODEX,
            retiredRefreshContinues: true,
            refresh: token => refresh(http, token, {endpoint: endpoints.token, cancellable: signal}),
            apply: async rr => {
                secrets.push(rr.accessToken, rr.refreshToken, rr.idToken);
                const spentRefreshToken = auth.tokens.refreshToken;
                const {rotated} = applyRefresh(auth.tokens, rr, Math.trunc(now.getTime() / 1000));
                return {rotated, saved: await writeBack(credsPath, auth, {spentRefreshToken})};
            },
        }),
        request: () => httpGet(deps, endpoints.usage, usageHeaders(auth.tokens)),
        parse: res => parseUsage(res.bodyBytes, planHint),
        enrich: snapshot => withResetDetails(snapshot, deps, resetCreditsUrl(endpoints.usage), usageHeaders(auth.tokens)),
        httpErrorMessage: status => `usage request failed (HTTP ${status})`,
        // A rejected token may need a new login (no refresh token to try).
        loginCommand: LoginCommand.CODEX,
    });
}

// The tokens are redacted inside doFetch, once read from the credentials.
export const fetchSnapshot = vendorFetch('openai', () => [], doFetch);
