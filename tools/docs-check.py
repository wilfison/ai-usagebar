#!/usr/bin/env python3
"""Checks the docs/ knowledge bundle (OKF 0.2) the way
docs/development/knowledge-base.md describes it.

- every concept has frontmatter with type, title, description, tags,
  generated.by / generated.at and sources (each with id, title, resource);
- every footnote [^id] names a source of that file;
- every bundle link (/area/file.md) and relative .md link resolves;
- every concept is listed in its directory's index.md, and every listing
  points to a file;
- docs/log.md has each `## YYYY-MM-DD` heading once, newest first.

Exits 1 with one line per problem.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
problems = []


def bad(path, msg):
    problems.append(f"{path.relative_to(ROOT)}: {msg}")


def frontmatter(text):
    if not text.startswith("---\n"):
        return None
    end = text.find("\n---\n", 4)
    return None if end < 0 else text[4:end]


def check_concept(path, text):
    fm = frontmatter(text)
    if fm is None:
        bad(path, "no frontmatter")
        return
    for key in ("type", "title", "description", "tags", "generated", "sources"):
        if not re.search(rf"^{key}:", fm, re.M):
            bad(path, f"frontmatter lacks {key}")
    if not re.search(r"^generated:\n  by: \S.*\n  at: \d{4}-\d{2}-\d{2}T", fm, re.M):
        bad(path, "generated needs by: and an ISO at:")
    desc = re.search(r"^description: (.*)$", fm, re.M)
    if desc and ": " in desc.group(1) and not desc.group(1).startswith(('"', "'")):
        bad(path, "description contains ': ' and must be quoted")
    ids = set(re.findall(r"^  - id: (\S+)", fm, re.M))
    blocks = re.split(r"^  - id: ", fm.split("sources:", 1)[-1], flags=re.M)[1:]
    for block in blocks:
        for key in ("title", "resource"):
            if not re.search(rf"^    {key}: \S", block, re.M):
                bad(path, f"source {block.split()[0]} lacks {key}")
    body = text[len(fm) + 8:]
    for ref in sorted(set(re.findall(r"\[\^([^\]]+)\]", body))):
        if ref not in ids:
            bad(path, f"footnote [^{ref}] has no source")


def check_links(path, text):
    for target in re.findall(r"\]\(([^)\s]+)\)", text):
        if re.match(r"[a-z]+:", target) or target.startswith("#"):
            continue
        file = target.split("#", 1)[0]
        if not file:
            continue
        resolved = DOCS / file.lstrip("/") if file.startswith("/") else path.parent / file
        if file.endswith("/"):
            resolved = resolved / "index.md"
        if not resolved.exists():
            bad(path, f"broken link {target}")


def check_index(directory):
    index = directory / "index.md"
    if not index.exists():
        bad(directory, "no index.md")
        return
    text = index.read_text()
    listed = set(re.findall(r"^\* \[[^\]]+\]\(([^)/]+\.md)\)", text, re.M))
    for md in directory.glob("*.md"):
        if md.name not in ("index.md", "log.md") and md.name not in listed:
            bad(index, f"does not list {md.name}")


def check_log(path, text):
    dates = re.findall(r"^## (\d{4}-\d{2}-\d{2})$", text, re.M)
    if len(dates) != len(set(dates)):
        bad(path, "a date heading appears more than once")
    if dates != sorted(dates, reverse=True):
        bad(path, "date headings are not newest first")


for md in sorted(DOCS.rglob("*.md")):
    text = md.read_text()
    check_links(md, text)
    if md.name == "log.md":
        check_log(md, text)
    elif md.name != "index.md":
        check_concept(md, text)
for directory in [DOCS, *[d for d in DOCS.rglob("*") if d.is_dir()]]:
    check_index(directory)

for p in problems:
    print(p)
if problems:
    sys.exit(1)
print("docs-check: OK")
