#!/usr/bin/env bash
#
# Regenerates screenshots/ from the headless shell (tools/headless.sh) with
# fake data, then build.py: popup.png (the static card, also the Open Graph
# cover), popup.webp (the card animated as usage rises, for the README),
# preferences.png and widget.png (the desktop widget).
#
#   tools/screenshots/capture.sh     (or: make screenshots SESSION=90 WEEKLY=75)
#
# SESSION, WEEKLY, SCOPED: fake usage per window kind (default 90, 75, 45);
# ELAPSED: how much of each window has passed (default 62); FRAMES: animation
# frames (default 18, the last at those values). Stops a running
# headless shell first. Needs jq, Pillow and Chrome (see build.py).

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
H="$ROOT/tools/headless.sh"
SHOTS="$ROOT/tmp/screenshots"
SESSION="${SESSION:-90}"
WEEKLY="${WEEKLY:-75}"
SCOPED="${SCOPED:-45}"

"$H" stop >/dev/null
trap '"$H" stop >/dev/null' EXIT
"$H" start --dark --refresh-interval 86400 --fake-trend \
    --fake-pct "$SCOPED" --fake-pct-session "$SESSION" \
    --fake-pct-weekly "$WEEKLY" --fake-pct-scoped "$SCOPED" \
    --fake-elapsed "${ELAPSED:-62}"
"$H" set show-pace-marker true
"$H" set usage-trend true
sleep 1
"$H" eval "$(cat "$ROOT/tools/screenshots/showcase.js")" >/dev/null

# Click the middle of the panel button, then wait for the popup to settle.
read -r bx by bw bh < <("$H" probe | jq -r '.button | map(tostring) | join(" ")')
"$H" click $((bx + bw / 2)) $((by + bh / 2))
sleep 1
"$H" move 1900 1060
sleep 0.5
"$H" shot-popup readme-popup >/dev/null

# The panel as it was in a shot, for the card's redrawn bar: label TAB colour.
panel() {
    "$H" probe | jq -r '[.segments[0].text, (.segments[0].style | capture("(?<c>#[0-9a-fA-F]{6})").c // "#2ec27e")] | @tsv'
}
clock="$("$H" eval 'Main.panel.statusArea.dateMenu._clockDisplay.text.replace(/\s+/g, " ").trim()')"
IFS=$'\t' read -r pill color < <(panel)

# Usage rising linearly from under a tenth of each target to the target.
FRAMES_DIR="$SHOTS/readme-frames"
rm -rf "$FRAMES_DIR"
mkdir -p "$FRAMES_DIR"
n="${FRAMES:-18}"
[ "$n" -ge 2 ] || n=2
step() { echo $(( $1 * 8 / 100 + ($1 - $1 * 8 / 100) * k / (n - 1) )); }
for k in $(seq 0 $((n - 1))); do
    first=$([ "$k" -eq 0 ] && echo true || echo false)
    "$H" eval "globalThis.__aiubFrame = {session: $(step "$SESSION"), weekly: $(step "$WEEKLY"), scoped: $(step "$SCOPED"), first: $first}; $(cat "$ROOT/tools/screenshots/anim-frame.js")" >/dev/null
    sleep 0.3
    name="$(printf '%02d' "$k")"
    "$H" shot-popup "readme-frames/$name" >/dev/null
    printf '%s\t%s\n' "$name.png" "$(panel)" >>"$FRAMES_DIR/frames.tsv"
done

"$H" keys Escape
"$H" prefs --page popup >/dev/null
"$H" move 1900 1060
sleep 0.5
"$H" shot-window readme-prefs >/dev/null

"$H" set desktop-widget true
# Its other vendors are fetched as it appears.
sleep 1.5
"$H" shot-widget readme-widget >/dev/null

python3 "$ROOT/tools/screenshots/build.py" \
    --popup "$SHOTS/readme-popup.png" --prefs "$SHOTS/readme-prefs.png" \
    --widget "$SHOTS/readme-widget.png" \
    --clock "$clock" --pill "$pill" --pill-color "$color" --frames "$FRAMES_DIR"
rm -rf "$SHOTS/readme-popup.png" "$SHOTS/readme-prefs.png" "$SHOTS/readme-widget.png" "$FRAMES_DIR"
