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

// Enabled + env var + inline key: the API-key vendors' first rows.
export function keyRows(id, _) {
    return [sw(`${id}-enabled`, _('Enabled')), entry(`${id}-api-key-env`, _('API key env var')), password(`${id}-api-key`, _('API key (inline)'))];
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
