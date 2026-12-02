// Calendar: the staff member's Outlook calendar (or the shared mailbox's) via Microsoft 365.
// Day / week / month views, create and edit events with Teams meetings, invite clients.
import { db, state, can, esc, icon, toast, fail, callFn, modal } from '../core.js';
import { peoplePicker } from '../people-picker.js';
import { contactsList, exportRange, fetchAll } from '../fin.js';
import { ZONES, zoneName, pickedZones, savePicked, wallToDate, abToDate, wallIn, timeIn, awake } from '../tz.js';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HOUR_PX = 48;
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const parse = (s) => new Date(String(s).slice(0, 19));            // event times are Alberta wall-clock times
const hm = (s) => { const d = parse(s); return d.toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' }); };
const minutes = (s) => { const d = parse(s); return d.getHours() * 60 + d.getMinutes(); };

export async function render(el) {
  const status = await callFn('comms', { action: 'status' }).catch((e) => ({ error: e.message }));
  if (!status.email) {
    el.innerHTML = `<div class="dk-card"><div class="dk-empty">${icon('calendar')}<h3 style="color:var(--navy)">Calendar isn't connected yet</h3><p>Microsoft 365 needs to be connected first.</p></div></div>`;
    return;
  }
  const boxes = [['me', 'My calendar'], ...(can('crm.edit') ? [['shared', `Shared (${status.mailboxes[1]})`]] : [])];
  let view = localStorage.getItem('gi_cal_view') || 'week', box = 'me', anchor = new Date(), events = [];
  anchor.setHours(0, 0, 0, 0);

  el.innerHTML = `<div class="cal-bar">
      <button class="btn btn-sm" id="today">Today</button><button class="btn btn-sm btn-ghost" id="prev" aria-label="Previous">‹</button><button class="btn btn-sm btn-ghost" id="next" aria-label="Next">›</button>
      <h2 id="calTitle"></h2><div class="grow"></div>
      <button class="btn btn-sm" id="tzBtn" title="Show other time zones next to Alberta time">${icon('globe')} <span id="tzLbl"></span></button>
      <select class="input" id="box" style="width:auto">${boxes.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select>
      <div class="seg" id="views">${[['day', 'Day'], ['week', 'Week'], ['month', 'Month']].map(([k, l]) => `<button data-v="${k}">${l}</button>`).join('')}</div>
      ${can('crm.view') ? `<button class="btn" id="dlAppts">${icon('file')} Download bookings</button>` : ''}
      <button class="btn btn-gold" id="newEv">${icon('plus')} New event</button></div>
    <div class="dk-card cal-card" id="cal"></div>`;

  const tf = (iso) => iso ? new Date(iso).toLocaleString('en-CA', { timeZone: 'America/Edmonton', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
  el.querySelector('#dlAppts')?.addEventListener('click', () => exportRange({
    title: 'Download bookings', file: 'appointments',
    note: 'Appointments recorded in the dashboard, including every consultation booked on the website. Times are Alberta time.',
    run: async (fromIso, toIso) => {
      const list = await fetchAll(() => {
        let q = db.from('appointments').select('title, kind, starts_at, ends_at, location, meeting_link, notes, created_at, contacts(full_name, email)').order('starts_at');
        if (fromIso) q = q.gte('starts_at', fromIso);
        if (toIso) q = q.lte('starts_at', toIso);
        return q;
      });
      return [['Starts (Alberta)', 'Ends (Alberta)', 'Title', 'Type', 'Client', 'Client email', 'Location', 'Meeting link', 'Notes', 'Recorded'],
        ...list.map((a) => [tf(a.starts_at), tf(a.ends_at), a.title, a.kind, a.contacts?.full_name || '', a.contacts?.email || '', a.location, a.meeting_link || '', a.notes || '', tf(a.created_at)])];
    },
  }));
  const range = () => {
    if (view === 'day') return [anchor, addDays(anchor, 1)];
    if (view === 'week') { const s = addDays(anchor, -anchor.getDay()); return [s, addDays(s, 7)]; }
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1), s = addDays(first, -first.getDay());
    return [s, addDays(s, 42)];
  };
  async function load() {
    el.querySelectorAll('#views button').forEach((b) => b.classList.toggle('on', b.dataset.v === view));
    const [s, e] = range();
    el.querySelector('#calTitle').textContent = view === 'month' ? anchor.toLocaleDateString('en-CA', { month: 'long', year: 'numeric' })
      : view === 'day' ? anchor.toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
      : `${s.toLocaleDateString('en-CA', { month: 'short', day: 'numeric' })} – ${addDays(e, -1).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' })}`;
    const cal = el.querySelector('#cal');
    cal.innerHTML = '<div class="loading" style="min-height:300px"><div class="spin"></div></div>';
    try {
      // Pad by a day each side; events come back in Alberta time and are placed by their wall-clock date.
      const r = await callFn('comms', { action: 'cal_list', mailbox: box, start: `${ymd(addDays(s, -1))}T00:00:00Z`, end: `${ymd(addDays(e, 1))}T00:00:00Z` });
      events = r.events.filter((x) => !x.isCancelled);
      view === 'month' ? drawMonth(s) : drawGrid(s, view === 'day' ? 1 : 7);
    } catch (err) { cal.innerHTML = `<div class="alert err" style="margin:16px">${esc(err.message)}</div>`; }
  }
  const onDay = (d) => { const k = ymd(d); return events.filter((x) => (x.isAllDay ? String(x.start).slice(0, 10) <= k && String(x.end).slice(0, 10) > k : String(x.start).slice(0, 10) === k)); };
  const chipCls = (x) => (x.isOnlineMeeting ? 'teams' : x.showAs === 'free' ? 'free' : '');

  let zones = pickedZones();
  const tzLabel = () => { el.querySelector('#tzLbl').textContent = zones.length ? zones.map(zoneName).join(' · ') : 'Time zones'; };
  tzLabel();
  el.querySelector('#tzBtn').onclick = () => modal({ title: 'Time zones', body: `<p class="dk-muted" style="margin-top:0">Your calendar stays in Alberta time. The places you tick get their own hour column beside it, and events show their time there too. Faded hours are night time (before 8 AM or after 9 PM) in that place.</p>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px 14px">${ZONES.map(([z, l]) => `<label class="row" style="gap:8px"><input type="checkbox" value="${z}" ${zones.includes(z) ? 'checked' : ''}> ${esc(l)} <small class="dk-muted">${timeIn(new Date(), z)}</small></label>`).join('')}</div>
      <p class="dk-muted" style="font-size:12px">Up to 3 at a time. Now in Alberta: ${timeIn(new Date(), 'America/Edmonton')}.</p>`,
    actions: [{ label: 'Cancel' }, { label: 'Show', cls: 'btn-gold', onClick: (m) => {
      const list = [...m.querySelectorAll('input:checked')].map((i) => i.value);
      if (list.length > 3) throw new Error('Pick up to 3 places.');
      zones = list; savePicked(zones); tzLabel(); load();
    } }] });
  const tzLines = (x) => zones.length && !x.isAllDay ? zones.map((z) => `<b>${esc(zoneName(z))}</b> ${timeIn(abToDate(x.start), z)} – ${timeIn(abToDate(x.end), z)}`).join(' · ') : '';

  function drawGrid(start, n) {
    const days = [...Array(n)].map((_, i) => addDays(start, i)), todayK = ymd(new Date());
    const cols = days.map((d) => {
      const timed = onDay(d).filter((x) => !x.isAllDay).sort((a, b) => minutes(a.start) - minutes(b.start));
      const lanes = []; // simple overlap layout
      timed.forEach((x) => { const s = minutes(x.start); let l = lanes.findIndex((end) => end <= s); if (l < 0) { l = lanes.length; lanes.push(0); } lanes[l] = Math.max(minutes(x.end) || s + 30, s + 15); x._lane = l; });
      const w = 100 / Math.max(1, lanes.length);
      return `<div class="cal-col ${ymd(d) === todayK ? 'today' : ''}" data-day="${ymd(d)}">${[...Array(24)].map((_, h) => `<div class="cal-slot" data-h="${h}"></div>`).join('')}
        ${timed.map((x) => { const top = (minutes(x.start) / 60) * HOUR_PX, end = String(x.end).slice(0, 10) > ymd(d) ? 1440 : minutes(x.end);
          return `<button class="cal-ev ${chipCls(x)}" data-ev="${esc(x.id)}" style="top:${top}px;height:${Math.max(20, ((end - minutes(x.start)) / 60) * HOUR_PX - 2)}px;left:${x._lane * w}%;width:calc(${w}% - 3px)">
            <b>${esc(x.subject)}</b><small>${hm(x.start)}${x.isOnlineMeeting ? ' · Teams' : x.location ? ' · ' + esc(x.location) : ''}</small></button>`; }).join('')}</div>`;
    }).join('');
    const allDay = days.map((d) => `<div class="cal-allday">${onDay(d).filter((x) => x.isAllDay).map((x) => `<button class="cal-chip ${chipCls(x)}" data-ev="${esc(x.id)}">${esc(x.subject)}</button>`).join('')}</div>`).join('');
    // Extra hour columns: each Alberta hour of the first day shown, as the time in that place.
    const lead = zones.map(() => '68px ').join(''), cols0 = `${lead}56px repeat(${n},1fr)`, day0 = ymd(days[0]);
    const tzCols = zones.map((z) => `<div class="cal-hours tz">${[...Array(24)].map((_, h) => { if (h === 0) return '<div></div>'; const d = wallToDate(day0, `${pad(h)}:00`); return `<div class="${awake(d, z) ? '' : 'tz-n'}">${timeIn(d, z, { rel: n > 1 })}</div>`; }).join('')}</div>`).join('');
    el.querySelector('#cal').innerHTML = `<div class="cal-head" style="grid-template-columns:${cols0}">${zones.map((z) => `<div class="tz-h"><small>${esc(zoneName(z))}</small></div>`).join('')}<div>${zones.length ? '<small>Alberta</small>' : ''}</div>${days.map((d) => `<div class="${ymd(d) === todayK ? 'today' : ''}"><small>${DAYS[d.getDay()]}</small><b>${d.getDate()}</b></div>`).join('')}</div>
      <div class="cal-head allday" style="grid-template-columns:${cols0}">${zones.map(() => '<div></div>').join('')}<div><small>All day</small></div>${allDay}</div>
      <div class="cal-scroll" id="calScroll"><div class="cal-body" style="grid-template-columns:${cols0}">${tzCols}
        <div class="cal-hours">${[...Array(24)].map((_, h) => `<div>${h === 0 ? '' : new Date(2000, 0, 1, h).toLocaleTimeString('en-CA', { hour: 'numeric' })}</div>`).join('')}</div>${cols}</div></div>`;
    el.querySelector('#calScroll').scrollTop = 7.5 * HOUR_PX;
    el.querySelectorAll('.cal-slot').forEach((s) => (s.onclick = () => { const d = s.parentElement.dataset.day, h = pad(s.dataset.h); editEvent({ start: `${d}T${h}:00`, end: `${d}T${pad(+s.dataset.h + 1 > 23 ? 23 : +s.dataset.h + 1)}:${+s.dataset.h + 1 > 23 ? '59' : '00'}` }); }));
    wireEvents();
  }

  function drawMonth(start) {
    const todayK = ymd(new Date()), m = anchor.getMonth();
    el.querySelector('#cal').innerHTML = `<div class="cal-month"><div class="cal-mhead">${DAYS.map((d) => `<div>${d}</div>`).join('')}</div><div class="cal-mgrid">
      ${[...Array(42)].map((_, i) => { const d = addDays(start, i), list = onDay(d); return `<div class="cal-mday ${d.getMonth() !== m ? 'out' : ''} ${ymd(d) === todayK ? 'today' : ''}" data-day="${ymd(d)}">
        <span class="cal-mnum">${d.getDate()}</span>${list.slice(0, 3).map((x) => `<button class="cal-chip ${chipCls(x)}" data-ev="${esc(x.id)}">${x.isAllDay ? '' : `<em>${hm(x.start)}</em> `}${esc(x.subject)}</button>`).join('')}
        ${list.length > 3 ? `<button class="cal-more" data-more="${ymd(d)}">+${list.length - 3} more</button>` : ''}</div>`; }).join('')}</div></div>`;
    el.querySelectorAll('.cal-mday').forEach((c) => (c.ondblclick = () => editEvent({ start: `${c.dataset.day}T09:00`, end: `${c.dataset.day}T10:00` })));
    el.querySelectorAll('[data-more]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); anchor = new Date(b.dataset.more + 'T00:00'); view = 'day'; load(); }));
    wireEvents();
  }

  function wireEvents() {
    el.querySelectorAll('[data-ev]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const x = events.find((v) => v.id === b.dataset.ev); if (x) showEvent(x); }));
  }

  function showEvent(x) {
    modal({
      title: x.subject,
      body: `<div class="ev-detail"><p>${icon('clock')} <b>${x.isAllDay ? 'All day' : `${parse(x.start).toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric' })}, ${hm(x.start)} – ${hm(x.end)}`}</b> <small class="dk-muted">(Alberta time)</small></p>
        ${tzLines(x) ? `<p class="dk-muted" style="font-size:13px;margin-top:-4px">${icon('globe')} ${tzLines(x)}</p>` : ''}
        ${x.location ? `<p>${icon('globe')} ${esc(x.location)}</p>` : ''}
        ${x.joinUrl ? `<p><a class="btn btn-primary" href="${esc(x.joinUrl)}" target="_blank" rel="noopener">${icon('video')} Join Microsoft Teams meeting</a></p>` : ''}
        ${x.attendees.length ? `<p class="dk-muted" style="margin-top:8px">Attendees</p><ul class="ev-att">${x.attendees.map((a) => `<li>${esc(a.name || a.email)} <small>${esc(a.email || '')}</small> <span class="pill ${a.response === 'accepted' ? 'p-green' : a.response === 'declined' ? 'p-red' : a.response === 'tentativelyAccepted' ? 'p-amber' : 'p-grey'}">${esc({ accepted: 'Accepted', declined: 'Declined', tentativelyAccepted: 'Tentative', none: 'No response', notResponded: 'No response', organizer: 'Organizer' }[a.response] || 'Invited')}</span></li>`).join('')}</ul>` : ''}
        ${x.preview ? `<p class="ev-notes">${esc(x.preview)}</p>` : ''}
        ${x.organizer ? `<p class="dk-muted" style="font-size:12px">Organizer: ${esc(x.organizer)}</p>` : ''}</div>`,
      actions: [
        { label: x.attendees.length ? 'Cancel meeting' : 'Delete', cls: 'btn-danger', onClick: async () => {
          if (!confirm(x.attendees.length ? 'Cancel this meeting? Attendees will be notified.' : 'Delete this event?')) return false;
          await callFn('comms', { action: 'cal_delete', mailbox: box, id: x.id }); toast('Event removed'); load();
        } },
        ...(x.webLink ? [{ label: 'Open in Outlook', onClick: () => { window.open(x.webLink, '_blank', 'noopener'); } }] : []),
        { label: 'Edit', cls: 'btn-primary', onClick: () => { setTimeout(() => editEvent(x), 0); } },
      ],
    });
  }

  async function editEvent(x = {}) {
    const contacts = await contactsList();
    const d = String(x.start || `${ymd(anchor)}T09:00`), e = String(x.end || `${ymd(anchor)}T10:00`);
    const atts = (x.attendees || []).map((a) => a.email).filter(Boolean);
    let picker = null;
    const DUR = [[15, '15 min'], [30, '30 min'], [45, '45 min'], [60, '1 h'], [90, '1 h 30'], [120, '2 h']];
    const opt = (list, cur) => list.map(([v, l]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${l}</option>`).join('');
    modal({
      title: x.id ? 'Edit event' : 'New event', wide: true,
      body: `<div class="ev-form">
        <div class="ev-sum"><span class="ev-sum-ic">${icon('calendar')}</span><div><b id="sumT">${esc(x.subject || 'New event')}</b><span id="sumW"></span></div><span class="ev-sum-box">${box === 'shared' ? 'Shared calendar' : 'My calendar'}</span></div>
        <input class="input ev-big" id="t" value="${esc(x.subject || '')}" placeholder="Add a title, e.g. Consultation — PR eligibility" maxlength="250">
        <div class="ev-sec"><div class="ev-sec-h">${icon('clock')} When <small>Alberta time</small></div>
          <div class="ev-when"><div class="field"><label>Date</label><input class="input" type="date" id="d" value="${d.slice(0, 10)}"></div>
            <div class="field"><label>Start</label><input class="input" type="time" id="s" step="300" value="${d.slice(11, 16)}"></div>
            <span class="ev-arrow">→</span>
            <div class="field"><label>End</label><input class="input" type="time" id="e" step="300" value="${e.slice(11, 16)}"></div></div>
          <div class="ev-tz" id="tzL"></div>
          <details class="ev-tzset"><summary>${icon('globe')} Set the time by the client's time</summary>
            <div class="ev-when" style="margin-top:8px"><div class="field"><label>Client is in</label><select class="input" id="czZ">${ZONES.map(([z, l]) => `<option value="${z}" ${z === (zones[0] || 'America/Toronto') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
              <div class="field"><label>Their date</label><input class="input" type="date" id="czD"></div>
              <div class="field"><label>Their time</label><input class="input" type="time" id="czT" step="300"></div>
              <button type="button" class="btn btn-sm" id="czGo" style="align-self:end;margin-bottom:12px">Use this time</button></div></details>
          <div class="ev-chips" id="dur">${DUR.map(([n, l]) => `<button type="button" data-m="${n}">${l}</button>`).join('')}</div>
          <div class="ev-toggles"><label class="ev-sw"><input type="checkbox" id="ad" ${x.isAllDay ? 'checked' : ''}><span></span> All day</label>
            <label class="ev-sw"><input type="checkbox" id="tm" ${x.id ? (x.isOnlineMeeting ? 'checked' : '') : 'checked'}><span></span> ${icon('video')} Microsoft Teams meeting</label></div></div>
        <div class="ev-sec"><div class="ev-sec-h">${icon('users')} Participants <small id="ppN"></small></div>
          <div id="pp"></div><input type="hidden" id="at" value="${esc(atts.join(', '))}">
          <p class="ev-note">${icon('mail')} Everyone gets an Outlook invitation<span id="tmNote"> with the Teams link</span>. Invited clients also get a note on their file.</p></div>
        <div class="ev-sec"><div class="ev-sec-h">${icon('settings')} Details</div>
          <div class="ev-det"><div class="field"><label>Location</label><input class="input" id="lo" value="${esc(x.location || '')}" placeholder="Leave empty for online meetings"></div>
            <div class="field"><label>Reminder</label><select class="input" id="rm">${opt([[0, 'At start'], [5, '5 min before'], [15, '15 min before'], [30, '30 min before'], [60, '1 hour before'], [1440, '1 day before']], x.reminder ?? 15)}</select></div>
            <div class="field"><label>Show as</label><select class="input" id="sa">${opt([['busy', 'Busy'], ['tentative', 'Tentative'], ['free', 'Free'], ['oof', 'Out of office'], ['workingElsewhere', 'Working elsewhere']], x.showAs || 'busy')}</select></div></div>
          <div class="field" style="margin:0"><label>Notes / agenda</label><textarea class="input" id="no" rows="4" placeholder="What the meeting is about, documents to bring, agenda…">${esc(x.id ? x.preview || '' : '')}</textarea></div></div></div>`,
      onOpen: (m) => {
        const $ = (q) => m.querySelector(q);
        const toMin = (t) => { const [h, mm] = String(t || '0:0').split(':').map(Number); return h * 60 + mm; };
        const toT = (n) => `${pad(Math.floor(((n % 1440) + 1440) % 1440 / 60))}:${pad(((n % 60) + 60) % 60)}`;
        const fmtT = (t) => { const n = toMin(t), h = Math.floor(n / 60); return `${h % 12 || 12}:${pad(n % 60)} ${h < 12 ? 'AM' : 'PM'}`; };
        const sum = () => {
          const day = $('#d').value, all = $('#ad').checked, len = toMin($('#e').value) - toMin($('#s').value);
          $('#sumT').textContent = $('#t').value.trim() || 'New event';
          $('#sumW').textContent = [day ? new Date(day + 'T12:00').toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric' }) : '',
            all ? 'All day' : `${fmtT($('#s').value)} – ${fmtT($('#e').value)}${len > 0 ? ` (${len >= 60 ? Math.floor(len / 60) + ' h' + (len % 60 ? ' ' + (len % 60) + ' min' : '') : len + ' min'})` : ''}`,
            $('#tm').checked ? 'Teams' : $('#lo').value.trim(), picker ? `${picker.emails().length} invited` : ''].filter(Boolean).join(' · ');
          m.querySelectorAll('#dur button').forEach((b) => b.classList.toggle('on', !all && +b.dataset.m === len));
          $('#tmNote').hidden = !$('#tm').checked;
          const at = !all && day && $('#s').value ? wallToDate(day, $('#s').value) : null, till = at && $('#e').value ? wallToDate(day, $('#e').value) : null;
          const show = [...new Set([...zones, $('#czZ').value])];
          $('#tzL').innerHTML = at ? show.map((z) => `<span class="${awake(at, z) ? '' : 'tz-n'}"><b>${esc(zoneName(z))}</b> ${timeIn(at, z, { full: true })}${till ? ' – ' + timeIn(till, z, { full: true }) : ''}</span>`).join('') : '';
        };
        $('#czZ').onchange = () => sum();
        $('#czGo').onclick = () => {
          if (!$('#czD').value || !$('#czT').value) return toast('Enter the client\'s date and time first.');
          const at = wallToDate($('#czD').value, $('#czT').value, $('#czZ').value), ab = wallIn(at, 'America/Edmonton');
          $('#ad').checked = false; sync(); $('#d').value = ab.ymd; $('#s').value = `${pad(ab.h)}:${pad(ab.m)}`; $('#e').value = toT(toMin($('#s').value) + len0); sum();
        };
        let len0 = Math.max(15, toMin($('#e').value) - toMin($('#s').value) || 60);
        $('#s').addEventListener('change', () => { $('#e').value = toT(toMin($('#s').value) + len0); sum(); });
        $('#e').addEventListener('change', () => { const l = toMin($('#e').value) - toMin($('#s').value); if (l > 0) len0 = l; sum(); });
        $('#dur').onclick = (ev) => { const b = ev.target.closest('[data-m]'); if (!b) return; len0 = +b.dataset.m; $('#ad').checked = false; sync(); $('#e').value = toT(toMin($('#s').value) + len0); sum(); };
        { const a0 = wallIn(wallToDate(d.slice(0, 10), d.slice(11, 16) || '09:00'), $('#czZ').value); $('#czD').value = a0.ymd; $('#czT').value = `${pad(a0.h)}:${pad(a0.m)}`; }
        ['#t', '#d', '#lo', '#tm', '#s', '#e'].forEach((q) => $(q).addEventListener('input', sum));
        $('#tm').addEventListener('change', sum);
        const sync = () => { const a = $('#ad').checked; $('#s').disabled = a; $('#e').disabled = a; m.querySelector('.ev-when').classList.toggle('off', a); };
        $('#ad').onchange = () => { sync(); sum(); }; sync();
        const me = box === 'shared' ? [] : [String(state.profile?.email || '')];
        picker = peoplePicker($('#pp'), { initial: atts, contacts, exclude: me, onChange: (emails, list) => {
          $('#at').value = emails.join(', ');
          const st = list.filter((p) => p.kind === 'staff').length, cl = list.filter((p) => p.kind === 'client').length, gu = list.length - st - cl;
          $('#ppN').textContent = list.length ? [st && `${st} team`, cl && `${cl} client${cl > 1 ? 's' : ''}`, gu && `${gu} other`].filter(Boolean).join(' · ') : 'nobody yet';
          sum();
        } });
        sum(); if (!x.id) $('#t').focus();
      },
      actions: [{ label: 'Cancel' }, { label: x.id ? 'Save changes' : 'Create event', cls: 'btn-gold', onClick: async (m) => {
        const v = (s) => m.querySelector(s).value, day = v('#d'), allDay = m.querySelector('#ad').checked;
        if (!day) throw new Error('Choose a date.');
        const start = allDay ? `${day}T00:00:00` : `${day}T${v('#s')}:00`;
        const end = allDay ? `${ymd(addDays(new Date(day + 'T00:00'), 1))}T00:00:00` : `${day}T${v('#e')}:00`;
        const r = await callFn('comms', { action: 'cal_save', mailbox: box, id: x.id || undefined, event: { subject: v('#t'), start, end, isAllDay: allDay,
          teams: m.querySelector('#tm').checked, attendees: v('#at'), location: v('#lo'), reminder: Number(v('#rm')), showAs: v('#sa'), body: v('#no') } });
        toast(x.id ? 'Event updated' : r.event?.joinUrl ? 'Event created with a Teams meeting link' : 'Event created');
        anchor = new Date(day + 'T00:00'); load();
      } }],
    });
  }

  el.querySelector('#today').onclick = () => { anchor = new Date(); anchor.setHours(0, 0, 0, 0); load(); };
  el.querySelector('#prev').onclick = () => { anchor = view === 'month' ? new Date(anchor.getFullYear(), anchor.getMonth() - 1, 1) : addDays(anchor, view === 'week' ? -7 : -1); load(); };
  el.querySelector('#next').onclick = () => { anchor = view === 'month' ? new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1) : addDays(anchor, view === 'week' ? 7 : 1); load(); };
  el.querySelectorAll('#views button').forEach((b) => (b.onclick = () => { view = b.dataset.v; try { localStorage.setItem('gi_cal_view', view); } catch { /* storage unavailable */ } load(); }));
  el.querySelector('#box').onchange = (e) => { box = e.target.value; load(); };
  el.querySelector('#newEv').onclick = () => editEvent({});
  load();
}
