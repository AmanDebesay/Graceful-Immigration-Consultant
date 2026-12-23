import { db, state, can, canDraftAgreements, esc, icon, fmtDate, fmtDateTime, staffName, staffOptions, today, callFn, modal, toast, fail } from '../core.js';
import { money, invoiceBadge, markHeld, newInvoice } from '../fin.js';
import { caseBadge, editCase, CASE_STATUS } from '../crm.js';
import { stepperHtml, wireStepper, setStage, editMilestone, ENDS } from '../case-stage.js';

// Case page: a header with the main actions, tabs, and an overview laid out as cards (progress, case information, people,
// document checklist, recent activity, quick actions, open tasks, billing, time on the case).
const TABS = [['overview', 'Overview'], ['people', 'Clients & Family'], ['forms', 'Forms & Documents'], ['checklists', 'Checklists'], ['comms', 'Communication'],
  ['tasks', 'Tasks'], ['notes', 'Notes'], ['billing', 'Billing'], ['history', 'History']];
const CSS = `
.cv-head{display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap;margin-bottom:6px}
.cv-ic{width:56px;height:56px;border-radius:14px;background:#F6C453;color:#fff;display:flex;align-items:center;justify-content:center;flex:none}.cv-ic .svg{width:28px;height:28px}
.cv-head h2{font-size:22px;color:var(--navy);margin:0;line-height:1.25}.cv-head .sub{color:#344054;font-size:14px;margin-top:2px}
.cv-acts{display:flex;flex-direction:column;align-items:flex-end;gap:8px;margin-left:auto}.cv-acts .row{gap:8px;flex-wrap:wrap;justify-content:flex-end}
.cv-tabs{display:flex;gap:4px;border-bottom:1px solid var(--line,#E4E7EC);margin:10px 0 18px;overflow-x:auto}
.cv-tabs button{border:0;background:none;padding:10px 16px;font:inherit;font-size:14.5px;font-weight:600;color:#344054;cursor:pointer;border-radius:8px 8px 0 0;white-space:nowrap}
.cv-tabs button:hover{background:#F2F4F7}.cv-tabs button.on{background:var(--navy);color:#fff}
.cv-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px;align-items:start}.cv-col{display:flex;flex-direction:column;gap:18px;min-width:0}
@media (max-width:1200px){.cv-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media (max-width:800px){.cv-grid{grid-template-columns:1fr}}
.cv .card{margin:0}.cv .card-h h3{display:flex;align-items:center;gap:8px;font-size:16px}.cv .card-h h3 .svg{width:18px;height:18px;color:var(--navy)}
.cv-kv{width:100%;border-collapse:collapse;font-size:13.5px}.cv-kv td{padding:6px 4px;border-bottom:1px solid #F2F4F7;vertical-align:top}.cv-kv td:first-child{color:#344054;width:44%}
.cv-chip{display:inline-block;font-size:12px;font-weight:600;border-radius:99px;padding:2px 10px;background:#F4EBFF;color:#6941C6}
.cv-chip.ok{background:#ECFDF3;color:#067647}.cv-chip.wait{background:#FFFAEB;color:#B54708}.cv-chip.na{background:#F2F4F7;color:#667085}.cv-chip.hi{background:#FEF3F2;color:#B42318}.cv-chip.blue{background:#EFF8FF;color:#175CD3}
.cv-person{display:flex;align-items:center;gap:12px;padding:9px 0;border-bottom:1px solid #F2F4F7}.cv-person:last-child{border:0}
.cv-av{width:38px;height:38px;border-radius:50%;background:#EFF4FF;color:#1849A9;font-weight:700;font-size:13px;display:flex;align-items:center;justify-content:center;flex:none}
.cv-qa{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.cv-qa button{border:1px solid var(--line,#E4E7EC);background:#fff;border-radius:12px;padding:12px 6px;font:inherit;font-size:12.5px;font-weight:600;color:#1D2939;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:6px;text-align:center}
.cv-qa button:hover{border-color:var(--gold);background:#FFFBF0}.cv-qa .svg{width:22px;height:22px;color:#1849A9}.cv-qa button:nth-child(3n+1) .svg{color:#DC6803}
.cv-li{display:flex;align-items:center;gap:10px;padding:7px 0;border-bottom:1px solid #F2F4F7;font-size:13.5px}.cv-li:last-child{border:0}.cv-li input{width:17px;height:17px;accent-color:#067647;flex:none}
.cv-box{width:17px;height:17px;border:1.5px solid #D0D5DD;border-radius:4px;display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;color:#fff;flex:none}.cv-box.on{background:#16A34A;border-color:#16A34A}
.cv-bar{height:8px;border-radius:99px;background:#EAECF0;overflow:hidden;margin:4px 0 10px}.cv-bar i{display:block;height:100%;background:#16A34A;border-radius:99px}
.cv-tl{position:relative;padding-left:18px}.cv-tl .cv-li{position:relative}.cv-tl .cv-li::before{content:'';position:absolute;left:-14px;top:13px;width:8px;height:8px;border-radius:50%;background:#F5A524}
.cv-tl::before{content:'';position:absolute;left:7px;top:10px;bottom:10px;width:2px;background:#FDE7B0}
.cv-more{font-size:13px;font-weight:600;text-align:right;margin-top:8px}.cv-more a,.cv-more button{color:#1849A9;background:none;border:0;font:inherit;cursor:pointer}
.cv-time{display:flex;align-items:center;gap:22px;flex-wrap:wrap}.cv-time .sep{width:1px;height:34px;background:var(--line,#E4E7EC)}.cv-time b{font-variant-numeric:tabular-nums}
.cv-menu{position:absolute;z-index:50;background:#fff;border:1px solid var(--line,#E4E7EC);border-radius:12px;box-shadow:0 12px 30px rgba(16,24,40,.16);padding:6px;min-width:250px}
.cv-menu button{display:flex;gap:8px;align-items:center;width:100%;border:0;background:none;font:inherit;font-size:13.5px;padding:8px 10px;border-radius:8px;cursor:pointer;text-align:left;color:#1D2939}.cv-menu button:hover{background:#F2F4F7}
.cv-menu hr{border:0;border-top:1px solid #F2F4F7;margin:4px 0}
.cv .stepper .st i{border-color:#D0D5DD;color:#667085}.cv .stepper .st.done i{background:#F5A524;border-color:#F5A524;color:#fff}
.cv .stepper .st.done::before,.cv .stepper .st.cur::before{background:#F5A524}.cv .stepper .st.cur i{background:#fff;border-color:#1849A9;color:#1849A9;border-width:3px}
.cv .stepper .st.cur span{color:#101828}.cv .stepper .st{font-size:13px}
`;
const initials = (n) => String(n || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

export async function render(el, [id], { setTitle }) {
  const { data: c, error } = await db.from('cases').select('*, contacts(id, full_name, email, phone)').eq('id', id).single();
  if (error) { el.innerHTML = '<div class="alert err">Case not found.</div>'; return; }
  setTitle(`${c.case_number} · ${c.contacts?.full_name || ''}`);
  const { clBadge, stepProgress, progressBar, startChecklist } = await import('./checklists.js');
  const [{ data: invs }, { data: tasks }, { data: log }, { data: lists }, { data: joined }, { data: acts }, { count: docCount }, Q] = await Promise.all([
    can('finance.view') ? db.from('invoices').select('id, number, issue_date, total, balance, status, due_date').eq('case_id', id) : { data: [] },
    db.from('tasks').select('id, title, due_date, done, priority').eq('contact_id', c.contact_id).eq('done', false).order('due_date'),
    can('audit.view') ? db.from('audit_log').select('*').eq('entity', 'case').eq('entity_id', id).order('created_at', { ascending: false }) : { data: [] },
    db.from('case_checklists').select('id, name, stage, assigned_to, case_checklist_items(id, label, stage, status, required)').eq('case_id', id).order('created_at'),
    db.from('contacts').select('id, full_name, file_role').eq('file_of', c.contact_id).order('full_name'),
    db.from('activities').select('type, subject, body, occurred_at, direction').eq('contact_id', c.contact_id).order('occurred_at', { ascending: false }).limit(40),
    can('documents.view') ? db.from('client_documents').select('id', { count: 'exact', head: true }).eq('case_id', id) : { count: null },
    import('/public/js/qfields.js?v=3').catch(() => null),
  ]);
  await markHeld(invs || []);
  const label = Object.fromEntries(CASE_STATUS);
  const edit = can('crm.edit'), owner = state.profile.role === 'owner', up = can('documents.upload');
  const { data: pt } = c.application_type ? await db.from('processing_times').select('months, note').eq('application_type', c.application_type).maybeSingle() : { data: null };
  const expected = pt && c.submitted_on && !c.decision_on ? (() => { const d = new Date(c.submitted_on + 'T12:00:00'); d.setDate(d.getDate() + Math.round(pt.months * 30.4)); return d; })() : null;

  // People on the application: the main contact and everyone joined to the file, with their role for this case
  const kit = Q?.kitFor(c.application_type, c.title), roles = c.app_roles || {};
  const people = [{ id: c.contact_id, full_name: c.contacts?.full_name, def: 'applicant', main: true }, ...(joined || []).map((p) => ({ ...p, def: p.file_role || 'none' }))]
    .map((p) => { const r = roles[p.id] || p.def; return { ...p, role: r, roleLabel: kit?.people?.[r]?.label || { applicant: 'Principal applicant', sponsor: 'Sponsor', family: 'Family member', none: p.main ? 'Main contact' : 'Joined to the file' }[r] || r }; });
  const principal = people.find((p) => p.role === 'applicant') || people[0];

  // Document checklist: every item across the case's checklists
  const items = (lists || []).flatMap((l) => (l.case_checklist_items || []).map((i) => ({ ...i, list: l.id })));
  const doneN = items.filter((i) => i.status !== 'todo').length, pct = items.length ? Math.round((doneN / items.length) * 100) : 0;
  const shown = [...items.filter((i) => i.status === 'todo' && i.required), ...items.filter((i) => i.status !== 'todo'), ...items.filter((i) => i.status === 'todo' && !i.required)].slice(0, 6);

  // Recent activity: status changes, own stages and the file's notes, calls and emails
  const ACT = { note: 'Note', call: 'Call', email: 'Email', meeting: 'Meeting', sms: 'Text', whatsapp: 'WhatsApp' };
  const events = [
    ...(log || []).map((l) => ({ at: l.created_at, text: l.action === 'created' ? 'Case opened and created' : `Stage: ${label[l.details?.from] || l.details?.from || ''} → ${label[l.details?.to] || l.details?.to || ''}` })),
    ...(c.milestones || []).filter((m) => m.date).map((m) => ({ at: m.date, text: `${m.label}${m.done ? '' : ' (planned)'}`, own: true })),
    ...(acts || []).map((a) => ({ at: a.occurred_at, text: `${ACT[a.type] || a.type}${a.direction ? ` (${a.direction})` : ''}: ${a.subject || String(a.body || '').slice(0, 80)}` })),
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const when = (x) => (String(x).length > 10 ? fmtDateTime(x) : fmtDate(x));
  const kv = (k, v) => `<tr><td>${k}</td><td>${v}</td></tr>`;
  const prio = { urgent: 'hi', high: 'hi', normal: 'blue', low: 'na' };
  const stage = ENDS.includes(c.status) ? label[c.status] : label[c.status] || c.status;
  const formBtns = [
    up ? ['f5476', 'IMM 5476', 'Use of a Representative'] : null,
    up ? ['f5406', 'IMM 5406', 'Additional Family Information'] : null,
    up ? ['f5669', 'IMM 5669', 'Schedule A, Background / Declaration'] : null,
    up && /spous|partner|common.?law|conjugal|5532|1344/i.test(`${c.application_type || ''} ${c.title || ''}`) ? ['f5532', 'IMM 5532', 'Relationship Information'] : null,
    up && /spous|partner|common.?law|conjugal|sponsor|1344/i.test(`${c.application_type || ''} ${c.title || ''}`) ? ['f1344', 'IMM 1344', 'Application to Sponsor'] : null,
    up && /refugee|g5|group of five|5670|private sponsor/i.test(`${c.application_type || ''} ${c.title || ''}`) ? ['f5670', 'IMM 5670', 'G5 Undertaking and Settlement Plan'] : null,
  ].filter(Boolean);
  const tasksHtml = (list) => list.map((t) => `<div class="cv-li">${edit ? `<input type="checkbox" data-task="${t.id}" title="Mark done">` : ''}<span style="flex:1">${esc(t.title)}</span>
    <small style="white-space:nowrap;color:${t.due_date && t.due_date < today() ? '#B42318' : 'var(--muted)'}">${fmtDate(t.due_date)}</small>${['high', 'urgent'].includes(t.priority) ? `<span class="cv-chip hi">${esc(t.priority)}</span>` : ''}</div>`).join('');

  const tab0 = (() => { try { return sessionStorage.getItem(`gi_case_tab_${id}`) || 'overview'; } catch { return 'overview'; } })();
  el.innerHTML = `<style>${CSS}</style><div class="cv">
    <div class="card" style="margin-bottom:0"><div class="card-b" style="padding-bottom:4px">
      <div class="cv-head"><div class="cv-ic">${icon('folder')}</div>
        <div style="min-width:0;flex:1"><h2>${esc(c.case_number)} · ${esc(c.title || c.application_type || '')}</h2>
          <div class="sub">Principal: <a href="#/contacts/${principal.id}">${esc(principal.full_name || '')}</a>${principal.id !== c.contact_id ? ` · Main contact: <a href="#/contacts/${c.contact_id}">${esc(c.contacts?.full_name || '')}</a>` : ''}</div>
          <div id="viewing" style="margin-top:4px"></div></div>
        <div class="cv-acts"><div class="row">${caseBadge(c.status)}<span class="cv-chip ${prio[c.priority] || 'na'}">${esc((c.priority || 'normal')[0].toUpperCase() + (c.priority || 'normal').slice(1))}</span></div>
          <div class="row">
            ${edit ? `<button class="btn btn-sm" id="hIrcc">${icon('send')} IRCC update</button><button class="btn btn-sm" id="hTask">${icon('checksq')} Add task</button>` : ''}
            ${up ? `<button class="btn btn-sm" id="hUp">${icon('upload')} Upload</button>` : ''}
            ${can('letters.edit') ? `<button class="btn btn-sm" id="hLetter">${icon('file')} Create letter</button>` : ''}
            <button class="btn btn-sm" id="hMore">More ▾</button></div></div></div>
      <div class="cv-tabs">${TABS.map(([k, l]) => `<button data-tab="${k}" class="${k === tab0 ? 'on' : ''}">${l}</button>`).join('')}</div></div></div>

    <div data-pane="overview" style="margin-top:18px">
      <div class="card" style="margin-bottom:18px"><div class="card-h"><h3>${icon('clipboard')} Case progress</h3><div class="row" style="gap:8px">
        <span class="cv-chip blue" style="font-size:13px;padding:5px 12px">Current stage: ${esc(stage)}</span>${edit ? '<button class="btn btn-sm" id="stMenu">Update stage ▾</button>' : ''}</div></div>
        <div class="card-b" style="padding-top:6px">${stepperHtml(c, edit, { add: false })}</div></div>
      <div class="cv-grid">
        <div class="cv-col">
          <div class="card"><div class="card-h"><h3>${icon('file')} Case information</h3>${edit ? `<button class="btn btn-sm" id="ed">${icon('pen')} Edit</button>` : ''}</div><div class="card-b" style="padding-top:2px">
            <table class="cv-kv"><tbody>
              ${kv('Case type', `<span class="cv-chip">${esc(c.application_type || '—')}</span>`)}${kv('Principal applicant', esc(principal.full_name || '—'))}
              ${kv('UCI', esc(c.uci || 'N/A'))}${kv('IRCC file no.', esc(c.ircc_file_number || 'N/A'))}${kv('Assigned to', esc(staffName(c.assigned_to)))}
              ${kv('Opened', fmtDate(c.opened_on))}${kv('Target / deadline', `<span style="color:${c.deadline && c.deadline < today() ? 'var(--red)' : 'inherit'}">${c.deadline ? fmtDate(c.deadline) : '—'}</span>`)}
              ${c.submitted_on ? kv('Submitted', fmtDate(c.submitted_on)) : ''}
              ${expected ? kv('Expected decision', `<span title="${esc(pt.note || '')}: ${pt.months} months typical">${expected.toLocaleDateString('en-CA', { month: 'long', year: 'numeric' })}${expected < new Date() ? ' <span class="badge b-AMBER">past typical time</span>' : ''}</span>`) : ''}
              ${c.decision_on ? kv('Decision', fmtDate(c.decision_on)) : ''}${c.visa_office ? kv('Visa office', esc(c.visa_office)) : ''}
              ${kv('Priority', esc((c.priority || 'normal')[0].toUpperCase() + (c.priority || 'normal').slice(1)))}${c.next_action ? kv('Next action', `${esc(c.next_action)}${c.next_action_on ? ` <small class="dk-muted">(${fmtDate(c.next_action_on)})</small>` : ''}`) : ''}
            </tbody></table>${c.description ? `<p style="margin:10px 0 0;white-space:pre-wrap;font-size:13px">${esc(c.description)}</p>` : ''}</div></div>
          <div class="card"><div class="card-h"><h3>${icon('users')} Clients &amp; family (${people.length})</h3>${edit ? `<a class="btn btn-sm" href="#/contacts/${c.contact_id}" title="Open the client and press Join file">${icon('plus')} Add person</a>` : ''}</div><div class="card-b" style="padding-top:0">
            ${people.map((p) => `<div class="cv-person"><span class="cv-av">${initials(p.full_name)}</span><div style="flex:1;min-width:0"><a href="#/contacts/${p.id}" style="font-weight:700;color:#101828">${esc(p.full_name)}</a><br><small class="dk-muted">${esc(p.roleLabel)}</small></div></div>`).join('')}
            ${kit ? '<div class="cv-more"><button data-go="people">Application information and who is who ›</button></div>' : ''}</div></div>
        </div>
        <div class="cv-col">
          <div class="card"><div class="card-h"><h3>${icon('checksq')} Document checklist</h3>${items.length ? `<small class="dk-muted">${doneN} of ${items.length} completed (${pct}%)</small>` : ''}</div><div class="card-b" style="padding-top:2px">
            ${items.length ? `<div class="cv-bar"><i style="width:${pct}%"></i></div>${shown.map((i) => `<a class="cv-li" href="#/checklists/${i.list}" style="color:inherit;text-decoration:none"><span class="cv-box ${i.status !== 'todo' ? 'on' : ''}">${i.status !== 'todo' ? '✓' : ''}</span><span style="flex:1">${esc(i.label)}</span>
              <span class="cv-chip ${i.status === 'done' ? 'ok' : i.status === 'na' ? 'na' : 'wait'}">${i.status === 'done' ? 'Completed' : i.status === 'na' ? 'Not needed' : 'Pending'}</span></a>`).join('')}
              <div class="cv-more"><button data-go="checklists">View all checklists</button> · <button data-go="forms">View all documents${docCount != null ? ` (${docCount})` : ''} ›</button></div>`
            : `<div class="empty" style="padding:14px">No checklist yet.${can('checklists.work') ? ' <button class="btn btn-sm btn-gold" id="startCl0">Start checklist</button>' : ''}</div>`}</div></div>
          <div class="card"><div class="card-h"><h3>${icon('clock')} Case activity (recent)</h3><div class="cv-more" style="margin:0"><button data-go="history">View full history ›</button></div></div><div class="card-b" style="padding-top:2px">
            ${events.length ? `<div class="cv-tl">${events.slice(0, 6).map((e) => `<div class="cv-li"><span style="flex:1">${esc(e.text)}</span><small class="dk-muted" style="white-space:nowrap">${when(e.at)}</small></div>`).join('')}</div>` : '<div class="empty" style="padding:14px">Nothing yet.</div>'}</div></div>
        </div>
        <div class="cv-col">
          <div class="card"><div class="card-h"><h3>${icon('bolt')} Quick actions</h3></div><div class="card-b" style="padding-top:2px"><div class="cv-qa">
            ${owner ? `<button id="risk">${icon('shield')}AI risk check</button>` : ''}
            ${formBtns.length ? `<button data-go="forms">${icon('file')}Generate forms</button>` : ''}
            ${can('letters.edit') ? `<button id="qLetter">${icon('send')}Submission letter</button>` : ''}
            ${edit ? `<button id="qIrcc">${icon('pulse')}Record IRCC update</button>` : ''}
            <button data-go="notes">${icon('note')}Add note</button>
            ${can('finance.manage') ? `<button id="inv">${icon('dollar')}Create invoice</button>` : ''}
          </div></div></div>
          <div class="card"><div class="card-h"><h3>${icon('checksq')} Open tasks for client (${(tasks || []).length})</h3>${edit ? `<button class="btn btn-sm" id="qTask">${icon('plus')}</button>` : ''}</div><div class="card-b" style="padding-top:2px">
            ${(tasks || []).length ? tasksHtml(tasks.slice(0, 5)) + (tasks.length > 5 ? '<div class="cv-more"><button data-go="tasks">All tasks ›</button></div>' : '') : '<div class="empty" style="padding:14px">No open tasks.</div>'}</div></div>
          ${can('finance.view') ? `<div class="card"><div class="card-h"><h3>${icon('coins')} Billing</h3></div><div class="card-b" style="padding-top:2px">
            ${(invs || []).length ? invs.map((i) => `<a class="cv-li" href="#/invoices/${i.id}" style="color:inherit;text-decoration:none"><span style="flex:1"><b>${esc(i.number)}</b><br><small class="dk-muted">${fmtDate(i.issue_date)}</small></span>${invoiceBadge(i)}<b>${money(i.total)}</b></a>`).join('')
              : `<div class="row" style="justify-content:space-between;gap:10px"><span class="dk-muted">No invoices linked to this case</span>${can('finance.manage') ? '<button class="btn btn-sm btn-primary" id="inv2">Invoice this case</button>' : ''}</div>`}</div></div>` : ''}
        </div>
      </div>
      ${edit ? '<div class="card" id="timeBox" style="margin-top:18px"></div>' : ''}
    </div>

    <div data-pane="people" hidden style="margin-top:18px"><div class="card" id="appInfo" hidden></div>
      ${kit ? '' : `<div class="card"><div class="card-b">${people.map((p) => `<div class="cv-person"><span class="cv-av">${initials(p.full_name)}</span><div style="flex:1"><a href="#/contacts/${p.id}"><b>${esc(p.full_name)}</b></a><br><small class="dk-muted">${esc(p.roleLabel)}</small></div></div>`).join('')}</div></div>`}</div>
    <div data-pane="forms" hidden style="margin-top:18px">
      ${formBtns.length ? `<div class="card" style="margin-bottom:18px"><div class="card-h"><h3>${icon('file')} Fill IRCC forms from this file</h3></div><div class="card-b"><div class="cv-qa" style="grid-template-columns:repeat(auto-fill,minmax(170px,1fr))">
        ${formBtns.map(([k, n, t]) => `<button id="${k}">${icon('file')}<span>${n}<br><small class="dk-muted" style="font-weight:500">${t}</small></span></button>`).join('')}</div></div></div>` : ''}
      ${can('documents.view') ? `<div class="card"><div class="card-h"><h3>${icon('folder')} Documents</h3><small class="dk-muted">OneDrive · this case</small></div><div class="card-b" id="docs"></div></div>` : ''}</div>
    <div data-pane="checklists" hidden style="margin-top:18px"><div class="card"><div class="card-h"><h3>${icon('checksq')} Checklists</h3>${can('checklists.work') ? `<button class="btn btn-gold btn-sm" id="startCl">${icon('plus')} Start checklist</button>` : ''}</div>
      <div class="card-b" style="padding-top:4px;padding-bottom:4px">${(lists || []).map((l) => `<a class="check" href="#/checklists/${l.id}" style="text-decoration:none;color:inherit"><span style="flex:1"><b>${esc(l.name)}</b><br><small style="color:var(--muted)">${esc(staffName(l.assigned_to))}</small></span>
        ${l.stage === 'approved' ? '' : `<span class="row" style="gap:6px;flex-wrap:nowrap">${progressBar(stepProgress(l))}</span>`}${clBadge(l.stage)}</a>`).join('')
        || `<div class="empty" style="padding:16px">No checklist yet.${can('checklists.work') ? ' Start one to track documents, forms and the RCIC’s final approval.' : ''}</div>`}</div></div></div>
    <div data-pane="comms" hidden style="margin-top:18px"><div class="card"><div class="card-h"><h3>${icon('mail')} Communication</h3><a class="btn btn-sm" href="#/contacts/${c.contact_id}">Email or log a call on the client page</a></div><div class="card-b" style="padding-top:2px">
      ${(acts || []).filter((a) => a.type !== 'note').map((a) => `<div class="cv-li"><span class="cv-chip blue">${esc(ACT[a.type] || a.type)}${a.direction ? ` · ${esc(a.direction)}` : ''}</span><span style="flex:1"><b>${esc(a.subject || '')}</b> <small class="dk-muted">${esc(String(a.body || '').slice(0, 160))}</small></span><small class="dk-muted" style="white-space:nowrap">${fmtDateTime(a.occurred_at)}</small></div>`).join('') || '<div class="empty" style="padding:14px">No calls or emails logged yet.</div>'}</div></div></div>
    <div data-pane="tasks" hidden style="margin-top:18px"><div class="card"><div class="card-h"><h3>${icon('checksq')} Open tasks for client</h3>${edit ? `<button class="btn btn-sm btn-gold" id="tTask">${icon('plus')} Add task</button>` : ''}</div><div class="card-b" style="padding-top:2px">
      ${(tasks || []).length ? tasksHtml(tasks) : '<div class="empty" style="padding:14px">No open tasks.</div>'}</div></div></div>
    <div data-pane="notes" hidden style="margin-top:18px"><div class="card"><div class="card-b" id="caseNotes"></div></div></div>
    <div data-pane="billing" hidden style="margin-top:18px">${can('finance.view') ? `<div class="card"><div class="card-h"><h3>${icon('coins')} Invoices</h3>${can('finance.manage') ? '<button class="btn btn-sm btn-gold" id="inv3">Invoice this case</button>' : ''}</div><div class="table-wrap">${(invs || []).length ? `<table class="t"><tbody>${invs.map((i) => `<tr class="click" onclick="location.hash='#/invoices/${i.id}'">
      <td>${esc(i.number)}<br><small style="color:var(--muted)">${fmtDate(i.issue_date)}</small></td><td>${invoiceBadge(i)}</td><td style="text-align:right">${money(i.total)}</td><td style="text-align:right">Balance ${money(i.balance)}</td></tr>`).join('')}</tbody></table>`
      : '<div class="empty" style="padding:18px">No invoices linked to this case.</div>'}</div></div>` : '<div class="alert info">You don’t have access to billing.</div>'}<div id="timeList" style="margin-top:18px"></div></div>
    <div data-pane="history" hidden style="margin-top:18px"><div class="card"><div class="card-h"><h3>${icon('history')} History</h3>${edit ? `<button class="btn btn-sm" id="hAddStage">${icon('plus')} Add your own stage</button>` : ''}</div><div class="card-b" style="padding-top:2px">
      ${events.length ? `<div class="cv-tl">${events.map((e) => `<div class="cv-li"><span style="flex:1">${esc(e.text)}</span><small class="dk-muted" style="white-space:nowrap">${when(e.at)}</small></div>`).join('')}</div>` : '<div class="empty" style="padding:14px">Nothing yet.</div>'}</div></div></div>
  </div>`;

  // ── tabs ──
  const panes = new Set();
  const show = (k) => {
    el.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === k));
    el.querySelectorAll('[data-pane]').forEach((p) => (p.hidden = p.dataset.pane !== k));
    try { sessionStorage.setItem(`gi_case_tab_${id}`, k); } catch { /* storage off */ }
    if (panes.has(k)) return; panes.add(k);
    if (k === 'people' && can('crm.view')) import('../app-info.js').then(({ appInfoPanel }) => appInfoPanel(el.querySelector('#appInfo'), c)).catch(fail);
    if (k === 'forms' && el.querySelector('#docs')) import('../files.js').then(({ documentsPanel }) => documentsPanel(el.querySelector('#docs'), { contactId: c.contact_id, caseId: id })).catch(fail);
    if (k === 'notes') db.from('contacts').select('*').eq('id', c.contact_id).single().then(({ data: ct }) => ct && import('../case-notes.js').then((x) => x.caseNotes(el.querySelector('#caseNotes'), ct))).catch(fail);
  };
  el.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => show(b.dataset.tab)));
  el.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => { show(b.dataset.go); el.querySelector('.cv-tabs').scrollIntoView({ behavior: 'smooth', block: 'start' }); }));
  show(TABS.some(([k]) => k === tab0) ? tab0 : 'overview');

  // ── dropdown menus ──
  const menu = (btn, list) => {
    document.querySelector('.cv-menu')?.remove();
    const m = document.createElement('div'); m.className = 'cv-menu';
    m.innerHTML = list.map((x) => (x === '-' ? '<hr>' : `<button data-i="${list.indexOf(x)}">${x[0]}</button>`)).join('');
    const r = btn.getBoundingClientRect();
    m.style.top = `${r.bottom + window.scrollY + 6}px`; document.body.appendChild(m);
    m.style.left = `${Math.max(8, r.right + window.scrollX - m.offsetWidth)}px`;
    m.querySelectorAll('[data-i]').forEach((b) => (b.onclick = () => { m.remove(); list[+b.dataset.i][1](); }));
    setTimeout(() => document.addEventListener('mousedown', function off(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('mousedown', off); } }), 0);
  };
  const form = (k) => async () => { const f = await import('./ircc-fill.js'); return k === 'IMM5476' ? f.startImm5476(c.contact_id, id) : f.startForm(c.contact_id, id, k); };
  const invoice = async () => {
    const { data, error: e } = await db.from('invoices').insert({ contact_id: c.contact_id, case_id: id }).select('id').single();
    if (!e) location.hash = `#/invoices/${data.id}`; else newInvoice(c.contact_id);
  };
  const FORMKEY = { f5476: 'IMM5476', f5406: 'IMM5406', f5669: 'IMM5669', f5532: 'IMM5532', f1344: 'IMM1344', f5670: 'IMM5670' };
  el.querySelector('#hMore').onclick = (e) => menu(e.currentTarget, [
    ...(edit ? [[`${icon('pen')} Update case details`, () => editCase(c)]] : []),
    ...(owner ? [[`${icon('shield')} AI risk check`, () => el.querySelector('#risk')?.click()]] : []),
    ...(formBtns.length ? ['-', ...formBtns.map(([k, n, t]) => [`${icon('file')} ${n} · ${t}`, form(FORMKEY[k])])] : []),
    '-',
    ...(canDraftAgreements() ? [[`${icon('file')} Retainer agreement`, async () => (await import('./agreements.js')).newAgreement({ contactId: c.contact_id, caseId: id, type: 'retainer' })]] : []),
    ...(can('finance.manage') ? [[`${icon('dollar')} Invoice this case`, invoice]] : []),
    [`${icon('user')} Open the client page`, () => (location.hash = `#/contacts/${c.contact_id}`)],
  ].filter((x, i, a) => !(x === '-' && (i === a.length - 1 || a[i + 1] === '-' || i === 0))));
  el.querySelector('#stMenu')?.addEventListener('click', (e) => menu(e.currentTarget, [
    ...['open', 'in_progress', 'submitted', 'decision_pending'].map((s) => [`${s === c.status ? '● ' : ''}${esc(label[s])}`, () => setStage(c, s)]),
    [`${ENDS.includes(c.status) ? '● ' : ''}Final decision (approved, refused…)`, () => setStage(c, 'end')], '-',
    [`${icon('plus')} Add your own stage (AOR, biometrics, medical…)`, () => editMilestone(c)],
  ]));

  // ── actions ──
  wireStepper(el, c);
  const addTask = () => modal({ title: 'Add a task', icon: 'checksq', body: `<div class="nf"><div class="field"><label>Task</label><input class="input" id="tkT" placeholder="e.g. Collect child's birth certificate"></div>
      <div class="row-2"><div class="field"><label>Due</label><input class="input" type="date" id="tkD"></div><div class="field"><label>Priority</label><select class="input" id="tkP"><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option><option value="low">Low</option></select></div></div>
      <div class="field"><label>Assigned to</label><select class="input" id="tkA">${staffOptions(c.assigned_to || state.profile.id)}</select></div></div>`,
    actions: [{ label: 'Cancel' }, { label: 'Add task', cls: 'btn-primary', onClick: async (m) => {
      const title = m.querySelector('#tkT').value.trim(); if (!title) throw new Error('Write the task.');
      const { error: er } = await db.from('tasks').insert({ contact_id: c.contact_id, title, details: `Case ${c.case_number}`, due_date: m.querySelector('#tkD').value || null, priority: m.querySelector('#tkP').value, assigned_to: m.querySelector('#tkA').value || null, created_by: state.profile.id });
      if (er) throw er; toast('Task added'); window.dispatchEvent(new Event('crm-changed'));
    } }] });
  ['#hTask', '#qTask', '#tTask'].forEach((s) => el.querySelector(s)?.addEventListener('click', addTask));
  ['#hIrcc', '#qIrcc', '#hAddStage'].forEach((s) => el.querySelector(s)?.addEventListener('click', () => editMilestone(c)));
  ['#hLetter', '#qLetter'].forEach((s) => el.querySelector(s)?.addEventListener('click', async () => (await import('./letters.js')).newLetter({ contactId: c.contact_id, caseId: c.id })));
  ['#inv', '#inv2', '#inv3'].forEach((s) => el.querySelector(s)?.addEventListener('click', invoice));
  el.querySelector('#hUp')?.addEventListener('click', () => import('../files.js').then(({ uploadDialog }) => uploadDialog({ contactId: c.contact_id, caseId: id }, () => window.dispatchEvent(new Event('crm-changed')))).catch(fail));
  el.querySelector('#ed')?.addEventListener('click', () => editCase(c));
  Object.entries(FORMKEY).forEach(([k, f]) => el.querySelector(`#${k}`)?.addEventListener('click', form(f)));
  const startCl = () => startChecklist({ id, case_number: c.case_number, title: c.title, application_type: c.application_type, contacts: c.contacts });
  el.querySelector('#startCl')?.addEventListener('click', startCl); el.querySelector('#startCl0')?.addEventListener('click', startCl);
  el.querySelectorAll('[data-task]').forEach((b) => (b.onchange = async () => {
    const { error: er } = await db.from('tasks').update({ done: true, done_at: new Date().toISOString() }).eq('id', b.dataset.task);
    if (er) { b.checked = false; return fail(er); }
    toast('Task done'); window.dispatchEvent(new Event('crm-changed'));
  }));

  // Who else has this file open right now
  import('../presence.js').then(({ viewersOf, onPresence }) => {
    const host = el.querySelector('#viewing'); if (!host) return;
    const draw = () => { if (!host.isConnected) return off(); const ids = viewersOf(location.hash.split('?')[0]);
      host.innerHTML = ids.length ? `<span class="viewing">${icon('eye')} Also here now: <b>${ids.map((i) => esc(staffName(i))).join(', ')}</b></span>` : ''; };
    const off = onPresence(draw); draw();
  }).catch(() => {});

  // Time on this case: a running timer (kept in this browser until stopped) and the entries, for hourly billing
  if (edit) {
    const KEY = `gi_timer_${id}`, box = el.querySelector('#timeBox'), listBox = el.querySelector('#timeList');
    const getT = () => { try { return +localStorage.getItem(KEY) || 0; } catch { return 0; } };
    const hm = (m) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
    let tick = null;
    const drawTime = async () => {
      const { data: te } = await db.from('time_entries').select('id, started_at, minutes, note, billed, user_id').eq('case_id', id).order('started_at', { ascending: false }).limit(200);
      if (!box.isConnected) return;
      const all = (te || []).reduce((s, t) => s + t.minutes, 0), un = (te || []).filter((t) => !t.billed).reduce((s, t) => s + t.minutes, 0), started = getT();
      box.innerHTML = `<div class="card-b"><div class="cv-time"><h3 style="margin:0;display:flex;align-items:center;gap:8px;font-size:16px">${icon('clock')} Time on this case</h3>
        <span>Total: <b style="font-size:18px">${hm(all)}</b></span><span class="sep"></span>
        <span>This session: <b id="tmr" style="color:${started ? '#B42318' : 'inherit'}">${started ? '' : '—'}</b></span><span class="sep"></span>
        <span>Not billed yet: <b>${hm(un)}</b></span><span class="sep"></span><span>Billed: <b>${hm(all - un)}</b></span>
        <span style="margin-left:auto" class="row">${started ? '<button class="btn btn-sm btn-gold" id="tStop">■ Stop</button>' : '<button class="btn btn-sm btn-gold" id="tGo">▶ Start timer</button>'}
        <button class="btn btn-sm" id="tAdd">${icon('plus')} Add time</button>${un && can('finance.manage') ? '<button class="btn btn-sm" id="tBill">Mark billed</button>' : ''}
        ${(te || []).length ? '<button class="btn btn-sm btn-ghost" data-go2="billing">Entries ›</button>' : ''}</span></div></div>`;
      if (listBox) listBox.innerHTML = `<div class="card"><div class="card-h"><h3>${icon('clock')} Time entries</h3><span class="dk-muted">${hm(un)} not billed yet</span></div>
        <div class="card-b">${(te || []).length ? `<table class="t"><tbody>${te.map((t) => `<tr><td>${fmtDate(t.started_at)}</td><td>${esc(t.note || '')}</td><td>${esc(staffName(t.user_id))}</td><td style="text-align:right">${hm(t.minutes)}</td><td>${t.billed ? '<span class="badge">Billed</span>' : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="dk-muted" style="margin:0">No time recorded. Start the timer while you work on this file.</p>'}</div></div>`;
      clearInterval(tick);
      if (started) { const tk = () => { const s = Math.floor((Date.now() - started) / 1000), t = box.querySelector('#tmr'); if (t) t.textContent = `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; else clearInterval(tick); }; tk(); tick = setInterval(tk, 1000); }
      box.querySelector('#tGo')?.addEventListener('click', () => { try { localStorage.setItem(KEY, Date.now()); } catch { /* storage off */ } drawTime(); });
      box.querySelector('[data-go2]')?.addEventListener('click', () => show('billing'));
      const entry = (mins, at) => modal({ title: 'Time on this case', body: `<div class="row-2"><div class="field"><label>Minutes</label><input class="input" type="number" id="tm" min="1" value="${mins}"></div><div class="field"><label>Date</label><input class="input" type="date" id="td" value="${at.slice(0, 10)}"></div></div><div class="field"><label>What you did</label><input class="input" id="tn" placeholder="e.g. Reviewed sponsor's documents, drafted letter"></div>`,
        actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-gold', onClick: async (m) => {
          const minutes = Math.round(+m.querySelector('#tm').value); if (!(minutes > 0)) throw new Error('Enter the minutes.');
          const { error: er } = await db.from('time_entries').insert({ case_id: id, user_id: state.profile.id, started_at: new Date(m.querySelector('#td').value + 'T12:00:00').toISOString(), minutes, note: m.querySelector('#tn').value.trim() || null });
          if (er) throw er; try { localStorage.removeItem(KEY); } catch { /* storage off */ } toast('Time saved'); drawTime();
        } }] });
      box.querySelector('#tStop')?.addEventListener('click', () => entry(Math.max(1, Math.round((Date.now() - getT()) / 60000)), new Date(getT()).toISOString()));
      box.querySelector('#tAdd')?.addEventListener('click', () => entry(30, new Date().toISOString()));
      box.querySelector('#tBill')?.addEventListener('click', async () => { const { error: er } = await db.from('time_entries').update({ billed: true }).eq('case_id', id).eq('billed', false); if (er) return fail(er); toast(`${hm(un)} marked as billed. Add it to the invoice as hours.`); drawTime(); });
    };
    drawTime();
  }

  el.querySelector('#risk')?.addEventListener('click', async (e) => {
    const b = e.currentTarget; b.disabled = true; const was = b.innerHTML; b.innerHTML = 'Reviewing…';
    try {
      const [{ data: its }, { data: docs }, { data: dls }, { data: ct }] = await Promise.all([
        db.from('case_checklist_items').select('label, stage, status, required').in('checklist_id', (lists || []).map((l) => l.id).concat('00000000-0000-0000-0000-000000000000')),
        db.from('client_documents').select('name, doc_type, category, created_at').eq('contact_id', c.contact_id).limit(200),
        db.from('deadlines').select('title, due_on, done, owner').eq('contact_id', c.contact_id).limit(50),
        db.from('contacts').select('citizenship, location, status_in_canada, date_of_birth, language, services').eq('id', c.contact_id).single()]);
      const file = { case: { type: c.application_type, title: c.title, status: c.status, opened: c.opened_on, submitted: c.submitted_on, visa_office: c.visa_office, applicant_country: c.applicant_country, notes: c.description, next_action: c.next_action },
        client: ct, checklist: its, documents: docs, deadlines: dls, recent_notes: (acts || []).slice(0, 25).map((a) => ({ type: a.type, when: a.occurred_at, subject: a.subject, text: String(a.body || '').slice(0, 800) })) };
      const r = await callFn('ai-intake', { mode: 'risk', file });
      const col = { low: '#067647', medium: '#B54708', high: '#B42318' }[r.level] || '#475467';
      modal({ title: `AI risk check · ${c.case_number}`, wide: true, body: `<p><b style="color:${col};text-transform:uppercase">${esc(r.level)} risk</b> · ${esc(r.summary)}</p>
        ${(r.risks || []).map((x) => `<div class="check" style="align-items:flex-start"><div><b>${esc(x.issue)}</b><br><small class="dk-muted">${esc(x.why)}</small><br><small><b>Fix:</b> ${esc(x.fix)}</small></div></div>`).join('')}
        ${(r.missing || []).length ? `<h4 style="margin:12px 0 4px">Missing</h4><ul style="margin-left:18px">${r.missing.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
        ${(r.next || []).length ? `<h4 style="margin:12px 0 4px">Next steps</h4><ol style="margin-left:18px">${r.next.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}
        <p class="dk-muted" style="font-size:12px">A second pair of eyes, not a decision: check each point against the current IRCC instructions.</p>`, actions: [{ label: 'Close' }] });
    } catch (err) { fail(err); }
    b.disabled = false; b.innerHTML = was;
  });
  window.addEventListener('crm-changed', () => render(el, [id], { setTitle }), { once: true });
}
