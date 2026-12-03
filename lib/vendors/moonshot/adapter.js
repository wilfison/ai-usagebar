import GLib from 'gi://GLib';

import {withTank} from '../../balance.js';
import {vendorAdapter, apiKeyFetch} from '../adapter-common.js';
import {fetchSnapshot} from './main.js';
import * as parser from './parser.js';
import {buildSection} from './section.js';

export const moonshotAdapter = vendorAdapter({
    id: 'moonshot',
    parser,
    severity: parser.moonshotSeverity,
    peakUsage: parser.moonshotPeakUsage,
    buildSection,
    display: (snap, config) => withTank({...snap, balance: snap.available}, config.vendors.moonshot.displayLimit),
    fetchSnapshot: apiKeyFetch({vendor: 'moonshot', fetchSnapshot, getenv: GLib.getenv, extra: cfg => ({region: cfg.region})}),
});
