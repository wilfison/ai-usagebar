import {vendorAdapter, apiKeyFetch} from '../adapter-common.js';
import {fetchSnapshot} from './main.js';
import * as parser from './parser.js';
import {buildSection} from './section.js';

export const minimaxAdapter = vendorAdapter({
    id: 'minimax',
    parser,
    buildSection,
    fetchSnapshot: apiKeyFetch({vendor: 'minimax', fetchSnapshot, extra: cfg => ({region: cfg.region})}),
});
