// Z.AI: what the shell and the prefs process both need to know.
import {entry, keyGroup} from '../../prefs-rows.js';

export const META = Object.freeze({
    id: 'zai',
    label: 'Z.AI',
    dashboardUrl: 'https://z.ai/manage-apikey/coding-plan/personal/my-plan',
    detectable: ['key'],
    secrets: ['zai-api-key'],
    config: r => ({...r.keyed(), planTier: r.optStr('plan-tier')}),
    // Translators: "Z.AI" is a brand name, usually keep untranslated.
    prefs: _ => [keyGroup('zai', _('Z.AI'), _, {extra: [entry('zai-plan-tier', _('Plan tier (lite/pro/max)'))]})],
});
