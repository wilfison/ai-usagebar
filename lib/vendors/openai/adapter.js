import {codexAuthPath} from '../../config.js';
import {vendorAdapter, guardedFetch} from '../adapter-common.js';
import {fetchSnapshot} from './main.js';
import * as parser from './parser.js';
import * as readings from './readings.js';
import {buildSection} from './section.js';

export const openaiAdapter = vendorAdapter({
    id: 'openai',
    parser: {...parser, ...readings},
    buildSection,
    fetchSnapshot: guardedFetch(ctx => ({credsPath: codexAuthPath(ctx.config)}), fetchSnapshot),
    statusPage: Object.freeze({
        cacheId: 'incidents/status.openai.com',
        apiUrl: 'https://status.openai.com/api/v2/summary.json',
        pageUrl: 'https://status.openai.com/',
        components: ['codex in chatgpt desktop', 'login'],
        titleNeedles: ['codex'],
    }),
});
