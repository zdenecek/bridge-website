import { connectDdsWorker } from 'bridge-dds-wasm/client';
import { handsFromPbn, parseContractCode } from 'bridge-play';
import { defineBridgePlay } from 'bridge-play/element';
import { diagram } from './handviewer/diagram';
import { h } from './handviewer/dom';
import { texts } from './handviewer/i18n';
import { type Deal, type Hand, type Seat, type Suit, type Vul, emptyHand } from './handviewer/model';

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

function dealOf(hands: Record<Seat, Hand>, dealer: Seat, vul: Vul): Deal {
  return { board: null, dealer, vul, hands, auction: [], notes: [], show: { hcp: true, dd: false }, poll: null };
}

const article = document.querySelector<HTMLElement>('.tdc-case');
if (article) {
  const { pbn, dealer = 'N', vul = 'None', contract, worker } = article.dataset;
  let client: ReturnType<typeof connectDdsWorker> | null = null;

  for (const pre of article.querySelectorAll<HTMLPreElement>(':scope > pre, :scope > div > pre')) {
    const heading = pre.previousElementSibling?.id ?? '';
    const parsed = parseDiagram(pre.textContent ?? '');
    if (!parsed) continue;
    const isDeal = heading === 'deal';
    const hands = isDeal && pbn ? (handsFromPbn(pbn) as Record<Seat, Hand>) : parsed;
    const deal = dealOf(hands, dealer as Seat, vul as Vul);
    const card = h('div', { class: 'hv-card tdc-diagram' }, diagram(deal, t));
    pre.replaceWith(card);
    if (!isDeal || !pbn || !worker) continue;

    const toggle = h('button', { type: 'button', class: 'hv-play-toggle tdc-play-toggle' }, 'Play double dummy');
    card.after(h('div', { class: 'tdc-play-bar' }, toggle));
    toggle.addEventListener('click', () => {
      defineBridgePlay();
      client ??= connectDdsWorker(new Worker(worker, { type: 'module' }));
      const player = document.createElement('bridge-play') as HTMLElement & Record<string, unknown>;
      player.setAttribute('lang', 'en');
      player.solver = client;
      player.deal = { hands: handsFromPbn(pbn), dealer, vul };
      const c = contract ? parseContractCode(contract) : null;
      if (c) player.play = { contract: c, played: [] };
      client.analyse(pbn, { dealer, vulnerability: vul }).then((r) => (player.table = r.table)).catch(() => {});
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
}
