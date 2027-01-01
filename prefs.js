import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {initialPageIndex, PREFS_PAGE_ENV} from './lib/debug.js';
import {prefsNav, prefsNavItems} from './lib/prefs-nav.js';
import {vendorPageSpec} from './lib/prefs-pages.js';
import {specPage} from './prefs/spec-page.js';
import {buildAboutPage} from './prefs/about.js';
import {buildPanelPage} from './prefs/panel.js';
import {buildPopupPage} from './prefs/popup.js';
import {buildWidgetPage} from './prefs/widget.js';
import {buildDisplayPage} from './prefs/display.js';
import {buildBehaviorPage} from './prefs/behavior.js';
import {buildCustomPage} from './prefs/custom.js';
import {SecretFields} from './prefs/secret-fields.js';
import {plainTextBanner} from './prefs/secret-rows.js';

export default class AiUsagebarPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const cleanups = [];
        const secrets = new SecretFields(settings);

        this._registerIconPath();

        const builders = {
            panel: () => buildPanelPage(settings, cleanups),
            popup: () => buildPopupPage(settings, cleanups),
            widget: () => buildWidgetPage(settings, cleanups),
            display: () => buildDisplayPage(settings, cleanups),
            behavior: () => buildBehaviorPage(settings, cleanups, secrets),
            about: () => buildAboutPage(this.path, this.metadata),
            custom: () => buildCustomPage(settings, cleanups, secrets),
        };
        const nav = prefsNav(_);
        const pages = new Map();
        for (const {id} of prefsNavItems(nav)) {
            const spec = vendorPageSpec(id, _);
            const build = builders[id] ?? (spec && (() => specPage(settings, spec, cleanups, secrets)));
            if (!build)
                throw new Error(`No preferences page for "${id}"`);
            pages.set(id, build());
        }

        // The shell rejects a window with no visible_page, so one stays behind our content.
        window.add(new Adw.PreferencesPage());
        window.set_default_size(860, 640);
        // Last: past this point the shell's own error page is no longer on screen.
        window.set_content(this._buildSplitView(window, nav, pages, secrets));

        // The window closes at once; a key still being saved keeps the
        // process alive until it is written (closing twice would run the
        // shell's own close handler twice).
        window.connect('close-request', () => {
            for (const disconnect of cleanups)
                disconnect();
            if (secrets.isBusy()) {
                const app = window.get_application();
                app?.hold();
                secrets.flush().finally(() => {
                    secrets.destroy();
                    app?.release();
                });
            } else {
                secrets.destroy();
            }
            return false;
        });
    }

    _buildSplitView(window, nav, pages, secrets) {
        const stack = new Gtk.Stack();
        for (const [id, page] of pages)
            stack.add_named(page, id);
        const contentView = this._toolbarView(stack);
        contentView.add_top_bar(plainTextBanner(secrets));
        const content = new Adw.NavigationPage({title: window.title, child: contentView});

        const items = prefsNavItems(nav);
        const list = this._navList(nav, items);
        const sidebar = new Adw.NavigationPage({
            title: window.title,
            child: this._toolbarView(new Gtk.ScrolledWindow({
                hscrollbar_policy: Gtk.PolicyType.NEVER,
                child: list,
            })),
        });

        const splitView = new Adw.NavigationSplitView({sidebar, content});
        list.connect('row-selected', (_list, row) => {
            if (!row)
                return;
            const item = items[row.get_index()];
            stack.set_visible_child_name(item.id);
            content.set_title(item.title);
        });
        list.connect('row-activated', () => splitView.set_show_content(true));
        // AI_USAGEBAR_PREFS_PAGE (dev, screenshots) opens on another page.
        list.select_row(list.get_row_at_index(initialPageIndex(items, GLib.getenv(PREFS_PAGE_ENV))));

        const narrow = new Adw.Breakpoint({
            condition: Adw.BreakpointCondition.parse('max-width: 560sp'),
        });
        narrow.add_setter(splitView, 'collapsed', true);
        window.add_breakpoint(narrow);

        return splitView;
    }

    // The sidebar rows, under their section headings.
    _navList(nav, items) {
        // One heading per section, built once: the header func runs on every
        // invalidation and must not create a widget each time.
        const headings = new Map();
        const list = new Gtk.ListBox({
            selection_mode: Gtk.SelectionMode.SINGLE,
            css_classes: ['navigation-sidebar'],
        });
        for (const section of nav) {
            headings.set(items.indexOf(section.items[0]), new Gtk.Label({
                label: section.title,
                xalign: 0,
                margin_start: 12,
                margin_top: 12,
                margin_bottom: 6,
                css_classes: ['caption-heading', 'dim-label'],
            }));
        }
        for (const item of items)
            list.append(this._navRow(item));
        list.set_header_func(row => {
            const heading = headings.get(row.get_index()) ?? null;
            if (row.get_header() !== heading)
                row.set_header(heading);
        });
        return list;
    }

    _toolbarView(child) {
        const view = new Adw.ToolbarView({content: child});
        view.add_top_bar(new Adw.HeaderBar());
        return view;
    }

    _navRow(item) {
        const box = new Gtk.Box({spacing: 12});
        box.append(new Gtk.Image({icon_name: item.icon}));
        box.append(new Gtk.Label({label: item.title, xalign: 0}));
        return new Gtk.ListBoxRow({child: box});
    }

    _registerIconPath() {
        // The bundled symbolic icons (icons/*.svg) live outside any icon theme, so
        // add the dir to the search path; the sidebar references them by basename.
        const iconDir = `${this.path}/icons`;
        const iconTheme = Gtk.IconTheme.get_for_display(Gdk.Display.get_default());
        if (!iconTheme.get_search_path().includes(iconDir))
            iconTheme.add_search_path(iconDir);
    }
}
