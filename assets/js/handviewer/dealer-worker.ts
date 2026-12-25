import { createDds } from 'bridge-dds-wasm';
import { compile, run } from './dealer';
import { ddSolve } from './dd-solve';

let stopped = false;

self.onmessage = async (e: MessageEvent<{ type: 'run'; src: string; count: number; ms: number; keep: number } | { type: 'stop' }>) => {
  const msg = e.data;
  if (msg.type === 'stop') {
    stopped = true;
    return;
  }
  const program = compile(msg.src);
  if ('error' in program) return;
  program.solve = ddSolve(await createDds());
  const result = await run(program, msg.count, {
    ms: msg.ms,
    keep: msg.keep,
    stop: () => stopped,
    onProgress: (produced, tried) => self.postMessage({ type: 'progress', produced, tried }),
  });
  self.postMessage({ type: 'done', result });
};
