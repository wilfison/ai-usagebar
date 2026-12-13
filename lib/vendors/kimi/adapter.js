import {kimiCredsPath} from '../../config.js';
import {resolveOptionalKey} from '../../config-resolve.js';
import {vendorAdapter, envOf, guardedFetch} from '../adapter-common.js';
import {fetchSnapshot} from './main.js';
import * as parser from './parser.js';
import {buildSection} from './section.js';

export const kimiAdapter = vendorAdapter({
    id: 'kimi',
    parser,
    buildSection,
    fetchSnapshot: guardedFetch(ctx => {
        const {apiKeyEnv, apiKey, region} = ctx.config.vendors.kimi;
        return {apiKey: resolveOptionalKey(apiKeyEnv, apiKey, envOf(ctx)), apiKeyEnv, credsPath: kimiCredsPath(ctx.config), region};
    }, fetchSnapshot),
});
