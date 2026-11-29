// Meetings: the owner writes an agenda (timed topics with a presenter), picks who attends and publishes it.
// Publishing pushes it to every attendee: a pop-up and a red count in their dashboard, and an Outlook invite with a
// Teams link (sent from the organizer's mailbox). Each attendee confirms they read it, replies yes/maybe/no and can
// add a topic. After the meeting: minutes and action items (which become tasks), and a PDF of the whole meeting.
import { db, state, can, esc, icon, modal, toast, fail, fmtDate, confirmBox, avatarHtml, callFn, rpc } from '../core.js';

const TZ = 'America/Edmonton';
const ST = { draft: ['Draft (not sent)', ''], published: ['Published', 'b-navy'], done: ['Held', 'b-GREEN'], cancelled: ['Cancelled', 'b-RED'] };
const RESP = { yes: ['Attending', '#067647'], maybe: ['Maybe', '#B54708'], no: ['Not attending', '#B42318'] };
const TEMPLATE = [['Wins from last week', 5], ['Goals & KPI review', 10], ['Marketing: content plan and results', 10], ['Calls, leads and bookings', 10], ['Client files and deadlines', 10], ['Questions and next steps', 5]];
const staffList = () => state.staff.filter((s) => s.active && /@gracefulimmigration\.ca$/i.test(s.email || ''));
const personOf = (id) => state.staff.find((s) => s.id === id) || {};
const nameOf = (id) => personOf(id).full_name || personOf(id).email || '';

// ── Alberta time helpers ──
const parts = (d) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  .formatToParts(new Date(d)).map((p) => [p.type, p.value]));
const abLocal = (d) => { const p = parts(d); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00`; };
const fromAb = (local) => { const g = new Date(local + ':00Z'), p = parts(g); const off = Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute) - g.getTime(); return new Date(g.getTime() - off).toISOString(); };
const tm = (d, tz = TZ) => new Date(d).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit', timeZone: tz });
const myTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
export const whenText = (iso, dur) => {
  const day = new Date(iso).toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: TZ });
  const end = dur ? new Date(+new Date(iso) + dur * 60000) : null;
  const local = myTz && myTz !== TZ && !/Edmonton|Denver|Boise|Yellowknife/.test(myTz) ? ` · ${tm(iso, myTz)}${end ? '–' + tm(end, myTz) : ''} your time` : '';
  return `${day} · ${tm(iso)}${end ? '–' + tm(end) : ''} Alberta time${local}`;
};
const slots = (m) => { let t = +new Date(m.starts_at); return (m.agenda || []).map((a) => { const s = t; t += (Number(a.minutes) || 0) * 60000; return [s, t]; }); };
const appUrl = (id) => `${location.origin}${location.pathname}#/meetings/${id}`;
const agendaText = (m) => [
  `Meeting agenda: ${m.title}`, whenText(m.starts_at, m.duration_min), m.location && !m.teams ? `Where: ${m.location}` : '', '', m.purpose ? `Purpose: ${m.purpose}` : '', m.purpose ? '' : null,
  'Agenda:', ...(m.agenda || []).map((a, i) => { const [s, e] = slots(m)[i]; return `${i + 1}. ${tm(s)}–${tm(e)}  ${a.title}${a.owner_id ? ` (${nameOf(a.owner_id)})` : ''}${a.notes ? `\n   ${a.notes.replace(/\n/g, '\n   ')}` : ''}`; }),
  '', `Please read the agenda and confirm in the Practice Hub: ${appUrl(m.id)}`, '', 'Graceful Immigration Consultant Inc.',
].filter((x) => x !== null).join('\n');

export async function render(el, params = []) {
  if (params[0]) return detail(el, params[0]);
  const boss = can('staff.manage'), me = state.profile;
  let tab = boss ? (sessionStorage.getItem('gi_mt_tab') || 'upcoming') : 'upcoming';
  el.innerHTML = `<div class="toolbar"><div class="seg" id="tab"><button data-k="upcoming">Upcoming</button><button data-k="past">Past</button>${boss ? '<button data-k="draft">Drafts</button>' : ''}</div>
    <div class="grow"></div>${boss ? `<button class="btn btn-gold" id="new">${icon('plus')} New meeting</button>` : ''}</div><div id="body"><div class="loading"><div class="spin"></div></div></div>`;
  const $ = (s) => el.querySelector(s);
  $('#tab').onclick = (e) => { const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return; tab = k; sessionStorage.setItem('gi_mt_tab', k); load(); };
  $('#new')?.addEventListener('click', () => editMeeting({}, (id) => (location.hash = `#/meetings/${id}`)));
  async function load() {
    el.querySelectorAll('#tab button').forEach((b) => b.classList.toggle('on', b.dataset.k === tab));
    const cut = new Date(Date.now() - 3 * 3600e3).toISOString();
    let q = db.from('meetings').select('*, meeting_attendees(user_id, read_at, response)').limit(200);
    q = tab === 'draft' ? q.eq('status', 'draft').order('starts_at') : tab === 'past' ? q.neq('status', 'draft').lt('starts_at', cut).order('starts_at', { ascending: false }) : q.neq('status', 'draft').gte('starts_at', cut).order('starts_at');
    const { data, error } = await q;
    if (error) { $('#body').innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
    $('#body').innerHTML = data.length ? `<div class="pf-mlist">${data.map((m) => {
      const att = m.meeting_attendees || [], mine = att.find((a) => a.user_id === me.id), read = att.filter((a) => a.read_at).length;
      return `<a class="card pf-mt" href="#/meetings/${m.id}" style="color:inherit"><div class="card-b"><span class="pf-date"><small>${new Date(m.starts_at).toLocaleDateString('en-CA', { month: 'short', timeZone: TZ }).toUpperCase()}</small><b>${new Date(m.starts_at).toLocaleDateString('en-CA', { day: 'numeric', timeZone: TZ })}</b></span>
        <div class="grow"><h4>${esc(m.title)} ${mine && !mine.read_at && m.status === 'published' ? '<span class="pf-st at_risk">New</span>' : ''}</h4><p>${esc(whenText(m.starts_at, m.duration_min))}</p>
          <p>${(m.agenda || []).length} topic${(m.agenda || []).length === 1 ? '' : 's'} · ${att.length} invited${boss && m.status !== 'draft' ? ` · <b style="color:${read === att.length ? '#067647' : '#B54708'}">${read}/${att.length} read the agenda</b>` : ''}${m.teams ? ' · Teams' : m.location ? ' · ' + esc(m.location) : ''}</p></div>
        <span class="badge ${ST[m.status][1]}">${ST[m.status][0]}</span></div></a>`; }).join('')}</div>`
      : `<div class="card"><div class="empty">${icon('calendar')}<div>${tab === 'upcoming' ? 'No upcoming meetings.' : tab === 'past' ? 'No past meetings yet.' : 'No drafts.'}</div>${boss && tab !== 'past' ? `<button class="btn btn-gold" id="first">${icon('plus')} New meeting</button>` : ''}</div></div>`;
    $('#first')?.addEventListener('click', () => $('#new').click());
  }
  load();
}

async function detail(el, id) {
  const boss = can('staff.manage'), me = state.profile;
  const [{ data: m, error }, { data: att }, { data: tasks }] = await Promise.all([db.from('meetings').select('*').eq('id', id).maybeSingle(),
    db.from('meeting_attendees').select('*').eq('meeting_id', id), db.from('tasks').select('id, title, assigned_to, due_date, done').eq('meeting_id', id).order('created_at')]);
  if (error || !m) { el.innerHTML = `<div class="alert err">${esc(error?.message || 'Meeting not found, or you are not invited to it.')}</div>`; return; }
  const A = att || [], mine = A.find((a) => a.user_id === me.id), sl = slots(m), total = (m.agenda || []).reduce((n, a) => n + (Number(a.minutes) || 0), 0);
  el.innerHTML = `<div class="toolbar"><a class="btn" href="#/meetings">${icon('arrowL')} All meetings</a><div class="grow"></div>
      <button class="btn" id="pdf">${icon('file')} PDF</button>
      ${boss ? `${m.status !== 'cancelled' ? `<button class="btn" id="edit">${icon('edit')} Edit</button>` : ''}
        ${m.status === 'draft' ? `<button class="btn btn-gold" id="pub">${icon('bell')} Publish & send to attendees</button>` : ''}
        ${m.status === 'published' ? `<button class="btn" id="resend">${icon('bell')} Notify again</button><button class="btn btn-gold" id="done">${icon('check')} Mark as held</button>` : ''}
        ${m.status !== 'cancelled' && m.status !== 'done' ? `<button class="btn btn-danger" id="cancel">${icon('x')} Cancel meeting</button>` : ''}
        <button class="btn btn-danger" id="del" title="Delete">${icon('trash')}</button>` : ''}</div>
    <div class="card" style="margin-bottom:16px"><div class="card-b pf-head"><span class="pf-date" style="width:72px"><small>${new Date(m.starts_at).toLocaleDateString('en-CA', { month: 'short', timeZone: TZ }).toUpperCase()}</small><b>${new Date(m.starts_at).toLocaleDateString('en-CA', { day: 'numeric', timeZone: TZ })}</b></span>
      <div style="flex:1;min-width:220px"><h2>${esc(m.title)}</h2><p>${esc(whenText(m.starts_at, m.duration_min))}</p><p>${m.teams ? 'Microsoft Teams' : esc(m.location || '')} · <span class="badge ${ST[m.status][1]}">${ST[m.status][0]}</span></p></div>
      ${m.join_url && m.status === 'published' ? `<a class="btn btn-primary" href="${esc(m.join_url)}" target="_blank" rel="noopener">${icon('video')} Join Teams meeting</a>` : ''}</div></div>
    ${mine && m.status === 'published' ? `<div class="pf-push" style="margin-bottom:16px">
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:10px"><b style="font-size:15px">${mine.read_at ? `✓ You confirmed you read this agenda (${fmtDate(mine.read_at)})` : '📌 Please read the agenda below and confirm.'}</b></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><span>Will you attend?</span><div class="seg" id="resp">${Object.entries(RESP).map(([k, [l]]) => `<button data-k="${k}" class="${mine.response === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <div class="field" style="margin:10px 0 0"><label>Comment or a topic you want to add (optional)</label><textarea class="input" id="cm" rows="2" maxlength="2000" placeholder="e.g. I would like 5 minutes to show the new TikTok series">${esc(mine.comment || '')}</textarea></div>
      <button class="btn btn-gold" id="ack" style="margin-top:10px">${icon('check')} ${mine.read_at ? 'Save my reply' : 'I have read the agenda'}</button></div>` : ''}
    <div class="pf-2col"><div>
      ${m.purpose ? `<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>${icon('note')} Purpose</h3></div><div class="card-b" style="white-space:pre-wrap">${esc(m.purpose)}</div></div>` : ''}
      <div class="card" style="margin-bottom:16px"><div class="card-h"><h3>${icon('clock')} Agenda</h3><small style="color:#667085">${total} min of ${m.duration_min}</small></div><div class="card-b">
        ${(m.agenda || []).length ? `<div class="pf-agenda">${m.agenda.map((a, i) => `<div class="pf-ai"><span class="t">${tm(sl[i][0])} – ${tm(sl[i][1])} · ${Number(a.minutes) || 0} min</span><b>${i + 1}. ${esc(a.title)}</b>
          ${a.owner_id ? `<small style="color:#667085">Led by ${esc(nameOf(a.owner_id))}</small>` : ''}${a.notes ? `<p>${esc(a.notes)}</p>` : ''}</div>`).join('')}</div>` : '<div class="empty">No topics yet.</div>'}</div></div>
      <div class="card" style="margin-bottom:16px"><div class="card-h"><h3>${icon('pen')} Minutes and decisions</h3></div><div class="card-b">
        ${boss ? `<textarea class="input" id="min" rows="6" placeholder="What was decided, who does what…">${esc(m.minutes || '')}</textarea><button class="btn btn-sm" id="saveMin" style="margin-top:8px">Save minutes</button>`
          : m.minutes ? `<div style="white-space:pre-wrap">${esc(m.minutes)}</div>` : '<div style="color:#667085">Minutes will appear here after the meeting.</div>'}</div></div>
      <div class="card"><div class="card-h"><h3>${icon('checksq')} Action items</h3>${boss ? `<button class="btn btn-sm btn-gold" id="addTask">${icon('plus')} Action item</button>` : ''}</div><div class="table-wrap">
        ${(tasks || []).length ? `<table class="t"><thead><tr><th>Action</th><th>Who</th><th>Due</th><th>Status</th></tr></thead><tbody>${tasks.map((t) => `<tr><td>${esc(t.title)}</td><td>${esc(nameOf(t.assigned_to))}</td><td>${t.due_date ? fmtDate(t.due_date) : ''}</td><td>${t.done ? '<span class="badge b-GREEN">Done</span>' : '<span class="badge b-gold">Open</span>'}</td></tr>`).join('')}</tbody></table>`
          : `<div class="empty">${icon('checksq')}<div>No action items yet.${boss ? ' Each one becomes a task for that person.' : ''}</div></div>`}</div></div>
    </div><div>
      <div class="card"><div class="card-h"><h3>${icon('users')} Attendees</h3><small style="color:#667085">${A.filter((a) => a.read_at).length}/${A.length} read</small></div><div class="card-b pf-who">
        ${A.map((a) => { const p = personOf(a.user_id); return `<div>${avatarHtml(p, 'avatar')}<span><b>${esc(p.full_name || p.email || 'Former staff')}</b><br><small style="color:${a.read_at ? '#067647' : '#B54708'}">${a.read_at ? `✓ Read ${fmtDate(a.read_at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : m.status === 'draft' ? 'Not sent yet' : 'Not read yet'}</small>
          ${a.response ? ` · <small style="color:${RESP[a.response][1]};font-weight:700">${RESP[a.response][0]}</small>` : ''}${a.comment ? `<div style="font-size:12.5px;color:#475467;margin-top:3px;white-space:pre-wrap">“${esc(a.comment)}”</div>` : ''}</span></div>`; }).join('') || '<div style="color:#667085">Nobody invited yet.</div>'}</div></div>
    </div></div>`;
  const $ = (s) => el.querySelector(s), reload = () => detail(el, id);
  let resp = mine?.response || null;
  $('#resp')?.addEventListener('click', (e) => { const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return; resp = k; el.querySelectorAll('#resp button').forEach((b) => b.classList.toggle('on', b.dataset.k === k)); });
  $('#ack')?.addEventListener('click', async () => {
    try { await rpc('meeting_ack', { p_meeting: id, p_response: resp, p_comment: $('#cm').value }); toast('Thank you. Your reply is saved.'); window.dispatchEvent(new Event('refresh-counts')); reload(); } catch (err) { fail(err); }
  });
  $('#pdf').onclick = (e) => meetingPdf(e.currentTarget, m, A, tasks || []);
  if (!boss) return;
  $('#edit')?.addEventListener('click', () => editMeeting(m, reload, A.map((a) => a.user_id)));
  $('#pub')?.addEventListener('click', async (e) => { e.currentTarget.disabled = true; await publish(m, A.map((a) => a.user_id), false); reload(); });
  $('#resend')?.addEventListener('click', async (e) => {
    const b = e.currentTarget;
    if (!(await confirmBox('Notify attendees again', 'Send the agenda again? Everyone sees it as new and is asked to confirm again, and the Outlook invite is updated.', 'Notify again'))) return;
    b.disabled = true; await publish(m, A.map((a) => a.user_id), true); reload();
  });
  $('#done')?.addEventListener('click', async () => { const { error: er } = await db.from('meetings').update({ status: 'done' }).eq('id', id); if (er) return fail(er); toast('Marked as held. Add the minutes and action items.'); reload(); });
  $('#cancel')?.addEventListener('click', async () => {
    if (!(await confirmBox('Cancel meeting', 'Cancel this meeting? Attendees see it as cancelled and the Outlook invite is cancelled.', 'Cancel meeting', true))) return;
    if (m.outlook_event_id) await callFn('comms', { action: 'cal_delete', id: m.outlook_event_id, comment: 'This meeting has been cancelled.' }).catch((er) => toast('Outlook: ' + er.message, true));
    const { error: er } = await db.from('meetings').update({ status: 'cancelled' }).eq('id', id); if (er) return fail(er); toast('Meeting cancelled'); window.dispatchEvent(new Event('refresh-counts')); reload();
  });
  $('#del')?.addEventListener('click', async () => {
    if (!(await confirmBox('Delete meeting', 'Delete this meeting, its agenda and minutes? Action items stay as tasks.', 'Delete', true))) return;
    if (m.outlook_event_id && m.status === 'published') await callFn('comms', { action: 'cal_delete', id: m.outlook_event_id, comment: 'This meeting has been cancelled.' }).catch(() => {});
    const { error: er } = await db.from('meetings').delete().eq('id', id); if (er) return fail(er); toast('Meeting deleted'); location.hash = '#/meetings';
  });
  $('#saveMin')?.addEventListener('click', async () => { const { error: er } = await db.from('meetings').update({ minutes: $('#min').value.trim() || null }).eq('id', id); if (er) return fail(er); toast('Minutes saved'); });
  $('#addTask')?.addEventListener('click', () => modal({
    title: 'Action item', body: `<div class="field"><label>What needs to be done</label><input class="input" id="t_t" maxlength="300"></div>
      <div class="pf-g2"><div class="field"><label>Who</label><select class="input" id="t_u">${(A.length ? A.map((a) => personOf(a.user_id)) : staffList()).filter((p) => p.id).map((p) => `<option value="${p.id}">${esc(p.full_name || p.email)}</option>`).join('')}</select></div>
      <div class="field"><label>Due date</label><input class="input" type="date" id="t_d"></div></div>`,
    actions: [{ label: 'Cancel' }, { label: 'Add (creates a task)', cls: 'btn-gold', onClick: async (md) => {
      const title = md.querySelector('#t_t').value.trim(); if (!title) throw new Error('Describe the action.');
      const { error: er } = await db.from('tasks').insert({ title, assigned_to: md.querySelector('#t_u').value, due_date: md.querySelector('#t_d').value || null, created_by: me.id, meeting_id: id, details: `Action item from the meeting “${m.title}” (${fmtDate(m.starts_at)}).` });
      if (er) throw er; toast('Action item added to their tasks'); reload();
    } }],
  }));
}

/** Pushes the agenda: attendees see it as new in the dashboard, and an Outlook invite (with Teams) goes out. */
async function publish(m, userIds, again) {
  const emails = userIds.map((u) => personOf(u).email).filter(Boolean);
  const patch = { status: 'published', published_at: new Date().toISOString() };
  try {
    const r = await callFn('comms', { action: 'cal_save', id: m.outlook_event_id || undefined, event: {
      subject: m.title, start: abLocal(m.starts_at), end: abLocal(+new Date(m.starts_at) + m.duration_min * 60000), teams: !!m.teams, location: m.teams ? '' : (m.location || ''),
      body: agendaText(m), attendees: emails, reminder: 15, showAs: 'busy' } });
    if (r.event?.id) patch.outlook_event_id = r.event.id;
    if (r.event?.joinUrl) patch.join_url = r.event.joinUrl;
  } catch (err) { toast(`Published in the dashboard. The Outlook invite was not sent: ${err.message}`, true); }
  const { error } = await db.from('meetings').update(patch).eq('id', m.id);
  if (error) return fail(error);
  if (again) await db.from('meeting_attendees').update({ read_at: null }).eq('meeting_id', m.id);
  toast(`Agenda sent to ${userIds.length} attendee${userIds.length === 1 ? '' : 's'}`);
  window.dispatchEvent(new Event('refresh-counts'));
}

export function editMeeting(m0 = {}, after, invited) {
  const isNew = !m0.id, team = staffList();
  const start = m0.starts_at ? abLocal(m0.starts_at) : (() => { const d = new Date(Date.now() + 86400000); return abLocal(d).slice(0, 11) + '10:00:00'; })();
  let agenda = (m0.agenda && m0.agenda.length ? m0.agenda : isNew ? TEMPLATE.map(([title, minutes]) => ({ title, minutes })) : []).map((a) => ({ ...a }));
  const who = new Set(invited || (isNew ? team.map((s) => s.id) : []));
  const ownerOpts = (v) => `<option value="">Presenter…</option>${team.map((s) => `<option value="${s.id}" ${s.id === v ? 'selected' : ''}>${esc(s.full_name || s.email)}</option>`).join('')}`;
  modal({
    title: isNew ? 'New meeting' : 'Edit meeting', wide: true,
    body: `<div class="field"><label>Meeting title</label><input class="input" id="m_t" maxlength="200" value="${esc(m0.title || 'Weekly team meeting')}"></div>
      <div class="pf-g3"><div class="field"><label>Date</label><input class="input" type="date" id="m_d" value="${start.slice(0, 10)}"></div>
        <div class="field"><label>Start time (Alberta)</label><input class="input" type="time" id="m_s" value="${start.slice(11, 16)}" step="300"></div>
        <div class="field"><label>Length</label><select class="input" id="m_l">${[15, 20, 30, 45, 60, 75, 90, 120, 180].map((n) => `<option value="${n}" ${n === (m0.duration_min || 60) ? 'selected' : ''}>${n < 60 ? n + ' min' : n / 60 + ' h'}</option>`).join('')}</select></div></div>
      <div class="pf-g2"><label class="chip" style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="m_tm" ${m0.teams !== false ? 'checked' : ''}> Microsoft Teams meeting (link added to the invite)</label>
        <div class="field" id="m_lw"><input class="input" id="m_lo" placeholder="Location (office, phone…)" value="${esc(m0.location || '')}"></div></div>
      <div class="field"><label>Purpose (optional)</label><textarea class="input" id="m_p" rows="2" placeholder="What this meeting should achieve">${esc(m0.purpose || '')}</textarea></div>
      <div class="field"><label>Attendees</label><div class="pf-att" id="m_att"><label><input type="checkbox" id="m_all"> <b>Everyone</b></label>${team.map((s) => `<label><input type="checkbox" value="${s.id}" ${who.has(s.id) ? 'checked' : ''}> ${esc(s.full_name || s.email)}</label>`).join('')}</div></div>
      <div class="card-h" style="padding:6px 0;border:0"><h3 style="font-size:15px">${icon('clock')} Agenda</h3><span id="m_tot" style="font-size:12.5px"></span></div>
      <div id="m_ag"></div><button type="button" class="btn btn-sm" id="m_add">${icon('plus')} Add topic</button>`,
    onOpen: (md) => {
      const $ = (s) => md.querySelector(s);
      const read = () => { agenda = [...md.querySelectorAll('.pf-arow')].map((r) => ({ title: r.querySelector('[data-f=t]').value, owner_id: r.querySelector('[data-f=o]').value || null, minutes: Number(r.querySelector('[data-f=m]').value) || 0, notes: r.querySelector('[data-f=n]').value })); };
      const total = () => { const t = agenda.reduce((n, a) => n + (Number(a.minutes) || 0), 0), l = Number($('#m_l').value); $('#m_tot').innerHTML = `<b style="color:${t > l ? '#B42318' : '#067647'}">${t} of ${l} min</b>${t > l ? ' · the agenda is longer than the meeting' : ''}`; };
      const draw = () => {
        $('#m_ag').innerHTML = agenda.map((a, i) => `<div class="pf-arow" data-i="${i}"><input class="input" data-f="t" placeholder="Topic ${i + 1}" value="${esc(a.title || '')}" maxlength="200">
          <select class="input" data-f="o">${ownerOpts(a.owner_id)}</select><input class="input" data-f="m" type="number" min="0" max="600" value="${a.minutes ?? 10}" title="Minutes">
          <button type="button" class="btn btn-sm btn-ghost" data-rm title="Remove">${icon('trash')}</button><textarea class="input" data-f="n" rows="1" placeholder="Notes, links or what to prepare (optional)">${esc(a.notes || '')}</textarea></div>`).join('');
        total();
      };
      $('#m_ag').addEventListener('input', () => { read(); total(); });
      $('#m_ag').addEventListener('click', (e) => { if (!e.target.closest('[data-rm]')) return; read(); agenda.splice(+e.target.closest('.pf-arow').dataset.i, 1); draw(); });
      $('#m_add').onclick = () => { read(); agenda.push({ title: '', minutes: 10 }); draw(); md.querySelector('.pf-arow:last-child [data-f=t]').focus(); };
      $('#m_l').onchange = total;
      const tmSync = () => { $('#m_lw').style.display = $('#m_tm').checked ? 'none' : ''; }; $('#m_tm').onchange = tmSync; tmSync();
      const boxes = () => [...md.querySelectorAll('#m_att input[value]')];
      const allSync = () => { $('#m_all').checked = boxes().every((b) => b.checked); };
      $('#m_all').onchange = () => boxes().forEach((b) => (b.checked = $('#m_all').checked));
      boxes().forEach((b) => b.addEventListener('change', allSync)); allSync();
      draw();
    },
    actions: [{ label: 'Cancel' }, { label: isNew ? 'Save as draft' : 'Save', cls: 'btn-primary', onClick: (md) => save(md, false) },
      ...(m0.status === 'published' ? [] : [{ label: 'Save & publish to attendees', cls: 'btn-gold', onClick: (md) => save(md, true) }])],
  });
  async function save(md, pub) {
    const v = (s) => md.querySelector(s).value;
    const rows = [...md.querySelectorAll('.pf-arow')].map((r) => ({ title: r.querySelector('[data-f=t]').value.trim(), owner_id: r.querySelector('[data-f=o]').value || null, minutes: Number(r.querySelector('[data-f=m]').value) || 0, notes: r.querySelector('[data-f=n]').value.trim() || null })).filter((a) => a.title);
    const users = [...md.querySelectorAll('#m_att input[value]:checked')].map((b) => b.value);
    const row = { title: v('#m_t').trim(), starts_at: fromAb(`${v('#m_d')}T${v('#m_s') || '10:00'}`), duration_min: Number(v('#m_l')), teams: md.querySelector('#m_tm').checked, location: v('#m_lo').trim() || null, purpose: v('#m_p').trim() || null, agenda: rows };
    if (!row.title) throw new Error('Give the meeting a title.');
    if (!v('#m_d')) throw new Error('Choose the date.');
    if (pub && !users.length) throw new Error('Choose at least one attendee.');
    let id = m0.id;
    if (isNew) { const { data, error } = await db.from('meetings').insert(row).select('id').single(); if (error) throw error; id = data.id; }
    else { const { error } = await db.from('meetings').update(row).eq('id', id); if (error) throw error; }
    const before = new Set(invited || []), add = users.filter((u) => !before.has(u)), rm = [...before].filter((u) => !users.includes(u));
    if (add.length) { const { error } = await db.from('meeting_attendees').insert(add.map((u) => ({ meeting_id: id, user_id: u }))); if (error) throw error; }
    if (rm.length) await db.from('meeting_attendees').delete().eq('meeting_id', id).in('user_id', rm);
    const saved = { ...m0, ...row, id };
    if (pub || m0.status === 'published') {
      // A published meeting that changed: update the Outlook invite; changed times or topics are shown as new again.
      await publish(saved, users, !isNew && m0.status === 'published' && (m0.starts_at !== row.starts_at || JSON.stringify(m0.agenda) !== JSON.stringify(rows)));
    } else toast('Draft saved. Publish it when it is ready.');
    after?.(id);
  }
}

async function meetingPdf(btn, m, A, tasks) {
  const old = btn.innerHTML; btn.disabled = true; btn.innerHTML = 'Preparing…';
  try {
    const { pdfReport } = await import('../report-pdf.js'), sl = slots(m);
    const blocks = [{ type: 'kpis', items: [['When', new Date(m.starts_at).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric', timeZone: TZ }), `${tm(m.starts_at)} Alberta, ${m.duration_min} min`],
      ['Where', m.teams ? 'Microsoft Teams' : (m.location || '—')], ['Attendees', String(A.length), `${A.filter((a) => a.read_at).length} read the agenda`], ['Status', ST[m.status][0]]] }];
    if (m.purpose) blocks.push({ type: 'heading', text: 'Purpose' }, { type: 'text', text: m.purpose });
    blocks.push({ type: 'heading', text: 'Agenda' }, { type: 'table', head: ['#', 'Time', 'Topic', 'Led by', 'Notes'], widths: { 0: 8, 1: 30, 3: 32 },
      body: (m.agenda || []).map((a, i) => [String(i + 1), `${tm(sl[i][0])} - ${tm(sl[i][1])}`, a.title, nameOf(a.owner_id), a.notes || '']) });
    blocks.push({ type: 'heading', text: 'Attendees' }, { type: 'table', head: ['Name', 'Read the agenda', 'Reply', 'Comment'],
      body: A.map((a) => [nameOf(a.user_id), a.read_at ? new Date(a.read_at).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short', timeZone: TZ }) : 'Not yet', a.response ? RESP[a.response][0] : '', a.comment || '']) });
    if (m.minutes) blocks.push({ type: 'heading', text: 'Minutes and decisions' }, { type: 'text', text: m.minutes });
    if (tasks.length) blocks.push({ type: 'heading', text: 'Action items' }, { type: 'table', head: ['Action', 'Who', 'Due', 'Status'], body: tasks.map((t) => [t.title, nameOf(t.assigned_to), t.due_date || '', t.done ? 'Done' : 'Open']) });
    await pdfReport({ title: m.title, subtitle: whenText(m.starts_at, m.duration_min).replace(/ · [^·]*your time$/, ''), file: `meeting-${abLocal(m.starts_at).slice(0, 10)}-${m.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}.pdf`, by: state.profile.full_name || state.profile.email, blocks });
  } catch (err) { fail(err); }
  btn.disabled = false; btn.innerHTML = old;
}

/** On sign-in: a pop-up for each newly published agenda the person has not read yet. */
export async function checkNewAgendas() {
  try {
    const { data } = await db.from('meeting_attendees').select('meeting_id, meetings!inner(id, title, starts_at, duration_min, status, agenda, purpose)')
      .eq('user_id', state.profile.id).is('read_at', null).eq('meetings.status', 'published').gte('meetings.starts_at', new Date(Date.now() - 2 * 3600e3).toISOString());
    const list = (data || []).map((r) => r.meetings).filter((m) => { try { return !sessionStorage.getItem('gi_agenda_' + m.id); } catch { return true; } }).sort((a, b) => (a.starts_at < b.starts_at ? -1 : 1));
    const m = list[0]; if (!m) return;
    try { sessionStorage.setItem('gi_agenda_' + m.id, '1'); } catch { /* private window */ }
    const sl = slots(m);
    modal({
      title: '📌 New meeting agenda',
      body: `<div class="pf-push" style="margin-bottom:12px"><b style="font-size:16px">${esc(m.title)}</b><br>${esc(whenText(m.starts_at, m.duration_min))}</div>
        ${m.purpose ? `<p style="white-space:pre-wrap">${esc(m.purpose)}</p>` : ''}
        <div class="pf-agenda">${(m.agenda || []).map((a, i) => `<div class="pf-ai"><span class="t">${tm(sl[i][0])} – ${tm(sl[i][1])}</span><b>${esc(a.title)}</b>${a.owner_id ? `<small style="color:#667085">Led by ${esc(nameOf(a.owner_id))}</small>` : ''}</div>`).join('')}</div>
        ${list.length > 1 ? `<p style="color:#667085">You have ${list.length - 1} more new agenda${list.length > 2 ? 's' : ''} in Meetings.</p>` : ''}`,
      actions: [{ label: 'Later' }, { label: 'Open and confirm', cls: 'btn-gold', onClick: () => { location.hash = `#/meetings/${m.id}`; } }],
    });
  } catch { /* the pop-up is a convenience; Meetings shows the same */ }
}
