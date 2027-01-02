import Adw from 'gi://Adw';

import {RowType} from '../lib/prefs-pages.js';
import {switchRow, entryRow, addValidatedEntry, boundSpinRow, choiceRow} from './widgets.js';
import {passwordRow} from './secret-rows.js';

function plainRow(settings, row, cleanups, secrets) {
    switch (row.type) {
    case RowType.SWITCH:
        return switchRow(settings, row.key, row.title);
    case RowType.ENTRY:
        return entryRow(settings, row.key, row.title);
    case RowType.PASSWORD:
        return passwordRow(secrets, row.key, row.title, cleanups);
    case RowType.SPIN:
        return boundSpinRow(settings, row.key, row);
    case RowType.COMBO:
        return choiceRow(settings, row.key, row, cleanups);
    }
    throw new Error(`Unknown preferences row type "${row.type}"`);
}

// Adds one row of a spec to `group`, also for a page built by hand.
export function addSpecRow(group, settings, row, cleanups, secrets) {
    if (row.type === RowType.ENTRY && row.validate)
        addValidatedEntry(group, settings, row.key, row.title, row.validate, cleanups);
    else
        group.add(plainRow(settings, row, cleanups, secrets));
}

// The rows of a lib/prefs-pages.js spec, built into Adw.PreferencesGroups.
export function specPage(settings, spec, cleanups, secrets) {
    const page = new Adw.PreferencesPage();
    for (const g of spec.groups) {
        const group = new Adw.PreferencesGroup(g.description ? {title: g.title, description: g.description} : {title: g.title});
        for (const r of g.rows)
            addSpecRow(group, settings, r, cleanups, secrets);
        page.add(group);
    }
    return page;
}
