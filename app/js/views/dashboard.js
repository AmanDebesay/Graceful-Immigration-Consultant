import { db, state, can, esc, icon, fmtDate, initials, today, timeAgo, staffName, clientAvatar, callFn, modal, toast } from '../core.js';
import { CASE_LABEL, APPT_LABEL, editAppointment, editKeyDate } from '../crm.js';

const ACTIVE = ['open', 'in_progress', 'submitted', 'decision_pending'];
const PENDING = ['submitted', 'decision_pending'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const PALETTE = ['#2F6FDE', '#7E57C2', '#E07B39', '#E6B04A', '#3FA34D', '#B8861F', '#0B2A5C', '#8A94A6'];
// Case application types grouped the way the practice reports on them.
const CATEGORY = {
  'Express Entry PR': 'Permanent Residence', 'Provincial Nominee (AAIP)': 'Permanent Residence', 'PR Card Renewal': 'Permanent Residence',
  'Spousal Sponsorship': 'Family Sponsorship', 'Parent/Grandparent Sponsorship': 'Family Sponsorship',
  'Work Permit': 'Work Permit', 'Work Permit Extension': 'Work Permit', 'LMIA (Employer)': 'Work Permit',
  'Study Permit': 'Study Permit', 'Study Permit Extension': 'Study Permit',
  'Visitor Visa (TRV)': 'Visitor & Super Visa', 'Super Visa': 'Visitor & Super Visa', 'Visitor Record': 'Visitor & Super Visa',
  'Refugee Claim': 'Refugee & Protection', 'PRRA / H&C': 'Refugee & Protection', Citizenship: 'Citizenship',
};
const FLAG = '<svg class="dk-flag" viewBox="0 0 220 210" aria-hidden="true"><defs><linearGradient id="pole" x1="0" x2="1"><stop offset="0" stop-color="#8A94A6"/><stop offset=".5" stop-color="#F4F6FA"/><stop offset="1" stop-color="#6B7385"/></linearGradient><linearGradient id="fshade" x1="0" x2="1"><stop offset="0" stop-color="#000" stop-opacity=".18"/><stop offset=".35" stop-color="#fff" stop-opacity=".12"/><stop offset=".7" stop-color="#000" stop-opacity=".12"/><stop offset="1" stop-color="#fff" stop-opacity=".08"/></linearGradient></defs><rect x="10" y="6" width="6" height="204" rx="3" fill="url(#pole)"/><circle cx="13" cy="6" r="6" fill="#E9C46A"/><g class="dk-flag-cloth"><svg x="16" y="16" width="190" height="95" viewBox="0 0 9600 4800" preserveAspectRatio="none"><path fill="#D52B1E" d="M0 0h2400v4800H0zM7200 0h2400v4800H7200z"/><path fill="#fff" d="M2400 0h4800v4800H2400z"/><path fill="#D52B1E" d="m4890 4430-45-863a95 95 0 0 1 111-98l859 151-116-320a65 65 0 0 1 20-73l941-762-212-99a65 65 0 0 1-34-79l186-572-542 115a65 65 0 0 1-73-38l-105-247-423 454a65 65 0 0 1-111-57l204-1052-327 189a65 65 0 0 1-91-27l-332-652-332 652a65 65 0 0 1-91 27l-327-189 204 1052a65 65 0 0 1-111 57l-423-454-105 247a65 65 0 0 1-73 38l-542-115 186 572a65 65 0 0 1-34 79l-212 99 941 762a65 65 0 0 1 20 73l-116 320 859-151a95 95 0 0 1 111 98l-45 863z"/></svg><rect x="16" y="16" width="190" height="95" fill="url(#fshade)"/></g></svg>';
const STATUS_PILL = { open: 'p-blue', in_progress: 'p-gold', submitted: 'p-navy', decision_pending: 'p-amber', approved: 'p-green', refused: 'p-red', withdrawn: 'p-grey', closed: 'p-grey' };
const STAGE_LABEL = { new: 'New lead', contacted: 'Contacted', consultation_booked: 'Consultation booked', assessed: 'Assessed', retained: 'Active client', completed: 'Service completed', abandoned: 'Abandoned', closed_lost: 'Lost' };
const monthKey = (d) => String(d).slice(0, 7);
const ISO = { canada: 'CA', eritrea: 'ER', ethiopia: 'ET', sudan: 'SD', 'south sudan': 'SS', somalia: 'SO', kenya: 'KE', uganda: 'UG', nigeria: 'NG', ghana: 'GH', egypt: 'EG', morocco: 'MA',
  india: 'IN', pakistan: 'PK', bangladesh: 'BD', 'sri lanka': 'LK', nepal: 'NP', philippines: 'PH', china: 'CN', vietnam: 'VN', 'south korea': 'KR', japan: 'JP', iran: 'IR', iraq: 'IQ', syria: 'SY',
  afghanistan: 'AF', lebanon: 'LB', jordan: 'JO', turkey: 'TR', 'saudi arabia': 'SA', yemen: 'YE', ukraine: 'UA', russia: 'RU', 'united kingdom': 'GB', uk: 'GB', 'united states': 'US', usa: 'US',
  mexico: 'MX', brazil: 'BR', colombia: 'CO', jamaica: 'JM', haiti: 'HT', france: 'FR', germany: 'DE', italy: 'IT', spain: 'ES', israel: 'IL', 'united arab emirates': 'AE', uae: 'AE', rwanda: 'RW', congo: 'CD', cameroon: 'CM' };
const flagOf = (n) => { const c = ISO[String(n).trim().toLowerCase()]; return c ? String.fromCodePoint(...[...c].map((x) => 0x1F1E6 + x.charCodeAt(0) - 65)) : '🌐'; };
const pct = (a, b) => (b ? Math.round(((a - b) / b) * 100) : null);

export async function render(el, _params, ctx) {
  const p = state.profile;
  const first = (p.full_name || '').split(' ')[0] || 'there';
  ctx?.setTitle?.(`<span class="wb">Welcome back, <em>${esc(first)}!</em></span><small>Here's an overview of your immigration practice.</small>`, true);

  const crm = can('crm.view');
  const nowIso = new Date().toISOString();
  const in120 = new Date(Date.now() + 120 * 86400000).toLocaleDateString('en-CA');
  const ago30 = new Date(Date.now() - 30 * 86400000).toLocaleDateString('en-CA');
  const none = { data: [] };
  const work = can('checklists.work') || can('cases.approve'), manage = can('agreements.manage'), drafter = !manage && can('agreements.draft');
  const [contacts, cases, appts, tasks, docs, myLists, agrQ, outlook] = await Promise.all([
    crm ? db.from('contacts').select('id, full_name, citizenship, stage, services, created_at').order('created_at', { ascending: false }).limit(5000) : none,
    crm ? db.from('cases').select('id, contact_id, title, application_type, status, opened_on, decision_on, created_at, contacts(full_name)').order('created_at', { ascending: false }).limit(5000) : none,
    crm ? db.from('appointments').select('id, contact_id, title, kind, starts_at, ends_at, location, meeting_link, notes, contacts(full_name)').gte('ends_at', nowIso).order('starts_at').limit(12) : none,
    db.from('tasks').select('id, title, due_date, done, contacts(full_name)').eq('done', false).eq('assigned_to', p.id).order('due_date', { ascending: true, nullsFirst: false }).limit(5),
    crm ? db.from('key_dates').select('id, contact_id, doc_type, expires_on, notes, contacts(full_name)').gte('expires_on', ago30).lte('expires_on', in120).order('expires_on').limit(4) : none,
    work ? db.from('case_checklists').select('id, name, stage, updated_at, cases(case_number, contacts(full_name))').eq('assigned_to', p.id).neq('stage', 'approved').order('updated_at', { ascending: false }).limit(8) : none,
    manage ? db.from('agreements').select('id, number, review_requested_at, review_requested_by, contacts(full_name)').eq('status', 'draft').eq('reviewer_id', p.id).not('review_requested_at', 'is', null).order('review_requested_at').limit(8)
      : drafter ? db.from('agreements').select('id, number, review_requested_at, review_note, reviewer_id, contacts(full_name)').eq('status', 'draft').eq('created_by', p.id).order('created_at', { ascending: false }).limit(8) : none,
    // Your Outlook calendar for the next 2 weeks (meetings and events made outside the dashboard too)
    callFn('comms', { action: 'cal_list', mailbox: 'me', start: nowIso, end: new Date(Date.now() + 14 * 864e5).toISOString() }).catch(() => null),
  ]);
  const { clBadge } = work ? await import('./checklists.js') : {};
  // Deadlines: overdue in red at the top; due within 7 days in amber. Last month's reconciliation reminder.
  const soon7 = new Date(Date.now() + 7 * 86400000).toLocaleDateString('en-CA');
  const [dueQ, mcQ] = await Promise.all([crm ? db.from('deadlines').select('id, contact_id, title, due_on, contacts(full_name)').eq('done', false).lte('due_on', soon7).order('due_on').limit(12) : none,
    can('finance.view') ? db.from('month_closes').select('month').eq('month', (() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return d.toLocaleDateString('en-CA').slice(0, 8) + '01'; })()).maybeSingle() : { data: true }]);
  const overdue = (dueQ.data || []).filter((d) => d.due_on < today()), dueSoon = (dueQ.data || []).filter((d) => d.due_on >= today());
  const dlRow = (d) => `<a href="#/contacts/${d.contact_id}" style="color:inherit"><b>${esc(d.contacts?.full_name || '')}</b> — ${esc(d.title)} (${d.due_on})</a>`;
  const deadlineBanner = (overdue.length ? `<div class="alert err" style="margin-bottom:12px">${icon('alert')} <b>${overdue.length} overdue deadline${overdue.length > 1 ? 's' : ''}:</b> ${overdue.slice(0, 4).map(dlRow).join(' · ')} <a href="#/deadlines">Open deadlines →</a></div>` : '')
    + (dueSoon.length ? `<div class="alert warn" style="margin-bottom:12px">${icon('clock')} <b>Due within 7 days:</b> ${dueSoon.slice(0, 4).map(dlRow).join(' · ')}${dueSoon.length > 4 ? ` and ${dueSoon.length - 4} more` : ''} <a href="#/deadlines">Open deadlines →</a></div>` : '')
    + (!mcQ.data && new Date().getDate() >= 5 ? `<div class="alert info" style="margin-bottom:12px">Last month's reconciliation is still open. <a href="#/weekly">Sign it off →</a></div>` : '');
  const C = contacts.data || [], K = cases.data || [];

  // ── KPIs ──
  const thisM = monthKey(today()), lastD = new Date(); lastD.setDate(1); lastD.setMonth(lastD.getMonth() - 1);
  const lastM = lastD.toLocaleDateString('en-CA').slice(0, 7), year = today().slice(0, 4);
  const clients = C.filter((c) => c.stage !== 'closed_lost' && c.stage !== 'abandoned');
  const newThis = C.filter((c) => monthKey(new Date(c.created_at).toLocaleDateString('en-CA')) === thisM).length;
  const newLast = C.filter((c) => monthKey(new Date(c.created_at).toLocaleDateString('en-CA')) === lastM).length;
  const openedThis = K.filter((k) => monthKey(k.opened_on) === thisM).length, openedLast = K.filter((k) => monthKey(k.opened_on) === lastM).length;
  const approvedYear = K.filter((k) => k.status === 'approved' && String(k.decision_on || '').startsWith(year)).length;
  const approvedPrev = K.filter((k) => k.status === 'approved' && String(k.decision_on || '').startsWith(String(year - 1))).length;
  const pending = K.filter((k) => PENDING.includes(k.status)).length;
  const trend = (d, label, fallback) => d === null ? `<span class="kpi-sub">${fallback}</span>`
    : `<span class="kpi-delta ${d < 0 ? 'neg' : ''}">${icon(d < 0 ? 'down' : 'up')}${Math.abs(d)}%</span><span class="kpi-sub">${label}</span>`;
  const H3 = (ico, t) => `<h3><span class="dk-hi">${icon(ico)}</span>${t}</h3>`;
  const PT = { 'Total Clients': 't-blue', 'Active Cases': 't-purple', 'Cases Approved': 't-green', 'Pending Cases': 't-amber' };
  const kpi = (label, value, ico, tone, sub, href) => `<a class="dk-kpi ${PT[label] || 't-blue'}" href="${href}"><span class="dk-kpi-ico ${tone}">${icon(ico)}</span>
    <span class="dk-kpi-body"><small>${label}</small><b>${value}</b><span class="dk-kpi-foot">${sub}</span></span></a>`;

  // ── Case types (donut) ──
  const typeCount = {};
  for (const k of K) { const cat = CATEGORY[k.application_type] || 'Other'; typeCount[cat] = (typeCount[cat] || 0) + 1; }
  const types = Object.entries(typeCount).sort((a, b) => b[1] - a[1]);
  if (!types.length) [['Family Sponsorship', 0], ['Work Permit', 0], ['Study Permit', 0], ['Other', 0]].forEach((t) => types.push(t));
  let acc = 0;
  const stops = K.length ? types.map(([, n], i) => { const a = (acc / K.length) * 360; acc += n; return `${PALETTE[i % PALETTE.length]} ${a}deg ${(acc / K.length) * 360}deg`; }).join(',') : '#E3E1DC 0deg 360deg';

  // ── Monthly trends (this year) ──
  const opened = MONTHS.map((_, i) => K.filter((k) => monthKey(k.opened_on) === `${year}-${String(i + 1).padStart(2, '0')}`).length);
  const approved = MONTHS.map((_, i) => K.filter((k) => k.status === 'approved' && monthKey(k.decision_on || '') === `${year}-${String(i + 1).padStart(2, '0')}`).length);
  const top = Math.max(4, ...opened, ...approved), step = Math.ceil(top / 4), axis = step * 4;

  // ── Clients by country ──
  const byCountry = {};
  for (const c of clients) { const k = (c.citizenship || '').trim() || 'Not recorded'; byCountry[k] = (byCountry[k] || 0) + 1; }
  const countries = Object.entries(byCountry).sort((a, b) => b[1] - a[1]);
  const shown = countries.slice(0, 6), others = countries.slice(6).reduce((s, [, n]) => s + n, 0);
  if (others) shown.push(['Others', others]);

  // ── Recent clients with their latest case ──
  const latestCase = {};
  for (const k of K) if (!latestCase[k.contact_id]) latestCase[k.contact_id] = k;
  const recent = C.slice(0, 5);
  const approvals = K.filter((k) => k.status === 'approved').sort((a, b) => String(b.decision_on || '').localeCompare(String(a.decision_on || ''))).slice(0, 4);
  const wall = (iso) => new Date(iso).toLocaleString('sv-SE', { timeZone: 'America/Edmonton' }).replace(' ', 'T').slice(0, 16);
  const wt = (w) => { const h = +w.slice(11, 13), m = w.slice(14, 16); return `${h % 12 || 12}:${m} ${h < 12 ? 'A.M.' : 'P.M.'}`; };
  const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const nowW = wall(nowIso);
  const hubA = (appts.data || []).map((a) => ({ src: 'hub', a, at: wall(a.starts_at), end: a.ends_at ? wall(a.ends_at) : '', kind: APPT_LABEL[a.kind] || 'Appointment',
    title: `${a.title}${a.contacts ? ' · ' + a.contacts.full_name : ''}`, place: a.location, link: a.meeting_link }));
  const same = (h, o) => h.at === o.at && ((h.link && h.link === o.link) || [h.a.title, h.a.contacts?.full_name].some((t) => norm(t) && (norm(o.title).includes(norm(t)) || norm(t).includes(norm(o.title)))));
  const olA = ((outlook && outlook.events) || []).filter((x) => !x.isCancelled).map((x) => ({ src: 'ol', x, at: String(x.start).slice(0, 16), end: String(x.end).slice(0, 16),
    allDay: x.isAllDay, kind: x.isOnlineMeeting ? 'Teams meeting' : 'Outlook calendar', title: x.subject, place: x.location, link: x.joinUrl }))
    .filter((o) => o.end > nowW && !hubA.some((h) => same(h, o)));
  const upcoming = [...hubA, ...olA].sort((a, b) => a.at.localeCompare(b.at)).slice(0, 8);
  // How soon: red within 24 hours (or happening now), yellow within 3 days, green later
  const when = (u) => {
    const start = new Date(`${u.at}:00`), end = u.end ? new Date(`${u.end}:00`) : start, now = new Date(), h = (start - now) / 36e5;
    const dayDiff = Math.round((new Date(u.at.slice(0, 10) + 'T00:00:00') - new Date(nowW.slice(0, 10) + 'T00:00:00')) / 864e5);
    const tone = h < 24 ? 'r' : h < 72 ? 'y' : 'g';
    const label = start <= now && end > now ? 'Happening now' : h < 1 ? `In ${Math.max(1, Math.round(h * 60))} min` : dayDiff === 0 ? `Today · in ${Math.round(h)} h`
      : dayDiff === 1 ? 'Tomorrow' : dayDiff < 7 ? `In ${dayDiff} days · ${start.toLocaleDateString('en-CA', { weekday: 'long' })}` : start.toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric' });
    return { tone, label };
  };
  const daysTo = (d) => Math.round((new Date(d + 'T00:00:00') - new Date(today() + 'T00:00:00')) / 86400000);

  const apptsCard = `      <div class="dk-card"><div class="dk-h">${H3('calendar', 'Upcoming Appointments')}<span class="dk-hl"><a href="#/calendar">Calendar ${icon('arrowr')}</a>${can('crm.edit') ? `<button class="dk-link" id="addAppt">${icon('plus')} Add</button>` : ''}</span></div>
        ${upcoming.length ? `<div class="upc-key"><span class="r">Next 24 hours</span><span class="y">Next 3 days</span><span class="g">Later</span></div>
          <div class="upc-list">${upcoming.map((u, i) => { const w = when(u);
            return `<button class="upc ${w.tone}" ${u.src === 'hub' ? `data-ap="${u.a.id}"` : `data-ol="${i}"`} title="${u.src === 'ol' ? 'From your Outlook calendar: opens in Outlook' : 'Open the appointment'}">
            <span class="upc-d"><b>${+u.at.slice(8, 10)}</b><small>${MONTHS[+u.at.slice(5, 7) - 1].toUpperCase()}</small></span>
            <span class="upc-b"><span class="upc-w">${esc(w.label)}</span><b>${esc(u.title)}</b><small>${u.allDay ? 'All day' : `${wt(u.at)}${u.end && u.end.slice(0, 10) === u.at.slice(0, 10) ? ' – ' + wt(u.end) : ''}`} · ${esc(u.kind)}${u.place ? ' · ' + esc(u.place) : ''}</small></span>
            ${u.link ? `<a class="upc-join" href="${esc(u.link)}" target="_blank" rel="noopener" title="Join the meeting">${icon('video')}<span>Join</span></a>` : `<span class="upc-ic">${icon(u.place === 'Phone' ? 'phone' : 'calendar')}</span>`}</button>`; }).join('')}</div>`
          : `<div class="dk-empty">${icon('calendar')}<p>No upcoming appointments in the next 2 weeks.</p></div>`}
      </div>`;
  const tasksCard = `      <div class="dk-card"><div class="dk-h">${H3('checksq', 'Tasks &amp; Reminders')}<a href="#/tasks">View all ${icon('arrowr')}</a></div>
        ${(tasks.data || []).length ? `<div class="dk-list">${tasks.data.map((t) => `<label class="tk"><input type="checkbox" data-task="${t.id}"><span>${esc(t.title)}${t.contacts ? `<small>${esc(t.contacts.full_name)}</small>` : ''}</span>
          <em class="${t.due_date && t.due_date <= today() ? 'due' : ''}">${t.due_date ? (t.due_date === today() ? 'Today' : t.due_date < today() ? 'Overdue' : fmtDate(t.due_date, { month: 'short', day: 'numeric' })) : ''}</em></label>`).join('')}</div>`
          : `<div class="dk-empty">${icon('checksq')}<p>You're all caught up.</p></div>`}
      </div>`;
  el.innerHTML = `<div class="dk-deskwrap"><div class="dk-deskgrid"><div class="dk-main">
    <div id="suBanner"></div>${deadlineBanner}
    <div class="dk-topbar"><a class="dk-today" href="#/today">${icon('sun')}<span><b>Open Today</b><small>everything that needs you, most urgent first</small></span>${icon('arrowr')}</a>
      <button class="dk-custom" id="dkCustom" title="Choose and arrange the cards on your dashboard">${icon('layers')} Arrange</button></div>
    ${!p.avatar_url ? `<div class="dk-nudge">${icon('camera')}<span><b>Add your photo.</b> It appears on your profile in the top right and helps your team and clients recognise you.</span><a class="btn btn-sm btn-gold" href="#/account">Add photo</a></div>` : ''}
    <div class="dk-hero">
      ${crm ? kpi('Total Clients', clients.length, 'users', 'navy', trend(pct(newThis, newLast), 'from last month', `${newThis} new this month`), '#/contacts') : ''}
      ${crm ? kpi('Active Cases', K.filter((k) => ACTIVE.includes(k.status)).length, 'folder', 'navy', `<span class="kpi-sub">${openedThis} opened this month</span>`, '#/cases') : ''}
      ${crm ? kpi('Cases Approved', approvedYear, 'checksq', 'gold', trend(pct(approvedYear, approvedPrev), 'vs last year', 'this year'), '#/cases') : ''}
      ${crm ? kpi('Pending Cases', pending, 'clock', 'gold', '<span class="kpi-sub">awaiting IRCC decision</span>', '#/cases') : ''}
      <div class="dk-flagcell">${FLAG}</div>
    ${work || manage || drafter ? `<div class="dk-card dk-queue"><div class="dk-qhead"><span class="dk-qico">${icon('clipboard')}</span><div class="dk-qt"><h3>Your Work Queue</h3>
        ${(myLists.data || []).length || (agrQ.data || []).length ? '' : '<p>Nothing waiting for you. Work handed to you appears here and in Tasks.</p>'}</div>
        <div class="dk-qlinks">${work ? `<a class="dk-link" href="#/checklists">${icon('checksq')} My checklists${(myLists.data || []).length ? ` (${myLists.data.length})` : ''}</a>` : ''}<a class="dk-link" href="#/guide">${icon('book')} How it works</a></div></div>
      ${(myLists.data || []).length || (agrQ.data || []).length ? `<div class="dk-list">
        ${(agrQ.data || []).map((a) => `<a class="rc" href="#/agreements/${a.id}"><span class="rc-av">${icon('file')}</span><b>${manage ? 'Review & sign' : 'Draft'} ${esc(a.number)}</b>
          <span class="rc-type">${esc(a.contacts?.full_name || '')}${manage ? ` · from ${esc(staffName(a.review_requested_by))}` : ''}</span><span class="rc-date">${a.review_requested_at ? timeAgo(a.review_requested_at) : ''}</span>
          <span class="pill ${manage ? 'p-amber' : a.review_requested_at ? 'p-gold' : a.review_note ? 'p-red' : 'p-grey'}">${manage ? 'Needs your review' : a.review_requested_at ? 'With RCIC' : a.review_note ? 'Changes requested' : 'In progress'}</span></a>`).join('')}
        ${(myLists.data || []).map((c) => `<a class="rc" href="#/checklists/${c.id}"><span class="rc-av">${icon('checksq')}</span><b>${esc(c.cases?.contacts?.full_name || '')}</b>
          <span class="rc-type">${esc(c.name)}</span><span class="rc-date">${timeAgo(c.updated_at)}</span>${clBadge(c.stage)}</a>`).join('')}</div>` : ''}</div>` : '<div class="dk-queue dk-queue-none"></div>'}
      <div class="dk-actions">
        ${can('crm.edit') ? `<a class="dk-act gold" href="#/contacts?new=1">${icon('plus')}<span>Add New Client</span>${icon('arrowr')}</a>` : ''}
        ${crm ? `<button class="dk-act" id="bookC">${icon('calendar')}<span>Book Consultation</span>${icon('arrowr')}</button>` : ''}
      </div>
    </div>

    <div id="dkPerf"></div>
    <div id="dkInspire"></div>
    ${crm ? `<div class="dk-row r3">
      <div class="dk-card"><div class="dk-h">${H3('layers', 'Case Types')}<small>All cases</small></div>
        <div class="donut-wrap"><div class="donut" style="background:conic-gradient(${stops})"><div><b>${K.length}</b><span>${K.length === 1 ? 'Case' : 'Cases'}</span></div></div>
          <ul class="legend">${types.slice(0, 7).map(([t, n], i) => `<li><i style="background:${PALETTE[i % PALETTE.length]}"></i><span>${esc(t)}</span><b>${n}</b></li>`).join('')}</ul></div>
      </div>
      <div class="dk-card"><div class="dk-h">${H3('trend', 'Monthly Case Trends')}<div class="dk-legend"><span><i class="navy"></i>New cases</span><span><i class="gold"></i>Approvals</span></div></div>
        <div class="bars"><div class="bars-y">${[4, 3, 2, 1, 0].map((n) => `<span>${n * step}</span>`).join('')}</div>
          <div class="bars-plot">${MONTHS.map((m, i) => `<div class="bars-m" title="${m}: ${opened[i]} new, ${approved[i]} approved"><div class="bars-pair"><i class="navy" style="height:${(opened[i] / axis) * 100}%"></i><i class="gold" style="height:${(approved[i] / axis) * 100}%"></i></div><small>${m}</small></div>`).join('')}</div></div>
      </div>
      <div class="dk-card dk-country"><div class="dk-h">${H3('globe', 'Clients by Country')}<small>Citizenship</small></div>
        ${shown.length ? `<ul class="countries">${shown.map(([n, v], i) => `<li><i class="cflag">${n === 'Not recorded' || n === 'Others' ? '🌐' : flagOf(n)}</i><span>${esc(n)}</span><div class="cbar"><em style="width:${(v / clients.length) * 100}%"></em></div><b>${Math.round((v / clients.length) * 100)}%</b></li>`).join('')}</ul>`
          : `<div class="dk-empty">${icon('globe')}<p>Add citizenship on client profiles to see where your clients come from.</p></div>`}
      </div>
    </div>

    <div class="dk-row r3">
      <div class="dk-card"><div class="dk-h">${H3('users', 'Recent Clients')}<a href="#/contacts">View all ${icon('arrowr')}</a></div>
        ${recent.length ? `<div class="dk-list">${recent.map((c) => { const k = latestCase[c.id]; return `<a class="rc" href="#/contacts/${c.id}">
          ${clientAvatar(c, 'rc-av')}<b>${esc(c.full_name)}</b>
          <span class="rc-type">${esc(k?.application_type || (c.services || [])[0] || '—')}</span><span class="rc-date">${fmtDate(c.created_at)}</span>
          <span class="pill ${k ? STATUS_PILL[k.status] : 'p-grey'}">${esc(k ? CASE_LABEL[k.status] : STAGE_LABEL[c.stage] || c.stage)}</span></a>`; }).join('')}</div>`
          : `<div class="dk-empty">${icon('users')}<p>No clients yet.</p>${can('crm.edit') ? `<a class="btn btn-gold btn-sm" href="#/contacts?new=1">${icon('plus')} Add your first client</a>` : ''}</div>`}
      </div>
      ${apptsCard}
      ${tasksCard}
    </div>

    <div class="dk-row r3b">
      <div class="dk-card dk-approvals"><div class="dk-h"><h3><span class="ok-dot">${icon('check')}</span>Recent Approvals</h3><a href="#/cases">View all ${icon('arrowr')}</a></div>
        <div class="appr-wrap"><div class="dk-list">${approvals.length ? approvals.map((k) => `<a class="appr" href="#/cases/${k.id}">${icon('file')}<span>${esc(k.application_type || k.title)}<small>${esc(k.contacts?.full_name || '')}</small></span><em>${k.decision_on ? fmtDate(k.decision_on) : ''}</em></a>`).join('')
          : '<p class="dk-muted">Approved cases will be celebrated here.</p>'}</div>
          <div class="congrats">${icon('maple')}<span>Congratulations<br>to our clients!</span></div></div>
      </div>
      <div class="dk-card"><div class="dk-h"><h3><span class="warn-dot">!</span>Documents Expiring Soon</h3>${can('crm.edit') ? `<button class="dk-link" id="addDoc">${icon('plus')} Add</button>` : ''}</div>
        ${(docs.data || []).length ? `<div class="dk-list">${docs.data.map((d) => { const n = daysTo(d.expires_on); return `<button class="dx" data-doc="${d.id}">${icon('file')}<span>${esc(d.doc_type)} – ${esc(d.contacts?.full_name || '')}</span>
          <em>${fmtDate(d.expires_on)}</em><span class="pill ${n < 0 ? 'p-red' : n <= 14 ? 'p-red' : n <= 45 ? 'p-amber' : 'p-gold'}">${n < 0 ? `Expired ${-n}d ago` : n === 0 ? 'Today' : `${n} days`}</span></button>`; }).join('')}</div>`
          : `<div class="dk-empty">${icon('file')}<p>Track passports, permits and medicals so nothing expires unnoticed.</p></div>`}
      </div>
      <a class="dk-banner" href="../public/index.html" target="_blank" rel="noopener"><div><h3>Guiding<br>Brighter Futures</h3><p>Immigration solutions for individuals, families and businesses.</p></div><span>${icon('arrowr')}</span></a>
    </div>` : `<div class="dk-row r3b dk-row-own">${apptsCard}${tasksCard}</div>`}</div>
    <aside class="dk-desk" id="desk"></aside></div></div>`;

  arrange(el);
  import('../desk.js').then((d) => d.mountDesk(el.querySelector('#desk'))).catch((e) => console.warn('desk', e));
  import('../inspire.js').then((d) => d.mountInspire(el.querySelector('#dkInspire'))).catch((e) => console.warn('inspire', e));
  import('./updates.js').then((d) => d.ownerBanner(el.querySelector('#suBanner'))).catch((e) => console.warn('updates', e));
  import('./goals.js').then((g) => g.perfStrip(el.querySelector('#dkPerf'))).catch(() => {});
  el.querySelector('#bookC')?.addEventListener('click', async () => (await import('../staff-booking.js')).bookConsultation());
  el.querySelector('#addAppt')?.addEventListener('click', () => editAppointment());
  el.querySelector('#addDoc')?.addEventListener('click', () => editKeyDate());
  el.querySelectorAll('[data-ap]').forEach((b) => (b.onclick = (e) => { if (e.target.closest('a')) return; editAppointment(appts.data.find((a) => a.id === b.dataset.ap)); }));
  el.querySelectorAll('[data-ol]').forEach((b) => (b.onclick = (e) => { if (e.target.closest('a')) return; const x = upcoming[+b.dataset.ol]?.x; if (x?.webLink) window.open(x.webLink, '_blank', 'noopener'); else location.hash = '#/calendar'; }));
  el.querySelectorAll('[data-doc]').forEach((b) => (b.onclick = () => editKeyDate(docs.data.find((d) => d.id === b.dataset.doc))));
  el.querySelectorAll('[data-task]').forEach((cb) => (cb.onchange = async () => {
    const row = cb.closest('.tk'); row.classList.add('done');
    await db.from('tasks').update({ done: true, done_at: new Date().toISOString() }).eq('id', cb.dataset.task);
    window.dispatchEvent(new Event('refresh-counts'));
  }));
  const reload = () => { if (el.isConnected) render(el, _params, ctx); };
  window.addEventListener('crm-changed', reload, { once: true });
  window.dispatchEvent(new Event('refresh-counts'));
}

// ── Arrange: each person chooses which dashboard sections they see and in what order (kept in this browser) ──
const SECTIONS = [['kpis', 'Key numbers and work queue', '.dk-hero'], ['perf', 'My goals strip', '#dkPerf'], ['inspire', 'Team inspiration', '#dkInspire'],
  ['charts', 'Case charts and countries', '.dk-main > .dk-row.r3:not(.dk-people)'], ['people', 'Recent clients, appointments and tasks', '.dk-people'],
  ['more', 'Approvals, expiring documents', '.dk-main > .dk-row.r3b'], ['desk', 'My Desk (clocks, weather, notes)', '#desk']];
const layoutKey = () => `gi_dash_layout_${state.profile.id}`;
const getLayout = () => { try { return JSON.parse(localStorage.getItem(layoutKey())) || {}; } catch { return {}; } };
function arrange(el) {
  const rows = el.querySelectorAll('.dk-main > .dk-row.r3'); if (!el.querySelector('.dk-people') && rows[1]) rows[1].classList.add('dk-people');
  const L = getLayout(), main = el.querySelector('.dk-main'), order = [...(L.order || []), ...SECTIONS.map((x) => x[0])].filter((k, i, a) => a.indexOf(k) === i);
  for (const k of order) {
    const sec = SECTIONS.find((x) => x[0] === k); if (!sec) continue;
    const node = el.querySelector(sec[2]); if (!node) continue;
    node.hidden = (L.hidden || []).includes(k);
    if (k !== 'desk') main.appendChild(node);
  }
  el.querySelector('.dk-deskgrid')?.classList.toggle('no-desk', (L.hidden || []).includes('desk'));
  el.querySelector('#dkCustom').onclick = () => {
    let o = [...order];
    const hid = new Set(L.hidden || []);
    const mm = modal({ title: 'Arrange your dashboard', body: '<p class="dk-muted" style="margin-top:0">Tick what you want to see and use the arrows to set the order. This is just for you, on this browser.</p><div id="arr"></div>',
      actions: [{ label: 'Reset', onClick: () => { try { localStorage.removeItem(layoutKey()); } catch { /* storage off */ } location.reload(); } }, { label: 'Save', cls: 'btn-gold', onClick: () => {
        try { localStorage.setItem(layoutKey(), JSON.stringify({ order: o, hidden: [...hid] })); } catch { /* storage off */ }
        arrange(el); toast('Dashboard arranged');
      } }] });
    const box = mm.el.querySelector('#arr');
    const draw = () => { box.innerHTML = o.map((k, i) => { const sec = SECTIONS.find((x) => x[0] === k); return sec ? `<div class="check" style="align-items:center"><input type="checkbox" data-k="${k}" ${hid.has(k) ? '' : 'checked'}><span style="flex:1;font-weight:600">${sec[1]}</span>
      ${k === 'desk' ? '<small class="dk-muted">right column</small>' : `<button class="btn btn-sm btn-ghost" data-up="${i}" ${i ? '' : 'disabled'}>↑</button><button class="btn btn-sm btn-ghost" data-dn="${i}" ${i < o.length - 1 ? '' : 'disabled'}>↓</button>`}</div>` : ''; }).join(''); };
    box.onclick = (e) => {
      const u = e.target.closest('[data-up]'), d = e.target.closest('[data-dn]'), c = e.target.closest('[data-k]');
      if (u) { const i = +u.dataset.up; [o[i - 1], o[i]] = [o[i], o[i - 1]]; draw(); }
      if (d) { const i = +d.dataset.dn; [o[i + 1], o[i]] = [o[i], o[i + 1]]; draw(); }
      if (c) { c.checked ? hid.delete(c.dataset.k) : hid.add(c.dataset.k); }
    };
    draw();
  };
}
