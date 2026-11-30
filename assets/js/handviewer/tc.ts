import { type Deal, type Hand, SEATS, type Seat, type Vul, emptyDeal, sortRanks } from './model';

/** One board of a Tournament Calculator online presentation: the file it is in and its number as played. */
export interface TcBoard {
  file: number;
  number: number;
}

export interface TcPresentation {
  base: string;
  name: string;
  boards: TcBoard[];
}

const VUL: Vul[] = ['None', 'NS', 'EW', 'All'];
const SUIT_KEYS = { S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs' } as const;

/** The presentation's folder from any of its addresses: with #hash, index.html, or the folder itself. */
export function presentationBase(address: string): string {
  const url = new URL(address.trim());
  url.hash = '';
  url.search = '';
  url.pathname = url.pathname.replace(/\/[^/]*\.(html?|php|json)$/i, '/').replace(/\/?$/, '/');
  return url.toString();
}

/** Reads a file directly, or through the Worker when the presentation's server does not let other sites read it. */
async function getJson(url: string, proxy: string): Promise<any> {
  proxy &&= `${proxy}/tc`;
  try {
    const res = await fetch(url);
    if (res.ok) return await res.json();
  } catch {
    /* blocked for other sites, try the Worker */
  }
  if (!proxy) throw new Error('unreadable');
  const res = await fetch(`${proxy}?url=${encodeURIComponent(url)}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function loadPresentation(address: string, proxy: string): Promise<TcPresentation> {
  const base = presentationBase(address);
  const settings = await getJson(base + 'settings.json', proxy);
  const files: number[] = settings.BoardsNumbers ?? [];
  const played: number[] = settings.BoardsNumbersAsPlayed ?? files;
  if (!files.length) throw new Error('no boards');
  return { base, name: settings.FullName ?? '', boards: files.map((file, i) => ({ file, number: played[i] ?? file })) };
}

function hand(record: Record<string, string>): Hand {
  const out = { S: '', H: '', D: '', C: '' };
  for (const [suit, key] of Object.entries(SUIT_KEYS)) out[suit as 'S'] = sortRanks((record[key] ?? '').toUpperCase().replace(/10/g, 'T'));
  return out;
}

export async function loadTcBoard(p: TcPresentation, board: TcBoard, proxy: string): Promise<Deal> {
  const data = await getJson(`${p.base}p${board.file}.json`, proxy);
  const record = data.ScoringGroups?.[0]?.Distribution?._handRecord;
  if (!record) throw new Error('no hands');
  const deal = emptyDeal(board.number);
  deal.hands = Object.fromEntries(SEATS.map((s) => [s, hand(record[`Hand${s}`] ?? {})])) as Record<Seat, Hand>;
  deal.vul = VUL[record.Vulnerability] ?? deal.vul;
  return deal;
}

/** A presentation as the hand viewer uses it: a name, a label per board and a way to load each board. */
export interface Presentation {
  name: string;
  labels: string[];
  load: (i: number) => Promise<Deal>;
}

export async function openTc(address: string, proxy: string, boardLabel: string): Promise<Presentation> {
  const p = await loadPresentation(address, proxy);
  const repeated = p.boards.length > new Set(p.boards.map((b) => b.number)).size;
  const seen = new Map<number, number>();
  const labels = p.boards.map((b) => {
    const n = (seen.get(b.number) ?? 0) + 1;
    seen.set(b.number, n);
    return `${boardLabel} ${b.number}${repeated ? ` (${n}.)` : ''}`;
  });
  return { name: p.name, labels, load: (i) => loadTcBoard(p, p.boards[i]!, proxy) };
}
