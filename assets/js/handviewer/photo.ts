import { type Hand, RANKS, SEATS, type Seat, SUITS, type Vul, emptyHand, handSize, handToString, parseHand, sortRanks } from './model';

type Box = { x: number; y: number; w: number; h: number };

/** A part of the photo as a JPEG no larger than 1600 px, which is plenty to read cards and quick to send. */
function crop(bitmap: ImageBitmap, box: Box): string {
  const scale = Math.min(1, 1600 / Math.max(box.w, box.h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(box.w * scale);
  canvas.height = Math.round(box.h * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, box.x, box.y, box.w, box.h, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.88);
}

async function ask(url: string, image: string): Promise<string> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ image }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || typeof body.text !== 'string') throw new Error(body.error || `HTTP ${res.status}`);
  return body.text;
}

export interface PhotoDeal {
  title: string | null;
  hands: Record<Seat, Hand>;
  /** Seats the photo did not show or that could not be read. */
  unread: Seat[];
  board: number | null;
  dealer: Seat | null;
  vul: Vul | null;
}

const VUL_WORDS: Record<string, Vul> = { none: 'None', love: 'None', ns: 'NS', ew: 'EW', all: 'All', both: 'All' };

/** One hand as the model wrote it, forgiving spaced tens ("1 0"), suit symbols and stray characters. */
function readHand(value: string): Hand | null {
  if (!value || value.includes('?')) return null;
  const text = value.replace(/1\s*0/g, 'T').replace(/[^AKQJT2-9SHDC♠♥♦♣\s-]/gi, ' ');
  const parsed = parseHand(text);
  return 'hand' in parsed && handSize(parsed.hand) ? parsed.hand : null;
}

/** The model names hands by where they are printed, which it gets right far more often than compass letters. */
const PLACES: Record<Seat, string> = { N: 'TOP', E: 'RIGHT', S: 'BOTTOM', W: 'LEFT' };

/** With three full hands read, the fourth, missing or short, gets every card they do not hold. */
function completeFourth(hands: Record<Seat, Hand>, unread: Seat[]) {
  const short = SEATS.filter((s) => handSize(hands[s]) !== 13);
  if (short.length !== 1) return;
  const seat = short[0]!;
  const cards = SEATS.flatMap((s) => SUITS.flatMap((suit) => [...hands[s][suit]].map((r) => suit + r)));
  const held = new Set(cards);
  if (held.size !== cards.length || handSize(hands[seat]) > 13) return;
  const others = new Set(SEATS.filter((s) => s !== seat).flatMap((s) => SUITS.flatMap((suit) => [...hands[s][suit]].map((r) => suit + r))));
  for (const suit of SUITS) hands[seat][suit] = sortRanks([...RANKS].filter((r) => !others.has(suit + r)).join(''));
  if (unread.includes(seat)) unread.splice(unread.indexOf(seat), 1);
}

function readBlock(block: string): PhotoDeal {
  const line = (key: string) => block.match(new RegExp(`^\\s*${key}\\s*:\\s*(.*)$`, 'im'))?.[1]?.trim() ?? '';
  const hands = { N: emptyHand(), E: emptyHand(), S: emptyHand(), W: emptyHand() };
  const unread: Seat[] = [];
  for (const seat of SEATS) {
    const hand = readHand(line(PLACES[seat]) || line(seat));
    if (hand) hands[seat] = hand;
    else unread.push(seat);
  }
  completeFourth(hands, unread);
  const title = line('TITLE').replace(/^#+\s*/, '');
  const dealer = line('DEALER').toUpperCase().charAt(0) as Seat;
  const vulWord = line('VUL').toLowerCase().match(/none|love|ns|ew|all|both/)?.[0];
  const numbered = /^(board\s*)?\d+$/i.test(title);
  return {
    title: title && title !== '?' && !numbered ? title : null,
    hands,
    unread,
    board: Number(line('BOARD').replace(/\D/g, '')) || (numbered ? Number(title.replace(/\D/g, '')) : null),
    dealer: SEATS.includes(dealer) ? dealer : null,
    vul: vulWord ? VUL_WORDS[vulWord]! : null,
  };
}

/** Every deal in the model's answer: blocks from DEAL to END, or the whole answer as one deal. */
export function parsePhotoText(text: string): PhotoDeal[] {
  const blocks = text.split(/^\s*DEAL\s*$/im).slice(1).map((b) => b.split(/^\s*END\s*$/im)[0]!);
  return (blocks.length ? blocks : [text]).map(readBlock).filter((d) => d.unread.length < 4);
}

const handKeys = (d: PhotoDeal) => SEATS.filter((s) => !d.unread.includes(s)).map((s) => s + handToString(d.hands[s]));

/** Two readings of the same diagram share a title or at least two identical hands. */
function same(a: PhotoDeal, b: PhotoDeal): boolean {
  if (a.title && b.title) return a.title.toLowerCase() === b.title.toLowerCase();
  const keys = new Set(handKeys(a));
  return handKeys(b).filter((k) => keys.has(k)).length >= 2;
}

function merge(lists: PhotoDeal[][]): PhotoDeal[] {
  const out: PhotoDeal[] = [];
  for (const deal of lists.flat()) {
    const i = out.findIndex((d) => same(d, deal));
    if (i < 0) out.push(deal);
    else if (deal.unread.length < out[i]!.unread.length) out[i] = deal;
  }
  return out;
}

/**
 * Reads the photo with the deal-photo Worker. A page with several diagrams is read again as two
 * overlapping halves, which the model reads much more accurately, and the readings are merged.
 */
export async function readPhoto(url: string, file: Blob, progress: (step: number, of: number) => void): Promise<PhotoDeal[]> {
  const bitmap = await createImageBitmap(file);
  const { width: w, height: h } = bitmap;
  const tall = h > w * 1.15 && h >= 900;
  const parts: Box[] = tall ? [{ x: 0, y: 0, w, h: Math.round(h * 0.6) }, { x: 0, y: Math.round(h * 0.4), w, h: Math.round(h * 0.6) }] : [];
  let done = 0;
  const of = 1 + parts.length;
  const read = async (box: Box) => {
    const image = crop(bitmap, box);
    const text = await ask(url, image).catch(() => ask(url, image));
    progress(++done, of);
    return parsePhotoText(text);
  };
  progress(0, of);
  // One request at a time: the free tier runs about two at once and lets a third time out.
  let failure: unknown = null;
  const wholeDeals = await read({ x: 0, y: 0, w, h }).catch((e) => ((failure = e), [] as PhotoDeal[]));
  if (!parts.length || (wholeDeals.length === 1 && !wholeDeals[0]!.unread.length)) {
    if (!wholeDeals.length && failure) throw failure;
    return wholeDeals;
  }
  const halfDeals: PhotoDeal[][] = [];
  for (const box of parts) halfDeals.push(await read(box).catch((e) => ((failure = e), [] as PhotoDeal[])));
  const deals = merge([...halfDeals, wholeDeals]);
  if (!deals.length && failure) throw failure;
  return deals;
}
