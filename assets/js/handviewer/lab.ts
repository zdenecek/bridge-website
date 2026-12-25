import { h } from './dom';
import { type RunResult, type StatResult, compile } from './dealer';
import { EXAMPLES, STAT_EXAMPLES } from './generator';
import { texts } from './i18n';
import { SEATS, emptyDeal, handToString, toPbn } from './model';
import { toPbnFile } from './pbn';
import { runScript } from './runner';

const KEEP = 200;

function mount(root: HTMLElement) {
  const lang = document.documentElement.lang;
  const t = texts(lang);
  const num = (n: number, digits = 0) => n.toLocaleString(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const stored = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
  const store = (s: Storage, k: string, v: string) => { try { s.setItem(k, v); } catch { /* storage off */ } };

  const script = h('textarea', { class: 'hv-input hv-script', rows: 16, spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', 'aria-label': t.genTabScript });
  script.value = stored('hv-gen-script') || STAT_EXAMPLES.ntPoints!;
  script.addEventListener('input', () => store(localStorage, 'hv-gen-script', script.value));
  const group = (label: string, set: Record<string, string>) => h('optgroup', { label }, Object.keys(set).map((id) => h('option', { value: id }, t.genExampleNames[id])));
  const examples = h('select', { class: 'hv-input', 'aria-label': t.genExamples },
    h('option', { value: '' }, t.genExamples), group(t.labStatExamples, STAT_EXAMPLES), group(t.labDealExamples, EXAMPLES));
  examples.addEventListener('change', () => {
    const text = STAT_EXAMPLES[examples.value] ?? EXAMPLES[examples.value];
    if (text) {
      script.value = text;
      store(localStorage, 'hv-gen-script', text);
    }
    examples.value = '';
  });
  const count = h('input', { type: 'number', min: 1, max: 1000000, value: 10000, class: 'hv-input hv-lab-count', id: 'hv-lab-count' });
  const go = h('button', { type: 'button', class: 'hv-btn hv-btn-primary' }, t.labRun);
  const halt = h('button', { type: 'button', class: 'hv-btn', hidden: true }, t.labStop);
  const status = h('p', { class: 'hv-help', 'aria-live': 'polite' });
  const results = h('section', { class: 'hv-lab-results', 'aria-label': t.labResults }, h('p', { class: 'hv-help' }, t.labEmpty));

  const percent = (part: number, whole: number) => `${num(whole ? (100 * part) / whole : 0, 1)} %`;
  const bar = (part: number, most: number) => h('td', { class: 'hv-lab-bar' }, h('span', { style: `width:${most ? (100 * part) / most : 0}%` }));
  const edge = (i: number, lo: number, hi: number) => (i === 0 ? `< ${lo}` : i === hi - lo + 2 ? `> ${hi}` : String(lo + i - 1));

  function statView(st: StatResult, produced: number): HTMLElement {
    const title = h('h3', {}, st.label || (st.kind === 'average' ? t.labAverage : t.labFrequency));
    if (st.kind === 'average') return h('div', { class: 'hv-lab-stat' }, title, h('p', { class: 'hv-lab-mean' }, num(st.mean, 2)));
    if (st.kind === 'frequency') {
      const most = Math.max(...st.counts);
      const rows = st.counts.map((n, i) => ({ n, i })).filter(({ n, i }) => n || (i > 0 && i < st.counts.length - 1));
      return h('div', { class: 'hv-lab-stat' }, title, h('table', { class: 'hv-lab-table' },
        h('thead', {}, h('tr', {}, h('th', {}, t.labValue), h('th', {}, t.labDeals), h('th', {}, t.labShare), h('th', {}))),
        h('tbody', {}, rows.map(({ n, i }) => h('tr', {}, h('th', {}, edge(i, st.lo, st.hi)), h('td', {}, num(n)), h('td', {}, percent(n, produced)), bar(n, most))))));
    }
    const most = Math.max(...st.counts.flat());
    const cols = st.counts[0]!.map((_, j) => j).filter((j) => (j > 0 && j < st.counts[0]!.length - 1) || st.counts.some((row) => row[j]));
    const rows = st.counts.map((_, i) => i).filter((i) => (i > 0 && i < st.counts.length - 1) || st.counts[i]!.some(Boolean));
    return h('div', { class: 'hv-lab-stat' }, title, h('div', { class: 'hv-lab-scroll' }, h('table', { class: 'hv-lab-table hv-lab-grid' },
      h('thead', {}, h('tr', {}, h('th', {}), cols.map((j) => h('th', {}, edge(j, st.lo2, st.hi2))))),
      h('tbody', {}, rows.map((i) => h('tr', {}, h('th', {}, edge(i, st.lo, st.hi)),
        cols.map((j) => h('td', { style: `--share:${most ? st.counts[i]![j]! / most : 0}`, title: percent(st.counts[i]![j]!, produced) }, num(st.counts[i]![j]!)))))))));
  }

  function show(result: RunResult, dealer: ReturnType<typeof emptyDeal>['dealer'] | null, vul: ReturnType<typeof emptyDeal>['vul'] | null) {
    const deals = result.deals.map((hands, i) => {
      const deal = emptyDeal(i + 1);
      deal.hands = hands;
      if (dealer) deal.dealer = dealer;
      if (vul) deal.vul = vul;
      return deal;
    });
    const open = h('button', { type: 'button', class: 'hv-btn hv-btn-primary' }, t.labOpen(deals.length));
    open.addEventListener('click', () => {
      store(sessionStorage, 'hv-pbn', JSON.stringify({ name: t.genTitle, text: toPbnFile(deals, t.genTitle) }));
      const first = deals[0]!;
      location.href = `${root.dataset.viewer}#b=1&dl=${first.dealer}&v=${first.vul}&d=${toPbn(first).replace(/ /g, '+')}`;
    });
    const save = h('button', { type: 'button', class: 'hv-btn' }, t.downloadPbn);
    save.addEventListener('click', () => {
      const a = h('a', { href: URL.createObjectURL(new Blob([toPbnFile(deals, t.genTitle)], { type: 'application/x-pbn' })), download: `${t.board}-1-${deals.length}.pbn`.toLowerCase() });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    results.replaceChildren(
      h('p', { class: 'hv-lab-summary' }, t.labSummary(num(result.produced), num(result.tried), percent(result.produced, result.tried))),
      ...result.stats.map((st) => statView(st, result.produced)),
      ...(result.stats.length ? [] : [h('p', { class: 'hv-help' }, t.labNoStats)]),
      ...(deals.length ? [h('div', { class: 'hv-lab-stat' }, h('h3', {}, t.labSample),
        h('pre', { class: 'hv-lab-deals' }, deals.slice(0, 8).map((d) => SEATS.map((seat) => `${seat} ${handToString(d.hands[seat])}`).join('   ')).join('\n')),
        h('div', { class: 'hv-buttons' }, open, save))] : []));
  }

  let stopped = false;
  halt.addEventListener('click', () => { stopped = true; });
  go.addEventListener('click', async () => {
    const program = compile(script.value);
    if ('error' in program) {
      status.textContent = t.scriptError(program.error);
      return;
    }
    const wanted = Math.max(1, Math.min(1000000, Math.round(program.produce ?? Number(count.value)) || 10000));
    stopped = false;
    go.disabled = true;
    halt.hidden = false;
    status.textContent = t.labBusy('0', num(wanted), '0');
    const result = await runScript(script.value, program, wanted, {
      ms: program.usesDd ? 300000 : 60000,
      keep: KEEP,
      stop: () => stopped,
      onProgress: (produced, tried) => { status.textContent = t.labBusy(num(produced), num(wanted), num(tried)); },
    }, root.dataset.dealerWorker).catch(() => null);
    go.disabled = false;
    halt.hidden = true;
    if (!result) {
      status.textContent = t.genFailed;
      return;
    }
    status.textContent = !result.produced ? t.genNone : result.produced < wanted ? t.labShort(num(result.produced), num(wanted)) : '';
    if (result.produced) show(result, program.dealer, program.vul);
  });

  root.append(
    h('section', { class: 'hv-card hv-lab-editor' },
      script,
      h('div', { class: 'hv-buttons' }, examples),
      h('div', { class: 'hv-buttons hv-gen-go' }, h('label', { for: 'hv-lab-count' }, t.labCount), count, go, halt),
      status,
      h('p', { class: 'hv-help' }, t.labHelp),
      h('div', { class: 'hv-view-links' },
        h('a', { class: 'hv-link', href: t.genDocsUrl }, t.genDocs),
        h('a', { class: 'hv-link', href: 'https://www.bridgebase.com/tools/dealer/Manual/input.html', target: '_blank', rel: 'noopener' }, t.genManual),
        h('a', { class: 'hv-link', href: root.dataset.viewer }, t.labViewer))),
    h('div', { class: 'hv-card' }, results));
}

const root = document.getElementById('deallab');
if (root) mount(root);
