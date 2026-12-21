'use strict';

/* Acha títulos em prints. A leitura do texto é feita no aparelho (Tesseract, na pasta ocr);
   só os nomes lidos vão para os catálogos. Os prints ficam num banco próprio, fora da cópia e da sincronização. */

const PRINT_LIMIT = 60;
const PRINT_BYTES = 30 * 1024 * 1024;
const INBOX = 'prints-uaitch'; // onde o sw.js deixa o que chega pelo Compartilhar do Android

/* ---------- Guardar ---------- */

let printDb = null;
const openPrints = () => (printDb ||= new Promise((ok, no) => {
  const r = indexedDB.open('uaitch-prints', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('prints', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result);
  r.onerror = () => { printDb = null; no(r.error); };
}));

async function printStore(mode, run) {
  const tx = (await openPrints()).transaction('prints', mode);
  const request = run(tx.objectStore('prints'));
  return new Promise((ok, no) => {
    tx.oncomplete = () => ok(request.result);
    tx.onerror = tx.onabort = () => no(tx.error);
  });
}

// Cada um: { id, t, blob, names, matches, state: 'new' | 'reading' | 'ready' | 'failed' }
let prints = [];
const printUrls = new Map();

async function savePrint(p) {
  const { id, t, blob, names, matches, state, missed } = p;
  try { await printStore('readwrite', (s) => s.put({ id, t, blob, names, matches, missed: Boolean(missed), state: state === 'reading' ? 'new' : state })); } catch { return false; }
  return true;
}

async function loadPrints() {
  try {
    const list = await printStore('readonly', (s) => s.getAll());
    const have = new Set(prints.map((p) => p.id));
    prints = [...prints, ...list.filter((p) => !have.has(p.id) && p.blob instanceof Blob)].sort((a, b) => b.t - a.t);
  } catch { /* sem banco: os prints valem só enquanto o app estiver aberto */ }
  showPrintCount();
}

async function dropPrint(id) {
  prints = prints.filter((p) => p.id !== id);
  if (printUrls.has(id)) URL.revokeObjectURL(printUrls.get(id));
  printUrls.delete(id);
  render();
  showPrintCount();
  try { await printStore('readwrite', (s) => s.delete(id)); } catch { /* já não estava */ }
}

function showPrintCount() {
  $('printBtn').textContent = prints.length ? `Prints pra resolver: ${prints.length}` : 'Achar pelo print';
  $('printPending').hidden = !prints.length;
  $('printPending').textContent = $('printBtn').textContent;
}

/* ---------- Imagem ---------- */

async function drawImage(blob, width) {
  const bitmap = await createImageBitmap(blob);
  // Um print de tela inteira é alto, mas nunca absurdo.
  const scale = Math.min(width / bitmap.width, 4000 / bitmap.height);
  const canvas = el('canvas', { width: Math.max(1, Math.round(bitmap.width * scale)), height: Math.max(1, Math.round(bitmap.height * scale)) });
  const c = canvas.getContext('2d');
  c.fillStyle = '#fff';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.imageSmoothingQuality = 'high';
  c.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

// Letra branca ou clara em cima de foto, o jeito mais comum no Instagram: vira letra preta em fundo branco.
function lightText(canvas) {
  const c = canvas.getContext('2d', { willReadFrequently: true });
  const image = c.getImageData(0, 0, canvas.width, canvas.height);
  const d = image.data;
  for (let k = 0; k < d.length; k += 4) {
    const light = 0.3 * d[k] + 0.59 * d[k + 1] + 0.11 * d[k + 2];
    d[k] = d[k + 1] = d[k + 2] = 255 - Math.max(0, Math.min(255, (light - 150) * 3));
  }
  c.putImageData(image, 0, 0);
  return canvas;
}

const canvasBlob = (canvas, type, quality) => new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('imagem'))), type, quality));

/* ---------- Ler o texto ---------- */

let reader = null;

function loadReader() {
  reader ||= (async () => {
    if (!window.Tesseract) {
      await new Promise((ok, no) => document.head.append(el('script', { src: 'ocr/tesseract.min.js', onload: ok, onerror: () => no(new Error('leitor')) })));
    }
    const base = new URL('ocr/', document.baseURI).href;
    const worker = await Tesseract.createWorker(['por', 'eng'], 1, {
      workerPath: `${base}worker.min.js`, corePath: base.slice(0, -1), langPath: base.slice(0, -1), workerBlobURL: false,
      errorHandler: () => { /* o erro já chega na promessa */ },
    });
    return worker;
  })();
  reader.catch(() => { reader = null; });
  return reader;
}

async function readLines(canvas) {
  const worker = await loadReader();
  await worker.setParameters({ tessedit_pageseg_mode: '11' }); // texto solto pela imagem
  const { data } = await worker.recognize(canvas, {}, { blocks: true, text: false });
  return (data.blocks || []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines)).map((l) => ({
    text: l.text.trim(), sure: l.confidence, top: l.bbox.y0 / canvas.height, left: l.bbox.x0 / canvas.width, tall: (l.bbox.y1 - l.bbox.y0) / canvas.width,
  }));
}

/* ---------- Escolher o que parece nome ---------- */

// O que é do Instagram, do Facebook ou do celular, e não do título.
const NOISE = new RegExp(['^@', '^https?:', 'www\\.', '\\.com', '\\bcurtid', '\\bcurtir', '\\bcoment', '\\bcompartilh', '\\bseguir\\b', '\\bseguindo\\b', '\\bseguidores',
  'patrocinad', '\\blikes?\\b', '\\bfollow', '\\bsponsored', 'traducao', '\\breels?\\b', '\\bstories\\b', '^(ver|mostrar|ler) mais', '\\bpublicac', 'audio original',
  '^ha \\d+', '^\\d+ (min|h|d|sem|horas?|dias?|semanas?)\\b', '\\bpara voce\\b', '^responder', '^enviar', '^salvar', '^instagram$', '^facebook$', 'link na bio',
  '^(series?|filmes?|animes?|doramas?)$', '^(netflix|prime video|disney|hbo|max|globoplay|crunchyroll|apple tv)\\b.{0,3}$', '\\b(top|melhores) \\d+', '^\\d+ (series|filmes|animes)',
  '\\b(assista|assistir|disponivel|dublad|legendad|temporadas?|episodios?|trailer|sinopse|imperdive)'].join('|'));

const letters = (s) => fold(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function cleanName(text) {
  return text.replace(/#(\p{L}[\p{L}\p{N}]*)/gu, (_, w) => w.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2'))
    .replace(/[|\\_~*=<>{}[\]“”"«»•●▶►©®™]+/g, ' ')
    .replace(/\(?\b(19|20)\d\d\b\)?.*$/, (m, _, at) => (at > 2 ? ' ' : m)) // "Dark (2017)"
    .replace(/^\s*(\d{1,2}\s*[.)ºª°:-]|n[º°]\s*\d+)\s*/i, '') // "3. Dark"
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}!?.)]+$/gu, '').replace(/\s+/g, ' ').trim();
}

// Nome no meio de uma frase: "vocês precisam ver Cidade de Deus hoje" ou "assistam “Dark”".
function namesInside(text) {
  if (text.split(/\s+/).length < 4 || /^@|https?:/.test(text)) return [];
  const quoted = [...text.matchAll(/["“”'‘«]([^"“”'’»]{2,50})["“”'’»]/g)].map((m) => m[1]);
  const words = '\\p{Lu}[\\p{L}\\p{N}’\'-]*';
  const run = new RegExp(`${words}(?:[ :]+(?:(?:de|da|do|das|dos|e|a|o|of|the|and|in|no|na|to|\\d{1,4}) ){0,2}(?:${words}|\\d{1,4}))*`, 'gu');
  // A primeira palavra da frase tem maiúscula de qualquer jeito.
  const named = [...text.matchAll(run)].filter((m) => m[0].length > 2 && (m.index > 1 || m[0].includes(' '))).map((m) => m[0]);
  return [...quoted, ...named].filter((n) => !NOISE.test(fold(n)));
}

// Cada leitura é uma lista de linhas; o mesmo nome em duas leituras conta uma vez, com a melhor nota.
function pickNames(readings) {
  const found = new Map();
  for (const lines of readings) collectNames(lines, found);
  return [...found.values()].sort((a, b) => b.score - a.score).slice(0, 10).map((x) => x.name);
}

// "maratonando.series Melhor série": o começo é o perfil de quem postou.
const HANDLE = /^@?[a-z0-9]+(?:[._][a-z0-9_]+)+[._]*(?=\s|$)/;

function collectNames(raw, found) {
  const lines = raw.map((l) => ({ ...l, text: l.text.replace(HANDLE, '').trim() }));
  const good = lines.filter((l) => {
    const plainText = fold(l.text).trim();
    const n = letters(l.text);
    // Topo da tela: hora e bateria do celular.
    return l.sure >= (n.length <= 3 ? 85 : 60) && (n.length > 3 || l.tall > 0.03) && n.length >= 2 && n.length <= 60 && /\p{L}{2}|^\d{2,4}$/u.test(n) && !NOISE.test(plainText)
      && !(l.top < 0.035 && l.tall < 0.05) && !(l.tall < 0.05 && /^\d+([.,]\d+)? ?(mil|k|m|mi)?$/.test(plainText)) // número grande pode ser título: "1917"
      && !/^\d{1,2}:\d\d/.test(plainText);
  });
  const tallest = Math.max(0.001, ...good.map((l) => l.tall));
  const add = (text, score) => {
    const name = cleanName(text);
    const key = letters(name);
    if (key.length < 2 || key.split(' ').length > 9 || !/\p{L}{2}|^\d{2,4}$/u.test(key)) return;
    // Frase comum tem quase tudo em minúscula; nome de série, não.
    const words = name.split(' ');
    if (words.length >= 5 && words.filter((w) => /^\p{Lu}/u.test(w)).length < words.length / 2) score -= 0.6;
    if (!found.has(key) || found.get(key).score < score) found.set(key, { name, score });
  };
  const value = (l) => l.sure / 100 * (0.35 + l.tall / tallest) + (/^\s*\d{1,2}\s*[.)º°-]/.test(l.text) || /\b(19|20)\d\d\b/.test(l.text) ? 0.4 : 0);
  good.sort((a, b) => a.top - b.top);
  for (const l of lines) if (l.sure >= 60) for (const n of namesInside(l.text)) add(n, l.sure / 100 * 0.75);
  good.forEach((l, k) => {
    add(l.text, value(l));
    // Nome quebrado em duas ou três linhas do mesmo tamanho: "BREAKING" e "BAD".
    let text = l.text;
    let total = value(l);
    for (let j = k + 1; j < Math.min(good.length, k + 3); j++) {
      const a = good[j - 1];
      const b = good[j];
      if (b.top - a.top > 0.12 || b.tall < l.tall * 0.6 || b.tall > l.tall * 1.7 || /^\s*\d{1,2}\s*[.)]/.test(b.text)) break;
      text += ` ${b.text}`;
      total = Math.min(total, value(b));
      if (l.tall > tallest * 0.45) add(text, total + 0.05);
    }
  });
}

/* ---------- Procurar nos catálogos ---------- */

// 1 quando é igual; tolera uma ou outra letra lida errada.
function likeness(a, b) {
  const [x, y] = [letters(a), letters(b)].map((s) => s.replace(/ /g, ''));
  if (!x || !y) return 0;
  if (x === y) return 1;
  const pairs = (s) => Array.from({ length: Math.max(0, s.length - 1) }, (_, k) => s.slice(k, k + 2));
  const left = pairs(y);
  const total = pairs(x).length + left.length;
  let same = 0;
  for (const p of pairs(x)) { const k = left.indexOf(p); if (k >= 0) { same++; left.splice(k, 1); } }
  return total ? 2 * same / total : 0;
}

// Uma pergunta só para todos os nomes: o AniList limita os pedidos por minuto.
async function searchAnimes(names) {
  const d = await anilist(`query(${names.map((_, k) => `$q${k}:String`).join(',')}){${names.map((_, k) =>
    `a${k}:Page(perPage:3){media(search:$q${k},type:ANIME,isAdult:false){${ANIME_FIELDS}}}`).join(' ')}}`, Object.fromEntries(names.map((n, k) => [`q${k}`, n])));
  return names.map((_, k) => d[`a${k}`].media.map(animeResult));
}

// Um catálogo ocupado costuma responder na segunda vez.
async function patiently(ask) {
  try { return await ask(); } catch (err) {
    if (err.status === 401) throw err;
    await new Promise((r) => setTimeout(r, 2000));
    return ask();
  }
}

async function searchNames(names) {
  const best = new Map();
  let worked = 0;
  let missed = false;
  const take = (name, rank, results) => {
    worked++;
    for (const r of results.slice(0, 8)) {
      if (!r.title) continue;
      const like = Math.max(likeness(name, r.title), likeness(name, r.original || ''));
      if (like < 0.72) continue;
      const score = like - rank * 0.03;
      if (!best.has(r.id) || best.get(r.id).score < score) best.set(r.id, { score, r, name });
    }
  };
  const animes = patiently(() => searchAnimes(names)).then((all) => all.forEach((list, k) => take(names[k], k, list))).catch(() => { missed = true; });
  for (const [k, name] of names.entries()) {
    // Sem a chave do TMDB, os filmes vêm da Wikipédia, que recusa muitos pedidos seguidos.
    await Promise.all((tmdbKey || k < 4 ? ['serie', 'filme'] : ['serie']).map((type) => patiently(() => search[type](name)).then((list) => take(name, k, list)).catch(() => { missed = true; })));
    if (!tmdbKey) await new Promise((r) => setTimeout(r, 600)); // limite do TVmaze e da Wikipédia
  }
  await animes;
  if (names.length && !worked) throw new Error('catalogos');
  // Num print com vários títulos, um nome comum não pode tomar o lugar dos outros.
  const perName = new Map();
  const matches = [...best.values()].sort((a, b) => b.score - a.score)
    .filter(({ name }) => { perName.set(name, (perName.get(name) || 0) + 1); return perName.get(name) <= (names.length > 3 ? 3 : 5); })
    .slice(0, 12).map((x) => x.r);
  return { matches, missed };
}

/* ---------- Fila ---------- */

let printRunning = false;

async function readPrint(p) {
  p.state = 'reading';
  p.error = '';
  render();
  try {
    if (!p.names) {
      p.step = 'Leno o print…';
      render();
      // Duas leituras, porque cada uma enxerga um tipo de letra.
      const normal = await readLines(await drawImage(p.blob, 1200));
      const light = await readLines(lightText(await drawImage(p.blob, 1200)));
      p.names = pickNames([normal, light]);
    }
    p.step = 'Procurano nos catálogos…';
    render();
    const { matches, missed } = p.names.length ? await searchNames(p.names.slice(0, 8)) : { matches: [], missed: false };
    p.matches = matches;
    p.missed = missed;
    p.state = 'ready';
  } catch (err) {
    p.state = 'failed';
    p.error = !p.names ? 'Num consegui ler esse print. Na primeira vez precisa de internet, pra baixar o leitor.' : 'Li o print, mas os catálogos num responderam.';
  }
  if (prints.includes(p)) await savePrint(p);
}

async function runPrints() {
  if (printRunning) return;
  printRunning = true;
  for (let p; (p = prints.findLast((x) => x.state === 'new' || x.state === 'reading'));) {
    await readPrint(p);
    render();
  }
  printRunning = false;
  // O leitor ocupa bastante memória: só fica aberto enquanto tem print.
  const old = reader;
  reader = null;
  old?.then((w) => w.terminate(), () => {});
}

async function addPrints(files) {
  const images = [...files].filter((f) => /^image\//.test(f.type) && f.size <= PRINT_BYTES);
  const room = Math.max(0, PRINT_LIMIT - prints.length);
  let broken = files.length - images.length;
  let unsaved = false;
  for (const [k, f] of images.slice(0, room).entries()) {
    try {
      const blob = await canvasBlob(await drawImage(f, 1400), 'image/jpeg', 0.88);
      const p = { id: crypto.randomUUID(), t: Date.now() - k, blob, names: null, matches: [], state: 'new' };
      prints.unshift(p);
      if (!await savePrint(p)) unsaved = true;
    } catch { broken++; }
  }
  showPrintCount();
  render();
  if (images.length > room) toast(`Cabem ${PRINT_LIMIT} prints por vez. Resolva uns e traga o resto.`);
  else if (broken) toast(`Num consegui abrir ${broken} imagem(ns).`);
  else if (unsaved) toast('Sem espaço pra guardar os prints: resolva eles antes de fechar o app.');
  runPrints();
}

/* ---------- Tela ---------- */

function printUrl(p) {
  if (!printUrls.has(p.id)) printUrls.set(p.id, URL.createObjectURL(p.blob));
  return printUrls.get(p.id);
}

function printResult(r) {
  const have = find(r.id);
  const add = (status) => el('button', {
    type: 'button', className: status === 'want' ? 'primary' : '', textContent: STATUS[status].label, 'aria-label': `Pôr ${r.title} em ${STATUS[status].label}`,
    disabled: busy.has(r.id), 'data-act': `print:${status}:${r.id}`, onclick: () => { addItem(r, status); render(); },
  });
  return el('article', { className: 'result' }, resultPoster(r, have), el('div', { className: 'body' },
    el('h3', {}, resultTitle(r, have)),
    el('p', { className: 'meta', textContent: [r.single && r.type === 'anime' ? 'Filme de anime' : TYPES[r.type], r.year].filter(Boolean).join(', ') }),
    have ? el('p', { className: 'progress-text', textContent: `Já tá em “${STATUS[have.status].label}”` })
      : el('div', { className: 'actions' }, add('want'), add('watching'), add('done'))));
}

function searchByHand(name) {
  $('printDialog').close();
  // Print só procura séries, filmes e animes.
  setArea('watch');
  render();
  openAdd();
  $('query').value = name;
  runSearch();
}

function printCard(p) {
  const waiting = p.state === 'new' || p.state === 'reading';
  const status = p.state === 'new' ? 'Na fila…' : p.state === 'reading' ? p.step
    : p.state === 'failed' ? p.error || 'Num deu certo da última vez.'
      : p.matches.length ? 'É algum desses?' : p.names?.length ? 'Li o texto, mas num achei no catálogo. Toque num nome pra procurar.' : 'Num achei nome nenhum escrito nesse print.';
  const link = el('a', { href: printUrl(p), target: '_blank', rel: 'noopener', className: 'print-thumb', 'aria-label': 'Ver o print inteiro' }, el('img', { src: printUrl(p), alt: '' }));
  return el('section', { className: 'print' },
    el('div', { className: 'print-head' }, link, el('div', { className: 'print-side' },
      el('p', { role: 'status', textContent: status }),
      p.state === 'ready' && p.missed ? el('p', { className: 'hint', textContent: 'Um dos catálogos num respondeu, então pode faltar título.' }) : null,
      !waiting && p.names?.length ? el('div', { className: 'chips' }, ...p.names.map((n) => el('button', { type: 'button', textContent: n, 'aria-label': `Procurar ${n}`, onclick: () => searchByHand(n) }))) : null,
      el('div', { className: 'row' },
        p.state === 'failed' || (p.state === 'ready' && p.missed) ? el('button', { type: 'button', textContent: p.names ? 'Procurar de novo' : 'Tentar de novo', 'data-act': `retry:${p.id}`, onclick: () => { p.state = 'new'; render(); runPrints(); } }) : null,
        !waiting ? el('button', { type: 'button', textContent: 'Digitar o nome', onclick: () => searchByHand(p.names?.[0] || '') }) : null,
        el('button', { type: 'button', textContent: waiting ? 'Tirar' : 'Resolvido', 'data-act': `drop:${p.id}`, onclick: () => dropPrint(p.id) })))),
    ...(waiting ? [] : p.matches.map(printResult)));
}

function renderPrints() {
  $('printList').replaceChildren(...prints.map(printCard));
  $('printHelp').hidden = prints.length > 0;
}

function openPrintDialog() {
  if (!$('printDialog').open) $('printDialog').showModal();
  render();
  runPrints();
}

$('printBtn').onclick = openPrintDialog;
$('printPending').onclick = openPrintDialog;
$('printPick').onclick = () => $('printFile').click();
$('printFile').onchange = (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (files.length) return addPrints(files);
};
// No PC: Ctrl+V com o print copiado.
document.addEventListener('paste', (e) => {
  const files = [...(e.clipboardData?.files || [])].filter((f) => /^image\//.test(f.type));
  if (!files.length || !$('printDialog').open) return;
  e.preventDefault();
  addPrints(files);
});

// Prints que chegaram pelo Compartilhar do Android.
async function receiveShared() {
  if (!('caches' in window)) return;
  const asked = new URLSearchParams(location.search).has('print');
  if (asked) history.replaceState(null, '', location.pathname);
  try {
    const box = await caches.open(INBOX);
    const files = [];
    for (const key of await box.keys()) {
      const blob = await (await box.match(key)).blob();
      await box.delete(key);
      files.push(new File([blob], 'print', { type: blob.type }));
    }
    if (files.length) { openPrintDialog(); await addPrints(files); } else if (asked) openPrintDialog();
  } catch { if (asked) toast('Num consegui receber o print. Abra “Achar pelo print” e escolha ele na galeria.'); }
}

loadPrints().then(receiveShared);
