import GLib from 'gi://GLib';

import {vendorAdapter, apiKeyFetch} from '../adapter-common.js';
import {fetchSnapshot} from './main.js';
import * as parser from './parser.js';
import {buildSection} from './section.js';

export const minimaxAdapter = vendorAdapter({
    id: 'minimax',
    parser,
    peakUsage: parser.minimaxPeakUsage,
    buildSection,
    fetchSnapshot: apiKeyFetch({vendor: 'minimax', fetchSnapshot, getenv: GLib.getenv, extra: cfg => ({region: cfg.region})}),
});
