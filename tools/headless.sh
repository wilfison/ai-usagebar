#!/usr/bin/env bash
#
# A throwaway headless GNOME Shell for checking the extension live without a
# screen and without touching the real session: its own HOME, dconf, cache and
# D-Bus session bus, a virtual 1920x1080 monitor, and this checkout linked in
# as the extension. A helper extension turns on unsafe mode so Eval works.
#
#   start [--lang LL] [--fake-pct N] [--fake-pct-KIND N]... [--fake-elapsed N] [--fake-trend]
#         [--fake-error ID[:stale],...] [--fake-delay MS] [--fake-incident SEVERITY]
#         [--fake-update VERSION[:fail]] [--dark] [--monitor WxH]... [--widget] [--extension UUID]... [--refresh-interval S] [--env NAME=VALUE]... [--keyring] [--first-run]
#                         launch it (rebuilds the state dir; LL e.g. pt_BR; KIND one of
#                         session weekly monthly sonnet scoped mcp code-review credits spend,
#                         e.g. --fake-pct-weekly 95; unset kinds take --fake-pct, else 0;
#                         --fake-elapsed: % of each fake window passed; --fake-trend:
#                         seed each fake window's trend line; --fake-update: answer
#                         the update check with VERSION and fake its install;
#                         --dark: dark style; --widget: the desktop widget on;
#                         --monitor: one more virtual monitor, right of the last;
#                         --extension: one more installed extension enabled, a copy of it
#                         when it is the user's (blur-my-shell@aunetx, ding@rastersoft.com);
#                         --env: one more variable in the shell's environment;
#                         --keyring: an unlocked gnome-keyring login collection;
#                         without it there is no default collection: no keyring;
#                         --first-run: as a new install, with no vendor turned on;
#                         without it Anthropic, OpenAI, Z.AI and OpenRouter are)
#   stop                  stop the shell and its prefs process
#   status                running or not, plus the JS error count
#   eval CODE             run JS in the shell; prints the value (JSON unless a string)
#   gsettings ARGS...     gsettings on the isolated dconf, extension schema included
#   set KEY VALUE | get KEY   one key of the extension schema (VALUE in GVariant
#                         text, e.g. true, 100, "'cn'", "['a','b']")
#   popup open|close      open or close the indicator's popup
#   refresh [ID]          fetch one vendor now (default: every polled one), as
#                         "Refresh all" does, so notifications can fire
#   notifications         the delivered notifications, "title | body" per line,
#                         then " | [Action, ...]" when it has buttons
#   notification-action TITLE LABEL
#                         press the button LABEL of the notification whose title
#                         starts with TITLE
#   update-check          turn update-check-enabled on (start turns it off) and
#                         run the update check now, without waiting for the poll
#   reload                disable and enable the extension, waiting for both and
#                         keeping its dconf (stop + start rebuilds the state dir)
#   probe                 the indicator's and the desktop widget's state as JSON
#   click X Y | tap X Y | scroll X Y up|down | move X Y
#   keys KEY...           press and release in order, e.g. keys Super_L u
#   prefs [--page ID]     (re)open the preferences window, fresh translations,
#                         on page ID (panel, popup, anthropic...)
#   shot NAME [X Y W H]   screenshot into tmp/screenshots/NAME.png
#   shot-popup NAME       screenshot of the open popup, cropped to its border
#   shot-widget NAME      screenshot of the desktop widget's card
#   shot-window NAME      screenshot of the first window (the preferences), frame only
#   log [PATTERN]         the shell log, or its lines matching PATTERN
#   keyring status|get KEY|set KEY VALUE|clear KEY|lock
#                         the session's keyring (tools/keyring.js), never prompting
#
# The state dir is $AI_USAGEBAR_HEADLESS_DIR (default /tmp/ai-usagebar-headless).

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
UUID="ai-usagebar@wilfison"
SCHEMA="org.gnome.shell.extensions.ai-usagebar"
STATE="${AI_USAGEBAR_HEADLESS_DIR:-/tmp/ai-usagebar-headless}"
HOME_DIR="$STATE/home"
DISPLAY_NAME="ai-usagebar-headless"
HELPER="ai-usagebar-headless-helper@local"
IND="Main.panel.statusArea['$UUID']"
EXT="Main.extensionManager.lookup('$UUID').stateObj"
# The application windows: an icon extension covers the desktop with one of its own.
WINDOWS="global.get_window_actors().filter(a => a.meta_window.get_window_type() !== imports.gi.Meta.WindowType.DESKTOP)"
# Mirrors FAKE_PCT_KINDS in lib/debug.js, hyphenated.
FAKE_PCT_KINDS="session weekly monthly sonnet scoped mcp code-review credits spend"

die() {
    echo "headless: $*" >&2
    exit 1
}

bus() {
    [ -s "$STATE/bus" ] || die "not running (run: $0 start)"
    cat "$STATE/bus"
}

# gcall DEST PATH METHOD ARGS...: a D-Bus call on the isolated session bus.
gcall() {
    local dest="$1" path="$2" method="$3" address
    shift 3
    address="$(bus)"
    DBUS_SESSION_BUS_ADDRESS="$address" gdbus call --session --dest "$dest" --object-path "$path" --method "$method" "$@"
}

# Pids of this instance's processes, matched by environment so nothing from the
# real session is ever touched.
own_pids() {
    local var="$1" value="$2" pid
    for pid in $(pgrep -u "$(id -u)" -f "$3" || true); do
        if tr '\0' '\n' <"/proc/$pid/environ" 2>/dev/null | grep -qx "${var}=${value}"; then
            echo "$pid"
        fi
    done
}

running() {
    [ -n "$(own_pids HOME "$HOME_DIR" 'gnome-shell --headless')" ]
}

# Run JS in the shell and print the result. Eval is the point of this test
# harness (the helper extension enables it only inside this throwaway session).
# The code travels through a file because gdbus unescapes \n and \" in its
# arguments, and the value comes back through a file because gdbus prints
# GVariant escapes. A thrown error goes to stderr, so a caller that drops the
# value still shows it.
js() {
    local in="$STATE/eval.js" out="$STATE/eval.out" reply
    printf '%s' "$1" >"$in"
    rm -f "$out"
    reply="$(gcall org.gnome.Shell /org/gnome/Shell org.gnome.Shell.Eval \
        "(() => { const GLib = imports.gi.GLib; let text;
            try {
                const r = eval(new TextDecoder().decode(GLib.file_get_contents('$in')[1]));
                text = r === undefined ? '' : typeof r === 'string' ? r : JSON.stringify(r);
            } catch (e) {
                text = ['ERROR: ' + e, e.stack ?? ''].join(String.fromCharCode(10));
            }
            GLib.file_set_contents('$out', text);
            return true; })()" 2>&1)" || die "eval failed: $reply"
    [ -f "$out" ] || die "eval refused: $reply (unsafe mode off?)"
    if grep -q '^ERROR: ' "$out"; then
        cat "$out" >&2
        echo >&2
        return 1
    fi
    cat "$out"
    echo
}

# wait_for CODE MESSAGE: poll until the JS expression CODE is true, or die with
# MESSAGE after 10s.
wait_for() {
    local tries=0
    until [ "$( (js "String(Boolean($1))") 2>/dev/null)" = "true" ]; do
        tries=$((tries + 1))
        [ $tries -le 20 ] || die "$2"
        sleep 0.5
    done
}

# Virtual input devices, created once per shell and reused.
INPUT_PRELUDE='const Clutter = imports.gi.Clutter; const GLib = imports.gi.GLib;
globalThis.__aiubInput ??= (() => {
    // Clutter.get_default_backend() is gone in GNOME 51.
    const backend = global.stage.context?.get_backend() ?? Clutter.get_default_backend();
    const seat = backend.get_default_seat();
    const make = type => seat.create_virtual_device(type);
    return {
        pointer: make(Clutter.InputDeviceType.POINTER_DEVICE),
        keyboard: make(Clutter.InputDeviceType.KEYBOARD_DEVICE),
        touch: make(Clutter.InputDeviceType.TOUCHSCREEN_DEVICE),
        now: () => GLib.get_monotonic_time(),
    };
})();
const I = globalThis.__aiubInput;'

PROBE='(() => {
    const i = '"$IND"';
    if (!i)
        return {loaded: false};
    const w = '"$EXT"'._widget;
    const geometry = actor => {
        const [x, y] = actor.get_transformed_position();
        const [width, height] = actor.get_transformed_size();
        return [x, y, width, height].map(Math.round);
    };
    return {
        loaded: true,
        active: i._controller.activeId,
        poll: i._controller.pollIds,
        menuOpen: i.menu.isOpen,
        expanded: [...i._cards.entries()].filter(([, card]) => card.item.menu.isOpen).map(([id]) => id),
        button: geometry(i),
        segments: [...i._segments.entries()].map(([id, {box, label}]) => ({id, text: label.text, style: label.get_style(), geometry: geometry(box)})),
        results: Object.fromEntries(i._controller._vendors._poller.entries().map(([id, r]) => [id, r.ok ? (r.stale ? "stale" : "ok") : r.kind])),
        views: i._controller._views.size,
        widget: w && widgetState(w, geometry),
    };
    function buttonsOf(actor) {
        return actor.get_children().flatMap(a => a.has_style_class_name?.("aiusagebar-action-button") ? [a] : buttonsOf(a));
    }
    function widgetState(widget, geometry) {
        const {container} = widget._place;
        return {
            container: geometry(container),
            card: geometry(widget._card),
            children: container.get_children().map(a => ({name: a.name ?? a.style_class, geometry: geometry(a)})),
            index: global.window_group.get_children().indexOf(container),
            siblings: global.window_group.get_children().map(a => a === container ? "widget" : a.meta_window?.get_title() ?? a.constructor.name),
            variant: widget._scheme.isDark ? "dark" : "light",
            tab: widget._tab,
            workArea: (r => [r.x, r.y, r.width, r.height])(Main.layoutManager.getWorkAreaForMonitor(Main.layoutManager.primaryIndex)),
            scroll: widget._scroll && (a => ({geometry: geometry(widget._scroll.actor), value: a.value, page: a.page_size, upper: a.upper}))(widget._scroll.actor.vadjustment),
            tabs: Object.fromEntries([...widget._tabs?.buttons ?? []].map(([id, b]) => [id, geometry(b)])),
            buttons: buttonsOf(widget._card).map(b => ({name: b.accessible_name, geometry: geometry(b), reactive: b.reactive})),
            sections: [...widget._sections].map(([id, s]) => ({id, plan: s.plan.text, rows: s.rows.map(r => r.kind), text: s.rows.map(r => r.text ?? r.status ?? r.title ?? r.label)})),
        };
    }
})()'

start() {
    local lang="" dark="" widget="" refresh="" keyring="" seed_vendors=1 kind
    # The shell's extra environment, in the order given.
    local -a envs=() extensions=() monitors=(--virtual-monitor 1920x1080)
    while [ $# -gt 0 ]; do
        case "$1" in
        --lang) lang="$2"; shift 2 ;;
        --fake-pct) envs+=("AI_USAGEBAR_FAKE_PCT=$2"); shift 2 ;;
        --fake-elapsed) envs+=("AI_USAGEBAR_FAKE_ELAPSED=$2"); shift 2 ;;
        --fake-trend) envs+=("AI_USAGEBAR_FAKE_TREND=1"); shift ;;
        --dark) dark=1; shift ;;
        --widget) widget=1; shift ;;
        --monitor)
            [[ "$2" =~ ^[0-9]+x[0-9]+$ ]] || die "--monitor needs WxH"
            monitors+=(--virtual-monitor "$2"); shift 2 ;;
        --extension)
            [[ "$2" =~ ^[A-Za-z0-9._@-]+$ ]] || die "not an extension uuid: $2"
            extensions+=("$2"); shift 2 ;;
        --keyring) keyring=1; shift ;;
        --first-run) seed_vendors=""; shift ;;
        --refresh-interval) refresh="$2"; shift 2 ;;
        --fake-pct-*)
            kind="${1#--fake-pct-}"
            [[ " $FAKE_PCT_KINDS " == *" $kind "* ]] || die "unknown fake pct kind: $kind (one of: $FAKE_PCT_KINDS)"
            [ $# -ge 2 ] || die "$1 needs a value"
            kind="${kind//-/_}"
            envs+=("AI_USAGEBAR_FAKE_PCT_${kind^^}=$2")
            shift 2 ;;
        --fake-error) envs+=("AI_USAGEBAR_FAKE_ERROR=$2"); shift 2 ;;
        --fake-delay) envs+=("AI_USAGEBAR_FAKE_DELAY_MS=$2"); shift 2 ;;
        --fake-incident) envs+=("AI_USAGEBAR_FAKE_INCIDENT=$2"); shift 2 ;;
        --fake-update) envs+=("AI_USAGEBAR_FAKE_UPDATE=$2"); shift 2 ;;
        --env)
            [[ "$2" == [A-Za-z_]*=* ]] || die "--env needs NAME=VALUE"
            envs+=("$2"); shift 2 ;;
        *) die "unknown option: $1" ;;
        esac
    done
    running && die "already running (run: $0 stop)"

    rm -rf "$STATE"
    mkdir -p "$HOME_DIR/.local/share/gnome-shell/extensions/$HELPER" "$STATE/run"
    chmod 700 "$STATE/run"
    ln -s "$ROOT" "$HOME_DIR/.local/share/gnome-shell/extensions/$UUID"
    # The helper loads wherever the extension does.
    local versions
    versions="$(python3 -c 'import json, sys; print(json.dumps(json.load(open(sys.argv[1]))["shell-version"]))' "$ROOT/metadata.json")"
    cat >"$HOME_DIR/.local/share/gnome-shell/extensions/$HELPER/metadata.json" <<EOF
{"uuid": "$HELPER", "name": "ai-usagebar headless helper", "description": "Turns on unsafe mode for Eval; test sessions only.", "shell-version": $versions}
EOF
    cat >"$HOME_DIR/.local/share/gnome-shell/extensions/$HELPER/extension.js" <<'EOF'
export default class {
    enable() {
        global.context.unsafe_mode = true;
    }

    disable() {}
}
EOF
    glib-compile-schemas "$ROOT/schemas"

    local uuid enabled="'$HELPER', '$UUID'"
    for uuid in ${extensions[@]+"${extensions[@]}"}; do
        # Copied, never linked: this shell must not write into the real install.
        if [ -d "$HOME/.local/share/gnome-shell/extensions/$uuid" ]; then
            cp -rL "$HOME/.local/share/gnome-shell/extensions/$uuid" "$HOME_DIR/.local/share/gnome-shell/extensions/"
        elif [ ! -d "/usr/share/gnome-shell/extensions/$uuid" ]; then
            die "extension not installed: $uuid"
        fi
        enabled+=", '$uuid'"
    done
    if [[ " ${extensions[*]-} " == *" ding@rastersoft.com "* ]]; then
        # DING opens no window without a desktop folder.
        mkdir -p "$HOME_DIR/Desktop"
        echo "ai-usagebar headless" >"$HOME_DIR/Desktop/note.txt"
    fi

    local locale="en_US.UTF-8" languages="${lang:-en_US}" carrier=""
    if [ -n "$lang" ]; then
        # Not grep -q: an early exit would SIGPIPE locale(1) and fail the pipeline.
        if locale -a | grep -ix "${lang}.utf8" >/dev/null; then
            locale="${lang}.UTF-8"
        else
            # Another installed locale carries the catalog: gettext honours
            # LANGUAGE under any real locale, and GLib only translates an
            # extension when gnome-shell itself is translated, hence the
            # carrier as second language. Dates and numbers follow the carrier.
            carrier="$(locale -a | grep -i '\.utf8$' | grep -vix 'C\.utf8' | head -n1 | sed 's/\.utf8$//' || true)"
            [ -n "$carrier" ] || die "locale ${lang}.UTF-8 is not installed, and no other UTF-8 locale can carry it (locale -a)"
            locale="${carrier}.UTF-8"
            languages="${lang}:${carrier}"
            echo "headless: locale ${lang}.UTF-8 is not installed; strings in ${lang}, the rest in ${carrier}" >&2
        fi
        (cd "$ROOT" && ./tools/i18n.sh compile-locale >/dev/null)
    fi

    cat >"$STATE/session.sh" <<EOF
#!/usr/bin/env bash
# Inside dbus-run-session: seed the isolated dconf, then exec the shell.
echo "\$DBUS_SESSION_BUS_ADDRESS" >"$STATE/bus"
gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.shell enabled-extensions "[$enabled]"
gsettings set org.gnome.shell welcome-dialog-last-shown-version '999'
gsettings --schemadir "$ROOT/schemas" set $SCHEMA update-check-enabled false
gsettings --schemadir "$ROOT/schemas" set $SCHEMA notify-enabled false
${seed_vendors:+for id in anthropic openai zai openrouter; do gsettings --schemadir "$ROOT/schemas" set $SCHEMA "\$id-enabled" true; done}
${dark:+gsettings set org.gnome.desktop.interface color-scheme prefer-dark}
${widget:+gsettings --schemadir "$ROOT/schemas" set $SCHEMA desktop-widget true}
${refresh:+gsettings --schemadir "$ROOT/schemas" set $SCHEMA refresh-interval $refresh}
# A non-empty password: with an empty one no login collection is made.
${keyring:+printf headless | gnome-keyring-daemon --unlock --components=secrets >/dev/null 2>&1}
exec gnome-shell --headless ${monitors[*]} --wayland-display $DISPLAY_NAME --no-x11
EOF
    chmod +x "$STATE/session.sh"

    setsid env -i PATH=/usr/bin:/bin \
        HOME="$HOME_DIR" XDG_CONFIG_HOME="$HOME_DIR/.config" XDG_DATA_HOME="$HOME_DIR/.local/share" \
        XDG_CACHE_HOME="$HOME_DIR/.cache" XDG_RUNTIME_DIR="$STATE/run" \
        LANG="$locale" LANGUAGE="$languages" \
        ${envs[@]+"${envs[@]}"} \
        dbus-run-session -- "$STATE/session.sh" >"$STATE/shell.log" 2>&1 </dev/null &

    # Probes run in a subshell: js dies while the shell is not on the bus yet,
    # and that must end the probe, not the script.
    local tries=0
    until [ -s "$STATE/bus" ] && (js '1') >/dev/null 2>&1; do
        tries=$((tries + 1))
        [ $tries -le 60 ] || die "the shell did not answer within 60s (see $STATE/shell.log)"
        running || [ $tries -lt 5 ] || die "the shell exited (see $STATE/shell.log)"
        sleep 1
    done
    wait_for "$IND" "the extension did not load (see: $0 log 'JS ERROR|$UUID')"
    # A fresh virtual device drops its first events, so they are spent here on a
    # harmless move rather than on the caller's first click.
    js "$INPUT_PRELUDE I.pointer.notify_absolute_motion(I.now(), 960, 700);" >/dev/null
    # A session starts in the overview; leave it so shots show the desktop.
    js 'Main.overview.hide();' >/dev/null
    sleep 0.5
    echo "headless: running (locale $locale${envs[*]:+, ${envs[*]}}); state in $STATE"
}

stop() {
    local pids
    pids="$(own_pids WAYLAND_DISPLAY "$DISPLAY_NAME" 'org.gnome.Shell.Extensions') $(own_pids HOME "$HOME_DIR" 'gnome-shell --headless')"
    if [ -z "${pids// /}" ]; then
        echo "headless: not running"
    else
        # shellcheck disable=SC2086  # one pid per word.
        kill $pids 2>/dev/null || true
        for _ in $(seq 20); do
            running || break
            sleep 0.25
        done
        echo "headless: stopped"
    fi
    rm -f "$STATE/bus"
}

# shot_rect NAME CODE: a shot of the "x y w h" rectangle CODE evaluates to.
shot_rect() {
    local geometry
    geometry="$(js "$2")" || exit 1
    # shellcheck disable=SC2086  # four numbers.
    "$0" shot "$1" $geometry
}

cmd="${1:-}"
[ $# -gt 0 ] && shift
case "$cmd" in
start) start "$@" ;;
stop) stop ;;
status)
    if running; then
        echo "headless: running; JS errors in log: $(grep -c 'JS ERROR' "$STATE/shell.log" || true)"
    else
        echo "headless: not running"
    fi
    ;;
eval) js "${1:?usage: $0 eval CODE}" ;;
gsettings)
    DBUS_SESSION_BUS_ADDRESS="$(bus)" HOME="$HOME_DIR" XDG_CONFIG_HOME="$HOME_DIR/.config" \
        gsettings --schemadir "$ROOT/schemas" "$@"
    ;;
probe) js "$PROBE" ;;
set)
    "$0" gsettings set "$SCHEMA" "${1:?usage: $0 set KEY VALUE}" "${2:?usage: $0 set KEY VALUE}"
    ;;
get) "$0" gsettings get "$SCHEMA" "${1:?usage: $0 get KEY}" ;;
popup)
    case "${1:-}" in
    open | close) js "$IND.menu.$1();" >/dev/null ;;
    *) die "usage: $0 popup open|close" ;;
    esac
    ;;
refresh)
    ids='null'
    if [ -n "${1:-}" ]; then
        [[ "$1" =~ ^[a-z]+$ ]] || die "usage: $0 refresh [ID]"
        ids="[\"$1\"]"
    fi
    js 'const i = '"$IND"';
        const ids = '"$ids"' ?? i._controller.pollIds;
        ids.forEach(id => i._controller.refresh(id, {all: true}).catch(logError));
        ids.join(" ")'
    ;;
notifications)
    js 'Main.messageTray.getSources().flatMap(s => s.notifications.map(n =>
        `${n.title} | ${n.body}${n.actions.length ? ` | [${n.actions.map(a => a.label).join(", ")}]` : ""}`)).join("\n")'
    ;;
notification-action)
    [ $# -eq 2 ] || die "usage: $0 notification-action TITLE LABEL"
    # JSON-quoted, so any title or label reaches the shell as a plain string.
    args="$(python3 -c 'import json, sys; print(json.dumps(sys.argv[1:]))' "$1" "$2")"
    reply="$(js 'const [title, label] = '"$args"';
        const n = Main.messageTray.getSources().flatMap(s => s.notifications).find(x => x.title.startsWith(title));
        const action = n?.actions.find(a => a.label === label);
        if (action)
            action.activate();
        !n ? "no notification titled " + title : !action ? "no action " + label + " on " + n.title : "activated"')"
    [ "$reply" = activated ] || die "$reply"
    echo "$reply"
    ;;
update-check)
    "$0" set update-check-enabled true
    js "$IND.onUpdateDue()" >/dev/null
    echo "update check started"
    ;;
reload)
    # Both calls only write settings the shell reads later: enabled again before
    # it has disabled the extension, nothing changes and nothing is rebuilt.
    js "Main.extensionManager.disableExtension('$UUID')" >/dev/null
    wait_for "!$IND" "the extension was not disabled within 10s (see: $0 log 'JS ERROR|$UUID')"
    js "Main.extensionManager.enableExtension('$UUID')" >/dev/null
    # 1 is ExtensionState.ACTIVE: an enable() that throws can leave the button behind.
    wait_for "$IND && Main.extensionManager.lookup('$UUID').state === 1" \
        "the extension was not enabled again within 10s (see: $0 log 'JS ERROR|$UUID')"
    echo "reloaded"
    ;;
move) js "$INPUT_PRELUDE I.pointer.notify_absolute_motion(I.now(), ${1:?x}, ${2:?y});" >/dev/null ;;
click)
    js "$INPUT_PRELUDE I.pointer.notify_absolute_motion(I.now(), ${1:?x}, ${2:?y});
        I.pointer.notify_button(I.now(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
        I.pointer.notify_button(I.now(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);" >/dev/null
    ;;
tap)
    js "$INPUT_PRELUDE I.touch.notify_touch_down(I.now(), 0, ${1:?x}, ${2:?y}); I.touch.notify_touch_up(I.now(), 0);" >/dev/null
    ;;
scroll)
    case "${3:-}" in
    up) dir=UP ;;
    down) dir=DOWN ;;
    *) die "usage: $0 scroll X Y up|down" ;;
    esac
    js "$INPUT_PRELUDE I.pointer.notify_absolute_motion(I.now(), $1, $2);
        I.pointer.notify_discrete_scroll(I.now(), Clutter.ScrollDirection.$dir, Clutter.ScrollSource.WHEEL);" >/dev/null
    ;;
keys)
    [ $# -gt 0 ] || die "usage: $0 keys KEY... (Clutter names without KEY_, e.g. Super_L u)"
    list="$(printf "'%s'," "$@")"
    js "$INPUT_PRELUDE const keys = [${list%,}].map(k => Clutter['KEY_' + k]);
        if (keys.some(k => k === undefined)) throw new Error('unknown key name');
        for (const k of keys) I.keyboard.notify_keyval(I.now(), k, Clutter.KeyState.PRESSED);
        for (const k of [...keys].reverse()) I.keyboard.notify_keyval(I.now(), k, Clutter.KeyState.RELEASED);" >/dev/null
    ;;
prefs)
    page=""
    if [ "${1:-}" = "--page" ]; then
        page="${2:?usage: $0 prefs [--page ID]}"
    fi
    # An open popup would cover the window in a shot.
    js "$IND?.menu.close();" >/dev/null 2>&1 || true
    # The prefs service is D-Bus activated, so the page travels in the
    # activation environment of its next (fresh) process.
    gcall org.freedesktop.DBus /org/freedesktop/DBus org.freedesktop.DBus.UpdateActivationEnvironment \
        "{'AI_USAGEBAR_PREFS_PAGE': '$page'}" >/dev/null
    # The prefs service outlives its window and keeps the .mo it loaded, so a
    # fresh process is the only way to see new translations.
    for pid in $(own_pids WAYLAND_DISPLAY "$DISPLAY_NAME" 'org.gnome.Shell.Extensions'); do
        kill "$pid" 2>/dev/null || true
        for _ in $(seq 20); do
            kill -0 "$pid" 2>/dev/null || break
            sleep 0.1
        done
    done
    # Until the service is activated gdbus cannot introspect the signature, so
    # the dict is typed explicitly and the call retried.
    for _ in 1 2 3 4 5; do
        if gcall org.gnome.Shell.Extensions /org/gnome/Shell/Extensions org.gnome.Shell.Extensions.OpenExtensionPrefs \
            "$UUID" '' '@a{sv} {}' >/dev/null 2>&1; then
            for _ in $(seq 30); do
                [ "$(js "$WINDOWS.length")" = 0 ] || break
                sleep 0.1
            done
            # The first paint.
            sleep 0.5
            js "$WINDOWS"'.map(a => { const r = a.meta_window.get_frame_rect(); return {title: a.meta_window.get_title(), geometry: [r.x, r.y, r.width, r.height]}; })'
            exit 0
        fi
        sleep 1
    done
    die "could not open the preferences"
    ;;
shot)
    name="${1:?usage: $0 shot NAME [X Y W H]}"
    mkdir -p "$ROOT/tmp/screenshots"
    file="$ROOT/tmp/screenshots/${name}.png"
    gcall org.gnome.Shell.Screenshot /org/gnome/Shell/Screenshot org.gnome.Shell.Screenshot.ScreenshotArea \
        "${2:-0}" "${3:-0}" "${4:-1920}" "${5:-1080}" false "$file" >/dev/null
    echo "$file"
    ;;
shot-popup)
    shot_rect "${1:?usage: $0 shot-popup NAME}" 'const i = '"$IND"';
        if (!i?.menu.isOpen)
            throw new Error("the popup is not open");
        const b = i.menu.box;
        const [x, y] = b.get_transformed_position();
        const [w, h] = b.get_transformed_size();
        [x, y, w, h].map(Math.round).join(" ")'
    ;;
shot-widget)
    shot_rect "${1:?usage: $0 shot-widget NAME}" 'const w = '"$EXT"'._widget;
        if (!w)
            throw new Error("the desktop widget is off");
        const [x, y] = w._card.get_transformed_position();
        const [width, height] = w._card.get_transformed_size();
        [x, y, width, height].map(Math.round).join(" ")'
    ;;
shot-window)
    shot_rect "${1:?usage: $0 shot-window NAME}" 'const a = '"$WINDOWS"'[0];
        if (!a)
            throw new Error("no window open");
        const r = a.meta_window.get_frame_rect();
        [r.x, r.y, r.width, r.height].join(" ")'
    ;;
keyring)
    running || die "not running"
    DBUS_SESSION_BUS_ADDRESS="$(bus)" HOME="$HOME_DIR" XDG_RUNTIME_DIR="$STATE/run" \
        gjs -m "$ROOT/tools/keyring.js" "$@"
    ;;
log)
    if [ -n "${1:-}" ]; then
        grep -E "$1" "$STATE/shell.log" || true
    else
        cat "$STATE/shell.log"
    fi
    ;;
*)
    sed -n "3,$(grep -n '^# The state dir' "$0" | cut -d: -f1)p" "$0" | sed 's/^# \{0,1\}//'
    [ -z "$cmd" ] || exit 2
    ;;
esac
