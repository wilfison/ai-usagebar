import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

// One of the extension's own icons/*.svg as a GIcon. They are all symbolic
// (-symbolic.svg) so St recolors them to the menu foreground; a plain icon
// would render its currentColor as black and vanish in dark.
export function extensionIcon(extensionPath, name) {
    const path = GLib.build_filenamev([extensionPath, 'icons', `${name}.svg`]);
    return new Gio.FileIcon({file: Gio.File.new_for_path(path)});
}
