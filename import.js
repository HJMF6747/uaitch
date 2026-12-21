'use strict';

/* Traz listas de uma cópia do Uaitch ou das exportações do TV Time, Trakt, Simkl, MyAnimeList, Goodreads e Netflix.
   Tudo é lido no aparelho; só os nomes e códigos dos títulos vão para os catálogos. */

/* ---------- Leitura dos arquivos ---------- */

const MAX_BYTES = 100 * 1024 * 1024;

async function inflate(bytes, format, max = MAX_BYTES) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format)).getReader();
  const chunks = [];
  let size = 0;
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    size += r.value.length;
    // Um arquivo pequeno pode virar gigante ao abrir e travar o celular.
    if (size > max) { reader.cancel(); throw new Error('grande'); }
    chunks.push(r.value);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

async function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('zip');
  const files = [];
  let room = MAX_BYTES; // vale para a soma de todos
  let at = view.getUint32(end + 16, true);
  for (let k = view.getUint16(end + 10, true); k > 0; k--) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('zip');
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameSize = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameSize));
    const local = view.getUint32(at + 42, true);
    if (/\.(json|csv|xml)$/i.test(name)) {
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = bytes.subarray(start, start + size);
      if (method !== 0 && method !== 8) throw new Error('zip');
      const body = method === 8 ? await inflate(data, 'deflate-raw', room) : data;
      room -= body.length;
      if (room < 0) throw new Error('grande');
      files.push({ name, text: new TextDecoder().decode(body) });
    }
    at += 46 + nameSize + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return files;
}

async function readFiles(file) {
  if (file.size > MAX_BYTES) throw new Error('grande');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return unzip(bytes);
  const plain = bytes[0] === 0x1f && bytes[1] === 0x8b ? await inflate(bytes, 'gzip') : bytes;
  return [{ name: file.name.replace(/\.gz$/i, ''), text: new TextDecoder().decode(plain) }];
}

function parseCSV(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let k = text.charCodeAt(0) === 0xfeff ? 1 : 0; k < text.length; k++) {
    const c = text[k];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[k + 1] === '"') { cell += '"'; k++; } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n') {
      row.push(cell.replace(/\r$/, ''));
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [names = [], ...body] = rows;
  return body.map((r) => Object.fromEntries(names.map((n, k) => [n.trim(), r[k] ?? ''])));
}

/* ---------- Formatos ---------- */

const outOf5 = (n) => (Number(n) > 0 ? Math.min(5, Math.max(1, Math.round(Number(n) / 2))) : 0);
const OUTSIDE_STATUS = {
  watching: 'watching', completed: 'done', plantowatch: 'want', plan_to_watch: 'want', 'plan to watch': 'want',
  hold: 'paused', 'on-hold': 'paused', on_hold: 'paused', dropped: 'dropped', notinteresting: 'dropped',
};
const outsideStatus = (s) => { const k = String(plain(s)).toLowerCase(); return Object.hasOwn(OUTSIDE_STATUS, k) ? OUTSIDE_STATUS[k] : 'want'; };

function createCollector() {
  const map = new Map();
  return {
    list: () => [...map.values()],
    get(type, title, year, ids = {}) {
      const name = String(plain(title)).trim();
      if (!name) return null;
      const key = `${type}|${ids.mal || ids.tmdb || ids.imdb || ids.tvdb || ids.goodreads || `${fold(name)}|${type === 'filme' ? year || '' : ''}`}`;
      if (!map.has(key)) map.set(key, { type, title: name, year: Number(year) || null, ids, status: null, season: 0, ep: 0, rating: 0, notes: '' });
      return map.get(key);
    },
  };
}

function sawEpisode(entry, season, ep) {
  const s = Number(season);
  const e = Number(ep);
  if (!entry || !(s > 0 && s <= MAX_SEASONS) || !(e > 0 && e <= MAX_COUNT)) return;
  if (s > entry.season || (s === entry.season && e > entry.ep)) { entry.season = s; entry.ep = e; }
  entry.status = 'watching';
}

function readSimkl(data, out) {
  for (const [key, type] of [['shows', 'serie'], ['anime', 'anime'], ['movies', 'filme']]) {
    for (const row of Array.isArray(data[key]) ? data[key] : []) {
      const media = row?.show || row?.movie || row?.anime;
      if (!media) continue;
      const entry = out.get(type, media.title, media.year, media.ids || {});
      if (!entry) continue;
      entry.status = outsideStatus(row.status);
      entry.rating = outOf5(row.user_rating);
      if (row.memo?.text) entry.notes = String(row.memo.text);
      const last = /S(\d+)E(\d+)/i.exec(row.last_watched || '') || /()E(\d+)/i.exec(row.last_watched || '');
      if (last) { entry.season = Number(last[1]) || 1; entry.ep = Number(last[2]); }
      if (type === 'anime' && row.watched_episodes_count) { entry.season = 1; entry.ep = Number(row.watched_episodes_count) || 0; }
    }
  }
}

function readTrakt(name, rows, out) {
  const file = name.toLowerCase();
  const kind = /watchlist/.test(file) ? 'want' : /rating/.test(file) ? 'rating' : /histor|watched/.test(file) ? 'seen' : null;
  if (!kind) return;
  for (const row of rows) {
    const media = row?.show || row?.movie;
    if (!media) continue;
    const entry = out.get(row.show ? 'serie' : 'filme', media.title, media.year, media.ids || {});
    if (!entry) continue;
    if (kind === 'want') {
      if (!row.episode && !row.season) entry.status ||= 'want';
    } else if (kind === 'rating') {
      if (!row.episode && !row.season) entry.rating = outOf5(row.rating);
    } else if (row.movie) entry.status = 'done';
    else if (row.episode) sawEpisode(entry, row.episode.season, row.episode.number);
    else for (const s of row.seasons || []) for (const e of s.episodes || []) sawEpisode(entry, s.number, e.number);
  }
}

function readTvTime(rows, out) {
  for (const row of rows) {
    if (row.series_name) {
      const entry = out.get('serie', row.series_name);
      if (Number(row.episode_number) > 0) sawEpisode(entry, row.season_number, row.episode_number);
      else entry.status ||= 'want';
    } else if (row.movie_name) {
      const entry = out.get('filme', row.movie_name, /^(18|19|20)\d\d/.exec(row.release_date || '')?.[0]);
      if (/^(re)?watch$/i.test(row.type || '')) entry.status = 'done';
      else entry.status ||= 'want';
    }
  }
}

function readMal(text, out) {
  const doc = new DOMParser().parseFromString(text, 'text/xml');
  for (const node of doc.querySelectorAll('myanimelist > anime')) {
    const get = (tag) => node.querySelector(tag)?.textContent.trim() || '';
    const entry = out.get('anime', get('series_title'), null, { mal: get('series_animedb_id') });
    if (!entry) continue;
    entry.status = outsideStatus(get('my_status'));
    entry.rating = outOf5(get('my_score'));
    entry.season = 1;
    entry.ep = Number(get('my_watched_episodes')) || 0;
    entry.notes = get('my_comments');
  }
}

const SHELVES = { read: 'done', 'currently-reading': 'watching', 'to-read': 'want', dnf: 'dropped', 'did-not-finish': 'dropped', abandoned: 'dropped' };
function readGoodreads(rows, out) {
  for (const row of rows) {
    // “Harry Potter e a Pedra Filosofal (Harry Potter, #1)”: a coleção atrapalha a busca.
    const title = (row.Title || '').replace(/\s*\([^()]*#[^()]*\)\s*$/, '');
    const entry = out.get('livro', title, row['Original Publication Year'] || row['Year Published'], { goodreads: row['Book Id'] });
    if (!entry) continue;
    const shelf = row['Exclusive Shelf'];
    const year = /^(19|20)\d\d/.exec(row['Date Read'] || '')?.[0];
    entry.status = Object.hasOwn(SHELVES, shelf) ? SHELVES[shelf] : year ? 'done' : 'want';
    entry.rating = Math.min(5, int(row['My Rating'], 0, 0));
    entry.author = row.Author || '';
    entry.pages = int(row['Number of Pages'], 1, null);
    entry.isbn = readIsbn((row.ISBN13 || '').replace(/\D/g, '')) || readIsbn((row.ISBN || '').replace(/[^\dXx]/g, '')) || '';
    entry.notes = row['Private Notes'] || '';
    // A data de leitura põe o livro na retrospectiva do ano certo.
    if (year && entry.status === 'done') entry.recap = { [year]: true };
  }
}

/* O histórico da Netflix só tem o nome inteiro e o dia: “Dark: Temporada 2: Fantasmas”, “10/03/2024”. */
const SEASON_PART = /^(?:temporada|season|parte|part|volume|livro|book|cap[ií]tulo|chapter)\s+(\d{1,3})$/i;
const ONE_SEASON = /^(?:miniss[ée]rie|s[ée]rie limitada|limited series|miniseries)$/i;

// O dia vem no formato do país do perfil. O arquivo inteiro ajuda a saber quem é o dia e quem é o mês.
function netflixDates(list) {
  const cut = list.map((d) => String(d).trim().split(/\D+/).map(Number));
  const monthFirst = !cut.some((p) => p[0] > 12 && p[0] < 32) && cut.some((p) => p[1] > 12);
  return cut.map((p) => {
    if (p.length < 3) return 0;
    const [y, m, d] = p[0] > 31 ? p : monthFirst ? [p[2], p[0], p[1]] : [p[2], p[1], p[0]];
    if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return 0;
    const t = new Date(y < 100 ? 2000 + y : y, m - 1, d, 12).getTime();
    return t > 0 ? Math.min(t, Date.now()) : 0;
  });
}

function readNetflix(rows, out) {
  const cells = rows.map((r) => Object.values(r)).filter((r) => r[0]?.trim());
  const dates = netflixDates(cells.map((r) => r[1] || ''));
  const seen = cells.map((r, k) => {
    const bits = r[0].trim().split(/:\s+/);
    const at = bits.findIndex((b, n) => n > 0 && n < bits.length - 1 && (SEASON_PART.test(b) || ONE_SEASON.test(b) || (b.startsWith(`${bits[0]} `) && /^\d{1,3}$/.test(b.slice(bits[0].length + 1)))));
    if (at < 1) return { bits, t: dates[k] };
    return { bits, t: dates[k], show: bits.slice(0, at).join(': '), season: Number(/(\d+)$/.exec(bits[at])?.[1]) || 1, name: bits.slice(at + 1).join(': ') };
  });
  // Sem temporada no nome pode ser filme (“Duna: Parte Dois”) ou série: muita coisa com o mesmo começo é série.
  const same = new Map();
  for (const x of seen) if (!x.show && x.bits.length > 1) same.set(x.bits[0], (same.get(x.bits[0]) || 0) + 1);
  const shows = new Set(seen.filter((x) => x.show).map((x) => x.show));
  for (const x of seen.reverse()) { // o arquivo vem do mais novo pro mais velho
    if (!x.show && x.bits.length > 1 && (shows.has(x.bits[0]) || same.get(x.bits[0]) >= 5)) Object.assign(x, { show: x.bits[0], season: 1, name: x.bits.slice(1).join(': ') });
    const entry = out.get(x.show ? 'serie' : 'filme', x.show || x.bits.join(': '));
    if (!entry) continue;
    entry.netflix ||= [];
    if (x.show ? entry.netflix.some((e) => e.season === x.season && e.name === x.name) : entry.netflix.length) continue;
    entry.netflix.push({ t: x.t, season: x.season, name: x.name });
    entry.status = x.show ? 'watching' : 'done';
  }
  for (const entry of out.list()) if (entry.netflix) placeNetflix(entry);
}

// Em que episódio cada um cai: pelo nome no catálogo, pelo número no nome ou, sem isso, pela ordem em que viu.
function placeNetflix(entry, names = new Map()) {
  const history = new Map();
  if (entry.type === 'filme') {
    const [{ t }] = entry.netflix;
    entry.history = t ? [{ t, s: null, e: null, n: 1, done: true }] : [];
    return;
  }
  const count = new Map();
  entry.season = 0;
  entry.ep = 0;
  for (const x of entry.netflix) {
    count.set(x.season, (count.get(x.season) || 0) + 1);
    const e = names.get(`${x.season}|${fold(x.name)}`) || Number(/^(?:epis[oó]dio|episode|cap[ií]tulo|chapter)\s+(\d{1,4})\b/i.exec(x.name)?.[1]) || count.get(x.season);
    sawEpisode(entry, x.season, e);
    if (!x.t) continue;
    const day = history.get(x.t);
    if (!day) history.set(x.t, { t: x.t, s: x.season, e, n: 1, done: false });
    else {
      day.n++;
      if (x.season > day.s || (x.season === day.s && e > day.e)) Object.assign(day, { s: x.season, e });
    }
  }
  entry.history = [...history.values()].sort((a, b) => a.t - b.t);
}

async function nameNetflix(entry, id) {
  if (!id.startsWith('tmdb-tv:')) return; // o TVmaze só tem os nomes em inglês
  const names = new Map();
  for (const s of new Set(entry.netflix.map((x) => x.season))) {
    try { for (const x of await fetchEpisodes(id, s) || []) if (x.name) names.set(`${s}|${fold(x.name)}`, x.e); } catch { /* fica pela ordem */ }
  }
  placeNetflix(entry, names);
}

// Terminou: a última anotação leva o “Cabô”. Parou faz tempo: num fica entulhando o “Tô veno”.
function settleNetflix(item) {
  const last = item.history.at(-1);
  if (!last) return;
  if (item.status === 'done') last.done = true;
  else if (item.status === 'watching' && !atEnd(item) && Date.now() - last.t > 120 * 864e5) item.status = 'paused';
}

function readOutside(files) {
  const out = createCollector();
  for (const { name, text } of files) {
    if (/^\s*</.test(text)) readMal(text, out);
    else if (/^\s*[[{]/.test(text)) {
      let data;
      try { data = JSON.parse(text); } catch { continue; }
      if (Array.isArray(data)) readTrakt(name, data, out);
      else if (data) readSimkl(data, out);
    } else {
      const head = text.slice(0, text.indexOf('\n'));
      if (/series_name|movie_name/.test(head)) readTvTime(parseCSV(text), out);
      else if (/^\W*t[ií]t(le|ulo)"?,\s*"?dat[ea]"?\s*$/i.test(head)) readNetflix(parseCSV(text), out);
      else if (/Exclusive Shelf/.test(head)) readGoodreads(parseCSV(text), out);
    }
  }
  // Só nota, sem dizer se viu: quem deu nota já viu.
  return out.list().map((e) => ({ ...e, season: int(e.season, 0, 0, MAX_SEASONS), ep: int(e.ep, 0, 0), status: e.status || (e.rating ? 'done' : 'want') }));
}

/* ---------- Achar cada título nos catálogos ---------- */

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

function pickExact(results, entry) {
  const same = results.filter((r) => [r.title, r.original, ...(r.names || [])].some((t) => t && fold(t) === fold(entry.title)));
  if (entry.year) return same.find((r) => Math.abs((r.year || 0) - entry.year) <= 1) || null;
  return same[0] || null;
}

async function resolveEntry(entry) {
  const { ids, type } = entry;
  if (type === 'livro') {
    await pause(300);
    const [hit] = entry.isbn ? await searchBooks(`isbn:${entry.isbn}`) : [];
    // O ano muda de edição pra edição: aqui vale o nome.
    return hit || pickExact(await searchBooks(`${entry.title} ${entry.author}`), { ...entry, year: null });
  }
  if (type === 'anime') {
    await pause(400);
    return pickExact(await search.anime(entry.title), entry);
  }
  if (tmdbKey) {
    await pause(60);
    const kind = type === 'filme' ? 'movie' : 'tv';
    if (Number(ids.tmdb)) return { id: `tmdb-${kind}:${Number(ids.tmdb)}`, type, title: entry.title };
    for (const [from, value] of [['imdb_id', ids.imdb], ['tvdb_id', ids.tvdb]]) {
      if (!value) continue;
      const hit = (await tmdb(`find/${encodeURIComponent(value)}`, { external_source: from }))[`${kind}_results`]?.[0];
      if (hit) return tmdbResult(kind, hit);
    }
    const { results } = await tmdb(`search/${kind}`, { query: entry.title });
    return pickExact(results.map((r) => ({ ...tmdbResult(kind, r), original: r.original_title || r.original_name })), entry);
  }
  if (type === 'filme') {
    await pause(200);
    return pickExact(await search.filme(entry.title), entry);
  }
  await pause(550);
  for (const [from, value] of [['imdb', ids.imdb], ['thetvdb', ids.tvdb]]) {
    if (!value) continue;
    try {
      const s = await getJSON(`https://api.tvmaze.com/lookup/shows?${from}=${encodeURIComponent(value)}`);
      return { id: `tvmaze:${s.id}`, type, title: s.name, year: Number(s.premiered?.slice(0, 4)) || null, poster: s.image?.medium };
    } catch (err) { if (err.status !== 404) throw err; }
  }
  return pickExact(await search.serie(entry.title), entry);
}

// O MyAnimeList dá o número de cada anime, e o Wikidata sabe qual é ele no nosso catálogo.
async function resolveMal(entries) {
  const found = new Map();
  const byCode = new Map(entries.filter((e) => Number(e.ids.mal)).map((e) => [Number(e.ids.mal), e]));
  const codes = [...byCode.keys()];
  for (let k = 0; k < codes.length; k += 120) {
    const rows = await wikidataRows(`SELECT ?a ?b WHERE { VALUES ?a { ${codes.slice(k, k + 120).map((n) => `"${n}"`).join(' ')} } ?x wdt:P4086 ?a ; wdt:P5732 ?b }`, 20000);
    // Temporada partida em duas: fica com a primeira.
    for (const { a, b } of rows.filter((r) => /^\d+$/.test(r.b)).sort((x, y) => x.b - y.b)) {
      const entry = byCode.get(Number(a));
      if (entry && !found.has(Number(a))) found.set(Number(a), { id: `bangumi:${b}`, type: 'anime', title: entry.title });
    }
  }
  return found;
}

// O mesmo título pode já estar na lista vindo de outro catálogo.
const sameTitle = (i, m) => i.id === m.id || (Boolean(m.year) && i.type === m.type && i.year === m.year && fold(i.title) === fold(m.title));

function buildItem(entry, match, extra) {
  const item = cleanItem({
    ...(match || { id: `manual:${entry.type}-${fold(entry.title).replace(/[^a-z0-9]+/g, '-')}-${entry.year || ''}`, type: entry.type, title: entry.title, year: entry.year, author: entry.author, ended: entry.type === 'filme' || entry.type === 'livro' }),
    ...extra, whereAuto: extra.where ?? match?.where, status: entry.status, rating: entry.rating, notes: entry.notes, recap: entry.recap, history: entry.history, updated: Date.now(),
  });
  if (item.single) {
    if (item.status === 'watching' && entry.ep) item.status = 'done';
    return item;
  }
  if (item.status === 'done' && (match || !entry.ep)) {
    finish(item, false);
    return item;
  }
  if (entry.ep) {
    const s = item.seasons.find((x) => x.n === entry.season);
    if (s) {
      item.season = s.n;
      item.ep = s.count === null ? entry.ep : Math.min(entry.ep, s.count);
    } else if (match) {
      // A divisão de temporadas do catálogo é outra: fica na última conhecida antes dela.
      const last = item.seasons.findLast((x) => x.n < entry.season && x.count);
      if (last) { item.season = last.n; item.ep = last.count; }
    } else {
      item.seasons = Array.from({ length: entry.season }, (_, k) => ({ n: k + 1, count: null }));
      item.season = entry.season;
      item.ep = entry.ep;
    }
  }
  if (item.status === 'watching' && item.ended && item.ep && atEnd(item)) finish(item, false);
  return item;
}

/* ---------- Tela ---------- */

let importStop = false;
let importRun = 0; // cada arquivo é uma vez; a anterior para quando outra começa
let importEntries = [];

async function importAny(file) {
  importRun++;
  let files;
  try {
    files = await readFiles(file);
  } catch {
    return toast('Num consegui abrir esse arquivo. Ele pode tá incompleto ou ser grande demais.');
  }
  if (files.length === 1 && /^\s*\{/.test(files[0].text)) {
    let data = null;
    try { data = JSON.parse(files[0].text); } catch { /* cai no aviso abaixo */ }
    if (Array.isArray(data?.items)) {
      goals = mergeGoals(goals, cleanGoals(data.goals));
      if (!data.items.length && Object.keys(goals).length) {
        const ok = save();
        render();
        return ok && toast('Metas trazidas da cópia. Título num tinha nenhum.');
      }
      return importOwn(data.items);
    }
  }
  try { importEntries = readOutside(files); } catch { importEntries = []; }
  if (!importEntries.length) return toast('Num reconheci esse arquivo. Serve cópia do Uaitch, TV Time, Trakt, Simkl, MyAnimeList, Goodreads ou Netflix.');
  const count = (type) => importEntries.filter((e) => e.type === type).length;
  const kinds = [['serie', 'série'], ['filme', 'filme'], ['anime', 'anime'], ['livro', 'livro']].filter(([k]) => count(k))
    .map(([k, name]) => `${count(k)} ${name}${count(k) > 1 ? 's' : ''}`).join(', ').replace(/, ([^,]*)$/, ' e $1');
  $('importStatus').textContent = `Achei ${kinds}. O que já tá nas suas listas num muda.`;
  $('importHint').hidden = Boolean(tmdbKey) || count('livro') === importEntries.length;
  $('importMissing').replaceChildren(...(importEntries.some((e) => e.netflix) ? pickNetflix() : []));
  $('importStart').hidden = false;
  $('importCancel').textContent = 'Agora não';
  $('importDialog').showModal();
}

// Na Netflix entra até o que a pessoa abriu sem querer ou o que outro viu no perfil dela.
function pickNetflix() {
  const boxes = [];
  const list = [...importEntries].sort((a, b) => a.title.localeCompare(b.title, 'pt-BR')).map((e) => {
    const box = el('input', { type: 'checkbox', checked: true, onchange: () => { e.off = !box.checked; } });
    boxes.push(box);
    return el('label', { className: 'pick' }, box, el('span', {}, e.title, el('small', { textContent: e.type === 'filme' ? 'Filme' : `Série, ${e.netflix.length === 1 ? '1 episódio' : `${e.netflix.length} episódios`}` })));
  });
  const all = (on) => () => boxes.forEach((b) => { if (b.checked !== on) { b.checked = on; b.onchange(); } });
  return [
    el('p', { textContent: 'Desmarque o que num é seu ou que cê só abriu:' }),
    el('div', { className: 'row' }, el('button', { type: 'button', textContent: 'Marcar tudo', onclick: all(true) }), el('button', { type: 'button', textContent: 'Desmarcar tudo', onclick: all(false) })),
    el('div', { className: 'recap-list', role: 'group', 'aria-label': 'Títulos do histórico' }, ...list),
    el('p', { className: 'hint', textContent: 'A Netflix num informa o número do episódio. Quando o nome num bate com o catálogo, o app conta pela ordem: confira onde cê parou.' }),
  ];
}

function importOwn(rawItems) {
  const incoming = rawItems.map(cleanItem).filter(Boolean);
  if (!incoming.length) return toast('Essa cópia tá vazia, sô.');
  keepCopy('antes de trazer listas');
  const before = snapshot();
  const merged = new Map(items.map((i) => [i.id, i]));
  incoming.forEach((i) => {
    i.updated = Date.now();
    delete deleted[i.id];
    merged.set(i.id, i);
  });
  items = [...merged.values()];
  commit(`Títulos trazidos da cópia: ${incoming.length}`, before);
}

async function runImport() {
  importStop = false;
  const run = ++importRun;
  const entries = importEntries.filter((e) => !e.off);
  $('importMissing').replaceChildren();
  const stopped = () => importStop || run !== importRun;
  $('importStart').hidden = true;
  $('importCancel').textContent = 'Parar';
  keepCopy('antes de trazer listas');
  const added = [];
  const missing = [];
  let kept = 0;
  let broken = 0;
  let animes = new Map();
  try { animes = await resolveMal(entries.filter((e) => e.type === 'anime')); } catch { /* tenta um por um abaixo */ }

  for (const [k, entry] of entries.entries()) {
    if (stopped()) break;
    $('importStatus').textContent = `Procurano ${k + 1} de ${entries.length}: ${entry.title}`;
    let match = null;
    let extra = {};
    try {
      match = animes.get(Number(entry.ids.mal)) || await resolveEntry(entry);
      if (match && [...items, ...added].some((i) => sameTitle(i, match))) { kept++; continue; }
      if (match && needsDetails(match)) extra = await fetchProgress(match.id);
      if (match && entry.netflix && entry.type === 'serie') await nameNetflix(entry, match.id);
      if (entry.pages) extra = { seasons: [{ n: 1, count: entry.pages }] };
    } catch {
      broken++;
      if (!match) { missing.push(entry.title); continue; }
    }
    const item = buildItem(entry, match, extra);
    if (entry.netflix) settleNetflix(item);
    if (find(item.id) || added.some((i) => i.id === item.id)) { kept++; continue; }
    if (!match) missing.push(entry.title);
    added.push(item);
  }

  const before = snapshot();
  added.filter((i) => !find(i.id)).forEach((i) => { delete deleted[i.id]; items.push(i); });
  if (added.length) commit(`Títulos trazidos: ${added.length}`, before);
  if (run !== importRun) return;
  $('importCancel').textContent = 'Fechar';
  const parts = [`Entraram ${added.length} títulos.`];
  if (kept) parts.push(`${kept} já tavam nas suas listas.`);
  if (broken) parts.push(`${broken} falharam por causa da internet ou do catálogo; traga o arquivo de novo pra tentar esses.`);
  if (importStop) parts.push('Cê parou no meio: traga o arquivo de novo pra continuar.');
  $('importStatus').textContent = parts.join(' ');
  if (missing.length) {
    $('importMissing').replaceChildren(
      el('p', { textContent: 'Num achei com certeza no catálogo. Confira se entraram certo:' }),
      el('ul', {}, ...missing.slice(0, 100).map((t) => el('li', { textContent: t }))));
  }
  importEntries = [];
}

$('importStart').onclick = runImport;
$('importCancel').onclick = () => {
  if ($('importCancel').textContent === 'Parar') importStop = true;
  else $('importDialog').close();
};
$('importDialog').addEventListener('close', () => { importStop = true; });
$('importBtn').onclick = () => $('importFile').click();
$('importFile').onchange = (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) return importAny(file);
};
