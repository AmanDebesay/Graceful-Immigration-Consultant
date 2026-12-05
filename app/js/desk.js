// My Desk: each person's own corner of the dashboard. Clocks (Lethbridge and the cities clients call from), the
// weather, a personal to-do list and notes pad, and a daily Bible verse, Quran verse or quote (each person chooses,
// off by default). Saved per person in staff_desk, so it follows them to any computer.
import { db, state, esc, icon, modal, toast, fail } from './core.js';

const ZONES = [
  ['America/Edmonton', 'Lethbridge'], ['Africa/Asmara', 'Asmara'], ['Africa/Addis_Ababa', 'Addis Ababa'], ['Africa/Khartoum', 'Khartoum'],
  ['Africa/Nairobi', 'Nairobi'], ['Africa/Kampala', 'Kampala'], ['Africa/Juba', 'Juba'], ['Africa/Cairo', 'Cairo'], ['Asia/Riyadh', 'Riyadh'],
  ['Asia/Dubai', 'Dubai'], ['Asia/Jerusalem', 'Tel Aviv'], ['Europe/London', 'London (UK)'], ['Europe/Berlin', 'Berlin (Germany)'], ['Europe/Rome', 'Rome'], ['America/Toronto', 'Toronto / Ottawa'],
  ['America/Vancouver', 'Vancouver'], ['America/Winnipeg', 'Winnipeg'], ['America/New_York', 'New York'], ['Asia/Kolkata', 'New Delhi'], ['Asia/Manila', 'Manila'],
];
const CITIES = { lethbridge: ['Lethbridge', 49.69, -112.84, 'America/Edmonton'], calgary: ['Calgary', 51.05, -114.07, 'America/Edmonton'],
  edmonton: ['Edmonton', 53.55, -113.49, 'America/Edmonton'], medicinehat: ['Medicine Hat', 50.04, -110.68, 'America/Edmonton'],
  vancouver: ['Vancouver', 49.28, -123.12, 'America/Vancouver'], winnipeg: ['Winnipeg', 49.9, -97.14, 'America/Winnipeg'],
  toronto: ['Toronto', 43.65, -79.38, 'America/Toronto'], ottawa: ['Ottawa', 45.42, -75.69, 'America/Toronto'], london: ['London', 51.51, -0.13, 'Europe/London'], berlin: ['Berlin', 52.52, 13.41, 'Europe/Berlin'],
  asmara: ['Asmara', 15.33, 38.93, 'Africa/Asmara'], addis: ['Addis Ababa', 9.03, 38.74, 'Africa/Addis_Ababa'] };
// The team's places: Lethbridge, Toronto, the UK, Germany, Asmara and Addis Ababa (everyone sees these by default).
const TEAM_CITIES = ['lethbridge', 'toronto', 'london', 'berlin', 'asmara', 'addis'];
const TEAM_ZONES = ['America/Toronto', 'Europe/London', 'Europe/Berlin', 'Africa/Asmara', 'Africa/Addis_Ababa'];
const DEFAULTS = { clock: true, weather: true, todo: true, notes: true, daily: 'off', cities: [...TEAM_CITIES], zones: [...TEAM_ZONES], hidden: false, v: 5 };

// Daily verse / quote: references only; the verse text comes from public Bible and Quran services (World English Bible,
// Saheeh International) the first time each day and is kept for the day.
const BIBLE = ['joshua 1:9', 'psalm 23:1', 'psalm 46:1', 'psalm 118:24', 'psalm 37:5', 'proverbs 3:5', 'proverbs 16:3', 'isaiah 40:31', 'isaiah 41:10',
  'jeremiah 29:11', 'lamentations 3:22', 'micah 6:8', 'matthew 5:9', 'matthew 6:34', 'matthew 11:28', 'john 14:27', 'romans 8:28', 'romans 12:12',
  '1 corinthians 13:4', '1 corinthians 16:14', '2 corinthians 5:7', 'galatians 6:9', 'ephesians 4:32', 'philippians 4:6', 'philippians 4:13',
  'colossians 3:23', '1 thessalonians 5:11', 'hebrews 13:2', 'james 1:5', '1 peter 5:7', '1 john 4:18'];
const QURAN = ['2:286', '94:5', '94:6', '2:153', '13:28', '3:139', '65:3', '39:53', '2:186', '49:13', '2:45', '2:152', '20:114', '25:63', '31:17',
  '41:34', '93:3', '93:5', '5:8', '12:87', '64:11', '2:216', '57:4', '50:16', '3:159', '16:128', '8:46', '11:115', '29:69', '2:261', '17:24'];
const QUOTES = [
  ['When spider webs unite, they can tie up a lion.', 'Ethiopian proverb'], ['Little by little, an egg will walk.', 'Ethiopian proverb'],
  ['If you want to go fast, go alone. If you want to go far, go together.', 'African proverb'], ['However long the night, the dawn will break.', 'African proverb'],
  ['Smooth seas do not make skillful sailors.', 'African proverb'], ['He who asks questions never loses his way.', 'African proverb'],
  ['The best time to plant a tree was 20 years ago. The second best time is now.', 'Chinese proverb'], ['Fall seven times, stand up eight.', 'Japanese proverb'],
  ['The journey of a thousand miles begins with one step.', 'Lao Tzu'], ['Many hands make light work.', 'English proverb'],
  ['Where there is a will, there is a way.', 'English proverb'], ['Rome wasn’t built in a day.', 'Proverb'],
  ['Well done is better than well said.', 'Benjamin Franklin'], ['The best way out is always through.', 'Robert Frost'],
  ['Education is the most powerful weapon which you can use to change the world.', 'Nelson Mandela'],
  ['I learned that courage was not the absence of fear, but the triumph over it.', 'Nelson Mandela'],
  ['Do what you can, with what you have, where you are.', 'Theodore Roosevelt'], ['Nothing will work unless you do.', 'Maya Angelou'],
];
const DAILY = { off: 'Off', bible: 'Bible verse', quran: 'Quran verse', quote: 'Motivational quote' };

const WMO = { 0: ['☀️', 'Clear'], 1: ['🌤️', 'Mostly clear'], 2: ['⛅', 'Partly cloudy'], 3: ['☁️', 'Cloudy'], 45: ['🌫️', 'Fog'], 48: ['🌫️', 'Freezing fog'],
  51: ['🌦️', 'Light drizzle'], 53: ['🌦️', 'Drizzle'], 55: ['🌧️', 'Heavy drizzle'], 56: ['🌧️', 'Freezing drizzle'], 57: ['🌧️', 'Freezing drizzle'],
  61: ['🌧️', 'Light rain'], 63: ['🌧️', 'Rain'], 65: ['🌧️', 'Heavy rain'], 66: ['🌧️', 'Freezing rain'], 67: ['🌧️', 'Freezing rain'],
  71: ['🌨️', 'Light snow'], 73: ['🌨️', 'Snow'], 75: ['❄️', 'Heavy snow'], 77: ['🌨️', 'Snow grains'], 80: ['🌦️', 'Showers'], 81: ['🌧️', 'Showers'],
  82: ['⛈️', 'Heavy showers'], 85: ['🌨️', 'Snow showers'], 86: ['❄️', 'Heavy snow showers'], 95: ['⛈️', 'Thunderstorm'], 96: ['⛈️', 'Thunderstorm, hail'], 99: ['⛈️', 'Thunderstorm, hail'] };

const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private window */ } } };
const dayKey = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Edmonton' });
const dayNo = () => Math.floor(Date.parse(dayKey() + 'T00:00:00Z') / 864e5);
const zoneName = (z) => ZONES.find(([k]) => k === z)?.[1] || z.split('/').pop().replace(/_/g, ' ');

export async function mountDesk(box) {
  if (!box) return;
  const me = state.profile.id, cacheKey = `gi_desk_${me}`;
  let row = store.get(cacheKey) || {}, online = true;
  const { data, error } = await db.from('staff_desk').select('settings, todos, notes').eq('user_id', me).maybeSingle();
  if (error) online = false; else if (data) row = data;
  let S = { ...DEFAULTS, ...(row.settings || {}) }, todos = Array.isArray(row.todos) ? row.todos : [], notes = row.notes || '';
  let timer = null, saveT = null;
  if (row.settings) S.v = Number(row.settings.v) || 0;   // a saved desk without a version gets the updates below
  // Desks saved before several weather cities: keep their city first, add Calgary and Toronto weather and the Toronto and London clocks
  if (!(S.v >= 2)) { S.cities = [...new Set([S.city || 'lethbridge', 'calgary', 'toronto'])].filter((k) => CITIES[k]); S.zones = [...new Set(['America/Toronto', 'Europe/London', ...(S.zones || [])])].slice(0, 6); delete S.city; }
  if (!(S.v >= 3)) { S.cities = [...new Set([...(S.cities || []), 'asmara', 'addis'])].slice(0, 6); S.v = 3; }
  // Everyone gets the team's clocks and weather: Lethbridge, Toronto, UK, Germany, Asmara, Addis Ababa
  if (!(S.v >= 4)) { S.cities = [...TEAM_CITIES]; S.zones = [...new Set([...TEAM_ZONES, ...(S.zones || [])])].slice(0, 6); S.clock = true; S.weather = true; S.hidden = false; S.v = 4; }
  // The clock card always shows the team's zones: Toronto, UK, Germany, Asmara, Addis Ababa (plus any the person added)
  if (!(S.v >= 5)) { S.zones = [...new Set([...TEAM_ZONES, ...(S.zones || [])])].slice(0, 8); S.clock = true; S.v = 5; }

  const save = () => { clearTimeout(saveT); saveT = setTimeout(async () => {
    const r = { settings: S, todos, notes }; store.set(cacheKey, r);
    if (online) { const { error: e } = await db.from('staff_desk').upsert({ user_id: me, ...r }); if (e) console.warn('desk', e.message); }
  }, 600); };

  const first = (state.profile.full_name || '').split(' ')[0] || '';
  const greet = () => { const h = +new Date().toLocaleString('en-CA', { hour: 'numeric', hour12: false, timeZone: 'America/Edmonton' }); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };
  const draw = () => {
    if (S.hidden) { box.innerHTML = `${CSS}<button class="dsk-show" id="dskShow">${icon('layers')} Show My Desk</button>`; box.querySelector('#dskShow').onclick = () => { S.hidden = false; save(); draw(); }; return; }
    box.innerHTML = `${CSS}<div class="dsk-head"><div><b>My Desk</b><small>${greet()}${first ? `, ${esc(first)}` : ''}</small></div>
        <button class="dsk-ib" id="dskSet" title="Choose what is on your desk">${icon('settings')}</button></div>
      <div class="dsk-cards">
      ${S.clock ? `<div class="dk-card dsk-c dsk-clock"><div class="dsk-city">${icon('pin')} Lethbridge, Alberta</div><div class="dsk-big" id="dskNow"></div><div class="dsk-date" id="dskDate"></div><div class="dsk-zones" id="dskZones"></div></div>` : ''}
      ${S.weather ? `<div class="dk-card dsk-c dsk-wx" id="dskWx"><div class="dsk-h">${icon('globe')} Weather</div><div class="dsk-muted">Loading…</div></div>` : ''}
      ${S.daily !== 'off' ? `<div class="dk-card dsk-c dsk-daily" id="dskDaily"><div class="dsk-h">${icon('sparkle')} ${esc(DAILY[S.daily])} of the day</div><div class="dsk-muted">Loading…</div></div>` : ''}
      ${S.todo ? `<div class="dk-card dsk-c"><div class="dsk-h">${icon('checksq')} My to-do<span id="dskLeft"></span></div>
          <form class="dsk-add" id="dskAdd"><input class="input" id="dskNew" placeholder="Add a to-do and press Enter" maxlength="200"><button class="btn btn-sm btn-gold" title="Add">${icon('plus')}</button></form>
          <div class="dsk-todos" id="dskTodos"></div></div>` : ''}
      ${S.notes ? `<div class="dk-card dsk-c"><div class="dsk-h">${icon('note')} Notes<small id="dskNs"></small></div>
          <textarea class="input dsk-notes" id="dskNotes" rows="6" placeholder="Phone numbers, reminders, ideas… only you see this.">${esc(notes)}</textarea></div>` : ''}
      </div>${online ? '' : '<p class="dsk-muted" style="margin-top:8px">Saved on this computer only for now.</p>'}`;
    box.querySelector('#dskSet').onclick = settings;
    if (S.clock) tick();
    if (S.weather) weather();
    if (S.daily !== 'off') daily();
    if (S.todo) drawTodos();
    const nt = box.querySelector('#dskNotes');
    if (nt) nt.oninput = () => { notes = nt.value; box.querySelector('#dskNs').textContent = 'Saving…'; save(); setTimeout(() => { const ns = box.querySelector('#dskNs'); if (ns) ns.textContent = 'Saved'; }, 900); };
    const add = box.querySelector('#dskAdd');
    if (add) add.onsubmit = (e) => { e.preventDefault(); const i = box.querySelector('#dskNew'), t = i.value.trim(); if (!t) return;
      todos = [{ id: Date.now().toString(36), t, done: false }, ...todos].slice(0, 100); i.value = ''; save(); drawTodos(); };
  };

  function tick() {
    clearInterval(timer);
    const paint = () => {
      if (!box.isConnected) return clearInterval(timer);
      const now = new Date(), here = 'America/Edmonton';
      const t = (z, o = {}) => now.toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit', timeZone: z, ...o });
      const n = box.querySelector('#dskNow'); if (!n) return;
      n.textContent = t(here);
      box.querySelector('#dskDate').textContent = `${now.toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric', timeZone: here })} · same time in Calgary`;
      box.querySelectorAll('[data-tzc]').forEach((x) => (x.textContent = t(x.dataset.tzc)));
      const hereDay = now.toLocaleDateString('en-CA', { timeZone: here });
      box.querySelector('#dskZones').innerHTML = (S.zones || []).filter((z) => z !== here).map((z) => {
        const h = +now.toLocaleString('en-CA', { hour: 'numeric', hour12: false, timeZone: z }) % 24, d = now.toLocaleDateString('en-CA', { timeZone: z });
        const off = Math.round((Date.parse(now.toLocaleString('en-US', { timeZone: z })) - Date.parse(now.toLocaleString('en-US', { timeZone: here }))) / 36e5);
        return `<div class="dsk-z"><i class="${h >= 7 && h < 21 ? 'day' : 'night'}" title="${h >= 7 && h < 21 ? 'A good time to call (7 a.m. to 9 p.m. there)' : 'Late night there: better not to call'}"></i><span>${esc(zoneName(z))}</span>
          <em>${d > hereDay ? 'Tomorrow' : d < hereDay ? 'Yesterday' : ''} ${off > 0 ? '+' : ''}${off} h</em><b>${t(z)}</b></div>`; }).join('');
    };
    paint(); timer = setInterval(paint, 20000);
  }

  // Several cities in one request; the first gets the 3-day forecast, the others a line each (with their time if it differs)
  async function weather() {
    const wx = box.querySelector('#dskWx'), ks = (S.cities || []).filter((k) => CITIES[k]);
    if (!ks.length) ks.push('lethbridge');
    const key = `gi_wx2_${ks.join(',')}`;
    let w = store.get(key);
    if (!w || Date.now() - w.at > 30 * 60e3) {
      try {
        const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${ks.map((k) => CITIES[k][1]).join(',')}&longitude=${ks.map((k) => CITIES[k][2]).join(',')}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=4`);
        if (!r.ok) throw new Error(r.status); const d = await r.json(); w = { at: Date.now(), d: Array.isArray(d) ? d : [d] }; store.set(key, w);
      } catch (e) { if (!w) { if (wx?.isConnected) wx.querySelector('.dsk-muted').textContent = 'Weather is not available right now.'; return; } }
    }
    if (!wx?.isConnected) return;
    const [m0, ...rest] = w.d, c = m0.current, dl = m0.daily, [em, txt] = WMO[c.weather_code] || ['🌡️', ''];
    wx.innerHTML = `<div class="dsk-h">${icon('globe')} Weather</div>
      <div class="dsk-wnow"><span class="dsk-wem">${em}</span><div><small class="dsk-wc">${esc(CITIES[ks[0]][0])} · <span data-tzc="${CITIES[ks[0]][3]}">${new Date().toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit', timeZone: CITIES[ks[0]][3] })}</span></small><b>${Math.round(c.temperature_2m)}°C</b><small>${esc(txt)} · feels ${Math.round(c.apparent_temperature)}° · wind ${Math.round(c.wind_speed_10m)} km/h</small></div></div>
      <div class="dsk-wdays">${dl.time.slice(1, 4).map((d, i) => `<div><small>${new Date(d + 'T12:00:00').toLocaleDateString('en-CA', { weekday: 'short' })}</small><span>${(WMO[dl.weather_code[i + 1]] || ['🌡️'])[0]}</span><b>${Math.round(dl.temperature_2m_max[i + 1])}°</b><em>${Math.round(dl.temperature_2m_min[i + 1])}°</em></div>`).join('')}</div>
      ${rest.length ? `<div class="dsk-wrows">${rest.map((x, i) => { const k = ks[i + 1], tz = CITIES[k][3], [e2, t2] = WMO[x.current.weather_code] || ['🌡️', ''];
        return `<div class="dsk-wrow" title="${esc(t2)}"><span><b>${esc(CITIES[k][0])}</b><small data-tzc="${tz}">${new Date().toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit', timeZone: tz })}</small></span>
          <i>${e2}</i><b class="dsk-wt">${Math.round(x.current.temperature_2m)}°</b><small>${Math.round(x.daily.temperature_2m_max[0])}° / ${Math.round(x.daily.temperature_2m_min[0])}°</small></div>`; }).join('')}</div>` : ''}`;
  }

  async function daily() {
    const el = box.querySelector('#dskDaily'), kind = S.daily, key = `gi_daily_${kind}`, n = dayNo();
    let v = store.get(key);
    if (!v || v.day !== dayKey()) {
      try {
        if (kind === 'quote') { const [t, by] = QUOTES[n % QUOTES.length]; v = { text: t, by }; }
        else if (kind === 'bible') { const ref = BIBLE[n % BIBLE.length], r = await (await fetch(`https://bible-api.com/${encodeURIComponent(ref)}?translation=web`)).json();
          v = { text: String(r.text || '').replace(/\s+/g, ' ').trim(), by: `${r.reference} (WEB)` }; }
        else { const ref = QURAN[n % QURAN.length], r = await (await fetch(`https://api.alquran.cloud/v1/ayah/${ref}/en.sahih`)).json();
          v = { text: r.data.text, by: `Quran ${r.data.surah.number}:${r.data.numberInSurah} · ${r.data.surah.englishName}` }; }
        if (!v.text) throw new Error('empty'); v.day = dayKey(); store.set(key, v);
      } catch (e) { if (el?.isConnected) el.querySelector('.dsk-muted').textContent = 'Not available right now. It will try again later.'; return; }
    }
    if (!el?.isConnected) return;
    el.innerHTML = `<div class="dsk-h">${icon('sparkle')} ${esc(DAILY[kind])} of the day</div><blockquote>${esc(v.text)}</blockquote><cite>${esc(v.by)}</cite>`;
  }

  function drawTodos() {
    const list = box.querySelector('#dskTodos'); if (!list) return;
    const open = todos.filter((x) => !x.done).length, done = todos.length - open;
    box.querySelector('#dskLeft').textContent = todos.length ? `${open} left` : '';
    list.innerHTML = todos.length ? todos.map((x) => `<label class="dsk-td${x.done ? ' done' : ''}"><input type="checkbox" data-td="${x.id}" ${x.done ? 'checked' : ''}><span>${esc(x.t)}</span>
        <button type="button" class="dsk-x" data-rm="${x.id}" title="Remove">${icon('x')}</button></label>`).join('')
        + (done ? `<button type="button" class="dsk-clear" id="dskClear">Clear ${done} done</button>` : '')
      : '<div class="dsk-muted">Nothing yet. Your own list: separate from office Tasks.</div>';
    list.onchange = (e) => { const t = todos.find((x) => x.id === e.target.dataset.td); if (!t) return; t.done = e.target.checked;
      todos = [...todos.filter((x) => !x.done), ...todos.filter((x) => x.done)]; save(); drawTodos(); };
    list.onclick = (e) => {
      const rm = e.target.closest('[data-rm]'); if (rm) { e.preventDefault(); todos = todos.filter((x) => x.id !== rm.dataset.rm); save(); drawTodos(); }
      if (e.target.id === 'dskClear') { todos = todos.filter((x) => !x.done); save(); drawTodos(); }
    };
  }

  function settings() {
    const tg = (k, l) => `<label class="dsk-opt"><input type="checkbox" data-s="${k}" ${S[k] ? 'checked' : ''}> ${l}</label>`;
    modal({ title: 'My Desk', body: `<p class="dk-muted" style="margin-top:0">Only you see your desk. Choose what is on it.</p>
        <div class="dsk-opts">${tg('clock', 'Clocks')}${tg('weather', 'Weather')}${tg('todo', 'My to-do')}${tg('notes', 'Notes')}</div>
        <div class="field"><label>Verse or quote of the day</label><select class="input" id="sDaily">${Object.entries(DAILY).map(([k, l]) => `<option value="${k}" ${S.daily === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="field"><label>Weather for <small class="dk-muted">up to 6; the first one checked gets the forecast</small></label><div class="dsk-zsel">${Object.entries(CITIES).map(([k, [l]]) => `<label><input type="checkbox" data-c="${k}" ${(S.cities || []).includes(k) ? 'checked' : ''}> ${l}</label>`).join('')}</div></div>
        <div class="field"><label>Other clocks <small class="dk-muted">Lethbridge time is always shown</small></label><div class="dsk-zsel">${ZONES.slice(1).map(([z, l]) => `<label><input type="checkbox" data-z="${z}" ${(S.zones || []).includes(z) ? 'checked' : ''}> ${l}</label>`).join('')}</div></div>`,
      actions: [{ label: 'Hide My Desk', onClick: () => { S.hidden = true; save(); draw(); } }, { label: 'Cancel' },
        { label: 'Save', cls: 'btn-gold', onClick: (m) => {
          m.querySelectorAll('[data-s]').forEach((c) => (S[c.dataset.s] = c.checked));
          S.daily = m.querySelector('#sDaily').value; S.cities = [...m.querySelectorAll('[data-c]:checked')].map((c) => c.dataset.c).slice(0, 6);
          S.zones = [...m.querySelectorAll('[data-z]:checked')].map((c) => c.dataset.z).slice(0, 8);
          save(); draw(); toast('Desk updated');
        } }] });
  }

  try { draw(); } catch (e) { fail(e); }
}

const CSS = `<style>
.dsk-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;color:#fff}.dsk-head b{display:block;font-family:var(--serif);font-size:22px}
.dsk-head small{color:#E9D8AE;font-size:13px}.dsk-ib{width:36px;height:36px;border-radius:50%;border:1px solid rgba(255,255,255,.25);background:rgba(255,255,255,.08);color:#fff;display:grid;place-items:center;cursor:pointer}
.dsk-ib svg{width:17px;height:17px}.dsk-ib:hover{background:rgba(255,255,255,.18)}
.dsk-cards{display:grid;gap:14px;grid-template-columns:1fr}
.dsk-c{padding:16px 18px}.dsk-h{display:flex;gap:6px;align-items:center;font-weight:700;color:#0B2A5C;font-size:14px;margin-bottom:10px}.dsk-h svg{width:16px;height:16px;color:#B8861F}
.dsk-h span,.dsk-h small{margin-left:auto;font-size:12px;font-weight:600;color:#667085}.dsk-muted{color:#667085;font-size:12.5px}
.dsk-clock{text-align:center;background:linear-gradient(160deg,#0B2A5C,#163B7A) !important;color:#fff !important;border:0 !important}
.dsk-city{display:inline-flex;gap:5px;align-items:center;font-size:11.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#F7D47F !important;margin-bottom:2px}.dsk-city svg{width:13px;height:13px}
.dsk-big{font-family:var(--serif);font-size:44px;font-weight:700;letter-spacing:.01em;line-height:1.05;color:#fff !important}.dsk-date{color:#F2C462 !important;font-size:13.5px;font-weight:600;margin:4px 0 10px}
.dsk-clock .dsk-z span,.dsk-clock .dsk-z b{color:#fff !important}.dsk-clock .dsk-z em{color:#C9D3E6 !important}
.dsk-zones{display:flex;flex-direction:column;gap:6px;text-align:left}
.dsk-z{display:flex;gap:8px;align-items:center;background:rgba(255,255,255,.12);border-radius:10px;padding:7px 10px;font-size:13px}.dsk-z span{flex:1}
.dsk-z em{font-style:normal;font-size:11.5px;color:#B9C2D3}.dsk-z b{font-variant-numeric:tabular-nums;min-width:66px;text-align:right}
.dsk-z i{width:9px;height:9px;border-radius:50%;flex:none}.dsk-z i.day{background:#F2C462;box-shadow:0 0 6px #F2C462}.dsk-z i.night{background:#7C8DB5}
.dsk-wnow{display:flex;gap:12px;align-items:center}.dsk-wem{font-size:40px;line-height:1}.dsk-wnow b{display:block;font-size:28px;color:#0B2A5C}.dsk-wnow small{color:#475467;font-size:12.5px}
.dsk-wdays{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:12px}.dsk-wdays div{background:#F7F2E7;border-radius:10px;padding:7px 4px;text-align:center;display:flex;flex-direction:column;gap:1px}
.dsk-wdays small{font-size:11.5px;color:#667085;font-weight:600}.dsk-wdays span{font-size:20px}.dsk-wdays b{color:#0B2A5C;font-size:13.5px}.dsk-wdays em{font-style:normal;color:#667085;font-size:12px}
.dsk-wc{display:block;font-weight:700;color:#B8861F !important;font-size:12px !important}
.dsk-wrows{display:flex;flex-direction:column;gap:6px;margin-top:10px;border-top:1px solid #F0E9DA;padding-top:10px}
.dsk-wrow{display:flex;gap:8px;align-items:center;font-size:13px}.dsk-wrow>span{flex:1;display:flex;gap:6px;align-items:baseline}.dsk-wrow>span b{color:#0B2A5C}
.dsk-wrow>span small{color:#667085;font-size:11.5px}.dsk-wrow i{font-style:normal;font-size:18px}.dsk-wt{color:#0B2A5C;font-size:15px;min-width:34px;text-align:right}.dsk-wrow>small{color:#667085;font-size:12px;min-width:62px;text-align:right}
.dsk-daily blockquote{margin:0;font-family:var(--serif);font-size:16px;line-height:1.5;color:#1C2333;border-left:3px solid #E2AE45;padding-left:12px}
.dsk-daily cite{display:block;margin-top:8px;font-style:normal;font-size:12.5px;font-weight:700;color:#B8861F}
.dsk-add{display:flex;gap:6px;margin-bottom:8px}.dsk-add .input{flex:1;min-width:0}
.dsk-todos{display:flex;flex-direction:column;gap:2px;max-height:300px;overflow:auto}
.dsk-td{display:flex;gap:8px;align-items:flex-start;padding:6px 4px;border-radius:8px;cursor:pointer;font-size:13.5px;color:#1C2333}.dsk-td:hover{background:#FAF6EC}
.dsk-td input{margin-top:3px;accent-color:#0B2A5C}.dsk-td span{flex:1;word-break:break-word}.dsk-td.done span{text-decoration:line-through;color:#98A2B3}
.dsk-x{border:0;background:none;color:#98A2B3;cursor:pointer;padding:2px;opacity:0}.dsk-td:hover .dsk-x{opacity:1}.dsk-x svg{width:14px;height:14px}
.dsk-clear{border:0;background:none;color:#475467;font-size:12px;font-weight:600;cursor:pointer;text-align:left;padding:6px 4px}
.dsk-notes{resize:vertical;font-size:13.5px;line-height:1.5;background:#FFFDF7 !important}
.dsk-show{display:inline-flex;gap:6px;align-items:center;border:1px solid rgba(255,255,255,.25);background:rgba(255,255,255,.08);color:#fff;border-radius:99px;padding:8px 14px;cursor:pointer;font:inherit;font-size:13px}.dsk-show svg{width:15px;height:15px}
.dsk-opts{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px}.dsk-opt{display:flex;gap:8px;align-items:center;border:1px solid var(--line);border-radius:10px;padding:8px 10px;cursor:pointer}
.dsk-zsel{display:grid;grid-template-columns:1fr 1fr;gap:4px 12px;max-height:200px;overflow:auto;font-size:13.5px}.dsk-zsel label{display:flex;gap:6px;align-items:center}
</style>`;
