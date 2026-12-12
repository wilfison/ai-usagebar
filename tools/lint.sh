#!/usr/bin/env bash
#
# File-hygiene checks for the JS sources:
#   1. Trailing newline at EOF
#   2. No legacy `imports.*` usage
#   3. No SPDX-License-Identifier headers (dropped in 6ed078b)
#   4. No St.BoxLayout `vertical` property (removed in GNOME 51)
#   5. No em dash (U+2014) in any tracked text file (code, catalogs, docs)

set -u

fail=0

scan_dirs=(lib prefs tests tools ui)
root_files=()
for f in extension.js prefs.js; do
    [ -f "$f" ] && root_files+=("$f")
done

# One grep for every file: -z reads a file as one record, -L lists those not
# ending in a newline. Empty files pass.
unterminated=$(find "${scan_dirs[@]}" "${root_files[@]}" -name '*.js' -size +0 -print0 2>/dev/null | xargs -0 grep -LzP '\n\z' | sort)
if [ -n "$unterminated" ]; then
    echo "$unterminated" | sed 's/^/NO TRAILING NEWLINE: /'
    fail=1
fi

if grep -RnE --include='*.js' '(^|[^a-zA-Z_.])imports\.' "${scan_dirs[@]}" "${root_files[@]}" 2>/dev/null; then
    echo "FOUND LEGACY imports.* USAGE (see above)"
    fail=1
fi

if grep -RnE --include='*.js' 'SPDX-License-Identifier' "${scan_dirs[@]}" "${root_files[@]}" 2>/dev/null; then
    echo "FOUND SPDX HEADER (see above)"
    fail=1
fi

if grep -RnE --include='*.js' '\bvertical:' ui prefs "${root_files[@]}" 2>/dev/null; then
    echo "FOUND 'vertical:' (removed from St.BoxLayout in GNOME 51; set layout_manager.orientation)"
    fail=1
fi

# Binary files (images) are skipped by grep -I.
if git ls-files -z | xargs -0 grep -nIP '\x{2014}' 2>/dev/null; then
    echo "FOUND EM DASH U+2014 (see above): use a colon, comma or parentheses"
    fail=1
fi

if [ "$fail" -eq 0 ]; then
    echo "lint: OK"
fi

exit $fail
