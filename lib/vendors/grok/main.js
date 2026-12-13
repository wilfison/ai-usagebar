import {errorResult} from '../../fetch-error.js';
import {isSuccess} from '../../http-util.js';
import {vendorFetch, bearerGet, runFetch} from '../fetch-common.js';
import {parseBalance, codec, targetKey, SchemaError} from './parser.js';
import {isTeamId, resolveTeam} from './team.js';

export const BASE_URL = 'https://management-api.x.ai';
export const VALIDATION_URL = `${BASE_URL}/auth/management-keys/validation`;

export function balanceUrl(team) {
    return `${BASE_URL}/v1/billing/teams/${team}/prepaid/balance`;
}

function doFetch(deps) {
    const {apiKey} = deps;
    const teamId = deps.teamId?.trim();
    if (teamId && !isTeamId(teamId))
        return errorResult(new SchemaError('grok: the Team ID in the preferences is not a UUID'));
    const balance = team => bearerGet(deps, balanceUrl(team));
    let unresolved = null;
    return runFetch(deps, {
        target: targetKey(BASE_URL, teamId, apiKey),
        codec,
        // Without a team id the key itself names its team, one request earlier.
        request: async () => {
            if (teamId)
                return balance(teamId);
            const res = await bearerGet(deps, VALIDATION_URL);
            if (res.error || !isSuccess(res.status))
                return res;
            try {
                return await balance(resolveTeam(res.bodyBytes));
            } catch (e) {
                unresolved = e;
                return res;
            }
        },
        parse: res => {
            if (unresolved)
                throw unresolved;
            return parseBalance(res.bodyBytes);
        },
        httpErrorMessage: status => `xAI Management API returned HTTP ${status}`,
        keepErrorBody: false,
    });
}

export const fetchSnapshot = vendorFetch('grok', deps => [deps.apiKey], doFetch);
