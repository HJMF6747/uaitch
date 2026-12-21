'use strict';

const KEY = 'uaitch.v1';
const STATUS = {
  watching: { label: 'Tô veno', empty: 'Uai, cê num tá veno nada?', tip: 'Ponha um trem bão na lista e comece hoje.' },
  want: { label: 'Vô vê', empty: 'Uai, tem nada aqui não, sô!', tip: 'Guarde aqui o que cê quer assistir depois.' },
  done: { label: 'Cabô', empty: 'Cabô nada ainda.', tip: 'O que cê terminar aparece aqui.' },
  dropped: { label: 'Larguei mão', empty: 'Cê num largou mão de nada.', tip: 'Se um trem ficar ruim, pode deixar aqui sem dó.' },
};
const TYPES = { serie: 'Série', filme: 'Filme', anime: 'Anime' };
const RATINGS = ['', 'Ruim que dói', 'Meia-boca', 'Dá pro gasto', 'Bão', 'Trem bão demais da conta'];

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

/* ---------- Dados ---------- */

const int = (v, min, fallback) => {
  const n = Number(v);
  return v !== null && v !== '' && Number.isInteger(n) && n >= min ? n : fallback;
};

// Usado tanto ao abrir quanto ao importar: nunca confia no formato do arquivo.
function cleanItem(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.title !== 'string' || !raw.title.trim()) return null;
  if (!Object.hasOwn(TYPES, raw.type)) return null;
  let seasons = (Array.isArray(raw.seasons) ? raw.seasons : [])
    .map((s) => ({ n: int(s?.n, 0, null), count: int(s?.count, 0, null) }))
    .filter((s) => s.n !== null);
  if (!seasons.length) seasons = [{ n: 1, count: null }];
  return {
    id: String(raw.id || crypto.randomUUID()),
    title: raw.title.trim().slice(0, 300),
    type: raw.type,
    single: raw.type === 'filme' || raw.single === true,
    year: int(raw.year, 1800, null),
    poster: /^https:\/\//.test(raw.poster) ? raw.poster : '',
    status: Object.hasOwn(STATUS, raw.status) ? raw.status : 'want',
    seasons,
    ended: raw.ended === true,
    season: int(raw.season, 0, seasons[0].n),
    ep: int(raw.ep, 0, 0),
    rating: Math.min(5, int(raw.rating, 0, 0)),
    notes: String(raw.notes || '').slice(0, 2000),
    updated: Number(raw.updated) || Date.now(),
    synced: Number(raw.synced) || 0,
  };
}

function load() {
  try {
    const data = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(data?.items) ? data.items.map(cleanItem).filter(Boolean) : [];
  } catch {
    return [];
  }
}

let items = load();
let tab = 'watching';
let editingId = null;
const busy = new Set();

const find = (id) => items.find((i) => i.id === id);

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ version: 1, items }));
    return true;
  } catch {
    toast('Num deu pra salvar: o navegador tá sem espaço ou bloqueou os dados.');
    return false;
  }
}

function commit(message, before) {
  const ok = save();
  render();
  if (ok) toast(message, before);
}

const snapshot = () => JSON.stringify(items);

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

function progressText(i) {
  if (i.single) return '';
  if (i.status === 'done') {
    const t = totals(i);
    return t ? `${t.total} episódios` : '';
  }
  if (!i.ep && i.season === i.seasons[0].n) return 'Num começou ainda';
  const s = currentSeason(i);
  const ep = `Ep. ${i.ep}${s?.count ? ` de ${s.count}` : ''}`;
  return i.type === 'anime' && i.seasons.length === 1 ? ep : `Temp. ${i.season}, ${ep.toLowerCase()}`;
}

function finish(i) {
  i.status = 'done';
  const last = i.seasons.findLast((s) => s.count);
  if (last && !i.single) {
    i.season = last.n;
    i.ep = last.count;
  }
}

async function advance(id) {
  if (busy.has(id)) return;
  let i = find(id);
  if (!i) return;

  // Obra em lançamento: confere se saiu episódio novo antes de dizer que cabô.
  const stale = Date.now() - i.synced > 36e5;
  if (!i.ended && stale && (atEnd(i) || currentSeason(i)?.count === null) && /^(tvmaze|anilist):/.test(id)) {
    busy.add(id);
    render();
    let fresh = null;
    try { fresh = await fetchProgress(id); } catch { /* segue com o que já tem */ }
    busy.delete(id);
    i = find(id);
    if (!i) return;
    if (fresh) Object.assign(i, fresh);
  }

  const before = snapshot();
  if (atEnd(i) && !i.ended) {
    save();
    render();
    toast(isCatalog(i) ? 'Cê tá em dia, uai! Num saiu episódio novo ainda.' : 'Cabô a temporada! Pra seguir, mude a temporada em Editar.');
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
  }
  i.status = 'watching';
  i.updated = Date.now();
  if (atEnd(i) && i.ended) {
    finish(i);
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
  else i.status = status;
  i.updated = Date.now();
  commit(`${i.title} foi pra “${STATUS[status].label}”`, before);
}

/* ---------- Catálogos ---------- */

async function getJSON(url, options) {
  const r = await fetch(url, { signal: AbortSignal.timeout(12000), ...options });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

const ANIME_FIELDS = 'id title{romaji english} episodes status format startDate{year} coverImage{large} nextAiringEpisode{episode}';

async function anilist(query, variables) {
  const r = await getJSON('https://graphql.anilist.co', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  return r.data;
}

function animeProgress(m) {
  const ended = m.status === 'FINISHED' || m.status === 'CANCELLED';
  let count = m.episodes ?? null;
  if (m.nextAiringEpisode) count = m.nextAiringEpisode.episode - 1;
  else if (m.status === 'NOT_YET_RELEASED') count = 0;
  return { seasons: [{ n: 1, count }], ended, synced: Date.now() };
}

// Conta só os episódios que já foram ao ar.
async function fetchProgress(id) {
  const [source, ref] = id.split(':');
  if (source === 'anilist') {
    const d = await anilist(`query($id:Int){Media(id:$id){${ANIME_FIELDS}}}`, { id: Number(ref) });
    return animeProgress(d.Media);
  }
  if (source !== 'tvmaze') return {};
  const show = await getJSON(`https://api.tvmaze.com/shows/${ref}?embed=episodes`);
  const ended = show.status === 'Ended';
  const now = Date.now();
  const bySeason = new Map();
  for (const e of show._embedded?.episodes || []) {
    const aired = e.airstamp ? Date.parse(e.airstamp) <= now : ended;
    if (aired && e.number) bySeason.set(e.season, Math.max(bySeason.get(e.season) || 0, e.number));
  }
  const seasons = [...bySeason].sort((a, b) => a[0] - b[0]).map(([n, count]) => ({ n, count }));
  if (!seasons.length) seasons.push({ n: 1, count: ended ? null : 0 });
  return { seasons, ended, synced: now };
}

const search = {
  async serie(q) {
    const r = await getJSON(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(q)}`);
    return r.map(({ show: s }) => ({
      id: `tvmaze:${s.id}`, type: 'serie', title: s.name,
      year: Number(s.premiered?.slice(0, 4)) || null, poster: s.image?.medium,
    }));
  },
  async filme(q) {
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
  async anime(q) {
    const d = await anilist(`query($q:String){Page(perPage:12){media(search:$q,type:ANIME,isAdult:false){${ANIME_FIELDS}}}}`, { q });
    return d.Page.media.map((m) => ({
      id: `anilist:${m.id}`, type: 'anime', title: m.title.english || m.title.romaji,
      year: m.startDate?.year || null, poster: m.coverImage?.large, single: m.format === 'MOVIE',
      ...animeProgress(m),
    }));
  },
};

/* ---------- Tela principal ---------- */

function poster(item) {
  const box = el('div', { className: 'poster', 'aria-hidden': 'true' });
  const letter = item.title.slice(0, 1).toUpperCase();
  if (/^https:\/\//.test(item.poster || '')) {
    const img = el('img', { alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', src: item.poster });
    img.onerror = () => box.replaceChildren(letter);
    box.append(img);
  } else {
    box.append(letter);
  }
  return box;
}

function mainAction(i) {
  const act = (label, run, primary = true) =>
    el('button', { type: 'button', className: primary ? 'primary' : '', textContent: label, onclick: run, 'data-act': i.id });
  if (i.status === 'done') return null;
  if (i.status === 'dropped') return act('Dá outra chance', () => setStatus(i.id, 'watching'), false);
  if (i.status === 'want') return act('Começá a vê', () => setStatus(i.id, 'watching'));
  if (i.single) return act('Já vi tudo', () => setStatus(i.id, 'done'));
  const b = act(busy.has(i.id) ? 'Conferino…' : 'Mais um cadim', () => advance(i.id));
  b.disabled = busy.has(i.id);
  b.title = 'Marca mais um episódio';
  return b;
}

function card(i) {
  const t = !i.single && i.status !== 'done' ? totals(i) : null;
  const text = progressText(i);
  return el('article', { className: 'card' },
    poster(i),
    el('div', { className: 'body' },
      el('h3', { textContent: i.title }),
      el('p', { className: 'meta', textContent: [TYPES[i.type], i.year].filter(Boolean).join(', ') }),
      text ? el('p', { className: 'progress-text', textContent: text }) : null,
      t && i.ep ? el('progress', { max: t.total, value: t.seen, 'aria-label': `${t.seen} de ${t.total} episódios` }) : null,
      i.rating ? el('p', { className: 'meta', textContent: `Nota ${i.rating}: ${RATINGS[i.rating]}` }) : null,
      el('div', { className: 'actions' },
        mainAction(i),
        el('button', { type: 'button', textContent: 'Editar', 'aria-label': `Editar ${i.title}`, onclick: () => openEdit(i.id) }))));
}

function render() {
  const focused = document.activeElement?.dataset?.act;

  $('tabs').replaceChildren(...Object.entries(STATUS).map(([key, s]) =>
    el('button', { type: 'button', 'aria-pressed': String(key === tab), onclick: () => { tab = key; render(); $('tabs').querySelector('[aria-pressed=true]').focus(); } },
      s.label, el('span', { textContent: items.filter((i) => i.status === key).length }))));

  const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const text = fold($('filterText').value.trim());
  const type = $('filterType').value;
  const inTab = items.filter((i) => i.status === tab);
  const shown = inTab.filter((i) => (!type || i.type === type) && fold(i.title).includes(text));
  const byTitle = (a, b) => a.title.localeCompare(b.title, 'pt-BR');
  shown.sort({
    recent: (a, b) => b.updated - a.updated,
    title: byTitle,
    rating: (a, b) => b.rating - a.rating || byTitle(a, b),
  }[$('sort').value]);

  if (shown.length) {
    $('list').replaceChildren(...shown.map(card));
  } else if (inTab.length) {
    $('list').replaceChildren(el('div', { className: 'empty' },
      el('h2', { textContent: 'Num achei esse trem não.' }),
      el('p', { textContent: `Nada em “${STATUS[tab].label}” bate com o filtro.` }),
      el('button', { type: 'button', textContent: 'Limpar filtro', onclick: () => { $('filterText').value = ''; $('filterType').value = ''; render(); } })));
  } else {
    $('list').replaceChildren(el('div', { className: 'empty' },
      el('h2', { textContent: STATUS[tab].empty }),
      el('p', { textContent: STATUS[tab].tip }),
      tab === 'watching' || tab === 'want' ? el('button', { type: 'button', className: 'primary', textContent: 'Procurar título', onclick: openAdd }) : null));
  }

  if (focused) [...document.querySelectorAll('[data-act]')].find((b) => b.dataset.act === focused)?.focus();
}

let toastTimer;
function toast(message, before) {
  const box = $('toast');
  clearTimeout(toastTimer);
  box.replaceChildren(el('span', { textContent: message }));
  if (before) {
    box.append(el('button', {
      type: 'button', textContent: 'Desfazer',
      onclick: () => { items = JSON.parse(before); save(); render(); renderResults(); box.hidePopover(); },
    }));
  }
  // Fora da janela aberta o botão Desfazer ficaria sem clique.
  if (box.matches(':popover-open')) box.hidePopover();
  (document.querySelector('dialog[open]') || document.body).append(box);
  box.showPopover();
  toastTimer = setTimeout(() => box.matches(':popover-open') && box.hidePopover(), before ? 7000 : 4500);
}

/* ---------- Adicionar ---------- */

let found = [];
let searchRun = 0;
let searchTimer;
const addType = () => document.querySelector('[name=addType]:checked').value;

function openAdd() {
  $('query').value = '';
  runSearch();
  $('addDialog').showModal();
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
  const type = addType();
  found = [];
  renderResults();
  $('manualAdd').hidden = !q;
  $('manualAdd').textContent = `Num achou? Pôr “${q}” na mão`;
  if (q.length < 2) {
    $('searchStatus').textContent = type === 'filme' ? 'Digite o nome do filme.' : 'Digite o nome. Se num achar em português, tente o título original.';
    return;
  }
  $('searchStatus').textContent = 'Procurano…';
  try {
    const r = await search[type](q);
    if (run !== searchRun) return;
    found = r;
    $('searchStatus').textContent = r.length ? '' : 'Num achei nada. Tente o título original ou ponha na mão.';
    renderResults();
  } catch {
    if (run === searchRun) $('searchStatus').textContent = 'O catálogo num respondeu. Confira a internet e tente de novo, ou ponha na mão.';
  }
}

function renderResults() {
  $('results').replaceChildren(...found.map((r) => {
    const have = find(r.id);
    const add = (status) => el('button', {
      type: 'button', textContent: STATUS[status].label, 'aria-label': `Pôr ${r.title} em ${STATUS[status].label}`,
      disabled: busy.has(r.id), onclick: () => addItem(r, status),
    });
    return el('article', { className: 'result' },
      poster(r),
      el('div', { className: 'body' },
        el('h3', { textContent: r.title }),
        el('p', { className: 'meta', textContent: [r.single && r.type === 'anime' ? 'Filme de anime' : TYPES[r.type], r.year].filter(Boolean).join(', ') }),
        have
          ? el('p', { className: 'progress-text', textContent: `Já tá em “${STATUS[have.status].label}”` })
          : el('div', { className: 'actions' }, add('want'), add('watching'), add('done'))));
  }));
}

async function addItem(result, status) {
  if (busy.has(result.id) || find(result.id)) return;
  busy.add(result.id);
  renderResults();
  let extra = {};
  let failed = false;
  if (result.id.startsWith('tvmaze:')) {
    try { extra = await fetchProgress(result.id); } catch { failed = true; }
  }
  busy.delete(result.id);
  const before = snapshot();
  const item = cleanItem({ ...result, ...extra, status, updated: Date.now() });
  if (status === 'done') finish(item);
  items.push(item);
  tab = status;
  commit(failed ? `${item.title} entrou, mas sem o total de episódios` : `${item.title} foi pra “${STATUS[status].label}”`, before);
  renderResults();
}

/* ---------- Editar ---------- */

const form = $('editForm');
$('editStatus').append(...Object.entries(STATUS).map(([value, s]) => el('option', { value, textContent: s.label })));
$('ratings').append(...RATINGS.map((text, n) =>
  el('label', {}, el('input', { type: 'radio', name: 'rating', value: String(n), 'aria-label': n ? `${n}, ${text}` : 'Sem nota' }), el('span', { textContent: n || '–' }))));

const showRating = () => { $('ratingText').textContent = RATINGS[form.rating.value] || 'Sem nota'; };
const isCatalog = (i) => /^(tvmaze|anilist):/.test(i.id);

function limitEpisode() {
  const i = find(editingId);
  if (!i || !isCatalog(i)) { form.ep.removeAttribute('max'); return; }
  const count = i.seasons.find((s) => s.n === Number(form.season.value))?.count;
  if (count != null) form.ep.max = count;
  else form.ep.removeAttribute('max');
}

function openEdit(id) {
  const i = find(id);
  if (!i) return;
  editingId = id;
  $('editTitle').textContent = i.title;
  form.status.value = i.status;
  $('editNumbers').hidden = i.single;
  $('editNumbers').querySelectorAll('input').forEach((n) => { n.disabled = i.single; });
  $('seasonField').hidden = i.type === 'anime' && isCatalog(i);
  $('totalField').hidden = isCatalog(i);
  form.season.min = Math.min(1, i.seasons[0].n);
  form.season.value = i.season;
  form.ep.value = i.ep;
  form.total.value = currentSeason(i)?.count ?? '';
  form.rating.value = String(i.rating);
  form.notes.value = i.notes;
  showRating();
  limitEpisode();
  $('editDialog').showModal();
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const i = find(editingId);
  if (!i) return $('editDialog').close();
  const before = snapshot();
  const wasDone = i.status === 'done';
  if (!i.single) {
    i.season = int(form.season.value, 0, i.season);
    i.ep = int(form.ep.value, 0, i.ep);
    if (!isCatalog(i)) {
      const count = int(form.total.value, 1, null);
      const s = currentSeason(i);
      if (s) s.count = count;
      else i.seasons.push({ n: i.season, count });
      i.seasons.sort((a, b) => a.n - b.n);
      i.ended = i.type === 'anime' && count !== null;
    }
  }
  i.rating = Number(form.rating.value);
  i.notes = form.notes.value.trim();
  if (form.status.value === 'done' && !wasDone) finish(i);
  else i.status = form.status.value;
  i.updated = Date.now();
  $('editDialog').close();
  commit(`${i.title} tá salvo`, before);
});

$('deleteBtn').onclick = () => {
  const i = find(editingId);
  if (!i) return;
  const before = snapshot();
  items = items.filter((x) => x.id !== i.id);
  $('editDialog').close();
  commit(`${i.title} saiu da lista`, before);
};

/* ---------- Cópia de segurança ---------- */

$('exportBtn').onclick = async () => {
  const name = `uaitch-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([JSON.stringify({ version: 1, items }, null, 2)], name, { type: 'application/json' });
  // No celular, o menu Compartilhar é mais confiável que o download.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(file);
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$('importBtn').onclick = () => $('importFile').click();
$('importFile').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let incoming;
  try {
    const data = JSON.parse(await file.text());
    incoming = data.items.map(cleanItem).filter(Boolean);
  } catch {
    return toast('Esse arquivo num é uma cópia do Uaitch.');
  }
  if (!incoming.length) return toast('Essa cópia tá vazia, sô.');
  const before = snapshot();
  const merged = new Map(items.map((i) => [i.id, i]));
  incoming.forEach((i) => merged.set(i.id, i));
  items = [...merged.values()];
  commit(`Títulos trazidos da cópia: ${incoming.length}`, before);
};

/* ---------- Eventos ---------- */

$('openAdd').onclick = openAdd;
$('query').oninput = queueSearch;
document.querySelectorAll('[name=addType]').forEach((r) => { r.onchange = runSearch; });
$('manualAdd').onclick = () => {
  const title = $('query').value.trim();
  if (!title) return;
  const type = addType();
  const id = `manual:${crypto.randomUUID()}`;
  $('addDialog').close();
  addItem({ id, type, title, ended: type === 'filme' }, 'want');
  if (type !== 'filme') openEdit(id);
};
form.season.oninput = limitEpisode;
$('ratings').onchange = showRating;
['filterText', 'filterType', 'sort'].forEach((id) => { $(id).oninput = render; });
document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => b.closest('dialog').close(); });
window.addEventListener('storage', (e) => { if (e.key === KEY) { items = load(); render(); } });

/* ---------- Instalação ---------- */

let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  $('installBtn').hidden = false;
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
$('iosHint').hidden = !/iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.standalone === true;

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* sem isso o app só perde o uso offline */ });
}
// Pede ao navegador para não apagar as listas quando faltar espaço.
if (items.length) navigator.storage?.persist?.().catch(() => {});

render();
