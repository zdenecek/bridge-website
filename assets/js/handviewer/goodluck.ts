import { type Deal, type Hand, SEATS, type Seat, type Vul, emptyDeal, parseHand, sortRanks, RANKS, SUITS, handSize } from './model';

/** Boards of a GoodLuck presentation made by Giborg: one score sheet page per round and board. */
export interface GlBoard {
  round: number;
  number: number;
}

const LIN_DEALER: Record<string, Seat> = { '1': 'S', '2': 'W', '3': 'N', '4': 'E' };
const LIN_VUL: Record<string, Vul> = { '0': 'None', o: 'None', n: 'NS', e: 'EW', b: 'All' };
/** LIN lists the hands from South: South, West, North, East. */
const LIN_ORDER: Seat[] = ['S', 'W', 'N', 'E'];

export function isGoodLuck(address: string): boolean {
  return /\.php(\?|#|$)/i.test(address.trim());
}

export function travellerUrl(address: string, round: number, board: number): string {
  const url = new URL(address.trim());
  url.pathname = url.pathname.replace(/[^/]*$/, 'traveller.php');
  url.search = `?round_number=${round}&board_number=${board}`;
  url.hash = '';
  return url.toString();
}

async function page(url: string, proxy: string): Promise<string> {
  try {
    const res = await fetch(url);
    if (res.ok) return await res.text();
  } catch {
    /* blocked for other sites, try the Worker */
  }
  if (!proxy) throw new Error('unreadable');
  const res = await fetch(`${proxy}/gl?url=${encodeURIComponent(url)}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()).html;
}

/** The deal from the first BBO hand viewer link on a score sheet, with dealer, vulnerability and board number. */
export function dealFromSheet(html: string): Deal | null {
  const at = html.indexOf('lin=md|');
  return at < 0 ? null : dealFromLin(html.slice(at + 4));
}

/** A deal from BBO LIN, "md|3SJ96HK…,S…,S…,|…|ah|Board 1|sv|o|…": dealer, hands from South, board, vulnerability. */
export function dealFromLin(html: string): Deal | null {
  const lin = html.match(/md\|(\d)([^|]*)\|/);
  if (!lin) return null;
  const board = Number(html.match(/\|ah\|Board (\d+)\|/)?.[1]) || null;
  const deal = emptyDeal(board);
  deal.dealer = LIN_DEALER[lin[1]!] ?? deal.dealer;
  const vul = html.match(/\|sv\|(\w)\|/)?.[1]?.toLowerCase();
  if (vul && LIN_VUL[vul]) deal.vul = LIN_VUL[vul]!;
  const parts = lin[2]!.replace(/\s+/g, '').split(',');
  LIN_ORDER.forEach((seat, i) => {
    const parsed = parts[i] ? parseHand(parts[i]!) : null;
    if (parsed && 'hand' in parsed) deal.hands[seat] = parsed.hand;
  });
  const missing = SEATS.filter((s) => handSize(deal.hands[s]) === 0);
  if (missing.length === 1) {
    const held = new Set(SEATS.flatMap((s) => SUITS.flatMap((suit) => [...deal.hands[s][suit]].map((r) => suit + r))));
    const hand: Hand = { S: '', H: '', D: '', C: '' };
    for (const suit of SUITS) hand[suit] = sortRanks([...RANKS].filter((r) => !held.has(suit + r)).join(''));
    deal.hands[missing[0]!] = hand;
  }
  return deal;
}

function boardsOn(html: string): number[] {
  return [...new Set([...html.matchAll(/board_number=(\d+)/g)].map((m) => Number(m[1])))].filter((n) => n > 0).sort((a, b) => a - b);
}

/** Every round with its boards, found by opening board 1 of round 1, 2, 3… until a round has no deal. */
export async function loadGoodLuck(address: string, proxy: string) {
  const boards: GlBoard[] = [];
  const first = new Map<string, Deal>();
  for (let round = 1; round <= 30; round++) {
    const html = await page(travellerUrl(address, round, 1), proxy);
    const deal = dealFromSheet(html);
    if (!deal) break;
    first.set(`${round}-1`, deal);
    for (const number of boardsOn(html)) boards.push({ round, number });
  }
  if (!boards.length) throw new Error('no boards');
  const rounds = new Set(boards.map((b) => b.round)).size;
  const name = new URL(address.trim()).pathname.split('/').filter(Boolean).slice(-2, -1)[0] ?? '';
  return {
    name,
    labels: boards.map((b) => (rounds > 1 ? `${b.round}. kolo · ` : '') + `#${b.number}`),
    load: async (i: number): Promise<Deal> => {
      const b = boards[i]!;
      const cached = first.get(`${b.round}-${b.number}`);
      if (cached) return cached;
      const deal = dealFromSheet(await page(travellerUrl(address, b.round, b.number), proxy));
      if (!deal) throw new Error('no deal');
      return deal;
    },
  };
}
