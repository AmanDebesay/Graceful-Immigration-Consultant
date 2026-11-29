// Business Settings → Booking hours: when clients can book a consultation on the website.
// The website offers only these hours, minus anything marked Busy, Tentative or Away in the RCIC's Outlook calendar.
import { db, esc, icon, toast, fail } from '../core.js';

const DAYS = [[1, 'Monday'], [2, 'Tuesday'], [3, 'Wednesday'], [4, 'Thursday'], [5, 'Friday'], [6, 'Saturday'], [0, 'Sunday']];
const DEF = { days: { 1: [['09:00', '17:00']], 2: [['09:00', '17:00']], 3: [['09:00', '17:00']], 4: [['09:00', '17:00']], 5: [['09:00', '17:00']] }, lead_hours: 12, ahead_days: 60, buffer_min: 15, step_min: 30, holidays: true, closed: [] };
const hm = (s) => { const [h, m] = String(s).split(':').map(Number); return (h || 0) * 60 + (m || 0); };
const t12 = (s) => { const m = hm(s), h = Math.floor(m / 60); return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };

export async function bookingHours(el) {
  const { data, error } = await db.from('org_settings').select('booking_rules').eq('id', 1).single();
  if (error) { el.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
  const r = { ...DEF, ...(data.booking_rules || {}) };
  const days = Object.fromEntries(DAYS.map(([d]) => [d, (r.days?.[d] || []).map((x) => [...x])]));
  let closed = [...(r.closed || [])].sort();

  el.innerHTML = `<div class="alert info">${icon('calendar')} The website booking calendar shows <b>only these hours</b>, and removes any time that is <b>Busy, Tentative or Away in your Outlook calendar</b>.
      To block time (a hearing, lunch, a day off), add it to Outlook as Busy: it disappears from the website within a minute. Booked consultations go into Outlook automatically, so the same time cannot be booked twice.</div>
    <div class="pf-2col"><div class="card"><div class="card-h"><h3>${icon('clock')} Weekly hours (Alberta time)</h3></div><div class="card-b" id="days"></div></div>
    <div><div class="card" style="margin-bottom:16px"><div class="card-h"><h3>${icon('settings')} Booking rules</h3></div><div class="card-b">
      <div class="field"><label>Minimum notice before a booking</label><select class="input" id="lead">${[[0, 'None'], [2, '2 hours'], [4, '4 hours'], [12, '12 hours'], [24, '1 day'], [48, '2 days'], [72, '3 days']].map(([v, l]) => `<option value="${v}" ${+r.lead_hours === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field"><label>How far ahead clients can book</label><select class="input" id="ahead">${[[14, '2 weeks'], [30, '1 month'], [60, '2 months'], [90, '3 months'], [180, '6 months']].map(([v, l]) => `<option value="${v}" ${+r.ahead_days === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field"><label>Free time between appointments</label><select class="input" id="buf">${[0, 5, 10, 15, 30, 45, 60].map((v) => `<option value="${v}" ${+r.buffer_min === v ? 'selected' : ''}>${v ? v + ' min' : 'None'}</option>`).join('')}</select></div>
      <div class="field"><label>Start times offered every</label><select class="input" id="step">${[15, 30, 60].map((v) => `<option value="${v}" ${+r.step_min === v ? 'selected' : ''}>${v} min (e.g. 9:00, ${v === 15 ? '9:15' : v === 30 ? '9:30' : '10:00'}…)</option>`).join('')}</select></div>
      <label class="chip" style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="hol" ${r.holidays !== false ? 'checked' : ''}> Closed on Alberta statutory holidays</label></div></div>
    <div class="card"><div class="card-h"><h3>${icon('calendar')} Closed dates</h3></div><div class="card-b">
      <div style="display:flex;gap:8px;margin-bottom:10px"><input class="input" type="date" id="cd"><button class="btn btn-sm" id="cadd">${icon('plus')} Add</button></div><div id="clist"></div>
      <p class="pf-hint" style="margin-top:8px">For a vacation you can also just add an all-day “Away” event in Outlook.</p></div></div></div></div>
    <div class="toolbar" style="margin-top:16px"><div class="grow"></div><a class="btn" href="../public/book.html" target="_blank" rel="noopener">${icon('external')} Open the booking page</a><button class="btn btn-gold" id="save">${icon('check')} Save booking hours</button></div>`;
  const $ = (s) => el.querySelector(s);

  function drawDays() {
    $('#days').innerHTML = DAYS.map(([d, name]) => {
      const rs = days[d];
      return `<div style="display:grid;grid-template-columns:130px 1fr;gap:10px;align-items:start;padding:10px 0;border-bottom:1px dashed #E4DAC6" data-d="${d}">
        <label style="display:flex;gap:8px;align-items:center;font-weight:700;color:#0B2A5C;padding-top:8px"><input type="checkbox" data-open ${rs.length ? 'checked' : ''}> ${name}</label>
        <div>${rs.length ? rs.map(([a, b], i) => `<div style="display:flex;gap:6px;align-items:center;margin-bottom:6px;flex-wrap:wrap"><input class="input" type="time" step="900" data-i="${i}" data-k="0" value="${a}" style="max-width:130px"> to
            <input class="input" type="time" step="900" data-i="${i}" data-k="1" value="${b}" style="max-width:130px">
            ${rs.length > 1 ? `<button class="btn btn-sm btn-ghost" data-rm="${i}" title="Remove">${icon('trash')}</button>` : ''}${i === rs.length - 1 ? `<button class="btn btn-sm btn-ghost" data-add title="Add a second time range, e.g. after lunch">${icon('plus')} Break / 2nd range</button>` : ''}</div>`).join('')
          : '<div style="color:#667085;padding-top:8px">Closed</div>'}</div></div>`; }).join('');
  }
  $('#days').addEventListener('change', (e) => {
    const row = e.target.closest('[data-d]'), d = row.dataset.d;
    if (e.target.matches('[data-open]')) { days[d] = e.target.checked ? [['09:00', '17:00']] : []; drawDays(); return; }
    if (e.target.dataset.i != null) days[d][+e.target.dataset.i][+e.target.dataset.k] = e.target.value;
  });
  $('#days').addEventListener('click', (e) => {
    const row = e.target.closest('[data-d]'); if (!row) return; const d = row.dataset.d;
    if (e.target.closest('[data-add]')) { const last = days[d][days[d].length - 1]; days[d].push([last[1] < '13:00' ? '13:00' : last[1], '17:00']); drawDays(); }
    const rm = e.target.closest('[data-rm]'); if (rm) { days[d].splice(+rm.dataset.rm, 1); drawDays(); }
  });
  const drawClosed = () => { $('#clist').innerHTML = closed.length ? closed.map((c) => `<span class="badge plain" style="margin:0 6px 6px 0;display:inline-flex;gap:6px;align-items:center">${new Date(c + 'T12:00:00').toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}<button class="btn btn-sm btn-ghost" data-c="${c}" style="padding:0 4px">×</button></span>`).join('') : '<span style="color:#667085">None</span>'; };
  $('#cadd').onclick = () => { const v = $('#cd').value; if (v && !closed.includes(v)) { closed.push(v); closed.sort(); drawClosed(); } $('#cd').value = ''; };
  $('#clist').onclick = (e) => { const c = e.target.closest('[data-c]')?.dataset.c; if (c) { closed = closed.filter((x) => x !== c); drawClosed(); } };

  $('#save').onclick = async (e) => {
    const out = {};
    for (const [d, name] of DAYS) {
      const rs = days[d].filter(([a, b]) => a && b).sort((x, y) => hm(x[0]) - hm(y[0]));
      for (const [a, b] of rs) if (hm(b) - hm(a) < 30) return fail(new Error(`${name}: ${t12(a)} to ${t12(b)} is too short (at least 30 minutes).`));
      for (let i = 1; i < rs.length; i++) if (hm(rs[i][0]) < hm(rs[i - 1][1])) return fail(new Error(`${name}: the time ranges overlap.`));
      if (rs.length) out[d] = rs;
    }
    if (!Object.keys(out).length) return fail(new Error('Open at least one day, or clients cannot book at all.'));
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Edmonton' });
    const rules = { days: out, lead_hours: +$('#lead').value, ahead_days: +$('#ahead').value, buffer_min: +$('#buf').value, step_min: +$('#step').value, holidays: $('#hol').checked, closed: closed.filter((c) => c >= today) };
    e.currentTarget.disabled = true;
    const { error: er } = await db.from('org_settings').update({ booking_rules: rules }).eq('id', 1);
    e.currentTarget.disabled = false;
    if (er) return fail(er);
    toast('Booking hours saved. The website uses them within a minute.');
  };
  drawDays(); drawClosed();
}
