#!/usr/bin/env python3
"""Build the vectors for semantic search in the TD case database.

Reads the case index Hugo writes (public/en/td-cases/index.json), makes two chunks per case
(what happened, and how it was ruled), embeds them through the laws-search worker and
writes static/en/td-cases/vectors.json.

    python3 bin/check-cases.py && make site
    python3 bin/embed-cases.py https://laws-search.<account>.workers.dev
"""

import argparse
import base64
import html
import json
import math
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MAX_CHARS = 2000
BATCH = 25
RULED = {"Ruling", "Reasoning", "My answer", "Lessons"}


def text_of(fragment):
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", fragment)).split())


def sections(content):
    parts = re.split(r"<h2[^>]*>(.*?)</h2>", content)
    yield "", parts[0]
    for i in range(1, len(parts), 2):
        yield text_of(parts[i]), parts[i + 1]


def chunks_for(case):
    head = f"{case['t']}. Laws {', '.join(case['laws'])}. Topics: {', '.join(case['topics'])}."
    facts, ruled = [], []
    for name, body in sections(case["c"]):
        if name in ("Deal", "Ending"):
            continue
        (ruled if name in RULED else facts).append(f"{name}: {text_of(body)}" if name else text_of(body))
    out = [f"{head} {' '.join(facts)}"]
    if not ruled and case["ruling"]:
        ruled.append(f"Ruling: {case['ruling']}")
    if ruled:
        out.append(f"{case['t']}. {' '.join(ruled)}")
    return [c[:MAX_CHARS] for c in out if c.strip()]


def embed(endpoint, texts):
    req = urllib.request.Request(
        endpoint.rstrip("/") + "/embed",
        data=json.dumps({"texts": texts}).encode(),
        headers={"Content-Type": "application/json", "User-Agent": "embed-cases"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)["data"]


def quantize(vec):
    norm = math.sqrt(sum(x * x for x in vec)) or 1.0
    return bytes((max(-127, min(127, round(x / norm * 127))) & 0xFF) for x in vec)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("endpoint", nargs="?")
    ap.add_argument("--public", default=str(ROOT / "public"), help="Hugo output directory")
    ap.add_argument("--dry-run", action="store_true", help="only print the chunks")
    args = ap.parse_args()
    if not args.endpoint and not args.dry_run:
        ap.error("endpoint is required unless --dry-run")

    index = Path(args.public) / "en" / "td-cases" / "index.json"
    if not index.exists():
        sys.exit(f"{index} not found, run `make site` first")
    items, texts = [], []
    for case in json.loads(index.read_text()):
        for i, c in enumerate(chunks_for(case)):
            items.append([case["id"], i])
            texts.append(c)
    print(f"{len(texts)} chunks from {len({i[0] for i in items})} cases", file=sys.stderr)
    if args.dry_run:
        for (cid, i), t in zip(items, texts):
            print(f"{cid}/{i}: {t[:160]}")
        return

    vectors = []
    for i in range(0, len(texts), BATCH):
        vectors += embed(args.endpoint, texts[i : i + BATCH])
    blob = b"".join(quantize(v) for v in vectors)
    out = ROOT / "static" / "en" / "td-cases" / "vectors.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(
        json.dumps(
            {"model": "@cf/baai/bge-m3", "dim": len(vectors[0]), "items": items, "vectors": base64.b64encode(blob).decode()},
            separators=(",", ":"),
        )
    )
    print(f"wrote {out.relative_to(ROOT)} ({out.stat().st_size // 1024} KB)", file=sys.stderr)


if __name__ == "__main__":
    main()
