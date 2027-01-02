import Adw from 'gi://Adw';

import {RowType} from '../lib/prefs-pages.js';
import {switchRow, entryRow, validatedEntryRow, boundSpinRow, choiceRow} from './widgets.js';
import {passwordRow} from './secret-rows.js';

// One row of a spec, also for a page built by hand.
export function specRow(settings, row, cleanups, secrets) {
    switch (row.type) {
    case RowType.SWITCH:
        return switchRow(settings, row.key, row.title);
    case RowType.ENTRY:
        return row.validate
            ? validatedEntryRow(settings, row.key, row.title, row.validate, cleanups)
            : entryRow(settings, row.key, row.title);
    case RowType.PASSWORD:
        return passwordRow(secrets, row.key, row.title, cleanups);
    case RowType.SPIN:
        return boundSpinRow(settings, row.key, row);
    case RowType.COMBO:
        return choiceRow(settings, row.key, row, cleanups);
    }
    throw new Error(`Unknown preferences row type "${row.type}"`);
}

// The rows of a lib/prefs-pages.js spec, built into Adw.PreferencesGroups.
export function specPage(settings, spec, cleanups, secrets) {
    const page = new Adw.PreferencesPage();
    for (const g of spec.groups) {
        const group = new Adw.PreferencesGroup(g.description ? {title: g.title, description: g.description} : {title: g.title});
        for (const r of g.rows)
            group.add(specRow(settings, r, cleanups, secrets));
        page.add(group);
    }
    return page;
}
