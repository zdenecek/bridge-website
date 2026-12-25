import { type Program, type RunOptions, type RunResult, run } from './dealer';

function merge(parts: RunResult[], keep: number): RunResult {
  const produced = parts.reduce((n, p) => n + p.produced, 0);
  return {
    deals: parts.flatMap((p) => p.deals).slice(0, keep),
    produced,
    tried: parts.reduce((n, p) => n + p.tried, 0),
    stats: parts[0]!.stats.map((first, i) => {
      const all = parts.map((p) => p.stats[i]!);
      if (first.kind === 'average') return { ...first, mean: produced ? all.reduce((sum, st, j) => sum + (st as typeof first).mean * parts[j]!.produced, 0) / produced : 0 };
      if (first.kind === 'frequency') return { ...first, counts: first.counts.map((_, k) => all.reduce((n, st) => n + (st as typeof first).counts[k]!, 0)) };
      return { ...first, counts: first.counts.map((row, k) => row.map((_, l) => all.reduce((n, st) => n + (st as typeof first).counts[k]![l]!, 0))) };
    }),
  };
}

/**
 * Runs a script here, or, when it asks for double dummy tricks, in a few workers at once that each
 * make a share of the deals.
 */
export async function runScript(src: string, program: Program, count: number, options: RunOptions, workerUrl: string | undefined): Promise<RunResult> {
  if (!program.usesDd) return run(program, count, options);
  if (!workerUrl) throw new Error('no worker for double dummy scripts');
  const { ms = 5000, keep = count, onProgress, stop } = options;
  const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1, count));
  const workers = Array.from({ length: n }, () => new Worker(workerUrl, { type: 'module' }));
  const seen = workers.map(() => [0, 0] as [number, number]);
  const watch = setInterval(() => { if (stop?.()) workers.forEach((w) => w.postMessage({ type: 'stop' })); }, 100);
  try {
    const parts = await Promise.all(workers.map((worker, i) => new Promise<RunResult>((resolve, reject) => {
      worker.onerror = (e) => reject(new Error(e.message));
      worker.onmessage = (e: MessageEvent<{ type: 'progress'; produced: number; tried: number } | { type: 'done'; result: RunResult }>) => {
        if (e.data.type === 'done') return resolve(e.data.result);
        seen[i] = [e.data.produced, e.data.tried];
        onProgress?.(seen.reduce((sum, s) => sum + s[0], 0), seen.reduce((sum, s) => sum + s[1], 0));
      };
      worker.postMessage({ type: 'run', src, count: Math.floor(count / n) + (i < count % n ? 1 : 0), ms, keep });
    })));
    return merge(parts, keep);
  } finally {
    clearInterval(watch);
    workers.forEach((w) => w.terminate());
  }
}
