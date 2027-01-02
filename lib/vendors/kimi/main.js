import {accountTarget, kimiIdentity} from '../../oauth/identity.js';
import {homeOf, readLogin, readRegionMarker} from '../../oauth/kimi.js';
import {shownEnvName} from '../../config-resolve.js';
import {errorResult, LoginCommand, NO_API_KEY, NOT_LOGGED_IN} from '../../fetch-error.js';
import {vendorFetch, bearerGet, optionalRequest, runFetch} from '../fetch-common.js';
import {keyTarget} from '../parse-common.js';
import {loginAuthorize} from './login.js';
import {parseUsage, planLabelFromMe, codec} from './parser.js';

// Two deployments: a key or a login of one means nothing to the other.
const DOMAINS = Object.freeze({cn: 'kimi.com', global: 'kimi.ai'});

export function endpointsOf(region) {
    const domain = DOMAINS[region] ?? DOMAINS.cn;
    return {
        usages: `https://api.${domain}/coding/v1/usages`,
        me: `https://api.${domain}/coding/v1/me`,
        token: `https://auth.${domain}/api/oauth/token`,
    };
}

export const {usages: USAGES_URL, me: ME_URL, token: TOKEN_URL} = endpointsOf('cn');

const errorMessage = status => `Kimi API returned HTTP ${status}`;

// `auto` follows the region the CLI was installed for, mainland China without one.
async function resolveEndpoints({region, credsPath}) {
    const known = Object.hasOwn(DOMAINS, region ?? '') ? region : null;
    return endpointsOf(known ?? (credsPath ? await readRegionMarker(homeOf(credsPath)) : null));
}

function fetchUsage(deps, endpoints, {bearer, ...auth}) {
    const get = url => bearerGet(deps, url, bearer());
    return runFetch(deps, {
        ...auth,
        codec,
        request: () => get(endpoints.usages),
        // /me only supplies the tier name; its failure must never cost the quota.
        extra: () => optionalRequest(get(endpoints.me), res => planLabelFromMe(res.bodyBytes), null),
        parse: res => parseUsage(res.bodyBytes),
        enrich: (snapshot, label) => (label === null ? snapshot : {...snapshot, plan: label}),
        // The upstream/proxy body can carry the key or arbitrary markup, so a
        // generic message is stored instead.
        httpErrorMessage: errorMessage,
        keepErrorBody: false,
    });
}

function noCredentials(e, {credsPath, apiKeyEnv}) {
    if (e?.code !== NOT_LOGGED_IN)
        return errorResult(e);
    const envName = shownEnvName(apiKeyEnv);
    return errorResult({
        code: NO_API_KEY,
        message: `Kimi: no API key and no Kimi Code login at ${credsPath}; ` +
            `${envName ? `export ${envName}, ` : ''}set a key in the extension preferences or run \`${LoginCommand.KIMI}\` to log in`,
        loginCommand: LoginCommand.KIMI,
        envName,
        credsPath,
    });
}

async function doFetch(deps) {
    const {apiKey, credsPath, secrets} = deps;
    const endpoints = deps.endpoints ?? await resolveEndpoints(deps);
    if (apiKey)
        return fetchUsage(deps, endpoints, {bearer: () => apiKey, target: keyTarget(endpoints.usages, apiKey)});

    let login;
    try {
        login = await readLogin(credsPath);
    } catch (e) {
        return noCredentials(e, deps);
    }
    secrets.push(login.accessToken, login.refreshToken);
    return fetchUsage(deps, endpoints, {
        bearer: () => login.accessToken,
        target: `${endpoints.usages}|${accountTarget(kimiIdentity(login))}`,
        authorize: loginAuthorize({login, credsPath, endpoint: endpoints.token, deps, lockTimings: deps.lockTimings}),
        loginCommand: LoginCommand.KIMI,
    });
}

// An API key wins; the login's tokens are redacted once read from its file.
export const fetchSnapshot = vendorFetch('kimi', deps => [deps.apiKey], doFetch);
