import system from 'system';

import {VENDORS, VENDOR_IDS, VENDOR_LABELS, isVendorId, vendorLabel, vendorIconName, vendorBrandColor, vendorDashboardUrl, configuredNames, refetchVendors} from '../../lib/vendors.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';

describe('VENDOR_IDS: canonical order', () => {
    it('lists vendors in fixed order', () =>
        assertDeepEqual(
            [...VENDOR_IDS],
            ['anthropic', 'openai', 'zai', 'openrouter', 'deepseek', 'kimi', 'ollama', 'custom', 'moonshot', 'minimax', 'mistral', 'grok']
        ));
    it('is frozen', () => assertEqual(Object.isFrozen(VENDOR_IDS), true));
});

describe('VENDOR_LABELS', () => {
    it('aligns length with VENDOR_IDS', () =>
        assertEqual(VENDOR_LABELS.length, VENDOR_IDS.length));
    it('is frozen', () => assertEqual(Object.isFrozen(VENDOR_LABELS), true));
    it('is ordered to match VENDOR_IDS', () =>
        assertDeepEqual(
            [...VENDOR_LABELS],
            ['Anthropic', 'OpenAI', 'Z.AI', 'OpenRouter', 'DeepSeek', 'Kimi', 'Ollama', 'Custom', 'Moonshot', 'MiniMax', 'Mistral', 'Grok (xAI)']
        ));
});

describe('isVendorId', () => {
    it('accepts a known id', () => assertEqual(isVendorId('zai'), true));
    it('rejects an unknown id', () => assertEqual(isVendorId('gemini'), false));
    it('rejects non-strings', () => assertEqual(isVendorId(null), false));
});

describe('refetchVendors', () => {
    it('names the vendor whose refetchOn lists a changed key', () =>
        assertDeepEqual(refetchVendors(['bar-format', 'deepseek-currency']), ['deepseek']));
    it('names the owner of a secret and of its environment variable', () => {
        assertDeepEqual(refetchVendors(['zai-api-key']), ['zai']);
        assertDeepEqual(refetchVendors(['zai-api-key-env', 'kimi-api-key']), ['zai', 'kimi']);
        assertDeepEqual(refetchVendors(['openrouter-management-key']), ['openrouter']);
        assertDeepEqual(refetchVendors(['openrouter-management-key-env']), ['openrouter']);
    });
    it('a region or the plain HTTP switch asks for a fetch', () => {
        assertDeepEqual(refetchVendors(['moonshot-region']), ['moonshot']);
        assertDeepEqual(refetchVendors(['minimax-region']), ['minimax']);
        assertDeepEqual(refetchVendors(['custom-allow-http']), ['custom']);
    });
    it('is empty for any other key', () =>
        assertDeepEqual(refetchVendors(['deepseek-display-limit', 'zai-enabled']), []));
});

describe('vendorLabel', () => {
    it('maps a known id to its display name', () =>
        assertEqual(vendorLabel('anthropic'), 'Anthropic'));
    it('maps each id to its aligned label', () =>
        assertDeepEqual(VENDOR_IDS.map(vendorLabel), [...VENDOR_LABELS]));
    it('falls back to the id for an unknown vendor', () =>
        assertEqual(vendorLabel('gemini'), 'gemini'));
});

describe('vendorLabel: custom provider', () => {
    const config = {vendors: {custom: {name: 'My Tool'}}};
    it('uses the configured name', () => assertEqual(vendorLabel('custom', config), 'My Tool'));
    it('falls back to Custom without a config', () => assertEqual(vendorLabel('custom'), 'Custom'));
    it('leaves other vendors alone', () => assertEqual(vendorLabel('openai', config), 'OpenAI'));
});

describe('vendorDashboardUrl', () => {
    const inRegion = region => ({vendors: {moonshot: {region}}});
    it('every one is a plain https address', () => {
        for (const {id, dashboardUrl} of VENDORS) {
            const urls = typeof dashboardUrl === 'object' ? Object.values(dashboardUrl) : [dashboardUrl].filter(Boolean);
            for (const url of urls)
                assertEqual(/^https:\/\/[a-z.]+\/[a-z/-]+$/u.test(url), true, `${id}: ${url}`);
        }
    });
    it('a vendor without one has none, nor has an unknown one', () => {
        assertEqual(vendorDashboardUrl('custom', {}), null);
        assertEqual(vendorDashboardUrl('nope', {}), null);
    });
    it('the configured region, or the global one', () => {
        assertEqual(vendorDashboardUrl('moonshot', inRegion('cn')), 'https://platform.kimi.com/console');
        for (const region of ['global', 'mars', 'constructor', undefined])
            assertEqual(vendorDashboardUrl('moonshot', inRegion(region)), 'https://platform.kimi.ai/console', region);
        assertEqual(vendorDashboardUrl('anthropic', {}), 'https://claude.ai/settings/usage');
        const kimi = region => vendorDashboardUrl('kimi', {vendors: {kimi: {region}}});
        assertEqual(kimi('global'), 'https://www.kimi.ai/code/console');
        assertEqual(kimi('cn'), 'https://www.kimi.com/code/console');
        assertEqual(kimi('auto'), kimi('cn'));
    });
});

describe('vendorBrandColor', () => {
    it('a coloured mark', () => assertEqual(vendorBrandColor('anthropic'), '#d97757'));
    it('a black or white mark has none', () => assertEqual(vendorBrandColor('openai'), null));
    it('an unknown vendor has none', () => assertEqual(vendorBrandColor('nope'), null));
});

describe('vendorIconName', () => {
    it('a vendor with a mark', () => assertEqual(vendorIconName('ollama'), 'ollama-symbolic'));
    it('the custom provider falls back to the generic mark', () => assertEqual(vendorIconName('custom'), 'ai-symbolic'));
    it('an unknown id falls back too', () => assertEqual(vendorIconName('gemini'), 'ai-symbolic'));
});

describe('VENDORS: the one table', () => {
    it('ids and labels are read from it', () => {
        assertDeepEqual(VENDORS.map(v => v.id), [...VENDOR_IDS]);
        assertDeepEqual(VENDORS.map(v => v.label), [...VENDOR_LABELS]);
    });
    it('is frozen, rows included', () => assertEqual(VENDORS.every(Object.isFrozen) && Object.isFrozen(VENDORS), true));
});

describe('configuredNames', () => {
    it('lists the names users gave their vendors', () =>
        assertDeepEqual(configuredNames({vendors: {custom: {name: 'My Tool'}}}), ['My Tool']));
});

system.exit(summary());
