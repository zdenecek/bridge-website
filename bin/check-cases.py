#!/usr/bin/env python3
"""Check that the public TD cases name no people and point at no results pages.

Fails when a case file
- contains a name from the denylist (CASES_DENYLIST, one name per line; defaults to
  ../zdenek-bridge-kb/pripady/.jmena.txt when it exists),
- links to a results database or a single board,
- contains a capitalised word that is neither an ordinary English word
  (/usr/share/dict/words, lowercase entries) nor in bin/td-cases-allowlist.txt;
  skipped where there is no system dictionary, as on the CI runner.

    python3 bin/check-cases.py
"""

import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CASES = ROOT / "content" / "en" / "td-cases"
ALLOWLIST = ROOT / "bin" / "td-cases-allowlist.txt"
DICT = Path("/usr/share/dict/words")
DEFAULT_DENYLIST = ROOT.parent / "zdenek-bridge-kb" / "pripady" / ".jmena.txt"
RESULT_URL = re.compile(
    r"db\.eurobridge\.org|bridgewebs\.com|vysledky\.|matrikacbs\.cz|BoardAcross|/results?/|myhands|funbridge|realbridge",
    re.I,
)
WORD = re.compile(r"\b[A-ZÀ-Ž][a-zà-ž]+(?:-[A-ZÀ-Ž][a-zà-ž]+)?\b")


def known(word, common):
    w = word.lower()
    if w in common:
        return True
    for end, add in (("ies", "y"), ("es", ""), ("s", ""), ("ed", ""), ("ed", "e"), ("d", ""), ("ing", ""), ("ing", "e"), ("ised", "ize"), ("ise", "ize"), ("our", "or")):
        if w.endswith(end) and w[: -len(end)] + add in common:
            return True
    return False


def lines(path):
    if not path.exists():
        return []
    return [l.strip() for l in path.read_text().splitlines() if l.strip() and not l.startswith("#")]


def main():
    common = {w for w in DICT.read_text().split() if w.islower()} if DICT.exists() else set()
    if not common:
        print(f"warning: {DICT} not found, skipping the capitalised-word check", file=sys.stderr)
    allowed = set(lines(ALLOWLIST))
    deny_path = Path(os.environ.get("CASES_DENYLIST", DEFAULT_DENYLIST))
    deny = [re.compile(rf"\b{re.escape(n)}\b", re.I) for n in lines(deny_path)]

    problems = []
    for f in sorted(CASES.glob("*.md")):
        text = f.read_text()
        for n, line in enumerate(text.splitlines(), 1):
            where = f"{f.relative_to(ROOT)}:{n}"
            if RESULT_URL.search(line):
                problems.append(f"{where}: link to results or a single board")
            for rx in deny:
                if rx.search(line):
                    problems.append(f"{where}: denylisted name {rx.pattern[2:-2]!r}")
            plain = re.sub(r"https?://\S+", "", line)
            for w in WORD.findall(plain) if common else []:
                if w in allowed or all(known(p, common) for p in w.split("-")):
                    continue
                problems.append(f"{where}: unknown capitalised word {w!r}")

    for p in problems:
        print(p, file=sys.stderr)
    if problems:
        sys.exit(f"{len(problems)} problem(s); fix the case or, if the word is not a name, add it to {ALLOWLIST.relative_to(ROOT)}")
    print(f"td-cases: {len(list(CASES.glob('*.md')))} files checked, denylist {'used' if deny else 'not found'}")


if __name__ == "__main__":
    main()
