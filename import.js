'use strict';

/* Traz listas de uma cópia do Uaitch ou das exportações do TV Time, Trakt, Simkl, MyAnimeList e Goodreads.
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
      else if (/Exclusive Shelf/.test(head)) readGoodreads(parseCSV(text), out);
    }
  }
  // Só nota, sem dizer se viu: quem deu nota já viu.
  return out.list().map((e) => ({ ...e, season: int(e.season, 0, 0, MAX_SEASONS), ep: int(e.ep, 0, 0), status: e.status || (e.rating ? 'done' : 'want') }));
}

/* ---------- Achar cada título nos catálogos ---------- */

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

function pickExact(results, entry) {
  const same = results.filter((r) => [r.title, r.original].some((t) => t && fold(t) === fold(entry.title)));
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
    await pause(2100); // o AniList aceita cerca de 30 pedidos por minuto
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

async function resolveMal(entries) {
  const found = new Map();
  const codes = entries.map((e) => Number(e.ids.mal)).filter(Boolean);
  for (let k = 0; k < codes.length; k += 50) {
    const d = await anilist(`query($ids:[Int]){Page(perPage:50){media(idMal_in:$ids,type:ANIME){idMal ${ANIME_FIELDS}}}}`, { ids: codes.slice(k, k + 50) });
    d.Page.media.forEach((m) => found.set(m.idMal, animeResult(m)));
    await pause(2100);
  }
  return found;
}

// O mesmo título pode já estar na lista vindo de outro catálogo.
const sameTitle = (i, m) => i.id === m.id || (Boolean(m.year) && i.type === m.type && i.year === m.year && fold(i.title) === fold(m.title));

function buildItem(entry, match, extra) {
  const item = cleanItem({
    ...(match || { id: `manual:${entry.type}-${fold(entry.title).replace(/[^a-z0-9]+/g, '-')}-${entry.year || ''}`, type: entry.type, title: entry.title, year: entry.year, author: entry.author, ended: entry.type === 'filme' || entry.type === 'livro' }),
    ...extra, whereAuto: extra.where ?? match?.where, status: entry.status, rating: entry.rating, notes: entry.notes, recap: entry.recap, updated: Date.now(),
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
  if (!importEntries.length) return toast('Num reconheci esse arquivo. Serve cópia do Uaitch, TV Time, Trakt, Simkl, MyAnimeList ou Goodreads.');
  const count = (type) => importEntries.filter((e) => e.type === type).length;
  const kinds = count('livro') === importEntries.length ? `${count('livro')} livros` : `${count('serie')} séries, ${count('filme')} filmes e ${count('anime')} animes`;
  $('importStatus').textContent = `Achei ${importEntries.length} títulos: ${kinds}. O que já tá nas suas listas num muda.`;
  $('importHint').hidden = Boolean(tmdbKey) || count('livro') === importEntries.length;
  $('importMissing').replaceChildren();
  $('importStart').hidden = false;
  $('importCancel').textContent = 'Agora não';
  $('importDialog').showModal();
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
  const entries = importEntries;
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
      if (match && /^(tvmaze|tmdb-tv|tmdb-movie):/.test(match.id)) extra = await fetchProgress(match.id);
      if (entry.pages) extra = { seasons: [{ n: 1, count: entry.pages }] };
    } catch {
      broken++;
      if (!match) { missing.push(entry.title); continue; }
    }
    const item = buildItem(entry, match, extra);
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
