'use strict';

/* Avisos de episódio. Sem servidor: o Android acorda o app instalado de vez em quando;
   nos outros casos o calendário do aparelho faz o papel de avisar. */

const NOTIFY_KEY = 'uaitch.avisos';
const NOTIFY_CACHE = 'avisos-uaitch'; // o sw.js lê a mesma lista
const canNotify = Boolean(iphoneApp) || ('Notification' in window && 'serviceWorker' in navigator);
const notifyOn = () => canNotify && (iphoneApp || Notification.permission === 'granted') && recall(NOTIFY_KEY) === '1';
const upcomingItems = () => items.filter((i) => i.next && i.next.t > Date.now() && ['watching', 'want', 'done'].includes(i.status));

async function mirrorNotices() {
  if (!iphoneApp && !('caches' in window)) return;
  const list = notifyOn() ? upcomingItems().map((i) => ({
    key: `${i.id}/${i.next.s}/${i.next.e}`, title: i.title,
    text: `${epText(i, i.next.s, i.next.e)} sai hoje${i.where ? `. Onde: ${shortWhere(i)}` : ''}`,
    // Sem hora certa, avisa de manhã, às 8.
    at: i.next.exact ? i.next.t : dayStart(i.next.t) + 8 * 36e5,
  })) : [];
  if (iphoneApp) {
    try { await iphoneApp.postMessage({ lista: list }); } catch { /* só não avisa */ }
    return;
  }
  try {
    const cache = await caches.open(NOTIFY_CACHE);
    await cache.put('./avisos.json', new Response(JSON.stringify(list)));
  } catch { /* sem espaço: só não avisa */ }
}

async function toggleNotices() {
  if (notifyOn()) {
    remember(NOTIFY_KEY, '0');
    mirrorNotices();
    render();
    return toast('Avisos desligados neste aparelho.');
  }
  if (!canNotify) return toast('Este navegador num tem aviso. Use “Pôr no calendário”.');
  if (iphoneApp) {
    if (!await iphoneApp.postMessage({ pedir: true }).catch(() => false)) return toast('Os avisos tão bloqueados. Libere em Ajustes do iPhone, Notificações, Uaitch.');
    remember(NOTIFY_KEY, '1');
    mirrorNotices();
    render();
    return toast('Avisos ligados! Chegam no dia do episódio, mesmo com o app fechado.');
  }
  if (await Notification.requestPermission() !== 'granted') return toast('Os avisos tão bloqueados. Libere nas permissões do navegador ou use “Pôr no calendário”.');
  remember(NOTIFY_KEY, '1');
  mirrorNotices();
  let background = false;
  try {
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(no, 4000))]);
    await reg.periodicSync.register('uaitch-episodios', { minInterval: 6 * 36e5 });
    background = true;
  } catch { /* só Android com o app instalado */ }
  render();
  toast(background ? 'Avisos ligados! Podem atrasar umas horas, porque quem decide a hora é o Android.'
    : 'Aqui o aviso só chega com o app aberto. Pra avisar fechado, use “Pôr no calendário”.');
}

/* ---------- Calendário ---------- */

const icsText = (s) => s.replace(/[\\;,]/g, '\\$&').replace(/\r\n?|\n/g, '\\n');
const icsStamp = (t) => new Date(t).toISOString().replace(/[-:]|\.\d+/g, '');
const icsDay = (t) => { const d = new Date(t); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; };

// O formato limita cada linha a 75 bytes.
function icsFold(line) {
  const out = [];
  let cur = '';
  let size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > 73) { out.push(cur); cur = ' '; size = 1; }
    cur += ch;
    size += n;
  }
  return [...out, cur].join('\r\n');
}

function buildCalendar(events) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Uaitch//PT-BR', 'CALSCALE:GREGORIAN'];
  for (const ev of events) {
    lines.push('BEGIN:VEVENT', `UID:${ev.uid}@uaitch`, `DTSTAMP:${icsStamp(Date.now())}`,
      ...(ev.exact
        ? [`DTSTART:${icsStamp(ev.t)}`, `DTEND:${icsStamp(ev.t + (ev.minutes || 30) * 6e4)}`]
        : [`DTSTART;VALUE=DATE:${icsDay(ev.t)}`]),
      `SUMMARY:${icsText(ev.title)}`, `DESCRIPTION:${icsText(ev.detail)}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(ev.title)}`, `TRIGGER:${ev.exact ? 'PT0S' : 'PT9H'}`, 'END:VALARM', 'END:VEVENT');
  }
  return `${[...lines, 'END:VCALENDAR'].map(icsFold).join('\r\n')}\r\n`;
}

async function downloadCalendar() {
  toast('Montano o calendário…');
  const events = [];
  for (const i of upcomingItems()) {
    let list = [];
    try { list = (await fetchEpisodes(i.id, i.next.s)) || []; } catch { /* fica só o próximo */ }
    list = list.filter((x) => x.t !== null && x.t > dayStart(Date.now()) && x.e >= i.next.e);
    if (!list.length) list = [{ e: i.next.e, t: i.next.t, name: '' }];
    for (const x of list) {
      events.push({
        uid: `${i.id}-${i.next.s}-${x.e}`.replace(/[^\w-]/g, '-'), title: `${i.title}: ${epText(i, i.next.s, x.e)}`,
        detail: [x.name, i.where && `Onde assistir: ${i.where}`, 'Lembrete do Uaitch'].filter(Boolean).join('\n'),
        t: x.t, exact: i.next.exact, minutes: i.runtime,
      });
    }
  }
  if (!events.length) return toast('Tem nada com data pra pôr no calendário.');
  await deliverFile(new File([buildCalendar(events)], 'uaitch-episodios.ics', { type: 'text/calendar' }));
  toast(`Calendário com ${events.length} episódio${events.length > 1 ? 's' : ''}. Abra o arquivo pra pôr na sua agenda.`);
}

// Com o app aberto, o próprio sw.js confere se tem aviso na hora.
async function pokeNotices() {
  await mirrorNotices();
  if (notifyOn() && !iphoneApp) navigator.serviceWorker.controller?.postMessage('avisos');
}
