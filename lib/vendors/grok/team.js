// Which xAI team is billed. Pure: the prefs process reads it too (meta.js).
import {SchemaError, decodeJsonObject} from '../parse-common.js';

const text = v => (typeof v === 'string' ? v.trim() : '');

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;

// The API answers a plain HTTP 400 to any other shape, so it is checked here,
// where the error can say what to fix.
export function isTeamId(s) {
    return UUID.test(s);
}

// The team a management key bills. `scopeId` is a team only under a
// team-scoped key (or a legacy answer with no scope): under an
// organization-scoped one it is the organization, never read as a team.
export function resolveTeam(bytesOrText) {
    const obj = decodeJsonObject(bytesOrText, 'grok key validation');
    const scope = text(obj.scope).toUpperCase();
    const teamId = text(obj.teamId);
    if (scope === 'SCOPE_ORGANIZATION') {
        if (!isTeamId(teamId))
            throw new SchemaError('grok: this management key belongs to an organization, not a team; set the Team ID in the preferences');
        return teamId;
    }
    if (scope !== '' && scope !== 'SCOPE_TEAM')
        throw new SchemaError('grok: unknown management key scope; set the Team ID in the preferences');
    const team = text(obj.scopeId) || teamId;
    if (!isTeamId(team))
        throw new SchemaError('grok: the management key names no team; set the Team ID in the preferences');
    return team;
}
