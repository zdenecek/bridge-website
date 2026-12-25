import { callParts, contractParts, SUIT_GLYPH } from './diagram';
import type { Texts } from './i18n';
import { type Deal, type Seat, type Vul, SEATS, SUITS, handSize } from './model';

/** The deal as plain lines that survive any chat or mail font, e.g. "N ♠Q964 ♥KT764 ♦3 ♣753". */
export function dealText(deal: Deal, t: Texts, link: string): string {
  const head = [deal.board ? `${t.board} ${deal.board}` : '', t.dealerPhrase(deal.dealer), t.vulPhrase[deal.vul]].filter(Boolean).join(' · ');
  const hands = SEATS.filter((seat) => handSize(deal.hands[seat])).map((seat) =>
    `${seat} ${SUITS.map((suit) => SUIT_GLYPH[suit] + (deal.hands[seat][suit] || '—')).join(' ')}`);
  const text = (parts: { text: string }[]) => parts.map((p) => p.text).join('');
  const lines = [head, ...hands];
  if (deal.auction.length) {
    lines.push(`${t.auction} (${deal.dealer}): ${deal.auction.map((call, i) => text(callParts(call, t)) + (deal.notes[i]?.alert ? '!' : '')).join(' ')}`);
    deal.notes.forEach((n, i) => n?.note && lines.push(`  ${text(callParts(deal.auction[i]!, t))} = ${n.note}`));
    const result = contractParts(deal, t);
    if (result) lines.push(text(result));
  }
  lines.push(link);
  return lines.join('\n');
}

const BBO_VUL: Record<Vul, string> = { None: 'o', NS: 'n', EW: 'e', All: 'b' };
const BBO_CALL: Record<string, string> = { P: 'p', X: 'd', XX: 'r' };

export function bboUrl(deal: Deal): string {
  const hand = (seat: Seat) => SUITS.map((suit) => suit.toLowerCase() + deal.hands[seat][suit]).join('');
  const parts = SEATS.map((seat) => `${seat.toLowerCase()}=${hand(seat)}`);
  parts.push(`d=${deal.dealer.toLowerCase()}`, `v=${BBO_VUL[deal.vul]}`);
  if (deal.board) parts.push(`b=${deal.board}`);
  if (deal.auction.length && !deal.td.auction) parts.push(`a=${deal.auction.map((c) => BBO_CALL[c] ?? c.toLowerCase()).join('')}`);
  return `https://www.bridgebase.com/tools/handviewer.html?${parts.join('&')}`;
}
