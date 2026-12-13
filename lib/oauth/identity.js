// The account an OAuth login belongs to, as a cache target: stable across
// token refreshes (unlike the tokens) and stored only as a fingerprint.
import {keyFingerprint} from '../key-fingerprint.js';
import {parseJwtClaims} from './jwt.js';

const UNKNOWN = 'account:unknown';

function nonEmpty(v) {
    return typeof v === 'string' && v !== '' ? v : null;
}

export function accountTarget(identity) {
    return identity ? `account:${keyFingerprint(identity)}` : UNKNOWN;
}

// `oauthAccount` of a `.claude.json`. One person in a personal plan and a team
// seat has one accountUuid and two logins, which only organizationUuid tells
// apart.
export function claudeIdentity(claudeJson) {
    const acct = claudeJson?.oauthAccount;
    const account = nonEmpty(acct?.accountUuid);
    if (!account)
        return null;
    return `${account}|${nonEmpty(acct.organizationUuid) ?? ''}`;
}

// Where the CLI keeps `.claude.json` for a credentials file: beside it under
// CLAUDE_CONFIG_DIR, in the home for the default ~/.claude (newest layout first).
export function claudeJsonCandidates(credsPath, home) {
    const dir = credsPath.includes('/') ? credsPath.slice(0, credsPath.lastIndexOf('/')) : '.';
    const beside = `${dir}/.claude.json`;
    return dir === `${home}/.claude` ? [`${home}/.claude.json`, beside] : [beside];
}

// The ChatGPT user and workspace: a workspace (`account_id`) is shared by a
// whole team, so the user is part of it.
export function chatgptIdentity(idToken, accountId) {
    const claims = parseJwtClaims(idToken);
    const auth = claims?.['https://api.openai.com/auth'];
    const user = nonEmpty(auth?.chatgpt_user_id) ?? nonEmpty(auth?.user_id) ?? nonEmpty(claims?.sub);
    const workspace = nonEmpty(accountId) ?? nonEmpty(auth?.chatgpt_account_id);
    if (!user && !workspace)
        return null;
    return `${user ?? ''}|${workspace ?? ''}`;
}

// The Kimi user, when the CLI's tokens are JWTs that name one.
export function kimiIdentity({accessToken, refreshToken}) {
    for (const token of [accessToken, refreshToken]) {
        const claims = parseJwtClaims(token);
        const user = nonEmpty(claims?.sub) ?? nonEmpty(claims?.user_id);
        if (user)
            return user;
    }
    return null;
}
