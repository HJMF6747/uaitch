'use strict';

const KEY = 'uaitch.v1';
const STATUS = {
  watching: { label: 'Tô veno', empty: 'Uai, cê num tá veno nada?', tip: 'Ponha um trem bão na lista e comece hoje.' },
  want: { label: 'Vô vê', empty: 'Uai, tem nada aqui não, sô!', tip: 'Guarde aqui o que cê quer assistir depois.' },
  paused: { label: 'Dei um tempo', empty: 'Tem nada parado, uai.', tip: 'Cansou mas vai voltar? Deixe aqui que o episódio fica marcado.' },
  done: { label: 'Cabô', empty: 'Cabô nada ainda.', tip: 'O que cê terminar aparece aqui.' },
  dropped: { label: 'Larguei mão', empty: 'Cê num largou mão de nada.', tip: 'Se um trem ficar ruim, pode deixar aqui sem dó.' },
};
// As mesmas listas, com nome de leitura.
const READ_STATUS = {
  watching: { label: 'Tô leno', empty: 'Uai, cê num tá leno nada?', tip: 'Ponha um mangá, manhwa ou livro na lista e comece hoje.' },
  want: { label: 'Vô lê', empty: 'Uai, tem nada aqui não, sô!', tip: 'Guarde aqui o que cê quer ler depois.' },
  paused: { label: 'Dei um tempo', empty: 'Tem nada parado, uai.', tip: 'Cansou mas vai voltar? Deixe aqui que o lugar fica marcado.' },
  done: { label: 'Cabô', empty: 'Cabô nada ainda.', tip: 'O que cê terminar de ler aparece aqui.' },
  dropped: STATUS.dropped,
};
const TYPES = { serie: 'Série', dorama: 'Dorama', filme: 'Filme', anime: 'Anime', manga: 'Mangá', manhwa: 'Manhwa', manhua: 'Manhua', livro: 'Livro' };
const AREAS = {
  watch: { label: 'Pra vê', types: { serie: 'Séries', dorama: 'Doramas', filme: 'Filmes', anime: 'Animes' } },
  read: { label: 'Pra lê', types: { manga: 'Mangás', manhwa: 'Manhwas', manhua: 'Manhuas', livro: 'Livros' } },
};
// Vale pro título ou só pro tipo.
const isReading = (x) => Object.hasOwn(AREAS.read.types, x?.type ?? x);
// Anime e dorama quase sempre têm uma temporada só: falar dela é sobra.
const oneRun = (i) => ['anime', 'dorama'].includes(i.type) && i.seasons.length === 1;
const areaOf = (x) => (isReading(x) ? 'read' : 'watch');
const statusOf = (x, key) => (isReading(x) ? READ_STATUS : STATUS)[key];
// Na leitura, "ep" guarda o último capítulo ou a página em que parou.
const UNITS = {
  episode: { short: 'Ep.', one: 'episódio', many: 'episódios', the: 'o' },
  chapter: { short: 'Cap.', one: 'capítulo', many: 'capítulos', the: 'o' },
  page: { short: 'Pág.', one: 'página', many: 'páginas', the: 'a' },
};
const unitOf = (x) => { const type = x?.type ?? x; return type === 'livro' ? UNITS.page : isReading(type) ? UNITS.chapter : UNITS.episode; };
const amount = (x, n) => `${n} ${n === 1 ? unitOf(x).one : unitOf(x).many}`;
const RATINGS = ['', 'Ruim que dói', 'Meia-boca', 'Dá pro gasto', 'Bão', 'Trem bão demais da conta'];

const GENRES = {
  Action: 'Ação', Adventure: 'Aventura', Comedy: 'Comédia', Crime: 'Crime', Drama: 'Drama', Family: 'Família',
  Fantasy: 'Fantasia', History: 'História', Horror: 'Terror', Medical: 'Medicina', Music: 'Música', Mystery: 'Mistério',
  Psychological: 'Psicológico', Romance: 'Romance', 'Science-Fiction': 'Ficção científica', 'Sci-Fi': 'Ficção científica',
  'Slice of Life': 'Cotidiano', Sports: 'Esporte', Supernatural: 'Sobrenatural', Thriller: 'Suspense', War: 'Guerra', Western: 'Faroeste',
  Children: 'Infantil', Espionage: 'Espionagem', Legal: 'Tribunal', Anime: 'Anime', Mecha: 'Mecha', 'Mahou Shoujo': 'Garotas mágicas',
  School: 'Escola', Cooking: 'Culinária',
};

const genreName = (g) => (Object.hasOwn(GENRES, g) ? GENRES[g] : g);

const $ = (id) => document.getElementById(id);

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k in node) node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...children.filter((c) => c != null));
  return node;
}

// A letra vem de outro site: pedida por aqui, um sinal ruim não segura a tela em branco.
document.head.append(el('link', { rel: 'stylesheet', crossOrigin: 'anonymous', href: 'https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@400;600;800&display=swap' }));

/* ---------- Dados ---------- */

// Limites generosos para dados de verdade, mas que impedem um arquivo ruim de travar o app.
const MAX_COUNT = 1e5;
const MAX_SEASONS = 1000;
// O app da App Store recebe os avisos por aqui; no navegador isso não existe.
const iphoneApp = window.webkit?.messageHandlers?.avisos;
const plain = (v) => (typeof v === 'string' || typeof v === 'number' ? v : '');
const int = (v, min, fallback, max = MAX_COUNT) => {
  const n = Number(plain(v));
  return plain(v) !== '' && Number.isInteger(n) && n >= min && n <= max ? n : fallback;
};
const LAST_DATE = Date.UTC(2100, 0, 1);
const date = (v) => { const n = Number(plain(v)); return n > 0 && n < LAST_DATE ? n : 0; };
// Relógio adiantado: sem esse teto, a versão "do futuro" ganharia para sempre na sincronização.
const changedAt = (v) => Math.min(date(v) || Date.now(), Date.now() + 864e5);

function cleanId(raw) {
  const id = String(plain(raw)).slice(0, 300);
  if (!id) return `manual:${crypto.randomUUID()}`;
  // O número vai no endereço do catálogo: qualquer outra coisa ali não é de confiança.
  return /^(tvmaze|bangumi|wikidata|anilist|anilist-manga|openlibrary|isbn|wikipedia|tmdb-tv|tmdb-movie):(?!\d+$)/.test(id) ? `manual:${id}` : id;
}

function cleanSeasons(raw) {
  const map = new Map();
  for (const s of Array.isArray(raw) ? raw : []) {
    const n = int(s?.n, 0, null);
    if (n !== null && !map.has(n)) map.set(n, { n, count: int(s.count, 0, null) });
    if (map.size >= MAX_SEASONS) break;
  }
  return map.size ? [...map.values()].sort((a, b) => a.n - b.n) : [{ n: 1, count: null }];
}

// Usado tanto ao abrir quanto ao importar: nunca confia no formato do arquivo.
function cleanItem(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.title !== 'string' || !raw.title.trim()) return null;
  if (!Object.hasOwn(TYPES, raw.type)) return null;
  const seasons = cleanSeasons(raw.seasons);
  return {
    id: cleanId(raw.id),
    title: raw.title.trim().slice(0, 300),
    type: raw.type,
    single: raw.type === 'filme' || (raw.single === true && !isReading(raw)),
    year: int(raw.year, 1800, null),
    poster: /^https:\/\//.test(plain(raw.poster)) ? raw.poster : '',
    status: Object.hasOwn(STATUS, raw.status) ? raw.status : 'want',
    seasons,
    ended: raw.ended === true,
    season: int(raw.season, 0, seasons[0].n),
    ep: int(raw.ep, 0, 0),
    rating: Math.min(5, int(raw.rating, 0, 0)),
    notes: String(plain(raw.notes)).slice(0, 2000),
    updated: changedAt(raw.updated),
    synced: date(raw.synced),
    next: date(raw.next?.t)
      ? { t: date(raw.next.t), s: int(raw.next.s, 0, 1), e: int(raw.next.e, 0, 0), exact: raw.next.exact === true } : null,
    runtime: int(raw.runtime, 1, null),
    genres: (Array.isArray(raw.genres) ? raw.genres : []).filter((g) => typeof g === 'string').slice(0, 10).map((g) => g.slice(0, 60)),
    where: typeof raw.where === 'string' ? raw.where.slice(0, 200) : '',
    whereAuto: typeof raw.whereAuto === 'string' ? raw.whereAuto.slice(0, 200) : '',
    about: typeof raw.about === 'string' ? raw.about.slice(0, 1500) : '',
    author: typeof raw.author === 'string' ? raw.author.slice(0, 120) : '',
    volumes: int(raw.volumes, 1, null),
    rewatches: int(raw.rewatches, 0, 0),
    history: (Array.isArray(raw.history) ? raw.history : [])
      .filter((h) => date(h?.t))
      // "n" é quantos episódios, capítulos ou páginas a anotação andou; as antigas não têm.
      .map((h) => ({ t: date(h.t), s: int(h.s, 0, null), e: int(h.e, 0, null), done: h.done === true, ...(int(h.n, 0, null) !== null && { n: int(h.n, 0, null) }) }))
      .slice(-3000),
    // Na retrospectiva: títulos que a pessoa pôs (true) ou tirou (false) de cada ano.
    recap: Object.fromEntries(Object.entries(raw.recap && typeof raw.recap === 'object' ? raw.recap : {})
      .filter(([k, v]) => /^(19|20)\d\d$/.test(k) && typeof v === 'boolean').slice(0, 50)),
    meta: raw.meta === true,
    tags: [...new Set((Array.isArray(raw.tags) ? raw.tags : []).filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim().slice(0, 40)))].slice(0, 30),
    // "2" é a nota da temporada 2; "2:5", do episódio 5 dela.
    epRatings: Object.fromEntries(Object.entries(raw.epRatings && typeof raw.epRatings === 'object' ? raw.epRatings : {})
      .filter(([k, v]) => /^\d{1,5}(:\d{1,5})?$/.test(k) && int(v, 1, 0)).slice(0, 10000).map(([k, v]) => [k, Math.min(5, Number(v))])),
  };
}

// Títulos tirados, com a hora: sem isso, a sincronização traria eles de volta.
let deleted = {};
const cleanDeleted = (raw) => Object.fromEntries(Object.entries(raw && typeof raw === 'object' ? raw : {}).filter(([, t]) => date(t)).map(([k, t]) => [k, changedAt(t)]));

// Metas de cada ano. "t" é quando mudou: na sincronização, vale a mais nova.
const GOALS = {
  filme: ['Filmes', 'filme', 'filmes'], episodio: ['Episódios', 'episódio', 'episódios'],
  livro: ['Livros terminados', 'livro', 'livros'], capitulo: ['Capítulos', 'capítulo', 'capítulos'],
};
let goals = {};
const cleanGoals = (raw) => Object.fromEntries(Object.entries(raw && typeof raw === 'object' ? raw : {})
  .filter(([y, g]) => /^20\d\d$/.test(y) && g && typeof g === 'object' && date(g.t)).slice(0, 50)
  .map(([y, g]) => [y, { t: changedAt(g.t), ...Object.fromEntries(Object.keys(GOALS).filter((k) => int(g[k], 1, 0)).map((k) => [k, int(g[k], 1, 0)])) }]));
const mergeGoals = (a, b) => {
  const all = { ...a };
  for (const [y, g] of Object.entries(b)) if (!all[y] || g.t > all[y].t) all[y] = g;
  return all;
};

function load() {
  let text = null;
  try {
    text = localStorage.getItem(KEY);
    const data = JSON.parse(text);
    deleted = cleanDeleted(data?.deleted);
    goals = cleanGoals(data?.goals);
    const list = Array.isArray(data?.items) ? data.items.map(cleanItem).filter(Boolean) : [];
    return [...new Map(list.map((i) => [i.id, i])).values()];
  } catch {
    // Dados estragados: guarda como estavam, porque o próximo salvamento escreveria por cima.
    try { if (text) localStorage.setItem(`${KEY}.estragado`, text); } catch { /* sem espaço */ }
    return [];
  }
}

let items = load();
let tab = 'watching';
let area = 'watch';
try { if (localStorage.getItem('uaitch.area') === 'read') area = 'read'; } catch { /* começa no Pra vê */ }
let view = 'lists';
let editingId = null;
const busy = new Set();

const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const find = (id) => items.find((i) => i.id === id);

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ version: 1, items, deleted, goals }));
    queueSync();
    mirrorNotices();
    return true;
  } catch {
    toast('Num deu pra salvar: o navegador tá sem espaço ou bloqueou os dados.');
    return false;
  }
}

function commit(message, before) {
  const ok = save();
  render();
  if (ok) toast(message, before, before && snapshot());
}

const snapshot = () => JSON.stringify(items);

// Volta ao que era antes. A hora nova faz o desfazer valer também nos outros aparelhos.
// Só mexe no que aquela ação mudou: o que chegou de outro aparelho depois dela fica.
function restore(before, after) {
  const byId = (text) => new Map(JSON.parse(text).map((i) => [i.id, i]));
  const old = byId(before);
  const changed = byId(after);
  const now = Date.now();
  const current = new Map(items.map((i) => [i.id, i]));
  for (const id of new Set([...old.keys(), ...changed.keys()])) {
    const i = old.get(id);
    if (JSON.stringify(i) === JSON.stringify(changed.get(id))) continue;
    if (i) {
      i.updated = now;
      current.set(id, i);
      delete deleted[id];
    } else {
      current.delete(id);
      deleted[id] = now;
    }
  }
  items = [...current.values()];
  save();
  render();
  renderResults();
}

/* ---------- Progresso ---------- */

const currentSeason = (i) => i.seasons.find((s) => s.n === i.season);
const nextSeason = (i) => i.seasons.find((s) => s.n > i.season && s.count !== 0);

// Já viu tudo o que foi lançado até agora?
function atEnd(i) {
  const s = currentSeason(i);
  return Boolean(s && s.count !== null && i.ep >= s.count && !nextSeason(i));
}

function totals(i) {
  if (i.seasons.some((s) => s.count === null)) return null;
  const total = i.seasons.reduce((sum, s) => sum + s.count, 0);
  const before = i.seasons.filter((s) => s.n < i.season).reduce((sum, s) => sum + s.count, 0);
  return total ? { seen: Math.min(total, before + i.ep), total } : null;
}

// Episódios vistos na vez atual, sem contar as vezes anteriores.
function seenCount(i) {
  if (i.single) return i.status === 'done' ? 1 : 0;
  return i.ep + i.seasons.filter((s) => s.n < i.season).reduce((sum, s) => sum + (s.count || 0), 0);
}

const pending = (i) => {
  const t = i.single ? null : totals(i);
  return t ? t.total - t.seen : 0;
};
// Com a obra terminada só vale se havia um lugar marcado: sem ele, “Cabô” quer dizer tudo visto.
const hasNew = (i) => i.status === 'done' && pending(i) > 0 && (!i.ended || i.ep > 0);

function progressText(i) {
  if (i.single) return '';
  if (i.status === 'done' && !hasNew(i)) {
    const t = totals(i);
    return t ? amount(i, t.total) : '';
  }
  if (!i.ep && i.season === i.seasons[0].n) return 'Num começou ainda';
  const s = currentSeason(i);
  const ep = `${unitOf(i).short} ${i.ep}${s?.count ? ` de ${s.count}` : ''}`;
  return isReading(i) || oneRun(i) ? ep : `Temp. ${i.season}, ${ep.toLowerCase()}`;
}

function finish(i, record = true, seen = seenCount(i)) {
  i.status = 'done';
  const last = i.seasons.findLast((s) => s.count);
  if (last && !i.single) {
    i.season = last.n;
    i.ep = last.count;
  }
  if (record) note(i, seen, null, null, true);
}

// Anota no diário, com o tanto que andou desde "seen".
function note(i, seen, s, e, done = false) {
  const n = seenCount(i) - seen;
  // Mudou de temporada sem saber o tamanho da anterior: vale o que andou na nova.
  i.history.push({ t: Date.now(), s, e, done, n: n > 0 ? n : e ?? 0 });
}

// Voltou atrás: desconta do que foi anotado hoje. O diário dos outros dias fica como está.
function rewind(i, seen) {
  let back = seen - seenCount(i);
  while (back > 0 && i.history.at(-1)?.t >= dayStart(Date.now())) {
    const last = i.history.at(-1);
    const n = last.n ?? 1;
    if (n > back) return Object.assign(last, { s: i.season, e: i.ep, n: n - back, done: false });
    back -= n;
    i.history.pop();
  }
}

// Tirou de “Cabô” no mesmo dia: foi engano, então não conta como terminado.
function unfinish(i) {
  const last = i.history.at(-1);
  if (!last?.done || last.t < dayStart(Date.now())) return;
  if (i.single || !last.n) i.history.pop();
  else Object.assign(last, { s: i.season, e: i.ep, done: false });
}

const isAhead = (i, season, ep) => i.season > season || (i.season === season && i.ep > ep);

async function advance(id) {
  if (busy.has(id)) return;
  let i = find(id);
  if (!i) return;

  // Obra em lançamento: confere se saiu episódio novo antes de dizer que cabô.
  const stale = Date.now() - i.synced > 36e5;
  if (!i.ended && stale && (atEnd(i) || currentSeason(i)?.count === null) && isCatalog(i)) {
    busy.add(id);
    render();
    let fresh = null;
    try { fresh = await fetchProgress(id); } catch { /* segue com o que já tem */ }
    busy.delete(id);
    i = find(id);
    if (!i) return;
    if (fresh) applyFresh(i, fresh);
  }

  const before = snapshot();
  if (atEnd(i) && !i.ended) {
    save();
    render();
    toast(isCatalog(i) ? 'Cê tá em dia, uai! Num saiu episódio novo ainda.' : isReading(i) ? 'Cê já leu até onde tinha, uai!' : 'Cabô a temporada! Pra seguir, mude a temporada em Editar.');
    return;
  }
  if (!atEnd(i)) {
    const s = currentSeason(i);
    if (s && s.count !== null && i.ep >= s.count) {
      i.season = nextSeason(i).n;
      i.ep = 1;
    } else {
      i.ep++;
    }
    i.history.push({ t: Date.now(), s: i.season, e: i.ep, done: false, n: 1 });
  }
  i.status = 'watching';
  i.updated = Date.now();
  if (atEnd(i) && i.ended) {
    finish(i, false);
    if (i.history.length) i.history.at(-1).done = true;
    commit(`Cabô ${i.title}! Que trem bão, sô.`, before);
  } else {
    commit(`${i.title}: ${progressText(i)}`, before);
  }
}

function setStatus(id, status) {
  const i = find(id);
  if (!i) return;
  const before = snapshot();
  if (status === 'done') finish(i);
  else {
    if (i.status === 'done') unfinish(i);
    i.status = status;
  }
  i.updated = Date.now();
  commit(`${i.title} foi pra “${statusOf(i, status).label}”`, before);
}

// Toque em um episódio: marca até ele. No último visto, desmarca só esse.
function markUntil(id, season, ep) {
  const i = find(id);
  if (!i) return;
  const before = snapshot();
  const s = i.seasons.find((x) => x.n === season);
  if (!s) return;
  // O episódio já foi ao ar, mas o total guardado ainda era o antigo.
  if (s.count !== null && ep > s.count) s.count = ep;

  const seen = seenCount(i);
  const started = i.ep > 0 || i.season !== i.seasons[0].n;
  if (started && season === i.season && ep === i.ep) {
    const prev = i.seasons.findLast((x) => x.n < season && x.count);
    if (ep > 1 || !prev) i.ep = ep - 1;
    else { i.season = prev.n; i.ep = prev.count; }
    // Marcou vários de uma vez e tirou só o último: a anotação encolhe em vez de sumir.
    const last = i.history.at(-1);
    if (last && ((last.s === season && last.e === ep) || (last.done && last.e === null))) {
      if (last.n > 1) Object.assign(last, { s: i.season, e: i.ep, n: last.n - 1, done: false });
      else i.history.pop();
    }
    i.status = 'watching';
  } else {
    const forward = season > i.season || (season === i.season && ep > i.ep);
    i.season = season;
    i.ep = ep;
    if (forward) {
      note(i, seen, season, ep);
      if (i.status !== 'done') i.status = 'watching';
    } else {
      rewind(i, seen);
      i.status = 'watching';
    }
  }
  i.updated = Date.now();
  if (atEnd(i) && i.ended) {
    finish(i, false);
    if (i.history.length) i.history.at(-1).done = true;
    commit(`Cabô ${i.title}! Que trem bão, sô.`, before);
  } else {
    commit(`${i.title}: ${progressText(i)}`, before);
  }
}

function watchAgain(id) {
  const i = find(id);
  if (!i) return;
  const before = snapshot();
  i.rewatches++;
  i.season = i.seasons[0].n;
  i.ep = 0;
  i.status = 'watching';
  i.updated = Date.now();
  commit(`Bora ${isReading(i) ? 'lê' : 'vê'} ${i.title} de novo!`, before);
}

// Marca até onde leu. No livro, também acerta o total, que muda de edição pra edição.
function markRead(id, ep, total) {
  const i = find(id);
  if (!i) return;
  const before = snapshot();
  const s = i.seasons[0];
  if (total !== undefined) {
    s.count = total;
    i.ended = i.type === 'livro' || total !== null;
  }
  const wasDone = i.status === 'done';
  // Só acertou o total: o título continua na lista em que estava.
  const moved = ep !== i.ep;
  if (wasDone && !moved && s.count !== null) ep = s.count;
  const forward = moved && ep > i.ep;
  const seen = seenCount(i);
  i.season = s.n;
  i.ep = s.count === null ? ep : Math.min(ep, s.count);
  if (forward && i.ep) note(i, seen, s.n, i.ep);
  else if (moved) rewind(i, seen);
  i.updated = Date.now();
  if (atEnd(i) && i.ended) {
    finish(i, false);
    if (!wasDone) {
      if (forward) i.history.at(-1).done = true;
      else note(i, seen, null, null, true);
    }
    return commit(wasDone ? `${i.title}: ${progressText(i)}` : `Cabô ${i.title}! Que trem bão, sô.`, before);
  }
  if (moved && (i.ep || i.status !== 'want')) i.status = 'watching';
  commit(`${i.title}: ${progressText(i)}`, before);
}

/* ---------- Catálogos ---------- */

async function getJSON(url, options) {
  const r = await fetch(url, { signal: AbortSignal.timeout(12000), ...options });
  if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
  return r.json();
}

// As sinopses do TVmaze vêm com HTML. Só o texto interessa; nada ali é executado.
const plainText = (html) => (html ? new DOMParser().parseFromString(String(html).replace(/<br\s*\/?>|<\/p>/gi, ' '), 'text/html').body.textContent.replace(/\s+/g, ' ').trim() : '');

/* Animes, mangás, manhwas e manhuas vêm do Bangumi (CC BY-SA). Ele guarda tudo em japonês e chinês:
   os nomes em português e inglês vêm do Wikidata (CC0), que também sabe o número de cada obra em um e no outro. */
const bangumi = (path, body) => getJSON(`https://api.bgm.tv/v0/${path}`, body && {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

async function wikidataRows(query, wait = 6000) {
  const r = await getJSON(`https://query.wikidata.org/sparql?${new URLSearchParams({ format: 'json', query })}`, { signal: AbortSignal.timeout(wait) });
  return r.results.bindings.map((row) => Object.fromEntries(Object.entries(row).map(([k, x]) => [k, x.value])));
}

const FROM_CHINESE = {
  战斗: 'Action', 热血: 'Action', 冒险: 'Adventure', 喜剧: 'Comedy', 搞笑: 'Comedy', 恋爱: 'Romance', 爱情: 'Romance', 奇幻: 'Fantasy', 魔幻: 'Fantasy',
  科幻: 'Sci-Fi', 悬疑: 'Mystery', 推理: 'Mystery', 恐怖: 'Horror', 惊悚: 'Thriller', 运动: 'Sports', 日常: 'Slice of Life', 历史: 'History', 战争: 'War',
  音乐: 'Music', 机战: 'Mecha', 萝卜: 'Mecha', 魔法少女: 'Mahou Shoujo', 犯罪: 'Crime', 心理: 'Psychological', 剧情: 'Drama', 超自然: 'Supernatural', 灵异: 'Supernatural',
  校园: 'School', 美食: 'Cooking',
};

// A ficha do Bangumi é uma lista de campos; alguns têm um valor só, outros vários.
const cardField = (m, ...keys) => (Array.isArray(m.infobox) ? m.infobox : []).filter((x) => keys.includes(x.key))
  .flatMap((x) => (Array.isArray(x.value) ? x.value.map((v) => v?.v) : [x.value])).filter((v) => typeof v === 'string' && v.trim()).map((v) => v.trim());
const dayIn = (text) => { const d = /(\d{4})\D{1,3}(\d{1,2})\D{1,3}(\d{1,2})/.exec(text || ''); return d ? `${d[1]}-${d[2].padStart(2, '0')}-${d[3].padStart(2, '0')}` : ''; };
const yearIn = (text) => Number(/(?:18|19|20)\d\d/.exec(text || '')?.[0]) || null;
const localDay = (t = Date.now()) => new Date(t).toLocaleDateString('sv-SE');
const isLatin = (s) => /[a-z]{2}/i.test(s) && /^[\p{Script=Latin}\p{N}\p{P}\p{S}\p{M}\s]+$/u.test(s);
const squash = (s) => fold(s).replace(/[^\p{L}\p{N}]/gu, '');
const tagsOf = (m) => [...(m.meta_tags || []), ...(m.tags || []).slice(0, 12).map((t) => t.name)];

// Cada temporada é um título. O número dela nem sempre vem no nome traduzido.
function seasonLabel(m) {
  const text = `${m.name} ${m.name_cn || ''}`;
  if (/final season|最[终終]季/i.test(text)) return 'temporada final';
  const n = /(?:season|シーズン)\s*(\d+)/i.exec(text)?.[1] || /(\d+)(?:st|nd|rd|th)\s+season/i.exec(text)?.[1] || /第\s*([\d二三四五六七八九])\s*[期季]/.exec(text)?.[1];
  const number = Number(n) || ' 一二三四五六七八九'.indexOf(n || '一');
  return number > 1 && number < 100 ? `${number}ª temporada` : '';
}

function nameOf(m, row, q = '') {
  const tidy = (s) => (s || '').replace(/\s*\((anime|mang[aá]|manhwa|webtoon|s[ée]rie[^)]*|tv series[^)]*|temporada 1|season 1)\)$/i, '').replace(/,? season 1$/i, '').replace(/,? \(?season (\d+)\)?$/i, ', $1ª temporada').trim();
  const labels = [tidy(row?.pt), tidy(row?.en)].filter(Boolean);
  const own = [m.name, ...cardField(m, '别名', '英文名', '罗马名')].filter(isLatin);
  const all = [...labels, ...own, ...(row?.alt || '').split('|').filter((s) => s.length > 6)];
  const key = squash(q);
  const title = (key && (all.find((s) => squash(s) === key) || all.find((s) => squash(s).includes(key))))
    || labels[0] || own.find((s) => /\s/.test(s)) || own[0] || (m.name || m.name_cn).replace(/\s*-[^-a-z]+-/i, '');
  const season = seasonLabel(m);
  if (!season) return title;
  const n = parseInt(season, 10);
  const said = Number.isNaN(n) ? /final/i.test(title) : new RegExp(`(^|\\D)${n}(\\D|$)|${['', '', 'II', 'III', 'IV', 'V', 'VI'][n] || 'zzz'}$`).test(title);
  return said ? title : `${title}, ${season}`;
}

const namesOf = (m, row) => [m.name, m.name_cn, ...cardField(m, '别名', '英文名', '罗马名'), row?.pt, row?.en, ...(row?.alt || '').split('|')].filter(Boolean);
const genresOf = (m) => [...new Set(tagsOf(m).map((t) => (Object.hasOwn(FROM_CHINESE, t) ? FROM_CHINESE[t] : '')).filter(Boolean))].slice(0, 6);
const coverOf = (m) => String(m.images?.common || m.images?.large || '').replace(/^http:/, 'https:');

function animeResult(m, row, q) {
  const end = dayIn(cardField(m, '播放结束', '放送结束')[0]);
  const single = m.platform === '剧场版' && (m.eps || 1) === 1;
  const ended = single || Boolean(end && end <= localDay());
  const minutes = Number(/(\d+)\s*(?:分|min)/i.exec(cardField(m, '片长')[0] || '')?.[1]) || null;
  return {
    id: `bangumi:${m.id}`, type: 'anime', title: nameOf(m, row, q), original: m.name, names: namesOf(m, row), single,
    year: yearIn(m.date) || yearIn(cardField(m, '放送开始', '上映年度')[0]), poster: coverOf(m), genres: genresOf(m),
    ended, runtime: minutes, seasons: [{ n: 1, count: ended ? m.eps || m.total_episodes || null : null }],
  };
}

const drawnType = (m) => (/\p{Script=Hangul}/u.test(m.name) || tagsOf(m).some((t) => /^(韩国|韩漫)$/.test(t)) ? 'manhwa'
  : (m.meta_tags || []).some((t) => /^(中国|国漫|台湾|香港)$/.test(t)) ? 'manhua' : 'manga');

function mangaResult(m, row, q) {
  const tags = tagsOf(m);
  const running = (m.meta_tags || []).includes('连载中');
  const ended = !running && (tags.includes('已完结') || Boolean(dayIn(cardField(m, '连载结束', '结束')[0])));
  // “179+21外传”: a história principal e os extras.
  const extra = /^(\d+)\s*\+\s*(\d+)/.exec(cardField(m, '话数')[0] || '');
  const chapters = extra ? Number(extra[1]) + Number(extra[2]) : m.eps || null;
  const author = row?.who || (cardField(m, '作者', '原作', '脚本', '作画')[0] || '').split(/[→、,，/／（(]/)[0].trim();
  return {
    id: `bangumi:${m.id}`, type: drawnType(m), title: nameOf(m, row, q), original: m.name, names: namesOf(m, row),
    year: yearIn(cardField(m, '连载开始', '开始')[0]) || yearIn(m.date), poster: coverOf(m), genres: genresOf(m), author, volumes: ended && m.volumes ? m.volumes : null,
    // Enquanto a obra não termina, o número do catálogo pode ser velho: melhor não dizer do que dizer errado.
    ended, seasons: [{ n: 1, count: ended ? chapters : null }], meta: true, synced: Date.now(), next: null,
  };
}

const isAnime = (m) => m.type === 2 && !m.nsfw;
// Fora romances, livros de arte e volumes soltos: “ONE PIECE (3)”.
const isManga = (m) => m.type === 1 && !m.nsfw && m.platform === '漫画' && !/[（(]\d+[)）]$/.test(m.name);

async function bangumiSearch(q, anime) {
  const d = await bangumi('search/subjects?limit=20', { keyword: q, filter: { type: [anime ? 2 : 1], nsfw: false } });
  return (Array.isArray(d.data) ? d.data : []).map((m) => ({ type: anime ? 2 : 1, ...m })).filter(anime ? isAnime : isManga);
}

const ANIME_KINDS = 'haswbstatement:P8729|P4086|P31=Q63952888|P31=Q100269041|P31=Q20650540';
const MANGA_KINDS = 'haswbstatement:P31=Q21198342|P31=Q74262765|P31=Q8274|P31=Q21202185|P8731';
const wikidataFind = async (q, kinds) => ((await wiki('www.wikidata.org', { list: 'search', srsearch: `${q} ${kinds}`, srlimit: '8' }, false)).query?.search || []).map((x) => x.title).filter((x) => /^Q\d+$/.test(x));

// Nomes, autor e número no Bangumi, tudo numa pergunta só.
const wikidataNames = (entities, codes) => (entities.length || codes.length ? wikidataRows(`SELECT ?x ?b (SAMPLE(?p) AS ?pt) (SAMPLE(?n) AS ?en) (GROUP_CONCAT(DISTINCT ?l;separator="|") AS ?alt) (GROUP_CONCAT(DISTINCT ?al;separator=", ") AS ?who) (MIN(YEAR(?d)) AS ?y) (GROUP_CONCAT(DISTINCT ?k;separator="|") AS ?kinds) (SAMPLE(?c) AS ?land) (SAMPLE(?w) AS ?page) (SAMPLE(?o) AS ?ja) WHERE {
{ VALUES ?x { ${entities.map((x) => `wd:${x}`).join(' ')} } } UNION { VALUES ?z { ${codes.map((x) => `"${Number(x)}"`).join(' ')} } ?x wdt:P5732 ?z }
OPTIONAL { ?x wdt:P5732 ?b } OPTIONAL { ?x wdt:P31 ?k }
OPTIONAL { ?x rdfs:label ?p FILTER(LANG(?p)="pt-br" || LANG(?p)="pt") } OPTIONAL { ?x rdfs:label ?n FILTER(LANG(?n)="en") } OPTIONAL { ?x rdfs:label ?o FILTER(LANG(?o)="ja" || LANG(?o)="ko") }
OPTIONAL { ?x skos:altLabel ?l FILTER(LANG(?l)="pt-br" || LANG(?l)="pt" || LANG(?l)="en") }
OPTIONAL { ?x wdt:P50 ?a . ?a rdfs:label ?al FILTER(LANG(?al)="en") } OPTIONAL { ?x wdt:P577|wdt:P580 ?d } OPTIONAL { ?x wdt:P495 ?c }
OPTIONAL { ?w schema:about ?x ; schema:isPartOf <https://en.wikipedia.org/> } } GROUP BY ?x ?b`) : Promise.resolve([]));

// Mangá que só o Wikidata conhece. A capa sai da Wikipédia, quando tem.
async function wikidataMangas(rows, q) {
  const list = rows.filter((r) => /Q(21198342|74262765|8274|21202185)\b/.test(r.kinds || '') && (r.pt || r.en)).map((r) => ({
    page: r.page ? decodeURIComponent(r.page.split('/wiki/')[1] || '').replace(/_/g, ' ') : '',
    result: {
      id: `wikidata:${r.x.split('/Q')[1]}`, type: /Q884$/.test(r.land || '') || /Q74262765/.test(r.kinds) ? 'manhwa' : /Q(148|865|8646)$/.test(r.land || '') ? 'manhua' : 'manga',
      title: nameOf({ name: r.en || r.pt }, r, q), original: r.en || r.pt, names: namesOf({}, r), year: Number(r.y) || null, author: r.who || '',
      poster: '', genres: [], ended: false, seasons: [{ n: 1, count: null }], meta: true,
    },
  }));
  const pages = list.map((x) => x.page).filter(Boolean);
  if (pages.length) {
    try {
      const d = await wiki('en.wikipedia.org', { titles: pages.join('|'), prop: 'pageimages', piprop: 'thumbnail', pithumbsize: '300', pilicense: 'any' });
      for (const p of Object.values(d.query?.pages || {})) for (const x of list) if (x.page === p.title) x.result.poster = p.thumbnail?.source || '';
    } catch { /* sem capa */ }
  }
  return list.map((x) => x.result);
}

// Só o que tem a ver com o que foi digitado, com o nome igual na frente e, depois, o mais conhecido.
function rankDrawn(list, q) {
  const words = fold(q).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
  const key = squash(q);
  return list.map((x, k) => {
    const names = x.r.names.map(squash);
    const all = names.join(' ');
    const hits = words.filter((w) => all.includes(w)).length;
    return { ...x, k, fits: all.includes(key) || (words.length > 0 && hits / words.length > 0.6), rank: names.includes(key) ? 0 : names.some((n) => n.startsWith(key)) ? 1 : 2 };
  }).filter((x) => x.fits).sort((a, b) => a.rank - b.rank || b.fame - a.fame || a.k - b.k).map((x) => x.r);
}

async function searchDrawn(q, anime, quick = false) {
  const read = anime ? animeResult : mangaResult;
  const [main, more] = await Promise.allSettled([bangumiSearch(q, anime), quick ? [] : wikidataFind(q, anime ? ANIME_KINDS : MANGA_KINDS)]);
  let subjects = [...(main.value || [])];
  let rows = [];
  if (!quick) try { rows = await wikidataNames(more.value || [], subjects.map((m) => m.id)); } catch { /* sem os nomes traduzidos */ }
  if (main.status === 'rejected' && !rows.length) throw main.reason;
  // O Wikidata conhece a obra, mas não o número dela no Bangumi: procura pelo nome original.
  await Promise.allSettled(rows.filter((r) => !r.b && r.ja && (more.value || []).includes(r.x.split('/').at(-1))).slice(0, 3).map(async (r) => {
    const bare = r.ja.replace(/\s*[（(][^)）]*[)）]$/, '');
    const same = (await bangumiSearch(bare, anime)).filter((m) => [m.name, ...cardField(m, '别名')].some((n) => squash(n) === squash(bare)));
    // Anime e regravação têm o mesmo nome: o ano separa.
    const m = same.find((x) => read(x).year === Number(r.y)) || (r.y && anime ? null : same[0]);
    if (!m) return;
    r.b = String(m.id);
    if (!subjects.some((x) => x.id === m.id)) subjects.push(m);
  }));
  const known = new Set(subjects.map((m) => String(m.id)));
  const missing = [...new Set(rows.map((r) => r.b).filter((b) => /^\d+$/.test(b || '') && !known.has(b)))].slice(0, 6);
  const others = await Promise.allSettled(missing.map((b) => bangumi(`subjects/${b}`)));
  subjects = [...subjects, ...others.map((x) => x.value).filter((m) => m && (anime ? isAnime : isManga)(m))];
  const rowOf = (m) => rows.find((r) => r.b === String(m.id));
  const list = subjects.map((m) => ({ r: read(m, rowOf(m), q), fame: m.rating?.total || 0 }))
    // Quadrinho de outros países só entra com o nome certinho.
    .filter(({ r }, k) => anime || !tagsOf(subjects[k]).some((t) => /^(欧美|美国|美漫)$/.test(t)) || r.names.some((n) => squash(n) === squash(q)));
  if (!anime) {
    const same = (r) => list.some((x) => x.r.type === r.type && x.r.names.some((n) => r.names.some((m) => squash(m) === squash(n))));
    list.push(...(await wikidataMangas(rows.filter((r) => !r.b), q)).filter((r) => !same(r)).map((r) => ({ r, fame: 0 })));
  }
  return rankDrawn(list, q);
}

async function searchAnime(q) {
  const list = await searchDrawn(q, true);
  if (list.length) return list.slice(0, 12);
  // O nome brasileiro às vezes só está na ficha do mangá: “Ataque dos Titãs”. Procura de novo pelo nome de lá.
  try {
    const [row] = await wikidataNames((await wikidataFind(q, MANGA_KINDS)).slice(0, 1), []);
    if (row?.en && squash(row.en) !== squash(q)) return (await searchDrawn(row.en, true)).slice(0, 12);
  } catch { /* fica sem achar */ }
  return [];
}

async function searchManga(q, type) {
  const list = await searchDrawn(q, false);
  // Muita gente confunde mangá com manhwa: mostra os dois, com o tipo escolhido na frente.
  const wanted = (r) => r.type === type || (type === 'manhwa' && r.type === 'manhua');
  return [...list.filter(wanted), ...list.filter((r) => !wanted(r))].slice(0, 12);
}

async function bangumiProgress(ref) {
  const m = await bangumi(`subjects/${ref}`);
  if (m.type === 1) {
    const { year, poster, genres, author, volumes, ended, seasons } = mangaResult(m);
    return { year, poster, genres, author, volumes, synced: Date.now(), meta: true, ...(ended && { ended, seasons }) };
  }
  const { year, poster, genres, single, runtime, ended: over, seasons } = animeResult(m);
  const common = { year, poster, genres, single, synced: Date.now(), meta: true };
  if (tmdbKey) {
    // Onde assistir no Brasil, só com a chave da pessoa.
    try {
      const hit = await animeOnTmdb({ title: m.name, year, single });
      if (hit) common.where = placesHere((await tmdb(`${single ? 'movie' : 'tv'}/${hit.id}/watch/providers`)).results);
    } catch { /* fica como estava */ }
  }
  if (single) return { ...common, runtime, ended: true, next: null };

  // Só o fim da lista importa: “One Piece” tem mais de mil.
  let offset = Math.max(0, (m.eps || 0) - 60);
  const page = () => bangumi(`episodes?subject_id=${ref}&type=0&limit=100&offset=${offset}`);
  let got = await page();
  if (got.total > offset + 100) {
    offset = got.total - 100;
    got = await page();
  }
  const list = (got.data || []).map((e, k) => ({ n: offset + k + 1, day: dayIn(e.airdate), seconds: e.duration_seconds }));
  const today = localDay();
  const aired = list.findLast((e) => e.day && e.day <= today);
  const coming = list.find((e) => e.day > today) || (!list.length && dayIn(m.date) > today ? { n: 1, day: dayIn(m.date) } : null);
  const started = dayIn(m.date) && dayIn(m.date) <= today;
  let count = over ? seasons[0].count : aired ? aired.n : offset || (started ? null : 0);
  // Obra antiga, sem data em cada episódio: já saiu tudo.
  const old = !over && !aired && !coming && started && Date.now() - Date.parse(dayIn(m.date)) > 400 * 864e5;
  if (old) count = m.eps || null;
  const ended = over || Boolean(old && m.eps) || Boolean(!coming && m.eps && count >= m.eps && aired && Date.now() - Date.parse(aired.day) > 45 * 864e5);
  const seconds = list.find((e) => e.seconds > 0)?.seconds;
  // Sem a duração na ficha, episódio de TV tem uns 24 minutos, menos os curtinhos.
  const usual = m.platform === 'TV' && !tagsOf(m).some((t) => /^(短片|泡面番|泡面)$/.test(t)) ? 24 : null;
  return {
    ...common, ended, seasons: [{ n: 1, count }], runtime: seconds ? Math.max(1, Math.round(seconds / 60)) : runtime || usual,
    next: !ended && coming ? { t: new Date(`${coming.day}T23:59:00`).getTime(), s: 1, e: coming.n, exact: false } : null,
  };
}

/* Livros: Open Library, da mesma turma do Internet Archive. */
async function searchBooks(q) {
  const params = new URLSearchParams({
    q, limit: '12', lang: baseLang(),
    fields: 'key,title,author_name,first_publish_year,cover_i,number_of_pages_median,editions,editions.title,editions.cover_i,editions.number_of_pages',
  });
  const d = await getJSON(`https://openlibrary.org/search.json?${params}`);
  return d.docs.map((b) => {
    // A edição vem no idioma do aparelho, quando existe.
    const edition = b.editions?.docs?.[0] || {};
    const cover = [edition.cover_i, b.cover_i].find((c) => c > 0);
    const pages = int(edition.number_of_pages, 1, null) ?? int(b.number_of_pages_median, 1, null);
    return {
      id: `openlibrary:${/^\/works\/OL(\d+)W$/.exec(b.key)?.[1] || ''}`, type: 'livro', title: String(edition.title || b.title || '').trim(), original: b.title,
      year: b.first_publish_year || null, author: b.author_name?.[0] || '', ended: true, meta: true, seasons: [{ n: 1, count: pages }],
      poster: cover ? `https://covers.openlibrary.org/b/id/${cover}-L.jpg` : '',
    };
  }).filter((r) => r.id !== 'openlibrary:');
}

// O número do código de barras. Aceita com traço, e o antigo de 10. Devolve null se não for um ISBN,
// ou '' se for do tamanho certo mas com algum número trocado.
function readIsbn(text) {
  const s = text.replace(/^isbn[:\s]*/i, '').replace(/[\s.-]/g, '').toUpperCase();
  const sum13 = (d) => [...d].reduce((sum, n, k) => sum + n * (k % 2 ? 3 : 1), 0);
  if (/^97[89]\d{10}$/.test(s)) return sum13(s) % 10 ? '' : s;
  if (!/^\d{9}[\dX]$/.test(s)) return null;
  if ([...s].reduce((sum, n, k) => sum + (n === 'X' ? 10 : Number(n)) * (10 - k), 0) % 11) return '';
  const start = `978${s.slice(0, 9)}`;
  return `${start}${(10 - (sum13(start) % 10)) % 10}`;
}

// A BrasilAPI sabe o título e as páginas da edição daqui; o Open Library, a capa e a obra.
async function searchIsbn(isbn) {
  const [here, world] = await Promise.allSettled([
    getJSON(`https://brasilapi.com.br/api/isbn/v1/${isbn}`), searchBooks(`isbn:${isbn}`),
  ]);
  const br = here.value;
  const [open] = world.value || [];
  if (!br?.title && !open) {
    if (world.status === 'rejected' || (here.status === 'rejected' && here.reason.status !== 404)) throw here.reason || world.reason;
    return [];
  }
  if (!br?.title) return [open];
  let title = String(br.title).trim();
  // O cadastro às vezes vem todo em maiúsculas.
  if (title === title.toUpperCase() && /\p{L}{2}/u.test(title)) title = open && fold(open.title) === fold(title) ? open.title : title[0] + title.slice(1).toLowerCase();
  const author = open?.author || String(br.authors?.[0] || '');
  return [{
    type: 'livro', ended: true, meta: true, author,
    id: open?.id || `isbn:${isbn}`, title, original: open?.original,
    year: open?.year || int(br.year, 1800, null),
    seasons: [{ n: 1, count: int(br.page_count, 1, null) ?? open?.seasons[0].count ?? null }],
    poster: open?.poster || `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false`,
    about: open ? '' : String(br.synopsis || '').trim(),
  }];
}

// Só onde o aparelho sabe ler código de barras sozinho, como no Chrome do Android.
let scanner = null;
(async () => {
  try {
    if (!(await BarcodeDetector.getSupportedFormats()).includes('ean_13')) return;
    scanner = new BarcodeDetector({ formats: ['ean_13'] });
  } catch { /* sem leitor: digita o número */ }
})();

async function scanBook(file) {
  $('searchStatus').textContent = 'Leno o código…';
  try {
    const codes = (await scanner.detect(await createImageBitmap(file))).map((c) => readIsbn(c.rawValue)).filter(Boolean);
    if (codes.length) { $('query').value = codes[0]; return runSearch(); }
  } catch { /* foto que o leitor não abre */ }
  $('searchStatus').textContent = 'Num achei o código na foto. Chegue mais perto, com luz, ou digite o número.';
}

/* TMDB: opcional, com a chave da própria pessoa. Fica fora das listas e da cópia. */
const TMDB_KEY = 'uaitch.tmdb';
let tmdbKey = '';
try { tmdbKey = localStorage.getItem(TMDB_KEY) || ''; } catch { /* sem armazenamento, segue sem chave */ }

function tmdb(path, params = {}, key = tmdbKey) {
  const url = new URL(`https://api.themoviedb.org/3/${path}`);
  url.search = new URLSearchParams({ language: 'pt-BR', ...params });
  // O token longo vai no cabeçalho; a chave curta só é aceita no endereço.
  if (key.includes('.')) return getJSON(url, { headers: { Authorization: `Bearer ${key}` } });
  url.searchParams.set('api_key', key);
  return getJSON(url);
}

const tmdbPoster = (path) => (path ? `https://image.tmdb.org/t/p/w342${path}` : '');

function tmdbResult(kind, r) {
  const movie = kind === 'movie';
  return {
    id: `tmdb-${kind}:${r.id}`, type: movie ? 'filme' : tvType(r), title: (movie ? r.title : r.name) || r.original_title || r.original_name,
    year: Number((movie ? r.release_date : r.first_air_date)?.slice(0, 4)) || null,
    poster: tmdbPoster(r.poster_path), about: r.overview || '', ended: movie, original: r.original_title || r.original_name,
  };
}

const placesHere = (all) => (all?.BR?.flatrate || []).map((p) => p.provider_name).filter((n) => !/with ads|com anúncios|channel/i.test(n)).slice(0, 8).join(', ');

async function tmdbProgress(kind, ref) {
  const d = await tmdb(`${kind}/${ref}`, { append_to_response: 'watch/providers' });
  const { type, title, year, poster, about } = tmdbResult(kind, d);
  const common = {
    ...(type === 'dorama' && { type }), title, year, poster, about, synced: Date.now(), meta: true,
    genres: (d.genres || []).map((g) => g.name),
    where: placesHere(d['watch/providers']?.results),
  };
  if (kind === 'movie') return { ...common, runtime: d.runtime || null, ended: true, next: null };

  const ended = d.status === 'Ended' || d.status === 'Canceled';
  const last = d.last_episode_to_air;
  const seasons = (d.seasons || [])
    .filter((s) => s.season_number > 0 && last && s.season_number <= last.season_number)
    .map((s) => ({ n: s.season_number, count: s.season_number === last.season_number ? last.episode_number : s.episode_count }))
    .sort((a, b) => a.n - b.n);
  if (!seasons.length) seasons.push({ n: 1, count: ended ? null : 0 });
  const n = d.next_episode_to_air;
  return {
    ...common, seasons, ended,
    runtime: d.episode_run_time?.[0] || last?.runtime || null,
    // O TMDB só informa o dia: vale até o fim dele.
    next: n?.air_date ? { t: new Date(`${n.air_date}T23:59:00`).getTime(), s: n.season_number, e: n.episode_number, exact: false } : null,
  };
}

// Conta só os episódios que já foram ao ar.
async function fetchProgress(id) {
  const [source, ref] = id.split(':');
  if (source === 'bangumi') return bangumiProgress(ref);
  if (source === 'tmdb-tv' || source === 'tmdb-movie') return tmdbProgress(source.slice(5), ref);
  if (source !== 'tvmaze') return {};
  const show = await getJSON(`https://api.tvmaze.com/shows/${ref}?embed=episodes`);
  const ended = show.status === 'Ended';
  const now = Date.now();
  const bySeason = new Map();
  let next = null;
  for (const e of show._embedded?.episodes || []) {
    const aired = e.airstamp ? Date.parse(e.airstamp) <= now : ended;
    if (!aired && e.airstamp && e.number && (!next || Date.parse(e.airstamp) < next.t)) {
      next = { t: Date.parse(e.airstamp), s: e.season, e: e.number, exact: Boolean(e.airtime) };
    }
    if (aired && e.number) bySeason.set(e.season, Math.max(bySeason.get(e.season) || 0, e.number));
  }
  const seasons = [...bySeason].sort((a, b) => a[0] - b[0]).map(([n, count]) => ({ n, count }));
  if (!seasons.length) seasons.push({ n: 1, count: ended ? null : 0 });
  return {
    ...(showType(show) === 'dorama' && { type: 'dorama' }), seasons, ended, synced: now, meta: true, next,
    runtime: show.averageRuntime || show.runtime, genres: show.genres || [],
    where: show.webChannel?.name || show.network?.name || '', about: plainText(show.summary),
  };
}

// Nome e data de cada episódio. null quando o catálogo só tem o número.
async function fetchEpisodes(id, season) {
  const [source, ref] = id.split(':');
  if (source === 'tmdb-tv' && tmdbKey) {
    const d = await tmdb(`tv/${ref}/season/${season}`);
    return (d.episodes || []).map((e) => ({
      e: e.episode_number, name: e.name || '', t: e.air_date ? new Date(`${e.air_date}T00:00:00`).getTime() : null,
    }));
  }
  if (source === 'tvmaze') {
    const all = await getJSON(`https://api.tvmaze.com/shows/${ref}/episodes`);
    return all.filter((e) => e.season === season && e.number)
      .map((e) => ({ e: e.number, name: e.name || '', t: e.airstamp ? Date.parse(e.airstamp) : null }));
  }
  return null;
}

/* A sinopse sai no idioma do aparelho. O TVmaze só tem em inglês, o Bangumi em chinês, e o TMDB daqui grava em português;
   quando não bate, procura no TMDB (com chave) e na Wikipédia daquele idioma. O que achar fica guardado no aparelho,
   fora das listas, pra não repetir a busca. */
const deviceLang = () => (/^[a-z]{2,3}(-[a-z0-9]+)*$/i.test(navigator.language || '') ? navigator.language : 'pt-BR');
const baseLang = (lang = deviceLang()) => lang.split('-')[0].toLowerCase();
const catalogLang = (i) => (/^(tvmaze|anilist|anilist-manga|openlibrary|wikidata):/.test(i.id) ? 'en' : i.id.startsWith('bangumi:') ? 'zh' : 'pt-BR');
// O texto que veio junto com o título, se já estiver no idioma do aparelho.
const readyAbout = (i) => (i.about && baseLang(catalogLang(i)) === baseLang() ? i.about : '');

const remember = (key, value) => { try { localStorage.setItem(key, value); } catch { /* sem armazenamento, só não lembra */ } };
const recall = (key) => { try { return localStorage.getItem(key); } catch { return null; } };

const ABOUT_KEY = 'uaitch.sinopses';
const ABOUT_KEPT = 60;
const aboutCache = new Map();
const aboutId = (id) => `${id}|${baseLang()}|${tmdbKey ? 1 : 0}`;
try {
  for (const [id, text, lang] of JSON.parse(recall(ABOUT_KEY)) || []) {
    if (typeof id === 'string' && typeof text === 'string' && /^[a-z-]+$/i.test(lang)) aboutCache.set(id, { text: text.slice(0, 1500), lang });
  }
} catch { /* guardado estragado: busca de novo */ }

function keepAbouts() {
  const good = [...aboutCache].filter(([id, x]) => x?.text && !x.retry && baseLang(x.lang) === id.split('|')[1]);
  remember(ABOUT_KEY, JSON.stringify(good.slice(-ABOUT_KEPT).map(([id, x]) => [id, x.text, x.lang])));
}

const firstSeason = (title) => title.replace(/\s*第\s*[\d二三四五六七八九]\s*[期季].*$/, '').replace(/[\s:,]+(\d+(st|nd|rd|th) season|\d+ª temporada|temporada final|(the )?final season|season \d+|part \d+|cour \d+|[2-9]|I{2,3}|IV)\b.*$/i, '');

async function tmdbOverview(kind, ref, lang) {
  const d = await tmdb(`${kind}/${ref}`, { language: lang, append_to_response: 'translations' });
  if (d.overview) return d.overview;
  // Sem texto pro país (pt-BR), serve o de outro país com o mesmo idioma (pt-PT).
  return d.translations?.translations?.find((x) => x.iso_639_1 === baseLang(lang) && x.data?.overview)?.data.overview || '';
}

// O TMDB junta todas as temporadas na série que começou antes.
async function animeOnTmdb(i) {
  const kind = i.single ? 'movie' : 'tv';
  const year = (r) => Number((r.first_air_date || r.release_date || '').slice(0, 4));
  // 16 é animação: evita trocar o anime pela versão com atores.
  const anime = async (query, fits) => (await tmdb(`search/${kind}`, { query, language: deviceLang() })).results
    .find((r) => r.original_language === 'ja' && r.genre_ids?.includes(16) && fits(r));
  const hit = await anime(i.title, (r) => !i.year || Math.abs(year(r) - i.year) <= 1);
  const first = firstSeason(i.title);
  return hit || i.single || first === i.title ? hit : anime(first, (r) => !i.year || year(r) <= i.year);
}

async function tmdbAbout(i) {
  const [source, ref] = i.id.split(':');
  if (!tmdbKey) return '';
  if (source.startsWith('tmdb-')) return tmdbOverview(source.slice(5), ref, deviceLang());
  if (source === 'tvmaze') {
    const hit = await findOnTmdb(i);
    return hit ? tmdbOverview('tv', hit.id.split(':')[1], deviceLang()) : '';
  }
  if (!['bangumi', 'anilist'].includes(source) || isReading(i)) return '';
  const hit = await animeOnTmdb(i);
  return hit ? hit.overview || tmdbOverview(i.single ? 'movie' : 'tv', hit.id, deviceLang()) : '';
}

let wikiPause = 3000;
async function wiki(host, params, patient = true) {
  const url = `https://${host}/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', origin: '*', ...params })}`;
  const ask = async () => {
    const r = await getJSON(url);
    // A Wikipédia às vezes manda o erro com resposta 200.
    if (r.error) throw Object.assign(new Error(r.error.code), { status: 429 });
    return r;
  };
  try { return await ask(); } catch (e) {
    if (e.status !== 429 || !patient) throw e;
    // Limite de consultas por minuto: espera um cadim e tenta só mais uma vez.
    await new Promise((ok) => setTimeout(ok, wikiPause));
    return ask();
  }
}
const firstPage = (r) => Object.values(r.query?.pages || {})[0];
async function wikiIntro(lang, page) {
  const r = await wiki(`${lang}.wikipedia.org`, { prop: 'extracts', exintro: '1', explaintext: '1', redirects: '1', ...page });
  return (firstPage(r)?.extract || '').trim();
}

// Só vale página com o mesmo nome (sem contar maiúsculas, pontuação e parênteses) e que fale de anime ou mangá.
async function wikiNamed(lang, name, fits) {
  const plain = (s) => fold(s.replace(/\s*\([^)]*\)$/, '')).replace(/[^\p{L}\p{N}]/gu, '');
  const search = name.replace(/[’‘]/g, "'");
  const { query } = await wiki(`${lang}.wikipedia.org`, {
    generator: 'prefixsearch', gpssearch: search, gpslimit: '5', prop: 'extracts|pageprops', ppprop: 'disambiguation', exintro: '1', explaintext: '1', exlimit: '5', redirects: '1',
  });
  const same = (p) => [p.title, ...(query.redirects || []).filter((x) => x.to === p.title).map((x) => x.from)].some((s) => plain(s) === plain(search));
  return Object.values(query?.pages || {}).sort((a, b) => a.index - b.index)
    .find((p) => same(p) && p.pageprops?.disambiguation === undefined && fits(p.extract || ''))?.extract.trim() || '';
}
const wikiAnime = (lang, name, exact = false) => wikiNamed(lang, exact ? name : firstSeason(name), (text) => /anim[eé]|mang[aá]|manhwa|manhua|webtoon|light novel|アニメ|漫画/i.test(text)
  // “Frieren” também é o nome da personagem, e a página dela conta outra coisa.
  && !/personage[mn]|personaje|fictional character|protagonist/i.test(text.slice(0, 220)));

// O Wikidata guarda o número de cada título nos catálogos: leva à página certa sem adivinhar pelo nome.
const WIKIDATA_IDS = { tvmaze: 'P8600', bangumi: 'P5732', anilist: 'P8729', 'anilist-manga': 'P8731', openlibrary: 'P648', 'tmdb-tv': 'P4983', 'tmdb-movie': 'P4947' };
async function wikiAbout(i) {
  const [source, ref] = i.id.split(':');
  const lang = baseLang();
  if (!/^\d+$/.test(ref)) return '';
  if (/^(bangumi|wikidata|anilist|anilist-manga)$/.test(source)) {
    // A página costuma ser do mangá, sem ligação com o número do anime. O nome resolve, se o texto for mesmo de anime.
    // No mangá o número faz parte do nome (“Kaiju No. 8”); no anime costuma ser a temporada.
    const exact = source === 'anilist-manga' || isReading(i);
    const text = await wikiAnime(lang, i.title, exact);
    if (text) return text;
    const others = source === 'bangumi' ? cardField(await bangumi(`subjects/${ref}`), '别名', '英文名', '罗马名').filter((s) => isLatin(s) && s.length > 3) : [];
    for (const name of new Set(others.slice(0, 3))) {
      const other = name !== i.title ? await wikiAnime(lang, name, exact) : '';
      if (other) return other;
    }
  }
  let title;
  // Livro tem muito xará: só vale a página que cita o autor.
  const surname = ['openlibrary', 'isbn'].includes(source) && fold((i.author || '').trim().split(/\s+/).at(-1));
  if (surname) {
    const text = await wikiNamed(lang, i.title, (x) => fold(x).includes(surname));
    if (text) return text;
  }
  if (source === 'wikipedia') {
    title = firstPage(await wiki('pt.wikipedia.org', { prop: 'langlinks', lllang: lang, pageids: ref }))?.langlinks?.[0]?.['*'];
  } else if (WIKIDATA_IDS[source] || source === 'wikidata') {
    const entity = source === 'wikidata' ? `Q${ref}` : (await wiki('www.wikidata.org', { list: 'search', srsearch: `haswbstatement:${WIKIDATA_IDS[source]}=${source === 'openlibrary' ? `OL${ref}W` : ref}`, srlimit: '1' })).query?.search?.[0]?.title;
    if (!entity) return '';
    const site = `${lang}wiki`;
    title = (await wiki('www.wikidata.org', { action: 'wbgetentities', ids: entity, props: 'sitelinks', sitefilter: site })).entities?.[entity]?.sitelinks?.[site]?.title;
  }
  return title ? wikiIntro(lang, { titles: title }) : '';
}

// O texto do próprio catálogo, no idioma que ele tiver.
async function sourceAbout(i) {
  const [source, ref] = i.id.split(':');
  const lang = catalogLang(i);
  if (i.about) return { text: i.about, lang };
  if (source === 'bangumi') return { text: String((await bangumi(`subjects/${ref}`)).summary || '').split(/\[简介原文\]/)[0].replace(/\s+/g, ' ').trim(), lang };
  if (source === 'wikipedia') return { text: await wikiIntro('pt', { pageids: ref }), lang };
  if (source === 'tvmaze') return { text: plainText((await getJSON(`https://api.tvmaze.com/shows/${ref}`)).summary), lang };
  if (source === 'openlibrary') {
    const { description: d } = await getJSON(`https://openlibrary.org/works/OL${ref}W.json`);
    return { text: String((typeof d === 'string' ? d : d?.value) || '').trim(), lang };
  }
  if (source.startsWith('tmdb-') && tmdbKey) return { text: await tmdbOverview(source.slice(5), ref, 'en-US'), lang: 'en' };
  return { text: '', lang };
}

// Corta no fim de uma palavra, nunca no meio.
const shorten = (text) => (text.length <= 1500 ? text : `${text.slice(0, 1499).replace(/\s+\S*$/, '')}…`);

async function fetchAbout(i) {
  let retry = false; // algo falhou no caminho: vale tentar de novo quando abrir outra vez
  const attempt = async (job) => { try { return await job(); } catch { retry = true; return null; } };
  const sameLang = baseLang(catalogLang(i)) === baseLang();
  let own = sameLang ? await attempt(() => sourceAbout(i)) : null;
  if (own?.text && baseLang(own.lang) === baseLang()) return { ...own, text: shorten(own.text) };
  for (const look of [tmdbAbout, wikiAbout]) {
    const text = await attempt(() => look(i));
    if (text) return { text: shorten(text), lang: deviceLang() };
  }
  // O Bangumi só tem em chinês: antes dele, mais gente lê em inglês.
  if (/^(bangumi|wikidata):/.test(i.id) && baseLang() !== 'en') {
    const text = await attempt(() => wikiAnime('en', i.title, isReading(i)));
    if (text) return { text: shorten(text), lang: 'en' };
  }
  own ||= await attempt(() => sourceAbout(i));
  return { text: shorten(own?.text || ''), lang: own?.lang || '', retry };
}

function aboutOf(i) {
  if (readyAbout(i)) return { text: i.about, lang: catalogLang(i) };
  const key = aboutId(i.id);
  if (!aboutCache.has(key)) {
    aboutCache.set(key, 'loading');
    const done = (x) => {
      aboutCache.set(key, x);
      keepAbouts();
      if ($('titleDialog').open && titleId === i.id) render();
    };
    // Internet lenta: depois de um tempo mostra o que tem; se o certo chegar, troca.
    const slow = setTimeout(() => { if (aboutCache.get(key) === 'loading' && i.about) done({ text: i.about, lang: catalogLang(i), retry: true }); }, 9000);
    fetchAbout(i).then((x) => { clearTimeout(slow); done(x); });
  }
  const got = aboutCache.get(key);
  if (got.text) return got;
  return { text: '', status: got === 'loading' ? 'Buscano a sinopse…' : got.retry ? 'Num consegui buscar a sinopse agora.' : 'Esse título num tem sinopse no catálogo.' };
}

// Quando nenhuma fonte tem no idioma do aparelho. O texto só sai daqui se a pessoa tocar no link.
function translateHint(about) {
  if (!about.text || baseLang(about.lang) === baseLang()) return null;
  const name = new Intl.DisplayNames('pt-BR', { type: 'language' }).of(baseLang(about.lang));
  const url = `https://translate.google.com/?${new URLSearchParams({ sl: baseLang(about.lang), tl: deviceLang(), op: 'translate', text: about.text })}`;
  return el('p', { className: 'hint' }, `Só achei em ${name}. `, el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', textContent: 'Traduzir no Google' }),
    !tmdbKey && baseLang() === 'pt' ? '. Com o “Catálogo em português” ligado, dá pra achar mais.' : '');
}

// Atualiza o que veio do catálogo sem pisar no que a pessoa escreveu.
function applyFresh(i, fresh) {
  const untouched = !i.where || i.where === i.whereAuto;
  const auto = fresh.where ?? i.whereAuto;
  // Já leu mais do que o catálogo diz que existe: quem tá certo é a pessoa.
  if (isReading(i) && fresh.seasons && i.ep > fresh.seasons[0].count) fresh = { ...fresh, seasons: i.seasons, ended: i.ended };
  Object.assign(i, cleanItem({ ...i, ...fresh, poster: fresh.poster || i.poster, where: untouched ? auto : i.where, whereAuto: auto }));
}

/* Até a versão 15 os animes e mangás vinham do AniList. Cada título passa sozinho pro catálogo novo, com tudo que a pessoa marcou.
   O Wikidata sabe o número da mesma obra nos dois. "updated" não muda: outro aparelho pode ter coisa mais nova. */
const MOVED_KEY = 'uaitch.troca';
const fromAnilist = (i) => /^anilist(-manga)?:\d+$/.test(i.id);

function moveItem(oldId, id, fresh) {
  const i = find(oldId);
  if (!i) return;
  const twin = find(id);
  const now = Date.now();
  if (titleId === oldId) titleId = id;
  if (editingId === oldId) editingId = id;
  deleted[oldId] = now;
  // Já foi tirado em outro aparelho, ou já está aqui com coisa mais nova.
  const out = deleted[id] >= i.updated || twin?.updated >= i.updated;
  items = items.filter((x) => x.id !== oldId && (out || x.id !== id));
  if (out) return;
  delete deleted[id];
  const item = cleanItem({ ...i, id, about: '', ...fresh, updated: i.updated });
  if (item) items.push(item);
}

async function leaveAnilist() {
  let tried = {};
  try { tried = JSON.parse(recall(MOVED_KEY)) || {}; } catch { /* primeira vez */ }
  const old = items.filter((i) => fromAnilist(i) && !(Date.now() - tried[i.id] < 7 * 864e5));
  if (!old.length) return;
  const codes = new Map();
  for (const [source, prop] of [['anilist', 'P8729'], ['anilist-manga', 'P8731']]) {
    const refs = old.filter((i) => i.id.startsWith(`${source}:`)).map((i) => Number(i.id.split(':')[1]));
    for (let k = 0; k < refs.length; k += 120) {
      const rows = await wikidataRows(`SELECT ?a ?b WHERE { VALUES ?a { ${refs.slice(k, k + 120).map((n) => `"${n}"`).join(' ')} } ?x wdt:${prop} ?a ; wdt:P5732 ?b }`, 20000);
      for (const { a, b } of rows) if (/^\d+$/.test(b)) codes.set(`${source}:${a}`, [...(codes.get(`${source}:${a}`) || []), b]);
    }
  }
  await keepCopy('antes de trocar o catálogo');
  for (const i of old) {
    try {
      const reading = isReading(i);
      const read = reading ? mangaResult : animeResult;
      const total = i.seasons[0].count;
      const near = (r) => (total && r.seasons[0].count ? Math.abs(r.seasons[0].count - total) : 0);
      const good = (m) => (reading ? isManga : isAnime)(m);
      const sure = codes.get(i.id) || [];
      let list = (await Promise.all(sure.map((b) => bangumi(`subjects/${b}`)))).filter(good).map((m) => read(m));
      if (!list.length) {
        // Sem o número: só vale com o mesmo nome, o mesmo ano e o mesmo tamanho.
        list = (await searchDrawn(i.title, !reading)).filter((r) => r.id.startsWith('bangumi:') && r.single === (reading ? undefined : i.single)
          && [r.title, ...r.names].some((n) => squash(n) === squash(i.title)) && i.year && r.year && Math.abs(r.year - i.year) <= (reading ? 1 : 0) && (reading || near(r) <= 1));
        if (list.length > 1 && !reading) list = [];
      }
      const [hit] = list.sort((a, b) => near(a) - near(b));
      if (hit) {
        // Obra terminada já tem tudo certo: só muda a capa. As outras se atualizam agora.
        let fresh = { poster: hit.poster };
        if (!i.ended) {
          fresh = await bangumiProgress(hit.id.split(':')[1]);
          delete fresh.year;
          delete fresh.where;
        }
        const count = fresh.seasons?.[0].count;
        // O catálogo novo diz que tem menos do que a pessoa já viu: melhor não mexer.
        if (count === undefined || count === null || (find(i.id)?.ep ?? 0) <= count) {
          moveItem(i.id, hit.id, fresh);
          save();
        } else if (!reading && fresh.ended) {
          // Lá era um título só e aqui a continuação é outro, como “One Piece” depois do 1155: termina um e segue no outro.
          const next = await findSequel({ id: hit.id });
          const more = next && await bangumiProgress(next.id.split(':')[1]);
          const mine = find(i.id);
          if (mine && more?.seasons?.[0].count >= mine.ep - count) {
            const { status, ep, updated } = mine;
            moveItem(i.id, hit.id, { ...fresh, status: 'done', season: 1, ep: count });
            if (!find(next.id) && !(deleted[next.id] >= updated)) items.push(cleanItem({ ...next, ...more, status, ep: ep - count, updated }));
            save();
          }
        }
      }
      if (find(i.id)) tried[i.id] = Date.now();
      else delete tried[i.id];
    } catch { /* internet ou catálogo falhou: tenta na próxima vez */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  remember(MOVED_KEY, JSON.stringify(tried));
  render();
}

let refreshing = false;
async function refreshAll(force = false) {
  if (refreshing || !navigator.onLine) return force && toast(refreshing ? 'Já tô conferino, espera um cadim.' : 'Cê tá sem internet.');
  const now = Date.now();
  if (items.some(fromAnilist)) {
    refreshing = true;
    try { await leaveAnilist(); } catch { /* fica pra próxima */ }
    refreshing = false;
  }
  const due = items.filter((i) => fromCatalog(i) && i.status !== 'dropped' && (tmdbKey || !i.id.startsWith('tmdb-'))
    && (!i.meta || (i.id.startsWith('tmdb-') && now - i.synced > 30 * 864e5) || (!i.ended && (force || now - i.synced > (isReading(i) ? 168 : 12) * 36e5 || (i.next && i.next.t < now && now - i.synced > 6e5)))));
  if (!due.length) {
    if (force) toast('Tá tudo em dia, sô!');
    return sortDoramas();
  }
  refreshing = true;
  render();
  let failed = 0;
  const apply = (id, fresh) => { const i = find(id); if (i) applyFresh(i, fresh); };

  // O TVmaze aceita cerca de 20 pedidos a cada 10 segundos.
  for (const { id } of due) {
    try { apply(id, await fetchProgress(id)); } catch { failed++; }
    await new Promise((r) => setTimeout(r, id.startsWith('tvmaze:') ? 600 : id.startsWith('bangumi:') ? 300 : 100));
  }

  refreshing = false;
  save();
  render();
  sortDoramas();
  if (force) toast(failed ? `Num consegui conferir ${failed} título(s). Tente de novo mais tarde.` : 'Conferido! Tá tudo atualizado.');
}

/* Doramas: séries com atores da Coreia, do Japão, da China, de Taiwan e da Tailândia. Vêm dos mesmos catálogos das séries,
   e o idioma original é que separa. */
const DORAMA_LANGS = /^(Korean|Japanese|Chinese|Mandarin|Cantonese|Thai|ko|ja|zh|cn|th)$/;
const showType = (s) => (s.type === 'Scripted' && DORAMA_LANGS.test(s.language || '') ? 'dorama' : 'serie');
// 16 animação, 99 documentário, 10763 notícia, 10764 reality, 10767 programa de entrevista.
const NOT_DORAMA = [16, 99, 10763, 10764, 10767];
const tvType = (r) => (DORAMA_LANGS.test(r.original_language || '') && !(r.genre_ids || (r.genres || []).map((g) => g.id)).some((g) => NOT_DORAMA.includes(g)) ? 'dorama' : 'serie');

// Pra quem num sabe por onde começar, e pra achar pelo nome brasileiro, que o TVmaze não tem.
const DORAMAS = [
  [42756, 'Pousando no Amor', 'Crash Landing on You', 2019, '235/588087'],
  [43687, 'Round 6', 'Squid Game', 2021, '576/1440521'],
  [67633, 'Rainha das Lágrimas', 'Queen of Tears', 2024, '507/1269260'],
  [74399, 'Se a Vida Te Der Tangerinas', 'When Life Gives You Tangerines', 2025, '553/1383936'],
  [59755, 'Pretendente Surpresa', 'Business Proposal', 2022, '394/986401'],
  [62357, 'Uma Advogada Extraordinária', 'Extraordinary Attorney Woo', 2022, '414/1035908'],
  [51480, 'Beleza Verdadeira', 'True Beauty', 2020, '282/706693'],
  [75084, 'Adorável Corredora', 'Lovely Runner', 2024, '510/1276542'],
  [52656, 'Vincenzo', 'Vincenzo', 2021, '481/1202670'],
  [48104, 'Tudo Bem Não Ser Normal', "It's Okay to Not Be Okay", 2020, '260/651608'],
  [64352, 'Sorriso Real', 'King the Land', 2023, '461/1153424'],
  [16150, 'Goblin', 'Guardian: The Lonely and Great God', 2016, '532/1330901'],
  [56464, 'Hometown Cha-Cha-Cha', 'Hometown Cha-Cha-Cha', 2021, '609/1523777'],
  [65502, 'The Glory', 'The Glory', 2022, '433/1084564'],
  [9426, 'Descendentes do Sol', 'Descendants of the Sun', 2016, '46/115575'],
  [71892, 'Meu Demônio Favorito', 'My Demon', 2023, '482/1205495'],
  [59683, 'Vinte e Cinco, Vinte e Um', 'Twenty-Five Twenty-One', 2022, '390/977086'],
  [45540, 'Itaewon Class', 'Itaewon Class', 2020, '236/591651'],
  [36183, 'O que Há de Errado com a Secretária Kim?', "What's Wrong with Secretary Kim", 2018, '579/1449676'],
  [46260, 'Hospital Playlist', 'Hospital Playlist', 2020, '323/807792'],
  [47199, 'All of Us Are Dead', 'All of Us Are Dead', 2022, '394/985544'],
  [46570, 'Sweet Home', 'Sweet Home', 2020, '285/712969'],
  [26153, 'Kingdom', 'Kingdom', 2019, '498/1245252'],
  [3637, 'Boys Over Flowers', 'Boys Over Flowers', 2009, '581/1454035'],
  [50036, 'Alice in Borderland', 'Alice in Borderland', 2020, '658/1646155'],
  [42806, 'The Untamed', 'The Untamed', 2019, '236/592104'],
  [69342, 'Hidden Love', 'Hidden Love', 2023, '465/1164886'],
  [44467, '2gether: The Series', '2gether: The Series', 2020, '266/666645'],
  [37853, 'Meteor Garden', 'Meteor Garden', 2018, '163/408458'],
].map(([id, title, original, year, image]) => ({
  id: `tvmaze:${id}`, type: 'dorama', title, original, names: [title, original, ...(id === 65502 ? ['A Lição'] : [])], year, poster: `https://static.tvmaze.com/uploads/images/medium_portrait/${image}.jpg`,
}));

async function popularDoramas() {
  if (!tmdbKey) return DORAMAS;
  try {
    const lists = await Promise.all(['ko', 'ja', 'zh', 'th'].map((l) => tmdb('discover/tv', { with_original_language: l, without_genres: NOT_DORAMA.join(','), sort_by: 'popularity.desc', 'vote_count.gte': '30' })));
    const all = lists.flatMap((d) => d.results).sort((a, b) => b.popularity - a.popularity).slice(0, 30).map((r) => tmdbResult('tv', r)).filter((r) => r.type === 'dorama');
    return all.length ? all : DORAMAS;
  } catch { return DORAMAS; }
}

const tvmazeResult = (s) => ({
  id: `tvmaze:${s.id}`, type: showType(s), title: s.name,
  year: Number(s.premiered?.slice(0, 4)) || null, poster: s.image?.medium, about: plainText(s.summary),
});

async function searchDorama(q) {
  const shows = (await search.serie(q)).filter((r) => r.type === 'dorama');
  if (tmdbKey) return shows;
  const key = squash(q);
  const known = key.length > 2 ? DORAMAS.filter((d) => d.names.some((n) => squash(n).includes(key))) : [];
  const list = [...known, ...shows.filter((r) => !known.some((k) => k.id === r.id))];
  if (list.some((r) => (r.names || [r.title]).some((n) => squash(n) === key))) return list;
  // O nome brasileiro costuma estar no texto da Wikipédia, e o Wikidata sabe o número dela no TVmaze.
  try {
    const d = await wiki('pt.wikipedia.org', { generator: 'search', gsrsearch: q, gsrlimit: '5', prop: 'pageprops', ppprop: 'wikibase_item' }, false);
    const pages = Object.values(d.query?.pages || {}).sort((a, b) => a.index - b.index).map((p) => p.pageprops?.wikibase_item).filter((x) => /^Q\d+$/.test(x || ''));
    if (!pages.length) return list;
    const rows = await wikidataRows(`SELECT ?x ?m WHERE { VALUES ?x { ${pages.map((x) => `wd:${x}`).join(' ')} } ?x wdt:P8600 ?m }`);
    const codes = pages.map((x) => rows.find((r) => r.x.endsWith(`/${x}`))?.m).filter((m) => /^\d+$/.test(m || '') && !list.some((r) => r.id === `tvmaze:${m}`));
    const more = await Promise.allSettled(codes.slice(0, 3).map((m) => getJSON(`https://api.tvmaze.com/shows/${m}`)));
    list.push(...more.filter((x) => x.value).map((x) => tvmazeResult(x.value)).filter((r) => r.type === 'dorama'));
  } catch { /* fica com o que achou */ }
  return list;
}

// Dorama que entrou como série antes de existir a lista: passa sozinho, uma vez só.
const SORTED_KEY = 'uaitch.doramas';
async function sortDoramas() {
  let seen;
  try { seen = new Set(JSON.parse(recall(SORTED_KEY)) || []); } catch { seen = new Set(); }
  const todo = items.filter((i) => i.type === 'serie' && !seen.has(i.id) && (i.id.startsWith('tvmaze:') || (tmdbKey && i.id.startsWith('tmdb-tv:')))).map((i) => i.id);
  let changed = false;
  for (const id of todo) {
    const [source, ref] = id.split(':');
    try {
      const type = source === 'tvmaze' ? showType(await getJSON(`https://api.tvmaze.com/shows/${ref}`)) : tvType(await tmdb(`tv/${ref}`));
      const i = find(id);
      // Sem mexer em "updated", o progresso de outro aparelho continua valendo.
      if (i && type === 'dorama') { i.type = type; i.synced += 1; changed = true; }
      seen.add(id);
    } catch { /* tenta na próxima vez */ }
    await new Promise((r) => setTimeout(r, source === 'tvmaze' ? 600 : 100));
  }
  if (todo.length) remember(SORTED_KEY, JSON.stringify([...seen]));
  if (changed) { save(); render(); }
}

const search = {
  async serie(q) {
    if (tmdbKey) return (await tmdb('search/tv', { query: q })).results.map((r) => tmdbResult('tv', r));
    const r = await getJSON(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(q)}`);
    return r.map(({ show }) => tvmazeResult(show));
  },
  async filme(q) {
    if (tmdbKey) return (await tmdb('search/movie', { query: q, region: 'BR' })).results.map((r) => tmdbResult('movie', r));
    const params = new URLSearchParams({
      action: 'query', generator: 'search', gsrsearch: `${q} filme`, gsrlimit: '20',
      prop: 'pageimages|description', piprop: 'thumbnail', pithumbsize: '300', pilimit: '20',
      pilicense: 'any', format: 'json', origin: '*',
    });
    const r = await getJSON(`https://pt.wikipedia.org/w/api.php?${params}`);
    return Object.values(r.query?.pages || {})
      .sort((a, b) => a.index - b.index)
      .filter((p) => /^(tele)?filme|^(curta|longa)-metragem/i.test(p.description || ''))
      .map((p) => ({
        id: `wikipedia:${p.pageid}`, type: 'filme', title: p.title.replace(/\s*\([^)]*filme[^)]*\)$/i, ''),
        year: Number(p.description.match(/\b(18|19|20)\d\d\b/)?.[0]) || null, poster: p.thumbnail?.source, ended: true,
      }));
  },
  dorama: searchDorama,
  anime: searchAnime,
  manga: (q) => searchManga(q, 'manga'),
  manhwa: (q) => searchManga(q, 'manhwa'),
  livro: searchBooks,
};

/* ---------- Tela principal ---------- */

function poster(item) {
  const box = el('div', { className: 'poster', 'aria-hidden': 'true' });
  const letter = String.fromCodePoint(item.title.codePointAt(0)).toUpperCase();
  if (/^https:\/\//.test(item.poster || '')) {
    const img = el('img', { alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', src: item.poster });
    img.onerror = () => box.replaceChildren(letter);
    box.append(img);
  } else {
    box.append(letter);
  }
  return box;
}

const titleButton = (i) => el('button', { type: 'button', className: 'open-title', textContent: i.title, onclick: () => openTitle(i.id), 'data-act': `title:${i.id}` });

// O nome já é um botão; a capa só repete o atalho para quem usa mouse ou toque.
function posterLink(i) {
  const box = poster(i);
  box.classList.add('opens');
  box.onclick = () => openTitle(i.id);
  return box;
}

// O que foi digitado e ainda não marcado aguenta a lista ser refeita.
const pageDrafts = new Map();
function pageField(i) {
  const input = el('input', { type: 'number', min: '0', max: String(MAX_COUNT), step: '1', inputMode: 'numeric', placeholder: 'Página', value: pageDrafts.get(i.id) || '',
    'aria-label': `Página em que parou: ${i.title}`, 'data-act': `page:${i.id}` });
  const mark = () => {
    if (!input.value) return input.focus();
    if (!input.reportValidity()) return;
    const total = i.seasons[0].count;
    if (total !== null && Number(input.value) > total) return toast(`Esse livro tá com ${amount(i, total)}. Se o seu tem mais, abra ele e troque o total.`);
    pageDrafts.delete(i.id);
    markRead(i.id, Number(input.value));
  };
  input.oninput = () => pageDrafts.set(i.id, input.value);
  input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); mark(); } };
  return el('span', { className: 'page-field' }, input,
    el('button', { type: 'button', className: 'primary', textContent: 'Marcar', 'aria-label': `Marcar página: ${i.title}`, onclick: mark, 'data-act': i.id }));
}

function mainAction(i) {
  const act = (label, run, primary = true) =>
    el('button', { type: 'button', className: primary ? 'primary' : '', textContent: label, 'aria-label': `${label}: ${i.title}`, onclick: run, 'data-act': i.id });
  const go = isReading(i) ? 'lê' : 'vê';
  if (hasNew(i)) return act(`Voltá a ${go}`, () => setStatus(i.id, 'watching'));
  if (i.status === 'done') return act(isReading(i) ? 'Lê de novo' : 'Vê de novo', () => watchAgain(i.id), false);
  if (i.status === 'paused') return act(`Voltá a ${go}`, () => setStatus(i.id, 'watching'));
  if (i.status === 'dropped') return act('Dá outra chance', () => setStatus(i.id, 'watching'), false);
  if (i.single && i.status === 'want') return act('Já vi', () => setStatus(i.id, 'done'));
  if (i.status === 'want') return act(`Começá a ${go}`, () => setStatus(i.id, 'watching'));
  if (i.single) return act('Já vi tudo', () => setStatus(i.id, 'done'));
  // Página não se marca de uma em uma.
  if (i.type === 'livro') return pageField(i);
  const b = act(busy.has(i.id) ? 'Conferino…' : 'Mais um cadim', () => advance(i.id));
  b.disabled = busy.has(i.id);
  b.title = `Marca mais um ${unitOf(i).one}`;
  return b;
}

function card(i, everywhere) {
  const t = !i.single && i.status !== 'done' ? totals(i) : null;
  const text = progressText(i);
  const left = pending(i);
  const upcoming = i.next && i.next.t > Date.now() && ['watching', 'want', 'done'].includes(i.status);
  const extra = i.status === 'watching' && left
    ? isReading(i) ? `${left === 1 ? 'Falta' : 'Faltam'} ${amount(i, left)}` : (left === 1 ? 'Falta 1 pra ficar em dia' : `Faltam ${left} pra ficar em dia`)
    : upcoming ? `Próximo: ${whenText(i.next)}` : '';
  return el('article', { className: 'card' },
    posterLink(i),
    el('div', { className: 'body' },
      el('h3', {}, titleButton(i)),
      el('p', { className: 'meta', textContent: [TYPES[i.type], i.year, i.type === 'livro' ? i.author : '', shortWhere(i)].filter(Boolean).join(', ') }),
      everywhere ? el('p', { className: 'progress-text', textContent: `Tá em “${statusOf(i, i.status).label}”` }) : null,
      hasNew(i) ? el('p', { className: 'badge', textContent: isReading(i) ? `${left === 1 ? 'Falta' : 'Faltam'} ${amount(i, left)}` : left === 1 ? 'Saiu episódio novo' : `Saíram ${left} episódios` }) : null,
      text ? el('p', { className: 'progress-text', textContent: text }) : null,
      t && i.ep ? el('progress', { max: t.total, value: t.seen, 'aria-label': `${t.seen} de ${amount(i, t.total)}` }) : null,
      extra ? el('p', { className: 'meta', textContent: extra }) : null,
      i.rewatches ? el('p', { className: 'meta', textContent: `Já tinha ${isReading(i) ? 'lido' : 'visto'} ${i.rewatches} ${i.rewatches > 1 ? 'vezes' : 'vez'}` }) : null,
      i.rating ? el('p', { className: 'meta', textContent: `Nota ${i.rating}: ${RATINGS[i.rating]}` }) : null,
      el('div', { className: 'actions' },
        mainAction(i),
        el('button', { type: 'button', textContent: 'Editar', 'aria-label': `Editar ${i.title}`, onclick: () => openEdit(i.id), 'data-act': `edit:${i.id}` }))));
}

/* ---------- Vem aí, diário e números ---------- */

const VIEWS = { lists: 'Listas', soon: 'Vem aí', diary: 'Diário', stats: 'Números' };
const dayStart = (t) => new Date(t).setHours(0, 0, 0, 0);
const daysUntil = (t) => Math.round((dayStart(t) - dayStart(Date.now())) / 864e5);
const fmt = (options) => { const f = new Intl.DateTimeFormat('pt-BR', options); return (t) => f.format(t); };
const shortDay = fmt({ weekday: 'short', day: 'numeric', month: 'short' });
const longDay = fmt({ weekday: 'long', day: 'numeric', month: 'long' });
const fullDate = fmt({ day: '2-digit', month: '2-digit', year: 'numeric' });
const clock = fmt({ hour: '2-digit', minute: '2-digit' });
const num = (n, digits = 0) => n.toLocaleString('pt-BR', { maximumFractionDigits: digits });

function whenText({ t }) {
  const d = daysUntil(t);
  return d <= 0 ? 'hoje' : d === 1 ? 'amanhã' : d < 30 ? `daqui ${d} dias` : shortDay(t);
}

const epText = (i, s, e) => (isReading(i) ? `${unitOf(i).short} ${e}` : i.type === 'anime' ? `Ep. ${e}` : `Temp. ${s}, ep. ${e}`);

const line = (i, detail, side) => el('article', { className: 'line' },
  posterLink(i),
  el('div', { className: 'line-text' }, el('strong', {}, titleButton(i)), el('span', { className: 'meta', textContent: detail })),
  side);

const group = (title, children) => el('section', { className: 'group' }, el('h3', { textContent: title }), ...children);
const emptyBox = (title, tip) => el('div', { className: 'empty' }, el('h2', { textContent: title }), el('p', { textContent: tip }));
const head = (title, button) => el('div', { className: 'view-head' }, el('h2', { textContent: title }), button);

// Marcar um episódio não pode tirar o cartão de baixo do dedo: a ordem só muda quando a pessoa troca de tela ou volta pro app.
let listOrder = {};
let soonOrder = {};
const looseOrder = () => { listOrder = {}; soonOrder = {}; };
function keepOrder(order, key, list) {
  if (order.key !== key) Object.assign(order, { key, ids: [] });
  const known = new Set(order.ids);
  order.ids = [...list.map((i) => i.id).filter((id) => !known.has(id)), ...order.ids];
  const place = new Map(order.ids.map((id, k) => [id, k]));
  return list.sort((a, b) => place.get(a.id) - place.get(b.id));
}

const canWatchNow = (i) => !isReading(i) && ((i.status === 'watching' && pending(i) > 0) || hasNew(i));
const nextUp = (i) => (currentSeason(i)?.count === i.ep && nextSeason(i) ? { s: nextSeason(i).n, e: 1 } : { s: i.season, e: i.ep + 1 });

function soonView() {
  const now = Date.now();
  const ready = keepOrder(soonOrder, 'vem', items.filter(canWatchNow).sort((a, b) => b.updated - a.updated));
  const readyGroup = ready.length ? group('Já dá pra vê', ready.slice(0, 10).map((i) => {
    const n = nextUp(i);
    return line(i, [epText(i, n.s, n.e), pending(i) > 1 ? `faltam ${pending(i)}` : 'falta só esse', shortWhere(i)].filter(Boolean).join(', '), mainAction(i));
  })) : null;
  const more = ready.length > 10 ? el('p', { className: 'hint', textContent: `E mais ${ready.length - 10} em “Tô veno”. Lá, em Filtros, dá pra ordenar por “Dá pra vê agora”.` }) : null;
  const check = el('button', { type: 'button', textContent: refreshing ? 'Conferino…' : 'Conferir agora', disabled: refreshing, onclick: () => refreshAll(true), 'data-act': 'refresh' });
  const list = items
    .filter((i) => i.next && i.next.t > now && ['watching', 'want', 'done'].includes(i.status))
    .sort((a, b) => a.next.t - b.next.t);
  const extras = el('div', { className: 'row' },
    canNotify ? el('button', { type: 'button', textContent: notifyOn() ? 'Desligar avisos' : 'Me avisa', onclick: toggleNotices, 'data-act': 'avisos' }) : null,
    list.length ? el('button', { type: 'button', textContent: 'Pôr no calendário', onclick: downloadCalendar, 'data-act': 'agenda' }) : null);
  extras.style.marginTop = '14px';
  const start = [head('Vem aí', check), extras, readyGroup, more].filter(Boolean);
  if (!list.length) return [...start, emptyBox(ready.length ? 'Sem data nova por enquanto.' : 'Tem nada marcado por enquanto.', 'Quando uma série ou anime das suas listas tiver episódio com data, ele aparece aqui.')];
  const groups = { Hoje: [], 'Amanhã': [], 'Nos próximos 7 dias': [], 'Mais pra frente': [] };
  for (const i of list) {
    const d = daysUntil(i.next.t);
    const key = d <= 0 ? 'Hoje' : d === 1 ? 'Amanhã' : d <= 7 ? 'Nos próximos 7 dias' : 'Mais pra frente';
    groups[key].push(line(i, [epText(i, i.next.s, i.next.e), shortWhere(i)].filter(Boolean).join(', '),
      el('p', { className: 'when' }, shortDay(i.next.t), el('small', { textContent: i.next.exact ? clock(i.next.t) : whenText(i.next) }))));
  }
  return [...start, ...Object.entries(groups).filter(([, g]) => g.length).map(([title, g]) => group(title, g))];
}

function diaryView() {
  const all = items.flatMap((i) => i.history.map((h) => ({ i, h }))).sort((a, b) => b.h.t - a.h.t);
  if (!all.length) return [head('Diário'), emptyBox('Seu diário tá em branco.', 'Cada episódio, capítulo ou página que cê marcar daqui pra frente fica anotado aqui com a data.')];
  const days = new Map();
  for (const x of all.slice(0, 200)) {
    const key = dayStart(x.h.t);
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(x);
  }
  const title = (t) => { const d = daysUntil(t); return d === 0 ? 'Hoje' : d === -1 ? 'Ontem' : longDay(t); };
  return [head('Diário'),
    ...[...days].map(([t, list]) => group(title(t), list.map(({ i, h }) =>
      line(i, [h.e !== null ? epText(i, h.s, h.e) : '', h.done ? 'Cabô!' : ''].filter(Boolean).join(', '),
        el('button', { type: 'button', className: 'when', textContent: clock(h.t), title: 'Mudar a data', 'aria-label': `${clock(h.t)}. Mudar a data de ${i.title}`,
          onclick: () => openDay(i.id, h.t), 'data-act': `day:${i.id}:${h.t}` }))))),
    all.length > 200 ? el('p', { className: 'hint', textContent: 'Mostrando os 200 registros mais novos.' }) : null].filter(Boolean);
}

// Esqueceu de marcar no dia: acerta a data, e a retrospectiva e as metas vão junto.
let dayOf = null;
const dayInput = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function openDay(id, t) {
  dayOf = { id, t };
  $('dayName').textContent = find(id)?.title || '';
  $('dayDate').max = dayInput(Date.now());
  $('dayDate').value = dayInput(t);
  $('dayDialog').showModal();
}
function moveDay(value) {
  const i = find(dayOf?.id);
  const h = i?.history.find((x) => x.t === dayOf.t);
  const [y, m, d] = value.split('-').map(Number);
  $('dayDialog').close();
  if (!h || !d) return;
  const before = snapshot();
  const t = new Date(h.t);
  t.setFullYear(y, m - 1, d);
  h.t = Math.min(t.getTime(), Date.now());
  i.updated = Date.now();
  commit(`Data acertada: ${fullDate(h.t)}`, before);
}

function statsView() {
  const seen = items.map((i) => {
    const full = i.single ? 1 : totals(i)?.total ?? 0;
    return { i, n: seenCount(i) + i.rewatches * full };
  }).filter((x) => x.n > 0);
  if (!seen.length) return [head('Seus números'), emptyBox('Ainda num tem conta pra fazer.', 'Marque uns episódios ou capítulos e volte aqui.')];
  // Leitura tem conta própria: página não é episódio nem tempo de tela.
  const read = seen.filter(({ i }) => isReading(i));
  const readSum = (book) => read.filter(({ i }) => (i.type === 'livro') === book).reduce((sum, x) => sum + x.n, 0);
  const watched = seen.filter(({ i }) => !isReading(i));
  const minutes = seen.reduce((sum, { i, n }) => sum + n * (i.runtime || 0), 0);
  const noTime = watched.filter(({ i }) => !i.runtime).length;
  const episodes = watched.filter(({ i }) => !i.single).reduce((sum, x) => sum + x.n, 0);
  const films = seen.filter(({ i }) => i.single).reduce((sum, x) => sum + x.n, 0);
  const rated = items.filter((i) => i.rating);
  const month = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
  const thisMonth = items.filter((i) => !isReading(i) && !i.single).reduce((sum, i) => sum + entrySizes(i).filter((h) => h.t >= month).reduce((n, h) => n + h.n, 0), 0);
  const tile = (value, label) => el('div', { className: 'tile' }, el('strong', { textContent: value }), el('span', { textContent: label }));

  const count = new Map();
  for (const { i } of watched) for (const g of new Set(i.genres.map(genreName))) count.set(g, (count.get(g) || 0) + 1);
  const top = [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR')).slice(0, 6);
  const hours = minutes / 60;

  return [head('Seus números', el('button', { type: 'button', className: 'primary', textContent: `Retrospectiva ${defaultRecapYear()}`, onclick: openRecap, 'data-act': 'recap' })),
    el('div', { className: 'tiles' }, ...[
      ...(watched.length ? [
      tile(hours >= 48 ? `${num(hours / 24, 1)} dias` : `${num(hours, 1)} h`, 'de tela, no total'),
      tile(num(episodes), episodes === 1 ? 'episódio visto' : 'episódios vistos'),
      tile(num(films), films === 1 ? 'filme visto' : 'filmes vistos'),
      tile(num(thisMonth), 'episódios marcados neste mês')] : []),
      readSum(false) ? tile(num(readSum(false)), 'capítulos lidos') : null,
      readSum(true) ? tile(num(readSum(true)), 'páginas de livro lidas') : null,
      tile(num(items.filter((i) => i.status === 'done').length), 'títulos em “Cabô”'),
      rated.length ? tile(num(rated.reduce((s, i) => s + i.rating, 0) / rated.length, 1), 'nota média, de 1 a 5') : null].filter(Boolean)),
    noTime ? el('p', { className: 'hint', textContent: `O tempo de tela não inclui ${noTime} título${noTime > 1 ? 's' : ''} sem duração no catálogo, como os filmes.` }) : null,
    top.length ? group('Gêneros que cê mais vê, por título', [el('ul', { className: 'bars' }, ...top.map(([g, n]) => {
      const bar = el('i');
      bar.style.width = `${(n / top[0][1]) * 100}%`;
      return el('li', { title: `${g}: ${n}` }, el('span', { textContent: g }), bar, el('b', { textContent: n }));
    }))]) : null].filter(Boolean);
}

// A tela do título abre por cima da busca; no HTML, quem pode ficar por cima vem depois.
const topDialog = () => [...document.querySelectorAll('dialog[open]')].at(-1);

function render() {
  const focused = document.activeElement?.dataset?.act;
  $('views').replaceChildren(...Object.entries(VIEWS).map(([key, label]) =>
    el('button', { type: 'button', textContent: label, 'aria-pressed': String(key === view), 'data-act': `view:${key}`, onclick: () => { view = key; looseOrder(); render(); } })));
  $('listView').hidden = view !== 'lists';
  $('otherView').hidden = view === 'lists';
  if (view === 'lists') renderLists();
  else {
    const [top, ...rest] = { soon: soonView, diary: diaryView, stats: statsView }[view]();
    $('otherView').replaceChildren(top, ...(view === 'stats' ? goalsSection() : []), ...rest);
  }
  if ($('titleDialog').open) renderTitle();
  if ($('printDialog').open) renderPrints();
  if ($('recapDialog').open) renderRecap();
  const root = topDialog() || document;
  if (focused) [...root.querySelectorAll('[data-act]')].find((b) => b.dataset.act === focused)?.focus({ preventScroll: true });
}

const allTags = (list = items) => [...new Set(list.flatMap((i) => i.tags))].sort((a, b) => a.localeCompare(b, 'pt-BR'));

let covers = recall('uaitch.capas') === '1';

/* ---------- Meus streamings ---------- */

// Cada catálogo escreve de um jeito: “Max”, “HBO” e “HBO Max” são o mesmo serviço por aqui.
const SERVICES = {
  netflix: ['Netflix', /^netflix/],
  prime: ['Prime Video', /prime video|^(amazon )?prime$|^amazon$/],
  disney: ['Disney+', /^disney ?(\+|plus)/],
  max: ['HBO Max', /^(hbo|max)\b/],
  globoplay: ['Globoplay', /^globo ?play/],
  paramount: ['Paramount+', /^paramount ?(\+|plus)/],
  apple: ['Apple TV', /^apple tv/],
  crunchyroll: ['Crunchyroll', /^crunchyroll/],
  telecine: ['Telecine', /^telecine/],
  claro: ['Claro tv+', /^claro ?(tv|video)/],
  mgm: ['MGM+', /^mgm ?(\+|plus)/],
  mubi: ['MUBI', /^mubi/],
  looke: ['Looke', /^looke/],
};
const MINE_KEY = 'uaitch.streamings';
const UNKNOWN_KEY = 'uaitch.streamings.semsaber';
const readServices = () => new Set((recall(MINE_KEY) || '').split(',').filter((k) => Object.hasOwn(SERVICES, k)));
let myServices = readServices();
let withUnknown = recall(UNKNOWN_KEY) === '1';
let onlyMine = false;

const serviceOf = (name) => { const n = fold(name.trim()); return Object.keys(SERVICES).find((k) => SERVICES[k][1].test(n)); };
const placesOf = (i) => i.where.split(/[,;/]|\se\s/).map((s) => s.trim()).filter(Boolean);
const servicesOf = (i) => new Set(placesOf(i).map(serviceOf).filter(Boolean));
function canWatch(i) {
  const at = servicesOf(i);
  return at.size ? [...at].some((k) => myServices.has(k)) : withUnknown;
}

// Muito serviço no mesmo título: mostra três, os que a pessoa assina primeiro.
function shortWhere(i) {
  const all = placesOf(i);
  if (all.length <= 3) return i.where;
  const mine = (s) => (myServices.has(serviceOf(s)) ? 0 : 1);
  return `${all.sort((a, b) => mine(a) - mine(b)).slice(0, 3).join(', ')} e mais ${all.length - 3}`;
}

function clearFilters() {
  for (const id of ['filterText', 'filterType', 'filterTag']) $(id).value = '';
  onlyMine = false;
  render();
}

function openServices(turnOn = false) {
  const count = new Map();
  for (const i of items) if (!isReading(i)) for (const k of servicesOf(i)) count.set(k, (count.get(k) || 0) + 1);
  $('serviceList').replaceChildren(...Object.entries(SERVICES).map(([key, [name]]) => el('label', { className: 'pick' },
    el('input', { type: 'checkbox', value: key, checked: myServices.has(key) }),
    el('span', {}, name, count.has(key) ? el('small', { textContent: `${count.get(key)} título${count.get(key) > 1 ? 's' : ''}` }) : null))));
  $('serviceUnknown').checked = withUnknown;
  $('serviceHint').textContent = tmdbKey ? 'Onde assistir: dados do JustWatch, via TMDB. Pode mudar de um mês pro outro.'
    : 'Sem o “Catálogo em português”, o app num sabe onde passam os filmes, e nas séries mostra o canal de origem, que pode ser outro no Brasil. Dá pra acertar em Editar.';
  $('servicesDialog').dataset.on = turnOn ? '1' : '';
  $('servicesDialog').showModal();
  $('servicesDialog').scrollTop = 0;
}

$('servicesForm').addEventListener('submit', (e) => {
  e.preventDefault();
  myServices = new Set([...$('serviceList').querySelectorAll('input:checked')].map((b) => b.value));
  withUnknown = $('serviceUnknown').checked;
  remember(MINE_KEY, [...myServices].join(','));
  remember(UNKNOWN_KEY, withUnknown ? '1' : '');
  const wanted = $('servicesDialog').dataset.on === '1';
  if (wanted || !myServices.size) onlyMine = myServices.size > 0;
  $('servicesDialog').close();
  render();
  toast(myServices.size ? 'Streamings guardados!' : 'Nenhum streaming marcado: o filtro ficou desligado.');
  if (!tmdbKey || !myServices.size) return;
  // Até a versão passada só três serviços eram guardados; e o que passa onde muda com o tempo.
  const old = items.filter((i) => i.id.startsWith('tmdb-') && (placesOf(i).length === 3 || Date.now() - i.synced > 7 * 864e5));
  for (const i of old) i.synced = 0;
  if (old.length) refreshAll();
});
$('servicesBtn').onclick = () => openServices();
$('mineChange').onclick = () => openServices(true);
$('mineBtn').onclick = () => {
  if (!myServices.size) return openServices(true);
  onlyMine = !onlyMine;
  render();
};

function coverCard(i, everywhere) {
  const t = progressText(i);
  return el('article', { className: 'cover' }, posterLink(i),
    el('h3', {}, titleButton(i)),
    everywhere || t ? el('p', { className: 'meta', textContent: everywhere ? statusOf(i, i.status).label : t }) : null);
}

function setArea(key) {
  area = key;
  remember('uaitch.area', key);
}

// Lista comprida aparece aos poucos, pra não pesar no celular.
const PAGE = 60;
let listShown = { key: '', max: PAGE };

function renderLists() {
  const names = area === 'read' ? READ_STATUS : STATUS;
  const mine = items.filter((i) => areaOf(i) === area);
  $('areas').replaceChildren(...Object.entries(AREAS).map(([key, a]) =>
    el('button', { type: 'button', textContent: a.label, 'aria-pressed': String(key === area), 'data-act': `area:${key}`, onclick: () => { setArea(key); render(); } })));
  if ($('filterType').dataset.area !== area) {
    $('filterType').dataset.area = area;
    $('filterType').replaceChildren(el('option', { value: '', textContent: 'Tudo' }), ...Object.entries(AREAS[area].types).map(([value, label]) => el('option', { value, textContent: label })));
  }

  const tags = allTags(mine);
  const tag = tags.includes($('filterTag').value) ? $('filterTag').value : '';
  $('filterTag').hidden = !tags.length;
  $('filterTag').replaceChildren(el('option', { value: '', textContent: 'Todas as listas' }), ...tags.map((t) => el('option', { value: t, textContent: t })));
  $('filterTag').value = tag;
  const listed = tag ? mine.filter((i) => i.tags.includes(tag)) : mine;
  const mineOn = onlyMine && area === 'watch';
  const tagged = mineOn ? listed.filter(canWatch) : listed;
  $('backupHint').hidden = !needsBackup();

  const text = fold($('filterText').value.trim());
  $('tabs').replaceChildren(...Object.entries(names).map(([key, s]) =>
    el('button', { type: 'button', 'aria-pressed': String(key === tab && !text), onclick: () => { tab = key; $('filterText').value = ''; render(); $('tabs').querySelector('[aria-pressed=true]').focus(); } },
      s.label, el('span', { textContent: tagged.filter((i) => i.status === key).length }))));

  const type = $('filterType').value;
  const inTab = tagged.filter((i) => i.status === tab);
  // Quem procura pelo nome nem sempre lembra em que lista pôs: olha em todas, de vê e de lê.
  const pool = !text ? inTab : type || tag ? listed : items;
  const shown = pool.filter((i) => (!type || i.type === type) && fold(i.title).includes(text));
  // Nome exato primeiro, depois os que começam com o que foi digitado.
  const rank = (i) => { const t = fold(i.title); return !text || t === text ? 0 : t.startsWith(text) ? 1 : 2; };
  $('tools').hidden = !items.length;
  $('mineBtn').hidden = area === 'read';
  $('mineBtn').setAttribute('aria-pressed', String(mineOn));
  // O que o filtro escondeu nunca some calado.
  const out = mineOn && !text ? listed.filter((i) => i.status === tab && (!type || i.type === type) && !canWatch(i)) : [];
  const lost = out.filter((i) => !servicesOf(i).size).length;
  $('mineNote').hidden = !mineOn || Boolean(text);
  $('mineText').textContent = !out.length ? 'Só o que passa nos seus streamings.'
    : `Ficou de fora: ${[out.length - lost ? `${out.length - lost} em outro serviço` : '', lost ? `${lost} que o app num sabe onde passa` : ''].filter(Boolean).join(' e ')}.`;
  const active = [type, tag, mineOn].filter(Boolean).length;
  $('filtersBtn').textContent = active ? `Filtros (${active})` : 'Filtros';
  $('layoutBtn').textContent = covers ? 'Ver com detalhes' : 'Ver só as capas';
  $('list').classList.toggle('covers', covers);
  const count = text ? (shown.length ? `Achei ${shown.length} nas suas listas.` : 'Nada com esse nome nas suas listas.') : '';
  if ($('listCount').textContent !== count) $('listCount').textContent = count;
  const byTitle = (a, b) => a.title.localeCompare(b.title, 'pt-BR');
  const order = {
    recent: (a, b) => b.updated - a.updated,
    ready: (a, b) => canWatchNow(b) - canWatchNow(a) || b.updated - a.updated,
    title: byTitle,
    rating: (a, b) => b.rating - a.rating || byTitle(a, b),
  }[$('sort').value];
  shown.sort((a, b) => rank(a) - rank(b) || order(a, b));
  const listKey = [area, tab, type, tag, mineOn, $('sort').value].join('|');
  if (!text && ['recent', 'ready'].includes($('sort').value)) keepOrder(listOrder, listKey, shown);
  if (listShown.key !== listKey + text) listShown = { key: listKey + text, max: PAGE };
  const left = shown.length - listShown.max;

  if (shown.length) {
    $('list').replaceChildren(...shown.slice(0, listShown.max).map((i) => (covers ? coverCard : card)(i, Boolean(text))),
      ...(left > 0 ? [el('button', { type: 'button', className: 'more', textContent: `Mostrar mais (${left})`, onclick: () => {
        const next = shown[listShown.max].id;
        listShown.max += PAGE;
        render();
        [...$('list').querySelectorAll('.open-title')].find((b) => b.dataset.act === `title:${next}`)?.focus({ preventScroll: true });
      } })] : []));
  } else if (text) {
    $('list').replaceChildren(el('div', { className: 'empty' },
      el('h2', { textContent: 'Num achei esse trem não.' }),
      el('button', { type: 'button', className: 'primary', textContent: 'Procurar no catálogo', onclick: () => { const q = $('filterText').value.trim(); openAdd(); $('query').value = q; runSearch(); } }),
      el('button', { type: 'button', textContent: 'Limpar a procura', onclick: clearFilters })));
  } else if (inTab.length || tag || out.length) {
    $('list').replaceChildren(el('div', { className: 'empty' },
      el('h2', { textContent: 'Num achei esse trem não.' }),
      el('p', { textContent: `Nada em “${names[tab].label}” bate com o filtro.` }),
      el('button', { type: 'button', textContent: 'Limpar filtro', onclick: clearFilters })));
  } else if (!items.length) {
    const ios = !$('iosHint').hidden;
    $('list').replaceChildren(el('div', { className: 'empty' },
      el('h2', { textContent: 'Bora começar?' }),
      el('p', { textContent: 'Ponha o que cê tá veno ou leno. Num precisa de conta, e suas listas ficam só neste aparelho.' }),
      el('button', { type: 'button', className: 'primary', textContent: 'Procurar título', onclick: openAdd }),
      el('button', { type: 'button', textContent: 'Trazer de outro app', onclick: () => $('importBtn').click() }),
      installPrompt ? el('button', { type: 'button', textContent: 'Instalar o app', onclick: () => $('installBtn').click() }) : null,
      ios ? el('p', { className: 'hint', textContent: `${$('iosHint').textContent} Faça isso antes de pôr os títulos: o app instalado pode começar com a lista vazia.` }) : null));
  } else {
    $('list').replaceChildren(el('div', { className: 'empty' },
      el('h2', { textContent: names[tab].empty }),
      el('p', { textContent: names[tab].tip }),
      tab === 'watching' || tab === 'want' ? el('button', { type: 'button', className: 'primary', textContent: 'Procurar título', onclick: openAdd }) : null));
  }
}

let toastTimer;
let toastEnd = 0;
function toast(message, before, after = before) {
  const box = $('toast');
  clearTimeout(toastTimer);
  box.replaceChildren(el('span', { textContent: message }));
  if (before) {
    box.append(el('button', {
      type: 'button', textContent: 'Desfazer',
      onclick: () => { toastEnd = 0; restore(before, after); box.hidePopover(); },
    }));
  }
  // Fora da janela aberta o botão Desfazer ficaria sem clique.
  if (box.matches(':popover-open')) box.hidePopover();
  (topDialog() || document.body).append(box);
  box.showPopover();
  const time = before ? 12000 : 4500;
  toastEnd = Date.now() + time;
  const fade = () => {
    // Quem está com o dedo, o mouse ou o teclado no aviso ganha mais tempo.
    if (box.matches(':hover, :focus-within')) toastTimer = setTimeout(fade, 2000);
    else { toastEnd = 0; if (box.matches(':popover-open')) box.hidePopover(); }
  };
  toastTimer = setTimeout(fade, time);
}

// Fechar a janela não pode levar o “Desfazer” embora junto.
function keepToast(dialog) {
  const box = $('toast');
  if (box.parentElement !== dialog) return;
  const live = Date.now() < toastEnd;
  if (box.matches(':popover-open')) box.hidePopover();
  (topDialog() || document.body).append(box);
  if (live) box.showPopover();
}

/* ---------- Página do título ---------- */

let titleId = null;
let titleDraft = null; // o que ainda não está nas listas, aberto pela busca ou por um print
let part = 0;
const episodeCache = new Map(); // só na memória: cada abertura do app busca de novo

// Temporadas; em animes longos, blocos de 50 episódios.
function parts(i) {
  return i.seasons.flatMap((s) => {
    const label = oneRun(i) ? '' : `Temporada ${s.n}`;
    const named = /^(tvmaze|tmdb-tv):/.test(i.id);
    if (named || !s.count || s.count <= 100) return [{ s: s.n, from: 1, to: Infinity, label: label || 'Todos' }];
    return Array.from({ length: Math.ceil(s.count / 50) }, (_, k) => {
      const from = k * 50 + 1;
      const to = Math.min(s.count, from + 49);
      return { s: s.n, from, to, label: `${label ? `${label}, ` : ''}${from} a ${to}` };
    });
  });
}

async function openResult(result) {
  if (find(result.id)) return openTitle(result.id);
  titleDraft = { result, item: cleanItem({ ...result, status: 'want' }) };
  titleId = result.id;
  part = 0;
  showTitle();
  if (!needsDetails(result)) return;
  // Completa com temporadas, duração e onde assistir.
  try {
    const fresh = await fetchProgress(result.id);
    if (titleDraft?.result !== result) return;
    titleDraft.item = cleanItem({ ...result, ...fresh, poster: fresh.poster || result.poster, status: 'want' });
    if ($('titleDialog').open) render();
  } catch { /* fica com o que a busca trouxe */ }
}

function showTitle() {
  seenFold = null;
  delete $('episodes').dataset.reading; // número digitado e não marcado não fica de uma vez pra outra
  if (aboutCache.get(aboutId(titleId))?.retry) aboutCache.delete(aboutId(titleId));
  if (!$('titleDialog').open) $('titleDialog').showModal();
  $('titleDialog').scrollTop = 0;
  render();
}

function openTitle(id) {
  const i = find(id);
  if (!i) return;
  titleId = id;
  titleDraft = null;
  // Abre na parte onde está o próximo episódio.
  const next = nextUp(i);
  const all = parts(i);
  part = Math.max(0, all.findLastIndex((p) => p.s === next.s && p.from <= next.e));
  showTitle();
}

// Os três que a pessoa mais usa; os outros dois só aparecem quando o título já está neles.
function statusButtons(i, draft) {
  const keys = ['watching', 'want', 'done'];
  if (!draft && !keys.includes(i.status)) keys.push(i.status);
  return el('div', { className: 'status-row', role: 'group', 'aria-label': draft ? 'Pôr na lista' : 'Lista' }, ...keys.map((key) => {
    const on = !draft && i.status === key;
    return el('button', {
      type: 'button', textContent: statusOf(i, key).label, 'aria-pressed': String(on), disabled: busy.has(i.id), 'data-act': `status:${key}`,
      onclick: () => { if (draft) { addItem(titleDraft.result, key); render(); } else if (!on) setStatus(i.id, key); },
    });
  }));
}

function duration(min) {
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
}

function renderTitle() {
  const mine = find(titleId);
  const draft = !mine && titleDraft?.item.id === titleId;
  const i = mine || (draft && titleDraft.item);
  if (!i) return $('titleDialog').close();
  const t = i.single ? null : totals(i);
  const text = !draft ? progressText(i) : t ? `${i.seasons.length > 1 ? `${i.seasons.length} temporadas, ` : ''}${amount(i, t.total)}` : '';
  const about = aboutOf(i);
  $('titleName').textContent = i.title;
  $('titleBody').replaceChildren(...[
    el('div', { className: 'sheet' }, poster(i), el('div', { className: 'body' },
      el('p', { className: 'meta', textContent: [TYPES[i.type], i.year].filter(Boolean).join(', ') }),
      i.author ? el('p', { className: 'meta', textContent: i.author }) : null,
      isReading(i) && (t || i.volumes) ? el('p', { className: 'meta', textContent: [t ? amount(i, t.total) : '', i.volumes ? `${i.volumes} volume${i.volumes > 1 ? 's' : ''}` : ''].filter(Boolean).join(', ') }) : null,
      isReading(i) && fromCatalog(i) ? el('p', { className: 'meta', textContent: i.ended ? 'Obra terminada' : 'Ainda saino capítulo' }) : null,
      i.runtime ? el('p', { className: 'meta', textContent: i.single ? duration(i.runtime) : `Uns ${duration(i.runtime)} por episódio` }) : null,
      i.genres.length ? el('p', { className: 'meta', textContent: i.genres.map(genreName).join(', ') }) : null,
      i.where ? el('p', { className: 'meta', textContent: `${isReading(i) ? 'Onde lê' : 'Onde assistir'}: ${placesOf(i).length > 3 ? placesOf(i).join(', ') : i.where}` }) : null,
      i.tags.length ? el('p', { className: 'meta', textContent: `Nas listas: ${i.tags.join(', ')}` }) : null,
      i.rating ? el('p', { className: 'meta', textContent: `Nota ${i.rating}: ${RATINGS[i.rating]}` }) : null)),
    statusButtons(i, draft),
    text && !(draft && isReading(i)) ? el('p', { className: 'progress-text', textContent: text }) : null,
    t && !draft && i.status !== 'done' ? el('progress', { max: t.total, value: t.seen, 'aria-label': `${t.seen} de ${amount(i, t.total)}` }) : null,
    i.next && i.next.t > Date.now() ? el('p', { className: 'meta', textContent: `Próximo: ${epText(i, i.next.s, i.next.e)}, ${whenText(i.next)}` }) : null,
    draft ? null : el('div', { className: 'actions' },
      (i.status === 'watching' && !i.single && i.type !== 'livro') || i.status === 'done' ? mainAction(i) : null,
      el('button', { type: 'button', textContent: 'Editar', onclick: () => { $('titleDialog').close(); openEdit(i.id); } })),
    draft ? null : sequelButton(i),
    el('section', { id: 'synopsisBox' }, el('h3', { textContent: 'Sinopse' }),
      about.text ? el('p', { className: 'synopsis', lang: about.lang, textContent: about.text }) : el('p', { className: 'hint', role: 'status', textContent: about.status }),
      translateHint(about)),
    i.notes ? el('p', { className: 'meta', textContent: `Sua anotação: ${i.notes}` }) : null,
  ].filter(Boolean));
  // Na leitura, marcar a página vem antes da sinopse, que pode ser comprida.
  $('titleAfter').replaceChildren(...(isReading(i) && !draft ? [$('synopsisBox')] : []));
  if (draft) $('episodes').replaceChildren();
  else if (isReading(i)) renderReading(i);
  else renderEpisodes(i);
}

const numberInput = (name, value, props = {}) => el('input', { type: 'number', name, step: '1', inputMode: 'numeric', value: value === null ? '' : String(value), ...props });

function renderReading(i) {
  const box = $('episodes');
  const total = i.seasons[0].count;
  // Se nada mudou no título, deixa quieto: a pessoa pode estar digitando.
  const now = [i.id, i.ep, total, i.status].join('|');
  if (box.dataset.reading === now && box.querySelector('[name=readEp]')) return;
  box.dataset.reading = now;
  const book = i.type === 'livro';
  // O total do catálogo de mangá é certo; o do livro e o do posto na mão, não.
  const fixed = isCatalog(i);
  const ep = numberInput('readEp', i.ep, { min: '0', max: String(fixed && total !== null ? total : MAX_COUNT), required: true });
  const all = fixed ? null : numberInput('readTotal', total, { min: '1', max: String(MAX_COUNT), placeholder: 'Se souber' });
  const mark = () => {
    if (![ep, all].every((x) => !x || x.reportValidity())) return;
    if (all?.value && Number(ep.value) > Number(all.value)) {
      note.textContent = `Só tem ${amount(i, Number(all.value))}. Confira os números.`;
      return;
    }
    markRead(i.id, Number(ep.value), all ? int(all.value, 1, null) : undefined);
  };
  for (const x of [ep, all]) if (x) x.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); mark(); } };
  const jump = (n) => el('button', { type: 'button', textContent: n > 0 ? `+${n}` : `−${-n}`, 'aria-label': `${n > 0 ? 'Mais' : 'Menos'} ${amount(i, Math.abs(n))}`, onclick: () => {
    const top = all ? Number(all.value) || MAX_COUNT : Number(ep.max);
    ep.value = String(Math.max(0, Math.min(top, (Number(ep.value) || 0) + n)));
  } });
  const note = el('p', { className: 'hint', role: 'status', textContent: book ? 'O total muda de edição pra edição. Se o seu livro for diferente, é só trocar.'
    : `Os capítulos antes desse já ficam como lidos.${fixed && total === null ? ' O catálogo num informa quantos já saíram.' : ''}` });
  box.replaceChildren(
    el('h3', { textContent: 'Até onde cê leu' }),
    el('div', { className: 'reading' },
      el('label', { className: 'field' }, book ? 'Parei na página' : 'Último capítulo lido', ep),
      all ? el('label', { className: 'field' }, book ? 'Total de páginas' : 'Total de capítulos', all) : null,
      el('button', { type: 'button', className: 'primary', textContent: 'Marcar', onclick: mark, 'data-act': 'mark' })),
    el('div', { className: 'jumps', role: 'group', 'aria-label': 'Mudar o número' }, ...(book ? [-1, 1, 5, 10, 25] : [-1, 1, 2, 5, 10]).map(jump)),
    note);
}

function rateSelect(i, key, label) {
  const s = el('select', { className: 'rate', 'aria-label': label, 'data-act': `rate:${key}`, onchange: (e) => {
    const item = find(i.id);
    if (!item) return;
    const before = snapshot();
    const n = Number(e.target.value);
    if (n) item.epRatings[key] = n;
    else delete item.epRatings[key];
    item.updated = Date.now();
    commit(n ? `Nota ${n}: ${RATINGS[n]}` : 'Nota apagada', before);
  } }, ...RATINGS.map((text, n) => el('option', { value: String(n), textContent: n ? `${n} ${text}` : 'Nota' })));
  s.value = String(i.epRatings[key] || 0);
  return s;
}

// Quem tá no 40 não precisa passar por 39 pra chegar no próximo.
let seenFold = null;

function renderEpisodes(i) {
  const box = $('episodes');
  if (i.single) return box.replaceChildren();
  const all = parts(i);
  part = Math.min(part, all.length - 1);
  const p = all[part];
  const key = `${i.id}/${p.s}`;
  const cached = episodeCache.get(key);
  if (cached === undefined) {
    episodeCache.set(key, 'loading');
    fetchEpisodes(i.id, p.s)
      .then((list) => episodeCache.set(key, list?.length ? list : 'numbers'), () => episodeCache.set(key, 'failed'))
      .then(() => { if ($('titleDialog').open && titleId === i.id) render(); });
  }
  const loading = episodeCache.get(key) === 'loading';
  const count = i.seasons.find((s) => s.n === p.s)?.count ?? null;
  const now = Date.now();

  let list = Array.isArray(cached) ? cached : null;
  if (!list && !loading) {
    const last = Math.min(p.to, count ?? (p.s === i.season ? i.ep + 1 : 1));
    list = Array.from({ length: Math.max(0, last - p.from + 1) }, (_, k) => ({ e: p.from + k, name: '', t: null }));
  }

  const picker = all.length > 1 ? el('select', { 'aria-label': 'Temporada ou parte', 'data-act': 'part', onchange: (e) => {
    part = Number(e.target.value);
    // Se falhou antes, trocar de temporada é uma chance de tentar de novo.
    for (const [k, v] of episodeCache) if (v === 'failed') episodeCache.delete(k);
    render();
  } }, ...all.map((x, k) => el('option', { value: String(k), textContent: x.label }))) : null;
  if (picker) picker.value = String(part);

  const last = p.s === i.season ? i.ep : 0;
  const foldKey = `${key}/${p.from}`;
  if (seenFold?.key !== foldKey) seenFold = { key: foldKey, e: last - p.from >= 4 && last < Math.min(p.to, count ?? Infinity) ? last : 0 };
  seenFold.e = Math.min(seenFold.e, last);
  const folded = (list || []).filter((x) => x.e < seenFold.e).length;

  const rows = (list || []).filter((x) => x.e >= seenFold.e).map((x) => {
    const seen = p.s < i.season || (p.s === i.season && x.e <= i.ep);
    const aired = x.t !== null ? x.t <= now : count === null || x.e <= count;
    return el('li', {}, el('button', {
      type: 'button', 'aria-pressed': String(seen), disabled: !aired && !seen,
      'data-act': `ep:${p.s}:${x.e}`, onclick: () => markUntil(i.id, p.s, x.e),
    },
    el('span', { className: 'box', 'aria-hidden': 'true', textContent: seen ? '✓' : '' }),
    el('span', { className: 'ep-name' }, el('b', { textContent: `Ep. ${x.e}` }), x.name && !/^epis[oó]d(io|e) \d+$/i.test(x.name) ? ` ${x.name}` : ''),
    x.t !== null ? el('small', { textContent: fullDate(x.t) }) : ''),
    seen ? rateSelect(i, `${p.s}:${x.e}`, `Nota do episódio ${x.e}`) : null);
  });

  const status = loading ? 'Buscano os episódios…'
    : cached === 'failed' ? 'Num consegui buscar os nomes agora. Dá pra marcar pelo número.'
    : !rows.length ? 'Nenhum episódio saiu ainda.'
    : 'Toque em um episódio pra marcar até ele. Toque no último visto pra desmarcar.';
  box.replaceChildren(
    el('div', { className: 'ep-head' }, el('h3', { textContent: 'Episódios' }), picker),
    el('p', { className: 'hint', role: 'status', textContent: status }),
    ...(rows.length && (p.s < i.season || (p.s === i.season && i.ep > 0)) && i.type !== 'anime'
      ? [el('label', { className: 'row season-rate' }, `Nota da temporada ${p.s}`, rateSelect(i, String(p.s), `Nota da temporada ${p.s}`))] : []),
    folded ? el('button', { type: 'button', className: 'wide seen-more', textContent: `Mostrar os ${folded} já vistos`, 'data-act': 'vistos', onclick: () => { seenFold.e = 0; render(); $('episodes').querySelector('.eps button')?.focus({ preventScroll: true }); } }) : '',
    el('ul', { className: 'eps' }, ...rows));
}

// Cada temporada de anime é um título: terminou uma, já mostra a seguinte.
const sequelCache = new Map();
async function findSequel(i) {
  const list = await bangumi(`subjects/${i.id.split(':')[1]}/subjects`);
  const next = list.find((x) => x.relation === '续集' && x.type === 2);
  if (!next) return null;
  const [m, rows] = await Promise.all([bangumi(`subjects/${Number(next.id)}`), wikidataNames([], [next.id]).catch(() => [])]);
  return isAnime(m) ? animeResult(m, rows[0]) : null;
}
function sequelButton(i) {
  if (!i.id.startsWith('bangumi:') || i.type !== 'anime' || !(i.status === 'done' || atEnd(i))) return null;
  if (!sequelCache.has(i.id)) {
    sequelCache.set(i.id, null);
    findSequel(i).then((next) => {
      if (!next) return;
      sequelCache.set(i.id, next);
      if ($('titleDialog').open && titleId === i.id) render();
    }, () => sequelCache.delete(i.id));
  }
  const next = sequelCache.get(i.id);
  return next ? el('button', { type: 'button', className: 'wide', textContent: `Tem continuação: ${next.title}`, onclick: () => openResult(next), 'data-act': 'continua' }) : null;
}

/* ---------- Adicionar ---------- */

let found = [];
let searchRun = 0;
let searchTimer;
const addType = () => document.querySelector('[name=addType]:checked').value;

function openAdd() {
  // Abre já no tipo da área em que a pessoa está.
  const last = recall(`uaitch.tipo.${area}`);
  const type = ['serie', 'dorama', 'filme', 'anime', 'manga', 'manhwa', 'livro'].includes(last) && areaOf(last) === area ? last
    : areaOf(addType()) === area ? addType() : area === 'read' ? 'manga' : 'serie';
  document.querySelector(`[name=addType][value=${type}]`).checked = true;
  $('query').value = '';
  runSearch();
  if (!$('addDialog').open) $('addDialog').showModal();
  $('query').focus();
}

function queueSearch() {
  clearTimeout(searchTimer);
  searchRun++; // descarta respostas de buscas antigas
  searchTimer = setTimeout(runSearch, 400);
}

async function runSearch() {
  clearTimeout(searchTimer);
  const run = ++searchRun;
  const q = $('query').value.trim();
  const isbn = readIsbn(q);
  // Código de barras só pode ser livro: não faz a pessoa trocar o tipo.
  if (isbn) document.querySelector('[name=addType][value=livro]').checked = true;
  const type = addType();
  found = [];
  renderResults();
  $('addTitle').textContent = isReading(type) ? 'O que cê quer lê?' : 'O que cê quer vê?';
  $('tmdbHint').hidden = Boolean(tmdbKey) || isReading(type);
  $('printBtn').hidden = isReading(type) || Boolean(q);
  $('scanBtn').hidden = type !== 'livro' || !scanner;
  $('manualAdd').hidden = !q || Boolean(isbn);
  $('manualAdd').textContent = `Num achou? Pôr “${q}” na mão`;
  if (type === 'livro' && isbn === '') {
    $('searchStatus').textContent = 'Esse ISBN parece ter algum número trocado. Confira na contracapa.';
    return;
  }
  if (type === 'livro' && q.length === 2) {
    $('searchStatus').textContent = 'O catálogo de livros precisa de pelo menos 3 letras. Se o nome for curto, ponha o autor junto.';
    return;
  }
  if (type === 'dorama' && !q) {
    $('searchStatus').textContent = 'Digite o nome, ou comece por um destes:';
    const list = await popularDoramas();
    if (run !== searchRun) return;
    found = list;
    return renderResults();
  }
  if (q.length < 2) {
    $('searchStatus').textContent = type === 'livro' ? 'Digite o nome do livro ou o ISBN, o número do código de barras.' : type === 'filme' || (tmdbKey && type === 'serie') ? `Digite o nome ${type === 'filme' ? 'do filme' : 'da série'}.` : 'Digite o nome. Se num achar em português, tente o título original.';
    return;
  }
  $('searchStatus').textContent = 'Procurano…';
  try {
    const r = await (isbn ? searchIsbn(isbn) : search[type](q));
    if (run !== searchRun) return;
    found = r.filter((x) => x.title);
    // Nada: tenta uma vez sem o artigo ou sem a última palavra, que costuma ser onde tá o erro.
    const words = q.split(/\s+/);
    const looser = isbn || words.length < 2 ? '' : (/^(os?|as?|uns?|umas?|the|an)$/i.test(words[0]) ? words.slice(1) : words.slice(0, -1)).join(' ');
    if (!found.length && looser.length > 2) {
      const again = await search[type](looser);
      if (run !== searchRun) return;
      found = again.filter((x) => x.title);
      if (found.length) {
        $('searchStatus').textContent = `Com esse nome certinho num achei. O mais perto, procurano “${looser}”:`;
        return renderResults();
      }
    }
    $('searchStatus').textContent = found.length ? `Achei ${found.length} título${found.length > 1 ? 's' : ''}.` : isbn ? 'Num achei esse ISBN. Tente pelo nome do livro.' : 'Num achei nada. Tente o título original ou ponha na mão.';
    renderResults();
    if (!found.length && !isbn) {
      const others = Object.keys(AREAS[areaOf(type)].types).filter((t) => t !== type && Object.hasOwn(search, t));
      $('results').replaceChildren(el('div', { className: 'row' }, ...others.map((t) => el('button', { type: 'button', textContent: `Procurar em ${AREAS[areaOf(type)].types[t]}`, onclick: () => {
        document.querySelector(`[name=addType][value=${t}]`).checked = true;
        runSearch();
      } }))));
    }
  } catch (err) {
    if (run !== searchRun) return;
    $('searchStatus').textContent = err.status === 401 ? 'O TMDB num aceitou sua chave. Confira em Ajustes, “Catálogo em português”.' : 'O catálogo num respondeu. Confira a internet e tente de novo, ou ponha na mão.';
  }
}

const openFound = (r, have) => (have ? openTitle(have.id) : openResult(r));
const resultTitle = (r, have) => el('button', { type: 'button', className: 'open-title', textContent: r.title, onclick: () => openFound(r, have), 'data-act': `title:${r.id}` });
function resultPoster(r, have) {
  const box = poster(r);
  box.classList.add('opens');
  box.onclick = () => openFound(r, have);
  return box;
}

function renderResults() {
  $('results').replaceChildren(...found.map((r) => {
    const have = find(r.id) || (r.id.startsWith('tmdb-') && items.find((i) => i.type === r.type && i.year === r.year && fold(i.title) === fold(r.title)))
      || (r.type === 'livro' && r.author && items.find((i) => i.type === 'livro' && fold(i.title) === fold(r.title) && fold(i.author) === fold(r.author)));
    const add = (status) => el('button', {
      type: 'button', textContent: statusOf(r, status).label, 'aria-label': `Pôr ${r.title} em ${statusOf(r, status).label}`,
      disabled: busy.has(r.id), 'data-act': `add:${status}:${r.id}`,
      onclick: async () => {
        await addItem(r, status);
        [...$('results').querySelectorAll('[data-act]')].find((b) => b.dataset.act === `title:${r.id}`)?.focus({ preventScroll: true });
      },
    });
    return el('article', { className: 'result' },
      resultPoster(r, have),
      el('div', { className: 'body' },
        el('h3', {}, resultTitle(r, have)),
        el('p', { className: 'meta', textContent: [r.single && r.type === 'anime' ? 'Filme de anime' : TYPES[r.type], r.year, r.type === 'dorama' && isLatin(r.original || '') && squash(r.original) !== squash(r.title) ? r.original : ''].filter(Boolean).join(', ') }),
        isReading(r) ? el('p', { className: 'meta', textContent: [r.author, r.seasons?.[0].count ? amount(r, r.seasons[0].count) : ''].filter(Boolean).join(', ') }) : null,
        readyAbout(r) ? el('p', { className: 'about', textContent: r.about }) : null,
        have
          ? el('p', { className: 'progress-text', textContent: `Já tá em “${statusOf(have, have.status).label}”` })
          : el('div', { className: 'actions' }, add('want'), add('watching'), add('done'))));
  }));
}

async function addItem(result, status) {
  if (busy.has(result.id) || find(result.id)) return;
  busy.add(result.id);
  renderResults();
  let extra = {};
  let failed = false;
  if (needsDetails(result)) {
    try { extra = await fetchProgress(result.id); } catch { failed = true; }
  }
  busy.delete(result.id);
  // Pode ter chegado de outro aparelho enquanto o catálogo respondia.
  if (find(result.id)) return renderResults();
  const before = snapshot();
  const item = cleanItem({ ...result, ...extra, whereAuto: extra.where ?? result.where, status, updated: Date.now() });
  // Pode ter sido visto há anos: não entra no diário de hoje.
  if (status === 'done') finish(item, false);
  delete deleted[item.id];
  items.push(item);
  tab = status;
  setArea(areaOf(item));
  view = 'lists';
  commit(failed ? `${item.title} entrou, mas faltou parte dos dados` : `${item.title} foi pra “${statusOf(item, status).label}”`, before);
  renderResults();
  // Direto pra “Cabô” não entra no diário. Se acabou de ver, um toque resolve.
  if (status === 'done' && (item.single || item.type === 'livro')) {
    $('toast').querySelector('span')?.after(el('button', { type: 'button', textContent: item.single ? 'Vi hoje' : 'Li hoje', onclick: () => {
      const i = find(item.id);
      if (!i) return;
      const was = snapshot();
      note(i, 0, null, null, true);
      i.updated = Date.now();
      commit(`${i.title} tá no diário de hoje`, was);
    } }));
  }
}

/* ---------- Editar ---------- */

const form = $('editForm');
$('ratings').append(...RATINGS.map((text, n) =>
  el('label', {}, el('input', { type: 'radio', name: 'rating', value: String(n), 'aria-label': n ? `${n}, ${text}` : 'Sem nota' }), el('span', { textContent: n || '–' }))));

const showRating = () => { $('ratingText').textContent = RATINGS[form.rating.value] || 'Sem nota'; };
// Catálogos que mandam no total de episódios. Os de leitura ficam de fora: lá a pessoa corrige.
const isCatalog = (i) => /^(tvmaze|tmdb-tv|tmdb-movie):/.test(i.id) || (i.id.startsWith('bangumi:') && !isReading(i));
const fromCatalog = (i) => isCatalog(i) || i.id.startsWith('bangumi:');
// A busca traz só o básico desses; o resto vem ao abrir ou pôr na lista.
const needsDetails = (r) => isCatalog(r);

const eps = (n) => `${n} episódio${n === 1 ? '' : 's'}`;
const seasonName = (n) => (n === 0 ? 'Especiais' : `Temporada ${n}`);

function setControl(field, control) {
  $(field).querySelector('input, select').replaceWith(control);
}

// Com o total conhecido a pessoa escolhe na lista; sem ele, digita o número.
function showEpisodePicker(i, season, value) {
  const count = isCatalog(i) ? i.seasons.find((s) => s.n === season)?.count ?? null : null;
  if (count === null) {
    setControl('epField', el('input', { type: 'number', name: 'ep', min: '0', step: '1', required: true, value: String(value), oninput: progressPicked }));
    return;
  }
  const last = Math.max(count, value);
  const option = (e) => el('option', { value: String(e), textContent: e === count ? `${unitOf(i).short} ${e} (o último${i.ended ? '' : ' até agora'})` : `${unitOf(i).short} ${e}` });
  const range = (from, to) => Array.from({ length: to - from + 1 }, (_, k) => option(from + k));
  const groups = [];
  if (last <= 60) groups.push(...range(1, last));
  else for (let from = 1; from <= last; from += 50) {
    const to = Math.min(last, from + 49);
    groups.push(el('optgroup', { label: `Do ${from} ao ${to}` }, ...range(from, to)));
  }
  const pick = el('select', { name: 'ep', required: true, onchange: progressPicked },
    el('option', { value: '0', textContent: 'Nenhum ainda' }), ...groups);
  pick.value = String(value);
  setControl('epField', pick);
}

function showSeasonPicker(i) {
  const pickSeason = () => {
    const n = Number(form.season.value);
    if (form.season.value !== '') showEpisodePicker(i, n, n === i.season ? i.ep : 0);
    progressPicked();
  };
  if (!isCatalog(i)) {
    // No título posto na mão, a pessoa é que sabe as temporadas.
    setControl('seasonField', el('input', { type: 'number', name: 'season', min: String(Math.min(1, i.seasons[0].n)), max: String(MAX_SEASONS), step: '1', required: true, value: String(i.season),
      oninput: () => { form.total.value = i.seasons.find((s) => s.n === Number(form.season.value))?.count ?? ''; } }));
    return;
  }
  const known = i.seasons.some((s) => s.n === i.season) ? i.seasons : [...i.seasons, { n: i.season, count: null }].sort((a, b) => a.n - b.n);
  const pick = el('select', { name: 'season', required: true, oninput: pickSeason }, ...known.map((s) => el('option', {
    value: String(s.n), disabled: s.count === 0 && s.n !== i.season,
    textContent: `${seasonName(s.n)}${s.count === null ? '' : s.count ? ` (${eps(s.count)})` : ' (num saiu ainda)'}`,
  })));
  pick.value = String(i.season);
  setControl('seasonField', pick);
}

// Como o título fica se salvar o que está escolhido agora.
function pickedProgress() {
  const i = find(editingId);
  if (!i || i.single || !form.ep.value) return null;
  if (isReading(i)) {
    const count = isCatalog(i) ? i.seasons[0].count : int(form.total.value, 1, null);
    return { ...i, ended: i.type === 'livro' || (isCatalog(i) ? i.ended : count !== null), seasons: [{ n: i.season, count }], ep: Number(form.ep.value) };
  }
  if (!isCatalog(i) || !form.season.value) return null;
  return { ...i, season: Number(form.season.value), ep: Number(form.ep.value) };
}

function showProgressHint() {
  const x = pickedProgress();
  $('progressHint').hidden = !x;
  if (!x) return;
  const t = totals(x);
  if (isReading(x)) {
    const u = unitOf(x);
    $('progressHint').textContent = `${t ? `No total: ${amount(x, t.total)}. ` : ''}${x.ep ? `Vai ficar como lid${u.the}: até ${u.the} ${u.one} ${x.ep}${t ? ` (${t.seen} de ${t.total})` : ''}.` : 'Nada marcado como lido.'}`;
    return;
  }
  const many = x.seasons.filter((s) => s.count !== 0);
  const size = [many.length > 1 ? `${many.length} temporadas` : '', t ? eps(t.total) : ''].filter(Boolean).join(', ');
  const before = many.filter((s) => s.n < x.season);
  const seen = [
    before.length ? `${before.length > 1 ? `as ${before.length} temporadas anteriores inteiras` : `a ${seasonName(before[0].n).toLowerCase()} inteira`}` : '',
    x.ep ? (x.ep === 1 ? 'o episódio 1' : `os episódios 1 a ${x.ep}`) + (many.length > 1 ? ` da ${seasonName(x.season).toLowerCase()}` : '') : '',
  ].filter(Boolean).join(' e ');
  $('progressHint').textContent = `${size ? `No total: ${size}. ` : ''}${seen ? `Vai ficar como visto: ${seen}${t ? ` (${t.seen} de ${t.total})` : ''}.` : 'Nada marcado como visto.'}`;
}

// Escolher até onde viu já ajeita a lista. “Dei um tempo” e “Larguei mão” ficam como estão.
function progressPicked() {
  showProgressHint();
  const x = pickedProgress();
  if (!x || ['paused', 'dropped'].includes(form.status.value)) return;
  const i = find(editingId);
  const started = x.ep > 0 || x.season !== x.seasons[0].n;
  if (atEnd(x)) form.status.value = x.ended || i.status === 'done' ? 'done' : 'watching';
  else form.status.value = started || i.status !== 'want' ? 'watching' : 'want';
}

// “Cabô” quer dizer tudo visto: os campos acompanham.
function statusPicked() {
  const i = find(editingId);
  if (i && isReading(i) && !isCatalog(i)) {
    if (form.status.value === 'done' && form.total.value) form.ep.value = form.total.value;
    return showProgressHint();
  }
  const last = i?.seasons.findLast((s) => s.count);
  if (form.status.value !== 'done' || !last || i.single || !isCatalog(i)) return;
  form.season.value = String(last.n);
  showEpisodePicker(i, last.n, last.count);
  showProgressHint();
}

function openEdit(id) {
  const i = find(id);
  if (!i) return;
  editingId = id;
  $('editTitle').textContent = i.title;
  $('editAbout').textContent = readyAbout(i);
  $('editAbout').hidden = !readyAbout(i);
  $('editStatus').replaceChildren(...Object.keys(STATUS).map((value) => el('option', { value, textContent: statusOf(i, value).label })));
  form.status.value = i.status;
  const book = i.type === 'livro';
  $('epLabel').textContent = book ? 'Parei na página' : isReading(i) ? 'Último capítulo lido' : 'Último episódio visto';
  $('totalLabel').textContent = book ? 'Total de páginas' : isReading(i) ? 'Total de capítulos' : 'Episódios na temporada';
  $('whereLabel').textContent = isReading(i) ? 'Onde lê' : 'Onde assistir';
  form.where.placeholder = isReading(i) ? 'Estante, Kindle, biblioteca…' : 'Netflix, TV, DVD do primo…';
  $('editNumbers').hidden = i.single;
  $('editNumbers').classList.toggle('picks', isCatalog(i));
  showSeasonPicker(i);
  showEpisodePicker(i, i.season, i.ep);
  $('seasonField').hidden = isReading(i) || (i.type === 'anime' && isCatalog(i));
  $('totalField').hidden = isCatalog(i);
  form.total.value = currentSeason(i)?.count ?? '';
  form.total.oninput = isReading(i) ? () => {
    // Livro terminado continua terminado: só acertou o total.
    if (form.status.value !== 'done') return progressPicked();
    if (form.total.value) form.ep.value = form.total.value;
    showProgressHint();
  } : null;
  $('editNumbers').querySelectorAll('input, select').forEach((n) => { n.disabled = i.single; });
  form.rating.value = String(i.rating);
  form.notes.value = i.notes;
  form.where.value = i.where;
  $('againLabel').textContent = `Quantas vezes já tinha ${isReading(i) ? 'lido' : 'visto'} antes`;
  form.again.value = i.rewatches || '';
  form.newTag.value = '';
  $('tagBoxes').replaceChildren(...allTags().map((t) => el('label', {}, el('input', { type: 'checkbox', name: 'tag', value: t, checked: i.tags.includes(t) }), t)));
  showRating();
  showProgressHint();
  formStart = formNow();
  $('editDialog').showModal();
  $('editDialog').scrollTop = 0;
}

// Como o formulário estava ao abrir. Só o que a pessoa mudou é gravado: enquanto ele está aberto,
// pode chegar um episódio marcado em outro aparelho.
let formStart = {};
const formNow = () => ({
  status: form.status.value, place: `${form.season.value}|${form.ep.value}|${form.total.value}`,
  again: form.again.value, rating: form.rating.value, notes: form.notes.value.trim(), where: form.where.value.trim(),
  tags: JSON.stringify([...$('tagBoxes').querySelectorAll('input:checked')].map((b) => b.value)), newTag: form.newTag.value.trim(),
});
const editDirty = () => JSON.stringify(formNow()) !== JSON.stringify(formStart);
const leaveEdit = () => !editDirty() || confirm('Cê mudou alguma coisa e num salvou. Fechar assim mesmo?');

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const i = find(editingId);
  if (!i) return $('editDialog').close();
  const before = snapshot();
  const wasDone = i.status === 'done';
  const now = formNow();
  const changed = (key) => now[key] !== formStart[key];
  const seen = seenCount(i);
  const from = [i.season, i.ep];
  const hadNew = hasNew(i);
  if (!i.single && changed('place')) {
    i.season = int(form.season.value, 0, i.season);
    i.ep = int(form.ep.value, 0, i.ep);
    if (!isCatalog(i)) {
      const count = int(form.total.value, 1, null);
      const s = currentSeason(i);
      if (s) s.count = count;
      else i.seasons.push({ n: i.season, count });
      i.seasons.sort((a, b) => a.n - b.n);
      if (count !== null) i.ep = Math.min(i.ep, count);
      i.ended = i.type === 'livro' || ((i.type === 'anime' || isReading(i)) && count !== null);
    }
  }
  if (changed('rating')) i.rating = Number(now.rating);
  if (changed('notes')) i.notes = now.notes;
  if (changed('where')) i.where = now.where;
  const chosen = [...$('tagBoxes').querySelectorAll('input:checked')].map((b) => b.value);
  const fresh = form.newTag.value.trim();
  if (fresh) chosen.push(allTags().find((t) => fold(t) === fold(fresh)) || fresh);
  if (changed('tags') || fresh) i.tags = [...new Set(chosen)];
  if (changed('status')) {
    if (now.status === 'done' && !wasDone) finish(i, true, seen);
    else {
      i.status = now.status;
      if (wasDone) unfinish(i);
    }
  }
  if (changed('again')) i.rewatches = int(now.again, 0, 0, 999);
  // Andar pra frente por aqui também entra no diário.
  if (changed('place') && !i.single && (i.status !== 'done' || hadNew)) {
    if (i.ep && isAhead(i, ...from)) note(i, seen, i.season, i.ep);
    else if (!isAhead(i, ...from)) rewind(i, seen);
  }
  i.updated = Date.now();
  $('editDialog').close();
  commit(`${i.title} tá salvo`, before);
});

$('deleteBtn').onclick = () => {
  const i = find(editingId);
  if (!i) return;
  const before = snapshot();
  items = items.filter((x) => x.id !== i.id);
  deleted[i.id] = Date.now();
  $('editDialog').close();
  commit(`${i.title} saiu da lista`, before);
};

/* ---------- Cópia de segurança ---------- */

const BACKUP_KEY = 'uaitch.copia';
const DAY = 864e5;

function needsBackup() {
  if (items.length < 3 || sync?.token) return false;
  const last = Number(recall(BACKUP_KEY));
  if (!last) { remember(BACKUP_KEY, Date.now()); return false; }
  return Date.now() - last > 14 * DAY && items.some((i) => i.updated > last);
}

async function deliverFile(file) {
  // No celular, o menu Compartilhar é mais confiável que o download.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (err) {
      if (err.name === 'AbortError') return false;
    }
  }
  const url = URL.createObjectURL(file);
  el('a', { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function backup() {
  const name = `uaitch-${new Date().toISOString().slice(0, 10)}.json`;
  const sent = await deliverFile(new File([JSON.stringify({ version: 1, items, goals }, null, 2)], name, { type: 'application/json' }));
  if (sent === false) return;
  remember(BACKUP_KEY, Date.now());
  render();
  if (!sent) toast('Cópia nos Downloads. Mande ela pro Drive ou pro seu e-mail: se ficar só aqui e o aparelho quebrar, vai junto.');
}

/* Cópias automáticas: uma por dia de uso e uma antes de trazer listas. Ficam no aparelho e servem pra voltar atrás de um engano. */
const COPIES = 'copias-uaitch';
const COPIES_KEPT = 8;
async function copyTimes() {
  if (!('caches' in window)) return [];
  const box = await caches.open(COPIES);
  return (await box.keys()).map((r) => Number(/copia-(\d+)$/.exec(r.url)?.[1])).filter(Boolean).sort((a, b) => b - a);
}
async function keepCopy(why = '') {
  if (!items.length || !('caches' in window)) return;
  const t = Date.now();
  const body = JSON.stringify({ t, why, items });
  try {
    const times = await copyTimes();
    if (!why && times.some((x) => dayStart(x) === dayStart(t))) return;
    const box = await caches.open(COPIES);
    await box.put(`./copia-${t}`, new Response(body));
    await Promise.all(times.slice(COPIES_KEPT - 1).map((x) => box.delete(`./copia-${x}`)));
  } catch { /* sem espaço: fica sem a cópia do dia */ }
}
async function openCopies() {
  const list = [];
  try {
    const box = await caches.open(COPIES);
    for (const t of await copyTimes()) {
      const data = await (await box.match(`./copia-${t}`)).json();
      list.push({ t, why: String(plain(data.why)), items: data.items.map(cleanItem).filter(Boolean) });
    }
  } catch { /* mostra o que deu pra ler */ }
  $('copiesList').replaceChildren(...list.map((c) => el('div', { className: 'copy' },
    el('p', {}, el('strong', { textContent: `${fullDate(c.t)}, ${clock(c.t)}` }), el('small', { className: 'meta', textContent: `${c.items.length} título${c.items.length > 1 ? 's' : ''}${c.why ? `, ${c.why}` : ''}` })),
    el('button', { type: 'button', textContent: 'Voltar pra essa', 'aria-label': `Voltar pra cópia de ${fullDate(c.t)}, ${clock(c.t)}`, onclick: () => {
      const now = snapshot();
      $('copiesDialog').close();
      $('settingsDialog').close();
      restore(JSON.stringify(c.items), now);
      toast(`Listas de volta como tavam em ${fullDate(c.t)}`, now, snapshot());
    } }))));
  $('copiesEmpty').hidden = list.length > 0;
  $('copiesDialog').showModal();
}
$('copiesBtn').onclick = openCopies;
$('exportBtn').onclick = backup;
$('backupNow').onclick = backup;
$('backupLater').onclick = () => { remember(BACKUP_KEY, Date.now() - 11 * DAY); render(); };
/* ---------- Chave do TMDB ---------- */

const linkable = () => items.filter((i) => /^(tvmaze|wikipedia):/.test(i.id));

function showTmdb() {
  $('tmdbHint').hidden = Boolean(tmdbKey);
  $('tmdbCredits').hidden = !tmdbKey && !items.some((i) => i.id.startsWith('tmdb-'));
  $('tmdbRemove').hidden = !tmdbKey;
  $('tmdbSave').textContent = tmdbKey ? 'Trocar a chave' : 'Ligar';
  const n = linkable().length;
  $('linkBtn').hidden = !tmdbKey || !n;
  $('linkBtn').textContent = `Passar ${n} título${n > 1 ? 's' : ''} da lista pro português`;
}

function openTmdb() {
  $('addDialog').close();
  $('tmdbForm').key.value = '';
  $('tmdbStatus').textContent = tmdbKey ? 'O catálogo em português tá ligado.' : '';
  showTmdb();
  $('tmdbDialog').showModal();
}

$('tmdbForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const status = $('tmdbStatus');
  const key = $('tmdbForm').key.value.trim().replace(/^Bearer\s+/i, '');
  if (!key) { status.textContent = 'Cole a chave primeiro.'; return; }
  $('tmdbSave').disabled = true;
  status.textContent = 'Conferino a chave…';
  try {
    await tmdb('authentication', {}, key);
    localStorage.setItem(TMDB_KEY, key);
    tmdbKey = key;
    $('tmdbForm').key.value = '';
    status.textContent = 'Deu certo! O catálogo em português tá ligado.';
  } catch (err) {
    status.textContent = err.status === 401 ? 'O TMDB num aceitou essa chave. Confira se copiou inteira.' : 'Num consegui falar com o TMDB. Confira a internet e tente de novo.';
  }
  $('tmdbSave').disabled = false;
  showTmdb();
});

$('tmdbRemove').onclick = () => {
  localStorage.removeItem(TMDB_KEY);
  tmdbKey = '';
  $('tmdbStatus').textContent = 'Chave removida deste aparelho. Suas listas continuam aqui.';
  showTmdb();
};

// Acha o mesmo título no TMDB. Na dúvida, devolve null e o item fica como está.
async function findOnTmdb(i) {
  const [source, ref] = i.id.split(':');
  if (source === 'tvmaze') {
    const show = await getJSON(`https://api.tvmaze.com/shows/${ref}`);
    for (const [type, value] of [['imdb_id', show.externals?.imdb], ['tvdb_id', show.externals?.thetvdb]]) {
      if (!value) continue;
      const hit = (await tmdb(`find/${value}`, { external_source: type })).tv_results?.[0];
      if (hit) return { id: `tmdb-tv:${hit.id}`, channel: show.webChannel?.name || show.network?.name || '' };
    }
    return null;
  }
  const { results } = await tmdb('search/movie', { query: i.title });
  const hit = results.find((r) => Math.abs(Number(r.release_date?.slice(0, 4)) - i.year) <= 1
    && [r.title, r.original_title].some((t) => fold(t || '') === fold(i.title)));
  return hit && i.year ? { id: `tmdb-movie:${hit.id}`, channel: '' } : null;
}

$('linkBtn').onclick = async () => {
  const todo = linkable().map((i) => i.id);
  const before = snapshot();
  let moved = 0;
  $('linkBtn').disabled = true;
  for (const [k, id] of todo.entries()) {
    $('tmdbStatus').textContent = `Passano ${k + 1} de ${todo.length}…`;
    try {
      const old = find(id);
      const target = old && await findOnTmdb(old);
      if (!target || find(target.id)) continue;
      const fresh = await fetchProgress(target.id);
      const i = find(id);
      if (!i) continue;
      // Se a divisão de temporadas for outra, mudar bagunçaria o episódio marcado.
      const season = i.single || fresh.seasons.find((s) => s.n === i.season);
      if (!season || (!i.single && season.count !== null && i.ep > season.count)) continue;
      if (i.where === target.channel) i.whereAuto = i.where;
      applyFresh(i, fresh);
      deleted[id] = Date.now();
      delete deleted[target.id];
      i.id = target.id;
      i.updated = Date.now();
      moved++;
    } catch { /* fica no catálogo antigo */ }
    await new Promise((r) => setTimeout(r, id.startsWith('tvmaze:') ? 500 : 100));
  }
  $('linkBtn').disabled = false;
  const left = todo.length - moved;
  $('tmdbStatus').textContent = left ? `Num achei com certeza no TMDB: ${left}. Esses continuam do jeito que tavam.` : '';
  showTmdb();
  if (moved) commit(`Títulos passados pro português: ${moved}`, before);
};

/* ---------- Eventos ---------- */

document.querySelectorAll('[data-tmdb]').forEach((b) => { b.onclick = openTmdb; });
showTmdb();

$('openAdd').onclick = openAdd;
$('query').oninput = queueSearch;
// Pra pôr vários seguidos: tocar no campo já deixa o nome antigo pronto pra ser trocado.
$('query').onfocus = () => $('query').select();
document.querySelectorAll('[name=addType]').forEach((r) => { r.onchange = () => { remember(`uaitch.tipo.${areaOf(r.value)}`, r.value); runSearch(); }; });
$('scanBtn').onclick = () => $('scanFile').click();
$('scanFile').onchange = () => { const [file] = $('scanFile').files; $('scanFile').value = ''; if (file) scanBook(file); };
$('openSettings').onclick = () => $('settingsDialog').showModal();
$('filtersBtn').onclick = () => {
  const open = $('tools').classList.toggle('open');
  $('filtersBtn').setAttribute('aria-expanded', String(open));
};
$('layoutBtn').onclick = () => { covers = !covers; remember('uaitch.capas', covers ? '1' : ''); render(); };
$('manualAdd').onclick = () => {
  const title = $('query').value.trim();
  if (!title) return;
  const type = addType();
  const id = `manual:${crypto.randomUUID()}`;
  $('addDialog').close();
  addItem({ id, type, title, ended: type === 'filme' || type === 'livro' }, 'want');
  if (type !== 'filme') openEdit(id);
};
form.status.onchange = statusPicked;
$('ratings').onchange = showRating;
['filterText', 'filterType', 'filterTag'].forEach((id) => { $(id).oninput = render; });
$('sort').oninput = () => { remember('uaitch.ordem', $('sort').value); render(); };
if ([...$('sort').options].some((o) => o.value === recall('uaitch.ordem'))) $('sort').value = recall('uaitch.ordem');
$('dayForm').addEventListener('submit', (e) => { e.preventDefault(); moveDay($('dayDate').value); });
$('dayToday').onclick = () => moveDay(dayInput(Date.now()));
$('dayBefore').onclick = () => moveDay(dayInput(dayStart(Date.now()) - 36e5));
document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => { const d = b.closest('dialog'); if (d !== $('editDialog') || leaveEdit()) d.close(); }; });
$('editDialog').addEventListener('cancel', (e) => { if (!leaveEdit()) e.preventDefault(); });
document.querySelectorAll('dialog').forEach((d) => d.addEventListener('close', () => keepToast(d)));
// A lista foi refeita com a janela aberta: devolve o foco pro título de onde a pessoa saiu.
$('titleDialog').addEventListener('close', () => {
  const now = document.activeElement;
  if (now && now !== document.body && !$('titleDialog').contains(now)) return;
  [...(topDialog() || document).querySelectorAll('[data-act]')].find((b) => b.dataset.act === `title:${titleId}`)?.focus({ preventScroll: true });
});
window.addEventListener('storage', (e) => {
  if (e.key === KEY) { items = load(); render(); }
  if (e.key === MINE_KEY) { myServices = readServices(); onlyMine &&= myServices.size > 0; render(); }
});

/* ---------- Instalação ---------- */

let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  $('installBtn').hidden = false;
  if (!items.length) render();
});
$('installBtn').onclick = () => {
  installPrompt?.prompt();
  installPrompt = null;
  $('installBtn').hidden = true;
};
window.addEventListener('appinstalled', () => {
  $('installBtn').hidden = true;
  toast('Uaitch instalado. Bão demais, sô!');
});
$('iosHint').hidden = !/iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.standalone === true || Boolean(iphoneApp);

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  let hadOne = Boolean(navigator.serviceWorker.controller);
  let newer = false;
  navigator.serviceWorker.register('sw.js').catch(() => { /* sem isso o app só perde o uso offline */ });
  // O app abre na hora com o que tá guardado. Chegou versão nova, troca quando a pessoa sair da tela.
  navigator.serviceWorker.addEventListener('controllerchange', () => { newer = hadOne; hadOne = true; });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => {});
    else if (newer && !topDialog() && !$('filterText').value && !pageDrafts.size && !busy.size) location.reload();
  });
}

// Atalhos de quem segura o dedo no ícone do app.
function openShortcut() {
  const go = new URLSearchParams(location.search).get('ir');
  if (!go) return;
  history.replaceState(null, '', location.pathname);
  if (go === 'vem') { view = 'soon'; render(); }
  if (go === 'novo') openAdd();
}

// Chamado no fim do sync.js, quando os outros arquivos já carregaram.
let started = false;
async function startApp() {
  started = true;
  // Dentro da página de outra pessoa, um clique poderia ser enganado: só oferece abrir o app de verdade.
  if (window.top !== window) {
    document.body.replaceChildren(el('a', { href: location.href, target: '_blank', rel: 'noopener', textContent: 'Abrir o Uaitch' }));
    return;
  }
  // Pede ao navegador para não apagar as listas quando faltar espaço.
  if (items.length) navigator.storage?.persist?.().catch(() => {});
  looseOrder();
  render();
  openShortcut();
  keepCopy();
  await syncNow();
  await refreshAll();
  pokeNotices();
}
// Instalado, o app fica aberto por dias: confere de novo quando a pessoa volta.
document.addEventListener('visibilitychange', () => { if (!document.hidden && started) startApp(); });
