import {vendorAdapter, apiKeyFetch} from '../adapter-common.js';
import {fetchSnapshot} from './main.js';
import * as parser from './parser.js';
import {buildSection} from './section.js';
import {ERROR_TEXTS} from './errors.js';

export const mistralAdapter = vendorAdapter({
    id: 'mistral',
    parser,
    buildSection,
    errorTexts: ERROR_TEXTS,
    fetchSnapshot: apiKeyFetch({vendor: 'mistral', fetchSnapshot}),
});
