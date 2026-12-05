import {withTank} from '../../balance.js';
import {vendorAdapter, apiKeyFetch} from '../adapter-common.js';
import {fetchSnapshot} from './main.js';
import * as parser from './parser.js';
import {buildSection} from './section.js';

export const moonshotAdapter = vendorAdapter({
    id: 'moonshot',
    parser,
    buildSection,
    display: (snap, config) => withTank(snap, config.vendors.moonshot.displayLimit),
    fetchSnapshot: apiKeyFetch({vendor: 'moonshot', fetchSnapshot, extra: cfg => ({region: cfg.region})}),
});
