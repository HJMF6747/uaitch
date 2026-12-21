'use strict';

/* Sincroniza os aparelhos por um Gist secreto na conta do GitHub da própria pessoa.
   Cada título fica com a versão mexida por último. A chave não sai deste aparelho, a não ser para o GitHub. */

const SYNC_KEY = 'uaitch.sync';
const SYNC_FILE = 'uaitch-listas.json';
let sync = null;
try { sync = JSON.parse(localStorage.getItem(SYNC_KEY)); } catch { /* sem configuração */ }

let syncing = false;
let syncAgain = false;
let applyingSync = false;
let syncTimer;

function github(path, token, options = {}) {
  return getJSON(`https://api.github.com/${path}`, {
    cache: 'no-store',
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}` },
    ...options,
  });
}

const stateText = (list, gone, aims = {}) => JSON.stringify({
  version: 1, items: [...list].sort((a, b) => (a.id < b.id ? -1 : 1)),
  deleted: Object.fromEntries(Object.entries(gone).sort(([a], [b]) => (a < b ? -1 : 1))),
  ...(Object.keys(aims).length && { goals: Object.fromEntries(Object.entries(aims).sort(([a], [b]) => (a < b ? -1 : 1))) }),
});

function mergeState(a, b) {
  const limit = Date.now() - 180 * 864e5;
  const gone = {};
  for (const source of [a.deleted, b.deleted]) {
    for (const [id, t] of Object.entries(source)) if (t > limit) gone[id] = Math.max(gone[id] || 0, t);
  }
  const map = new Map();
  for (const i of [...a.items, ...b.items]) {
    const other = map.get(i.id);
    if (!other || i.updated > other.updated) map.set(i.id, i);
    else if (i.updated === other.updated) {
      // Empate: junta o que foi marcado na retrospectiva de cada aparelho, sempre do mesmo jeito.
      const recap = { ...i.recap, ...other.recap };
      for (const y of Object.keys(recap)) recap[y] = i.recap[y] === true || other.recap[y] === true;
      map.set(i.id, { ...(i.synced > other.synced ? i : other), recap });
    }
  }
  for (const [id, i] of map) {
    if (gone[id] >= i.updated) map.delete(id);
    else delete gone[id];
  }
  return { items: [...map.values()], deleted: gone, goals: mergeGoals(a.goals || {}, b.goals || {}) };
}

async function readRemote({ token, gist }) {
  const g = await github(`gists/${gist}`, token);
  const file = g.files?.[SYNC_FILE];
  if (!file) return { items: [], deleted: {}, goals: {}, text: '' };
  let text = file.content;
  if (file.truncated) {
    const r = await fetch(file.raw_url, { cache: 'no-store' });
    if (!r.ok) throw new Error('raw');
    text = await r.text();
  }
  // Se o arquivo estiver estragado, o erro sobe e nada é gravado por cima.
  const data = JSON.parse(text);
  if (!Array.isArray(data.items)) throw new Error('formato');
  const list = data.items.map(cleanItem).filter(Boolean);
  const gone = cleanDeleted(data.deleted);
  const aims = cleanGoals(data.goals);
  return { items: list, deleted: gone, goals: aims, text: stateText(list, gone, aims) };
}

async function syncNow(manual = false) {
  if (!sync?.token || !navigator.onLine) return manual && syncMessage('Cê tá sem internet.');
  if (syncing) { syncAgain = true; return; }
  syncing = true;
  const conf = sync; // a pessoa pode desligar no meio
  clearTimeout(syncTimer);
  if (manual) syncMessage('Sincronizano…');
  try {
    const remote = await readRemote(conf);
    if (sync !== conf) throw new Error('desligada');
    const mine = stateText(items.map(cleanItem), deleted, cleanGoals(goals));
    const merged = mergeState({ items: items.map(cleanItem), deleted, goals: cleanGoals(goals) }, remote);
    const text = stateText(merged.items, merged.deleted, merged.goals);
    if (text !== mine) {
      items = merged.items;
      deleted = merged.deleted;
      goals = merged.goals;
      applyingSync = true;
      save();
      applyingSync = false;
      render();
    }
    if (text !== remote.text) {
      await github(`gists/${conf.gist}`, conf.token, { method: 'PATCH', body: JSON.stringify({ files: { [SYNC_FILE]: { content: text } } }) });
    }
    conf.at = Date.now();
    conf.error = '';
  } catch (err) {
    conf.error = err.status === 401 ? 'O GitHub num aceitou mais a chave. Ela pode ter vencido: crie outra e ligue de novo.'
      : err.status === 404 ? 'Num achei suas listas no GitHub. Desligue e ligue de novo.'
        : 'Num consegui sincronizar agora. Tento de novo sozinho.';
  }
  applyingSync = false;
  syncing = false;
  if (sync === conf) {
    remember(SYNC_KEY, JSON.stringify(sync));
    showSync();
  }
  if (syncAgain) { syncAgain = false; queueSync(); }
}

function queueSync() {
  if (!sync?.token || applyingSync) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncNow, 4000);
}

const syncMessage = (text) => { $('syncStatus').textContent = text; };

function showSync() {
  const on = Boolean(sync?.token);
  $('syncOff').hidden = on;
  $('syncOn').hidden = !on;
  $('syncBtn').textContent = !on ? 'Sincronizar aparelhos' : sync.error ? 'Sincronização com problema' : 'Sincronização ligada';
  $('openSettings').classList.toggle('alert', Boolean(on && sync.error));
  $('openSettings').setAttribute('aria-label', on && sync.error ? 'Ajustes: a sincronização tá com problema' : 'Ajustes');
  $('storageNote').textContent = on
    ? 'Suas listas ficam neste aparelho e no seu GitHub.'
    : 'Suas listas ficam só neste aparelho. Faça uma cópia de vez em quando.';
  if (on) syncMessage(sync.error || (sync.at ? `Tudo certo. Última vez: ${fullDate(sync.at)}, ${clock(sync.at)}.` : 'Ligada.'));
}

$('syncBtn').onclick = () => {
  $('syncForm').token.value = '';
  syncMessage('');
  showSync();
  $('syncDialog').showModal();
};

$('syncForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (sync?.token) return;
  const token = $('syncForm').token.value.trim();
  if (!token) return syncMessage('Cole a chave primeiro.');
  $('syncConnect').disabled = true;
  syncMessage('Conferino a chave…');
  try {
    let gist = null;
    for (let page = 1; page <= 5 && !gist; page++) {
      const list = await github(`gists?per_page=100&page=${page}`, token);
      gist = list.find((g) => g.files?.[SYNC_FILE])?.id;
      if (list.length < 100) break;
    }
    if (!gist) {
      const made = await github('gists', token, {
        method: 'POST',
        body: JSON.stringify({ description: 'Listas do Uaitch (criado pelo app)', public: false, files: { [SYNC_FILE]: { content: stateText([], {}) } } }),
      });
      gist = made.id;
    }
    sync = { token, gist, at: 0, error: '' };
    $('syncForm').token.value = '';
    await syncNow(true);
  } catch (err) {
    syncMessage(err.status === 401 ? 'O GitHub num aceitou essa chave. Confira se copiou inteira.'
      : err.status === 403 || err.status === 404 ? 'Essa chave num tem permissão de Gist. Crie outra marcando “gist”.'
        : 'Num consegui falar com o GitHub. Confira a internet e tente de novo.');
  }
  $('syncConnect').disabled = false;
});

$('syncNowBtn').onclick = () => syncNow(true);
$('syncStop').onclick = () => {
  sync = null;
  localStorage.removeItem(SYNC_KEY);
  showSync();
  syncMessage('Desligada neste aparelho. Suas listas continuam aqui e no GitHub.');
};
window.addEventListener('online', () => syncNow());
showSync();

// Este é o último arquivo a carregar: daqui em diante tudo existe.
startApp();
