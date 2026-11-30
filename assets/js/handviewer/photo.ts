import { type Hand, SEATS, type Seat, VULS, type Vul, emptyHand, parseHand } from './model';

/** The photo as a JPEG no larger than 1600 px, which is plenty to read cards and quick to send. */
async function shrink(file: Blob): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.88);
}

/** Sends the photo to the deal-photo Worker, which reads it with a vision model on Workers AI. */
export async function readPhoto(url: string, file: Blob): Promise<string> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ image: await shrink(file) }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || typeof body.text !== 'string') throw new Error(body.error || `HTTP ${res.status}`);
  return body.text;
}

export interface PhotoDeal {
  hands: Record<Seat, Hand>;
  /** Seats the photo did not show or that could not be read. */
  unread: Seat[];
  board: number | null;
  dealer: Seat | null;
  vul: Vul | null;
}

/** Reads the model's answer: "N: S AKQ2 H K73 D T98 C 654" per seat, then BOARD, DEALER and VUL lines. */
export function parsePhotoText(text: string): PhotoDeal {
  const hands = { N: emptyHand(), E: emptyHand(), S: emptyHand(), W: emptyHand() };
  const unread: Seat[] = [];
  const line = (key: string) => text.match(new RegExp(`^\\s*${key}\\s*:\\s*(.*)$`, 'im'))?.[1]?.trim() ?? '';
  for (const seat of SEATS) {
    const value = line(seat);
    const parsed = value && !value.includes('?') ? parseHand(value) : null;
    if (parsed && 'hand' in parsed) hands[seat] = parsed.hand;
    else unread.push(seat);
  }
  const board = Number(line('BOARD').replace(/\D/g, '')) || null;
  const dealer = line('DEALER').toUpperCase() as Seat;
  const vul = VULS.find((v) => v.toLowerCase() === line('VUL').toLowerCase()) ?? null;
  return { hands, unread, board, dealer: SEATS.includes(dealer) ? dealer : null, vul };
}
