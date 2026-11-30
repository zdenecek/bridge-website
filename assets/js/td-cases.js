const input = document.getElementById("tdc-q");
const list = document.getElementById("tdc-list");
const status = document.getElementById("tdc-status");
const kindButtons = [...document.querySelectorAll(".tdc-kind")];
const items = [...list.children];
const byId = new Map(items.map((li) => [li.dataset.id, li]));

const EMBED = input.dataset.embed;
const SEM_MIN = 0.45;
const SEM_SPREAD = 0.12;
const SEM_MAX = 8;
const RRF_K = 10;

let kind = "";
let cases = null;
let vectors = null;
let seq = 0;
let timer = 0;

const fold = (s) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

const stripTags = (html) => {
  const d = document.createElement("div");
  d.innerHTML = html;
  return d.textContent || "";
};

function loadCases() {
  if (!cases) {
    cases = fetch(input.dataset.index)
      .then((r) => r.json())
      .then((rows) =>
        rows.map((r) => ({
          ...r,
          folded: fold([r.id, r.t, r.laws.join(" "), r.topics.join(" "), r.ruling, stripTags(r.c)].join(" ")),
        })),
      );
  }
  return cases;
}

function loadVectors() {
  if (!vectors) {
    vectors = fetch(input.dataset.index.replace(/index\.json$/, "vectors.json"))
      .then((r) => {
        if (!r.ok) throw new Error(r.status);
        return r.json();
      })
      .then((v) => {
        const raw = atob(v.vectors);
        const vecs = new Int8Array(raw.length);
        for (let i = 0; i < raw.length; i++) vecs[i] = raw.charCodeAt(i);
        return { dim: v.dim, items: v.items, vecs };
      });
    vectors.catch(() => (vectors = null));
  }
  return vectors;
}

async function embedQuery(q) {
  const r = await fetch(`${EMBED}?q=${encodeURIComponent(q)}`);
  if (!r.ok) throw new Error(r.status);
  const v = Float32Array.from((await r.json()).data[0]);
  const norm = Math.hypot(...v) || 1;
  return v.map((x) => x / norm);
}

async function semanticIds(q) {
  const [qv, { dim, items: refs, vecs }] = await Promise.all([embedQuery(q), loadVectors()]);
  const best = new Map();
  for (let i = 0; i < refs.length; i++) {
    let s = 0;
    const o = i * dim;
    for (let j = 0; j < dim; j++) s += qv[j] * vecs[o + j];
    s /= 127;
    const id = refs[i][0];
    if (byId.has(id) && (!best.has(id) || best.get(id) < s)) best.set(id, s);
  }
  const scored = [...best].sort((a, b) => b[1] - a[1]);
  const top = scored.length ? scored[0][1] : 0;
  return scored
    .filter(([, s]) => s >= Math.max(SEM_MIN, top - SEM_SPREAD))
    .slice(0, SEM_MAX)
    .map(([id]) => id);
}

function caseIdOf(q) {
  const m = q.trim().match(/^(zt|vt|k|ebl|for)[\s-]?0?(\d{1,2})$/i);
  if (!m) return null;
  const prefix = m[1].toUpperCase();
  return `${prefix}-${prefix === "K" ? m[2] : m[2].padStart(2, "0")}`;
}

function lawOf(q) {
  const m = q.trim().match(/^(?:law\s*|l)?(\d{1,2}[a-z0-9]*)$/i);
  if (!m) return null;
  const s = m[1];
  return s.replace(/^(\d+)([a-z])/i, (_, n, l) => n + l.toUpperCase());
}

function wordIds(rows, q) {
  const terms = fold(q).split(/\s+/).filter((t) => t.length > 1);
  if (!terms.length) return [];
  return rows
    .filter((r) => terms.every((t) => r.folded.includes(t)))
    .map((r) => {
      const title = fold(r.t);
      const inTitle = terms.filter((t) => title.includes(t)).length;
      return [r.id, inTitle];
    })
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);
}

function show(ids, note) {
  const visible = ids ?? items.map((li) => li.dataset.id);
  const set = new Set(visible);
  for (const li of items) li.hidden = !set.has(li.dataset.id) || (kind && li.dataset.kind !== kind);
  const order = ids ? [...ids, ...items.map((li) => li.dataset.id).filter((id) => !set.has(id))] : items.map((li) => li.dataset.id);
  for (const id of order) list.appendChild(byId.get(id));
  const n = items.filter((li) => !li.hidden).length;
  status.textContent = note ?? (ids ? (n ? `${n} matching case${n === 1 ? "" : "s"}` : "No matching cases.") : "");
}

function merge(...lists) {
  const score = new Map();
  for (const l of lists) l.forEach((id, i) => score.set(id, (score.get(id) || 0) + 1 / (RRF_K + i)));
  return [...score].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

async function run() {
  const q = input.value.trim();
  const mine = ++seq;
  if (!q) return show(null);

  const id = caseIdOf(q);
  if (id && byId.has(id)) return show([id]);

  const rows = await loadCases();
  if (mine !== seq) return;

  const law = lawOf(q);
  if (law) {
    const hits = rows.filter((r) => r.laws.some((l) => l === law || l.startsWith(law))).map((r) => r.id);
    hits.sort((a, b) => items.indexOf(byId.get(a)) - items.indexOf(byId.get(b)));
    return show(hits, hits.length ? `${hits.length} case${hits.length === 1 ? "" : "s"} under Law ${law}` : `No case under Law ${law}.`);
  }

  const words = wordIds(rows, q);
  show(words, EMBED ? "Searching by meaning…" : undefined);
  if (!EMBED || q.length < 3) return;
  try {
    const sem = await semanticIds(q);
    if (mine !== seq) return;
    show(merge(words, sem));
  } catch {
    if (mine === seq) show(words, words.length ? undefined : "Search by meaning is unavailable; no word matches.");
  }
}

input.addEventListener("input", () => {
  clearTimeout(timer);
  timer = setTimeout(run, 350);
});
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    clearTimeout(timer);
    run();
  }
});

for (const b of kindButtons) {
  b.addEventListener("click", () => {
    kind = b.dataset.kind;
    for (const o of kindButtons) o.setAttribute("aria-pressed", String(o === b));
    run();
  });
}

const initial = new URLSearchParams(location.search).get("q");
if (initial) {
  input.value = initial;
  run();
}
