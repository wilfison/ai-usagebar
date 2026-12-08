import {withTank} from '../../balance.js';
import {vendorAdapter, apiKeyFetch} from '../adapter-common.js';
import {fetchSnapshot} from './main.js';
import * as parser from './parser.js';
import {buildSection} from './section.js';

export const deepseekAdapter = vendorAdapter({
    id: 'deepseek',
    parser,
    buildSection,
    display: (snap, config) => withTank(snap, config.vendors.deepseek.displayLimit),
    fetchSnapshot: apiKeyFetch({vendor: 'deepseek', fetchSnapshot, extra: cfg => ({currency: cfg.currency})}),
});
