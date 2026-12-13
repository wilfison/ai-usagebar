import {balanceSection} from '../balance-common.js';
import {severity} from './parser.js';

export function buildSection(snapshot, meta, ctx) {
    const {_} = ctx;
    return balanceSection({
        // Grok (xAI) is a brand name, kept verbatim.
        title: 'Grok (xAI)',
        snapshot,
        severity: severity(snapshot),
        // Translators: credit bought in advance for the xAI API; under the balance.
        subLine: _('Prepaid API credit'),
    }, meta, ctx);
}
