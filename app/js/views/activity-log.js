// Activity Log: sign-ins, active time and every page opened and button/link clicked in the dashboard, to the second.
// The owner (staff.manage) sees the whole team and each person; everyone else sees only their own record.
// What people type is never recorded. Kept 13 months. Excel and PDF reports for any period.
import { db, state, can, esc, icon, fail, fmtDate, avatarHtml, rpc, ROLE_LABEL } from '../core.js';
import { abDate } from '../calls-common.js';

const TZ = 'America/Edmonton';
const KIND = { open: 'Opened the dashboard', page: 'Opened page', click: 'Clicked', away: 'Left the tab / app', back: 'Came back', idle: 'Idle (no activity 5 min)', active: 'Active again', signout: 'Signed out' };
const KIND_SHORT = { open: 'Sign-in / open', page: 'Page', click: 'Click', away: 'Away', back: 'Back', idle: 'Idle', active: 'Active', signout: 'Sign-out' };
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const pad = (n) => String(n).padStart(2, '0');
const parts = (d) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(d)).map((p) => [p.type, p.value]));
const abStart = (day) => { const g = new Date(day + 'T00:00:00Z'), p = parts(g); const off = Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute) - g.getTime(); return new Date(g.getTime() - off).toISOString(); };
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const dayOf = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: TZ });
const hourOf = (t) => +parts(t).hour;
const clockS = (t) => (t ? new Date(t).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit', second: '2-digit', timeZone: TZ }) : '');
const clock = (t) => (t ? new Date(t).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit', timeZone: TZ }) : '');
const dur = (s) => { s = Math.round(s || 0); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h} h ${pad(m)} min` : s >= 60 ? `${m} min` : `${s} s`; };
const hrs = (s) => Math.round((s || 0) / 36) / 100;
const staffList = () => state.staff.filter((s) => s.active && /@gracefulimmigration\.ca$/i.test(s.email || ''));
const personOf = (id) => state.staff.find((s) => s.id === id) || {};
const nameOf = (id) => personOf(id).full_name || personOf(id).email || '—';
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function periods() {
  const t = abDate(), dow = (new Date(t + 'T12:00:00').getDay() + 6) % 7, mon = addDays(t, -dow), ms = t.slice(0, 8) + '01', lme = addDays(ms, -1);
  return { today: ['Today', t, t], yesterday: ['Yesterday', addDays(t, -1), addDays(t, -1)], week: ['This week', mon, t], lastweek: ['Last week', addDays(mon, -7), addDays(mon, -1)],
    month: ['This month', ms, t], lastmonth: ['Last month', lme.slice(0, 8) + '01', lme] };
}

async function allEvents(user, from, to, max = 60000) {
  const out = [], f = abStart(from), t = abStart(addDays(to, 1));
  for (let i = 0; ; i += 1000) {
    const { data, error } = await db.from('activity_events').select('at, kind, page, label, target, session_id').eq('user_id', user).gte('at', f).lt('at', t).order('at').order('id').range(i, i + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000 || out.length >= max) break;
  }
  return out;
}
function signins(sessions) {
  const m = {};
  for (const s of sessions || []) {
    const k = s.auth_session || s.id;
    const x = m[k] = m[k] || { at: s.signed_in_at || s.started_at, device: s.device, active: 0, visits: 0, last: s.last_seen_at, first: s.started_at };
    x.active += s.active_seconds; x.visits += 1; if (s.last_seen_at > x.last) x.last = s.last_seen_at; if (s.started_at < x.first) x.first = s.started_at;
  }
  return Object.values(m).sort((a, b) => (a.at < b.at ? 1 : -1));
}
async function personData(user, from, to) {
  const [rep, ev] = await Promise.all([rpc('work_report', { p_user: user, p_from: from, p_to: to }), allEvents(user, from, to)]);
  const sessions = rep.sessions || [], hours = Array(24).fill(0), pages = {};
  for (const e of ev) { if (e.kind === 'click') hours[hourOf(e.at)]++; if (e.kind === 'page' && e.label) pages[e.label] = (pages[e.label] || 0) + 1; }
  const time = {}; for (const s of sessions) for (const [p, n] of Object.entries(s.pages || {})) time[p] = (time[p] || 0) + n;
  return { sessions, events: ev, signins: signins(sessions), hours, pages, time, active: sessions.reduce((n, s) => n + s.active_seconds, 0),
    clicks: ev.filter((e) => e.kind === 'click').length, pageViews: ev.filter((e) => e.kind === 'page').length,
    first: sessions.length ? sessions.reduce((a, s) => (s.started_at < a ? s.started_at : a), sessions[0].started_at) : null,
    last: sessions.length ? sessions.reduce((a, s) => (s.last_seen_at > a ? s.last_seen_at : a), sessions[0].last_seen_at) : null,
    days: new Set(sessions.filter((s) => s.active_seconds > 0).map((s) => dayOf(s.started_at))).size };
}

export async function render(el) {
  const me = state.profile, boss = can('staff.manage'), P = periods();
  let per = sessionStorage.getItem('gi_al_per') || 'today', who = boss ? 'team' : me.id, from = P[per]?.[1] || P.today[1], to = P[per]?.[2] || P.today[2];
  if (!P[per]) per = 'custom';
  let kind = 'all', q = '', shown = 400, data = null, team = null;
  el.innerHTML = `<div class="toolbar">
      ${boss ? `<select class="input" id="who" style="max-width:260px"><option value="team">Whole team (overview)</option>${staffList().map((s) => `<option value="${s.id}">${esc(s.full_name || s.email)}${s.id === me.id ? ' (me)' : ''}</option>`).join('')}</select>` : ''}
      <div class="seg" id="per">${Object.entries(P).map(([k, [l]]) => `<button data-k="${k}">${l}</button>`).join('')}<button data-k="custom">Dates</button></div>
      <span id="range" style="display:flex;gap:6px;align-items:center"><input class="input" type="date" id="from" style="max-width:160px"> to <input class="input" type="date" id="to" style="max-width:160px"></span>
      <div class="grow"></div><span class="pf-kind open" id="live" title="Refreshes every 20 seconds while the period includes today">● Live</span><button class="btn" id="xl">${icon('file')} Excel</button><button class="btn btn-gold" id="pdf">${icon('file')} PDF report</button></div>
    <div class="alert info">${boss ? 'Every page opened and every button or link clicked in the dashboard is recorded with the date and time to the second, plus sign-ins, time away and idle time. What people type is never recorded. Staff were told about this when they signed in, and each person can see their own record here.' : 'This is your own activity record: pages you opened and buttons and links you clicked, with the time. What you type is never recorded. The owner can also see it.'} Times are Alberta time.</div>
    <div id="body"><div class="loading" style="min-height:160px"><div class="spin"></div></div></div>`;
  const $ = (s) => el.querySelector(s);
  const sync = () => { el.querySelectorAll('#per button').forEach((b) => b.classList.toggle('on', b.dataset.k === per)); $('#from').value = from; $('#to').value = to; if (boss) $('#who').value = who; };
  $('#per').onclick = (e) => { const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return; per = k; sessionStorage.setItem('gi_al_per', k); if (P[k]) [, from, to] = P[k]; sync(); if (k !== 'custom') load(); else $('#from').focus(); };
  $('#from').onchange = $('#to').onchange = () => { per = 'custom'; from = $('#from').value || from; to = $('#to').value || to; if (from > to) [from, to] = [to, from]; sync(); load(); };
  if (boss) $('#who').onchange = (e) => { who = e.target.value; load(); };
  $('#xl').onclick = (e) => xlsx(e.currentTarget);
  $('#pdf').onclick = (e) => pdf(e.currentTarget);

  let seq = 0;
  async function load(silent) {
    const my = ++seq;
    if (!silent) { shown = 400; $('#body').innerHTML = '<div class="loading" style="min-height:160px"><div class="spin"></div></div>'; }
    const y = window.scrollY;
    try {
      if (who === 'team') {
        const [sum, on] = await Promise.all([rpc('activity_summary', { p_from: from, p_to: to }), db.from('work_sessions').select('user_id').gte('last_seen_at', new Date(Date.now() - 150e3).toISOString())]);
        team = { rows: sum || [], online: new Set((on.data || []).map((r) => r.user_id)) };
      } else data = await personData(who, from, to);
      if (my !== seq) return;
      who === 'team' ? drawTeam() : drawPerson();
      if (silent) window.scrollTo(0, y);
      $('#live').textContent = `● Live · ${new Date().toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit', second: '2-digit' })}`;
    } catch (err) { if (my === seq) $('#body').innerHTML = `<div class="alert err">${esc(err.message)}</div>`; }
  }

  function heat(rows) {
    const h = {}; let max = 1;
    for (const r of rows) for (const [k, n] of Object.entries(r.heat || {})) { h[k] = (h[k] || 0) + n; max = Math.max(max, h[k]); }
    return `<div class="pf-heat"><span></span>${Array.from({ length: 24 }, (_, i) => `<span>${i % 3 === 0 ? (i % 12 || 12) + (i < 12 ? 'a' : 'p') : ''}</span>`).join('')}
      ${DOW.map((d, di) => `<span style="text-align:left">${d}</span>${Array.from({ length: 24 }, (_, hr) => { const n = h[`${di + 1}-${hr}`] || 0, a = n ? 0.15 + 0.85 * (n / max) : 0;
        return `<i title="${d} ${hr}:00 – ${n} clicks" style="${n ? `background:rgba(201,147,46,${a.toFixed(2)})` : ''}"></i>`; }).join('')}`).join('')}</div>`;
  }

  function drawTeam() {
    const rows = team.rows, tot = (k) => rows.reduce((n, r) => n + Number(r[k] || 0), 0), maxA = Math.max(1, ...rows.map((r) => r.active_seconds));
    $('#body').innerHTML = `<div class="pf-strip">
        <div class="pf-tile">${icon('clock')}<div><small>Team active time</small><b>${dur(tot('active_seconds'))}</b></div></div>
        <div class="pf-tile">${icon('users')}<div><small>Online now</small><b>${team.online.size}</b><span class="pf-sub">${[...team.online].map(nameOf).join(', ') || 'nobody'}</span></div></div>
        <div class="pf-tile">${icon('shield')}<div><small>Sign-ins</small><b>${tot('signins')}</b></div></div>
        <div class="pf-tile">${icon('pulse')}<div><small>Clicks</small><b>${tot('clicks').toLocaleString('en-CA')}</b></div></div>
        <div class="pf-tile">${icon('layers')}<div><small>Pages opened</small><b>${tot('pages').toLocaleString('en-CA')}</b></div></div></div>
      <div class="card" style="margin-bottom:16px"><div class="card-h"><h3>${icon('users')} Team</h3><small style="color:#667085">Click a person for their full timeline</small></div><div class="table-wrap"><table class="t">
        <thead><tr><th>Person</th><th>Active time</th><th>Days</th><th>Sign-ins</th><th>Clicks</th><th>Pages</th><th>First seen</th><th>Last seen</th></tr></thead><tbody>
        ${rows.map((r) => { const p = personOf(r.user_id); return `<tr class="pf-row" data-u="${r.user_id}"><td><div class="cell-name">${avatarHtml(p, 'avatar')}<div><b><span class="pf-dot${team.online.has(r.user_id) ? ' on' : ''}" title="${team.online.has(r.user_id) ? 'Online now' : 'Offline'}"></span>${esc(p.full_name || p.email || '')}</b><small style="display:block;color:#667085">${esc(p.job_title || ROLE_LABEL[p.role] || '')}</small></div></div></td>
          <td style="min-width:160px"><b>${dur(r.active_seconds)}</b><div class="pf-bar" style="margin-top:5px"><i style="width:${Math.round((r.active_seconds / maxA) * 100)}%;--c1:#F2C462;--c2:#C9932E"></i></div></td>
          <td>${r.days}</td><td>${r.signins}</td><td>${Number(r.clicks).toLocaleString('en-CA')}</td><td>${r.pages}</td>
          <td>${r.first_seen ? `${fmtDate(r.first_seen, { month: 'short', day: 'numeric' })} <small>${clock(r.first_seen)}</small>` : '—'}</td><td>${r.last_seen ? `${fmtDate(r.last_seen, { month: 'short', day: 'numeric' })} <small>${clock(r.last_seen)}</small>` : '—'}</td></tr>`; }).join('')}</tbody></table></div></div>
      <div class="card"><div class="card-h"><h3>${icon('calendar')} When the team works</h3><small style="color:#667085">Clicks by day and hour (Alberta time)</small></div><div class="card-b">${heat(rows)}</div></div>`;
    $('#body').querySelectorAll('[data-u]').forEach((r) => r.onclick = () => { who = r.dataset.u; sync(); load(); });
  }

  function drawPerson() {
    const d = data, p = personOf(who).id ? personOf(who) : me, maxH = Math.max(1, ...d.hours);
    const topPages = Object.entries(d.time).sort((a, b) => b[1] - a[1]).slice(0, 10), maxT = topPages[0]?.[1] || 1;
    $('#body').innerHTML = `<div class="card" style="margin-bottom:16px"><div class="card-b pf-head">${avatarHtml(p, 'avatar')}<div style="flex:1"><h2>${esc(p.full_name || p.email)}</h2><p>${esc(p.job_title || ROLE_LABEL[p.role] || '')} · ${fmtDate(from)}${from !== to ? ' – ' + fmtDate(to) : ''}</p></div></div></div>
      <div class="pf-strip">
        <div class="pf-tile">${icon('clock')}<div><small>Active time</small><b>${dur(d.active)}</b><span class="pf-sub">${d.days} day${d.days === 1 ? '' : 's'}</span></div></div>
        <div class="pf-tile">${icon('shield')}<div><small>Sign-ins</small><b>${d.signins.length}</b><span class="pf-sub">${d.sessions.length} visit${d.sessions.length === 1 ? '' : 's'}</span></div></div>
        <div class="pf-tile">${icon('pulse')}<div><small>Clicks</small><b>${d.clicks.toLocaleString('en-CA')}</b></div></div>
        <div class="pf-tile">${icon('layers')}<div><small>Pages opened</small><b>${d.pageViews}</b></div></div>
        <div class="pf-tile">${icon('calendar')}<div><small>First / last seen</small><b style="font-size:16px">${d.first ? clock(d.first) : '—'} → ${d.last ? clock(d.last) : '—'}</b><span class="pf-sub">${d.first ? fmtDate(d.first, { month: 'short', day: 'numeric' }) + (dayOf(d.first) !== dayOf(d.last) ? ' – ' + fmtDate(d.last, { month: 'short', day: 'numeric' }) : '') : ''}</span></div></div></div>
      <div class="pf-2col" style="margin-bottom:16px">
        <div class="card"><div class="card-h"><h3>${icon('bars')} Clicks by hour</h3><small style="color:#667085">Alberta time</small></div><div class="card-b"><div class="pf-hours">${d.hours.map((n, h) => `<div title="${h}:00 – ${n} clicks"><i style="height:${Math.round((n / maxH) * 100)}%"></i><small>${h % 3 === 0 ? (h % 12 || 12) + (h < 12 ? 'a' : 'p') : ''}</small></div>`).join('')}</div></div></div>
        <div class="card"><div class="card-h"><h3>${icon('layers')} Where the time went</h3></div><div class="card-b">${topPages.length ? topPages.map(([pg, n]) => `<div style="margin:0 0 9px"><div style="display:flex;justify-content:space-between;font-size:13px"><b>${esc(pg)}</b><span>${dur(n)}</span></div><div class="pf-bar"><i style="width:${Math.max(3, Math.round((n / maxT) * 100))}%"></i></div></div>`).join('') : '<div style="color:#667085">No active time in this period.</div>'}</div></div></div>
      <div class="card" style="margin-bottom:16px"><div class="card-h"><h3>${icon('shield')} Sign-ins</h3></div><div class="table-wrap">${d.signins.length ? `<table class="t"><thead><tr><th>Signed in</th><th>Device</th><th>Last seen</th><th>Active time</th><th>Visits</th></tr></thead><tbody>
        ${d.signins.map((s) => `<tr><td><b>${fmtDate(s.at, { weekday: 'short', month: 'short', day: 'numeric' })}</b> ${clockS(s.at)}</td><td>${esc(s.device || '')}</td><td>${fmtDate(s.last, { month: 'short', day: 'numeric' })} ${clockS(s.last)}</td><td><b>${dur(s.active)}</b></td><td>${s.visits}</td></tr>`).join('')}</tbody></table>` : `<div class="empty">${icon('shield')}<div>No sign-ins in this period.</div></div>`}</div></div>
      <div class="card"><div class="card-h"><h3>${icon('pulse')} Every action</h3><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <div class="seg" id="kind">${[['all', 'All'], ['click', 'Clicks'], ['page', 'Pages'], ['session', 'Sign-in, away, idle']].map(([k, l]) => `<button data-k="${k}" class="${kind === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        <input class="input" id="q" placeholder="Search page or button" style="max-width:220px" value="${esc(q)}"></div></div><div class="table-wrap" id="evs"></div></div>`;
    $('#kind').onclick = (e) => { const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return; kind = k; shown = 400; el.querySelectorAll('#kind button').forEach((b) => b.classList.toggle('on', b.dataset.k === k)); drawEvents(); };
    $('#q').oninput = (e) => { q = e.target.value.trim().toLowerCase(); shown = 400; drawEvents(); };
    drawEvents();
  }
  const filtered = () => data.events.filter((e) => (kind === 'all' || (kind === 'session' ? !['click', 'page'].includes(e.kind) : e.kind === kind))
    && (!q || `${e.page || ''} ${e.label || ''}`.toLowerCase().includes(q))).slice().reverse();
  function drawEvents() {
    const list = filtered(), part = list.slice(0, shown);
    let lastDay = '', html = '';
    for (const e of part) {
      const day = dayOf(e.at);
      if (day !== lastDay) { html += `<tr class="pf-dayh"><td colspan="4">${fmtDate(day, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</td></tr>`; lastDay = day; }
      html += `<tr><td style="white-space:nowrap"><b>${clockS(e.at)}</b></td><td><span class="pf-kind ${e.kind}">${KIND_SHORT[e.kind] || e.kind}</span></td><td>${esc(e.page || '')}</td><td>${e.kind === 'click' ? esc(e.label || '') : e.kind === 'page' ? '' : esc(KIND[e.kind] || '')}${e.kind === 'click' && e.target ? ` <small style="color:#98A2B3">${esc(e.target)}</small>` : ''}</td></tr>`;
    }
    $('#evs').innerHTML = list.length ? `<table class="t pf-ev"><thead><tr><th>Time</th><th>Action</th><th>Page</th><th>Clicked / detail</th></tr></thead><tbody>${html}</tbody></table>
      ${list.length > shown ? `<div style="padding:12px;text-align:center"><button class="btn btn-sm" id="more">Show more (${(list.length - shown).toLocaleString('en-CA')} older)</button></div>` : ''}`
      : `<div class="empty">${icon('pulse')}<div>Nothing recorded${q || kind !== 'all' ? ' that matches' : ' in this period'}.</div></div>`;
    $('#more')?.addEventListener('click', () => { shown += 1000; drawEvents(); });
  }

  // ── exports ──
  const periodLabel = () => `${from}${from !== to ? ` to ${to}` : ''}`;
  const evRow = (e, name) => [...(name ? [name] : []), dayOf(e.at), new Date(e.at).toLocaleDateString('en-CA', { weekday: 'short', timeZone: TZ }), clockS(e.at), KIND[e.kind] || e.kind, e.page || '', e.kind === 'click' ? e.label || '' : '', e.target || ''];
  async function people() {
    const list = who === 'team' ? staffList() : [personOf(who).id ? personOf(who) : me];
    const out = []; for (const p of list) out.push([p, p.id === who && data ? data : await personData(p.id, from, to)]);
    return out;
  }
  async function xlsx(btn) {
    const old = btn.innerHTML; btn.disabled = true; btn.innerHTML = 'Preparing…';
    try {
      const { downloadXlsx } = await import('../fin.js'), list = await people(), many = list.length > 1, nm = (p) => p.full_name || p.email;
      await downloadXlsx(`activity-${many ? 'team' : slug(nm(list[0][0]))}-${from}${from !== to ? '-to-' + to : ''}.xlsx`, [
        ['Summary', [['Graceful Immigration Consultant Inc. — Staff activity report'], [`Period: ${periodLabel()} (Alberta time)`], [`Downloaded ${new Date().toLocaleString('en-CA')} by ${nm(me)}`],
          ['Active time = dashboard on screen and in front, with mouse or keyboard use in the last 5 minutes. Typing is never recorded.'], [],
          ['Person', 'Role', 'Active hours', 'Active time', 'Days worked', 'Sign-ins', 'Visits', 'Clicks', 'Pages opened', 'First seen', 'Last seen'],
          ...list.map(([p, d]) => [nm(p), p.job_title || ROLE_LABEL[p.role] || '', hrs(d.active), dur(d.active), d.days, d.signins.length, d.sessions.length, d.clicks, d.pageViews,
            d.first ? `${dayOf(d.first)} ${clockS(d.first)}` : '', d.last ? `${dayOf(d.last)} ${clockS(d.last)}` : ''])], [26, 16, 12, 14, 11, 9, 8, 9, 12, 22, 22]],
        ['Sign-ins', [[...(many ? ['Person'] : []), 'Signed in (date)', 'Time', 'Device', 'Last seen', 'Active hours', 'Active time', 'Visits'],
          ...list.flatMap(([p, d]) => d.signins.slice().reverse().map((s) => [...(many ? [nm(p)] : []), dayOf(s.at), clockS(s.at), s.device || '', `${dayOf(s.last)} ${clockS(s.last)}`, hrs(s.active), dur(s.active), s.visits]))],
          [...(many ? [24] : []), 15, 13, 20, 24, 12, 14, 8]],
        ['Clicks by hour', [[...(many ? ['Person'] : []), ...Array.from({ length: 24 }, (_, h) => `${pad(h)}:00`)], ...list.map(([p, d]) => [...(many ? [nm(p)] : []), ...d.hours])], [...(many ? [24] : []), ...Array(24).fill(7)]],
        ['Every action', [[...(many ? ['Person'] : []), 'Date', 'Day', 'Time', 'Action', 'Page', 'Clicked', 'Element'],
          ...list.flatMap(([p, d]) => d.events.map((e) => evRow(e, many ? nm(p) : null)))], [...(many ? [24] : []), 12, 7, 13, 24, 24, 40, 30]],
      ]);
    } catch (err) { fail(err); }
    btn.disabled = false; btn.innerHTML = old;
  }
  async function pdf(btn) {
    const old = btn.innerHTML; btn.disabled = true; btn.innerHTML = 'Preparing…';
    try {
      const { pdfReport } = await import('../report-pdf.js'), list = await people(), many = list.length > 1, nm = (p) => p.full_name || p.email;
      const tot = (f) => list.reduce((n, [, d]) => n + f(d), 0), CAP = 2500;
      const blocks = [{ type: 'kpis', items: [['Active time', dur(tot((d) => d.active))], ['Sign-ins', String(tot((d) => d.signins.length))], ['Clicks', tot((d) => d.clicks).toLocaleString('en-CA')], ['Pages opened', String(tot((d) => d.pageViews))]] }];
      if (many) {
        blocks.push({ type: 'heading', text: 'Team summary' }, { type: 'table', head: ['Person', 'Active time', 'Days', 'Sign-ins', 'Clicks', 'Pages', 'First seen', 'Last seen'],
          body: list.map(([p, d]) => [nm(p), dur(d.active), String(d.days), String(d.signins.length), String(d.clicks), String(d.pageViews), d.first ? `${dayOf(d.first)} ${clock(d.first)}` : '', d.last ? `${dayOf(d.last)} ${clock(d.last)}` : '']) },
        { type: 'bars', title: 'Active hours per person', items: list.map(([p, d]) => [(p.full_name || p.email).split(' ')[0], hrs(d.active), `${hrs(d.active)} h`]) });
      }
      for (const [p, d] of list) {
        if (many && !d.sessions.length && !d.events.length) continue;
        if (many) blocks.push({ type: 'pagebreak' });
        blocks.push({ type: 'heading', text: nm(p), sub: `${dur(d.active)} active · ${d.signins.length} sign-ins · ${d.clicks} clicks` });
        blocks.push({ type: 'bars', title: 'Clicks by hour (Alberta time)', items: d.hours.map((n, h) => [h % 2 === 0 ? String(h) : '', n, n ? String(n) : '']) });
        if (d.signins.length) blocks.push({ type: 'table', head: ['Signed in', 'Device', 'Last seen', 'Active time', 'Visits'], body: d.signins.map((s) => [`${dayOf(s.at)} ${clockS(s.at)}`, s.device || '', `${dayOf(s.last)} ${clockS(s.last)}`, dur(s.active), String(s.visits)]) });
        const ev = d.events.slice(-CAP);
        if (ev.length) blocks.push({ type: 'heading', text: 'Every action', sub: d.events.length > CAP ? `Last ${CAP} of ${d.events.length}: the Excel file has all` : `${d.events.length} recorded` },
          { type: 'table', head: ['Date', 'Time', 'Action', 'Page', 'Clicked'], fontSize: 7.2, widths: { 0: 20, 1: 22, 2: 30 }, body: ev.map((e) => [dayOf(e.at), clockS(e.at), KIND[e.kind] || e.kind, e.page || '', e.kind === 'click' ? e.label || '' : '']) });
      }
      blocks.push({ type: 'text', text: 'Active time counts only when the dashboard is on screen and in front, with mouse or keyboard use in the last 5 minutes. Clicks record the name of the button or link, never what was typed.' });
      await pdfReport({ title: 'Staff Activity Report', subtitle: `${many ? 'Whole team' : nm(list[0][0])} · ${periodLabel()} (Alberta time)`, file: `activity-${many ? 'team' : slug(nm(list[0][0]))}-${from}${from !== to ? '-to-' + to : ''}.pdf`, by: nm(me), blocks });
    } catch (err) { fail(err); }
    btn.disabled = false; btn.innerHTML = old;
  }

  // Live: refresh every 20 s while this page is open and the period includes today (not while searching a timeline).
  const live = setInterval(() => {
    if (!el.isConnected) return clearInterval(live);
    if (document.visibilityState === 'visible' && to >= abDate() && !(who !== 'team' && q) && !document.querySelector('.modal')) load(true);
  }, 20000);

  sync(); load();
}
