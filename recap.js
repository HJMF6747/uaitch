'use strict';

/* ---------- Retrospectiva do ano ---------- */

const yearOf = (t) => new Date(t).getFullYear();
let recapYear = 0;
let recapFile = null;
let recapRun = 0;
let recapTimer;

// Quanto cada anotação do diário andou. As antigas só guardavam o lugar, então a conta sai da
// diferença para a anterior; sem anterior, vale 1, pra não contar o que foi visto antes do app.
function entrySizes(i) {
  const place = (h) => (h.e === null ? null : i.seasons.filter((s) => s.n < h.s).reduce((sum, s) => sum + (s.count || 0), 0) + h.e);
  const whole = i.single ? 1 : totals(i)?.total ?? seenCount(i);
  let last = null;
  return i.history.map((h) => {
    const at = place(h) ?? whole;
    const n = h.n ?? (last !== null ? (at > last ? at - last : 1) : h.e === null ? whole : 1);
    last = at;
    return { t: h.t, done: h.done, n };
  });
}

function recapOf(i, year) {
  const all = entrySizes(i);
  const mine = all.filter((h) => yearOf(h.t) === year);
  const later = all.filter((h) => yearOf(h.t) > year);
  const auto = mine.length > 0;
  const picked = i.recap[year];
  let n = mine.reduce((sum, h) => sum + h.n, 0);
  let done = mine.some((h) => h.done);
  if (picked) {
    // A pessoa disse que foi neste ano: vale tudo o que já viu, menos o que veio depois.
    // As outras vezes entram na conta, senão começar de novo apagaria o ano em que viu.
    const full = i.single ? 1 : totals(i)?.total ?? 0;
    const seen = i.status === 'done' && !hasNew(i) && !i.single ? full || seenCount(i) : seenCount(i);
    n = Math.max(n, Math.min(Math.max(full, seen), seen + i.rewatches * full - later.reduce((sum, h) => sum + h.n, 0)));
    done = done || i.rewatches + (i.status === 'done' ? 1 : 0) > later.filter((h) => h.done).length;
  }
  return { i, n, done, auto, on: picked ?? auto, days: mine.map((h) => dayStart(h.t)) };
}

function recapYears() {
  const now = new Date().getFullYear();
  const years = new Set([now]);
  // Em janeiro todo mundo quer ver é o ano que acabou.
  if (new Date().getMonth() === 0) years.add(now - 1);
  for (const i of items) {
    for (const h of i.history) years.add(yearOf(h.t));
    for (const y of Object.keys(i.recap)) years.add(Number(y));
  }
  return [...years].filter((y) => y <= now).sort((a, b) => b - a);
}
const defaultRecapYear = () => new Date().getFullYear() - (new Date().getMonth() === 0 ? 1 : 0);

function recapData(year) {
  const list = items.map((i) => recapOf(i, year)).filter((x) => x.on && (x.n || x.done));
  const sum = (test) => list.filter(({ i }) => test(i)).reduce((total, x) => total + x.n, 0);
  const watched = (i) => !isReading(i);
  const minutes = list.filter(({ i }) => watched(i)).reduce((total, { i, n }) => total + n * (i.runtime || 0), 0);
  const hours = Math.round(minutes / 60);
  const finished = list.filter((x) => x.done);
  const fact = (n, one, many) => (n ? { n, value: num(n), label: n === 1 ? one : many } : null);
  const facts = [
    fact(hours, 'hora de tela', 'horas de tela'),
    fact(sum((i) => watched(i) && !i.single), 'episódio', 'episódios'),
    fact(sum((i) => i.single), 'filme', 'filmes'),
    fact(sum((i) => isReading(i) && i.type !== 'livro'), 'capítulo lido', 'capítulos lidos'),
    fact(sum((i) => i.type === 'livro'), 'página lida', 'páginas lidas'),
    fact(finished.length, 'título terminado', 'títulos terminados'),
    fact(new Set(list.flatMap((x) => x.days)).size, 'dia com anotação', 'dias com anotação'),
  ].filter(Boolean);

  const loved = list.filter(({ i }) => i.rating >= 4).sort((a, b) => b.i.rating - a.i.rating || b.n - a.n);
  const top = loved.length ? ['Os trem bão do ano', loved] : finished.length ? ['O que eu terminei', finished] : ['O que passou por aqui', list];

  const genres = new Map();
  for (const { i } of list) for (const g of new Set(i.genres.map(genreName))) genres.set(g, (genres.get(g) || 0) + 1);
  const genre = [...genres].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'))[0];
  return {
    list, facts, hours,
    heading: top[0], top: top[1].slice(0, 5).map(({ i }) => i),
    genre: genre?.[1] > 1 ? genre[0] : '',
    noTime: list.filter(({ i }) => watched(i) && !i.runtime).length,
  };
}

/* ---------- A imagem ---------- */

// Sempre a louça clara, mesmo no modo escuro: a imagem vai pra tela dos outros.
const INK = { rim: '#2447a6', card: '#fdfefe', ink: '#14204a', muted: '#53608a', line: '#c3cee2', red: '#c8202f' };

function drawRecap(canvas, year, data, showTitles) {
  const c = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  const left = 128;
  const wide = W - left * 2;
  const font = (weight, size) => { c.font = `${weight} ${size}px "Bricolage Grotesque", "Trebuchet MS", sans-serif`; };
  const fit = (value, max) => {
    if (c.measureText(value).width <= max) return value;
    const letters = [...value];
    while (letters.length && c.measureText(`${letters.join('')}…`).width > max) letters.pop();
    return `${letters.join('').trimEnd()}…`;
  };
  // Texto grande encolhe até caber; se nem assim couber, corta.
  const write = (value, x, y, { weight = 400, size, color = INK.ink, max = wide, min = size }) => {
    c.fillStyle = color;
    for (font(weight, size); size > min && c.measureText(value).width > max; font(weight, size)) size -= 4;
    c.fillText(fit(value, max), x, y);
  };
  const play = (x, y, h, color) => { c.fillStyle = color; c.beginPath(); c.moveTo(x, y); c.lineTo(x + h * 0.9, y + h / 2); c.lineTo(x, y + h); c.closePath(); c.fill(); };
  const plate = (gap, radius, color) => { c.fillStyle = color; c.beginPath(); c.roundRect(gap, gap, W - gap * 2, H - gap * 2, radius); c.fill(); };

  c.textBaseline = 'alphabetic';
  c.fillStyle = INK.rim;
  c.fillRect(0, 0, W, H);
  plate(40, 88, INK.card);
  plate(58, 72, INK.rim);
  plate(66, 64, INK.card);

  const [hero, ...rest] = data.facts;
  const tiles = rest.slice(0, 4);
  const rows = Math.ceil(tiles.length / 2);
  const titles = showTitles ? data.top : [];
  const joke = hero.label.endsWith('de tela') && data.hours >= 4 ? `Dava pra ir de BH a Ouro Preto umas ${num(Math.round(data.hours / 2))} vezes.` : '';
  const blocks = [
    [190, (y) => {
      play(left, y, 50, INK.red);
      write('Uaitch', left + 66, y + 44, { weight: 800, size: 56 });
      write(`Meu ${year}`, left, y + 186, { weight: 800, size: 132 });
    }],
    [joke ? 374 : 310, (y) => {
      write(hero.value, left - 6, y + 210, { weight: 800, size: 280, min: 120, color: INK.red });
      write(hero.label, left, y + 290, { weight: 600, size: 60 });
      if (joke) write(joke, left, y + 356, { size: 40, min: 28, color: INK.muted });
    }],
    rows && [rows * 160 - 20, (y) => tiles.forEach((t, k) => {
      const x = left + (k % 2) * (wide / 2);
      const at = y + Math.floor(k / 2) * 160;
      write(t.value, x, at + 78, { weight: 800, size: 100, min: 60, max: wide / 2 - 24, color: INK.rim });
      write(t.label, x, at + 126, { size: 38, min: 28, max: wide / 2 - 24, color: INK.muted });
    })],
    titles.length && [70 + titles.length * 74, (y) => {
      c.fillStyle = INK.line;
      c.fillRect(left, y - 28, wide, 3);
      write(data.heading, left, y + 44, { weight: 800, size: 50 });
      titles.forEach((i, k) => {
        const at = y + 122 + k * 74;
        const marks = i.rating * 30;
        write(i.title, left, at, { weight: 600, size: 42, max: wide - marks - (marks ? 28 : 0) });
        for (let r = 0; r < i.rating; r++) play(left + wide - marks + r * 30 + 4, at - 28, 24, INK.red);
      });
    }],
    [data.genre ? 100 : 36, (y) => {
      if (data.genre) write(`Gênero que mais apareceu: ${data.genre}`, left, y + 32, { size: 38, min: 28 });
      write('hjmf6747.github.io/uaitch', left, y + (data.genre ? 98 : 32), { size: 34, color: INK.muted });
    }],
  ].filter(Boolean);

  // Sobrou espaço, reparte entre os blocos; o último fica no pé.
  const top = 136;
  const free = H - top - 126 - blocks.reduce((sum, [h]) => sum + h, 0);
  const gap = Math.max(24, free / (blocks.length - 1));
  let y = top;
  for (const [h, draw] of blocks) { draw(y); y += h + gap; }
}

/* ---------- A tela ---------- */

async function renderRecap() {
  const run = ++recapRun;
  const year = recapYear;
  const data = recapData(year);
  const canvas = $('recapImage');
  const empty = !data.facts.length;
  recapFile = null;
  canvas.hidden = empty;
  $('recapEmpty').hidden = !empty;
  $('recapShare').hidden = empty;
  $('recapNamesField').hidden = empty;
  $('recapShare').disabled = true;
  $('recapEmpty').textContent = `Ainda num tem nada de ${year}. Marque na lista o que cê viu ou leu.`;
  $('recapNote').textContent = data.noTime ? `As horas não incluem ${num(data.noTime)} título${data.noTime > 1 ? 's' : ''} sem duração no catálogo.` : '';
  if (empty) return;
  const names = $('recapNames').checked;
  canvas.setAttribute('aria-label', [`Meu ${year} no Uaitch`, ...data.facts.slice(0, 5).map((f) => `${f.value} ${f.label}`),
    names ? `${data.heading}: ${data.top.map((i) => i.title).join(', ')}` : ''].filter(Boolean).join('. '));
  try { await Promise.all([400, 600, 800].map((w) => document.fonts.load(`${w} 60px "Bricolage Grotesque"`))); } catch { /* vai com a letra do aparelho */ }
  if (run !== recapRun) return;
  drawRecap(canvas, year, data, names);
  const blob = await new Promise((ok) => { canvas.toBlob(ok, 'image/png'); });
  if (run !== recapRun || !blob) return;
  // Fica pronta antes do toque: o menu de compartilhar só abre logo depois dele.
  recapFile = new File([blob], `uaitch-${year}.png`, { type: 'image/png' });
  $('recapShare').disabled = false;
}

function renderRecapList() {
  const all = items.map((i) => recapOf(i, recapYear)).filter((x) => x.auto || x.i.status === 'done' || seenCount(x.i) || x.i.recap[recapYear] !== undefined)
    .sort((a, b) => b.auto - a.auto || a.i.title.localeCompare(b.i.title, 'pt-BR'));
  $('recapFind').value = '';
  $('recapFind').hidden = all.length < 12;
  $('recapAsk').textContent = `O que cê viu ou leu em ${recapYear}?`;
  $('recapList').replaceChildren(...all.map(({ i, on, auto }) => el('label', { className: 'pick' },
    el('input', { type: 'checkbox', checked: on, onchange: (e) => pickRecap(i.id, e.target.checked, auto) }),
    el('span', {}, i.title, el('small', { textContent: `${TYPES[i.type]}, ${statusOf(i, i.status).label}` })))));
}

function pickRecap(id, on, auto) {
  const i = find(id);
  if (!i) return;
  if (on === auto) delete i.recap[recapYear];
  else i.recap[recapYear] = on;
  // Só o bastante pra valer na sincronização, sem mudar a ordem da lista.
  i.updated++;
  save();
  // A imagem é pesada: espera a pessoa parar de marcar.
  recapFile = null;
  $('recapShare').disabled = true;
  clearTimeout(recapTimer);
  recapTimer = setTimeout(renderRecap, 300);
}

function filterRecap() {
  const q = fold($('recapFind').value.trim());
  for (const row of $('recapList').children) row.hidden = !fold(row.textContent).includes(q);
}

function openRecap() {
  const years = recapYears();
  recapYear = years.includes(defaultRecapYear()) ? defaultRecapYear() : years[0];
  $('recapYear').replaceChildren(...years.map((y) => el('option', { value: String(y), textContent: String(y) })));
  $('recapYear').value = String(recapYear);
  $('recapYearField').hidden = years.length < 2;
  $('recapShare').textContent = matchMedia('(pointer: coarse)').matches ? 'Compartilhar imagem' : 'Baixar imagem';
  renderRecapList();
  renderRecap();
  $('recapDialog').showModal();
  $('recapDialog').scrollTop = 0;
}

$('recapYear').onchange = () => { recapYear = Number($('recapYear').value); renderRecapList(); renderRecap(); };
$('recapNames').onchange = renderRecap;
$('recapFind').oninput = filterRecap;
// As metas ficam atrás desta janela e usam a mesma conta.
$('recapDialog').addEventListener('close', () => { if (view === 'stats') render(); });
$('recapShare').onclick = () => { if (recapFile) deliverFile(recapFile); };

/* ---------- Metas do ano ---------- */

const thisYear = () => new Date().getFullYear();
const hasGoal = (y) => Object.keys(GOALS).some((k) => goals[y]?.[k]);

// A mesma conta da retrospectiva, pra um número nunca brigar com o outro.
function goalCounts(year) {
  const sum = { filme: 0, episodio: 0, livro: 0, capitulo: 0 };
  for (const x of items.map((i) => recapOf(i, year))) {
    if (!x.on) continue;
    if (x.i.type === 'livro') sum.livro += x.done ? 1 : 0;
    else sum[isReading(x.i) ? 'capitulo' : x.i.single ? 'filme' : 'episodio'] += x.n;
  }
  return sum;
}

function goalPace(done, goal, year) {
  if (done >= goal) return 'Bateu a meta, sô!';
  if (year > thisYear()) return 'Começa em 1º de janeiro.';
  const left = goal - done;
  const months = (new Date(year + 1, 0, 1) - Date.now()) / (30.44 * 864e5);
  return months < 1 ? `Falta${left > 1 ? 'm' : ''} ${num(left)} até o fim do ano.` : `Falta${left > 1 ? 'm' : ''} ${num(left)}: ${num(Math.ceil(left / months))} por mês dá conta.`;
}

function goalsSection() {
  const now = thisYear();
  const december = new Date().getMonth() === 11;
  const years = [now, now + 1].filter(hasGoal);
  const change = el('button', { type: 'button', textContent: years.length ? 'Mudar metas' : `Pôr metas pra ${december ? now + 1 : now}`, onclick: openGoals, 'data-act': 'metas' });
  if (!years.length) return [el('p', {}, change)];
  return [...years.map((y) => {
    const done = goalCounts(y);
    return group(`Metas de ${y}`, Object.entries(GOALS).filter(([k]) => goals[y][k]).map(([k, [name]]) => {
      const goal = goals[y][k];
      return el('div', { className: 'goal' },
        el('p', {}, el('strong', { textContent: name }), el('span', { textContent: `${num(done[k])} de ${num(goal)}` })),
        el('progress', { max: goal, value: Math.min(goal, done[k]), 'aria-label': `${name}: ${done[k]} de ${goal}` }),
        el('p', { className: 'meta', textContent: goalPace(done[k], goal, y) }));
    }));
  }), el('p', { className: 'goal-change' }, change)];
}

function fillGoals() {
  const y = Number($('goalsYear').value);
  const done = goalCounts(y);
  $('goalFields').replaceChildren(...Object.entries(GOALS).map(([k, [name, one, many]]) => el('label', { className: 'field' }, el('span', { textContent: name }),
    el('input', { type: 'number', name: k, min: '1', max: String(MAX_COUNT), step: '1', inputMode: 'numeric', value: goals[y]?.[k] ? String(goals[y][k]) : '', placeholder: 'Sem meta' }),
    y === thisYear() && done[k] ? el('small', { className: 'meta', textContent: `Já foi: ${num(done[k])} ${done[k] === 1 ? one : many}` }) : null)));
}

function openGoals() {
  const now = thisYear();
  const december = new Date().getMonth() === 11;
  $('goalsYear').replaceChildren(...(december ? [now, now + 1] : [now]).map((y) => el('option', { value: String(y), textContent: String(y) })));
  $('goalsYear').value = String(december && !hasGoal(now) ? now + 1 : now);
  $('goalsYearField').hidden = !december;
  fillGoals();
  $('goalsDialog').showModal();
}

$('goalsYear').onchange = fillGoals;
$('goalsForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const y = Number($('goalsYear').value);
  goals[y] = { t: Date.now() };
  for (const input of $('goalFields').querySelectorAll('input')) if (int(input.value, 1, 0)) goals[y][input.name] = int(input.value, 1, 0);
  $('goalsDialog').close();
  const ok = save();
  render();
  if (ok) toast(hasGoal(y) ? `Metas de ${y} guardadas. Bora!` : `Metas de ${y} retiradas.`);
});
