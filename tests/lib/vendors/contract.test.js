import system from 'system';

import {ADAPTERS} from '../../../lib/vendors/registry.js';
import {readConfig} from '../../../lib/config.js';
import {panelLabel} from '../../../lib/format.js';
import {defaultTheme} from '../../../lib/theme.js';
import {parseBudget} from '../../../lib/vendors/mistral/parser.js';
import {describe, it, assertEqual, summary} from '../../_assert.js';
import {testSettings} from '../../_harness.js';

// What every adapter must honour, checked on its own fake snapshot (the one
// the headless shell shows) after its display settings. A vendor added
// later is covered without touching this file.
const NOW = new Date('2026-06-10T12:00:00Z');
const settings = testSettings();
const CONFIG = readConfig(settings);
const BAR_FORMAT = settings.get_string('bar-format');
const theme = defaultTheme();
const META = {stale: false, lastError: null, fetchedAt: NOW};

// The shared tokens of docs/features/label-placeholders.md.
const SHARED = ['icon', 'vendor_short', 'plan', 'session_pct', 'session_reset', 'weekly_pct', 'weekly_reset', 'session_elapsed', 'weekly_elapsed'];

function checkLabel(id, values) {
    const label = panelLabel(BAR_FORMAT, values);
    assertEqual(/\{[a-z_]+\}/u.test(label), false, `${id}: unresolved token in "${label}"`);
    assertEqual(/^\s*%/u.test(label), false, `${id}: empty percentage in "${label}"`);
}

for (const [id, adapter] of Object.entries(ADAPTERS)) {
    describe(`contract: ${id}`, () => {
        it('has a fake snapshot for the headless shell', () =>
            assertEqual(typeof adapter.fakeSnapshot, 'function'));
        const snap = adapter.display(adapter.fakeSnapshot(40, NOW, CONFIG), CONFIG);

        it('fills every shared token', () => {
            const values = adapter.placeholders(snap, {now: NOW, ngettext: (s, p, n) => (n === 1 ? s : p)});
            for (const key of SHARED)
                assertEqual(values.has(key), true, `${id}: {${key}}`);
            assertEqual(values.get('icon'), adapter.icon);
            assertEqual(values.get('vendor_short'), adapter.shortCode(CONFIG).toLowerCase());
        });
        it('renders the default bar format', () =>
            checkLabel(id, adapter.placeholders(snap, {now: NOW, ngettext: (s, p, n) => (n === 1 ? s : p)})));
        it('builds a section with a title and rows', () => {
            const model = adapter.buildSection(snap, META, {now: NOW, theme});
            assertEqual(typeof model.title, 'string');
            assertEqual(Array.isArray(model.rows) && model.rows.length > 0, true);
        });
        it('notify rows are well formed', () => {
            for (const row of adapter.notifyRows(snap)) {
                assertEqual(typeof row.key, 'string', `${id}: key`);
                assertEqual(Number.isFinite(row.percent), true, `${id}: ${row.key} percent`);
                assertEqual(row.resetsAt === null || row.resetsAt instanceof Date, true, `${id}: ${row.key} resetsAt`);
                if ('windowMs' in row)
                    assertEqual(row.windowMs > 0, true, `${id}: ${row.key} windowMs`);
            }
        });
        it('severity and peak usage answer', () => {
            assertEqual(typeof adapter.severity(snap), 'string');
            const peak = adapter.peakUsage(snap);
            assertEqual(peak.percent === null || Number.isFinite(peak.percent), true);
        });
    });
}

// Shapes a fake snapshot does not reach but a real response can.
describe('contract: edge snapshots', () => {
    it('Mistral without an API budget renders the default bar format', () => {
        const snap = parseBudget('{"vibe_budget":{"usage_percentage":10,"initial_budget":150}}');
        checkLabel('mistral', ADAPTERS.mistral.placeholders(snap, {now: NOW}));
    });
});

system.exit(summary());
