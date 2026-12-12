import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {mascotIconName} from '../lib/mood.js';

// One of the extension's own icons/*.svg as a GIcon. St recolors a
// `-symbolic` one to the text around it and draws any other, such as the colour
// mascots, as is: there `currentColor` would be black and vanish in dark.
export function extensionIcon(extensionPath, name) {
    const path = GLib.build_filenamev([extensionPath, 'icons', `${name}.svg`]);
    return new Gio.FileIcon({file: Gio.File.new_for_path(path)});
}

// The mascot in a mood (lib/mood.js), in colour unless `symbolic`.
export function mascotIcon(extensionPath, mood, opts) {
    return extensionIcon(extensionPath, mascotIconName(mood, opts));
}
