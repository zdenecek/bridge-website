// The BK Praha tournaments on the homepage, read from the club's results site: the competitions
// being played now, then the most recently finished. Without the results site the list built
// into the page stays as it is.

const SITE = 'https://vysledky.bkpraha.cz';
const API = `${SITE}/api/results/`;

const en = document.documentElement.lang.startsWith('en');
const T = en ? { live: 'in progress' } : { live: 'hraje se' };

const lastDate = (s) => {
  const dates = (s.events ?? []).map((e) => e.date).filter(Boolean).sort();
  if (dates.length) return dates.at(-1);
  const t = s.tournament;
  if (t?.firstRound) {
    const end = new Date(t.firstRound);
    end.setDate(end.getDate() + 7 * Math.max(0, (t.rounds ?? 1) - 1));
    return end.toISOString().slice(0, 10);
  }
  return '';
};

function link(s) {
  if (s.kind === 'tournament' && s.ref) return `${SITE}/tournament/${s.ref}`;
  if (s.kind === 'prebor' && s.ref) return `${SITE}/prebor/${s.ref}`;
  if (s.kind === 'bavlnka') return `${SITE}/bavlnka`;
  const events = s.events ?? [];
  const ongoing = events.find((e) => e.ongoing);
  return (ongoing ?? events.at(-1))?.url ?? `${SITE}/vysledky`;
}

/** Competitions of the season, flattened: "Skupinovka A – Zima", with state, link and last date. */
function flatten(sections, parent = '') {
  return sections.flatMap((s) => {
    const title = (en && s.title_en) || s.title;
    // "Skupinovka A – Zima" needs its group; an event such as "Velká cena Prahy" names itself.
    const name = parent && s.kind === 'tournament' ? `${parent} – ${title}` : title;
    if (s.kind === 'group') return flatten(s.children ?? [], title);
    return [{ name, state: s.state, url: link(s), date: lastDate(s), dated: !!(s.events ?? []).some((e) => e.date) }];
  });
}

function item(c) {
  const li = document.createElement('li');
  const a = document.createElement('a');
  a.href = c.url;
  a.textContent = c.name;
  li.append(a);
  const note = document.createElement('span');
  if (c.state === 'running') {
    note.className = 'home-live';
    note.textContent = T.live;
  } else if (c.dated && c.date) {
    note.className = 'home-date-after';
    const [, m, d] = c.date.split('-').map(Number);
    note.textContent = en ? c.date.slice(5) : `${d}. ${m}.`;
  }
  if (note.textContent) li.append(' ', note);
  return li;
}

async function load(list) {
  const seasons = await (await fetch(`${API}seasons`)).json();
  const season = await (await fetch(API + seasons[0])).json();
  const all = flatten(season.sections ?? []);
  const running = all.filter((c) => c.state === 'running');
  const done = all.filter((c) => c.state === 'done').sort((a, b) => b.date.localeCompare(a.date));
  const shown = [...running, ...done.slice(0, Number(list.dataset.limit) || 2)];
  if (shown.length) list.replaceChildren(...shown.map(item));
}

for (const list of document.querySelectorAll('ul[data-live="bkpraha"]')) load(list).catch(() => {});
