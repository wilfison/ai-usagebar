import system from 'system';

import {readConfig, anthropicCredsPath, codexAuthPath, kimiCredsPath} from '../../lib/config.js';
import {VENDOR_IDS} from '../../lib/vendors.js';
import {describe, it, assertEqual, assertDeepEqual, summary} from '../_assert.js';
import {testSettings as makeSettings} from '../_harness.js';

describe('readConfig: schema defaults', () => {
    const cfg = readConfig(makeSettings());
    it('refresh interval defaults to 300', () => assertEqual(cfg.refreshIntervalSecs, 300));
    it('vendor logos shown by default', () => assertEqual(cfg.showVendorIcons, true));
    it('no mascot on the panel by default', () => assertEqual(cfg.panelMascot, false));
    it('panel position defaults to right of the clock', () => {
        assertEqual(cfg.panel.box, 'center');
        assertEqual(cfg.panel.index, 1);
    });
    it('default bar format', () =>
        assertEqual(cfg.barFormat, '{session_pct}% · {session_reset}'));
    it('primary vendor defaults to anthropic', () => assertEqual(cfg.primaryVendor, 'anthropic'));
    it('no vendor is enabled by default', () =>
        assertDeepEqual(Object.keys(cfg.vendors).filter(id => cfg.vendors[id].enabled), []));
    it('anthropic creds path unset → null', () => assertEqual(cfg.vendors.anthropic.credentialsPath, null));
    it('deepseek disabled by default', () => assertEqual(cfg.vendors.deepseek.enabled, false));
    it('zai env var name default', () => assertEqual(cfg.vendors.zai.apiKeyEnv, 'ZAI_API_KEY'));
    it('openai reads only its enable flag and auth path', () =>
        assertDeepEqual(Object.keys(cfg.vendors.openai).sort(), ['codexAuthPath', 'enabled']));
    it('the schema has no unused OpenAI admin key', () =>
        assertEqual(makeSettings().settings_schema.has_key('openai-admin-key-env'), false));
    it('tooltip format unset → null', () => assertEqual(cfg.tooltipFormat, null));
    it('color override unset → null', () => assertEqual(cfg.colors.low, null));
    it('mid color unset → null', () => assertEqual(cfg.colors.mid, null));
    it('high color unset → null', () => assertEqual(cfg.colors.high, null));
    it('critical color unset → null', () => assertEqual(cfg.colors.critical, null));
    it('openai codex auth path unset → null', () =>
        assertEqual(cfg.vendors.openai.codexAuthPath, null));
    it('zai api key unset → null', () => assertEqual(cfg.vendors.zai.apiKey, null));
    it('zai plan tier unset → null', () => assertEqual(cfg.vendors.zai.planTier, null));
    it('openrouter api key unset → null', () => assertEqual(cfg.vendors.openrouter.apiKey, null));
    it('deepseek api key unset → null', () => assertEqual(cfg.vendors.deepseek.apiKey, null));
    it('mistral: off by default', () => {
        assertEqual(cfg.vendors.mistral.enabled, false);
        assertEqual(cfg.vendors.mistral.apiKeyEnv, 'MISTRAL_API_KEY');
    });
    it('minimax: off, global', () => {
        assertEqual(cfg.vendors.minimax.enabled, false);
        assertEqual(cfg.vendors.minimax.apiKeyEnv, 'MINIMAX_API_KEY');
        assertEqual(cfg.vendors.minimax.region, 'global');
    });
    it('the unused quota alert is on at 50% and 24h', () =>
        assertDeepEqual(cfg.notifications.unusedAlert, {enabled: true, percent: 50, hours: 24}));
    it('moonshot: off, global, no tank', () => {
        assertEqual(cfg.vendors.moonshot.enabled, false);
        assertEqual(cfg.vendors.moonshot.apiKeyEnv, 'MOONSHOT_API_KEY');
        assertEqual(cfg.vendors.moonshot.region, 'global');
        assertEqual(cfg.vendors.moonshot.displayLimit, null);
    });
    it('grok: off, team from the key, no tank', () => {
        assertEqual(cfg.vendors.grok.enabled, false);
        assertEqual(cfg.vendors.grok.apiKeyEnv, 'XAI_MANAGEMENT_KEY');
        assertEqual(cfg.vendors.grok.teamId, null);
        assertEqual(cfg.vendors.grok.displayLimit, null);
    });
    it('deepseek has no balance tank by default', () => assertEqual(cfg.vendors.deepseek.displayLimit, null));
    it('kimi disabled by default', () => assertEqual(cfg.vendors.kimi.enabled, false));
    it('kimi env var name default', () => assertEqual(cfg.vendors.kimi.apiKeyEnv, 'KIMI_API_KEY'));
    it('kimi: automatic region, default login file', () => {
        assertEqual(cfg.vendors.kimi.region, 'auto');
        assertEqual(cfg.vendors.kimi.credentialsPath, null);
        assertEqual(kimiCredsPath(cfg).endsWith('/.kimi-code/credentials/kimi-code.json'), true);
    });
    it('kimi api key unset → null', () => assertEqual(cfg.vendors.kimi.apiKey, null));
    it('ollama disabled by default', () => assertEqual(cfg.vendors.ollama.enabled, false));
    it('ollama env var name default', () => assertEqual(cfg.vendors.ollama.apiKeyEnv, 'OLLAMA_API_KEY'));
    it('ollama api key unset → null', () => assertEqual(cfg.vendors.ollama.apiKey, null));
    it('ollama plan unset → null', () => assertEqual(cfg.vendors.ollama.plan, null));
    it('active vendor defaults to anthropic', () => assertEqual(cfg.activeVendor, 'anthropic'));
    it('pace marker off by default', () => assertEqual(cfg.showPaceMarker, false));
    it('pace arrows off by default', () => assertEqual(cfg.showPaceArrows, false));
    it('usage trend on by default', () => assertEqual(cfg.usageTrend, true));
    it('notifications on by default', () => assertEqual(cfg.notifications.enabled, true));
    it('notify threshold defaults to 97', () => assertEqual(cfg.notifications.threshold, 97));
    it('update check on by default', () => assertEqual(cfg.updateCheck.enabled, true));
    it('update install on by default', () => assertEqual(cfg.updateCheck.install, true));
    it('provider status on by default', () => assertEqual(cfg.providerStatus, true));
    it('openrouter env var name default', () =>
        assertEqual(cfg.vendors.openrouter.apiKeyEnv, 'OPENROUTER_API_KEY'));
    it('openrouter management key env default', () =>
        assertEqual(cfg.vendors.openrouter.managementKeyEnv, 'OPENROUTER_MANAGEMENT_API_KEY'));
    it('openrouter management key unset → null', () => assertEqual(cfg.vendors.openrouter.managementKey, null));
    it('deepseek env var name default', () =>
        assertEqual(cfg.vendors.deepseek.apiKeyEnv, 'DEEPSEEK_API_KEY'));
    it('anthropicCredsPath falls back to the default path', () =>
        assertEqual(anthropicCredsPath(cfg).endsWith('/.claude/.credentials.json'), true));
    it('codexAuthPath falls back to the default path', () =>
        assertEqual(codexAuthPath(cfg).endsWith('/.codex/auth.json'), true));
});

describe('readConfig: overrides', () => {
    const settings = makeSettings();
    settings.set_string('anthropic-credentials-path', '/tmp/x.json');
    settings.set_string('openai-codex-auth-path', '/tmp/auth.json');
    settings.set_string('color-mid', '#abcdef');
    settings.set_string('zai-api-key', 'zk');
    settings.set_string('openrouter-api-key', 'ork');
    settings.set_string('openrouter-management-key', 'orm');
    settings.set_string('deepseek-api-key', 'dsk');
    settings.set_int('deepseek-display-limit', 200);
    settings.set_string('active-vendor', 'zai');
    settings.set_boolean('show-pace-marker', true);
    settings.set_boolean('show-pace-arrows', true);
    settings.set_boolean('usage-trend', false);
    settings.set_int('refresh-interval', 600);
    settings.set_boolean('deepseek-enabled', true);
    settings.set_boolean('notify-enabled', true);
    settings.set_int('notify-threshold', 75);
    settings.set_boolean('update-check-enabled', false);
    settings.set_boolean('update-install-enabled', false);
    settings.set_boolean('provider-status', false);
    const cfg = readConfig(settings);
    it('honors the creds-path override', () =>
        assertEqual(cfg.vendors.anthropic.credentialsPath, '/tmp/x.json'));
    it('anthropicCredsPath uses the override', () =>
        assertEqual(anthropicCredsPath(cfg), '/tmp/x.json'));
    it('honors the codex-auth-path override', () =>
        assertEqual(cfg.vendors.openai.codexAuthPath, '/tmp/auth.json'));
    it('codexAuthPath uses the override', () =>
        assertEqual(codexAuthPath(cfg), '/tmp/auth.json'));
    it('passes a non-empty color through', () => assertEqual(cfg.colors.mid, '#abcdef'));
    it('passes a non-empty zai key through', () => assertEqual(cfg.vendors.zai.apiKey, 'zk'));
    it('passes a non-empty openrouter key through', () =>
        assertEqual(cfg.vendors.openrouter.apiKey, 'ork'));
    it('passes a non-empty openrouter management key through', () =>
        assertEqual(cfg.vendors.openrouter.managementKey, 'orm'));
    it('reads the deepseek balance tank', () => assertEqual(cfg.vendors.deepseek.displayLimit, 200));
    it('passes a non-empty deepseek key through', () =>
        assertEqual(cfg.vendors.deepseek.apiKey, 'dsk'));
    it('honors the active-vendor override', () => assertEqual(cfg.activeVendor, 'zai'));
    it('honors the pace-marker toggle', () => assertEqual(cfg.showPaceMarker, true));
    it('honors the pace-arrows toggle', () => assertEqual(cfg.showPaceArrows, true));
    it('honors the usage-trend toggle', () => assertEqual(cfg.usageTrend, false));
    it('honors the refresh-interval override', () => assertEqual(cfg.refreshIntervalSecs, 600));
    it('honors a vendor enable toggle', () => assertEqual(cfg.vendors.deepseek.enabled, true));
    it('honors the notify-enabled toggle', () => assertEqual(cfg.notifications.enabled, true));
    it('honors the notify-threshold override', () => assertEqual(cfg.notifications.threshold, 75));
    it('honors the update-check toggle', () => assertEqual(cfg.updateCheck.enabled, false));
    it('honors the update-install toggle', () => assertEqual(cfg.updateCheck.install, false));
    it('honors the provider-status toggle', () => assertEqual(cfg.providerStatus, false));
});

describe('readConfig: custom provider', () => {
    it('defaults', () => {
        const c = readConfig(makeSettings()).vendors.custom;
        assertEqual(c.enabled, false);
        assertEqual(c.name, 'Custom');
        assertEqual(c.url, '');
        assertEqual(c.allowHttp, false);
        assertEqual(c.apiKeyEnv, null);
        assertEqual(c.apiKey, null);
        assertEqual(c.authHeader, 'Authorization');
        assertEqual(c.authScheme, 'Bearer');
        assertEqual(JSON.stringify(c.extraHeaders), '{}');
        // No mapping yet: the adapter refuses to fetch.
        assertEqual(c.mapping, null);
    });

    it('parses the JSON prefs; invalid JSON becomes null', () => {
        const settings = makeSettings();
        settings.set_string('custom-mapping', '{"metrics":[{"label":"Requests","percent":"/pct"}]}');
        settings.set_string('custom-extra-headers', '{"X-Team":"core"}');
        let c = readConfig(settings).vendors.custom;
        assertEqual(c.mapping.metrics[0].label, 'Requests');
        assertEqual(c.extraHeaders['X-Team'], 'core');

        settings.set_string('custom-mapping', '{not json');
        settings.set_string('custom-extra-headers', '{"Authorization":"x"}');
        c = readConfig(settings).vendors.custom;
        assertEqual(c.mapping, null);
        assertEqual(c.extraHeaders, null);
    });

    it('a blank name reads Custom; a long one is capped at 48', () => {
        const settings = makeSettings();
        settings.set_string('custom-name', '   ');
        assertEqual(readConfig(settings).vendors.custom.name, 'Custom');
        settings.set_string('custom-name', 'x'.repeat(60));
        assertEqual(readConfig(settings).vendors.custom.name.length, 48);
    });
});

describe('readConfig: desktop widget', () => {
    it('is off by default, as tabs in the top right corner of the primary monitor', () =>
        assertDeepEqual(readConfig(makeSettings()).desktopWidget, {
            enabled: false, layout: 'tabs', showDetails: false, corner: 'top-right', monitor: 0, marginX: 24, marginY: 24,
        }));
    it('reads every key', () =>
        assertDeepEqual(readConfig(makeSettings({
            'desktop-widget': true, 'widget-layout': 'list', 'widget-show-details': true, 'widget-corner': 'bottom-left',
            'widget-monitor': 2, 'widget-margin-x': 5, 'widget-margin-y': 7,
        })).desktopWidget, {
            enabled: true, layout: 'list', showDetails: true, corner: 'bottom-left', monitor: 2, marginX: 5, marginY: 7,
        }));
});

describe('readConfig: context monitor', () => {
    it('off by default, nothing configured', () => {
        const c = readConfig(makeSettings()).context;
        assertEqual(c.enabled, false);
        assertEqual(c.projectsPath, null);
        assertEqual(c.windowTokens, null);
        assertEqual(JSON.stringify(c.modelWindows), '{}');
    });

    it('reads the window settings', () => {
        const settings = makeSettings();
        settings.set_int('context-window-tokens', 200000);
        settings.set_string('context-model-windows', '{"claude-opus-5": 1000000, "bad": 0}');
        const c = readConfig(settings).context;
        assertEqual(c.windowTokens, 200000);
        assertEqual(JSON.stringify(c.modelWindows), '{"claude-opus-5":1000000}');
    });
});

describe('readConfig: panel vendors', () => {
    it('empty by default', () => assertDeepEqual(readConfig(makeSettings()).panelVendors, []));
    it('drops unknown and repeated ids', () => {
        const settings = makeSettings();
        settings.set_strv('panel-vendors', ['openai', 'nope', 'anthropic', 'openai']);
        assertDeepEqual(readConfig(settings).panelVendors, ['openai', 'anthropic']);
    });
});

describe('readConfig: cleared fields', () => {
    // Every vendor but the two OAuth ones takes an API key.
    const KEYED = VENDOR_IDS.filter(id => id !== 'anthropic' && id !== 'openai');

    it('a cleared env var name is null for every keyed vendor', () => {
        const settings = makeSettings();
        for (const id of KEYED)
            settings.set_string(`${id}-api-key-env`, '');
        const cfg = readConfig(settings);
        for (const id of KEYED)
            assertEqual(cfg.vendors[id].apiKeyEnv, null, id);
    });
    it('a cleared management key env is null', () => {
        const settings = makeSettings();
        settings.set_string('openrouter-management-key-env', '');
        assertEqual(readConfig(settings).vendors.openrouter.managementKeyEnv, null);
    });
    it('a blank custom auth header falls back to Authorization', () => {
        const settings = makeSettings();
        settings.set_string('custom-auth-header', '  ');
        assertEqual(readConfig(settings).vendors.custom.authHeader, 'Authorization');
    });
});

system.exit(summary());
