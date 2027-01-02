// The user-mapped provider: no prefs spec (prefs/custom.js builds its page),
// and no default credential to detect.
import {parseExtraHeaders, parseMapping, providerName, authHeaderOf} from './mapping.js';

export const META = Object.freeze({
    id: 'custom',
    label: 'Custom',
    genericIcon: true,
    named: config => config?.vendors?.custom?.name,
    detectable: false,
    secrets: ['custom-api-key', 'custom-extra-headers'],
    refetchOn: ['custom-mapping', 'custom-url', 'custom-allow-http', 'custom-auth-header', 'custom-auth-scheme', 'custom-extra-headers'],
    config: r => {
        const authHeader = authHeaderOf(r.str('auth-header'));
        return {
            ...r.keyed(),
            name: providerName(r.str('name')),
            url: r.str('url'),
            allowHttp: r.bool('allow-http'),
            authHeader,
            authScheme: r.str('auth-scheme').trim(),
            // null means invalid: the adapter refuses to fetch.
            extraHeaders: parseExtraHeaders(r.str('extra-headers'), authHeader),
            mapping: parseMapping(r.str('mapping')),
        };
    },
});
