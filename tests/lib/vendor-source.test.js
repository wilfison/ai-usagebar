import system from 'system';

import {VendorSource} from '../../lib/vendor-source.js';
import {emptyTrend, recordTrend, serializeTrend, TREND_FILE} from '../../lib/trend.js';
import {fakeSnapshot} from '../../lib/vendors/anthropic/parser.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';
import {runSync} from '../_harness.js';

const NOW = new Date('2026-11-25T12:00:00Z');
const CONFIG = {providerStatus: true};
const INCIDENT = {severity: 'partial_outage', title: 'down', url: 'u'};

function setup({run = () => Promise.resolve({ok: true}), incident = () => Promise.resolve(INCIDENT), fakes = false, seeds = false, locked = false} = {}) {
    const files = new Map();
    const state = {ran: [], pages: [], caches: [], files, destroyed: false};
    const source = new VendorSource({
        http: null, getenv: () => null, signal: null, _: s => s, now: () => NOW,
        isLocked: () => locked,
        makeCache: id => {
            state.caches.push(id);
            return {
                readText: name => Promise.resolve(files.get(`${id}/${name}`) ?? null),
                writeText: (name, text) => Promise.resolve(files.set(`${id}/${name}`, text)),
            };
        },
        devFetch: {
            run: adapter => {
                state.ran.push(adapter.id);
                return run();
            },
            incident: (page, real) => {
                state.pages.push(page.cacheId);
                return incident(page, real);
            },
            fakesUsage: () => fakes,
            seedsTrend: () => seeds,
            destroy: () => (state.destroyed = true),
        },
    });
    return {source, state};
}

describe('VendorSource.fetch', () => {
    it('answers the result beside the incident of a vendor with a status page', () => {
        const {source, state} = setup();
        const out = runSync(source.fetch('anthropic', CONFIG));
        assertEqual(out.res.ok, true);
        assertEqual(out.adapter.id, 'anthropic');
        assertEqual(out.config, CONFIG);
        assertDeepEqual(out.incident, INCIDENT);
        assertEqual(runSync(source.fetch('zai', CONFIG)).incident, null);
        assertEqual(runSync(source.fetch('anthropic', {providerStatus: false})).incident, null);
        assertDeepEqual(state.pages, ['incidents/status.claude.com']);
    });

    it('a rejected fetch is an error result, and a rejected incident none', () => {
        const {source} = setup({run: () => Promise.reject(new Error('boom')), incident: () => Promise.reject(new Error('x'))});
        const {res, incident} = runSync(source.fetch('anthropic', CONFIG));
        assertEqual(res.ok, false);
        assertEqual(res.kind, 'error');
        assertEqual(incident, null);
    });

    it('a locked secret stops the fetch, unless the vendor is faked', () => {
        const real = setup({locked: true});
        assertEqual(runSync(real.source.fetch('zai', CONFIG)).res.code, 'keyring-locked');
        assertDeepEqual(real.state.ran, []);
        const faked = setup({locked: true, fakes: true});
        assertEqual(runSync(faked.source.fetch('zai', CONFIG)).res.ok, true);
    });

    it('keeps one cache per directory', () => {
        const {source, state} = setup();
        runSync(source.fetch('zai', CONFIG));
        runSync(source.fetch('zai', CONFIG));
        runSync(source.readTrend('zai', null));
        assertDeepEqual(state.caches, ['zai']);
    });
});

describe('VendorSource: status page', () => {
    it('is cached in a directory of its own', () => {
        const {source, state} = setup({incident: (page, real) => real()});
        runSync(source.fetch('anthropic', CONFIG));
        assertDeepEqual(state.caches, ['anthropic', 'incidents/status.claude.com']);
    });
});

describe('VendorSource: trend file', () => {
    const trend = recordTrend(emptyTrend(), [{key: 'weekly', percent: 10, resetsAt: null}], NOW);
    const snapshot = fakeSnapshot({base: 40, elapsed: 0, session: 40, weekly: 40, sonnet: 40, scoped: 40, credits: 40}, NOW);

    it('is read and written in the vendor\'s directory', () => {
        const {source, state} = setup();
        assertEqual(runSync(source.readTrend('zai', null)).series.size, 0);
        runSync(source.writeTrend('zai', trend));
        assertEqual(state.files.get(`zai/${TREND_FILE}`), serializeTrend(trend));
        assertDeepEqual([...runSync(source.readTrend('zai', null)).series.keys()], ['weekly']);
    });

    it('a faked vendor never touches it', () => {
        const {source, state} = setup({fakes: true});
        state.files.set(`anthropic/${TREND_FILE}`, serializeTrend(trend));
        runSync(source.writeTrend('anthropic', emptyTrend()));
        assertEqual(runSync(source.readTrend('anthropic', snapshot)).series.size, 0);
        assertEqual(state.files.get(`anthropic/${TREND_FILE}`), serializeTrend(trend));
    });

    it('a seeded one starts from a line', () => {
        const {source} = setup({fakes: true, seeds: true});
        const rows = source.trendRows('anthropic', snapshot);
        assertEqual(rows.length > 1, true);
        assertEqual(runSync(source.readTrend('anthropic', snapshot)).series.size, rows.length);
        assertEqual(runSync(source.readTrend('anthropic', null)).series.size, 0);
    });
});

describe('VendorSource.destroy', () => {
    it('releases the dev overrides', () => {
        const {source, state} = setup();
        source.destroy();
        assertEqual(state.destroyed, true);
    });
});

system.exit(summary());
