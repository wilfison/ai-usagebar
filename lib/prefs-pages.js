// The built-in vendor pages of the preferences window: each vendor's
// descriptor carries its groups (lib/vendors/<id>/meta.js); the custom
// provider's page has JSON editors and stays hand-built in prefs.
import {vendorOf} from './vendors.js';

export {RowType, schemaRange, schemaChoices} from './prefs-rows.js';

// The page of a built-in vendor, or null for one built by hand.
export function vendorPageSpec(id, _ = s => s) {
    const prefs = vendorOf(id)?.prefs;
    return prefs ? {groups: prefs(_)} : null;
}
