import { SEATS, SUITS, type Seat, type Suit } from './model';

export const SHAPES = ['', 'bal', 'unbal', 'short', 'major5', 'suit6'] as const;
export type Shape = (typeof SHAPES)[number];
export type Range = [number, number];

/** What one player's hand has to look like; an untouched rule allows any hand. */
export interface Rule {
  hcp: Range;
  len: Record<Suit, Range>;
  shape: Shape;
}

export function anyRule(): Rule {
  return { hcp: [0, 37], len: { S: [0, 13], H: [0, 13], D: [0, 13], C: [0, 13] }, shape: '' };
}

/** "15-17", "5+", "3", "2-" (at most two) or nothing for any; null when it is none of these. */
export function parseRange(text: string, max: number): Range | null {
  const src = text.replace(/\s+/g, '').replace(/[–—]/g, '-');
  if (!src) return [0, max];
  const m = src.match(/^(\d+)(?:(\+)|(-)(\d+)?)?$/);
  if (!m) return null;
  const a = Number(m[1]);
  const range: Range = m[2] ? [a, max] : m[3] ? (m[4] ? [a, Number(m[4])] : [0, a]) : [a, a];
  return range[0] <= range[1] && range[1] <= max ? range : null;
}

const COMPASS: Record<Seat, string> = { N: 'north', E: 'east', S: 'south', W: 'west' };
const SUIT_NAME: Record<Suit, string> = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };

/** The rules as a Dealer script, which is what the generator runs and what a teacher can take further. */
export function ruleScript(rules: Record<Seat, Rule>): string {
  const lines: string[] = [];
  for (const seat of SEATS) {
    const who = COMPASS[seat];
    const rule = rules[seat];
    const range = (what: string, [min, max]: Range, top: number) => {
      if (min === max) lines.push(`${what} == ${min}`);
      else {
        if (min > 0) lines.push(`${what} >= ${min}`);
        if (max < top) lines.push(`${what} <= ${max}`);
      }
    };
    range(`hcp(${who})`, rule.hcp, 37);
    for (const suit of SUITS) range(`${SUIT_NAME[suit]}(${who})`, rule.len[suit], 13);
    const balanced = `shape(${who}, any 4333 + any 4432 + any 5332)`;
    const longest = (n: number, suits: Suit[]) => `(${suits.map((s) => `${SUIT_NAME[s]}(${who}) >= ${n}`).join(' or ')})`;
    if (rule.shape === 'bal') lines.push(balanced);
    if (rule.shape === 'unbal') lines.push(`not ${balanced}`);
    if (rule.shape === 'short') lines.push(`shape(${who}, any 0xxx + any 1xxx)`);
    if (rule.shape === 'major5') lines.push(longest(5, ['S', 'H']));
    if (rule.shape === 'suit6') lines.push(longest(6, [...SUITS]));
  }
  return `condition\n  ${lines.length ? lines.join(' and\n  ') : '1'}\n`;
}

export const EXAMPLES: Record<string, string> = {
  ntShort: `produce 8
opener = hcp(north) >= 15 and hcp(north) <= 17 and shape(north, any 4333 + any 4432 + any 5332)
shortness = shape(south, any 0xxx + any 1xxx)
condition opener and shortness and hcp(south) >= 8
`,
  weakTwo: `dealer west
weak2s = spades(west) == 6 and hearts(west) < 4 and top5(west, spades) >= 2
weak2h = hearts(west) == 6 and spades(west) < 4 and top5(west, hearts) >= 2
condition hcp(west) >= 6 and hcp(west) <= 10 and (weak2s or weak2h)
`,
  slam: `total = hcp(north) + hcp(south)
majorfit = spades(north) + spades(south) >= 8 or hearts(north) + hearts(south) >= 8
condition total >= 31 and total <= 34 and majorfit
`,
  predeal: `predeal south SAQ542, HKJ87, D32, CAK
condition hcp(north) >= 6 and hcp(north) <= 9 and spades(north) >= 3
`,
};
