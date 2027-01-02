// MiniMax: what the shell and the prefs process both need to know.
import {keyGroup, regionRow} from '../../prefs-rows.js';

export const META = Object.freeze({
    id: 'minimax',
    label: 'MiniMax',
    dashboardUrl: {global: 'https://platform.minimax.io/console/plan', cn: 'https://platform.minimaxi.com/console/plan'},
    detectable: ['key'],
    secrets: ['minimax-api-key'],
    refetchOn: ['minimax-region'],
    config: r => ({...r.keyed(), region: r.str('region')}),
    prefs: _ => [{
        ...keyGroup('minimax', _('MiniMax'), _, {optIn: true, extra: [regionRow('minimax', _)]}),
        description: _('Disabled by default. Needs a Token Plan key: a pay-as-you-go key does not work. Global and China are separate instances; a key works on its own region only.'),
    }],
});
