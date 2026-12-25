import type { Dds } from 'bridge-dds-wasm';
import type { Solve } from './dealer';

const RANKS = 'AKQJT98765432';
const SEATS = ['N', 'E', 'S', 'W'] as const;
const TRUMPS = ['S', 'H', 'D', 'C', 'NT'] as const;

/** Declarer's tricks are the thirteen less the most the opening leader's side can take. */
export function ddSolve(dds: Dds): Solve {
  return (masks, declarer, strain) => {
    let deal = 'N:';
    for (let i = 0; i < 16; i++) {
      for (let r = 0; r < 13; r++) if (masks[i]! & (1 << r)) deal += RANKS[r];
      if (i < 15) deal += i % 4 === 3 ? ' ' : '.';
    }
    const { cards } = dds.solveBoard(deal, { trump: TRUMPS[strain]!, leader: SEATS[(declarer + 1) % 4]! });
    return 13 - Math.max(...cards.map((c) => c.tricks));
  };
}
