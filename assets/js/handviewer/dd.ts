import { connectDdsWorker } from 'bridge-dds-wasm/client';
import type { DdTable, Par } from 'bridge-dds-wasm';
import { type Deal, toPbn } from './model';

export type { DdTable, Par };
export interface Analysis { table: DdTable; par: Par }

type Client = ReturnType<typeof connectDdsWorker>;

/** One solver worker for the page, started on first use; calls run one after another. */
export function ddSolver(workerUrl: string) {
  let client: Client | null = null;
  const connect = () => (client ??= connectDdsWorker(new Worker(workerUrl, { type: 'module' })));
  const tables = new Map<string, Analysis>();

  /** Table and par; null when a newer request came in meanwhile. */
  let latest = '';
  async function analyse(deal: Deal): Promise<Analysis | null> {
    const key = `${toPbn(deal)}|${deal.dealer}|${deal.vul}`;
    latest = key;
    const hit = tables.get(key);
    if (hit) return hit;
    const result = await connect().analyse(toPbn(deal), { dealer: deal.dealer, vulnerability: deal.vul });
    tables.set(key, result);
    return key === latest ? result : null;
  }

  return { analyse, client: connect };
}
