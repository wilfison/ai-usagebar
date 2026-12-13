import {withTank} from '../../balance.js';
import {vendorAdapter, apiKeyFetch} from '../adapter-common.js';
import {fetchSnapshot} from './main.js';
import * as parser from './parser.js';
import {buildSection} from './section.js';

export const grokAdapter = vendorAdapter({
    id: 'grok',
    parser,
    buildSection,
    display: (snap, config) => withTank(snap, config.vendors.grok.displayLimit),
    fetchSnapshot: apiKeyFetch({vendor: 'grok', fetchSnapshot, extra: cfg => ({teamId: cfg.teamId})}),
});
