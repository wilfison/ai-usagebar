import Adw from 'gi://Adw';
import Gio from 'gi://Gio';

import {gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {switchRow, boundSpinRow, choiceRow} from './widgets.js';

function buildPositionGroup(settings, cleanups) {
    const group = new Adw.PreferencesGroup({title: _('Position')});
    group.add(choiceRow(settings, 'widget-corner', {
        title: _('Corner'),
        labels: {
            'top-left': _('Top left'),
            'top-right': _('Top right'),
            'bottom-left': _('Bottom left'),
            'bottom-right': _('Bottom right'),
        },
    }, cleanups));
    group.add(boundSpinRow(settings, 'widget-monitor', {
        title: _('Monitor'),
        subtitle: _('0 is the primary monitor'),
        step: 1,
        page: 1,
    }));
    group.add(boundSpinRow(settings, 'widget-margin-x', {
        title: _('Horizontal margin'),
        subtitle: _('In pixels, from the edge of the screen'),
        step: 4,
        page: 40,
    }));
    group.add(boundSpinRow(settings, 'widget-margin-y', {
        title: _('Vertical margin'),
        subtitle: _('In pixels, from the edge of the screen'),
        step: 4,
        page: 40,
    }));
    return group;
}

export function buildWidgetPage(settings, cleanups) {
    const page = new Adw.PreferencesPage();
    const group = new Adw.PreferencesGroup({title: _('Desktop widget')});
    group.add(switchRow(settings, 'desktop-widget', _('Show desktop widget'),
        _('A card on the desktop, behind the windows. It is always visible there, also in screenshots and when you share the screen, and every enabled vendor is refreshed at each interval.')));
    const layout = choiceRow(settings, 'widget-layout', {
        title: _('Layout'),
        subtitle: _('Tabs show one vendor at a time, a list shows them all'),
        labels: {tabs: _('Tabs'), list: _('List')},
    }, cleanups);
    const details = switchRow(settings, 'widget-show-details', _('Show details'),
        _('Also the plan, credits, balance, sessions and usage trend. A vendor without usage windows always shows its balance.'));
    group.add(layout);
    group.add(details);
    page.add(group);

    const position = buildPositionGroup(settings, cleanups);
    page.add(position);

    // They only matter while the widget is on.
    for (const widget of [layout, details, position])
        settings.bind('desktop-widget', widget, 'sensitive', Gio.SettingsBindFlags.GET);
    return page;
}
