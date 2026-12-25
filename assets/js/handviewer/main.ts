import { type Call, STRAINS, contract, formatAuction, isComplete, isLegal, parseAuction } from './auction';
import { h } from './dom';
import { dealImage, pollImage } from './image';
import { decodePbn, parsePbnFile, toPbnFile } from './pbn';
import { EXAMPLES, type Rule, SHAPES, type Shape, anyRule, parseRange, ruleScript } from './generator';
import { compile } from './dealer';
import { runScript } from './runner';
import { readPhoto } from './photo';
import { isBridgeWebs, loadBridgeWebs } from './bridgewebs';
import { isGoodLuck, loadGoodLuck } from './goodluck';
import { openTc } from './tc';
import { type Form, type Poll, defaultPoll, defaultQuestion } from './poll';
import { ddSolver } from './dd';
import { type DdView, SUIT_GLYPH, auctionTable, callParts, diagram, pollView } from './diagram';
import { type Play, type PlayContract, contractCode, parseContractCode } from 'bridge-play';
import { defineBridgePlay } from 'bridge-play/element';
import { texts } from './i18n';
import { bboUrl, dealText } from './share';
import {
  type Deal, type Seat, RANKS, SEATS, SUITS, VULS, type Vul,
  boardDealer, boardVul, cardOwners, completeLastHand, dealRest, dealShape, duplicates, emptyDeal, emptyHand,
  handSize, handToString, parseHand, parsePbn, randomHands, sortRanks, toPbn,
} from './model';

const EXAMPLE = 'N:Q964.KT764.3.753 KT75.AQ9.J954.Q9 32.852.KQT872.A6 AJ8.J3.A6.KJT842';

function readHash(): Deal | null {
  const p = new URLSearchParams(location.hash.slice(1));
  const hands = p.get('d') && parsePbn(p.get('d')!);
  if (!hands) return null;
  const board = Number(p.get('b')) || null;
  const deal = emptyDeal(board);
  deal.hands = hands;
  const dealer = p.get('dl') as Seat;
  if (SEATS.includes(dealer)) deal.dealer = dealer;
  const vul = p.get('v') as Vul;
  if (VULS.includes(vul)) deal.vul = vul;
  const td = p.get('td') ?? '';
  deal.td = { auction: td.includes('a'), revoke: td.includes('r') };
  const auction = parseAuction(p.get('a') ?? '', deal.dealer, deal.td.auction);
  if ('calls' in auction) {
    deal.auction = auction.calls;
    deal.notes = auction.notes;
  }
  deal.show = { hcp: p.get('h') !== '0', dd: p.get('dd') !== '0' };
  if (p.get('po') === '1') {
    const you = (p.get('py') ?? 'S') as Seat;
    deal.poll = {
      you: SEATS.includes(you) ? you : 'S',
      form: ({ t: 'teams', p: 'pairs', m: 'mp', c: 'custom' } as Record<string, Form>)[p.get('pf') ?? ''] ?? '',
      formText: p.get('pft') ?? '',
      contract: parseContractCode(p.get('pk') ?? '') ?? undefined,
      visible: SEATS.filter((s) => (p.get('pw') ?? you).includes(s)),
      text: p.get('pt') ?? '',
      question: p.get('pq') ?? '',
      cards: p.get('pc') ?? '',
      hidePlayed: p.get('pp') === '1',
    };
  }
  return deal;
}

function readPlay(): Play | null {
  const params = new URLSearchParams(location.hash.slice(1));
  const [code, cards = ''] = (params.get('p') ?? '').split(':');
  const c = parseContractCode(code ?? '');
  return c ? { contract: c, played: cards.match(/[SHDC][AKQJT2-9]/g) ?? [], auto: params.get('pa') === '1', hideDefenders: params.get('pd') === '1' } : null;
}

function writeHash(deal: Deal, play: Play | null = null) {
  const parts = [`dl=${deal.dealer}`, `v=${deal.vul}`, `d=${toPbn(deal).replace(/ /g, '+')}`];
  if (deal.board) parts.unshift(`b=${deal.board}`);
  if (deal.auction.length) parts.push(`a=${formatAuction(deal.auction, deal.notes, '-').replace(/[%&#+]/g, encodeURIComponent).replace(/ /g, '+')}`);
  if (!deal.show.hcp) parts.push('h=0');
  if (!deal.show.dd) parts.push('dd=0');
  if (deal.td.auction || deal.td.revoke) parts.push(`td=${deal.td.auction ? 'a' : ''}${deal.td.revoke ? 'r' : ''}`);
  if (play) parts.push(`p=${contractCode(play.contract)}${play.played.length ? ':' + play.played.join('') : ''}`);
  if (play?.auto) parts.push('pa=1');
  if (play?.auto && play.hideDefenders) parts.push('pd=1');
  if (deal.poll) {
    const q = deal.poll;
    const enc = (v: string) => encodeURIComponent(v).replace(/%20/g, '+');
    parts.push('po=1', `py=${q.you}`, `pw=${q.visible.join('')}`);
    if (q.form) parts.push(`pf=${q.form[0]}`);
    if (q.form === 'custom' && q.formText) parts.push(`pft=${enc(q.formText)}`);
    if (q.contract) parts.push(`pk=${contractCode(q.contract)}`);
    if (q.hidePlayed) parts.push('pp=1');
    if (q.text) parts.push(`pt=${enc(q.text)}`);
    if (q.question) parts.push(`pq=${enc(q.question)}`);
    if (q.cards) parts.push(`pc=${q.cards.trim().replace(/\s+/g, '+')}`);
  }
  history.replaceState(null, '', '#' + parts.join('&'));
}

function exampleDeal(): Deal {
  const deal = emptyDeal(1);
  deal.hands = parsePbn(EXAMPLE)!;
  return deal;
}

const BBO_SEAT: Record<Seat, string> = { S: '1', W: '2', N: '3', E: '4' };
const BBO_VUL: Record<Vul, string> = { None: '0', NS: 'n', EW: 'e', All: 'b' };

function solverUrl(deal: Deal): string {
  const hands = (['S', 'W', 'N', 'E'] as Seat[])
    .map((seat) => SUITS.map((suit) => suit + deal.hands[seat][suit]).join(''))
    .join(',');
  const title = deal.board ? `Board ${deal.board}` : '';
  return `https://dds.bridgewebs.com/bsol2/ddummy.htm?lin=md|${BBO_SEAT[deal.dealer]}${hands}|rh||ah|${title}|sv|${BBO_VUL[deal.vul]}`;
}

function key(deal: Deal) {
  return [deal.board, deal.dealer, deal.vul, toPbn(deal), formatAuction(deal.auction, deal.notes), deal.show.hcp, deal.show.dd, deal.td.auction, deal.td.revoke, JSON.stringify(deal.poll)].join('|');
}

async function copy(text: string, button: HTMLButtonElement, done: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    return;
  }
  const label = button.textContent;
  button.textContent = done;
  setTimeout(() => (button.textContent = label), 1400);
}

function mount(root: HTMLElement) {
  const t = texts(document.documentElement.lang);
  const linked = readHash();
  let deal = linked ?? exampleDeal();
  const stored = (store: Storage, k: string) => { try { return store.getItem(k); } catch { return null; } };
  const store = (s: Storage, k: string, v: string) => { try { s.setItem(k, v); } catch { /* storage off */ } };
  /** A deal that came by link opens as a plain view; the editor is one click away. */
  let editing = (stored(sessionStorage, 'hv-edit') ?? (linked ? '0' : '1')) === '1';
  const panelState = JSON.parse(stored(localStorage, 'hv-panels') ?? '{}') as Record<string, boolean>;
  const panel = (id: string, title: string, open: boolean, ...children: (Node | Node[])[]) => {
    const el = h('details', { class: 'hv-panel', open: panelState[id] ?? open }, h('summary', {}, title), h('div', { class: 'hv-panel-body' }, children));
    el.addEventListener('toggle', () => {
      panelState[id] = el.open;
      store(localStorage, 'hv-panels', JSON.stringify(panelState));
    });
    return el;
  };
  let selected: number | null = null;
  let active: Seat = 'N';

  const view = h('div', { class: 'hv-card' });
  const status = h('p', { class: 'hv-status', 'aria-live': 'polite' });
  const ddStatus = h('span', { class: 'hv-warn' });

  const dds = root.dataset.ddsWorker ? ddSolver(root.dataset.ddsWorker) : null;
  const analyse = dds?.analyse ?? null;
  let dd: DdView | null = null;
  let ddKey = '';
  let ddTimer: ReturnType<typeof setTimeout> | undefined;

  let play: Play | null = dds ? readPlay() : null;
  let playDeal = toPbn(deal);
  defineBridgePlay();
  const player = h('bridge-play', {});
  if (dds) player.solver = dds.client();
  player.addEventListener('play-change', (e) => {
    play = (e as CustomEvent<Play>).detail;
    writeHash(deal, play);
  });
  player.addEventListener('close', () => {
    play = null;
    refresh();
  });
  const playCode = (p: Play | null) => (p ? `${contractCode(p.contract)}${p.played.join('')}${p.auto ? '!' : ''}${p.hideDefenders ? '?' : ''}${p.revokes ? 'r' : ''}` : '');

  const renderView = () => {
    root.classList.toggle('hv-polling', !!deal.poll);
    view.classList.toggle('hv-card-poll', !!deal.poll);
    if (deal.poll) {
      view.replaceChildren(pollView(deal, t, play));
      return;
    }
    if (!play) {
      view.replaceChildren(diagram(deal, t, dd));
      if (selected !== null) view.querySelector(`.hv-auction [data-index="${selected}"]`)?.classList.add('hv-selected');
      return;
    }
    const table = dd?.analysis && !dd.busy ? dd.analysis.table : null;
    if (player.table !== table) player.table = table;
    const shown = player.deal;
    if (!shown || toPbn({ hands: shown.hands } as Deal) !== toPbn(deal) || shown.dealer !== deal.dealer || shown.vul !== deal.vul || shown.board !== deal.board) {
      player.deal = { hands: structuredClone(deal.hands), dealer: deal.dealer, vul: deal.vul, board: deal.board };
    }
    play.revokes = deal.td.revoke;
    if (playCode(player.play) !== playCode(play)) player.play = play;
    const auction = auctionTable(deal, t);
    if (view.firstElementChild !== player) view.replaceChildren(player);
    view.querySelector(':scope > .hv-auction-wrap')?.remove();
    if (auction) view.append(auction);
  };

  function defaultContract(): PlayContract {
    const c = contract(deal.auction, deal.dealer);
    if (c && c !== 'passout') return { strain: c.strain === 'N' ? 'NT' : c.strain, declarer: c.declarer, level: c.level };
    const fresh = dd && !dd.busy && dealShape(deal).kind === 'full';
    const par = fresh ? dd.analysis?.par.contracts.find((p) => p.level > 0) : undefined;
    if (par) return { strain: par.strain, declarer: par.declarer[0] as Seat, level: par.level };
    return { strain: 'NT', declarer: 'S' };
  }

  const playBtn = h('button', { type: 'button', class: 'hv-play-toggle' });
  playBtn.addEventListener('click', () => {
    play = play && !deal.poll ? null : play ?? { contract: defaultContract(), played: [] };
    deal.poll = null;
    playDeal = toPbn(deal);
    refresh();
  });

  function requestDd(complete: boolean) {
    complete &&= deal.show.dd || !!play;
    const k = complete ? `${toPbn(deal)}|${deal.dealer}|${deal.vul}` : '';
    if (k === ddKey) return;
    ddKey = k;
    clearTimeout(ddTimer);
    ddStatus.textContent = '';
    if (!analyse || !complete) {
      dd = null;
      return;
    }
    dd = { analysis: dd?.analysis ?? null, busy: true };
    ddTimer = setTimeout(async () => {
      try {
        const analysis = await analyse(deal);
        if (!analysis || ddKey !== k) return;
        dd = { analysis, busy: false };
      } catch {
        dd = null;
        ddStatus.textContent = t.ddFailed;
      }
      renderView();
    }, 150);
  }
  const imageDd = () => (deal.show.dd && dd && !dd.busy ? dd.analysis : null);

  const toggle = (label: string, which: 'hcp' | 'dd') => {
    const box = h('input', { type: 'checkbox' });
    box.addEventListener('change', () => { deal.show[which] = box.checked; refresh(); });
    return { box, el: h('label', { class: 'hv-toggle' }, box, label) };
  };
  const tdAuction = h('input', { type: 'checkbox' });
  const tdRevoke = h('input', { type: 'checkbox' });
  tdAuction.addEventListener('change', () => { deal.td.auction = tdAuction.checked; refresh(); });
  tdRevoke.addEventListener('change', () => { deal.td.revoke = tdRevoke.checked; refresh(); });
  const tdBox = h('div', { class: 'hv-td' },
    h('label', { class: 'hv-toggle' }, tdAuction, t.tdAuction),
    h('label', { class: 'hv-toggle' }, tdRevoke, t.tdRevoke),
    h('p', { class: 'hv-help' }, t.tdHelp));
  const hcpToggle = toggle(t.showHcp, 'hcp');
  const ddToggle = toggle(t.showDd, 'dd');
  const solver = h('a', { class: 'hv-link', target: '_blank', rel: 'noopener' }, t.solver);
  const bbo = h('a', { class: 'hv-link', target: '_blank', rel: 'noopener' }, t.bbo);
  /** The link to pass on: the share page, which gives chat apps a picture of the deal and opens this page. */
  const shareUrl = () => (root.dataset.share && location.hash.length > 1
    ? `${root.dataset.share}?${location.hash.slice(1)}${document.documentElement.lang.startsWith('cs') ? '' : '&l=en'}`
    : location.href);
  const copyLink = h('button', { type: 'button', class: 'hv-btn' }, t.copyLink);
  copyLink.addEventListener('click', () => copy(shareUrl(), copyLink, t.copied));
  const copyText = h('button', { type: 'button', class: 'hv-btn' }, t.copyText);
  copyText.addEventListener('click', () => copy(dealText(deal, t, shareUrl()), copyText, t.copied));
  const nativeShare = h('button', { type: 'button', class: 'hv-btn hv-btn-primary', hidden: !navigator.share }, t.shareNative);
  nativeShare.addEventListener('click', () => {
    navigator.share({ title: deal.title ?? (deal.board ? `${t.board} ${deal.board}` : document.title), url: shareUrl() }).catch(() => { /* closed */ });
  });

  const flash = (b: HTMLButtonElement, text: string) => {
    const label = b.textContent;
    b.textContent = text;
    setTimeout(() => (b.textContent = label), 1400);
  };
  const download = (blob: Blob) => {
    const a = h('a', { href: URL.createObjectURL(blob), download: `${deal.board ? `${t.board}-${deal.board}` : t.board}.png`.toLowerCase() });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const copyImage = h('button', { type: 'button', class: 'hv-btn' }, t.copyImage);
  copyImage.addEventListener('click', async () => {
    const blob = deal.poll ? pollImage(deal, t, play) : dealImage(deal, t, imageDd());
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      flash(copyImage, t.imageCopied);
    } catch {
      download(await blob);
      flash(copyImage, t.imageSaved);
    }
  });
  const downloadImage = h('button', { type: 'button', class: 'hv-btn' }, t.downloadImage);
  downloadImage.addEventListener('click', async () => download(await (deal.poll ? pollImage(deal, t, play) : dealImage(deal, t, imageDd()))));

  const boardInput = h('input', { type: 'number', min: 1, max: 999, inputmode: 'numeric', class: 'hv-input hv-board-num' });
  const dealerSelect = h('select', { class: 'hv-input' }, SEATS.map((seat) => h('option', { value: seat }, `${seat} – ${t.seats[seat]}`)));
  const vulSelect = h('select', { class: 'hv-input' }, VULS.map((v) => h('option', { value: v }, t.vuls[v])));

  boardInput.addEventListener('input', () => {
    const n = Number(boardInput.value);
    if (Number.isInteger(n) && n >= 1) {
      deal.board = n;
      deal.dealer = boardDealer(n);
      deal.vul = boardVul(n);
    } else if (!boardInput.value) {
      deal.board = null;
    }
    refresh();
  });
  dealerSelect.addEventListener('change', () => { deal.dealer = dealerSelect.value as Seat; refresh(); });
  vulSelect.addEventListener('change', () => { deal.vul = vulSelect.value as Vul; refresh(); });

  const handInputs = {} as Record<Seat, HTMLInputElement>;
  const handCounts = {} as Record<Seat, HTMLElement>;
  const handErrors = {} as Record<Seat, HTMLElement>;
  const handRows = SEATS.map((seat) => {
    const id = `hv-hand-${seat}`;
    const input = h('input', {
      id, class: 'hv-input hv-hand-input', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false',
      placeholder: t.handPlaceholder, 'aria-describedby': `${id}-err`,
    });
    handInputs[seat] = input;
    handCounts[seat] = h('span', { class: 'hv-count' });
    handErrors[seat] = h('span', { class: 'hv-error', id: `${id}-err` });

    input.addEventListener('input', () => {
      const parsed = parseHand(input.value);
      if ('error' in parsed) {
        input.setAttribute('aria-invalid', 'true');
        handErrors[seat].textContent = t.error(parsed.error);
        return;
      }
      input.removeAttribute('aria-invalid');
      handErrors[seat].textContent = '';
      deal.hands[seat] = parsed.hand;
      autoComplete(seat);
      refresh();
    });
    input.addEventListener('focus', () => { active = seat; refresh(); });
    input.addEventListener('blur', () => {
      if (!input.hasAttribute('aria-invalid')) input.value = handToString(deal.hands[seat]);
    });

    return h('div', { class: 'hv-hand-row' },
      h('label', { for: id, class: `hv-seat hv-seat-${seat.toLowerCase()}`, title: t.seats[seat] }, seat),
      input, handCounts[seat], handErrors[seat]);
  });

  function autoComplete(changed: Seat) {
    if (handSize(deal.hands[changed]) !== 13) return;
    const empty = SEATS.filter((seat) => handSize(deal.hands[seat]) === 0);
    if (empty.length === 1) completeLastHand(deal);
  }

  const seatTabs = SEATS.map((seat) => {
    const b = h('button', { type: 'button', class: 'hv-tab', 'data-seat': seat, 'aria-pressed': 'false' }, t.seats[seat]);
    b.addEventListener('click', () => { active = seat; refresh(); });
    return b;
  });

  const cardButtons = new Map<string, HTMLButtonElement>();
  const pickerRows = SUITS.map((suit) => h('div', { class: 'hv-pick-row' },
    h('span', { class: `hv-suit hv-suit-${suit.toLowerCase()}` }, SUIT_GLYPH[suit]),
    [...RANKS].map((rank) => {
      const card = suit + rank;
      const b = h('button', { type: 'button', class: 'hv-pick', 'aria-label': SUIT_GLYPH[suit] + rank }, rank, h('small', {}));
      b.addEventListener('click', () => toggleCard(suit, rank));
      cardButtons.set(card, b);
      return b;
    }),
  ));

  function toggleCard(suit: (typeof SUITS)[number], rank: string) {
    const hand = deal.hands[active];
    if (hand[suit].includes(rank)) {
      hand[suit] = hand[suit].replace(rank, '');
    } else {
      if (handSize(hand) >= 13) return;
      for (const seat of SEATS) deal.hands[seat][suit] = deal.hands[seat][suit].replace(rank, '');
      hand[suit] = sortRanks(hand[suit] + rank);
      if (handSize(hand) === 13) {
        autoComplete(active);
        active = SEATS.find((seat) => handSize(deal.hands[seat]) < 13) ?? active;
      }
    }
    refresh();
  }

  const pbnInput = h('input', { class: 'hv-input hv-pbn', autocomplete: 'off', spellcheck: 'false', id: 'hv-pbn' });
  const pbnError = h('span', { class: 'hv-error' });
  const pbnCopy = h('button', { type: 'button', class: 'hv-btn' }, t.copy);
  pbnCopy.addEventListener('click', () => copy(pbnInput.value, pbnCopy, t.copied));
  pbnInput.addEventListener('input', () => {
    const hands = parsePbn(pbnInput.value);
    pbnError.textContent = hands ? '' : t.badPbn;
    pbnInput.toggleAttribute('aria-invalid', !hands);
    if (hands) {
      deal.hands = hands;
      refresh();
    }
  });

  /** The loaded set of boards; boards of a presentation stay undefined until first shown. */
  let boards: (Deal | undefined)[] = [];
  let boardLoader: ((i: number) => Promise<Deal>) | null = null;
  let boardIndex = 0;
  const pbnInfo = h('span', { class: 'hv-help' });
  const fileInput = h('input', { type: 'file', accept: '.pbn,.txt,text/plain', hidden: true });
  const loadBtn = h('button', { type: 'button', class: 'hv-btn' }, t.loadPbn);
  loadBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    if (fileInput.files?.[0]) loadFile(fileInput.files[0]);
    fileInput.value = '';
  });

  function setBoards(list: (Deal | undefined)[], name: string, labels?: string[], loader: typeof boardLoader = null) {
    boards = list;
    boardLoader = loader;
    allBtn.hidden = !loader;
    pbnInfo.textContent = t.pbnLoaded(list.length, name);
    boardSelect.replaceChildren(...list.map((d, i) => h('option', { value: i }, labels?.[i] ?? d?.title ?? `${t.board} ${d?.board ?? i + 1}`)));
  }

  const tcProxy = root.dataset.presentationProxy ?? '';
  const tcBtn = h('button', { type: 'button', class: 'hv-btn' }, t.loadTc);
  const tcInput = h('input', { class: 'hv-input', type: 'url', placeholder: t.tcPlaceholder, autocomplete: 'off', 'aria-label': t.loadTc });
  const tcGo = h('button', { type: 'button', class: 'hv-btn hv-btn-primary' }, t.tcLoad);
  const allBtn = h('button', { type: 'button', class: 'hv-btn', hidden: true }, t.tcAll);
  const tcRow = h('div', { class: 'hv-tc-row', hidden: true },
    h('div', { class: 'hv-pbn-line' }, tcInput, tcGo),
    h('p', { class: 'hv-help' }, t.tcHelp));
  tcBtn.addEventListener('click', () => {
    tcRow.hidden = !tcRow.hidden;
    if (!tcRow.hidden) tcInput.focus();
  });
  tcInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') tcGo.click(); });
  tcGo.addEventListener('click', async () => {
    if (!tcInput.value.trim()) return;
    tcGo.disabled = true;
    pbnInfo.textContent = t.tcReading;
    try {
      const p = isBridgeWebs(tcInput.value)
        ? await loadBridgeWebs(tcInput.value, tcProxy)
        : isGoodLuck(tcInput.value)
          ? await loadGoodLuck(tcInput.value, tcProxy)
          : await openTc(tcInput.value, tcProxy, t.board);
      const labels = p.labels.map((l) => l.replace(/#(\d+)$/, `${t.board} $1`).replace(/(\d+)\. kolo/, (_, r) => t.roundLabel(Number(r))));
      setBoards(p.labels.map(() => undefined), p.name, labels, p.load);
      pbnInfo.textContent = t.tcLoaded(p.labels.length, p.name);
      await showBoard(0);
    } catch {
      pbnInfo.textContent = t.tcFailed;
    } finally {
      tcGo.disabled = false;
    }
  });
  allBtn.addEventListener('click', async () => {
    const loader = boardLoader;
    if (!loader) return;
    allBtn.disabled = true;
    let done = 0;
    const missing = boards.map((d, i) => (d ? -1 : i)).filter((i) => i >= 0);
    const worker = async () => {
      for (let i = missing.shift(); i !== undefined; i = missing.shift()) {
        boards[i] = await loader(i).catch(() => undefined);
        pbnInfo.textContent = t.tcAllProgress(++done, boards.length);
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    pbnInfo.textContent = t.tcAllDone(boards.filter(Boolean).length);
    allBtn.disabled = false;
  });

  const photoUrl = root.dataset.photo ?? '';
  const photoInput = h('input', { type: 'file', accept: 'image/*', hidden: true });
  const photoBtn = h('button', { type: 'button', class: 'hv-btn' }, t.loadPhoto);
  photoBtn.hidden = !photoUrl;
  photoBtn.addEventListener('click', () => photoInput.click());
  photoInput.addEventListener('change', () => {
    if (photoInput.files?.[0]) loadPhoto(photoInput.files[0]);
    photoInput.value = '';
  });

  async function loadPhoto(file: Blob) {
    if (!photoUrl || photoBtn.disabled) return;
    photoBtn.disabled = true;
    try {
      const read = await readPhoto(photoUrl, file, (step, of) => (pbnInfo.textContent = t.photoReading(step, of)));
      if (!read.length) {
        pbnInfo.textContent = t.photoNothing;
        return;
      }
      const list = read.map((r) => {
        const next = emptyDeal(r.board);
        next.hands = r.hands;
        if (r.dealer) next.dealer = r.dealer;
        if (r.vul) next.vul = r.vul;
        if (r.title) next.title = r.title;
        return next;
      });
      if (list.length > 1) {
        setBoards(list, '');
        showBoard(0);
        pbnInfo.textContent = t.photoDoneMany(list.length);
        return;
      }
      const next = list[0]!;
      next.show = { ...deal.show };
      next.td = { ...deal.td };
      deal = next;
      boards = [];
      boardLoader = null;
      play = null;
      selected = null;
      playDeal = toPbn(deal);
      pbnInfo.textContent = t.photoDone(read[0]!.unread.join(', '));
      refresh();
    } catch {
      pbnInfo.textContent = t.photoFailed;
    } finally {
      photoBtn.disabled = false;
    }
  }

  async function loadFile(file: File) {
    if (file.type.startsWith('image/')) return loadPhoto(file);
    const text = decodePbn(await file.arrayBuffer());
    const list = parsePbnFile(text);
    if (!list.length) {
      pbnInfo.textContent = t.pbnFileEmpty(file.name);
      return;
    }
    setBoards(list, file.name);
    try { sessionStorage.setItem('hv-pbn', JSON.stringify({ name: file.name, text })); } catch { /* storage off */ }
    showBoard(0);
  }

  /** After a reload, the file loaded in this tab comes back if the board shown is one of its deals. */
  function restoreFile() {
    try {
      const saved = JSON.parse(sessionStorage.getItem('hv-pbn') ?? 'null') as { name: string; text: string } | null;
      if (!saved) return;
      const list = parsePbnFile(saved.text);
      const i = list.findIndex((d) => toPbn(d) === toPbn(deal));
      if (i < 0) return;
      setBoards(list, saved.name);
      boardIndex = i;
    } catch { /* storage off or file unreadable */ }
  }

  async function showBoard(i: number) {
    boardIndex = Math.max(0, Math.min(boards.length - 1, i));
    const index = boardIndex;
    if (!boards[index] && boardLoader) {
      try {
        boards[index] = await boardLoader(index);
      } catch {
        pbnInfo.textContent = t.tcBoardFailed;
        return;
      }
      if (index !== boardIndex) return;
    }
    const { show, td } = deal;
    deal = structuredClone(boards[boardIndex]!);
    deal.show = { ...show };
    deal.td = { auction: td.auction || deal.td.auction, revoke: td.revoke };
    play = null;
    selected = null;
    playDeal = toPbn(deal);
    refresh();
  }

  const genStatus = h('p', { class: 'hv-help', 'aria-live': 'polite' });
  const genRows = SEATS.map((seat) => {
    const field = (label: string, placeholder: string) => h('input', { class: 'hv-input', autocomplete: 'off', inputmode: 'text', placeholder, 'aria-label': `${t.seats[seat]}: ${label}` });
    const hcpIn = field(t.genHcp, '15-17');
    const lenIn = SUITS.map((suit) => field(SUIT_GLYPH[suit], '5+'));
    const shapeIn = h('select', { class: 'hv-input', 'aria-label': `${t.seats[seat]}: ${t.genShape}` }, SHAPES.map((sh) => h('option', { value: sh }, t.genShapes[sh])));
    const rule = (): Rule | null => {
      const out = anyRule();
      const read = (input: HTMLInputElement, max: number) => {
        const r = parseRange(input.value, max);
        input.toggleAttribute('aria-invalid', !r);
        return r;
      };
      const hcp = read(hcpIn, 37);
      const lens = lenIn.map((input) => read(input, 13));
      if (!hcp || lens.some((r) => !r)) return null;
      out.hcp = hcp;
      SUITS.forEach((suit, i) => (out.len[suit] = lens[i]!));
      out.shape = shapeIn.value as Shape;
      return out;
    };
    const clear = () => {
      for (const input of [hcpIn, ...lenIn]) { input.value = ''; input.removeAttribute('aria-invalid'); }
      shapeIn.value = '';
    };
    return { seat, rule, clear, el: h('div', { class: 'hv-gen-row' }, h('span', { class: 'hv-seat', title: t.seats[seat] }, seat), hcpIn, lenIn, shapeIn) };
  });
  const readRules = () => {
    const rules = genRows.map((r) => r.rule());
    return rules.some((r) => !r) ? null : Object.fromEntries(SEATS.map((seat, i) => [seat, rules[i]!])) as Record<Seat, Rule>;
  };
  const scriptIn = h('textarea', { class: 'hv-input hv-script', rows: 9, spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', 'aria-label': t.genTabScript, placeholder: EXAMPLES.ntShort });
  scriptIn.value = stored(localStorage, 'hv-gen-script') ?? '';
  scriptIn.addEventListener('input', () => store(localStorage, 'hv-gen-script', scriptIn.value));
  const setScript = (text: string) => {
    scriptIn.value = text;
    store(localStorage, 'hv-gen-script', text);
    genStatus.textContent = '';
  };
  const fromRules = h('button', { type: 'button', class: 'hv-btn' }, t.genFromRules);
  fromRules.addEventListener('click', () => {
    const rules = readRules();
    if (rules) setScript(ruleScript(rules));
    else genStatus.textContent = t.genBad;
  });
  const exampleIn = h('select', { class: 'hv-input', 'aria-label': t.genExamples },
    h('option', { value: '' }, t.genExamples), Object.keys(EXAMPLES).map((id) => h('option', { value: id }, t.genExampleNames[id])));
  exampleIn.addEventListener('change', () => {
    if (exampleIn.value) setScript(EXAMPLES[exampleIn.value]!);
    exampleIn.value = '';
  });
  const rulesPane = h('div', { class: 'hv-gen' });
  const scriptPane = h('div', { class: 'hv-gen' }, scriptIn, h('div', { class: 'hv-buttons' }, exampleIn, fromRules), h('p', { class: 'hv-help' }, t.genScriptHelp),
    h('div', { class: 'hv-view-links' },
      h('a', { class: 'hv-link', href: t.genDocsUrl, target: '_blank' }, t.genDocs),
      h('a', { class: 'hv-link', href: t.genLabUrl }, t.genLab),
      h('a', { class: 'hv-link', href: 'https://www.bridgebase.com/tools/dealer/Manual/input.html', target: '_blank', rel: 'noopener' }, t.genManual)));
  let genTab = stored(localStorage, 'hv-gen-tab') === 'script' ? 'script' : 'rules';
  const genTabs = (['rules', 'script'] as const).map((id) => {
    const b = h('button', { type: 'button', class: 'hv-tab', 'aria-pressed': 'false' }, id === 'rules' ? t.genTabRules : t.genTabScript);
    b.addEventListener('click', () => { genTab = id; store(localStorage, 'hv-gen-tab', id); showGenTab(); });
    return { id, b };
  });
  function showGenTab() {
    rulesPane.hidden = genTab !== 'rules';
    scriptPane.hidden = genTab !== 'script';
    genClear.hidden = genTab !== 'rules';
    for (const { id, b } of genTabs) b.setAttribute('aria-pressed', String(id === genTab));
  }
  const genCount = h('input', { type: 'number', min: 1, max: 200, value: 8, inputmode: 'numeric', class: 'hv-input hv-board-num', id: 'hv-gen-count' });
  const genBtn = h('button', { type: 'button', class: 'hv-btn hv-btn-primary' }, t.genGo);
  const genClear = h('button', { type: 'button', class: 'hv-btn' }, t.genClear);
  const pbnSave = h('button', { type: 'button', class: 'hv-btn', hidden: true }, t.downloadPbn);
  genClear.addEventListener('click', () => { genRows.forEach((r) => r.clear()); genStatus.textContent = ''; });
  genBtn.addEventListener('click', async () => {
    const rules = genTab === 'rules' ? readRules() : null;
    if (genTab === 'rules' && !rules) {
      genStatus.textContent = t.genBad;
      return;
    }
    const program = compile(rules ? ruleScript(rules) : scriptIn.value);
    if ('error' in program) {
      genStatus.textContent = t.scriptError(program.error);
      return;
    }
    const count = Math.max(1, Math.min(200, Math.round(program.produce ?? Number(genCount.value)) || 8));
    genBtn.disabled = true;
    genStatus.textContent = t.genBusy;
    const result = await runScript(rules ? '' : scriptIn.value, program, count, {
      ms: program.usesDd ? 30000 : 5000,
      onProgress: (produced) => { if (program.usesDd) genStatus.textContent = `${t.genBusy} ${produced} / ${count}`; },
    }, root.dataset.dealerWorker).catch(() => null);
    genBtn.disabled = false;
    if (!result) {
      genStatus.textContent = t.genFailed;
      return;
    }
    const found = result.deals;
    if (!found.length) {
      genStatus.textContent = t.genNone;
      return;
    }
    const list = found.map((hands, i) => {
      const next = emptyDeal(i + 1);
      next.hands = hands;
      if (program.dealer) next.dealer = program.dealer;
      if (program.vul) next.vul = program.vul;
      return next;
    });
    setBoards(list, t.genTitle);
    pbnInfo.textContent = '';
    store(sessionStorage, 'hv-pbn', JSON.stringify({ name: t.genTitle, text: toPbnFile(list, t.genTitle) }));
    await showBoard(0);
    genStatus.textContent = found.length < count ? t.genShort(found.length, count) : t.genDone(found.length);
  });
  pbnSave.addEventListener('click', () => {
    const list = boards.filter((d): d is Deal => !!d);
    const a = h('a', { href: URL.createObjectURL(new Blob([toPbnFile(list, t.genTitle)], { type: 'application/x-pbn' })), download: `${t.board}-1-${list.length}.pbn`.toLowerCase() });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  const boardSelect = h('select', { class: 'hv-input', 'aria-label': t.board });
  boardSelect.addEventListener('change', () => showBoard(Number(boardSelect.value)));
  const stepBtn = (label: string, step: number, title: string) => {
    const b = h('button', { type: 'button', class: 'hv-pb-btn', title, 'aria-label': title }, label);
    b.addEventListener('click', () => showBoard(boardIndex + step));
    return b;
  };
  const prevBoard = stepBtn('‹', -1, t.prevBoard);
  const nextBoard = stepBtn('›', 1, t.nextBoard);
  const boardBar = h('div', { class: 'hv-boardbar' }, prevBoard, boardSelect, nextBoard);

  document.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
  });
  document.addEventListener('drop', (e) => {
    const file = e.dataTransfer?.files[0];
    if (!file) return;
    e.preventDefault();
    loadFile(file);
  });
  document.addEventListener('paste', (e) => {
    const image = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
    if (!image || !photoUrl) return;
    e.preventDefault();
    loadPhoto(image);
  });
  document.addEventListener('keydown', (e) => {
    const typing = e.target instanceof Element && e.target.closest('input, textarea, select');
    if (typing || boards.length < 2 || e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.key === 'ArrowLeft') showBoard(boardIndex - 1);
    if (e.key === 'ArrowRight') showBoard(boardIndex + 1);
  });

  const auctionInput = h('input', {
    id: 'hv-auction', class: 'hv-input hv-auction-input', autocomplete: 'off', spellcheck: 'false',
    autocapitalize: 'characters', placeholder: t.auctionPlaceholder, 'aria-describedby': 'hv-auction-err',
  });
  const auctionError = h('span', { class: 'hv-error', id: 'hv-auction-err' });
  auctionInput.addEventListener('input', () => {
    const parsed = parseAuction(auctionInput.value, deal.dealer, deal.td.auction);
    if ('error' in parsed) {
      auctionInput.setAttribute('aria-invalid', 'true');
      auctionError.textContent = t.auctionError(parsed.error);
      return;
    }
    auctionInput.removeAttribute('aria-invalid');
    auctionError.textContent = '';
    deal.auction = parsed.calls;
    deal.notes = parsed.notes;
    selected = null;
    refresh();
  });
  auctionInput.addEventListener('blur', () => {
    if (!auctionInput.hasAttribute('aria-invalid')) auctionInput.value = formatAuction(deal.auction, deal.notes);
  });

  const current = () => (selected !== null && selected < deal.auction.length ? selected : deal.auction.length - 1);
  const annotLabel = h('span', { class: 'hv-annot-call' });
  const alertBtn = h('button', { type: 'button', class: 'hv-call hv-alert-btn', 'aria-pressed': 'false' }, t.alert);
  const noteInput = h('input', { class: 'hv-input hv-note-input', autocomplete: 'off', placeholder: t.notePlaceholder, 'aria-label': t.note });
  alertBtn.addEventListener('click', () => {
    const i = current();
    if (i < 0) return;
    deal.notes[i] = { ...deal.notes[i], alert: !deal.notes[i]?.alert };
    refresh();
  });
  noteInput.addEventListener('input', () => {
    const i = current();
    if (i < 0) return;
    deal.notes[i] = { ...deal.notes[i], note: noteInput.value.replace(/[()]/g, '').trim() || undefined };
    refresh();
  });
  const annotRow = h('div', { class: 'hv-annot' }, annotLabel, alertBtn, noteInput);
  const annotHelp = h('p', { class: 'hv-help' }, t.pickCall);

  const callButtons = new Map<Call, HTMLButtonElement>();
  const callButton = (call: Call, cls = 'hv-call') => {
    const b = h('button', { type: 'button', class: cls },
      callParts(call, t).map((p) => (p.suit ? h('span', { class: `hv-suit-${p.suit.toLowerCase()}` }, p.text) : p.text)));
    b.addEventListener('click', () => { deal.auction.push(call); selected = null; refresh(); });
    callButtons.set(call, b);
    return b;
  };
  const undoBtn = h('button', { type: 'button', class: 'hv-call hv-call-wide' }, t.undo);
  undoBtn.addEventListener('click', () => {
    deal.auction.pop();
    deal.notes.length = Math.min(deal.notes.length, deal.auction.length);
    selected = null;
    refresh();
  });
  const biddingBox = h('div', { class: 'hv-bidbox' },
    h('div', { class: 'hv-bids' }, [1, 2, 3, 4, 5, 6, 7].flatMap((level) => STRAINS.map((strain) => callButton(`${level}${strain}`)))),
    h('div', { class: 'hv-bid-specials' },
      callButton('P', 'hv-call hv-call-wide hv-call-pass'), callButton('X', 'hv-call hv-call-wide hv-call-x'),
      callButton('XX', 'hv-call hv-call-wide hv-call-xx'), undoBtn),
  );

  const button = (label: string, onClick: () => void, cls = 'hv-btn') => {
    const b = h('button', { type: 'button', class: cls }, label);
    b.addEventListener('click', onClick);
    return b;
  };
  /** The hands as they stood before the rest was dealt, so another click deals the rest afresh. */
  let rest: { base: Deal['hands']; result: string } | null = null;
  const restBase = () => (rest && rest.result === toPbn(deal) ? rest.base : null);
  const restBtn = button(t.dealRest, () => {
    const base = restBase() ?? structuredClone(deal.hands);
    const hands = dealRest(base);
    if (!hands) return;
    deal.hands = hands;
    rest = { base, result: toPbn(deal) };
    refresh();
  });
  const actions = h('div', { class: 'hv-buttons' },
    button(t.random, () => { deal.hands = randomHands(); deal.auction = []; deal.notes = []; refresh(); }, 'hv-btn hv-btn-primary'),
    restBtn,
    button(t.clear, () => {
      for (const seat of SEATS) deal.hands[seat] = emptyHand();
      deal.auction = [];
      deal.notes = [];
      active = 'N';
      refresh();
      handInputs.N.focus();
    }),
  );

  view.addEventListener('click', (e) => {
    const target = e.target as Element;
    const seat = target.closest<HTMLElement>('.hv-hand')?.dataset.seat as Seat | undefined;
    if (!editing) return;
    if (seat && !play) {
      dealPanel.open = true;
      handInputs[seat].focus();
    }
    const index = target.closest<HTMLElement>('[data-index]')?.dataset.index;
    if (index !== undefined) {
      selected = Number(index);
      auctionPanel.open = true;
      refresh();
      noteInput.focus();
    }
  });

  const pollBtn = h('button', { type: 'button', class: 'hv-play-toggle' }, t.poll);
  pollBtn.addEventListener('click', () => {
    deal.poll = deal.poll ? null : defaultPoll(deal, play);
    if (deal.poll) setEditing(true);
    refresh();
  });

  const editBtn = h('button', { type: 'button', class: 'hv-play-toggle hv-edit-toggle' }, `✎ ${t.edit}`);
  function setEditing(on: boolean) {
    editing = on;
    store(sessionStorage, 'hv-edit', on ? '1' : '0');
  }
  editBtn.addEventListener('click', () => { setEditing(!editing); refresh(); });
  const shareBtn = h('button', { type: 'button', class: 'hv-play-toggle', 'aria-pressed': 'false', 'aria-controls': 'hv-share' }, t.share);
  const sharePanel = h('div', { class: 'hv-share', id: 'hv-share', hidden: true },
    h('div', { class: 'hv-buttons' }, nativeShare, copyLink, copyImage, downloadImage, copyText),
    h('div', { class: 'hv-view-links' }, solver, bbo));
  shareBtn.addEventListener('click', () => {
    sharePanel.hidden = !sharePanel.hidden;
    shareBtn.setAttribute('aria-pressed', String(!sharePanel.hidden));
  });

  const pollYou = h('select', { class: 'hv-input' }, SEATS.map((seat) => h('option', { value: seat }, t.seats[seat])));
  const pollForm = h('select', { class: 'hv-input' },
    h('option', { value: '' }, t.pollNoForm),
    (['teams', 'pairs', 'mp', 'custom'] as const).map((f) => h('option', { value: f }, t.forms[f])));
  const pollFormText = h('input', { class: 'hv-input', placeholder: t.formTextPlaceholder, autocomplete: 'off', 'aria-label': t.pollForm });
  const pollSeats = SEATS.map((seat) => {
    const b = h('button', { type: 'button', class: 'hv-tab', 'data-seat': seat, 'aria-pressed': 'false' }, seat);
    b.addEventListener('click', () => {
      const q = deal.poll!;
      q.visible = q.visible.includes(seat) ? q.visible.filter((s) => s !== seat) : SEATS.filter((s) => s === seat || q.visible.includes(s));
      refresh();
    });
    return b;
  });
  const pollText = h('textarea', { class: 'hv-input hv-poll-input', rows: 4, id: 'hv-poll-text' });
  const pollQuestion = h('input', { class: 'hv-input', id: 'hv-poll-q', placeholder: t.pollQuestion, autocomplete: 'off' });
  const pollCardsInput = h('input', { class: 'hv-input hv-auction-input', id: 'hv-poll-cards', placeholder: 'SA S8 S2 S5', autocomplete: 'off', spellcheck: 'false' });
  const edit = (f: (q: Poll) => void) => () => { if (deal.poll) { f(deal.poll); refresh(); } };
  pollYou.addEventListener('change', edit((q) => {
    const old = q.you;
    q.you = pollYou.value as Seat;
    q.visible = SEATS.filter((s) => s === q.you || (s !== old && q.visible.includes(s)));
  }));
  pollForm.addEventListener('change', edit((q) => (q.form = pollForm.value as Form)));
  pollFormText.addEventListener('input', edit((q) => (q.formText = pollFormText.value)));
  pollText.addEventListener('input', edit((q) => (q.text = pollText.value)));
  pollCardsInput.addEventListener('input', edit((q) => (q.cards = pollCardsInput.value)));
  const hidePlayedBox = h('input', { type: 'checkbox' });
  hidePlayedBox.addEventListener('change', edit((q) => (q.hidePlayed = hidePlayedBox.checked)));
  const hidePlayedRow = h('label', { class: 'hv-toggle' }, hidePlayedBox, t.hidePlayed);
  pollQuestion.addEventListener('input', edit((q) => (q.question = pollQuestion.value.trim() ? pollQuestion.value : '')));
  const pollEditor = h('div', { class: 'hv-poll-edit' },
    h('div', { class: 'hv-poll-row' },
      h('label', {}, h('span', {}, t.pollYou), pollYou),
      h('label', {}, h('span', {}, t.pollForm), pollForm),
    ),
    pollFormText,
    h('div', { class: 'hv-poll-seats' }, h('span', {}, t.pollVisible), h('div', { class: 'hv-tabs' }, pollSeats)),
    h('label', { for: 'hv-poll-text' }, t.pollText), pollText, h('p', { class: 'hv-help' }, t.pollTextHelp),
    h('label', { for: 'hv-poll-cards' }, t.pollCards), pollCardsInput, hidePlayedRow, h('p', { class: 'hv-help' }, t.pollCardsHelp),
    h('label', { for: 'hv-poll-q' }, t.pollQuestionLabel), pollQuestion,
  );

  function syncPollEditor() {
    const q = deal.poll;
    pollPanel.hidden = !q;
    if (!q) return;
    const focused = document.activeElement;
    pollYou.value = q.you;
    pollForm.value = q.form;
    pollFormText.hidden = q.form !== 'custom';
    if (focused !== pollFormText) pollFormText.value = q.formText;
    pollQuestion.placeholder = defaultQuestion(deal, t);
    for (const b of pollSeats) b.setAttribute('aria-pressed', String(q.visible.includes(b.dataset.seat as Seat)));
    if (focused !== pollText) pollText.value = q.text;
    if (focused !== pollQuestion) pollQuestion.value = q.question;
    if (focused !== pollCardsInput) pollCardsInput.value = q.cards;
    hidePlayedBox.checked = !!q.hidePlayed;
    hidePlayedRow.hidden = !pollCardsInput.value.trim();
  }

  const pollPanel = panel('poll', t.poll, true, pollEditor);
  const loadPanel = panel('load', t.loadTitle, true,
    h('div', { class: 'hv-buttons' }, loadBtn, fileInput, photoBtn, photoInput, tcBtn, allBtn),
    tcRow,
    pbnInfo,
    h('p', { class: 'hv-help' }, photoUrl ? t.loadHelpPhoto : t.loadHelp));
  const dealPanel = panel('deal', t.dealTitle, true,
    h('div', { class: 'hv-meta' },
      h('label', {}, h('span', {}, t.board), boardInput),
      h('label', {}, h('span', {}, t.dealer), dealerSelect),
      h('label', {}, h('span', {}, t.vul), vulSelect),
    ),
    h('fieldset', { class: 'hv-hands' }, h('legend', {}, t.hands), handRows, h('p', { class: 'hv-help' }, t.handHelp)),
    h('details', { class: 'hv-picker', open: true },
      h('summary', {}, t.picker),
      h('p', { class: 'hv-help' }, t.pickerHelp),
      h('div', { class: 'hv-tabs', role: 'group' }, seatTabs),
      h('div', { class: 'hv-pick-grid' }, pickerRows),
    ),
    h('div', { class: 'hv-pbn-row' },
      h('label', { for: 'hv-pbn' }, t.pbn),
      h('div', { class: 'hv-pbn-line' }, pbnInput, pbnCopy),
      pbnError,
    ),
    actions,
    h('p', { class: 'hv-help' }, t.dealRestHelp));
  const auctionPanel = panel('auction', t.auction, true,
    h('div', { class: 'hv-auction-edit' },
      h('label', { for: 'hv-auction', class: 'hv-sr' }, t.auction),
      auctionInput, auctionError, biddingBox, annotRow, annotHelp,
      h('p', { class: 'hv-help' }, t.auctionHelp),
    ));
  const tdPanel = panel('td', t.tdTitle, false, tdBox);
  const genPanel = panel('gen', t.genTitle, false,
    h('div', { class: 'hv-tabs hv-gen-tabs', role: 'group' }, genTabs.map((x) => x.b)),
    rulesPane, scriptPane,
    h('div', { class: 'hv-buttons hv-gen-go' }, h('label', { for: 'hv-gen-count' }, t.genCount), genCount, genBtn, genClear, pbnSave),
    genStatus);
  rulesPane.append(
    h('p', { class: 'hv-help' }, t.genHelp),
    h('div', { class: 'hv-gen-row hv-gen-head' }, h('span', {}), h('span', {}, t.genHcp),
      SUITS.map((suit) => h('span', { class: `hv-suit-${suit.toLowerCase()}` }, SUIT_GLYPH[suit])), h('span', {})),
    ...genRows.map((r) => r.el));
  showGenTab();
  const editor = h('section', { class: 'hv-editor', 'aria-label': t.edit }, pollPanel, loadPanel, genPanel, dealPanel, auctionPanel, tdPanel);

  root.replaceChildren(
    h('section', { class: 'hv-view' }, boardBar, view,
      h('div', { class: 'hv-bar' }, playBtn, pollBtn, shareBtn, editBtn),
      sharePanel,
      h('div', { class: 'hv-view-opts' }, hcpToggle.el, ddToggle.el),
      status),
    editor,
  );

  function refresh() {
    root.classList.toggle('hv-editing', editing);
    editor.hidden = !editing;
    editBtn.setAttribute('aria-pressed', String(editing));
    tdPanel.classList.toggle('hv-panel-on', deal.td.auction || deal.td.revoke);
    boardBar.hidden = boards.length < 2;
    pbnSave.hidden = boards.length < 2 || boards.some((d) => !d);
    if (boards.length > 1) {
      boardSelect.value = String(boardIndex);
      prevBoard.disabled = boardIndex === 0;
      nextBoard.disabled = boardIndex === boards.length - 1;
    }

    const focused = document.activeElement;
    if (focused !== boardInput) boardInput.value = deal.board ? String(deal.board) : '';
    dealerSelect.value = deal.dealer;
    vulSelect.value = deal.vul;

    for (const seat of SEATS) {
      const size = handSize(deal.hands[seat]);
      if (focused !== handInputs[seat]) {
        handInputs[seat].value = handToString(deal.hands[seat]);
        handInputs[seat].removeAttribute('aria-invalid');
        handErrors[seat].textContent = '';
      }
      handCounts[seat].textContent = t.cards(size);
      handCounts[seat].classList.toggle('hv-full', size === 13);
    }

    const owners = cardOwners(deal);
    for (const [card, b] of cardButtons) {
      const seats = owners.get(card) ?? [];
      b.dataset.owner = seats.length > 1 ? 'clash' : seats[0] ?? '';
      b.classList.toggle('hv-mine', seats.includes(active));
      b.querySelector('small')!.textContent = seats.join('');
    }
    for (const tab of seatTabs) {
      const seat = tab.dataset.seat as Seat;
      tab.setAttribute('aria-pressed', String(seat === active));
      tab.dataset.count = String(handSize(deal.hands[seat]));
    }

    if (focused !== pbnInput) {
      pbnInput.value = toPbn(deal);
      pbnInput.removeAttribute('aria-invalid');
      pbnError.textContent = '';
    }

    if (focused !== auctionInput) {
      auctionInput.value = formatAuction(deal.auction, deal.notes);
      auctionInput.removeAttribute('aria-invalid');
      auctionError.textContent = '';
    }
    for (const [call, b] of callButtons) b.disabled = deal.td.auction ? isComplete(deal.auction) : !isLegal(deal.auction, deal.dealer, call);
    tdAuction.checked = deal.td.auction;
    tdRevoke.checked = deal.td.revoke;
    undoBtn.disabled = !deal.auction.length;

    const ci = current();
    annotRow.hidden = ci < 0;
    annotHelp.hidden = ci < 0;
    if (ci >= 0) {
      annotLabel.replaceChildren(`${t.callNo(ci + 1)}: `, ...callParts(deal.auction[ci]!, t).map((p) => (p.suit ? h('span', { class: `hv-suit-${p.suit.toLowerCase()}` }, p.text) : p.text)));
      alertBtn.setAttribute('aria-pressed', String(!!deal.notes[ci]?.alert));
      if (focused !== noteInput) noteInput.value = deal.notes[ci]?.note ?? '';
    }
    hcpToggle.box.checked = deal.show.hcp;
    ddToggle.box.checked = deal.show.dd;
    ddToggle.el.hidden = !analyse;

    const dups = duplicates(deal);
    const shape = dealShape(deal);
    const complete = shape.kind === 'full';
    const playable = !!dds && (complete || shape.kind === 'ending');
    if (!playable) play = null;
    if (play && toPbn(deal) !== playDeal) play.played = [];
    playDeal = toPbn(deal);
    playBtn.hidden = !dds;
    pollBtn.setAttribute('aria-pressed', String(!!deal.poll));
    hcpToggle.el.hidden = !!deal.poll;
    ddToggle.el.hidden ||= !!deal.poll;
    syncPollEditor();
    playBtn.disabled = !playable;
    playBtn.textContent = play ? `■ ${t.stopShort}` : `▶ ${t.play}`;
    playBtn.setAttribute('aria-pressed', String(!!play));
    requestDd(playable);
    renderView();
    status.replaceChildren(
      ...dups.map(([card, seats]) => h('span', { class: 'hv-warn' }, t.dup(SUIT_GLYPH[card[0] as 'S'] + card[1], seats.join(', ')))),
      !editing || shape.kind === 'clash' ? '' : shape.kind === 'full' ? t.done : shape.kind === 'ending' ? t.ending(shape.cards) : t.missing(shape.missing),
      ddStatus,
    );
    status.classList.toggle('hv-ok', complete || shape.kind === 'ending');
    const base = restBase();
    const again = !!base && SEATS.filter((seat) => handSize(base[seat]) < 13).length > 1;
    restBtn.textContent = again ? t.dealRestAgain : t.dealRest;
    restBtn.disabled = dups.length > 0 || !(again || shape.kind === 'partial' || shape.kind === 'ending');
    solver.hidden = bbo.hidden = !complete;
    if (complete) {
      solver.href = solverUrl(deal);
      bbo.href = bboUrl(deal);
    }

    writeHash(deal, play);
  }

  window.addEventListener('hashchange', () => {
    const next = readHash();
    const nextPlay = dds ? readPlay() : null;
    if (next && (key(next) !== key(deal) || playCode(nextPlay) !== playCode(play))) {
      deal = next;
      play = nextPlay;
      playDeal = toPbn(deal);
      refresh();
    }
  });

  restoreFile();
  refresh();
}

const root = document.getElementById('handviewer');
if (root) mount(root);
