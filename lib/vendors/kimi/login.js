// Kimi without an API key: the Kimi Code CLI's login as the bearer.
import {withDirLock} from '../../oauth/dir-lock.js';
import {homeOf, isUsable, lockTarget, readLogin, refresh, saveRefresh} from '../../oauth/kimi.js';
import {errorResult, loading, LoginCommand} from '../../fetch-error.js';
import {authorizeOAuth} from '../oauth-authorize.js';

// runFetch's `authorize`: leaves in `login` a token that can be sent, or
// answers the result to stop on.
export function loginAuthorize({login, credsPath, endpoint, deps, lockTimings = {}}) {
    const {http, cache, secrets, signal} = deps;

    const settle = (retryScope, nowSecs) => authorizeOAuth({
        retryScope,
        tokens: login,
        // Only called for a token that cannot be used: always refresh.
        expiresAtSecs: 0,
        nowSecs,
        cache,
        loginCommand: LoginCommand.KIMI,
        retiredRefreshContinues: true,
        refresh: token => refresh(http, token, {endpoint, cancellable: signal}),
        apply: rr => {
            secrets.push(rr.accessToken, rr.payload.refresh_token);
            return saveRefresh(credsPath, login, rr, nowSecs);
        },
    });

    return async ({retryScope, now}) => {
        const nowSecs = Math.trunc(now.getTime() / 1000);
        if (isUsable(login, nowSecs))
            return null;
        if (login.refreshToken === '')
            return settle(retryScope, nowSecs);
        try {
            return await withDirLock(lockTarget(homeOf(credsPath)), async () => {
                // The CLI may have rotated the pair while this waited.
                Object.assign(login, await readLogin(credsPath));
                secrets.push(login.accessToken, login.refreshToken);
                return isUsable(login, nowSecs) ? null : settle(retryScope, nowSecs);
            }, {busy: loading, cancellable: signal, ...lockTimings});
        } catch (e) {
            return errorResult(e);
        }
    };
}
