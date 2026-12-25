#!/usr/bin/env python3
"""Builds the README images from the headless shots (see capture.sh).

  build.py --popup P.png --prefs W.png --clock "Nov 25 11:07" \
           --pill "90% · 1h 53m" --pill-color "#e01b24" --out screenshots

popup.png is card.html rendered by headless Chrome around the popup shot;
preferences.png and widget.png are the shots with rounded corners and a drop shadow on
transparency, reduced to 256 colors. Needs Pillow and google-chrome (or
chromium, or $CHROME).

With --frames DIR (popup shots plus a frames.tsv of name, label and colour
per line) it also renders one card per frame into popup.webp, animated.

  build.py --background WALLPAPER.jpg

replaces bg.png, the card's backdrop, with the wallpaper scaled and blurred.
"""
import argparse
import base64
import os
import re
import shutil
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
CARD_SIZE = (1280, 640)
# The bar plus the gap above the popup, and the margin kept below it.
POPUP_TOP, POPUP_BOTTOM = 48, 24
WINDOW_RADIUS, WIDGET_RADIUS = 14, 16
SHADOW_PAD, SHADOW_BLUR, SHADOW_ALPHA = 21, 8, 110
BG_WIDTH, BG_BLUR = 1280, 5
# Hold the first frame, step through the rest, rest on the last.
FIRST_MS, STEP_MS, LAST_MS = 1200, 220, 2500
WEBP_QUALITY = 90


def chrome():
    for name in (os.environ.get('CHROME'), 'google-chrome', 'chromium', 'chromium-browser'):
        if name and shutil.which(name):
            return name
    raise SystemExit('build.py: no Chrome found (set CHROME)')


def mood(pill):
    """The mascot's mood for a panel label: the bands of lib/mood.js."""
    pct = int((re.search(r'(\d+)%', pill) or [0, 0])[1])
    for floor, name in ((100, 'broken'), (90, 'sparking'), (75, 'angry'), (50, 'suspicious')):
        if pct >= floor:
            return name
    return 'happy'


def brand_color(vendor):
    """A vendor's `brandColor` from its meta.js, as the panel tints its logo."""
    meta = (ROOT / 'lib' / 'vendors' / vendor / 'meta.js').read_text()
    found = re.search(r"brandColor:\s*'(#[0-9a-fA-F]{6})'", meta)
    if not found:
        raise SystemExit(f'build.py: no brandColor in {vendor}/meta.js')
    return found[1]


def card(popup_path, clock, pill, pill_color):
    """The card around one popup shot, as an RGB image."""
    popup = Image.open(popup_path)
    # Never upscaled; shrunk when a tall popup would leave the card.
    scale = min(1.0, (CARD_SIZE[1] - POPUP_TOP - POPUP_BOTTOM) / popup.height)
    date, _, time = clock.rpartition(' ')
    html = (HERE / 'card.html').read_text()
    for token, value in {
        'HERE': HERE.as_uri(),
        'ICONS': (ROOT / 'icons').as_uri(),
        'POPUP': Path(popup_path).resolve().as_uri(),
        'POPUP_W': str(popup.width),
        'POPUP_H': str(popup.height),
        'POPUP_SCALE': f'{scale:.4f}',
        'CLOCK_DATE': date.strip() or clock,
        'CLOCK_TIME': time if date.strip() else '',
        'PILL_TEXT': pill,
        'PILL_COLOR': pill_color,
        'PILL_ICON_COLOR': brand_color('anthropic'),
        # Inline: Chrome loads a mask image only under CORS, which file:// fails.
        'PILL_ICON': 'data:image/svg+xml;base64,' + base64.b64encode((ROOT / 'icons' / 'anthropic-symbolic.svg').read_bytes()).decode(),
        'MOOD': mood(pill),
    }.items():
        html = html.replace('{{' + token + '}}', value)
    with tempfile.TemporaryDirectory() as tmp:
        page = Path(tmp) / 'card.html'
        shot = Path(tmp) / 'card.png'
        page.write_text(html)
        # Its own profile, so cards can render side by side.
        subprocess.run([
            chrome(), '--headless=new', '--disable-gpu', '--hide-scrollbars',
            f'--user-data-dir={Path(tmp) / "profile"}',
            '--force-device-scale-factor=1', f'--window-size={CARD_SIZE[0]},{CARD_SIZE[1]}',
            f'--screenshot={shot}', page.as_uri(),
        ], check=True, capture_output=True)
        im = Image.open(shot).convert('RGB')
    assert im.size == CARD_SIZE, im.size
    return im


def window(shot, radius, out):
    win = Image.open(shot).convert('RGBA')
    mask = Image.new('L', win.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, win.width - 1, win.height - 1), radius, fill=255)
    win.putalpha(mask)
    size = (win.width + 2 * SHADOW_PAD, win.height + 2 * SHADOW_PAD)
    ox, oy = SHADOW_PAD, SHADOW_PAD - 1
    shadow = Image.new('L', size, 0)
    ImageDraw.Draw(shadow).rounded_rectangle(
        (ox, oy + 2, ox + win.width - 1, oy + win.height + 1), radius, fill=SHADOW_ALPHA)
    im = Image.new('RGBA', size, (0, 0, 0, 0))
    im.putalpha(shadow.filter(ImageFilter.GaussianBlur(SHADOW_BLUR)))
    im.alpha_composite(win, (ox, oy))
    im.quantize(256, method=Image.Quantize.FASTOCTREE).save(out, optimize=True)


def animation(args, out):
    frames_dir = Path(args.frames)
    rows = [line.split('\t') for line in (frames_dir / 'frames.tsv').read_text().splitlines()]
    with ThreadPoolExecutor(max_workers=min(8, os.cpu_count() or 1)) as pool:
        frames = list(pool.map(lambda row: card(frames_dir / row[0], args.clock, row[1], row[2]), rows))
    if len(frames) < 2:
        raise SystemExit('build.py: an animation needs two frames or more')
    durations = [FIRST_MS] + [STEP_MS] * (len(frames) - 2) + [LAST_MS]
    frames[0].save(out, save_all=True, append_images=frames[1:], duration=durations,
                   loop=0, quality=WEBP_QUALITY, method=6)


def background(src):
    im = Image.open(src).convert('RGB')
    im = im.resize((BG_WIDTH, round(im.height * BG_WIDTH / im.width)), Image.Resampling.LANCZOS)
    im.filter(ImageFilter.GaussianBlur(BG_BLUR)).save(HERE / 'bg.png', optimize=True)
    print(HERE / 'bg.png', im.size)


def main():
    p = argparse.ArgumentParser(description=__doc__.replace('%', '%%'), formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--background', help='a wallpaper to rebuild bg.png from, then exit')
    p.add_argument('--popup')
    p.add_argument('--prefs')
    p.add_argument('--widget', help='a shot of the desktop widget, for widget.png')
    p.add_argument('--clock', help='the panel clock, e.g. "Nov 25 11:07"')
    p.add_argument('--pill', help='the panel label, e.g. "90%% · 1h 53m"')
    p.add_argument('--pill-color', default='#2ec27e')
    p.add_argument('--frames', help='a dir of animation frames, for popup.webp')
    p.add_argument('--out', default=str(ROOT / 'screenshots'))
    args = p.parse_args()
    if args.background:
        background(args.background)
        return
    if not (args.popup and args.prefs and args.clock and args.pill):
        p.error('--popup, --prefs, --clock and --pill are required')
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    card(args.popup, args.clock, args.pill, args.pill_color).save(out / 'popup.png', optimize=True)
    window(args.prefs, WINDOW_RADIUS, out / 'preferences.png')
    names = ['popup.png', 'preferences.png']
    if args.widget:
        window(args.widget, WIDGET_RADIUS, out / 'widget.png')
        names.append('widget.png')
    if args.frames:
        animation(args, out / 'popup.webp')
        names.append('popup.webp')
    for name in names:
        im = Image.open(out / name)
        print(out / name, im.size, im.mode, getattr(im, "n_frames", 1), "frames", round((out / name).stat().st_size / 1024), "KB")


if __name__ == '__main__':
    main()
