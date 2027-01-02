// The rows of the preferences pages, as data: groups of rows bound to
// GSettings keys. Pure, so the vendor descriptors (lib/vendors/<id>/meta.js)
// can carry their own page. An entry with `validate(text, _)` is saved only
// when that finds no problem.

export const RowType = Object.freeze({
    SWITCH: 'switch',
    ENTRY: 'entry',
    PASSWORD: 'password',
    SPIN: 'spin',
    COMBO: 'combo',
});

// The schema is the one source of a key's bounds and choices; `schema` is
// the Gio.SettingsSchema (injected, so this stays gi-free).
export function schemaRange(schema, key) {
    const [kind, value] = schema.get_key(key).get_range().recursiveUnpack();
    return kind === 'range' ? {lower: value[0], upper: value[1]} : {};
}

export function schemaChoices(schema, key) {
    const [kind, value] = schema.get_key(key).get_range().recursiveUnpack();
    return kind === 'enum' ? value : [];
}

export const sw = (key, title) => ({type: RowType.SWITCH, key, title});
export const entry = (key, title) => ({type: RowType.ENTRY, key, title});
export const password = (key, title) => ({type: RowType.PASSWORD, key, title});

export function isEnvName(text) {
    return /^[A-Za-z_][A-Za-z0-9_]*$/u.test(text);
}

// The problems of a text as the name of an environment variable. Empty is
// none set; the usual mistake is the key itself, which GSettings would keep in
// plain text.
export function envNameProblems(text, _) {
    return text === '' || isEnvName(text)
        ? []
        : [_('Not the name of a variable. Paste the key itself in the field above.')];
}

// A secret `key`, pasted or read from the environment variable named below it.
// The name is saved whole: a fetch follows each one saved, and a name half
// typed may be another variable's.
export function secretRows(key, title, _) {
    return [
        password(key, title),
        {...entry(`${key}-env`, _('Environment variable name (optional)')), validate: envNameProblems},
    ];
}

// Enabled + key + env var: the API-key vendors' first rows.
export function keyRows(id, _) {
    return [sw(`${id}-enabled`, _('Enabled')), ...secretRows(`${id}-api-key`, _('API key'), _)];
}

// A region choice; the keys of `labels` are the schema's choices.
export function regionRow(id, _, {auto = false} = {}) {
    // Translators: the choice that lets the extension pick the region.
    const automatic = auto ? {auto: _('Automatic')} : {};
    return {
        type: RowType.COMBO,
        key: `${id}-region`,
        title: _('Region'),
        // Translators: "China" is the mainland China API region of a vendor.
        labels: {...automatic, global: _('Global'), cn: _('China')},
    };
}

// Which of an account's balances to show; the keys of `labels` are the
// schema's choices. Currency codes stay untranslated.
export function currencyRow(id, _) {
    return {
        type: RowType.COMBO,
        key: `${id}-currency`,
        title: _('Balance currency'),
        // Translators: the choice that lets the extension pick the currency.
        labels: {auto: _('Automatic'), usd: 'USD', cny: 'CNY'},
    };
}

// A balance vendor's tank size (lib/balance.js).
export function tankRow(id, _) {
    return {
        type: RowType.SPIN,
        key: `${id}-display-limit`,
        title: _('Balance tank'),
        subtitle: _('How much you put in, in the account currency; shows a consumption bar. 0 turns it off.'),
        step: 1,
        page: 10,
    };
}

// An API-key vendor's group; `optIn` vendors are off until a key is set.
export function keyGroup(id, title, _, {optIn = false, extra = []} = {}) {
    const description = optIn
        ? _('Disabled by default; requires an API key (env var or inline).')
        : _('Set the API key inline or via the environment variable (env wins).');
    return {title, description, rows: [...keyRows(id, _), ...extra]};
}
