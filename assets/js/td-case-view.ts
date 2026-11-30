import { connectDdsWorker } from 'bridge-dds-wasm/client';
import { type Play, handsFromPbn, parseContractCode, toPbn } from 'bridge-play';
import { defineBridgePlay } from 'bridge-play/element';
import { diagram } from './handviewer/diagram';
import { h } from './handviewer/dom';
import { texts } from './handviewer/i18n';
import { type Deal, type Hand, type Seat, type Suit, type Vul, emptyHand, handSize } from './handviewer/model';

const GLYPH_SUIT: Record<string, Suit> = { '♠': 'S', '♥': 'H', '♦': 'D', '♣': 'C' };
const t = texts('en');

/** Hands from a text diagram: North's four lines, then West and East side by side, then South's. */
function parseDiagram(text: string): Record<Seat, Hand> | null {
  const hands = { N: emptyHand(), E: emptyHand(), S: emptyHand(), W: emptyHand() };
  const seen = { N: 0, E: 0, S: 0, W: 0 };
  let middle = false;
  for (const line of text.split('\n')) {
    const parts = [...line.matchAll(/([♠♥♦♣])\s*([^♠♥♦♣]*)/g)];
    if (!parts.length) continue;
    const seats: Seat[] = parts.length === 2 ? ['W', 'E'] : [middle ? 'S' : 'N'];
    if (parts.length === 2) middle = true;
    else if (parts.length !== 1) return null;
    parts.forEach(([, glyph, cards], i) => {
      const seat = seats[i]!;
      hands[seat][GLYPH_SUIT[glyph!]!] = cards!.replace(/10/g, 'T').replace(/[\s—–-]/g, '').toUpperCase();
      seen[seat]++;
    });
  }
  return Object.values(seen).every((n) => n === 4) ? hands : null;
}

const sameSize = (hands: Record<Seat, Hand>) => {
  const n = handSize(hands.N);
  return n > 0 && (['E', 'S', 'W'] as Seat[]).every((s) => handSize(hands[s]) === n);
};

const PROBLEM = new Set(['deal', 'auction', 'ending', 'situation', 'question', 'content']);

/** Groups the content under each heading; diagrams go left of the problem text, the solution below. */
function layout(article: HTMLElement) {
  const sections: HTMLElement[][] = [];
  for (const el of [...article.children] as HTMLElement[]) {
    if (el.tagName === 'H2') sections.push([el]);
    else sections.at(-1)?.push(el);
  }
  if (!sections.length) return;
  const boards = h('div', { class: 'tdc-boards' });
  const text = h('div', { class: 'tdc-problem-text' });
  const solution = h('div', { class: 'tdc-solution' });
  for (const els of sections) {
    const id = els[0]!.id;
    const section = h('section', { class: `tdc-sec tdc-sec-${id}` }, els);
    if (els.some((e) => e.classList.contains('tdc-diagram'))) boards.append(section);
    else (PROBLEM.has(id) ? text : solution).append(section);
  }
  article.append(h('div', { class: `tdc-problem${boards.children.length ? '' : ' tdc-no-board'}` }, boards, text), solution);
}

const article = document.querySelector<HTMLElement>('.tdc-case');
if (article) {
  const { pbn, dealer = 'N', vul = 'None', contract, endingLead, worker } = article.dataset;
  const c = contract ? parseContractCode(contract) : null;
  let client: ReturnType<typeof connectDdsWorker> | null = null;

  for (const pre of article.querySelectorAll<HTMLPreElement>(':scope > pre, :scope > div > pre')) {
    const heading = pre.previousElementSibling?.id ?? '';
    const parsed = parseDiagram(pre.textContent ?? '');
    if (!parsed) continue;
    const isDeal = heading === 'deal';
    const hands = isDeal && pbn ? (handsFromPbn(pbn) as Record<Seat, Hand>) : parsed;
    const deal: Deal = { board: null, dealer: dealer as Seat, vul: vul as Vul, hands, auction: [], notes: [], show: { hcp: true, dd: false }, poll: null };
    const card = h('div', { class: 'hv-card tdc-diagram' }, diagram(deal, t));
    pre.replaceWith(card);

    const full = handSize(hands.N) === 13;
    const leader = full ? undefined : (endingLead as Seat | undefined);
    if (!worker || !sameSize(hands) || (!full && !leader)) continue;

    const toggle = h('button', { type: 'button', class: 'hv-play-toggle tdc-play-toggle' }, full ? 'Play double dummy' : 'Play the ending double dummy');
    card.after(h('div', { class: 'tdc-play-bar' }, toggle));
    toggle.addEventListener('click', () => {
      defineBridgePlay();
      client ??= connectDdsWorker(new Worker(worker, { type: 'module' }));
      const player = document.createElement('bridge-play') as HTMLElement & Record<string, unknown>;
      player.setAttribute('lang', 'en');
      player.solver = client;
      player.deal = { hands: structuredClone(hands), dealer, vul };
      const play: Play = { contract: c ?? { strain: 'NT', declarer: 'S' }, played: [] };
      if (leader) play.leader = leader;
      player.play = play;
      if (full) client.analyse(toPbn(hands), { dealer, vulnerability: vul }).then((r) => (player.table = r.table)).catch(() => {});
      const shown = card.firstElementChild!;
      player.addEventListener('close', () => {
        card.replaceChildren(shown);
        toggle.hidden = false;
        toggle.focus();
      });
      card.replaceChildren(player);
      toggle.hidden = true;
    });
  }
  layout(article);
}
