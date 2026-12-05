import {vendorAdapter, apiKeyFetch} from '../adapter-common.js';
import {fetchSnapshot} from './main.js';
import * as parser from './parser.js';
import {buildSection} from './section.js';

export const zaiAdapter = vendorAdapter({
    id: 'zai',
    parser,
    buildSection,
    fetchSnapshot: apiKeyFetch({vendor: 'zai', fetchSnapshot, extra: cfg => ({configPlanTier: cfg.planTier})}),
});
