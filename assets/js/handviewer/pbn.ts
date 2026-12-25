import { type Annotation, type Call, illegalCalls, isComplete, normalizeCall } from './auction';
import { type Deal, SEATS, type Seat, type Vul, emptyDeal, parsePbn, toPbn } from './model';

const VUL: Record<string, Vul> = { none: 'None', love: 'None', '-': 'None', ns: 'NS', ew: 'EW', all: 'All', both: 'All' };

interface Game {
  tags: Map<string, string>;
  auction: string[];
  /** Note tags, which a board can have many of: "1:15-17". */
  notes: string[];
}

/** Reads the bytes as UTF-8, or as Windows-1250 when they are not, as older Czech PBN files are. */
export function decodePbn(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1250').decode(bytes);
  }
}

function games(text: string): Game[] {
  const clean = text.replace(/\{[^}]*\}/g, ' ').split(/\r?\n/).filter((l) => !l.startsWith('%')).map((l) => l.replace(/;.*$/, ''));
  const out: Game[] = [];
  let game: Game | null = null;
  let section = '';
  for (const line of clean) {
    const tag = line.match(/^\s*\[(\w+)\s+"(.*)"\s*\]\s*$/);
    if (tag) {
      const [, name, value] = tag as unknown as [string, string, string];
      if (!game || (name !== 'Note' && game.tags.has(name))) {
        game = { tags: new Map(), auction: [], notes: [] };
        out.push(game);
      }
      if (name === 'Note') game.notes.push(value);
      else game.tags.set(name, value);
      section = name;
    } else if (game && section === 'Auction') {
      game.auction.push(...line.trim().split(/\s+/).filter(Boolean));
    }
  }
  return out;
}

function auctionOf(tokens: string[], noteTexts: Map<string, string>): { calls: Call[]; notes: Annotation[] } {
  const calls: Call[] = [];
  const notes: Annotation[] = [];
  for (const raw of tokens) {
    if (raw === '*') break;
    const ref = raw.match(/^=(\d+)=$/);
    if (ref) {
      const text = noteTexts.get(ref[1]!);
      if (text && calls.length) notes[calls.length - 1] = { ...notes[calls.length - 1], note: text };
      continue;
    }
    if (/^[$+-]/.test(raw)) continue;
    if (raw.toUpperCase() === 'AP') {
      while (!isComplete(calls)) calls.push('P');
      break;
    }
    const call = normalizeCall(raw.replace(/!+$/, ''));
    if (!call) break;
    calls.push(call);
    if (raw.endsWith('!')) notes[calls.length - 1] = { ...notes[calls.length - 1], alert: true };
  }
  return { calls, notes };
}

/** Every deal in a PBN file, with board number, dealer, vulnerability, auction, alerts and notes. */
export function parsePbnFile(text: string): Deal[] {
  const deals: Deal[] = [];
  let previous = new Map<string, string>();
  for (const game of games(text)) {
    const tag = (name: string) => {
      const v = game.tags.get(name);
      return v === '#' ? previous.get(name) ?? '' : v ?? '';
    };
    const hands = parsePbn(tag('Deal'));
    previous = new Map([...previous, ...[...game.tags].map(([k]) => [k, tag(k)] as [string, string])]);
    if (!hands) continue;

    const deal = emptyDeal(Number(tag('Board')) || null);
    deal.hands = hands;
    const dealer = (tag('Dealer') || game.tags.get('Auction') || '').toUpperCase() as Seat;
    if (SEATS.includes(dealer)) deal.dealer = dealer;
    const vul = VUL[tag('Vulnerable').toLowerCase()];
    if (vul) deal.vul = vul;

    const noteTexts = new Map<string, string>();
    for (const note of game.notes) noteTexts.set(note.split(':')[0]!.trim(), note.slice(note.indexOf(':') + 1).trim());
    if (game.auction.length) {
      const { calls, notes } = auctionOf(game.auction, noteTexts);
      deal.auction = calls;
      deal.notes = notes;
      deal.td.auction = illegalCalls(calls, deal.dealer).size > 0;
    }
    deals.push(deal);
  }
  return deals;
}

/** A set of deals as a PBN file that dealing programs and BBO can read. */
export function toPbnFile(deals: Deal[], event: string): string {
  return deals.map((deal, i) => [
    `[Event "${event.replace(/"/g, "'")}"]`,
    `[Board "${deal.board ?? i + 1}"]`,
    `[Dealer "${deal.dealer}"]`,
    `[Vulnerable "${deal.vul}"]`,
    `[Deal "${toPbn(deal)}"]`,
    '',
  ].join('\r\n')).join('\r\n');
}
