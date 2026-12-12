import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {sparkPath} from '../lib/trend-line.js';

// Recent readings as a line scaled to their own range, in the dimmed text
// colour; a flat series sits at mid height.
export function sparkline(values) {
    const area = new St.DrawingArea({
        style_class: 'aiusagebar-dim aiusagebar-spark',
        x_expand: true,
        y_align: Clutter.ActorAlign.CENTER,
    });
    area.connect('repaint', () => {
        const cr = area.get_context();
        const [width, height] = area.get_surface_size();
        if (width > 2 && height > 2) {
            const [first, ...rest] = sparkPath(values, width, height);
            const fg = area.get_theme_node().get_foreground_color();
            cr.setSourceRGBA(fg.red / 255, fg.green / 255, fg.blue / 255, fg.alpha / 255);
            cr.setLineWidth(1.5);
            cr.moveTo(...first);
            for (const point of rest)
                cr.lineTo(...point);
            cr.stroke();
        }
        cr.$dispose();
    });
    return area;
}
