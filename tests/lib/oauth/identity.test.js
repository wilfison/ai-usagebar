import system from 'system';

import {accountTarget, claudeIdentity, claudeJsonCandidates, chatgptIdentity, kimiIdentity} from '../../../lib/oauth/identity.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../../_assert.js';
import {fakeJwt} from '../../_harness.js';

const AUTH = 'https://api.openai.com/auth';

describe('accountTarget', () => {
    it('stores a fingerprint, never the identity', () => {
        const t = accountTarget('uuid-1|org-1');
        assertEqual(t.startsWith('account:'), true);
        assertEqual(t.includes('uuid-1'), false);
        assertEqual(t === accountTarget('uuid-1|org-2'), false);
    });
    it('an unknown account is one shared target', () => {
        assertEqual(accountTarget(null), 'account:unknown');
        assertEqual(accountTarget(''), 'account:unknown');
    });
});

describe('claudeIdentity', () => {
    it('the account and its organization', () => {
        assertEqual(claudeIdentity({oauthAccount: {accountUuid: 'a', organizationUuid: 'o', emailAddress: 'x@y'}}), 'a|o');
    });
    it('one account in two organizations is two logins', () => {
        const personal = claudeIdentity({oauthAccount: {accountUuid: 'a', organizationUuid: 'o1'}});
        assertEqual(personal === claudeIdentity({oauthAccount: {accountUuid: 'a', organizationUuid: 'o2'}}), false);
    });
    it('without an organization the account alone', () =>
        assertEqual(claudeIdentity({oauthAccount: {accountUuid: 'a'}}), 'a|'));
    it('no account is unknown', () => {
        for (const doc of [null, {}, {oauthAccount: null}, {oauthAccount: {accountUuid: ''}}, {oauthAccount: {accountUuid: 7}}])
            assertEqual(claudeIdentity(doc), null, JSON.stringify(doc));
    });
});

describe('claudeJsonCandidates', () => {
    it('the default ~/.claude looks in the home first', () =>
        assertDeepEqual(claudeJsonCandidates('/h/.claude/.credentials.json', '/h'), ['/h/.claude.json', '/h/.claude/.claude.json']));
    it('a CLAUDE_CONFIG_DIR keeps it beside the credentials', () =>
        assertDeepEqual(claudeJsonCandidates('/work/claude/.credentials.json', '/h'), ['/work/claude/.claude.json']));
});

describe('kimiIdentity', () => {
    const of = (accessToken, refreshToken = '') => kimiIdentity({accessToken, refreshToken});
    it('is the user a token names, the access token first', () => {
        assertEqual(of(fakeJwt({sub: 'u1'}), fakeJwt({sub: 'u2'})), 'u1');
        assertEqual(of('', fakeJwt({user_id: 'u2'})), 'u2');
    });
    it('is null for opaque tokens', () => assertEqual(of('opaque', 'opaque'), null));
});

describe('chatgptIdentity', () => {
    it('the user and the workspace', () =>
        assertEqual(chatgptIdentity(fakeJwt({[AUTH]: {chatgpt_user_id: 'u'}}), 'w'), 'u|w'));
    it('two members of one workspace are two accounts', () => {
        const a = chatgptIdentity(fakeJwt({[AUTH]: {chatgpt_user_id: 'u1'}}), 'w');
        assertEqual(a === chatgptIdentity(fakeJwt({[AUTH]: {chatgpt_user_id: 'u2'}}), 'w'), false);
    });
    it('falls back to user_id, then sub, and to the token\'s workspace', () => {
        assertEqual(chatgptIdentity(fakeJwt({[AUTH]: {user_id: 'u', chatgpt_account_id: 'w'}}), null), 'u|w');
        assertEqual(chatgptIdentity(fakeJwt({sub: 's'}), 'w'), 's|w');
    });
    it('the token does not change it across a refresh', () =>
        assertEqual(chatgptIdentity(fakeJwt({sub: 's', exp: 1}), 'w'), chatgptIdentity(fakeJwt({sub: 's', exp: 2}), 'w')));
    it('nothing to go on is unknown', () => {
        assertEqual(chatgptIdentity('', null), null);
        assertEqual(chatgptIdentity('not.a.jwt', null), null);
    });
});

system.exit(summary());
