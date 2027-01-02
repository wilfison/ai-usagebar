import system from 'system';
import GLib from 'gi://GLib';

import {Controller, SCROLL_SETTLE_MS} from '../../lib/controller.js';
import {fakeSnapshot} from '../../lib/vendors/anthropic/parser.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';
import {fakeTimers, runSync, testSettings, memCache, memSecretStore} from '../_harness.js';
import {VENDOR_IDS} from '../../lib/vendors.js';

const PCTS = Object.freeze({base: 40, elapsed: 0, session: 40, weekly: 40, sonnet: 40, scoped: 40, credits: 40});
const fresh = () => ({ok: true, snapshot: fakeSnapshot(PCTS), stale: false, cacheAgeMs: 0, fromNetwork: true});
const INCIDENT = {severity: 'partial_outage', title: 'down', url: 'u'};

// Lets the fetches started so far settle.
const settle = () => runSync(new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 20, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
})));

function recorder() {
    const events = [];
    return {
        events,
        onBusy: (id, busy) => events.push(['busy', id, busy]),
        onVendorChanged: id => events.push(['changed', id]),
        onSync: sync => events.push(['sync', sync]),
        onRepaint: () => events.push(['repaint']),
        onUpdateDue: () => events.push(['update']),
    };
}

// A controller over in-memory settings, with every shell part faked.
function setup(overrides = {}, {results = {}, incident = null, secretStore = null, env = {}, detectVendors, fakes = true} = {}) {
    // Anthropic and OpenAI only, unless a test says otherwise.
    const only = Object.fromEntries(VENDOR_IDS.map(id => [`${id}-enabled`, id === 'anthropic' || id === 'openai']));
    const settings = testSettings({...only, 'usage-trend': false, ...overrides});
    const timers = fakeTimers();
    const fetched = [];
    const configs = [];
    const notified = [];
    const scans = [];
    const activityScans = [];
    const activity = {working: 0, waiting: 0};
    const signal = {cancelled: false, cancel() {
        this.cancelled = true;
    }};
    let devDestroyed = false;
    const c = new Controller({
        settings,
        timers,
        http: () => Promise.reject(new Error('no network in tests')),
        getenv: name => env[name] ?? null,
        secretStore,
        ...detectVendors ? {detectVendors} : {},
        signal,
        devFetch: {
            run: (adapter, ctx) => {
                fetched.push(adapter.id);
                configs.push(ctx.config);
                return Promise.resolve(results[adapter.id] ?? fresh());
            },
            incident: () => Promise.resolve(incident),
            fakesUsage: () => fakes,
            seedsTrend: () => false,
            destroy: () => {
                devDestroyed = true;
            },
        },
        makeCache: () => memCache(),
        scanSessions: opts => {
            scans.push(opts.root);
            return Promise.resolve({sessions: [], discovered: 0, error: null});
        },
        scanActivity: opts => {
            activityScans.push(opts.dir);
            return activity.pending ? activity.pending.shift() : Promise.resolve({working: activity.working, waiting: activity.waiting});
        },
        notifier: {maybeNotify: adapter => {
            notified.push(adapter.id);
            return Promise.resolve();
        }},
    });
    const view = recorder();
    c.attach(view);
    return {c, settings, timers, fetched, configs, notified, scans, activityScans, activity, signal, view, devDestroyed: () => devDestroyed};
}

describe('Controller: start and poll', () => {
    it('seeds the poll set, fetches it and arms the poll timer', () => {
        const {c, timers, fetched, view} = setup({'refresh-interval': 900});
        assertEqual(c.shownResult('anthropic').kind, 'loading');
        c.start();
        settle();
        assertDeepEqual(fetched, ['anthropic']);
        assertEqual(c.shownResult('anthropic').ok, true);
        assertDeepEqual(timers.of('seconds').map(t => t.secs), [900]);
        assertDeepEqual(view.events.filter(e => e[0] !== 'update'), [['busy', 'anthropic', true], ['busy', 'anthropic', false], ['changed', 'anthropic']]);
        c.destroy();
    });

    it('the first poll waits for detectVendors', () => {
        let found;
        const {c, timers, fetched} = setup({}, {detectVendors: () => new Promise(resolve => {
            found = resolve;
        })});
        c.start();
        settle();
        assertDeepEqual(fetched, []);
        assertEqual(timers.of('seconds').length, 0);
        found();
        settle();
        assertDeepEqual(fetched, ['anthropic']);
        c.destroy();
    });

    it('destroyed while detectVendors runs, it never polls', () => {
        let found;
        const {c, timers, fetched} = setup({}, {detectVendors: () => new Promise(resolve => {
            found = resolve;
        })});
        c.start();
        settle();
        c.destroy();
        found();
        settle();
        assertDeepEqual(fetched, []);
        assertEqual(timers.live.size, 0);
    });

    it('a reset looks for credentials again, in the same session', () => {
        const secretStore = memSecretStore({values: {'zai-api-key': 'sk-ring'}});
        const seen = [];
        const {c, settings, timers, fetched} = setup({'keyring-secrets': ['zai-api-key']}, {secretStore, detectVendors: async s => {
            seen.push(s.get_string('zai-api-key'));
            if (seen.length > 1)
                s.set_boolean('openai-enabled', true);
            s.set_int('detect-revision', 1);
        }});
        c.start();
        settle();
        assertDeepEqual(seen, ['sk-ring']);
        // As the preferences do it: the keyring, the settings, the revision last.
        secretStore.clear('zai-api-key');
        for (const key of settings.settings_schema.list_keys().filter(k => k !== 'detect-revision'))
            settings.reset(key);
        settings.reset('detect-revision');
        fetched.length = 0;
        timers.fire('idle');
        settle();
        timers.fire('idle');
        settle();
        assertDeepEqual(seen, ['sk-ring', ''], 'once, without the deleted key');
        assertEqual(c.activeId, 'openai');
        assertDeepEqual(fetched, ['openai']);
        c.destroy();
    });

    it('a detection that fails does not stop the poll', () => {
        const {c, fetched} = setup({}, {detectVendors: () => Promise.reject(new Error('boom'))});
        c.start();
        settle();
        assertDeepEqual(fetched, ['anthropic']);
        c.destroy();
    });

    it('with no vendor enabled nothing is fetched, at the start or on a tick', () => {
        const none = Object.fromEntries(VENDOR_IDS.map(id => [`${id}-enabled`, false]));
        const {c, timers, fetched} = setup({...none, 'desktop-widget': true});
        assertEqual(c.activeId, null);
        assertDeepEqual(c.pollIds, []);
        c.start();
        settle();
        timers.fire('seconds');
        settle();
        assertDeepEqual(fetched, []);
        c.destroy();
    });

    it('a wake-up fetches nothing while the readings are recent', () => {
        const {c, timers, fetched} = setup();
        c.wake();
        c.start();
        settle();
        c.wake();
        settle();
        assertDeepEqual(fetched, ['anthropic']);
        assertEqual(timers.of('seconds').length, 1);
        c.destroy();
        c.wake();
        assertDeepEqual(fetched, ['anthropic']);
    });

    it('a wake-up fetches a vendor whose fetch failed offline, leaving the poll timer alone', () => {
        const {c, timers, fetched} = setup({}, {results: {anthropic: {ok: false, kind: 'loading'}}});
        c.start();
        settle();
        const [timer] = timers.of('seconds');
        c.wake();
        settle();
        assertDeepEqual(fetched, ['anthropic', 'anthropic']);
        assertEqual(timers.of('seconds')[0], timer);
        c.destroy();
    });

    it('a tick refetches and asks the view to check for an update', () => {
        const {c, timers, fetched, view} = setup();
        c.start();
        settle();
        timers.fire('seconds');
        settle();
        assertEqual(fetched.length, 2);
        assertEqual(view.events.some(e => e[0] === 'update'), true);
        c.destroy();
    });

    it('notifies a polled vendor, and another only through "Refresh all"', () => {
        const {c, notified} = setup();
        runSync(c.refresh('openai'));
        assertDeepEqual(notified, []);
        runSync(c.refresh('openai', {all: true}));
        assertDeepEqual(notified, ['openai']);
        runSync(c.refresh('anthropic'));
        assertDeepEqual(notified, ['openai', 'anthropic']);
        c.destroy();
    });

    it('keeps the incident of a vendor with a status page, while provider-status is on', () => {
        const {c, settings, timers} = setup({}, {incident: INCIDENT});
        runSync(c.refresh('anthropic'));
        assertEqual(c.cardView('anthropic').incident, INCIDENT);
        settings.set_boolean('provider-status', false);
        timers.fire('idle');
        assertEqual(c.cardView('anthropic').incident, null);
        c.destroy();
    });

    it('provider-status turned on asks the status page at once; off fetches nothing', () => {
        const {c, settings, timers, fetched} = setup({'provider-status': false}, {incident: INCIDENT});
        settings.set_boolean('provider-status', true);
        timers.fire('idle');
        settle();
        assertEqual(c.cardView('anthropic').incident, INCIDENT);
        assertDeepEqual(fetched, ['anthropic']);
        settings.set_boolean('provider-status', false);
        timers.fire('idle');
        settle();
        assertDeepEqual(fetched, ['anthropic']);
        c.destroy();
    });

    it('the footer time is the latest successful fetch', () => {
        const {c} = setup({}, {results: {openai: {ok: false, kind: 'error', code: 'failed', message: 'x'}}});
        assertEqual(c.latestFetch(['anthropic']), null);
        runSync(c.refresh('anthropic'));
        runSync(c.refresh('openai'));
        assertEqual(c.latestFetch(['anthropic', 'openai']) instanceof Date, true);
        assertEqual(c.latestFetch(['openai']), null);
        c.destroy();
    });
});

describe('Controller: settings', () => {
    it('keys changed in one turn are applied once, from an idle', () => {
        const {c, settings, timers, view} = setup();
        settings.set_boolean('show-pace-marker', false);
        settings.set_boolean('show-vendor-icons', false);
        assertEqual(timers.of('idle').length, 1);
        assertEqual(view.events.length, 0);
        timers.fire('idle');
        assertEqual(view.events.filter(e => e[0] === 'repaint').length, 1);
        assertEqual(c.config.showVendorIcons, false);
        c.destroy();
    });

    it('a new refresh interval re-arms the poll timer', () => {
        const {c, settings, timers} = setup();
        c.start();
        settle();
        settings.set_int('refresh-interval', 600);
        timers.fire('idle');
        assertDeepEqual(timers.of('seconds').map(t => t.secs), [600]);
        c.destroy();
    });

    it('a primary-vendor change selects it, and the view follows the new active vendor', () => {
        const {c, settings, timers, fetched, view} = setup();
        settings.set_string('primary-vendor', 'openai');
        assertEqual(settings.get_string('active-vendor'), 'openai');
        timers.fire('idle');
        settle();
        assertEqual(c.activeId, 'openai');
        assertDeepEqual(c.pollIds, ['openai']);
        assertDeepEqual(view.events.find(e => e[0] === 'sync'), ['sync', {added: ['openai'], activeChanged: true}]);
        assertDeepEqual(fetched, ['openai']);
        c.destroy();
    });

    it('scrolling through vendors fetches only the one it stops on', () => {
        const {c, settings, timers, fetched} = setup({'zai-enabled': true, 'deepseek-enabled': true});
        const first = c.activeId;
        for (let i = 0; i < 3; i++) {
            c.cycleActive(+1);
            timers.fire('idle');
        }
        settle();
        assertDeepEqual(fetched, [], 'still scrolling');
        assertEqual(c.shownResult(c.activeId).kind, 'loading', 'its card is there already');
        assertDeepEqual(timers.of('millis').map(t => t.secs), [SCROLL_SETTLE_MS]);
        timers.fire('millis');
        settle();
        assertDeepEqual(fetched, [c.activeId]);
        assertEqual(c.activeId === first, false);
        assertEqual(timers.of('millis').length, 0);

        c.cycleActive(-1);
        timers.fire('idle');
        settings.set_boolean('kimi-enabled', true);
        timers.fire('idle');
        c.destroy();
        assertEqual(timers.live.size, 0, 'destroy drops the wait');
    });

    it('a click on a pinned vendor fetches nothing and starts no wait', () => {
        const {c, timers, fetched} = setup({'panel-vendors': ['anthropic', 'openai']});
        c.focusVendor('openai');
        timers.fire('idle');
        settle();
        assertDeepEqual(fetched, []);
        assertEqual(timers.of('millis').length, 0);
        c.destroy();
    });

    it('a key in the refetchOn of a polled vendor fetches it at once', () => {
        const {c, settings, timers, fetched} = setup({'deepseek-enabled': true, 'primary-vendor': 'deepseek', 'active-vendor': 'deepseek'});
        assertDeepEqual(c.pollIds, ['deepseek']);
        settings.set_string('deepseek-currency', 'cny');
        timers.fire('idle');
        settle();
        assertDeepEqual(fetched, ['deepseek']);
        assertEqual(c.config.vendors.deepseek.currency, 'cny');
        c.destroy();
    });

    it('the same key fetches nothing while the vendor is not polled', () => {
        const {c, settings, timers, fetched} = setup({'deepseek-enabled': true});
        assertEqual(c.pollIds.includes('deepseek'), false);
        settings.set_string('deepseek-currency', 'cny');
        settings.set_int('deepseek-display-limit', 50);
        timers.fire('idle');
        settle();
        assertDeepEqual(fetched, []);
        c.destroy();
    });

    it('a key in refetchOn reaches a vendor nobody polls once its card shows a result', () => {
        const {c, settings, timers, fetched} = setup({'moonshot-enabled': true, 'minimax-enabled': true});
        c.ensureLoaded('moonshot');
        settle();
        runSync(c.refresh('kimi'));
        fetched.length = 0;
        settings.set_string('moonshot-region', 'cn');
        settings.set_string('minimax-region', 'cn');
        settings.set_string('kimi-region', 'cn');
        timers.fire('idle');
        settle();
        assertDeepEqual(fetched, ['moonshot'], 'not one never asked for, nor one that is off');
        c.destroy();
    });

    it('a key outside refetchOn repaints without a fetch', () => {
        const {c, settings, timers, fetched} = setup({'deepseek-enabled': true, 'primary-vendor': 'deepseek', 'active-vendor': 'deepseek'});
        settings.set_int('deepseek-display-limit', 50);
        timers.fire('idle');
        settle();
        assertDeepEqual(fetched, []);
        c.destroy();
    });

    it('turning usage-trend off drops the history held in memory', () => {
        const {c, settings, timers} = setup({'usage-trend': true});
        runSync(c.refresh('anthropic'));
        settle();
        assertEqual(c._vendors._trends.get('anthropic') !== null, true);
        settings.set_boolean('usage-trend', false);
        timers.fire('idle');
        assertEqual(c._vendors._trends.get('anthropic'), null);
        c.destroy();
    });
});

describe('Controller: desktop widget', () => {
    const toggle = ({settings, timers}, on) => {
        settings.set_boolean('desktop-widget', on);
        timers.fire('idle');
        settle();
    };

    it('turned on, it fetches only the vendors that joined; off, nothing', () => {
        const t = setup({'zai-enabled': true});
        t.c.start();
        settle();
        assertDeepEqual(t.fetched, ['anthropic']);
        toggle(t, true);
        assertDeepEqual(t.c.pollIds, ['anthropic', 'openai', 'zai']);
        assertDeepEqual(t.fetched, ['anthropic', 'openai', 'zai']);
        toggle(t, false);
        assertDeepEqual(t.c.pollIds, ['anthropic']);
        assertEqual(t.fetched.length, 3);
        t.c.destroy();
    });

    it('a vendor polled only for the widget notifies while it is on', () => {
        const t = setup();
        toggle(t, true);
        assertDeepEqual(t.notified, ['openai']);
        toggle(t, false);
        runSync(t.c.refresh('openai'));
        assertDeepEqual(t.notified, ['openai']);
        t.c.destroy();
    });
});

describe('Controller: active vendor', () => {
    it('a scroll cycles the enabled vendors and writes the choice', () => {
        const {c, settings} = setup();
        assertEqual(c.cycleActive(+1), 'openai');
        assertEqual(settings.get_string('active-vendor'), 'openai');
        c.destroy();
    });

    it('a scroll selects nothing with one vendor or with pinned segments', () => {
        const one = setup({'openai-enabled': false});
        assertEqual(one.c.cycleActive(+1), null);
        one.c.destroy();
        const pinned = setup({'panel-vendors': ['anthropic']});
        assertEqual(pinned.c.cycleActive(+1), null);
        pinned.c.destroy();
    });

    it('a click selects at once; the same vendor writes nothing', () => {
        const {c, settings} = setup();
        c.focusVendor('anthropic');
        assertEqual(settings.get_string('active-vendor') === 'openai', false);
        c.focusVendor('openai');
        assertEqual(c.activeId, 'openai');
        assertEqual(settings.get_string('active-vendor'), 'openai');
        c.focusVendor(null);
        assertEqual(c.activeId, 'openai');
        c.destroy();
    });
});

describe('Controller: context sessions', () => {
    it('only an adapter declaring them is scanned, and only while the option is on', () => {
        const {c, settings, timers, scans} = setup({'context-enabled': true, 'context-projects-path': '/p'});
        runSync(c.refresh('openai'));
        runSync(c.refresh('anthropic'));
        settle();
        assertDeepEqual(scans, ['/p']);
        assertEqual(c._vendors._context.sessions('anthropic') !== null, true);
        settings.set_boolean('context-enabled', false);
        timers.fire('idle');
        assertEqual(c._vendors._context.sessions('anthropic'), null);
        c.destroy();
    });
});

describe('Controller: session activity', () => {
    const on = {'context-enabled': true, 'anthropic-credentials-path': '/cfg/.credentials.json'};

    it('is read beside the credentials file on a refresh, only while the option is on', () => {
        const {c, settings, timers, activityScans} = setup(on);
        runSync(c.refresh('openai'));
        runSync(c.refresh('anthropic'));
        settle();
        assertDeepEqual(activityScans, ['/cfg/sessions']);
        assertDeepEqual(c._vendors._context.activity('anthropic'), {working: 0, waiting: 0});
        settings.set_boolean('context-enabled', false);
        timers.fire('idle');
        assertEqual(c._vendors._context.activity('anthropic'), null);
        runSync(c.rescanActivity());
        assertEqual(activityScans.length, 1);
        c.destroy();
    });

    it('is read again when asked, and the view hears only of a count that moved', () => {
        const {c, activityScans, activity, view} = setup(on);
        runSync(c.refresh('anthropic'));
        settle();
        const heard = () => view.events.filter(e => e[0] === 'changed').length;
        const before = heard();
        runSync(c.rescanActivity());
        assertEqual(activityScans.length, 2);
        assertEqual(heard(), before);
        activity.waiting = 1;
        runSync(c.rescanActivity());
        assertEqual(heard(), before + 1);
        assertDeepEqual(c._vendors._context.activity('anthropic'), {working: 0, waiting: 1});
        c.destroy();
    });

    it('two requests at once share one read, and a vendor with no result is not read', () => {
        const {c, activityScans} = setup(on);
        runSync(c.rescanActivity());
        assertEqual(activityScans.length, 0);
        runSync(c.refresh('anthropic'));
        settle();
        runSync(Promise.all([c.rescanActivity(), c.rescanActivity()]));
        assertEqual(activityScans.length, 2);
        c.destroy();
    });
});

describe('Controller: session activity, late and stale readings', () => {
    const on = {'context-enabled': true, 'anthropic-credentials-path': '/cfg/.credentials.json'};

    it('turning the option off forgets the readings', () => {
        const {c, settings, timers, activity} = setup(on);
        activity.working = 2;
        runSync(c.refresh('anthropic'));
        settle();
        assertEqual(c._vendors._context.activity('anthropic').working, 2);
        settings.set_boolean('context-enabled', false);
        timers.fire('idle');
        settings.set_boolean('context-enabled', true);
        timers.fire('idle');
        assertEqual(c._vendors._context.activity('anthropic'), null);
        assertEqual(c._vendors._context.sessions('anthropic'), null);
        c.destroy();
    });

    it('a scan landing after the option went off leaves nothing behind', () => {
        const {c, settings, timers, activity} = setup(on);
        let land;
        activity.pending = [new Promise(r => (land = r))];
        runSync(c.refresh('anthropic'));
        settings.set_boolean('context-enabled', false);
        timers.fire('idle');
        land({working: 1, waiting: 0});
        settle();
        settings.set_boolean('context-enabled', true);
        timers.fire('idle');
        assertEqual(c._vendors._context.activity('anthropic'), null);
        assertEqual(c._vendors._context.sessions('anthropic'), null);
        c.destroy();
    });
});

describe('Controller: views', () => {
    it('a new view sees the results without a new fetch', () => {
        const {c, fetched, view} = setup();
        runSync(c.refresh('anthropic'));
        c.detach(view);
        runSync(c.refresh('anthropic'));
        assertEqual(view.events.filter(e => e[0] === 'changed').length, 1, 'a detached view hears nothing');
        const next = recorder();
        c.attach(next);
        assertEqual(c.shownResult('anthropic').ok, true);
        assertEqual(fetched.length, 2);
        c.detach(view);
        runSync(c.refresh('anthropic'));
        assertEqual(next.events.some(e => e[0] === 'changed'), true, 'detaching another view keeps this one');
        c.destroy();
    });

    it('every attached view hears each report, in the order they joined', () => {
        const {c, view} = setup();
        const order = [];
        const [second, bare] = [recorder(), {}];
        view.onRepaint = () => order.push('first');
        second.onRepaint = () => order.push('second');
        c.attach(bare);
        c.attach(second);
        runSync(c.refresh('anthropic'));
        assertDeepEqual(second.events, view.events);
        c._applySettings(['show-pace-marker']);
        assertDeepEqual(order, ['first', 'second']);
        c.detach(view);
        c._applySettings(['show-pace-marker']);
        assertDeepEqual(order, ['first', 'second', 'second']);
        c.destroy();
    });

    it('a view attached or detached by another mid-report is not called', () => {
        const {c} = setup();
        const [joined, left] = [recorder(), recorder()];
        c.attach({onRepaint: () => {
            c.attach(joined);
            c.detach(left);
        }});
        c.attach(left);
        c._applySettings(['widget-corner']);
        assertDeepEqual(joined.events, []);
        assertDeepEqual(left.events, []);
        c._applySettings(['widget-corner']);
        assertDeepEqual(joined.events, [['repaint']]);
        c.destroy();
    });

    it('isBusy answers while a fetch is in flight, for a view that missed its start', () => {
        const {c, view} = setup();
        assertEqual(c.isBusy('anthropic'), false);
        const done = c.refresh('anthropic');
        assertEqual(c.isBusy('anthropic'), true);
        assertEqual(c.isBusy('openai'), false);
        let atEnd = null;
        view.onBusy = (id, busy) => (atEnd = [busy, c.isBusy(id)]);
        runSync(done);
        assertDeepEqual(atEnd, [false, false]);
        assertEqual(c.isBusy('anthropic'), false);
        c.destroy();
    });

    it('ensureLoaded fetches a vendor with no result, once, and tells the view it is loading', () => {
        const {c, fetched, view, notified} = setup();
        let atFirst = null;
        view.onVendorChanged = id => (atFirst ??= [id, c.shownResult(id).kind]);
        c.ensureLoaded('openai');
        assertDeepEqual(atFirst, ['openai', 'loading']);
        c.ensureLoaded('openai');
        settle();
        assertDeepEqual(fetched, ['openai']);
        assertEqual(c.shownResult('openai').ok, true);
        assertEqual(notified.length, 0);
        c.ensureLoaded('openai');
        settle();
        assertDeepEqual(fetched, ['openai']);
        c.destroy();
    });

    it('ensureLoaded fetches a vendor a scroll only passed through', () => {
        const {c, timers, fetched} = setup({'zai-enabled': true, 'deepseek-enabled': true});
        c.cycleActive(+1);
        timers.fire('idle');
        const passed = c.activeId;
        c.cycleActive(+1);
        timers.fire('idle');
        timers.fire('millis');
        settle();
        assertEqual(c.shownResult(passed).kind, 'loading');
        c.ensureLoaded(passed);
        settle();
        assertDeepEqual(fetched, [c.activeId, passed]);
        c.destroy();
    });

    it('ensureLoaded leaves an error alone', () => {
        const {c, fetched} = setup({}, {results: {openai: {ok: false, kind: 'error', code: 'rate-limited', retryInMs: 1000}}});
        runSync(c.refresh('openai'));
        c.ensureLoaded('openai');
        settle();
        assertDeepEqual(fetched, ['openai']);
        c.destroy();
    });

    it('a key that only redraws the desktop widget repaints, with no sync and no fetch', () => {
        const {c, settings, timers, fetched, view} = setup();
        settings.set_string('widget-layout', 'list');
        settings.set_string('widget-corner', 'top-left');
        timers.fire('idle');
        settle();
        assertEqual(c.config.desktopWidget.layout, 'list');
        assertDeepEqual(view.events, [['repaint']]);
        assertDeepEqual(fetched, []);
        c.destroy();
    });

    it('destroy releases every source and handler, and cancels', () => {
        const secretStore = memSecretStore();
        let released = false;
        secretStore.destroy = () => (released = true);
        const {c, settings, timers, signal, view, devDestroyed} = setup({}, {secretStore});
        c.start();
        settle();
        settings.set_boolean('show-pace-marker', false);
        assertEqual(timers.live.size, 2, 'the poll timer and the settings idle');
        c.destroy();
        assertEqual(timers.live.size, 0);
        assertEqual(signal.cancelled, true);
        assertEqual(devDestroyed(), true);
        assertEqual(released, true);
        const before = view.events.length;
        settings.set_boolean('show-pace-marker', true);
        settle();
        assertEqual(timers.live.size, 0, 'no handler left');
        assertEqual(view.events.length, before, 'a late result reaches no view');
    });
});

const ZAI_ONLY = Object.fromEntries(VENDOR_IDS.map(id => [`${id}-enabled`, id === 'zai']));

describe('Controller: secrets from the keyring', () => {
    it('reads them before the first poll, so the fetch sees the key', () => {
        const secretStore = memSecretStore({values: {'zai-api-key': 'sk-ring'}});
        const {c, fetched, configs} = setup({...ZAI_ONLY, 'keyring-secrets': ['zai-api-key']}, {secretStore});
        c.start();
        settle();
        assertDeepEqual(fetched, ['zai']);
        assertEqual(configs[0].vendors.zai.apiKey, 'sk-ring');
        c.destroy();
    });

    it('a card opened before they are read waits for them', () => {
        const secretStore = memSecretStore({values: {'zai-api-key': 'sk-ring'}});
        const {c, fetched, configs} = setup({...ZAI_ONLY, 'anthropic-enabled': true, 'keyring-secrets': ['zai-api-key']}, {secretStore});
        c.start();
        c.ensureLoaded('zai');
        settle();
        assertDeepEqual(fetched.toSorted(), ['anthropic', 'zai']);
        assertEqual(configs.every(config => config.vendors.zai.apiKey === 'sk-ring'), true);
        c.destroy();
    });

    it('runs detectVendors on settings that see the keyring', () => {
        const secretStore = memSecretStore({values: {'zai-api-key': 'sk-ring'}});
        let seen = null;
        const {c} = setup({...ZAI_ONLY, 'keyring-secrets': ['zai-api-key']}, {
            secretStore, detectVendors: s => (seen = s.get_string('zai-api-key')),
        });
        c.start();
        settle();
        assertEqual(seen, 'sk-ring');
        c.destroy();
    });

    it('a locked keyring fails the vendor with keyring-locked, sending nothing', () => {
        const secretStore = memSecretStore({state: 'locked', values: {'zai-api-key': 'sk-ring'}});
        const {c, fetched} = setup({...ZAI_ONLY, 'keyring-secrets': ['zai-api-key']}, {secretStore, fakes: false});
        c.start();
        settle();
        assertDeepEqual(fetched, []);
        assertEqual(c.shownResult('zai').code, 'keyring-locked');
        c.destroy();
    });

    it('an environment variable stands in for a locked secret', () => {
        const secretStore = memSecretStore({state: 'locked', values: {'zai-api-key': 'sk-ring'}});
        const {c, fetched} = setup({...ZAI_ONLY, 'keyring-secrets': ['zai-api-key'], 'zai-api-key-env': 'ZAI_KEY'},
            {secretStore, env: {ZAI_KEY: 'sk-env'}, fakes: false});
        c.start();
        settle();
        assertDeepEqual(fetched, ['zai']);
        c.destroy();
    });

    it('a tick after the unlock reads the key and fetches', () => {
        const secretStore = memSecretStore({state: 'locked', values: {'zai-api-key': 'sk-ring'}});
        const {c, timers, fetched, configs} = setup({...ZAI_ONLY, 'keyring-secrets': ['zai-api-key']}, {secretStore, fakes: false});
        c.start();
        settle();
        secretStore.state = 'ok';
        timers.fire('seconds');
        settle();
        assertDeepEqual(fetched, ['zai']);
        assertEqual(configs[0].vendors.zai.apiKey, 'sk-ring');
        assertEqual(c.shownResult('zai').ok, true);
        c.destroy();
    });

    it('a keyring-revision bump reads them again, repaints and fetches the vendor', () => {
        const secretStore = memSecretStore({values: {'zai-api-key': 'old'}});
        const {c, settings, fetched, view} = setup({...ZAI_ONLY, 'keyring-secrets': ['zai-api-key']}, {secretStore});
        c.start();
        settle();
        secretStore.values.set('zai-api-key', 'new');
        view.events.length = 0;
        settings.set_uint('keyring-revision', 1);
        settle();
        assertEqual(c.config.vendors.zai.apiKey, 'new');
        assertEqual(view.events.filter(e => e[0] === 'repaint').length, 1);
        assertDeepEqual(fetched, ['zai', 'zai']);
        c.destroy();
    });

    it('moves a plain-text key into the keyring before the first poll', () => {
        const secretStore = memSecretStore();
        const {c, settings, configs} = setup({...ZAI_ONLY, 'zai-api-key': 'sk-plain'}, {secretStore});
        c.start();
        settle();
        assertEqual(secretStore.values.get('zai-api-key'), 'sk-plain');
        assertEqual(settings.get_string('zai-api-key'), '');
        assertEqual(configs[0].vendors.zai.apiKey, 'sk-plain');
        c.destroy();
    });

    it('without a keyring the plain-text key stays and is used', () => {
        const secretStore = memSecretStore({state: 'unavailable'});
        const {c, settings, configs} = setup({...ZAI_ONLY, 'zai-api-key': 'sk-plain'}, {secretStore});
        c.start();
        settle();
        assertEqual(settings.get_string('zai-api-key'), 'sk-plain');
        assertEqual(configs[0].vendors.zai.apiKey, 'sk-plain');
        c.destroy();
    });

    it('a faked vendor (dev overrides) is not stopped by a locked keyring', () => {
        const secretStore = memSecretStore({state: 'locked', values: {'zai-api-key': 'sk-ring'}});
        const {c, fetched} = setup({...ZAI_ONLY, 'keyring-secrets': ['zai-api-key']}, {secretStore});
        c.start();
        settle();
        assertDeepEqual(fetched, ['zai']);
        c.destroy();
    });

    it('a keyring not answering at start is read again on the next tick', () => {
        const secretStore = memSecretStore({state: 'unavailable', values: {'zai-api-key': 'sk-ring'}});
        const {c, timers, configs} = setup({...ZAI_ONLY, 'keyring-secrets': ['zai-api-key']}, {secretStore});
        c.start();
        settle();
        assertEqual(configs[0].vendors.zai.apiKey, null);
        secretStore.state = 'ok';
        timers.fire('seconds');
        settle();
        assertEqual(configs.at(-1).vendors.zai.apiKey, 'sk-ring');
        c.destroy();
    });

    it('a key already read survives a read the keyring cannot answer', () => {
        const secretStore = memSecretStore({values: {'zai-api-key': 'sk-ring'}});
        const {c, settings} = setup({...ZAI_ONLY, 'keyring-secrets': ['zai-api-key']}, {secretStore});
        c.start();
        settle();
        secretStore.state = 'locked';
        settings.set_uint('keyring-revision', 1);
        settle();
        assertEqual(c.config.vendors.zai.apiKey, 'sk-ring');
        c.destroy();
    });

    it('a secret changed during the first read is read before the first poll', () => {
        const gates = [];
        const secretStore = memSecretStore({values: {'zai-api-key': 'old'}});
        const lookup = secretStore.lookup;
        secretStore.lookup = async key => {
            const r = await lookup(key);
            return new Promise(resolve => gates.push(() => resolve(r)));
        };
        const {c, settings, configs} = setup({...ZAI_ONLY, 'keyring-secrets': ['zai-api-key']}, {secretStore});
        c.start();
        settle();
        secretStore.values.set('zai-api-key', 'new');
        settings.set_uint('keyring-revision', 1);
        gates.shift()();
        settle();
        gates.shift()?.();
        settle();
        assertDeepEqual(configs.map(config => config.vendors.zai.apiKey), ['new']);
        c.destroy();
    });

    it('an older read landing after a newer one is dropped', () => {
        const values = {'zai-api-key': 'old'};
        const gates = [];
        const secretStore = memSecretStore({values});
        const lookup = secretStore.lookup;
        secretStore.lookup = key => new Promise(resolve => gates.push(() => resolve(lookup(key))));
        const {c, settings} = setup({...ZAI_ONLY, 'keyring-secrets': ['zai-api-key']}, {secretStore});
        c.start();
        settle();
        gates.shift()();
        settle();
        settings.set_uint('keyring-revision', 1);
        settle();
        secretStore.values.set('zai-api-key', 'new');
        settings.set_uint('keyring-revision', 2);
        settle();
        const [first, second] = gates;
        second();
        settle();
        assertEqual(c.config.vendors.zai.apiKey, 'new');
        secretStore.values.set('zai-api-key', 'old');
        first();
        settle();
        assertEqual(c.config.vendors.zai.apiKey, 'new');
        c.destroy();
    });

    it('a listed secret the keyring lost reads as unset', () => {
        const secretStore = memSecretStore();
        const {c} = setup({...ZAI_ONLY, 'keyring-secrets': ['zai-api-key']}, {secretStore});
        c.start();
        settle();
        assertEqual(c.config.vendors.zai.apiKey, null);
        c.destroy();
    });
});

describe('Controller: a changed secret is fetched at once', () => {
    const NO_KEY = {ok: false, kind: 'error', code: 'failed', message: 'no API key'};
    const RINGED = {...ZAI_ONLY, 'keyring-secrets': ['zai-api-key']};
    // What the preferences do for one keyring write: two signals.
    const writeKeyring = ({settings, secretStore}, key, value) => {
        secretStore.values.set(key, value);
        settings.set_strv('keyring-secrets', [...new Set([...settings.get_strv('keyring-secrets'), key])]);
        settings.set_uint('keyring-revision', settings.get_uint('keyring-revision') + 1);
    };
    // Started and settled, with the fetches so far forgotten.
    const started = (overrides, opts = {}) => {
        const s = {...setup(overrides, opts), secretStore: opts.secretStore};
        s.c.start();
        settle();
        s.timers.fire('idle');
        settle();
        s.fetched.length = 0;
        s.configs.length = 0;
        return s;
    };

    it('a key saved in the keyring fetches its vendor once, with the key', () => {
        const s = started({...ZAI_ONLY, 'anthropic-enabled': true, 'panel-vendors': ['zai', 'anthropic']},
            {secretStore: memSecretStore(), results: {zai: NO_KEY}});
        writeKeyring(s, 'zai-api-key', 'sk-new');
        settle();
        s.timers.fire('idle');
        settle();
        assertDeepEqual(s.fetched, ['zai']);
        assertEqual(s.configs[0].vendors.zai.apiKey, 'sk-new');
        s.c.destroy();
    });

    it('a key saved in plain text fetches its vendor once, with the key', () => {
        const s = started({...ZAI_ONLY, 'anthropic-enabled': true, 'panel-vendors': ['zai', 'anthropic']}, {results: {zai: NO_KEY}});
        s.settings.set_string('zai-api-key', 'sk-new');
        s.timers.fire('idle');
        settle();
        assertDeepEqual(s.fetched, ['zai']);
        assertEqual(s.configs[0].vendors.zai.apiKey, 'sk-new');
        s.c.destroy();
    });

    it('a deleted key fetches too, from either place', () => {
        const ring = started(RINGED, {secretStore: memSecretStore({values: {'zai-api-key': 'sk'}})});
        ring.secretStore.values.delete('zai-api-key');
        ring.settings.set_strv('keyring-secrets', []);
        ring.settings.set_uint('keyring-revision', 1);
        settle();
        assertDeepEqual(ring.configs.map(config => config.vendors.zai.apiKey), [null]);
        ring.c.destroy();

        const plain = started({...ZAI_ONLY, 'zai-api-key': 'sk'});
        plain.settings.reset('zai-api-key');
        plain.timers.fire('idle');
        settle();
        assertDeepEqual(plain.configs.map(config => config.vendors.zai.apiKey), [null]);
        plain.c.destroy();
    });

    it('the same value written again fetches nothing', () => {
        const s = started(RINGED, {secretStore: memSecretStore({values: {'zai-api-key': 'sk'}})});
        writeKeyring(s, 'zai-api-key', 'sk');
        settle();
        s.timers.fire('idle');
        settle();
        assertDeepEqual(s.fetched, []);
        s.c.destroy();
    });

    it('a plain-text key moved into the keyring fetches nothing more', () => {
        const s = started({...ZAI_ONLY, 'zai-api-key': 'sk'}, {secretStore: memSecretStore()});
        assertEqual(s.settings.get_string('zai-api-key'), '');
        assertDeepEqual(s.fetched, []);
        s.c.destroy();
    });

    it('a plain-text key replaced by a keyring one is never fetched as missing', () => {
        const secretStore = memSecretStore({state: 'unavailable'});
        const s = started({...ZAI_ONLY, 'zai-api-key': 'old'}, {secretStore});
        secretStore.state = 'ok';
        writeKeyring(s, 'zai-api-key', 'new');
        s.settings.reset('zai-api-key');
        s.timers.fire('idle');
        settle();
        assertDeepEqual(s.configs.map(config => config.vendors.zai.apiKey), ['new']);
        s.c.destroy();
    });

    it('a disabled vendor is not fetched', () => {
        const s = started({}, {secretStore: memSecretStore()});
        runSync(s.c.refresh('zai'));
        s.fetched.length = 0;
        writeKeyring(s, 'zai-api-key', 'sk');
        s.settings.set_string('kimi-api-key', 'sk');
        settle();
        s.timers.fire('idle');
        settle();
        assertDeepEqual(s.fetched, []);
        s.c.destroy();
    });

    it('an enabled vendor nobody polls is fetched if its card shows a result', () => {
        const s = started({'zai-enabled': true, 'kimi-enabled': true}, {secretStore: memSecretStore(), results: {zai: NO_KEY}});
        s.c.ensureLoaded('zai');
        settle();
        s.fetched.length = 0;
        writeKeyring(s, 'zai-api-key', 'sk');
        writeKeyring(s, 'kimi-api-key', 'sk');
        settle();
        assertDeepEqual(s.fetched, ['zai']);
        s.c.destroy();
    });

    it('a key saved while its vendor, polled by nobody, is being fetched is fetched after', () => {
        let land;
        const s = started({'zai-enabled': true}, {results: {zai: new Promise(resolve => (land = resolve))}});
        s.c.ensureLoaded('zai');
        settle();
        assertEqual(s.c.isBusy('zai'), true);
        s.settings.set_string('zai-api-key', 'sk');
        s.timers.fire('idle');
        land(NO_KEY);
        settle();
        assertDeepEqual(s.configs.map(config => config.vendors.zai.apiKey), [null, 'sk']);
        s.c.destroy();
    });

    it('a key the keyring gives back on unlock reaches a vendor nobody polls', () => {
        const secretStore = memSecretStore({state: 'locked', values: {'zai-api-key': 'sk'}});
        const s = started({'zai-enabled': true, 'keyring-secrets': ['zai-api-key']}, {secretStore, fakes: false});
        s.c.ensureLoaded('zai');
        settle();
        assertEqual(s.c.shownResult('zai').code, 'keyring-locked');
        secretStore.state = 'ok';
        s.timers.fire('seconds');
        settle();
        assertEqual(s.c.shownResult('zai').ok, true);
        s.c.destroy();
    });

    it('a tick between the write and its idle fetches with the new key', () => {
        const s = started(ZAI_ONLY, {results: {zai: NO_KEY}});
        s.settings.set_string('zai-api-key', 'sk');
        s.timers.fire('seconds');
        settle();
        s.timers.fire('idle');
        settle();
        assertDeepEqual(s.configs.map(config => config.vendors.zai.apiKey), ['sk']);
        s.c.destroy();
    });

    it('a superseded read landing between a write and its idle fetches with the new key', () => {
        const secretStore = memSecretStore({values: {'zai-api-key': 'old'}});
        const s = started(RINGED, {secretStore});
        const gates = [];
        const lookup = secretStore.lookup;
        secretStore.lookup = key => new Promise(resolve => gates.push(() => resolve(lookup(key))));
        s.settings.set_uint('keyring-revision', 1);
        s.settings.set_uint('keyring-revision', 2);
        settle();
        gates[1]();
        settle();
        s.settings.set_string('zai-api-key', 'new');
        gates[0]();
        settle();
        s.timers.fire('idle');
        settle();
        assertDeepEqual(s.configs.map(config => config.vendors.zai.apiKey), ['new']);
        s.c.destroy();
    });

    it('a key saved while its vendor is off is fetched once it is on again', () => {
        const s = started({'zai-enabled': true}, {results: {zai: NO_KEY}});
        const apply = (key, value) => {
            s.settings[typeof value === 'boolean' ? 'set_boolean' : 'set_string'](key, value);
            s.timers.fire('idle');
            settle();
        };
        s.c.ensureLoaded('zai');
        settle();
        s.configs.length = s.fetched.length = 0;
        apply('zai-enabled', false);
        apply('zai-api-key', 'sk');
        assertDeepEqual(s.fetched, []);
        apply('zai-enabled', true);
        assertDeepEqual(s.fetched, ['zai']);
        assertEqual(s.configs[0].vendors.zai.apiKey, 'sk');
        apply('zai-enabled', false);
        apply('zai-enabled', true);
        assertDeepEqual(s.fetched, ['zai'], 'only once');
        s.c.destroy();
    });

    it('a locked key deleted after the unlock no longer reads as locked', () => {
        const secretStore = memSecretStore({state: 'locked', values: {'zai-api-key': 'sk'}});
        const s = started({'zai-enabled': true, 'keyring-secrets': ['zai-api-key']}, {secretStore, fakes: false, results: {zai: NO_KEY}});
        s.c.ensureLoaded('zai');
        settle();
        assertEqual(s.c.shownResult('zai').code, 'keyring-locked');
        secretStore.state = 'ok';
        secretStore.values.delete('zai-api-key');
        s.settings.set_strv('keyring-secrets', []);
        settle();
        assertEqual(s.c.shownResult('zai').message, 'no API key');
        s.c.destroy();
    });

    it('a destroy while the keyring is read fetches nothing', () => {
        const {c, fetched} = setup(RINGED, {secretStore: memSecretStore({values: {'zai-api-key': 'sk'}})});
        c.start();
        const fetching = c._fetch(['zai']);
        c.destroy();
        runSync(fetching);
        assertDeepEqual(fetched, []);
    });

    it('another name for the environment variable fetches its vendor', () => {
        const s = started(ZAI_ONLY);
        s.settings.set_string('zai-api-key-env', 'OTHER_KEY');
        s.timers.fire('idle');
        settle();
        assertDeepEqual(s.fetched, ['zai']);
        s.c.destroy();
    });
});

system.exit(summary());
