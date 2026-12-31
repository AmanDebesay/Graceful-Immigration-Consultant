// AI Agent (owner only). The agent reads the practice's records and proposes actions; nothing changes until the owner
// approves each proposal, one by one. Every proposal shows the full reasoning, the evidence it relied on (each record
// with its date and a link to open it) and what to check before approving. The owner can edit what approving does.
// Master switch and permission switches at the top; every read, proposal and decision is in the Activity tab.
import { db, state, esc, icon, toast, fail, callFn, rpc, fmtDate, fmtDateTime, timeAgo, kpis, modal, confirmBox } from '../core.js';
import { money, issueReceipt } from '../fin.js';
import { APP_TYPES } from '../crm.js';
import { TYPES, newLetterData } from '../letter-templates.js';

const KIND = { task: ['Task', 'checksq'], deadline: ['Deadline', 'clock'], note: ['File note', 'note'], milestone: ['Timeline stage', 'flag'], case_update: ['Case update', 'briefcase'],
  new_client: ['New client', 'user'], email_reply: ['Email reply', 'mail'], file_email: ['File email', 'folder'], save_document: ['Save document', 'folder'],
  open_case: ['Open a case', 'briefcase'], trust_payment: ['Pay from trust', 'bank'], record_payment: ['Payment received', 'dollar'], invoice: ['Invoice', 'file'], journal: ['Accounting entry', 'coins'], draft: ['Draft', 'pen'], request_docs: ['Request documents', 'upload'], check_answer: ['Program check answer', 'checksq'], program_update: ['Program list correction', 'route'], other: ['Other', 'sparkle'] };
const DL = { ircc_letter: 'IRCC letter response', medical: 'Medical', biometrics: 'Biometrics', passport: 'Passport / ID', imm5744: 'IMM 5744', status_check: 'Status check', court: 'Federal Court', internal: 'Internal', agreement_end: 'Agreement end', other: 'Other' };
const AFTER = { open: 'Opened', in_progress: 'Preparing', submitted: 'Submitted to IRCC', decision_pending: 'Awaiting decision' };
const PERMS = [
  ['can_cases', 'Read client and case files', 'Cases, checklists, deadlines, tasks, notes, history, document names'],
  ['can_email', 'Read company email', 'Matching emails to clients, flags, reply drafts, client folders in Outlook'],
  ['can_files', 'Read document contents', 'Only the files you tick when you ask for a letter draft'],
  ['can_money', 'Read invoices and books', 'Payments, invoices and trust; proposes receipts, invoices and trust payments'],
  ['can_web', 'Look up public sources', 'Laws and IRCC pages, every night; no client details are ever sent'],
];
const CONF = { high: ['High confidence', 'ok'], medium: ['Medium confidence', 'wait'], low: ['Low confidence', 'hi'] };

export async function render(el) {
  if (state.profile.role !== 'owner') { el.innerHTML = `<div class="card"><div class="empty">${icon('lock')}<div>The agent is for the owner only.</div></div></div>`; return; }
  let tab = sessionStorage.getItem('gi_agent_tab') || 'today';
  let running = false, cfg = null, props = [], cases = [], mails = {}, people = null;

  const load = async () => {
    const [s, p] = await Promise.all([
      db.from('agent_settings').select('*').eq('id', 1).maybeSingle(),
      db.from('agent_proposals').select('*, cases(case_number, title), contacts(full_name)').order('created_at', { ascending: false }).limit(400)]);
    if (s.error) throw s.error;
    cfg = s.data; props = p.data || [];
    // the emails behind email proposals, and the client list for choosing another client
    const ids = [...new Set(props.filter((x) => x.status === 'pending' && x.payload?.mail_id).map((x) => x.payload.mail_id))];
    mails = {};
    if (ids.length) { const { data } = await db.from('agent_mail').select('id, mailbox, sender, sender_name, subject, preview, received_at, web_link, matched_by').in('id', ids); for (const m of data || []) mails[m.id] = m; }
    if (!people && props.some((x) => x.status === 'pending' && x.kind === 'file_email')) people = (await db.from('contacts').select('id, full_name').order('full_name').limit(5000)).data || [];
  };

  const draw = async () => {
    const waiting = props.filter((p) => p.status === 'pending');
    const since = Date.now() - 30 * 864e5, recent = props.filter((p) => p.decided_at && Date.parse(p.decided_at) > since);
    el.innerHTML = `${CSS}
      <div class="card ag-ctl"><div class="ag-sw">
          <button class="ag-big ${cfg?.enabled ? 'on' : ''}" id="agOn" role="switch" aria-checked="${!!cfg?.enabled}"><span></span></button>
          <div><b>The agent is ${cfg?.enabled ? 'ON' : 'OFF'}</b><small>${cfg?.enabled ? 'It can review what you allow below and propose actions. It never acts on its own.' : 'It reads nothing and proposes nothing. Proposals already waiting can still be approved or rejected.'}</small></div></div>
        <div class="ag-perms">${PERMS.map(([k, label, hint]) => `<label class="ag-perm"><input type="checkbox" data-perm="${k}" ${cfg?.[k] ? 'checked' : ''}><span><b>${label}</b><small>${hint}</small></span></label>`).join('')}</div>
        <p class="ag-priv">${icon('lock')} Only you can open this page. For a review, the client's records, including names, are sent to the AI service (Anthropic). Email addresses, phone and ID numbers are taken out first, except inside a document you tick yourself for a letter draft. Every read, proposal and decision is logged under Activity.</p></div>
      ${kpis([
        { icon: 'alert', label: 'Waiting for you', value: waiting.length, tone: 'amber', key: 'queue' },
        { icon: 'checksq', label: 'Approved (30 days)', value: recent.filter((p) => p.status === 'done').length, tone: 'green', key: 'done' },
        { icon: 'x', label: 'Rejected (30 days)', value: recent.filter((p) => p.status === 'rejected').length, tone: 'red', key: 'done' },
        { icon: 'alert', label: 'Could not be done', value: props.filter((p) => p.status === 'failed').length, tone: 'purple', key: 'done' }])}
      <div class="seg ag-tabs" id="agTab"><button data-k="today">Today</button><button data-k="clients">Clients: to-do and flags</button><button data-k="queue">Waiting for approval${waiting.length ? ` (${waiting.length})` : ''}</button><button data-k="mail">Email</button><button data-k="draft">Draft a letter</button><button data-k="review">Review a case</button><button data-k="library">Laws and IRCC pages</button><button data-k="teach">Teach the agent</button><button data-k="done">Decided</button><button data-k="log">Activity</button></div>
      <div id="agBody"></div>`;
    el.querySelectorAll('#agTab button').forEach((b) => { b.classList.toggle('on', b.dataset.k === tab); b.onclick = () => { tab = b.dataset.k; sessionStorage.setItem('gi_agent_tab', tab); draw(); }; });
    el.querySelectorAll('[data-kp]').forEach((b) => (b.onclick = () => { tab = b.dataset.kp; draw(); }));
    el.querySelector('#agOn').onclick = () => setCfg({ enabled: !cfg?.enabled });
    el.querySelectorAll('[data-perm]').forEach((c) => (c.onchange = () => setCfg({ [c.dataset.perm]: c.checked })));
    const body = el.querySelector('#agBody');
    if (tab === 'today') await todayTab(body);
    else if (tab === 'draft') await draftTab(body);
    else if (tab === 'library') await libraryTab(body);
    else if (tab === 'clients') await clientsTab(body);
    else if (tab === 'queue') queue(body, waiting);
    else if (tab === 'review') await review(body);
    else if (tab === 'mail') await mailTab(body);
    else if (tab === 'teach') await teachTab(body);
    else if (tab === 'done') decided(body);
    else await activity(body);
  };

  const setCfg = async (patch) => {
    try {
      const { error } = await db.from('agent_settings').update(patch).eq('id', 1);
      if (error) throw error;
      Object.assign(cfg, patch);
      toast('enabled' in patch ? (patch.enabled ? 'The agent is on' : 'The agent is off') : 'Saved');
      draw();
    } catch (e) { fail(e); draw(); }
  };

  const go = (k) => { tab = k; sessionStorage.setItem('gi_agent_tab', k); draw(); };

  // ---- Today: the morning brief, straight from the records (no AI)
  const todayTab = async (body) => {
    body.innerHTML = '<div class="card"><p class="dk-muted" style="padding:16px">Putting your day together…</p></div>';
    const iso = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Edmonton' }), day0 = iso(0);
    const cnt = (q) => q.then((r) => r.count || 0, () => 0);
    const [ap, dl, ml, lib, flags, et, bill, rec, over, msg] = await Promise.all([
      db.from('appointments').select('id, title, starts_at, contact_id, contacts(full_name)').gte('starts_at', new Date(Date.now() - 864e5).toISOString()).lte('starts_at', new Date(Date.now() + 2 * 864e5).toISOString()).order('starts_at'),
      db.from('deadlines').select('id, title, due_on, contact_id, case_id, contacts(full_name)').eq('done', false).lte('due_on', iso(7)).order('due_on').limit(30),
      db.from('agent_mail').select('id, subject, summary, sender_name, sender, received_at, flag, web_link').in('flag', ['reply', 'deadline']).is('answered_at', null).eq('status', 'reviewed').gte('received_at', new Date(Date.now() - 7 * 864e5).toISOString()).order('received_at', { ascending: false }).limit(20),
      db.from('agent_library').select('key, title, url, change_note, changed_at').gte('changed_at', new Date(Date.now() - 7 * 864e5).toISOString()).order('changed_at', { ascending: false }),
      rpc('agent_client_flags').catch(() => []),
      cnt(db.from('etransfers').select('id', { count: 'exact', head: true }).eq('status', 'new')), cnt(db.from('billing_charges').select('id', { count: 'exact', head: true }).in('status', ['todo', 'ready'])),
      cnt(db.from('receipts').select('id', { count: 'exact', head: true }).eq('status', 'ready')), cnt(db.from('invoices').select('id', { count: 'exact', head: true }).in('status', ['open', 'partial']).lt('due_date', day0)),
      cnt(db.from('client_update_drafts').select('id', { count: 'exact', head: true }).eq('status', 'draft'))]);
    const waiting = props.filter((p) => p.status === 'pending'), kinds = {}; waiting.forEach((p) => (kinds[p.kind] = (kinds[p.kind] || 0) + 1));
    const local = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'America/Edmonton' }), appts = (ap.data || []).filter((a) => local(a.starts_at) === day0);
    const red = (flags || []).map((c) => ({ ...c, n: c.flags.filter((f) => f.level === 'red') })).filter((c) => c.n.length).sort((a, b) => b.n.length - a.n.length);
    const box = (ic, title, rows, none, more = '') => `<div class="card td-box"><h3 class="ag-h3">${icon(ic)} ${title}</h3>${rows.length ? `<ul class="td-l">${rows.map((x) => `<li>${x}</li>`).join('')}</ul>` : `<p class="dk-muted">${none}</p>`}${more}</div>`;
    const moneyRows = [[et, 'e-Transfer', ' without a receipt', '#/client-receipts'], [bill, 'charge', ' to bill', '#/billing'], [rec, 'expense receipt', ' to approve', '#/receipts'], [over, 'invoice', ' past due', '#/invoices'], [msg, 'client message', ' to review', '#/today']]
      .filter(([n]) => n).map(([n, w, rest, link]) => `<a href="${link}"><b>${n}</b> ${w}${n > 1 ? 's' : ''}${rest}</a>`);
    body.innerHTML = `<div class="td-g">
      ${box('checksq', `Waiting for your approval (${waiting.length})`, Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<b>${n}</b> ${esc((KIND[k] || KIND.other)[0].toLowerCase())}`), 'Nothing is waiting.', waiting.length ? '<button class="btn btn-gold btn-sm" data-go="queue">Go through them</button>' : '')}
      ${box('calendar', 'Appointments and dates', [...appts.map((a) => `<b>${new Date(a.starts_at).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Edmonton' })}</b> ${esc(a.title || 'Appointment')}${a.contacts ? ` · <a href="#/contacts/${a.contact_id}">${esc(a.contacts.full_name)}</a>` : ''}`),
        ...(dl.data || []).map((d) => `<span class="cv-chip ${d.due_on < day0 ? 'hi' : 'wait'}">${d.due_on < day0 ? 'Missed' : d.due_on === day0 ? 'Today' : fmtDate(d.due_on)}</span> <a href="${d.case_id ? `#/cases/${d.case_id}` : '#/deadlines'}">${esc(d.title)}</a>${d.contacts ? ` · ${esc(d.contacts.full_name)}` : ''}`)], 'No appointments today and no deadline in the next 7 days.')}
      ${box('mail', 'Emails that need an answer', (ml.data || []).map((m) => `<a href="${esc(m.web_link || '#')}" target="_blank" rel="noopener"><b>${esc(m.sender_name || m.sender)}</b>: ${esc(m.subject || '(no subject)')}</a><small>${esc(m.summary || '')}</small>`), 'Nobody is waiting for a reply.')}
      ${box('dollar', 'Money', moneyRows, 'Nothing to do in the books.')}
      ${box('alert', `Client files with red flags (${red.length})`, red.slice(0, 6).map((c) => `<a href="#/contacts/${c.contact_id}"><b>${esc(c.client)}</b></a><small>${esc(c.n[0].text)}${c.n.length > 1 ? ` · and ${c.n.length - 1} more` : ''}</small>`), 'No red flags.', red.length ? '<button class="btn btn-sm" data-go="clients">See all</button>' : '')}
      ${box('scale', 'Laws and IRCC pages that changed this week', (lib.data || []).map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener"><b>${esc(x.title)}</b></a><small>${fmtDate(x.changed_at)} · ${esc(x.change_note || '')}</small>`), 'No changes noticed.')}</div>`;
    body.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
  };

  // ---- Draft a letter: the agent writes a first draft from the client's file; approving it creates a draft in Submission Letters
  const draftTab = async (body) => {
    if (!people) people = (await db.from('contacts').select('id, full_name').order('full_name').limit(5000)).data || [];
    const names = Object.entries(TYPES);
    body.innerHTML = `<div class="card"><div class="card-b"><h3 class="ag-h3">${icon('pen')} First draft of a letter</h3>
      <p class="dk-muted">The agent reads the client's file and the current text of the law, then writes a first draft with the legal test, the arguments and the list of documents. It marks what is missing as <b>[confirm: …]</b>. You approve it, correct it and finalize it yourself; nothing is sent anywhere.</p>
      <div class="ag-grid dr-g"><div class="field"><label>Client</label><input class="input" id="drC" list="drCs" placeholder="Type a name"><datalist id="drCs">${people.map((c) => `<option value="${esc(c.full_name)}">`).join('')}</datalist></div>
        <div class="field"><label>Case</label><select class="input" id="drK"><option value="">Choose the client first</option></select></div>
        <div class="field"><label>Kind of letter</label><select class="input" id="drT">${names.map(([k, v]) => `<option value="${k}">${esc(v.short)}</option>`).join('')}</select></div></div>
      <div class="field"><label>What should it say or focus on? <small class="dk-muted">(optional, but it helps a lot)</small></label><textarea class="input" id="drI" rows="3" placeholder="e.g. The officer ignored the new job letter. Focus on the children's schooling."></textarea></div>
      <div id="drD"></div>
      <button class="btn btn-gold" id="drGo" ${cfg?.enabled && cfg?.can_cases ? '' : 'disabled'}>${icon('sparkle')} Write the first draft</button>
      ${cfg?.enabled && cfg?.can_cases ? '' : `<p class="ag-warn">${icon('alert')} Turn the agent on, and allow it to read client files, at the top first.</p>`}<div id="drO"></div></div></div>`;
    const $ = (q) => body.querySelector(q); let contact = null, caseRows = [];
    $('#drC').onchange = async () => {
      const hit = people.filter((c) => c.full_name === $('#drC').value.trim()); contact = null; $('#drD').innerHTML = '';
      if (!hit.length) { $('#drK').innerHTML = '<option value="">Choose the client first</option>'; return; }
      if (hit.length > 1) toast('Two clients have this name. Check the case number below.');
      const ids = hit.map((c) => c.id);
      const [{ data: cs }, { data: ks }, { data: docs }] = await Promise.all([db.from('contacts').select('id, full_name, date_of_birth, citizenship, country, location, status_in_canada').in('id', ids),
        db.from('cases').select('id, contact_id, case_number, title, application_type, uci, ircc_file_number').in('contact_id', ids).order('created_at', { ascending: false }),
        db.from('client_documents').select('id, contact_id, name, mime, size, created_at').in('contact_id', ids).order('created_at', { ascending: false }).limit(150)]);
      contact = cs?.[0] || null; caseRows = ks || [];
      const all = cs || [];
      $('#drK').innerHTML = caseRows.map((k) => `<option value="${k.id}">${esc(k.case_number)} · ${esc(k.title || k.application_type || '')}</option>`).join('') + (all.length === 1 ? '<option value="">Not linked to a case</option>' : '');
      const pick = () => { const k = caseRows.find((x) => x.id === $('#drK').value); if (k) contact = all.find((c) => c.id === k.contact_id) || contact; files(); };
      const files = () => { const list = (docs || []).filter((d) => d.contact_id === contact?.id && (/pdf|jpe?g|png|webp|gif/i.test(d.mime || '') || /\.(pdf|jpe?g|png|webp|gif)$/i.test(d.name)));
        $('#drD').innerHTML = !cfg?.can_files ? '<p class="dk-muted">To let it read documents, tick <b>Read document contents</b> at the top.</p>' : list.length ? `<div class="field"><label>Documents it may read in full <small class="dk-muted">(tick only what matters, e.g. the refusal letter; up to 12)</small></label><div class="dr-f">${list.map((d) => `<label class="check"><input type="checkbox" data-doc="${d.id}"><span>${esc(d.name)} <small class="dk-muted">${fmtDate(d.created_at)}</small></span></label>`).join('')}</div>
          <small class="dk-muted">${icon('lock')} A ticked document goes to the AI service as it is, including any ID numbers printed in it.</small></div>` : '<p class="dk-muted">No PDF or picture on this client\'s file yet.</p>'; };
      $('#drK').onchange = pick; pick();
    };
    $('#drGo').onclick = async () => {
      if (!contact) return toast('Choose the client from the list');
      const type = $('#drT').value, T = TYPES[type], k = caseRows.find((x) => x.id === $('#drK').value) || null, ids = [...body.querySelectorAll('[data-doc]:checked')].map((x) => x.dataset.doc);
      if (ids.length > 12) return toast('Tick at most 12 documents');
      const btn = $('#drGo'), out = $('#drO'); btn.disabled = true;
      out.innerHTML = `<p class="dk-muted ag-busy">${icon('sparkle')} Writing… this usually takes 2 to 5 minutes. You can leave this page; the draft will be under Waiting for approval.</p>`;
      try {
        const { data: org } = await db.from('org_settings').select('*').eq('id', 1).single();
        const base = newLetterData(type, { contact, caseRow: k, org: org || {} }), title = `${T.short}${k ? ` · ${k.case_number}` : ''}`;
        const spec = { label: T.label, short: T.short, kind: T.kind, test: T.test, opening_help: T.opening.help, conclusion_hint: T.conclusion, enclosures_hint: T.enclosures,
          sections: T.sections.map((x) => ({ key: x.key, heading: x.heading, help: x.help, optional: !!x.optional })), particulars: T.particulars.map((p) => ({ key: Array.isArray(p) ? p[0] : p, label: Array.isArray(p) ? p[1] : p })) };
        const { run_id } = await callFn('agent', { action: 'draft_letter', contact_id: contact.id, case_id: k?.id || null, type, title, letter: spec, base, instructions: $('#drI').value, document_ids: ids });
        for (let i = 0; i < 90 && document.body.contains(out); i++) {
          await new Promise((ok) => setTimeout(ok, 5000));
          const [a, b] = await Promise.all([db.from('agent_proposals').select('id').eq('run_id', run_id).limit(1), db.from('agent_log').select('detail').eq('run_id', run_id).eq('action', 'fail').limit(1)]);
          if (a.data?.length) { await load(); if (document.body.contains(out)) { out.innerHTML = `<div class="ag-over"><p><b>The draft is ready.</b> Read it and its weak points before approving.</p><button class="btn btn-primary" id="drSee">Open the draft</button></div>`; out.querySelector('#drSee').onclick = () => go('queue'); } btn.disabled = false; return; }
          if (b.data?.length) { out.innerHTML = `<p class="ag-warn">${icon('alert')} ${esc(b.data[0].detail)}</p>`; btn.disabled = false; return; }
        }
        out.innerHTML = `<p class="ag-warn">${icon('alert')} This is taking too long. Look under Waiting for approval in a few minutes, or try again with fewer documents.</p>`;
      } catch (e) { out.innerHTML = ''; fail(e); }
      btn.disabled = false;
    };
  };

  // ---- Laws and IRCC pages the agent reads every night
  const libraryTab = async (body) => {
    const { data, error } = await db.from('agent_library').select('key, title, url, topic, as_of, checked_at, changed_at, change_note, error').order('topic').order('key'); if (error) throw error;
    const groups = {}; (data || []).forEach((x) => (groups[x.topic] ||= []).push(x));
    const num = (k) => parseFloat(String(k).split(' ')[1]) || 0, last = (data || []).map((x) => x.checked_at).filter(Boolean).sort().pop();
    body.innerHTML = `<div class="card ag-ctl"><div class="cl-top"><div><b>${(data || []).length} public pages</b><small>${last ? `Last read ${fmtDateTime(last)}. ` : 'Not read yet. '}Read every night. When something changes, you see it here and in your morning brief.</small></div>
        <button class="btn btn-gold" id="lbGo" ${cfg?.enabled && cfg?.can_web ? '' : 'disabled'}>${icon('globe')} Read them now</button></div>
      <p class="dk-muted" style="margin:8px 0 0">${icon('lock')} Only these public addresses are opened. Nothing about you or your clients is sent. The law text comes from the Department of Justice's open data, which can be a few weeks behind: check the official page before you rely on it.</p></div>
      ${Object.entries(groups).map(([g, l]) => `<div class="card td-box" style="margin-bottom:12px"><h3 class="ag-h3">${icon('scale')} ${esc(g)}</h3><ul class="td-l">${l.sort((a, b) => num(a.key) - num(b.key)).map((x) => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title)}</a>${x.changed_at ? ` <span class="cv-chip wait">Changed ${fmtDate(x.changed_at)}</span>` : ''}${x.error ? ` <span class="cv-chip hi">Could not be read</span>` : ''}
        ${x.change_note ? `<small>${esc(x.change_note)}</small>` : x.error ? `<small>${esc(x.error)}</small>` : x.as_of ? `<small>Text current to ${esc(x.as_of)}</small>` : ''}</li>`).join('')}</ul></div>`).join('')}`;
    body.querySelector('#lbGo').onclick = async (e) => { e.currentTarget.disabled = true; try { await callFn('agent', { action: 'library' }); toast('Reading… this takes about a minute.'); setTimeout(() => { if (document.body.contains(body) && tab === 'library') libraryTab(body).catch(fail); }, 45000); } catch (er) { fail(er); } };
  };

  // ---- Clients: exact flags from the records, plus the agent's short review and to-do list for each client
  let onlyRed = false, cq = '', opened = new Set();
  const WHO = { us: ['Us', 'blue'], client: ['Client', 'wait'], ircc: ['IRCC', 'na'] };
  const noTags = (s) => String(s || '').replace(/\s*\[[A-Z]\d+\]/g, '');
  const clientsTab = async (body) => {
    if (!body.innerHTML) body.innerHTML = '<div class="card"><p class="dk-muted" style="padding:16px">Checking every file…</p></div>';
    const [flags, rv] = await Promise.all([rpc('agent_client_flags'), db.from('agent_client_reviews').select('*')]);
    if (rv.error) throw rv.error;
    const R = Object.fromEntries((rv.data || []).map((r) => [r.contact_id, r]));
    const red = (c) => c.flags.filter((f) => f.level === 'red').length;
    const rows = (flags || []).sort((a, b) => red(b) - red(a) || b.flags.length - a.flags.length || a.client.localeCompare(b.client));
    const open = (r) => (r?.todo || []).filter((t) => t.state === 'open');
    const waitN = (rv.data || []).filter((r) => r.status === 'queued' || r.status === 'running').length;
    const card = (c) => {
      const r = R[c.contact_id], busy = r && (r.status === 'queued' || r.status === 'running'), todo = (r?.todo || []).filter((t) => t.state !== 'dismissed'), op = opened.has(c.contact_id);
      return `<div class="card cl-card"><div class="cl-h"><div class="cl-n"><a href="#/contacts/${c.contact_id}">${esc(c.client)}</a><small>${c.active_cases} active case${c.active_cases === 1 ? '' : 's'} · Agreed ${money(c.agreed)} · Paid ${money(c.paid)} · <span class="${+c.owing > 0 ? 'cl-bad' : ''}">Owing ${money(c.owing)}</span> · In trust ${money(c.trust)}</small></div>
          <button class="btn btn-ghost btn-sm" data-fix="${c.contact_id}" title="Tell the agent what it got wrong about this client">${icon('pen')} Correct it</button>
          <button class="btn btn-sm" data-rv="${c.contact_id}" ${busy || !cfg?.enabled ? 'disabled' : ''}>${icon('sparkle')} ${busy ? (r.status === 'running' ? 'Reading…' : 'Waiting…') : r?.reviewed_at ? 'Review again' : 'Review'}</button></div>
        <div class="cl-g"><div><h4>Flags</h4>${c.flags.length ? `<ul class="cl-f">${c.flags.map((f) => `<li class="${f.level}"><a href="${esc(f.link)}">${esc(f.text)}</a></li>`).join('')}</ul>` : '<p class="dk-muted">Nothing flagged.</p>'}</div>
          <div><h4>To do</h4>${r?.status === 'failed' ? `<p class="ag-warn">${icon('alert')} ${esc(r.error || 'The review failed.')}</p>` : ''}
            ${todo.length ? `<ul class="cl-t">${todo.map((t) => `<li class="${t.state}"><div class="cl-tx"><b>${esc(t.text)}</b> <span class="cv-chip ${WHO[t.who]?.[1] || 'na'}">${WHO[t.who]?.[0] || ''}</span>${t.urgent ? ' <span class="cv-chip hi">Urgent</span>' : ''}${t.due ? ` <small>by ${fmtDate(t.due)}</small>` : ''}
                <details><summary>Why?</summary><p>${esc(noTags(t.why))}</p>${(t.evidence || []).map((e) => `<div class="cl-e">${e.link ? `<a href="${esc(e.link)}"${/^https/.test(e.link) ? ' target="_blank" rel="noopener"' : ''}>${esc(e.source)}${e.label ? `: ${esc(e.label)}` : ''}</a>` : `<b>${esc(e.source)}</b>`}${e.date ? ` · ${fmtDate(e.date)}` : ''}${e.unknown ? ' <span class="cv-chip hi">Not found in the file: check this</span>' : ''}<br>${esc(e.detail)}</div>`).join('')}</details></div>
                ${t.state === 'added' ? `<small class="cl-in">${icon('check')} In Tasks</small>` : `<span class="cl-bt"><button class="btn btn-sm btn-gold" data-add="${t.id}" data-cid="${c.contact_id}">Add to Tasks</button><button class="btn btn-ghost btn-sm" data-dis="${t.id}" data-cid="${c.contact_id}">Not needed</button></span>`}</li>`).join('')}</ul>`
              : `<p class="dk-muted">${r?.reviewed_at ? 'Nothing to do.' : busy ? 'The agent will read this file shortly.' : 'Not reviewed yet.'}</p>`}</div></div>
        ${r?.reviewed_at ? `<details class="cl-m" data-more="${c.contact_id}" ${op ? 'open' : ''}><summary>What happened, the agreement, what we know <small>· reviewed ${timeAgo(r.reviewed_at)}</small></summary>
          <div class="cl-g3"><div><h4>So far</h4><p>${esc(noTags(r.situation))}</p></div><div><h4>Agreement</h4><p>${esc(noTags(r.agreement))}</p></div>
          <div><h4>What we know</h4><ul>${(r.known || []).map((x) => `<li>${esc(noTags(x))}</li>`).join('')}</ul></div><div><h4>Still missing</h4><ul>${(r.missing || []).map((x) => `<li>${esc(noTags(x))}</li>`).join('') || '<li>Nothing noted</li>'}</ul></div></div></details>` : ''}</div>`;
    };
    const list = () => {
      const show = rows.filter((c) => (!onlyRed || red(c) || open(R[c.contact_id]).some((t) => t.urgent)) && (!cq || c.client.toLowerCase().includes(cq)));
      const box = body.querySelector('#clL'); box.innerHTML = show.map(card).join('') || '<div class="card"><p class="dk-muted" style="padding:16px">No client matches.</p></div>';
      box.querySelectorAll('[data-more]').forEach((d) => (d.ontoggle = () => (d.open ? opened.add(d.dataset.more) : opened.delete(d.dataset.more))));
      box.querySelectorAll('[data-rv]').forEach((b) => (b.onclick = () => start(b.dataset.rv)));
      box.querySelectorAll('[data-fix]').forEach((b) => (b.onclick = () => teachForm({ contact_id: b.dataset.fix, title: 'What did it get wrong?' },   // then it reads this client again with the correction
        (row) => (cfg?.enabled && cfg?.can_cases && row.contact_id && document.body.contains(body) && tab === 'clients' ? start(row.contact_id) : null)).catch(fail)));
      const act = (b, add, due) => { b.disabled = true; return callFn('agent', { action: 'todo', contact_id: b.dataset.cid, id: b.dataset.add || b.dataset.dis, add, due }).then(() => { toast(add ? 'Added to your tasks' : 'Removed from the list'); return clientsTab(body); }); };
      box.querySelectorAll('[data-dis]').forEach((b) => (b.onclick = () => act(b, false).catch((e) => { fail(e); b.disabled = false; })));
      box.querySelectorAll('[data-add]').forEach((b) => (b.onclick = () => { const t = R[b.dataset.cid].todo.find((x) => x.id === b.dataset.add);
        modal({ title: 'Add to Tasks', icon: 'checksq', body: `<p style="margin-top:0"><b>${esc(t.text)}</b></p><div class="field"><label>Due date <small class="dk-muted">(optional)</small></label><input class="input" type="date" id="tdD" value="${esc(t.due || '')}"></div>`,
          actions: [{ label: 'Cancel' }, { label: 'Add to Tasks', cls: 'btn-gold', onClick: (m) => act(b, true, m.querySelector('#tdD').value) }] }); }));
    };
    const nRed = rows.reduce((n, c) => n + red(c), 0), nTodo = rows.reduce((n, c) => n + open(R[c.contact_id]).length, 0);
    body.innerHTML = `<div class="card ag-ctl"><div class="cl-top"><div><b>${rows.length} client files with something going on</b><small>${nRed} red flag${nRed === 1 ? '' : 's'} · ${nTodo} to-do${nTodo === 1 ? '' : 's'} for you to decide${waitN ? ` · <span id="clW">${waitN} waiting to be read</span>` : ''}</small></div>
        <button class="btn btn-gold" id="clAll" ${cfg?.enabled && cfg?.can_cases && !waitN ? '' : 'disabled'}>${icon('sparkle')} ${waitN ? 'Reading files…' : `Review all ${rows.length} clients`}</button></div>
      <p class="dk-muted" style="margin:8px 0 0">Flags come straight from your books and records and are always current. The to-do lists are written by the agent; nothing becomes a task until you click <b>Add to Tasks</b>.</p>
      ${cfg?.enabled ? '' : `<p class="ag-warn">${icon('alert')} Turn the agent on at the top to get to-do lists.</p>`}
      <div class="ag-row"><input class="input" id="clQ" placeholder="Find a client…" value="${esc(cq)}" style="flex:1"><label class="check"><input type="checkbox" id="clR" ${onlyRed ? 'checked' : ''}><span>Only files that need attention now</span></label></div></div><div id="clL"></div>`;
    list();
    body.querySelector('#clQ').oninput = (e) => { cq = e.target.value.trim().toLowerCase(); list(); };
    body.querySelector('#clR').onchange = (e) => { onlyRed = e.target.checked; list(); };
    body.querySelector('#clAll').onclick = async () => { if (await confirmBox('Review all clients', `The agent will read ${rows.length} client files, one by one. This uses AI credit and takes several minutes. You can keep working; if you close this page it carries on in the background, more slowly.`, 'Start')) start(); };
    const start = async (cid) => {
      try { await callFn('agent', { action: 'queue_reviews', contact_id: cid }); await clientsTab(body); run(); } catch (e) { fail(e); }
    };
    // Two at a time while the page is open; the server carries on every 15 minutes if it is closed
    const run = async () => {
      if (running) return; running = true;
      const worker = async () => { while (document.body.contains(body) && tab === 'clients') {
        const r = await callFn('agent', { action: 'review_next' }); if (!r.result) return;
        if (document.body.contains(body) && !document.querySelector('.overlay')) await clientsTab(body); } };
      try { await Promise.all([worker(), worker()]); } catch (e) { fail(e); }
      running = false; if (document.body.contains(body) && !document.querySelector('.overlay')) clientsTab(body).catch(fail);
    };
    if (waitN && cfg?.enabled) run();
  };

  // ---- Waiting for approval: one card per proposal, with the full reasoning and evidence
  const queue = (body, list) => {
    const top = `<div class="card ag-ctl"><div class="cl-top"><div><b>${list.length ? `${list.length} waiting for you` : 'Nothing is waiting for you'}</b><small>New emails and payments are checked every 15 minutes. Money comes first.</small></div>
      <button class="btn" id="agMoney" ${cfg?.enabled && cfg?.can_money ? '' : 'disabled'}>${icon('dollar')} Check payments now</button></div></div>`;
    const M = ['new_client', 'record_payment', 'trust_payment', 'invoice'];
    body.innerHTML = top + [...list].sort((a, b) => M.includes(b.kind) - M.includes(a.kind)).map(card).join('');
    body.querySelector('#agMoney').onclick = async (e) => { e.currentTarget.disabled = true; try { const r = await callFn('agent', { action: 'scan_money' }); toast(r.proposed ? `${r.proposed} new proposal${r.proposed > 1 ? 's' : ''}` : 'No new payments or charges'); await load(); draw(); } catch (er) { fail(er); draw(); } };
    body.querySelectorAll('[data-ok]').forEach((b) => (b.onclick = () => decide(b.dataset.ok, true, b)));
    body.querySelectorAll('[data-no]').forEach((b) => (b.onclick = () => reject(b.dataset.no)));
    body.querySelectorAll('[data-why]').forEach((b) => (b.onclick = () => b.closest('.ag-card').classList.toggle('open')));
  };

  const tagged = (s) => esc(s).replace(/\[([A-Z]\d+)\]/g, '<span class="ag-ref">$1</span>');
  const card = (p) => {
    const [kl, ki] = KIND[p.kind] || KIND.other, [cl, cc] = CONF[p.confidence] || CONF.medium;
    const ev = Array.isArray(p.evidence) ? p.evidence : [], checks = Array.isArray(p.checks) ? p.checks : [];
    return `<div class="card ag-card open" data-id="${p.id}">
      <div class="ag-h"><span class="ag-ic">${icon(ki)}</span><div class="ag-t"><small>${kl}${p.cases ? ` · <a href="#/cases/${p.case_id}">${esc(p.cases.case_number)}</a>` : ''}${p.contacts ? ` · ${esc(p.contacts.full_name)}` : ''} · ${timeAgo(p.created_at)}</small>
        <b>${esc(p.title)}</b></div><span class="cv-chip ${cc}">${cl}</span></div>
      <p class="ag-sum">${esc(p.summary)}</p>${mailBox(mails[p.payload?.mail_id])}
      <button class="btn btn-ghost btn-sm" data-why>${icon('info')} Why the agent proposes this</button>
      <div class="ag-why">
        <h4>How it came to this</h4><p class="ag-reason">${tagged(p.reasoning)}</p>
        <h4>Evidence it relied on (${ev.length})</h4>
        ${ev.length ? `<ul class="ag-ev">${ev.map((e) => `<li><span class="ag-ref">${esc(e.ref)}</span><div><b>${esc(e.source)}${e.label ? `: ${esc(e.label)}` : ''}</b>${e.date ? ` <small>${fmtDate(e.date)}</small>` : ''}
          ${e.unknown ? ' <span class="cv-chip hi">Not found in the file: check this</span>' : ''}<div>${esc(e.detail)}</div></div>${e.link ? `<a class="btn btn-ghost btn-sm" href="${esc(e.link)}">Open</a>` : ''}</li>`).join('')}</ul>`
          : `<p class="ag-warn">${icon('alert')} The agent gave no evidence. Don't approve unless you have checked it yourself.</p>`}
        ${checks.length ? `<h4>Check before approving</h4><ul class="ag-chk">${checks.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
      </div>
      <div class="ag-do"><h4>What approving does <small>(you can change it)</small></h4>${editor(p)}</div>
      <div class="ag-act"><button class="btn" data-no="${p.id}">${icon('x')} Reject</button><button class="btn btn-gold" data-ok="${p.id}">${icon('check')} ${{ email_reply: 'Approve and send', record_payment: 'Open the receipt form', invoice: 'Approve and post', trust_payment: 'Approve and record', draft: 'Approve: create the draft', new_client: 'Approve: create the file' }[p.kind] || 'Approve'}</button></div></div>`;
  };

  const MB = { email: 'matched by sender address', case_no: 'matched by case number', file_no: 'matched by file number', application_no: 'matched by IRCC application number', uci: 'matched by UCI', agent: 'suggested by the agent', owner: 'chosen by you' };
  const mailBox = (m) => m ? `<div class="ag-mail"><div><b>${esc(m.sender_name || m.sender)}</b> <small>&lt;${esc(m.sender)}&gt; · ${fmtDateTime(m.received_at)} · ${esc(m.mailbox)}</small></div>
    <div class="ag-mail-s">${esc(m.subject || '(no subject)')}</div><div class="ag-mail-p">${esc(String(m.preview || '').slice(0, 700))}${String(m.preview || '').length > 700 ? '…' : ''}</div>
    ${m.web_link ? `<a href="${esc(m.web_link)}" target="_blank" rel="noopener">Open in Outlook</a>` : ''}</div>` : '';
  const editor = (p) => {
    const v = p.payload || {}, f = (k, label, html) => `<div class="field"><label>${label}</label>${html}</div>`;
    const inp = (k, val, type = 'text') => `<input class="input" data-f="${k}" type="${type}" value="${esc(val ?? '')}">`;
    const sel = (k, opts, val) => `<select class="input" data-f="${k}">${Object.entries(opts).map(([o, l]) => `<option value="${o}" ${o === val ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    if (p.kind === 'task') return `<div class="ag-grid">${f('title', 'Task', inp('title', v.title))}${f('date', 'Due', inp('date', v.date, 'date'))}${f('priority', 'Priority', sel('priority', { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' }, v.priority))}</div>${f('details', 'Details', `<textarea class="input" data-f="details" rows="2">${esc(v.details)}</textarea>`)}<small class="dk-muted">Assigned to you.</small>`;
    if (p.kind === 'deadline') return `<div class="ag-grid">${f('title', 'Deadline', inp('title', v.title))}${f('date', 'Date', inp('date', v.date, 'date'))}${f('deadline_kind', 'Kind', sel('deadline_kind', DL, v.deadline_kind))}${f('owner', 'Who must act', sel('owner', { us: 'Us', client: 'The client', ircc: 'IRCC' }, v.owner))}</div>`;
    const kv = (rows) => `<div class="ag-kv">${rows.filter(([, x]) => x).map(([k, x]) => `<span>${k}</span><b>${esc(x)}</b>`).join('')}</div>`, noteBox = (k, label, val) => f(k, label, `<textarea class="input" data-f="${k}" rows="4">${esc(val)}</textarea>`);
    const appSel = () => sel('application_type', { '': 'Choose…', ...Object.fromEntries(APP_TYPES.map((x) => [x, x])) }, v.application_type);
    if (p.kind === 'case_update') return `<div class="ag-grid">${f('status', 'Case status', sel('status', { '': 'Leave as it is', in_progress: 'Preparing', submitted: 'Submitted', decision_pending: 'Awaiting decision', approved: 'Approved', refused: 'Refused' }, v.status || ''))}${f('submitted_on', 'Submitted on', inp('submitted_on', v.submitted_on, 'date'))}${f('decision_on', 'Decision on', inp('decision_on', v.decision_on, 'date'))}${f('next_action_on', 'Next action due', inp('next_action_on', v.next_action_on, 'date'))}</div>
      ${f('ircc_status', 'IRCC status', inp('ircc_status', v.ircc_status))}${f('next_action', 'Next action', inp('next_action', v.next_action))}<small class="dk-muted">Empty boxes are left as they are on the case. A new status can prepare a client message and a charge for you to review, as usual.</small>`;
    if (p.kind === 'new_client') return `<div class="ag-grid">${f('full_name', 'Full name', inp('full_name', v.full_name))}${f('email', 'Email', inp('email', v.email))}${f('phone', 'Phone', inp('phone', v.phone))}${f('language', 'Language', inp('language', v.language))}</div>
      <div class="ag-grid">${f('application_type', 'Application', appSel())}${f('citizenship', 'Citizenship', inp('citizenship', v.citizenship))}${f('country', 'Lives in', inp('country', v.country))}</div>${noteBox('note', 'First note on the file', v.note)}
      <small class="dk-muted">Check the spelling. Then the receipt for ${money(v.amount)}, the emails, the attachments and the case each come up here for their own approval.</small>`;
    if (p.kind === 'open_case') return `<div class="ag-grid">${f('application_type', 'Application', appSel())}${f('title', 'Title (optional)', inp('title', v.title))}</div>${noteBox('description', 'Notes on the case', v.description)}`;
    if (p.kind === 'record_payment') return `${kv([['Amount', money(v.amount)], ['From', v.from], ['Date', fmtDate(v.date)], ['Account', v.account === 'trust' ? 'Client (trust) account' : v.account === 'operating' ? 'Operating account' : 'Not named by the bank'], ['Reference', v.reference], ['Message', v.message]])}
      <small class="dk-muted">Opens your normal receipt form, already filled in. Nothing is recorded until you press Save there.</small>`;
    if (p.kind === 'invoice') return `${kv([['Fee', money(v.amount)], ['Tax', `${v.tax_rate}%`]])}<label class="check"><input type="checkbox" data-f="from_trust" ${v.from_trust !== false ? 'checked' : ''}><span>Pay it from the client's trust money, as far as it goes</span></label><small class="dk-muted">Creates and posts the invoice, the same as Approve in Billing. To change the fee, tax or wording, do it in <a href="#/billing">Billing</a>.</small>`;
    if (p.kind === 'trust_payment') return `${kv([['Invoice', v.number], ['Amount', money(v.amount)]])}<small class="dk-muted">Records the payment and the income in the books today. The bank transfer from trust to operating then shows on your Trust page to do.</small>`;
    if (p.kind === 'save_document') return `<div class="dr-f">${(v.files || []).map((x) => `<label class="check"><input type="checkbox" data-file="${esc(x.name)}" ${(v.skip || []).includes(x.name) ? '' : 'checked'}><span>${esc(x.name)} <small class="dk-muted">${Math.max(1, Math.round(x.size / 1024))} KB</small></span></label>`).join('')}</div><small class="dk-muted">Saved in the client's 02 Client documents folder. A file already there is never replaced.</small>`;
    if (p.kind === 'draft') { const d = v.data || {}; return `${f('title', 'Title', inp('title', v.title))}<div class="dr-p"><p>${esc(d.opening)}</p>${(d.sections || []).filter((s) => s.on).map((s) => `<h5>${esc(s.heading)}</h5><p>${esc(s.text)}</p>`).join('')}<h5>Conclusion</h5><p>${esc(d.conclusion)}</p><h5>Enclosures</h5><ol>${(d.enclosures || []).map((x) => `<li>${esc(x.desc)}</li>`).join('')}</ol></div>
      <small class="dk-muted">Approving creates a <b>draft</b> in Submission Letters, where you edit, check and finalize it. Verify every citation and fact first.</small>`; }
    if (p.kind === 'file_email') return `${f('contact_id', 'Save this email on the file of', `<select class="input" data-f="contact_id">${(people || []).map((c) => `<option value="${c.id}" ${c.id === p.contact_id ? 'selected' : ''}>${esc(c.full_name)}</option>`).join('')}</select>`)}
      <small class="dk-muted">${esc(MB[mails[v.mail_id]?.matched_by] || '')}. It is added to the client's history (Communications) with the email's text.</small>
      <label class="check" style="margin-top:6px"><input type="checkbox" data-f="move" ${v.move === false ? '' : 'checked'}><span>Also move it in Outlook to <b>Clients / the client's name</b></span></label>`;
    if (p.kind === 'email_reply') { const m = mails[v.mail_id]; return `${f('reply', `Reply sent from ${esc(m?.mailbox || 'your mailbox')} to ${esc(m?.sender || '')}`, `<textarea class="input" data-f="reply" rows="8">${esc(v.reply)}</textarea>`)}
      <small class="dk-muted">Approving sends this reply straight away, in the same Outlook conversation, and saves it in Sent Items${p.contact_id ? ' and the client\'s history' : ''}.</small>`; }
    if (p.kind === 'check_answer') { const doc = String(v.item || '').startsWith('doc:') || !['y', 'n', 'u'].includes(v.value); return `${kv([['Question', v.label]])}<div class="ag-grid">${f('value', 'Answer', sel('value', doc ? { h: 'Have it', x: 'Need it', a: 'Not needed' } : { y: 'Yes', n: 'No', u: 'Not sure' }, v.value))}</div>${f('note', 'Note', inp('note', v.note))}`; }
    if (p.kind === 'program_update') return `${kv([['Now', v.old]])}${v.op === 'remove' ? '<b>This item is removed from the list.</b>' : f('text', 'New wording', `<textarea class="input" data-f="text" rows="2" maxlength="500">${esc(v.text)}</textarea>`)}<small class="dk-muted">Changes the program list used by every case. <a href="#/programs/${esc(v.program)}">See the list</a></small>`;
    if (p.kind === 'note') return f('body', 'Note added to the client file', `<textarea class="input" data-f="body" rows="4">${esc(v.body)}</textarea>`);
    if (p.kind === 'milestone') return `<div class="ag-grid">${f('title', 'Stage', inp('title', v.title))}${f('date', 'Date', inp('date', v.date, 'date'))}${f('after', 'Comes after', sel('after', AFTER, v.after))}</div>
      <label class="check"><input type="checkbox" data-f="done" ${v.done !== false ? 'checked' : ''}><span>Already happened</span></label>`;
    return `<pre class="ag-pre">${esc(JSON.stringify(v, null, 2))}</pre>`;
  };

  const edits = (id) => {
    const out = {};
    el.querySelectorAll(`.ag-card[data-id="${id}"] [data-f]`).forEach((i) => (out[i.dataset.f] = i.type === 'checkbox' ? i.checked : i.value));
    const fs = [...el.querySelectorAll(`.ag-card[data-id="${id}"] [data-file]`)]; if (fs.length) out.skip = fs.filter((i) => !i.checked).map((i) => i.dataset.file);
    return out;
  };

  const decide = async (id, approve, btn, note = '') => {
    if (btn) btn.disabled = true;
    const p = props.find((x) => x.id === id);
    if (approve && p?.kind === 'record_payment') {   // the owner completes the receipt in the normal form; then this proposal is done
      try {
        const { data: et, error } = await db.from('etransfers').select('*').eq('id', p.payload.etransfer_id).single(); if (error) throw error;
        if (et.status !== 'new') { toast('This e-Transfer already has its receipt'); await callFn('agent', { action: 'decide', id, approve: true }); await load(); return draw(); }
        await issueReceipt({ ...et, contact_id: p.contact_id || et.contact_id }, { onSaved: () => callFn('agent', { action: 'decide', id, approve: true }).catch(fail) });
      } catch (e) { fail(e); }
      if (btn) btn.disabled = false; return;
    }
    try {
      const r = await callFn('agent', { action: 'decide', id, approve, note, payload: approve ? edits(id) : undefined }), x = r.result || {};
      toast(!approve ? 'Rejected' : x.move_error ? `Filed. It could not be moved in Outlook: ${x.move_error}` : x.moved_to ? `Filed and moved to ${x.moved_to}` : x.next ? `Client file ${x.file_no} created. ${x.next} next step${x.next > 1 ? 's' : ''} to approve` : x.letter_id ? `Draft ${x.number} created` : x.saved ? `${x.saved.length} file${x.saved.length > 1 ? 's' : ''} saved` : x.case_number ? `Case ${x.case_number} opened` : 'Approved and done');
      if (x.letter_id) { location.hash = `#/letters/${x.letter_id}`; return; }
      await load(); draw();
    } catch (e) { fail(e); await load(); if (props.find((x) => x.id === id)?.status === 'pending' && btn) btn.disabled = false; else draw(); }
  };
  const reject = (id) => { const p = props.find((x) => x.id === id), who = p?.contacts?.full_name;
    modal({ title: 'Reject this proposal', icon: 'x', sub: 'Say what was wrong, and choose if the agent should remember it.',
      body: `<div class="field"><label>What was wrong? <small class="dk-muted">(optional if it is just this once)</small></label><textarea class="input" id="rjN" rows="3" maxlength="1000" placeholder="e.g. Do not suggest a reply to IRCC notices. We only log them."></textarea></div>
        <div class="field"><label>Should the agent remember this?</label><select class="input" id="rjK"><option value="">No, just this once (e.g. already done)</option>${who ? `<option value="client">Yes, for ${esc(who)} only</option>` : ''}<option value="all">Yes, for everything it does</option></select></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Reject', cls: 'btn-danger', onClick: async (m) => {
        const note = m.querySelector('#rjN').value.trim(), keep = m.querySelector('#rjK').value;
        if (keep && note.length < 3) { toast('Write what the agent should remember'); return false; }
        if (keep) { const { error } = await db.from('agent_lessons').insert({ body: note, contact_id: keep === 'client' ? p.contact_id : null, proposal_id: id }); if (error) { fail(error); return false; } }
        await decide(id, false, null, note); if (keep) toast('Rejected. The agent will remember this.'); } }] }); };

  // ---- Teach the agent: general rules, or facts and corrections about one client. Used from the next time it reads.
  const allPeople = async () => (people = people || (await db.from('contacts').select('id, full_name').order('full_name').limit(5000)).data || []);
  const teachForm = async ({ id = null, body = '', contact_id = null, title = 'Teach the agent' } = {}, after) => {
    await allPeople();
    modal({ title, icon: 'book', sub: 'Write it the way you would tell a new assistant.',
      body: `<div class="field"><label>What should it know or do differently?</label><textarea class="input" id="tcB" rows="4" maxlength="1000" placeholder="e.g. This client is applying alone. The spouse is not part of the application.">${esc(body)}</textarea></div>
        <div class="field"><label>This is about</label><select class="input" id="tcC"><option value="">Everything the agent does</option>${people.map((c) => `<option value="${c.id}" ${c.id === contact_id ? 'selected' : ''}>${esc(c.full_name)} only</option>`).join('')}</select></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-gold', onClick: async (m) => {
        const row = { body: m.querySelector('#tcB').value.trim(), contact_id: m.querySelector('#tcC').value || null };
        if (row.body.length < 3) { toast('Write what the agent should remember'); return false; }
        const { error } = id ? await db.from('agent_lessons').update(row).eq('id', id) : await db.from('agent_lessons').insert(row);
        if (error) { fail(error); return false; }
        toast('Saved. The agent uses it from now on.'); if (after) await after(row); } }] });
  };
  const teachTab = async (body) => {
    const { data, error } = await db.from('agent_lessons').select('*, contacts(full_name)').order('created_at', { ascending: false }); if (error) throw error;
    const rows = data || [], part = (h, l, none) => `<div class="card td-box" style="margin-bottom:12px"><h3 class="ag-h3">${h}</h3>${l.length ? `<ul class="td-l">${l.map((x) => `<li class="tc-r${x.active ? '' : ' off'}"><div>${x.contacts ? `<a href="#/contacts/${x.contact_id}"><b>${esc(x.contacts.full_name)}</b></a>: ` : ''}${esc(x.body)}
        <small>${fmtDate(x.created_at)}${x.proposal_id ? ' · from a proposal you rejected' : ''}${x.active ? '' : ' · turned off, not used'}</small></div>
        <span class="cl-bt"><button class="btn btn-ghost btn-sm" data-ed="${x.id}">Change</button><button class="btn btn-ghost btn-sm" data-tg="${x.id}">${x.active ? 'Turn off' : 'Turn on'}</button><button class="btn btn-ghost btn-sm" data-rm="${x.id}">Delete</button></span></li>`).join('')}</ul>` : `<p class="dk-muted">${none}</p>`}</div>`;
    body.innerHTML = `<div class="card ag-ctl"><div class="cl-top"><div><b>Teach the agent</b><small>It reads this list every time, before it reviews a client, an email, a payment or writes a letter.</small></div>
        <button class="btn btn-gold" id="tcN">${icon('plus')} Add something</button></div>
      <ul class="ag-chk" style="margin-top:12px"><li><b>A rule:</b> "Always ask for the passport and the refusal letter first."</li><li><b>About one client:</b> "The brother pays for this file."</li><li><b>Your style:</b> "Keep email replies under 80 words and sign as Graceful Immigration."</li></ul>
      <p class="dk-muted" style="margin:10px 0 0">If a date, name or amount is wrong on the client's file, correct it there: flags and amounts come straight from your records. It is used from the next reading; proposals already waiting do not change. Names you write here go to the AI; phone, ID numbers and emails are taken out.</p></div>
      ${part('For everything it does', rows.filter((x) => !x.contact_id), 'No rules yet.')}${part('About one client', rows.filter((x) => x.contact_id), 'Nothing yet. You can also click "Correct it" on a client in the Clients tab.')}`;
    const again = () => (document.body.contains(body) && tab === 'teach' ? teachTab(body) : null), of = (b, k) => rows.find((x) => x.id === b.dataset[k]);
    const run = (q) => q.then(({ error: e }) => { if (e) throw e; return again(); }).catch(fail);
    body.querySelector('#tcN').onclick = () => teachForm({}, again).catch(fail);
    body.querySelectorAll('[data-ed]').forEach((b) => (b.onclick = () => { const x = of(b, 'ed'); teachForm({ id: x.id, body: x.body, contact_id: x.contact_id, title: 'Change this' }, again).catch(fail); }));
    body.querySelectorAll('[data-tg]').forEach((b) => (b.onclick = () => { const x = of(b, 'tg'); run(db.from('agent_lessons').update({ active: !x.active }).eq('id', x.id)); }));
    body.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = async () => { const x = of(b, 'rm'); if (await confirmBox('Delete this?', 'The agent will no longer know it.', 'Delete', true)) run(db.from('agent_lessons').delete().eq('id', x.id)); }));
  };

  // ---- Review a case
  const review = async (body) => {
    if (!cases.length) cases = (await db.from('cases').select('id, case_number, title, application_type, status, contacts(full_name)').not('status', 'in', '(closed,withdrawn)').order('created_at', { ascending: false }).limit(2000)).data || [];
    body.innerHTML = `<div class="card"><div class="card-b">
      <h3 class="ag-h3">${icon('sparkle')} Ask the agent to review a case</h3>
      <p class="dk-muted">It reads the case: checklist, deadlines, tasks, notes, emails and calls logged, and document names. Then it proposes tasks, deadlines, notes and timeline stages, each with its reasons and evidence, for you to approve one by one.</p>
      <div class="ag-row"><input class="input" id="agQ" list="agCases" placeholder="Type a case number or client name" style="flex:1"><datalist id="agCases">${cases.map((c) => `<option value="${esc(`${c.case_number} · ${c.contacts?.full_name || ''} · ${c.application_type || c.title || ''}`)}">`).join('')}</datalist>
        <button class="btn btn-gold" id="agGo" ${cfg?.enabled ? '' : 'disabled'}>${icon('sparkle')} Review this case</button></div>
      ${cfg?.enabled ? '' : `<p class="ag-warn">${icon('alert')} Turn the agent on at the top first.</p>`}
      <div id="agOut"></div></div></div>`;
    body.querySelector('#agGo').onclick = async (e) => {
      const q = body.querySelector('#agQ').value.trim(), c = cases.find((x) => q.startsWith(x.case_number + ' ') || q === x.case_number);
      if (!c) { toast('Pick a case from the list'); return; }
      const out = body.querySelector('#agOut'), btn = e.currentTarget;
      btn.disabled = true; out.innerHTML = `<p class="dk-muted ag-busy">${icon('sparkle')} Reading ${esc(c.case_number)}… this can take a minute.</p>`;
      try {
        const r = await callFn('agent', { action: 'review_case', case_id: c.id });
        out.innerHTML = `<div class="ag-over"><h4>Where ${esc(c.case_number)} stands</h4><p>${esc(r.overview)}</p>
          <p><b>${r.count} proposal${r.count === 1 ? '' : 's'}</b> ${r.count ? 'are waiting for your approval.' : ': nothing needs doing right now.'}</p>
          ${r.count ? '<button class="btn btn-primary" id="agSee">See the proposals</button>' : ''}</div>`;
        await load();
        const see = out.querySelector('#agSee'); if (see) see.onclick = () => { tab = 'queue'; draw(); };
      } catch (er) { out.innerHTML = ''; fail(er); }
      finally { btn.disabled = false; }
    };
  };

  // ---- Email: what the agent read, with flags and summaries
  const FLAG = { deadline: ['Deadline', 'hi'], reply: ['Needs reply', 'wait'], decision: ['Decision / status', 'blue'], money: ['Money', 'ok'], fyi: ['FYI', 'na'] };
  const mailTab = async (body) => {
    const { data, error } = await db.from('agent_mail').select('*, contacts(full_name), cases(case_number)').order('received_at', { ascending: false }).limit(200);
    if (error) throw error;
    const errs = cfg?.mail_errors ? Object.entries(cfg.mail_errors) : [];
    body.innerHTML = `<div class="card ag-ctl"><div class="ag-row" style="margin:0;align-items:flex-end">
        <div class="field" style="flex:1;margin:0"><label>Mailboxes the agent reads <small class="dk-muted">company addresses, separated by commas; empty = your own mailbox</small></label>
          <input class="input" id="agBoxes" value="${esc((cfg?.mailboxes || []).join(', '))}" placeholder="e.g. info@gracefulimmigration.ca"></div>
        <button class="btn" id="agBoxSave">Save</button><button class="btn btn-gold" id="agScan" ${cfg?.enabled && cfg?.can_email ? '' : 'disabled'}>${icon('mail')} Check email now</button></div>
      <p class="dk-muted" style="margin:8px 0 0">${cfg?.enabled && cfg?.can_email ? 'Checked automatically every 15 minutes.' : 'Turn the agent on and tick <b>Read company email</b> at the top to start.'} Last checked: ${cfg?.mail_checked_at ? fmtDateTime(cfg.mail_checked_at) : 'never'}.
        Emails from your own team, newsletters and no-reply senders are listed but not sent to the AI.</p>
      ${errs.map(([b, e]) => `<p class="ag-warn">${icon('alert')} ${esc(b)}: ${esc(e)}</p>`).join('')}</div>
      <div class="card"><table class="table"><thead><tr><th>Received</th><th>From</th><th>Subject and summary</th><th>Client</th><th>Flag</th></tr></thead><tbody>
      ${(data || []).map((m) => { const [fl, fc] = FLAG[m.flag] || ['', 'na'];
        return `<tr><td>${fmtDateTime(m.received_at)}</td><td>${esc(m.sender_name || m.sender)}<br><small class="dk-muted">${esc(m.sender)}</small></td>
          <td><b>${esc(m.subject || '(no subject)')}</b>${m.web_link ? ` <a href="${esc(m.web_link)}" target="_blank" rel="noopener" title="Open in Outlook">${icon('mail')}</a>` : ''}<div class="dk-muted">${esc(m.summary || (m.status === 'skipped' ? m.skip_reason : m.status === 'failed' ? `Not read: ${m.skip_reason || ''}` : m.status === 'new' ? 'Waiting to be read' : ''))}</div></td>
          <td>${m.contacts ? `<a href="#/contacts/${m.contact_id}">${esc(m.contacts.full_name)}</a>${m.cases ? `<br><a href="#/cases/${m.case_id}">${esc(m.cases.case_number)}</a>` : ''}<br><small class="dk-muted">${m.linked ? `saved on file${m.moved_to ? `, in ${esc(m.moved_to)}` : ''}` : esc(MB[m.matched_by] || '')}</small>${m.linked && !m.moved_to ? `<br><button class="btn btn-ghost btn-sm" data-mv="${m.id}">${icon('folder')} Move to client folder</button>` : ''}` : '—'}</td>
          <td>${fl ? `<span class="cv-chip ${fc}">${fl}</span>` : ''}${m.answered_at ? '<br><small class="dk-muted">Answered</small>' : ''}</td></tr>`; }).join('') || '<tr><td colspan="5" class="dk-muted">No emails read yet.</td></tr>'}</tbody></table></div>`;
    body.querySelectorAll('[data-mv]').forEach((b) => (b.onclick = async () => { b.disabled = true; try { const r = await callFn('agent', { action: 'move_mail', id: b.dataset.mv }); toast(`Moved to ${r.moved_to}`); await mailTab(body); } catch (e) { fail(e); b.disabled = false; } }));
    body.querySelector('#agBoxSave').onclick = () => setCfg({ mailboxes: body.querySelector('#agBoxes').value.split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean) });
    body.querySelector('#agScan').onclick = async (e) => {
      e.currentTarget.disabled = true;
      try { await callFn('agent', { action: 'scan_mail' }); toast('Checking email… proposals appear here in a few minutes.'); setTimeout(async () => { await load(); draw(); }, 60000); }
      catch (er) { fail(er); e.currentTarget.disabled = false; }
    };
  };

  // ---- Decided
  const decided = (body) => {
    const list = props.filter((p) => p.status !== 'pending');
    if (!list.length) { body.innerHTML = `<div class="card"><div class="empty">${icon('history')}<div>No decisions yet.</div></div></div>`; return; }
    const ST = { done: ['Approved, done', 'ok'], rejected: ['Rejected', 'na'], failed: ['Approved, could not be done', 'hi'], approved: ['Approved', 'blue'], expired: ['No longer needed', 'na'] };
    body.innerHTML = `<div class="card"><table class="table"><thead><tr><th>Proposal</th><th>Case</th><th>Decision</th><th>When</th><th>Note</th></tr></thead><tbody>
      ${list.map((p) => { const [l, c] = ST[p.status] || ['', 'na']; return `<tr><td><small class="dk-muted">${(KIND[p.kind] || KIND.other)[0]}</small><div>${esc(p.title)}</div></td>
        <td>${p.cases ? `<a href="#/cases/${p.case_id}">${esc(p.cases.case_number)}</a>` : '—'}</td><td><span class="cv-chip ${c}">${l}</span></td>
        <td>${fmtDateTime(p.decided_at)}</td><td>${esc(p.error || p.decision_note || '')}</td></tr>`; }).join('')}</tbody></table></div>`;
  };

  // ---- Activity log
  const activity = async (body) => {
    const { data, error } = await db.from('agent_log').select('*, cases(case_number)').order('at', { ascending: false }).limit(300);
    if (error) throw error;
    const AC = { read: 'Read', propose: 'Proposed', approve: 'You approved', reject: 'You rejected', fail: 'Could not be done', setting: 'Settings changed', teach: 'You taught it', run: 'Run' };
    body.innerHTML = `<div class="card"><table class="table"><thead><tr><th>When</th><th>Who</th><th>What</th><th>Case</th><th>Detail</th></tr></thead><tbody>
      ${(data || []).map((r) => `<tr><td>${fmtDateTime(r.at)}</td><td>${r.actor === 'agent' ? 'Agent' : 'You'}</td><td>${AC[r.action] || esc(r.action)}</td>
        <td>${r.cases ? `<a href="#/cases/${r.case_id}">${esc(r.cases.case_number)}</a>` : '—'}</td><td>${esc(r.detail)}</td></tr>`).join('') || '<tr><td colspan="5" class="dk-muted">Nothing yet.</td></tr>'}</tbody></table></div>`;
  };

  try { await load(); await draw(); } catch (e) { fail(e); el.innerHTML = `<div class="card"><div class="empty">${icon('alert')}<div>The agent page could not load.</div></div></div>`; }
}

const CSS = `<style>
.ag-ctl{padding:16px 18px;margin-bottom:14px}
.ag-sw{display:flex;align-items:center;gap:14px}.ag-sw b{font-size:1.05rem;display:block}.ag-sw small{color:var(--muted)}
.ag-big{width:64px;height:34px;border-radius:20px;border:0;background:#cbd2dc;position:relative;cursor:pointer;flex:none;transition:.2s}
.ag-big span{position:absolute;top:4px;left:4px;width:26px;height:26px;border-radius:50%;background:#fff;transition:.2s;box-shadow:0 1px 3px rgba(0,0,0,.2)}
.ag-big.on{background:#1f9d55}.ag-big.on span{left:34px}
.ag-perms{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px;margin-top:14px}
.ag-perm{display:flex;gap:8px;align-items:flex-start;border:1px solid var(--line,#e3e7ee);border-radius:10px;padding:8px 10px;cursor:pointer}
.ag-perm b{display:block;font-size:.9rem}.ag-perm small{color:var(--muted);font-size:.8rem}
.ag-priv{margin:12px 0 0;color:var(--muted);font-size:.85rem;display:flex;gap:6px;align-items:center}
.ag-tabs{margin:14px 0;flex-wrap:wrap}
.cl-top{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap}.cl-top b{display:block;font-size:1.05rem}.cl-top small{color:var(--muted)}
.cl-card{padding:14px 18px;margin-bottom:12px}.cl-h{display:flex;gap:12px;align-items:flex-start}.cl-n{flex:1;min-width:0}.cl-n a{font-weight:700;font-size:1.05rem}.cl-n small{display:block;color:var(--muted);margin-top:2px}.cl-bad{color:#B42318;font-weight:600}
.cl-card h4{font-size:.8rem;text-transform:uppercase;letter-spacing:.03em;color:var(--muted);margin:10px 0 6px}
.cl-g{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,3fr);gap:20px}.cl-f,.cl-t{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.cl-f li{border-left:3px solid #F0B429;padding:2px 0 2px 9px;font-size:.92rem}.cl-f li.red{border-color:#D92D20}.cl-f a{color:inherit}.cl-f a:hover{text-decoration:underline}
.cl-t li{display:flex;gap:10px;align-items:flex-start;border-bottom:1px solid var(--line,#eef1f5);padding-bottom:6px}.cl-t li.added b{color:var(--muted);font-weight:500}.cl-tx{flex:1;min-width:0}.cl-bt{display:flex;gap:4px;flex:none}.cl-in{color:#067647;white-space:nowrap;display:flex;gap:4px;align-items:center}.cl-in svg{width:14px;height:14px}
.cl-t details{font-size:.88rem;margin-top:2px}.cl-t summary,.cl-m summary{cursor:pointer;color:#175CD3}.cl-t details p{margin:4px 0}.cl-e{background:#f8fafc;border-radius:8px;padding:6px 9px;margin-top:4px}
.cl-m{margin-top:10px;border-top:1px solid var(--line,#eef1f5);padding-top:8px}.cl-g3{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:4px 20px}.cl-g3 p,.cl-g3 ul{margin:0}.cl-g3 ul{padding-left:18px}
@media (max-width:860px){.cl-g{grid-template-columns:minmax(0,1fr);gap:0}.cl-t li{flex-direction:column}}
.cv-chip{display:inline-block;font-size:12px;font-weight:600;border-radius:99px;padding:2px 10px;background:#F4EBFF;color:#6941C6;white-space:nowrap}
.cv-chip.ok{background:#ECFDF3;color:#067647}.cv-chip.wait{background:#FFFAEB;color:#B54708}.cv-chip.na{background:#F2F4F7;color:#667085}.cv-chip.hi{background:#FEF3F2;color:#B42318}.cv-chip.blue{background:#EFF8FF;color:#175CD3}
.ag-card{padding:16px 18px;margin-bottom:12px}
.ag-h{display:flex;gap:12px;align-items:flex-start}.ag-t{flex:1}.ag-t small{color:var(--muted)}.ag-t b{display:block;font-size:1.02rem;margin-top:2px}
.ag-ic{width:38px;height:38px;border-radius:10px;background:#fff4e0;color:#c77d00;display:grid;place-items:center;flex:none}
.ag-sum{margin:10px 0}
.ag-why{display:none;border-left:3px solid #e8b04a;padding:4px 0 4px 14px;margin:8px 0 12px}.ag-card.open .ag-why{display:block}
.ag-why h4,.ag-do h4{font-size:.85rem;text-transform:uppercase;letter-spacing:.03em;color:var(--muted);margin:12px 0 6px}.ag-do h4 small{text-transform:none;letter-spacing:0}
.ag-reason{white-space:pre-wrap;margin:0}
.ag-ref{display:inline-block;font:600 .72rem/1.5 ui-monospace,monospace;background:#eef2f8;color:#2b4a7a;border-radius:5px;padding:0 5px;margin:0 1px}
.ag-ev{list-style:none;padding:0;margin:0;display:grid;gap:6px}.ag-ev li{display:flex;gap:10px;align-items:flex-start;background:#f8fafc;border-radius:8px;padding:8px 10px}.ag-ev li>div{flex:1}.ag-ev small{color:var(--muted)}
.ag-chk{margin:0;padding-left:20px}
.ag-warn{color:#b45309;display:flex;gap:6px;align-items:center}
.ag-do{background:#fbfaf6;border:1px solid #efe6cf;border-radius:10px;padding:4px 12px 10px}
.ag-grid{display:grid;grid-template-columns:2fr 1fr 1fr 1fr;gap:8px}.ag-grid .field{margin:0}
.td-g{display:grid;grid-template-columns:repeat(auto-fit,minmax(330px,1fr));gap:14px;align-items:start}.td-box{padding:14px 18px}.td-l{list-style:none;margin:0 0 8px;padding:0;display:grid;gap:8px}.td-l li{border-bottom:1px solid var(--line,#eef1f5);padding-bottom:7px;font-size:.94rem;overflow-wrap:anywhere}.td-l li:last-child{border:0}.td-l small{display:block;color:var(--muted);margin-top:2px}.td-l a{color:inherit}.td-l a:hover{text-decoration:underline}
.ag-kv{display:grid;grid-template-columns:auto 1fr;gap:4px 16px;margin:4px 0 8px}.ag-kv span{color:var(--muted)}
.dr-g{grid-template-columns:2fr 2fr 1fr;margin-bottom:10px}.dr-f{display:grid;gap:6px;max-height:240px;overflow:auto;border:1px solid var(--line,#e3e7ee);border-radius:10px;padding:10px 12px;background:#fff;margin-bottom:6px}
.dr-p{background:#fff;border:1px solid var(--line,#e3e7ee);border-radius:10px;padding:12px 18px;max-height:460px;overflow:auto;margin-bottom:8px}.dr-p p{white-space:pre-wrap;margin:0 0 10px;line-height:1.5}.dr-p h5{margin:12px 0 4px;font-size:.98rem;color:#0B2A5C}
.ag-pre{white-space:pre-wrap;font-size:.8rem}
.ag-act{display:flex;justify-content:flex-end;gap:8px;margin-top:12px}
.ag-h3{display:flex;gap:8px;align-items:center;margin:0 0 6px}
.ag-row{display:flex;gap:8px;margin-top:10px}
.tc-r{display:flex;gap:12px;align-items:flex-start}.tc-r>div{flex:1;min-width:0}.tc-r small{display:block;color:var(--muted)}.tc-r.off>div{opacity:.55}@media (max-width:640px){.tc-r{flex-direction:column}}
.ag-over{margin-top:14px;background:#f5f8fc;border-radius:10px;padding:10px 14px}
.ag-busy{margin-top:12px}
.ag-mail{background:#f8fafc;border:1px solid #e3e7ee;border-radius:10px;padding:10px 12px;margin:0 0 10px}.ag-mail small{color:var(--muted)}
.ag-mail-s{font-weight:600;margin:4px 0}.ag-mail-p{white-space:pre-wrap;font-size:.9rem;color:#344054;max-height:180px;overflow:auto}
@media (max-width:760px){.ag-grid{grid-template-columns:1fr}.ag-row{flex-direction:column}}
</style>`;
