import {resolveOptionalKey} from '../../config-resolve.js';
import {vendorAdapter, apiKeyFetch} from '../adapter-common.js';
import {fetchSnapshot} from './main.js';
import * as parser from './parser.js';
import {buildSection} from './section.js';

export const openrouterAdapter = vendorAdapter({
    id: 'openrouter',
    parser,
    buildSection,
    fetchSnapshot: apiKeyFetch({
        vendor: 'openrouter',
        fetchSnapshot,
        extra: (cfg, getenv) => ({managementKey: resolveOptionalKey(cfg.managementKeyEnv, cfg.managementKey, getenv)}),
    }),
});
