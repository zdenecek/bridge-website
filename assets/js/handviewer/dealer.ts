import { type Hand, RANKS, SEATS, SUITS, type Seat, type Vul, emptyHand } from './model';

/**
 * The script language of Hans van Staveren's Dealer, as BBO's deal source also reads it:
 *   nt = hcp(north) >= 15 and hcp(north) <= 17 and shape(north, any 4333 + any 4432 + any 5332)
 *   condition nt and shape(south, any 0xxx + any 1xxx)
 * A deal is sixteen 13-bit masks, one per player and suit in the order of SEATS and SUITS, with the
 * ace as bit 0. Everything a script can ask is a table lookup on those masks.
 */

export type ScriptError =
  | { code: 'token'; text: string; line: number }
  | { code: 'name'; text: string; line: number }
  | { code: 'unsupported'; text: string; line: number }
  | { code: 'shape'; text: string; line: number }
  | { code: 'card'; text: string; line: number }
  | { code: 'predeal'; text: string; line: number };

type Fn = (m: Uint16Array) => number;

export interface Program {
  accept: Fn;
  /** Cards given to a player beforehand, as suit * 13 + rank. */
  fixed: number[][];
  produce: number | null;
  generate: number | null;
  dealer: Seat | null;
  vul: Vul | null;
}

const MASKS = 1 << 13;
const COUNT = new Uint8Array(MASKS);
for (let m = 1; m < MASKS; m++) COUNT[m] = COUNT[m >> 1]! + (m & 1);

function fill(table: Int16Array, points: number[]) {
  for (let m = 0; m < MASKS; m++) {
    let sum = 0;
    for (let r = 0; r < 13; r++) if (m & (1 << r)) sum += points[r] ?? 0;
    table[m] = sum;
  }
}

function table(points: number[]): Int16Array {
  const t = new Int16Array(MASKS);
  fill(t, points);
  return t;
}

const top = (n: number) => Array.from({ length: n }, () => 1);
/** tens, jacks, queens, kings, aces, top2 to top5 and c13, which pt0 to pt9 also name. */
const ALT_DEFAULTS = [[0, 0, 0, 0, 1], [0, 0, 0, 1], [0, 0, 1], [0, 1], [1], top(2), top(3), top(4), top(5), [6, 4, 2, 1]];
const ALT_NAMES = ['ten', 'jack', 'queen', 'king', 'ace', 'top2', 'top3', 'top4', 'top5', 'c13'];

const LOSERS = new Int16Array(MASKS);
for (let m = 0; m < MASKS; m++) {
  const n = COUNT[m]!;
  const [a, k, q] = [m & 1, (m >> 1) & 1, (m >> 2) & 1];
  LOSERS[m] = n === 0 ? 0 : n === 1 ? 1 - a : n === 2 ? 2 - a - k : 3 - a - k - q;
}

const COMPASS = new Map([['north', 0], ['east', 1], ['south', 2], ['west', 3]]);
const SUIT_NAMES = new Map([['spade', 0], ['heart', 1], ['diamond', 2], ['club', 3]]);
const VULS = new Map<string, Vul>([['none', 'None'], ['ns', 'NS'], ['ew', 'EW'], ['all', 'All'], ['both', 'All']]);
const STATEMENTS = ['generate', 'produce', 'vulnerable', 'dealer', 'predeal', 'pointcount', 'altcount', 'condition', 'action'];
const UNSUPPORTED = ['cccc', 'quality', 'trick', 'score', 'imp'];
const singular = (name: string) => name.toLowerCase().replace(/^(spade|heart|diamond|club|control|loser|jack|queen|king|ace|ten|trick|imp)s$/, '$1');

interface Token { type: 'num' | 'id' | 'op' | 'str' | 'end'; text: string; line: number }

class Fail extends Error {
  constructor(readonly error: ScriptError) { super(error.code); }
}

class Scanner {
  pos = 0;
  line = 1;
  constructor(readonly src: string) {}

  private blank() {
    for (;;) {
      const rest = this.src.slice(this.pos);
      const m = rest.match(/^(\s+|#[^\n]*|\/\/[^\n]*|\/\*[\s\S]*?(\*\/|$))/);
      if (!m) return;
      this.line += m[0].split('\n').length - 1;
      this.pos += m[0].length;
    }
  }

  next(): Token {
    this.blank();
    const rest = this.src.slice(this.pos);
    const line = this.line;
    if (!rest) return { type: 'end', text: '', line };
    const m = rest.match(/^(\d+)|^([A-Za-z_]\w*)|^("[^"\n]*"?)|^(&&|\|\||==|!=|<=|>=|.)/)!;
    this.pos += m[0].length;
    return { type: m[1] ? 'num' : m[2] ? 'id' : m[3] ? 'str' : 'op', text: m[0], line };
  }

  peek(ahead = 1): Token {
    const [pos, line] = [this.pos, this.line];
    let tok = this.next();
    for (let i = 1; i < ahead; i++) tok = this.next();
    [this.pos, this.line] = [pos, line];
    return tok;
  }

  /** The text up to the closing bracket, which shapes and cards need as written. */
  raw(): string {
    const end = this.src.indexOf(')', this.pos);
    const text = this.src.slice(this.pos, end < 0 ? undefined : end);
    this.line += text.split('\n').length - 1;
    this.pos = end < 0 ? this.src.length : end + 1;
    return text;
  }
}

function shapeTable(text: string, line: number): Uint8Array {
  const allowed = new Uint8Array(14 * 14 * 14);
  const terms = [...text.matchAll(/\s*([+-])?\s*(any\s+)?([0-9x]{4})(?![0-9a-z])/gi)];
  if (!terms.length || terms.map((t) => t[0]).join('').trim() !== text.trim()) throw new Fail({ code: 'shape', text: text.trim(), line });
  const permute = (rest: number[]): number[][] => (rest.length < 2 ? [rest] : rest.flatMap((x, i) => permute(rest.filter((_, j) => j !== i)).map((p) => [x, ...p])));
  const orders = permute([0, 1, 2, 3]);
  for (let s = 0; s <= 13; s++) for (let h = 0; s + h <= 13; h++) for (let d = 0; s + h + d <= 13; d++) {
    const len = [s, h, d, 13 - s - h - d];
    let ok = 0;
    for (const [, sign, any, pattern] of terms) {
      const fits = (any ? orders : [orders[0]!]).some((o) => o.every((suit, i) => /x/i.test(pattern![i]!) || Number(pattern![i]) === len[suit]));
      if (fits) ok = sign === '-' ? 0 : 1;
    }
    allowed[s * 196 + h * 14 + d] = ok;
  }
  return allowed;
}

function cardId(text: string, line: number): number {
  const src = text.trim().toUpperCase().replace('10', 'T');
  const suitFirst = src.match(/^([SHDC])([AKQJT2-9])$/);
  const rankFirst = src.match(/^([AKQJT2-9])([SHDC])$/);
  const suit = suitFirst?.[1] ?? rankFirst?.[2];
  const rank = suitFirst?.[2] ?? rankFirst?.[1];
  if (!suit || !rank) throw new Fail({ code: 'card', text: text.trim(), line });
  return 'SHDC'.indexOf(suit) * 13 + RANKS.indexOf(rank);
}

export function compile(src: string): Program | { error: ScriptError } {
  const sc = new Scanner(src);
  const hcp = table([4, 3, 2, 1]);
  const alt = ALT_DEFAULTS.map(table);
  const controls = table([2, 1]);
  const vars = new Map<string, Fn>();
  const program: Program = { accept: () => 1, fixed: [[], [], [], []], produce: null, generate: null, dealer: null, vul: null };

  const bad = (tok: Token): never => { throw new Fail({ code: 'token', text: tok.type === 'end' ? '' : tok.text, line: tok.line }); };
  const expect = (text: string) => { const tok = sc.next(); if (tok.text !== text) bad(tok); };
  const number = () => { const tok = sc.next(); return tok.type === 'num' ? Number(tok.text) : bad(tok); };
  const compass = () => { const tok = sc.next(); return COMPASS.get(tok.text.toLowerCase()) ?? bad(tok); };
  const numbers = () => {
    const list: number[] = [];
    while (sc.peek().type === 'num') {
      list.push(number());
      if (sc.peek().text === ',') sc.next();
    }
    return list;
  };

  /** A count over one hand, or over one suit of it when a suit follows. */
  const counted = (t: Int16Array): Fn => {
    expect('(');
    const b = compass() * 4;
    if (sc.peek().text === ',') {
      sc.next();
      const tok = sc.next();
      const i = b + (SUIT_NAMES.get(singular(tok.text)) ?? bad(tok));
      expect(')');
      return (m) => t[m[i]!]!;
    }
    expect(')');
    return (m) => t[m[b]!]! + t[m[b + 1]!]! + t[m[b + 2]!]! + t[m[b + 3]!]!;
  };

  const call = (tok: Token): Fn => {
    const name = singular(tok.text);
    if (SUIT_NAMES.has(name)) {
      expect('(');
      const i = compass() * 4 + SUIT_NAMES.get(name)!;
      expect(')');
      return (m) => COUNT[m[i]!]!;
    }
    if (name === 'hcp') return counted(hcp);
    if (name === 'control') return counted(controls);
    if (name === 'loser') return counted(LOSERS);
    const pt = name.match(/^pt(\d)$/);
    if (pt || ALT_NAMES.includes(name)) return counted(alt[pt ? Number(pt[1]) : ALT_NAMES.indexOf(name)]!);
    if (name === 'shape') {
      expect('(');
      const b = compass() * 4;
      expect(',');
      const allowed = shapeTable(sc.raw(), tok.line);
      return (m) => allowed[COUNT[m[b]!]! * 196 + COUNT[m[b + 1]!]! * 14 + COUNT[m[b + 2]!]!]!;
    }
    if (name === 'hascard') {
      expect('(');
      const b = compass() * 4;
      expect(',');
      const card = cardId(sc.raw(), tok.line);
      const [i, bit] = [b + Math.floor(card / 13), 1 << (card % 13)];
      return (m) => (m[i]! & bit ? 1 : 0);
    }
    if (['and', 'or', 'not'].includes(name)) bad(tok);
    if (UNSUPPORTED.includes(name)) throw new Fail({ code: 'unsupported', text: tok.text, line: tok.line });
    const value = vars.get(tok.text);
    if (!value) throw new Fail({ code: 'name', text: tok.text, line: tok.line });
    return value;
  };

  const word = (tok: Token, ...words: string[]) => words.includes(tok.type === 'id' ? tok.text.toLowerCase() : tok.text);
  const binary = (operand: () => Fn, ops: Record<string, (a: number, b: number) => number>, alias: Record<string, string> = Object.create(null)) => (): Fn => {
    let left = operand();
    for (;;) {
      const tok = sc.peek();
      const key = alias[tok.text.toLowerCase()] ?? tok.text;
      const op = Object.hasOwn(ops, key) && tok.type !== 'str' ? ops[key] : undefined;
      if (!op) return left;
      sc.next();
      const [a, b] = [left, operand()];
      left = (m) => op(a(m), b(m));
    }
  };
  const primary = (): Fn => {
    const tok = sc.next();
    if (tok.type === 'num') { const n = Number(tok.text); return () => n; }
    if (tok.text === '(') { const inner = ternary(); expect(')'); return inner; }
    return tok.type === 'id' ? call(tok) : bad(tok);
  };
  const unary = (): Fn => {
    const tok = sc.peek();
    if (word(tok, '!', 'not')) { sc.next(); const a = unary(); return (m) => (a(m) ? 0 : 1); }
    if (tok.text === '-') { sc.next(); const a = unary(); return (m) => -a(m); }
    return primary();
  };
  const product = binary(unary, { '*': (a, b) => a * b, '/': (a, b) => (b ? Math.floor(a / b) : 0), '%': (a, b) => (b ? a % b : 0) });
  const sum = binary(product, { '+': (a, b) => a + b, '-': (a, b) => a - b });
  const order = binary(sum, { '<': (a, b) => +(a < b), '<=': (a, b) => +(a <= b), '>': (a, b) => +(a > b), '>=': (a, b) => +(a >= b) });
  const equal = binary(order, { '==': (a, b) => +(a === b), '!=': (a, b) => +(a !== b) });
  const both = binary(equal, { '&&': (a, b) => +(!!a && !!b) }, Object.assign(Object.create(null), { and: '&&' }));
  const either = binary(both, { '||': (a, b) => +(!!a || !!b) }, Object.assign(Object.create(null), { or: '||' }));
  function ternary(): Fn {
    const test = either();
    if (sc.peek().text !== '?') return test;
    sc.next();
    const yes = ternary();
    expect(':');
    const no = ternary();
    return (m) => (test(m) ? yes(m) : no(m));
  }

  const starts = () => {
    const tok = sc.peek();
    return tok.type === 'end' || (tok.type === 'id' && (STATEMENTS.includes(tok.text.toLowerCase()) || sc.peek(2).text === '='));
  };
  const predeal = (line: number) => {
    while (COMPASS.has(sc.peek().text.toLowerCase())) {
      const seat = compass();
      if (sc.peek().text === ',') sc.next();
      for (;;) {
        const tok = sc.next();
        const holding = tok.text.toUpperCase().replace(/10/g, 'T');
        if (tok.type !== 'id' || !/^[SHDC][AKQJT2-9]*$/.test(holding)) bad(tok);
        for (const rank of holding.slice(1)) program.fixed[seat]!.push('SHDC'.indexOf(holding[0]!) * 13 + RANKS.indexOf(rank));
        if (sc.peek().text !== ',') break;
        sc.next();
        if (COMPASS.has(sc.peek().text.toLowerCase())) break;
      }
    }
    const all = program.fixed.flat();
    if (program.fixed.some((cards) => cards.length > 13) || new Set(all).size !== all.length) throw new Fail({ code: 'predeal', text: '', line });
  };

  try {
    for (let tok = sc.peek(); tok.type !== 'end'; tok = sc.peek()) {
      const key = tok.type === 'id' ? tok.text.toLowerCase() : '';
      if (tok.type === 'id' && sc.peek(2).text === '=') {
        sc.next();
        sc.next();
        vars.set(tok.text, ternary());
      } else if (!STATEMENTS.includes(key)) {
        program.accept = ternary();
      } else {
        sc.next();
        if (key === 'generate') program.generate = number();
        else if (key === 'produce') program.produce = number();
        else if (key === 'dealer') program.dealer = SEATS[compass()]!;
        else if (key === 'vulnerable') { const v = sc.next(); program.vul = VULS.get(v.text.toLowerCase()) ?? bad(v); }
        else if (key === 'predeal') predeal(tok.line);
        else if (key === 'pointcount') fill(hcp, numbers());
        else if (key === 'altcount') { const n = number(); fill(alt[n] ?? bad(tok), numbers()); }
        else if (key === 'condition') program.accept = ternary();
        else while (!starts()) sc.next();
      }
    }
  } catch (e) {
    if (e instanceof Fail) return { error: e.error };
    throw e;
  }
  return program;
}

/**
 * Deals at random until enough deals pass the script, the script's own limit of tries is reached
 * or the time runs out, so it can come back with fewer deals than asked for.
 */
export async function run(program: Program, count: number, ms = 5000): Promise<Record<Seat, Hand>[]> {
  const taken = new Set(program.fixed.flat());
  const free = Uint8Array.from([...Array(52).keys()].filter((c) => !taken.has(c)));
  const base = new Uint16Array(16);
  program.fixed.forEach((cards, seat) => cards.forEach((c) => (base[seat * 4 + Math.floor(c / 13)]! |= 1 << (c % 13))));
  const need = program.fixed.map((cards) => 13 - cards.length);
  const masks = new Uint16Array(16);
  const found: Record<Seat, Hand>[] = [];
  const end = Date.now() + ms;
  let tries = program.generate ?? 20_000_000;
  while (found.length < count && tries > 0 && Date.now() < end) {
    const pause = Date.now() + 40;
    while (found.length < count && tries-- > 0 && Date.now() < pause) {
      for (let i = free.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const c = free[i]!;
        free[i] = free[j]!;
        free[j] = c;
      }
      masks.set(base);
      for (let seat = 0, k = 0; seat < 4; seat++) {
        for (const stop = k + need[seat]!; k < stop; k++) masks[seat * 4 + Math.floor(free[k]! / 13)]! |= 1 << (free[k]! % 13);
      }
      if (!program.accept(masks)) continue;
      const hands = { N: emptyHand(), E: emptyHand(), S: emptyHand(), W: emptyHand() };
      SEATS.forEach((seat, p) => SUITS.forEach((suit, s) => {
        hands[seat][suit] = [...RANKS].filter((_, r) => masks[p * 4 + s]! & (1 << r)).join('');
      }));
      found.push(hands);
    }
    await new Promise((r) => setTimeout(r));
  }
  return found;
}
