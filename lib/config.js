import {defaultCredsPath} from './oauth/anthropic.js';
import {defaultCredsPath as defaultKimiCredsPath} from './oauth/kimi.js';
import {defaultAuthPath} from './oauth/openai.js';
import {emptyToNull} from './config-resolve.js';
import {isVendorId, VENDORS} from './vendors.js';
import {parseModelWindows} from './context/parser.js';

// The settings of one vendor, its keys named without the `<id>-` prefix.
export function vendorReader(settings, id) {
    const key = k => `${id}-${k}`;
    const r = {
        bool: k => settings.get_boolean(key(k)),
        str: k => settings.get_string(key(k)),
        int: k => settings.get_int(key(k)),
        // A cleared field reads as null.
        optStr: k => emptyToNull(settings.get_string(key(k))),
        // The fields every API-key vendor shares.
        keyed: () => ({enabled: r.bool('enabled'), apiKeyEnv: r.optStr('api-key-env'), apiKey: r.optStr('api-key')}),
        // A balance tank; 0 (or less) means none.
        tank: () => (r.int('display-limit') > 0 ? r.int('display-limit') : null),
    };
    return r;
}

function desktopWidgetConfig(settings) {
    return {
        enabled: settings.get_boolean('desktop-widget'),
        layout: settings.get_string('widget-layout'),
        showDetails: settings.get_boolean('widget-show-details'),
        corner: settings.get_string('widget-corner'),
        monitor: settings.get_int('widget-monitor'),
        marginX: settings.get_int('widget-margin-x'),
        marginY: settings.get_int('widget-margin-y'),
    };
}

export function readConfig(settings) {
    const s = key => settings.get_string(key);
    const b = key => settings.get_boolean(key);

    return {
        primaryVendor: s('primary-vendor'),
        activeVendor: s('active-vendor'),
        refreshIntervalSecs: settings.get_int('refresh-interval'),
        barFormat: s('bar-format'),
        tooltipFormat: emptyToNull(s('tooltip-format')),
        showPaceMarker: b('show-pace-marker'),
        showPaceArrows: b('show-pace-arrows'),
        usageTrend: b('usage-trend'),
        showVendorIcons: b('show-vendor-icons'),
        panelMascot: b('panel-mascot'),
        panelVendors: [...new Set(settings.get_strv('panel-vendors').filter(isVendorId))],
        panel: {
            box: s('panel-box'),
            index: settings.get_int('panel-index'),
        },
        notifications: {
            enabled: b('notify-enabled'),
            threshold: settings.get_int('notify-threshold'),
            unusedAlert: {
                enabled: b('unused-alert-enabled'),
                percent: settings.get_int('unused-alert-percent'),
                hours: settings.get_int('unused-alert-hours'),
            },
        },
        updateCheck: {
            enabled: b('update-check-enabled'),
            install: b('update-install-enabled'),
        },
        providerStatus: b('provider-status'),
        desktopWidget: desktopWidgetConfig(settings),
        context: {
            enabled: b('context-enabled'),
            projectsPath: emptyToNull(s('context-projects-path')),
            // 0 means not configured: a session then shows raw tokens, never a guessed %.
            windowTokens: settings.get_int('context-window-tokens') || null,
            modelWindows: parseModelWindows(s('context-model-windows')),
        },
        colors: {
            low: emptyToNull(s('color-low')),
            mid: emptyToNull(s('color-mid')),
            high: emptyToNull(s('color-high')),
            critical: emptyToNull(s('color-critical')),
        },
        vendors: Object.fromEntries(VENDORS.map(v => [v.id, v.config(vendorReader(settings, v.id))])),
    };
}

export function anthropicCredsPath(snapshot) {
    return snapshot.vendors.anthropic.credentialsPath ?? defaultCredsPath();
}

export function codexAuthPath(snapshot) {
    return snapshot.vendors.openai.codexAuthPath ?? defaultAuthPath();
}

export function kimiCredsPath(snapshot) {
    return snapshot.vendors.kimi.credentialsPath ?? defaultKimiCredsPath();
}

const LOGIN_PATHS = Object.freeze({anthropic: anthropicCredsPath, openai: codexAuthPath, kimi: kimiCredsPath});

// The login file the fetch of a vendor detectable by its `'login'` reads.
export function loginPath(id, snapshot) {
    return LOGIN_PATHS[id](snapshot);
}
