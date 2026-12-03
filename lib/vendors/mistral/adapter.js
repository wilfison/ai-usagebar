import GLib from 'gi://GLib';

import {vendorAdapter, apiKeyFetch} from '../adapter-common.js';
import {fetchSnapshot} from './main.js';
import * as parser from './parser.js';
import {buildSection} from './section.js';

export const mistralAdapter = vendorAdapter({
    id: 'mistral',
    parser,
    peakUsage: parser.mistralPeakUsage,
    buildSection,
    fetchSnapshot: apiKeyFetch({vendor: 'mistral', fetchSnapshot, getenv: GLib.getenv}),
});
