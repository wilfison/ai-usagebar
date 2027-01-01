#!/usr/bin/env python3
"""Scaffold an API-key vendor: tools/new-vendor.py ID Label SHORT

Writes lib/vendors/ID/ (meta, adapter, main, parser, section, windows) from
tools/new-vendor/*.tmpl, a parser test, docs/vendors/ID.md, and wires the id
where a vendor is listed: lib/vendors.js (last: gschema enum order), the
registry, the gschema enum and keys, and the tests that pin the vendor list.
The descriptor (meta.js) gives readConfig() and the prefs page. The result
passes `make test`; the parser is a stub that throws, and every TODO left is
printed at the end.
"""
import datetime
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TMPL = ROOT / "tools" / "new-vendor"


def die(msg):
    sys.exit(f"new-vendor: {msg}")


def insert(path, anchor, text, before=True):
    """Insert `text` before (or after) the one occurrence of `anchor`."""
    p = ROOT / path
    s = p.read_text()
    if s.count(anchor) != 1:
        die(f"{path}: anchor {anchor!r} found {s.count(anchor)} times")
    s = s.replace(anchor, text + anchor if before else anchor + text)
    p.write_text(s)


def main():
    if len(sys.argv) != 4:
        die("usage: tools/new-vendor.py ID Label SHORT (e.g. acme 'Acme AI' acm)")
    vid, label, short = sys.argv[1:]
    if not re.fullmatch(r"[a-z][a-z0-9]*", vid):
        die("ID is lowercase letters and digits")
    if not re.fullmatch(r"[a-z]{2,4}", short):
        die("SHORT is 2 to 4 lowercase letters (the token prefix and badge)")
    if (ROOT / "lib/vendors" / vid).exists():
        die(f"lib/vendors/{vid} already exists")
    env = f"{vid.upper()}_API_KEY"
    now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    subst = {"__ID__": vid, "__LABEL__": label, "__SHORT__": short, "__ENV__": env, "__NOW__": now}

    def render(name):
        text = (TMPL / name).read_text()
        for k, v in subst.items():
            text = text.replace(k, v)
        return text

    out = ROOT / "lib/vendors" / vid
    out.mkdir()
    for part in ("meta", "adapter", "main", "parser", "section", "windows"):
        (out / f"{part}.js").write_text(render(f"{part}.js.tmpl"))
    tests = ROOT / "tests/lib/vendors" / vid
    tests.mkdir(parents=True, exist_ok=True)
    (tests / "parser.test.js").write_text(render("parser.test.js.tmpl"))
    (ROOT / "docs/vendors" / f"{vid}.md").write_text(render("doc.md.tmpl"))

    # lib/vendors.js: append last (gschema enum order).
    vend = (ROOT / "lib/vendors.js").read_text()
    last_meta = re.findall(r"^import \{META as \w+\} from '\./vendors/\w+/meta\.js';\n", vend, re.M)[-1]
    insert("lib/vendors.js", last_meta, f"import {{META as {vid}}} from './vendors/{vid}/meta.js';\n", before=False)
    insert("lib/vendors.js", "]);\n\nexport const VENDOR_IDS", f"    {vid},\n")
    reg = (ROOT / "lib/vendors/registry.js").read_text()
    last_import = re.findall(r"^import \{\w+\} from '\./\w+/adapter\.js';\n", reg, re.M)[-1]
    insert("lib/vendors/registry.js", last_import, f"import {{{vid}Adapter}} from './{vid}/adapter.js';\n", before=False)
    insert("lib/vendors/registry.js", "});\n\nexport function getAdapter", f"    {vid}: {vid}Adapter,\n")

    schema = "schemas/org.gnome.shell.extensions.ai-usagebar.gschema.xml"
    values = [int(v) for v in re.findall(r'<value nick="\w+" value="(\d+)"/>', (ROOT / schema).read_text())]
    insert(schema, "  </enum>", f'    <value nick="{vid}" value="{max(values) + 1}"/>\n')
    insert(schema, "  </schema>", f"""
    <key name="{vid}-enabled" type="b">
      <default>false</default>
      <summary>Enable {label}</summary>
      <description>Whether {label} is polled and shown. Off by default; requires an API key.</description>
    </key>

    <key name="{vid}-api-key-env" type="s">
      <default>'{env}'</default>
      <summary>{label} API key environment variable</summary>
      <description>Name of the environment variable holding the {label} API key (takes precedence over the inline key).</description>
    </key>

    <key name="{vid}-api-key" type="s">
      <default>''</default>
      <summary>{label} inline API key</summary>
      <description>Inline {label} API key used when the environment variable is unset. Empty means none.</description>
    </key>
""")

    # Both pinned lists (ids, then labels) end with "']" before "\n        ));".
    p = ROOT / "tests/lib/vendors.test.js"
    text, n = re.subn(r"'\]\n(        \)\);)", lambda m, it=iter([vid, label]): f"', '{next(it)}']\n{m.group(1)}", p.read_text())
    if n != 2:
        die(f"tests/lib/vendors.test.js: expected the two pinned lists, found {n}")
    p.write_text(text)
    insert("tests/lib/prefs-pages.test.js", "};\n\ndescribe('vendorPageSpec: coverage'",
           f"    {vid}: [['switch', '{vid}-enabled'], ['entry', '{vid}-api-key-env'], ['password', '{vid}-api-key']],\n")
    insert("docs/vendors/index.md", "\n# User-mapped", f"* [{label}]({vid}.md) - TODO one line.\n")

    print(f"""new-vendor: {vid} scaffolded. Left to do:
  - lib/vendors/{vid}/main.js: the real endpoint(s), headers and error text
  - lib/vendors/{vid}/parser.js: parseUsage() and own tokens; the cache is already bound
    to the key (keyTarget); add the region if the figures depend on it
  - lib/vendors/{vid}/windows.js: the real windows (rows, notifications, peak, tokens)
  - tests/lib/vendors/{vid}/: port the upstream payloads (parser, main, section), and
    describeKeyBoundCache() in main.test.js
  - lib/vendors/{vid}/meta.js: its other settings (config, prefs) next to their gschema keys, and
    its usage page (dashboardUrl), if it has one
  - icons/{vid}-symbolic.svg + icons/README.md row, then drop genericIcon in its meta.js
  - docs/vendors/{vid}.md, its line in docs/vendors/index.md, docs/features/label-placeholders.md,
    README.md providers table, docs/log.md
  - make pot && make update-po, translate, make i18n-check
  - grep -rn TODO lib/vendors/{vid} tests/lib/vendors/{vid} docs/vendors/{vid}.md""")


main()
