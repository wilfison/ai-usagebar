import {vendorAdapter, apiKeyFetch} from '../adapter-common.js';
import {fetchSnapshot} from './main.js';
import * as parser from './parser.js';
import {buildSection} from './section.js';

export const ollamaAdapter = vendorAdapter({
    id: 'ollama',
    parser,
    buildSection,
    fetchSnapshot: apiKeyFetch({vendor: 'ollama', fetchSnapshot, extra: cfg => ({plan: cfg.plan})}),
});
