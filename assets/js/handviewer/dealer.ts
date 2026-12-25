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
  | { code: 'shape'; text: string; line: number }
  | { code: 'card'; text: string; line: number }
  | { code: 'predeal'; text: string; line: number };

type Fn = (m: Uint16Array) => number;

/** An average or a frequency table a script asks for with its action line. */
export interface Stat { kind: 'average' | 'frequency'; label: string; fn: Fn; lo: number; hi: number; fn2?: Fn; lo2: number; hi2: number }

export type StatResult =
  | { kind: 'average'; label: string; mean: number }
  /** counts has one more cell at each end, for the values below lo and above hi. */
  | { kind: 'frequency'; label: string; lo: number; hi: number; counts: number[] }
  | { kind: 'frequency2'; label: string; lo: number; hi: number; lo2: number; hi2: number; counts: number[][] };

export interface RunResult { deals: Record<Seat, Hand>[]; produced: number; tried: number; stats: StatResult[] }

export interface RunOptions {
  ms?: number;
  /** How many of the deals to hand back; the statistics count all of them. */
  keep?: number;
  onProgress?: (produced: number, tried: number) => void;
  stop?: () => boolean;
}

/** Declarer's double dummy tricks; declarer counts north 0 to west 3, strain spades 0 to notrump 4. */
export type Solve = (masks: Uint16Array, declarer: number, strain: number) => number;

export interface Program {
  /** True when the script asks for tricks(), which needs solve to be set before it runs. */
  usesDd: boolean;
  solve: Solve | null;
  accept: Fn;
  stats: Stat[];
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

const QUALITY = new Int16Array(MASKS);
/** One suit's share of cccc, without the points for short suits. */
const CCCC = new Int16Array(MASKS);
for (let m = 0; m < MASKS; m++) {
  const n = COUNT[m]!;
  const [a, k, q, j, t, nine, eight] = [0, 1, 2, 3, 4, 5, 6].map((r) => (m >> r) & 1) as [number, number, number, number, number, number, number];
  const factor = n * 10;
  const honors = a + k + q + j;
  let quality = factor * (4 * a + 3 * k + 2 * q + j);
  if (n > 6) quality += Math.min(3 - 2 * q - j, n - 6) * factor;
  else {
    if (t) quality += honors > 1 || j ? factor : factor / 2;
    if (nine && (honors === 2 || t || eight)) quality += factor / 2;
  }
  QUALITY[m] = quality;
  let value = 300 * a;
  if (k) value += n === 1 ? 50 : 200;
  if (q) value += 100 - (n === 1 ? 75 : n === 2 ? 25 : 0) - (a + k === 0 ? 25 : 0);
  if (j) value += a + k + q === 2 ? 50 : a + k + q === 1 ? 25 : 0;
  if (t) value += honors === 2 || (honors === 1 && nine) ? 25 : 0;
  CCCC[m] = value + quality;
}

const IMPS = [10, 40, 80, 120, 160, 210, 260, 310, 360, 410, 490, 590, 740, 890, 1090, 1190, 1490, 1740, 1990, 2240, 2490, 2990, 3490, 3990];
function imps(diff: number): number {
  const i = IMPS.findIndex((top) => top >= Math.abs(diff));
  return Math.sign(diff) * (i < 0 ? 24 : i);
}

/** Declarer's score for an undoubled contract; suit counts clubs 0 to notrump 4. */
function score(vul: number, suit: number, level: number, tricks: number): number {
  if (tricks < 6 + level) return -50 * (1 + vul) * (6 + level - tricks);
  let total = (suit >= 2 ? 30 : 20) * (tricks - 6) + (suit === 4 ? 10 : 0) + 50;
  if (level >= (suit === 4 ? 3 : suit >= 2 ? 4 : 5)) total += 250 + 200 * vul;
  if (level === 6) total += 500 + 250 * vul;
  if (level === 7) total += 1000 + 500 * vul;
  return total;
}

const COMPASS = new Map([['north', 0], ['east', 1], ['south', 2], ['west', 3]]);
const SUIT_NAMES = new Map([['spade', 0], ['heart', 1], ['diamond', 2], ['club', 3]]);
const VULS = new Map<string, Vul>([['none', 'None'], ['ns', 'NS'], ['ew', 'EW'], ['all', 'All'], ['both', 'All']]);
const STATEMENTS = ['generate', 'produce', 'vulnerable', 'dealer', 'predeal', 'pointcount', 'altcount', 'condition', 'action'];
const STRAINS = new Map([['spade', 0], ['heart', 1], ['diamond', 2], ['club', 3], ['notrump', 4], ['nt', 4]]);
const singular = (name: string) => name.toLowerCase().replace(/^(spade|heart|diamond|club|control|loser|jack|queen|king|ace|ten|trick|imp|notrump)s$/, '$1');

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
  raw(close = ')'): string {
    const end = this.src.indexOf(close, this.pos);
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

const ALL = (1 << 14) - 1;
interface Part { set: number; suit: string }

/**
 * The shapes of Dealer's preprocessor dpp, written in braces: 5+xx5+ (at least), 2-xxx (at most),
 * x[3-5]x[13] (ranges), (4432) (any order), 5M(xxx) and 5m(xxx) (a major, a minor), 5s(431)
 * and conditions on the lengths after a colon, x5+xx:h>s,h>=d.
 */
function braceShape(text: string, line: number, cond: (text: string) => (len: Uint16Array) => boolean): Uint8Array {
  const fail = (): never => { throw new Fail({ code: 'shape', text: text.trim(), line }); };
  const terms: { sign: number; left: Part[]; any: Part[]; test: ((len: Uint16Array) => boolean) | null }[] = [];
  let pos = 0;
  const at = () => text[pos] ?? '';
  const blank = () => { while (/\s/.test(at())) pos++; };
  const length = (): { set: number; digit: number } => {
    const ch = at();
    pos++;
    if (ch === 'x') return { set: ALL, digit: -1 };
    if (/\d/.test(ch)) return { set: 1 << Number(ch), digit: Number(ch) };
    const end = text.indexOf(']', pos);
    const body = text.slice(pos, end);
    if (ch !== '[' || end < 0 || !/^(\d(-\d)?)+$/.test(body)) fail();
    pos = end + 1;
    let set = 0;
    for (const m of body.matchAll(/(\d)(?:-(\d))?/g)) for (let n = Number(m[1]); n <= Number(m[2] ?? m[1]); n++) set |= 1 << n;
    return { set, digit: -1 };
  };
  const bound = (digit: number) => (text[pos++] === '+' ? (ALL >> digit) << digit : (1 << (digit + 1)) - 1);
  for (blank(); pos < text.length; blank()) {
    let sign = 1;
    if ('+-'.includes(at())) sign = text[pos++] === '-' ? -1 : 1;
    else if (terms.length) fail();
    blank();
    const left: Part[] = [];
    const any: Part[] = [];
    while (/[\dx[]/.test(at()) && left.length < 4) {
      let { set, digit } = length();
      if (digit >= 0 && '+-'.includes(at()) && at()) {
        const last = left.length === 3 && left.every((e) => !e.suit) && !/[shdcMm]/.test(text[pos + 1] ?? '');
        const rest = text.slice(pos + 1).trimStart();
        if (!last || rest === '' || /^[+\-:]/.test(rest)) set = bound(digit);
      }
      left.push({ set, suit: /[shdcMm]/.test(at()) ? text[pos++]! : '' });
    }
    if (at() === '(') {
      pos++;
      while (/[\dx[]/.test(at())) {
        const { set, digit } = length();
        any.push({ set: digit >= 0 && '+-'.includes(at()) && at() ? bound(digit) : set, suit: '' });
      }
      if (text[pos++] !== ')') fail();
    }
    const named = left.filter((e) => e.suit).length;
    if (left.length + any.length !== 4 || (named !== left.length && (named || any.length))) fail();
    let test = null;
    if (at() === ':') {
      const end = text.slice(pos).search(/\s[+-]/);
      test = cond(text.slice(pos + 1, end < 0 ? undefined : pos + end));
      pos = end < 0 ? text.length : pos + end;
    }
    terms.push({ sign, left, any, test });
  }
  if (!terms.length) fail();
  const SUITS_OF: Record<string, number[]> = { s: [0], h: [1], d: [2], c: [3], M: [0, 1], m: [2, 3], '': [0, 1, 2, 3] };
  const allowed = new Uint8Array(14 * 14 * 14);
  const len = new Uint16Array(4);
  const place = (parts: Part[], i: number, used: number): boolean => i === parts.length
    || SUITS_OF[parts[i]!.suit]!.some((suit) => !(used & (1 << suit)) && parts[i]!.set & (1 << len[suit]!) && place(parts, i + 1, used | (1 << suit)));
  for (let s = 0; s <= 13; s++) for (let h = 0; s + h <= 13; h++) for (let d = 0; s + h + d <= 13; d++) {
    len.set([s, h, d, 13 - s - h - d]);
    let ok = 0;
    for (const term of terms) {
      const fits = term.left.length === 4 && !term.left[0]!.suit ? term.left.every((e, i) => e.set & (1 << len[i]!)) : place([...term.left, ...term.any], 0, 0);
      if (fits && (!term.test || term.test(len))) ok = term.sign < 0 ? 0 : 1;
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
  let sc = new Scanner(src);
  const hcp = table([4, 3, 2, 1]);
  const alt = ALT_DEFAULTS.map(table);
  const controls = table([2, 1]);
  const vars = new Map<string, Fn>();
  let ddUses = 0;
  let dealNo = 0;
  const ddVars = new Set<string>();
  /** Tricks already solved for the deal in hand, by declarer and strain. */
  const solved = new Int8Array(20);
  const solvedAt = new Float64Array(20).fill(-1);
  const program: Program = { usesDd: false, solve: null, accept: (m) => (dealNo++, condition(m)), stats: [], fixed: [[], [], [], []], produce: null, generate: null, dealer: null, vul: null };

  let condition: Fn = () => 1;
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
      const open = sc.next();
      if (open.text !== '(' && open.text !== '{') bad(open);
      const b = compass() * 4;
      expect(',');
      const allowed = open.text === '(' ? shapeTable(sc.raw(), tok.line) : braceShape(sc.raw('}'), tok.line, (text) => lengthTest(text, tok.line));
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
    if (name === 'cccc') {
      expect('(');
      const b = compass() * 4;
      expect(')');
      return (m) => {
        let total = 0;
        let short = 0;
        for (let i = b; i < b + 4; i++) {
          total += CCCC[m[i]!]!;
          if (COUNT[m[i]!]! < 3) short += (3 - COUNT[m[i]!]!) * 100;
        }
        return total + (short ? short - 100 : -50);
      };
    }
    if (name === 'quality') {
      expect('(');
      const b = compass() * 4;
      expect(',');
      const suit = sc.next();
      const i = b + (SUIT_NAMES.get(singular(suit.text)) ?? bad(suit));
      expect(')');
      return (m) => QUALITY[m[i]!]!;
    }
    if (name === 'score') {
      expect('(');
      const vul = ternary();
      expect(',');
      const contract = sc.next();
      const parts = contract.text.match(/^x([1-7])([CDHSN])T?$/i) ?? bad(contract);
      const [level, suit] = [Number(parts[1]), 'CDHSN'.indexOf(parts[2]!.toUpperCase())];
      expect(',');
      const tricks = ternary();
      expect(')');
      return (m) => score(vul(m) ? 1 : 0, suit, level, tricks(m));
    }
    if (name === 'imp') {
      expect('(');
      const diff = ternary();
      expect(')');
      return (m) => imps(diff(m));
    }
    if (!vars.has(tok.text) && (name === 'vul' || name === 'nv')) return () => (name === 'vul' ? 1 : 0);
    if (['and', 'or', 'not'].includes(name)) bad(tok);
    if (name === 'trick') {
      expect('(');
      const declarer = compass();
      expect(',');
      const tok2 = sc.next();
      const strain = STRAINS.get(singular(tok2.text)) ?? bad(tok2);
      expect(')');
      ddUses++;
      const i = declarer * 5 + strain;
      return (m) => {
        if (solvedAt[i] !== dealNo) [solvedAt[i], solved[i]] = [dealNo, program.solve!(m, declarer, strain)];
        return solved[i]!;
      };
    }
    if (ddVars.has(tok.text)) ddUses++;
    const value = vars.get(tok.text);
    if (!value) throw new Fail({ code: 'name', text: tok.text, line: tok.line });
    return value;
  };

  const word = (tok: Token, ...words: string[]) => words.includes(tok.type === 'id' ? tok.text.toLowerCase() : tok.text);
  const binary = (operand: () => Fn, ops: Record<string, (a: number, b: number) => number>) => (): Fn => {
    let left = operand();
    for (;;) {
      const tok = sc.peek();
      const op = Object.hasOwn(ops, tok.text) && tok.type === 'op' ? ops[tok.text] : undefined;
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
  /**
   * and, or: the second side is not looked at when the first settles it, and a side that needs
   * double dummy tricks goes second, so most deals are thrown out before anything is solved.
   */
  const chain = (operand: () => Fn, words: string[], stopAt: number) => (): Fn => {
    let before = ddUses;
    let left = operand();
    let slow = ddUses > before;
    while (word(sc.peek(), ...words) && sc.peek().type !== 'str') {
      sc.next();
      before = ddUses;
      const right = operand();
      const [a, b] = slow && ddUses === before ? [right, left] : [left, right];
      slow ||= ddUses > before;
      left = (m) => (+!!a(m) === stopAt ? stopAt : +!!b(m));
    }
    return left;
  };
  const both = chain(equal, ['&&', 'and'], 0);
  const either = chain(both, ['||', 'or'], 1);
  /** The conditions after a shape's colon, where s, h, d and c are the lengths of the suits. */
  function lengthTest(text: string, line: number) {
    const outer = sc;
    const names = ['s', 'h', 'd', 'c'];
    const saved = names.map((k) => vars.get(k));
    names.forEach((k, i) => vars.set(k, (m) => m[i]!));
    sc = new Scanner(text);
    try {
      const parts = [either()];
      while (sc.peek().text === ',') {
        sc.next();
        parts.push(either());
      }
      if (sc.peek().type !== 'end') bad(sc.peek());
      return (len: Uint16Array) => parts.every((p) => p(len));
    } catch (e) {
      if (e instanceof Fail) throw new Fail({ code: 'shape', text: text.trim(), line });
      throw e;
    } finally {
      sc = outer;
      names.forEach((k, i) => (saved[i] ? vars.set(k, saved[i]) : vars.delete(k)));
    }
  }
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

  const label = () => (sc.peek().type === 'str' ? sc.next().text.replace(/"/g, '') : '');
  const signed = () => (sc.peek().text === '-' ? (sc.next(), -number()) : number());
  const actions = () => {
    for (;;) {
      const tok = sc.peek();
      const key = tok.type === 'id' ? tok.text.toLowerCase() : '';
      if (key === 'average') {
        sc.next();
        const text = label();
        program.stats.push({ kind: 'average', label: text, fn: ternary(), lo: 0, hi: 0, lo2: 0, hi2: 0 });
      } else if (key === 'frequency') {
        sc.next();
        const text = label();
        expect('(');
        const stat: Stat = { kind: 'frequency', label: text, fn: ternary(), lo: 0, hi: 0, lo2: 0, hi2: 0 };
        expect(',');
        stat.lo = signed();
        expect(',');
        stat.hi = signed();
        if (sc.peek().text === ',') {
          sc.next();
          stat.fn2 = ternary();
          expect(',');
          stat.lo2 = signed();
          expect(',');
          stat.hi2 = signed();
        }
        expect(')');
        if (stat.hi < stat.lo || stat.hi2 < stat.lo2 || stat.hi - stat.lo > 500 || stat.hi2 - stat.lo2 > 500) bad(tok);
        program.stats.push(stat);
      } else {
        for (let depth = 0; !starts() && (depth > 0 || sc.peek().text !== ','); ) {
          const text = sc.next().text;
          depth += text === '(' ? 1 : text === ')' ? -1 : 0;
        }
      }
      if (sc.peek().text !== ',') return;
      sc.next();
    }
  };

  try {
    for (let tok = sc.peek(); tok.type !== 'end'; tok = sc.peek()) {
      const key = tok.type === 'id' ? tok.text.toLowerCase() : '';
      if (tok.type === 'id' && sc.peek(2).text === '=') {
        sc.next();
        sc.next();
        const before = ddUses;
        vars.set(tok.text, ternary());
        if (ddUses > before) ddVars.add(tok.text);
        else ddVars.delete(tok.text);
      } else if (!STATEMENTS.includes(key)) {
        condition = ternary();
      } else {
        sc.next();
        if (key === 'generate') program.generate = number();
        else if (key === 'produce') program.produce = number();
        else if (key === 'dealer') program.dealer = SEATS[compass()]!;
        else if (key === 'vulnerable') { const v = sc.next(); program.vul = VULS.get(v.text.toLowerCase()) ?? bad(v); }
        else if (key === 'predeal') predeal(tok.line);
        else if (key === 'pointcount') fill(hcp, numbers());
        else if (key === 'altcount') { const n = number(); fill(alt[n] ?? bad(tok), numbers()); }
        else if (key === 'condition') condition = ternary();
        else actions();
      }
    }
  } catch (e) {
    if (e instanceof Fail) return { error: e.error };
    throw e;
  }
  program.usesDd = ddUses > 0;
  return program;
}

/**
 * Deals at random until enough deals pass the script, the script's own limit of tries is reached,
 * the time runs out or the caller stops it, so it can come back with fewer deals than asked for.
 */
export async function run(program: Program, count: number, options: RunOptions = {}): Promise<RunResult> {
  if (program.usesDd && !program.solve) throw new Error('tricks() needs a double dummy solver');
  const { ms = 5000, keep = count, onProgress, stop } = options;
  const taken = new Set(program.fixed.flat());
  const free = Uint8Array.from([...Array(52).keys()].filter((c) => !taken.has(c)));
  const base = new Uint16Array(16);
  program.fixed.forEach((cards, seat) => cards.forEach((c) => (base[seat * 4 + Math.floor(c / 13)]! |= 1 << (c % 13))));
  const need = program.fixed.map((cards) => 13 - cards.length);
  const masks = new Uint16Array(16);
  const deals: Record<Seat, Hand>[] = [];
  const sums = program.stats.map(() => 0);
  const tables = program.stats.map((st) => (st.kind === 'average' ? [] : Array.from({ length: st.hi - st.lo + 3 }, () => new Array<number>(st.fn2 ? st.hi2 - st.lo2 + 3 : 1).fill(0))));
  const cell = (value: number, lo: number, hi: number) => Math.max(lo - 1, Math.min(hi + 1, value)) - lo + 1;
  const end = Date.now() + ms;
  const limit = program.generate ?? 20_000_000;
  let tries = 0;
  let produced = 0;
  while (produced < count && tries < limit && Date.now() < end && !stop?.()) {
    const pause = Date.now() + 40;
    while (produced < count && tries < limit && Date.now() < pause) {
      tries++;
      for (let i = free.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const c = free[i]!;
        free[i] = free[j]!;
        free[j] = c;
      }
      masks.set(base);
      for (let seat = 0, k = 0; seat < 4; seat++) {
        for (const stopAt = k + need[seat]!; k < stopAt; k++) masks[seat * 4 + Math.floor(free[k]! / 13)]! |= 1 << (free[k]! % 13);
      }
      if (!program.accept(masks)) continue;
      produced++;
      program.stats.forEach((st, i) => {
        if (st.kind === 'average') sums[i]! += st.fn(masks);
        else tables[i]![cell(st.fn(masks), st.lo, st.hi)]![st.fn2 ? cell(st.fn2(masks), st.lo2, st.hi2) : 0]!++;
      });
      if (deals.length >= keep) continue;
      const hands = { N: emptyHand(), E: emptyHand(), S: emptyHand(), W: emptyHand() };
      SEATS.forEach((seat, p) => SUITS.forEach((suit, s) => {
        hands[seat][suit] = [...RANKS].filter((_, r) => masks[p * 4 + s]! & (1 << r)).join('');
      }));
      deals.push(hands);
    }
    onProgress?.(produced, tries);
    await new Promise((r) => setTimeout(r));
  }
  const stats = program.stats.map((st, i): StatResult => (st.kind === 'average'
    ? { kind: 'average', label: st.label, mean: produced ? sums[i]! / produced : 0 }
    : st.fn2
      ? { kind: 'frequency2', label: st.label, lo: st.lo, hi: st.hi, lo2: st.lo2, hi2: st.hi2, counts: tables[i]! }
      : { kind: 'frequency', label: st.label, lo: st.lo, hi: st.hi, counts: tables[i]!.map((row) => row[0]!) }));
  return { deals, produced, tried: tries, stats };
}
