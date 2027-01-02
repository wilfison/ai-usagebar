import system from 'system';

import {vendorPageSpec, RowType, schemaRange, schemaChoices} from '../../lib/prefs-pages.js';
import {envNameProblems} from '../../lib/prefs-rows.js';
import {VENDOR_IDS} from '../../lib/vendors.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';
import {extensionSchema} from '../_harness.js';

const SCHEMA = extensionSchema();
const TYPE_OF_ROW = {[RowType.SWITCH]: 'b', [RowType.ENTRY]: 's', [RowType.PASSWORD]: 's', [RowType.SPIN]: 'i', [RowType.COMBO]: 's'};
const fake = s => `<${s}>`;
const rowsOf = spec => spec.groups.flatMap(g => g.rows);

// The rows each built-in page shows, top to bottom: [type, key].
const LAYOUT = {
    anthropic: [
        ['switch', 'anthropic-enabled'], ['entry', 'anthropic-credentials-path'],
        ['switch', 'context-enabled'], ['entry', 'context-projects-path'], ['spin', 'context-window-tokens'], ['entry', 'context-model-windows'],
    ],
    openai: [['switch', 'openai-enabled'], ['entry', 'openai-codex-auth-path']],
    zai: [['switch', 'zai-enabled'], ['password', 'zai-api-key'], ['entry', 'zai-api-key-env'], ['entry', 'zai-plan-tier']],
    openrouter: [
        ['switch', 'openrouter-enabled'], ['password', 'openrouter-api-key'], ['entry', 'openrouter-api-key-env'],
        ['password', 'openrouter-management-key'], ['entry', 'openrouter-management-key-env'],
    ],
    deepseek: [['switch', 'deepseek-enabled'], ['password', 'deepseek-api-key'], ['entry', 'deepseek-api-key-env'], ['combo', 'deepseek-currency'], ['spin', 'deepseek-display-limit']],
    kimi: [['switch', 'kimi-enabled'], ['password', 'kimi-api-key'], ['entry', 'kimi-api-key-env'], ['entry', 'kimi-credentials-path'], ['combo', 'kimi-region']],
    ollama: [['switch', 'ollama-enabled'], ['password', 'ollama-api-key'], ['entry', 'ollama-api-key-env'], ['entry', 'ollama-plan']],
    moonshot: [
        ['switch', 'moonshot-enabled'], ['password', 'moonshot-api-key'], ['entry', 'moonshot-api-key-env'],
        ['combo', 'moonshot-region'], ['spin', 'moonshot-display-limit'],
    ],
    minimax: [['switch', 'minimax-enabled'], ['password', 'minimax-api-key'], ['entry', 'minimax-api-key-env'], ['combo', 'minimax-region']],
    mistral: [['switch', 'mistral-enabled'], ['password', 'mistral-api-key'], ['entry', 'mistral-api-key-env']],
    grok: [['switch', 'grok-enabled'], ['password', 'grok-api-key'], ['entry', 'grok-api-key-env'], ['entry', 'grok-team-id'], ['spin', 'grok-display-limit']],
};

describe('vendorPageSpec: coverage', () => {
    it('describes every vendor but the custom provider', () => {
        assertDeepEqual(VENDOR_IDS.filter(id => vendorPageSpec(id) !== null), Object.keys(LAYOUT));
        assertEqual(vendorPageSpec('custom'), null);
    });
});

for (const [id, layout] of Object.entries(LAYOUT)) {
    describe(`vendorPageSpec: ${id}`, () => {
        const spec = vendorPageSpec(id);
        it('lists its rows in order', () => assertDeepEqual(rowsOf(spec).map(r => [r.type, r.key]), layout));
        it('opens with the Enabled switch', () => assertDeepEqual(rowsOf(spec)[0], {type: 'switch', key: `${id}-enabled`, title: 'Enabled'}));
        it('every key exists in the schema with the row type', () => {
            for (const row of rowsOf(spec)) {
                assertEqual(SCHEMA.has_key(row.key), true, row.key);
                assertEqual(SCHEMA.get_key(row.key).get_value_type().dup_string(), TYPE_OF_ROW[row.type], row.key);
            }
        });
        it('every group has a title and every row one', () => {
            for (const g of spec.groups) {
                assertEqual(typeof g.title, 'string');
                for (const r of g.rows)
                    assertEqual(r.title.length > 0, true, r.key);
            }
        });
        it('titles and descriptions go through the translator', () => {
            const t = vendorPageSpec(id, fake);
            for (const g of t.groups) {
                assertEqual(g.title.startsWith('<'), true, g.title);
                if (g.description)
                    assertEqual(g.description.startsWith('<'), true, g.description);
                for (const r of g.rows)
                    assertEqual(r.title.startsWith('<'), true, r.title);
            }
        });
    });
}

describe('vendorPageSpec: combo rows', () => {
    it('label every schema choice, and only those', () => {
        for (const id of Object.keys(LAYOUT)) {
            for (const row of rowsOf(vendorPageSpec(id)).filter(r => r.type === RowType.COMBO))
                assertDeepEqual(Object.keys(row.labels).sort(), [...schemaChoices(SCHEMA, row.key)].sort(), row.key);
        }
    });
    it('the DeepSeek currency offers Automatic, USD and CNY', () => {
        const row = rowsOf(vendorPageSpec('deepseek', fake)).find(r => r.type === RowType.COMBO);
        assertDeepEqual(row, {type: 'combo', key: 'deepseek-currency', title: '<Balance currency>', labels: {auto: '<Automatic>', usd: 'USD', cny: 'CNY'}});
    });
    it('the Moonshot region offers Global and China', () => {
        const row = rowsOf(vendorPageSpec('moonshot', fake)).find(r => r.type === RowType.COMBO);
        assertDeepEqual(row, {type: 'combo', key: 'moonshot-region', title: '<Region>', labels: {global: '<Global>', cn: '<China>'}});
    });
});

describe('vendorPageSpec: details', () => {
    it('the Z.AI page', () => {
        assertDeepEqual(vendorPageSpec('zai'), {groups: [{
            title: 'Z.AI',
            description: 'Set the API key inline or via the environment variable (env wins).',
            rows: [
                {type: 'switch', key: 'zai-enabled', title: 'Enabled'},
                {type: 'password', key: 'zai-api-key', title: 'API key'},
                {type: 'entry', key: 'zai-api-key-env', title: 'Environment variable name (optional)'},
                {type: 'entry', key: 'zai-plan-tier', title: 'Plan tier (lite/pro/max)'},
            ],
        }]});
    });
    it('the context window spin keeps its subtitle; its range is the schema\'s', () => {
        const spin = rowsOf(vendorPageSpec('anthropic')).find(r => r.type === 'spin');
        assertDeepEqual(spin, {
            type: 'spin', key: 'context-window-tokens', title: 'Default context window (tokens)',
            subtitle: '0 shows raw token counts instead of a percentage',
            step: 1000, page: 100000,
        });
    });
    it('OpenRouter has a second group for the management key', () => {
        assertDeepEqual(vendorPageSpec('openrouter').groups.map(g => g.title), ['OpenRouter', 'Recent models']);
    });
});

describe('validated entries', () => {
    it('every environment variable name is checked before it is saved', () => {
        const rows = Object.keys(LAYOUT).flatMap(id => rowsOf(vendorPageSpec(id))).filter(r => r.key.endsWith('-env'));
        assertEqual(rows.length, 10);
        assertEqual(rows.every(r => r.validate === envNameProblems), true);
    });
    it('a variable name is letters, digits and "_", not starting with a digit', () => {
        for (const text of ['', 'ZAI_API_KEY', '_x1'])
            assertDeepEqual(envNameProblems(text, fake), [], text);
        for (const text of ['1ABC', 'sk-ant-abc', 'A B', 'A=B', '$ZAI_API_KEY'])
            assertEqual(envNameProblems(text, fake)[0]?.startsWith('<'), true, text);
    });
    it('the xAI team id is checked before it is saved', () => {
        const row = rowsOf(vendorPageSpec('grok', fake)).find(r => r.key === 'grok-team-id');
        assertDeepEqual(row.validate('', fake), []);
        assertDeepEqual(row.validate('6f1b7c1e-0000-4000-8000-00000000abcd', fake), []);
        assertEqual(row.validate('team-1', fake).length, 1);
    });
    it('the model windows entry is checked before it is saved', () => {
        const row = rowsOf(vendorPageSpec('anthropic', fake)).find(r => r.key === 'context-model-windows');
        assertEqual(typeof row.validate, 'function');
        assertDeepEqual(row.validate('{"m": 1}', fake), []);
        assertEqual(row.validate('{"m": 0}', fake).length, 1);
    });
});

describe('schemaRange / schemaChoices', () => {
    it('reads an integer key\'s bounds from the schema', () => {
        assertDeepEqual(schemaRange(SCHEMA, 'refresh-interval'), {lower: 300, upper: 86400});
        assertDeepEqual(schemaRange(SCHEMA, 'panel-index'), {lower: 0, upper: 20});
    });
    it('a key without a range has no bounds', () => assertDeepEqual(schemaRange(SCHEMA, 'bar-format'), {}));
    it('reads the choices of a string or enum key', () => {
        assertDeepEqual(schemaChoices(SCHEMA, 'panel-box'), ['left', 'center', 'right']);
        assertDeepEqual(schemaChoices(SCHEMA, 'bar-format'), []);
    });
    it('the primary-vendor combo index is its enum value: the nicks follow VENDOR_IDS', () =>
        assertDeepEqual(schemaChoices(SCHEMA, 'primary-vendor'), VENDOR_IDS));
    it('no spin row hard-codes the bounds the schema already has', () => {
        for (const id of VENDOR_IDS) {
            for (const row of rowsOf(vendorPageSpec(id, fake) ?? {groups: []}).filter(r => r.type === RowType.SPIN))
                assertEqual('lower' in row || 'upper' in row, false, row.key);
        }
    });
});

system.exit(summary());
