import type { Deal } from './model';
import { dealFromLin } from './goodluck';

export function isBridgeWebs(address: string): boolean {
  try {
    return /(^|\.)bridgewebs\.com$/i.test(new URL(address.trim()).hostname);
  } catch {
    return false;
  }
}

/**
 * Every board of a BridgeWebs event, from its results address (…bw.cgi?…&event=20230121_1&club=eburesults).
 * The travellers come in one file, through the Worker, since BridgeWebs does not let other sites read it;
 * each row's BBO LIN holds the deal, and the first row of each board is used.
 */
export async function loadBridgeWebs(address: string, proxy: string) {
  const params = new URL(address.trim()).searchParams;
  const club = params.get('club') ?? '';
  const event = params.get('event') ?? params.get('ekey') ?? '';
  if (!club || !event || !proxy) throw new Error('club and event needed');
  const res = await fetch(`${proxy}/bw?club=${encodeURIComponent(club)}&event=${encodeURIComponent(event)}&msec=${params.get('msec') ?? '1'}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const xml: string = (await res.json()).xml;
  const deals = new Map<number, Deal>();
  for (const row of xml.match(/md\|[^<]*/g) ?? []) {
    const deal = dealFromLin(decodeURIComponent(row.replace(/\+/g, ' ')));
    if (deal?.board && !deals.has(deal.board)) deals.set(deal.board, deal);
  }
  const list = [...deals.values()].sort((a, b) => a.board! - b.board!);
  if (!list.length) throw new Error('no boards');
  return {
    name: `${club} ${event}`,
    labels: list.map((d) => `#${d.board}`),
    load: async (i: number) => list[i]!,
  };
}
