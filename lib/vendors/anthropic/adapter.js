import {anthropicCredsPath} from '../../config.js';
import {sessionsDirOf} from '../../context/activity.js';
import {vendorAdapter, guardedFetch} from '../adapter-common.js';
import {fetchSnapshot} from './main.js';
import * as parser from './parser.js';
import * as readings from './readings.js';
import {buildSection, planTitle} from './section.js';

export const anthropicAdapter = vendorAdapter({
    id: 'anthropic',
    parser: {...parser, ...readings},
    buildSection,
    fetchSnapshot: guardedFetch(ctx => ({credsPath: anthropicCredsPath(ctx.config)}), fetchSnapshot),
    // An error knows the plan too: it is read from the credentials.
    errorPlan: (res, _) => (res.plan ? planTitle(res.plan, _) : undefined),
    // Components are named one by one: the page also lists claude.ai and
    // Cowork, whose outages must not mark this card.
    statusPage: Object.freeze({
        cacheId: 'incidents/status.claude.com',
        apiUrl: 'https://status.claude.com/api/v2/summary.json',
        pageUrl: 'https://status.claude.com/',
        components: ['claude code', 'claude api'],
        titleNeedles: ['claude code', 'api'],
    }),
    // Claude Code's sessions are what the context scan reads.
    contextSessions: true,
    activityDir: config => sessionsDirOf(anthropicCredsPath(config)),
});
