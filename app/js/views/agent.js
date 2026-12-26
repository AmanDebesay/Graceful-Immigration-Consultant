// AI Agent (owner only). The agent reads the practice's records and proposes actions; nothing changes until the owner
// approves each proposal, one by one. Every proposal shows the full reasoning, the evidence it relied on (each record
// with its date and a link to open it) and what to check before approving. The owner can edit what approving does.
// Master switch and permission switches at the top; every read, proposal and decision is in the Activity tab.
import { db, state, esc, icon, toast, fail, callFn, rpc, fmtDate, fmtDateTime, timeAgo, kpis, modal, confirmBox } from '../core.js';
import { money } from '../fin.js';

const KIND = { task: ['Task', 'checksq'], deadline: ['Deadline', 'clock'], note: ['File note', 'note'], milestone: ['Timeline stage', 'flag'], case_update: ['Case update', 'briefcase'],
  new_client: ['New client', 'user'], email_reply: ['Email reply', 'mail'], file_email: ['File email', 'folder'], save_document: ['Save document', 'folder'],
  record_payment: ['Record payment', 'dollar'], invoice: ['Invoice', 'file'], journal: ['Accounting entry', 'coins'], draft: ['Draft', 'pen'], request_docs: ['Request documents', 'upload'], other: ['Other', 'sparkle'] };
const DL = { ircc_letter: 'IRCC letter response', medical: 'Medical', biometrics: 'Biometrics', passport: 'Passport / ID', imm5744: 'IMM 5744', status_check: 'Status check', court: 'Federal Court', internal: 'Internal', agreement_end: 'Agreement end', other: 'Other' };
const AFTER = { open: 'Opened', in_progress: 'Preparing', submitted: 'Submitted to IRCC', decision_pending: 'Awaiting decision' };
const PERMS = [
  ['can_cases', 'Read client and case files', 'Cases, checklists, deadlines, tasks, notes, history, document names'],
  ['can_email', 'Read company email', 'Matching emails to clients, flags, reply drafts (Email tab)'],
  ['can_files', 'Read document contents', 'Opening uploaded files to check them'],
  ['can_money', 'Read invoices and books', 'Invoices and payments; propose accounting entries'],
  ['can_web', 'Look up public sources', 'IRCC and law pages only; no client details are ever sent'],
];
const CONF = { high: ['High confidence', 'ok'], medium: ['Medium confidence', 'wait'], low: ['Low confidence', 'hi'] };

export async function render(el) {
  if (state.profile.role !== 'owner') { el.innerHTML = `<div class="card"><div class="empty">${icon('lock')}<div>The agent is for the owner only.</div></div></div>`; return; }
  let tab = sessionStorage.getItem('gi_agent_tab') || 'clients';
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
        <p class="ag-priv">${icon('lock')} Only you can open this page. For a review, the client's records, including names, are sent to the AI service (Anthropic). Email addresses, phone and ID numbers are taken out first. Every read, proposal and decision is logged under Activity.</p></div>
      ${kpis([
        { icon: 'alert', label: 'Waiting for you', value: waiting.length, tone: 'amber', key: 'queue' },
        { icon: 'checksq', label: 'Approved (30 days)', value: recent.filter((p) => p.status === 'done').length, tone: 'green', key: 'done' },
        { icon: 'x', label: 'Rejected (30 days)', value: recent.filter((p) => p.status === 'rejected').length, tone: 'red', key: 'done' },
        { icon: 'alert', label: 'Could not be done', value: props.filter((p) => p.status === 'failed').length, tone: 'purple', key: 'done' }])}
      <div class="seg ag-tabs" id="agTab"><button data-k="clients">Clients: to-do and flags</button><button data-k="queue">Waiting for approval${waiting.length ? ` (${waiting.length})` : ''}</button><button data-k="mail">Email</button><button data-k="review">Review a case</button><button data-k="done">Decided</button><button data-k="log">Activity</button></div>
      <div id="agBody"></div>`;
    el.querySelectorAll('#agTab button').forEach((b) => { b.classList.toggle('on', b.dataset.k === tab); b.onclick = () => { tab = b.dataset.k; sessionStorage.setItem('gi_agent_tab', tab); draw(); }; });
    el.querySelectorAll('[data-kp]').forEach((b) => (b.onclick = () => { tab = b.dataset.kp; draw(); }));
    el.querySelector('#agOn').onclick = () => setCfg({ enabled: !cfg?.enabled });
    el.querySelectorAll('[data-perm]').forEach((c) => (c.onchange = () => setCfg({ [c.dataset.perm]: c.checked })));
    const body = el.querySelector('#agBody');
    if (tab === 'clients') await clientsTab(body);
    else if (tab === 'queue') queue(body, waiting);
    else if (tab === 'review') await review(body);
    else if (tab === 'mail') await mailTab(body);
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
    if (!list.length) { body.innerHTML = `<div class="card"><div class="empty">${icon('checksq')}<div>Nothing is waiting for you.</div><small>Open <b>Review a case</b> to ask the agent to go through a file.</small></div></div>`; return; }
    body.innerHTML = list.map(card).join('');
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
      <div class="ag-act"><button class="btn" data-no="${p.id}">${icon('x')} Reject</button><button class="btn btn-gold" data-ok="${p.id}">${icon('check')} ${p.kind === 'email_reply' ? 'Approve and send' : 'Approve'}</button></div></div>`;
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
    if (p.kind === 'file_email') return `${f('contact_id', 'Save this email on the file of', `<select class="input" data-f="contact_id">${(people || []).map((c) => `<option value="${c.id}" ${c.id === p.contact_id ? 'selected' : ''}>${esc(c.full_name)}</option>`).join('')}</select>`)}
      <small class="dk-muted">${esc(MB[mails[v.mail_id]?.matched_by] || '')}. It is added to the client's history (Communications) with the email's text.</small>`;
    if (p.kind === 'email_reply') { const m = mails[v.mail_id]; return `${f('reply', `Reply sent from ${esc(m?.mailbox || 'your mailbox')} to ${esc(m?.sender || '')}`, `<textarea class="input" data-f="reply" rows="8">${esc(v.reply)}</textarea>`)}
      <small class="dk-muted">Approving sends this reply straight away, in the same Outlook conversation, and saves it in Sent Items${p.contact_id ? ' and the client\'s history' : ''}.</small>`; }
    if (p.kind === 'note') return f('body', 'Note added to the client file', `<textarea class="input" data-f="body" rows="4">${esc(v.body)}</textarea>`);
    if (p.kind === 'milestone') return `<div class="ag-grid">${f('title', 'Stage', inp('title', v.title))}${f('date', 'Date', inp('date', v.date, 'date'))}${f('after', 'Comes after', sel('after', AFTER, v.after))}</div>
      <label class="check"><input type="checkbox" data-f="done" ${v.done !== false ? 'checked' : ''}><span>Already happened</span></label>`;
    return `<pre class="ag-pre">${esc(JSON.stringify(v, null, 2))}</pre>`;
  };

  const edits = (id) => {
    const out = {};
    el.querySelectorAll(`.ag-card[data-id="${id}"] [data-f]`).forEach((i) => (out[i.dataset.f] = i.type === 'checkbox' ? i.checked : i.value));
    return out;
  };

  const decide = async (id, approve, btn, note = '') => {
    if (btn) btn.disabled = true;
    try {
      await callFn('agent', { action: 'decide', id, approve, note, payload: approve ? edits(id) : undefined });
      toast(approve ? 'Approved and done' : 'Rejected');
      await load(); draw();
    } catch (e) { fail(e); await load(); draw(); }
  };
  const reject = (id) => modal({ title: 'Reject this proposal', icon: 'x', sub: 'Optional: say why, so the log shows it.',
    body: `<div class="field"><label>Reason</label><textarea class="input" id="rjN" rows="3" placeholder="e.g. Already done by phone; wrong date"></textarea></div>`,
    actions: [{ label: 'Cancel' }, { label: 'Reject', cls: 'btn-danger', onClick: async (m) => { await decide(id, false, null, m.querySelector('#rjN').value); } }] });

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
          <td>${m.contacts ? `<a href="#/contacts/${m.contact_id}">${esc(m.contacts.full_name)}</a>${m.cases ? `<br><a href="#/cases/${m.case_id}">${esc(m.cases.case_number)}</a>` : ''}<br><small class="dk-muted">${m.linked ? 'saved on file' : esc(MB[m.matched_by] || '')}</small>` : '—'}</td>
          <td>${fl ? `<span class="cv-chip ${fc}">${fl}</span>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="5" class="dk-muted">No emails read yet.</td></tr>'}</tbody></table></div>`;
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
    const ST = { done: ['Approved, done', 'ok'], rejected: ['Rejected', 'na'], failed: ['Approved, could not be done', 'hi'], approved: ['Approved', 'blue'] };
    body.innerHTML = `<div class="card"><table class="table"><thead><tr><th>Proposal</th><th>Case</th><th>Decision</th><th>When</th><th>Note</th></tr></thead><tbody>
      ${list.map((p) => { const [l, c] = ST[p.status] || ['', 'na']; return `<tr><td><small class="dk-muted">${(KIND[p.kind] || KIND.other)[0]}</small><div>${esc(p.title)}</div></td>
        <td>${p.cases ? `<a href="#/cases/${p.case_id}">${esc(p.cases.case_number)}</a>` : '—'}</td><td><span class="cv-chip ${c}">${l}</span></td>
        <td>${fmtDateTime(p.decided_at)}</td><td>${esc(p.error || p.decision_note || '')}</td></tr>`; }).join('')}</tbody></table></div>`;
  };

  // ---- Activity log
  const activity = async (body) => {
    const { data, error } = await db.from('agent_log').select('*, cases(case_number)').order('at', { ascending: false }).limit(300);
    if (error) throw error;
    const AC = { read: 'Read', propose: 'Proposed', approve: 'You approved', reject: 'You rejected', fail: 'Could not be done', setting: 'Settings changed', run: 'Run' };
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
.ag-pre{white-space:pre-wrap;font-size:.8rem}
.ag-act{display:flex;justify-content:flex-end;gap:8px;margin-top:12px}
.ag-h3{display:flex;gap:8px;align-items:center;margin:0 0 6px}
.ag-row{display:flex;gap:8px;margin-top:10px}
.ag-over{margin-top:14px;background:#f5f8fc;border-radius:10px;padding:10px 14px}
.ag-busy{margin-top:12px}
.ag-mail{background:#f8fafc;border:1px solid #e3e7ee;border-radius:10px;padding:10px 12px;margin:0 0 10px}.ag-mail small{color:var(--muted)}
.ag-mail-s{font-weight:600;margin:4px 0}.ag-mail-p{white-space:pre-wrap;font-size:.9rem;color:#344054;max-height:180px;overflow:auto}
@media (max-width:760px){.ag-grid{grid-template-columns:1fr}.ag-row{flex-direction:column}}
</style>`;
