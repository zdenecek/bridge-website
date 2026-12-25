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

export const STAT_EXAMPLES: Record<string, string> = {
  ntPoints: `# What does partner hold opposite a 15-17 notrump?
opener = hcp(north) >= 15 and hcp(north) <= 17 and shape{north, (4333) + (4432) + (5332)}
condition opener
action
  average "South's points" hcp(south),
  frequency "South's points" (hcp(south), 0, 20),
  frequency "Combined points" (hcp(north) + hcp(south), 15, 37)
`,
  fit: `# How often do North-South have an eight-card major fit?
fit = spades(north) + spades(south) >= 8 or hearts(north) + hearts(south) >= 8
action
  average "Share of deals with a major fit" fit,
  frequency "Longest combined major" (
    spades(north) + spades(south) > hearts(north) + hearts(south) ? spades(north) + spades(south) : hearts(north) + hearts(south), 4, 13)
`,
  gameSwing: `# What is bidding a vulnerable game worth in IMPs?
# It makes ten tricks with probability p; change the number to try other odds.
made = score(vul, x4S, 10) - score(vul, x3S, 10)
down = score(vul, x4S, 9) - score(vul, x3S, 9)
action
  average "IMPs won when the game makes" imps(made),
  average "IMPs lost when it goes down" imps(down)
`,
  weakTwoShape: `# Shapes of a weak two in spades, against the other major
condition hcp(west) >= 6 and hcp(west) <= 10 and shape{west, 6s(xxx)} and quality(west, spades) >= 250
action
  frequency "Hearts by diamonds" (hearts(west), 0, 4, diamonds(west), 0, 5),
  average "Losers" losers(west)
`,
};

STAT_EXAMPLES.gameOdds = `# How often does 3NT make double dummy with 25 points and two balanced hands?
produce 300
balanced = shape{north, (4333) + (4432) + (5332)} and shape{south, (4333) + (4432) + (5332)}
condition balanced and hcp(north) + hcp(south) == 25
action
  average "3NT makes" tricks(north, notrumps) >= 9,
  frequency "Tricks in notrump" (tricks(north, notrumps), 5, 13),
  average "Score not vulnerable" score(nv, x3N, tricks(north, notrumps))
`;
EXAMPLES.thinGame = `# Thin games: 4S makes double dummy on at most 22 points
produce 8
condition spades(north) + spades(south) >= 9 and hcp(north) + hcp(south) <= 22 and tricks(north, spades) >= 10
`;
