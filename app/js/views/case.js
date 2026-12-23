import { db, state, can, canDraftAgreements, esc, icon, fmtDate, fmtDateTime, staffName, priorityBadge, today, callFn, modal, fail } from '../core.js';
import { money, invoiceBadge, markHeld, newInvoice } from '../fin.js';
import { caseBadge, editCase, CASE_STATUS } from '../crm.js';

export async function render(el, [id], { setTitle }) {
  const { data: c, error } = await db.from('cases').select('*, contacts(id, full_name, email, phone)').eq('id', id).single();
  if (error) { el.innerHTML = '<div class="alert err">Case not found.</div>'; return; }
  setTitle(`${c.case_number} · ${c.contacts?.full_name || ''}`);
  const { clBadge, stepProgress, progressBar, startChecklist } = await import('./checklists.js');
  const [{ data: invs }, { data: tasks }, { data: log }, { data: lists }] = await Promise.all([
    can('finance.view') ? db.from('invoices').select('id, number, issue_date, total, balance, status, due_date').eq('case_id', id) : { data: [] },
    db.from('tasks').select('id, title, due_date, done').eq('contact_id', c.contact_id).eq('done', false).order('due_date'),
    can('audit.view') ? db.from('audit_log').select('*').eq('entity', 'case').eq('entity_id', id).order('created_at', { ascending: false }) : { data: [] },
    db.from('case_checklists').select('id, name, stage, assigned_to, case_checklist_items(stage, status, required)').eq('case_id', id).order('created_at'),
  ]);
  await markHeld(invs || []);
  const flow = ['open', 'in_progress', 'submitted', 'decision_pending'];
  const end = ['approved', 'refused', 'withdrawn', 'closed'].includes(c.status) ? c.status : 'approved';
  const steps = [...flow, end];
  const at = steps.indexOf(c.status);
  const label = Object.fromEntries(CASE_STATUS);

  const { data: pt } = c.application_type ? await db.from('processing_times').select('months, note').eq('application_type', c.application_type).maybeSingle() : { data: null };
  const expected = pt && c.submitted_on && !c.decision_on ? (() => { const d = new Date(c.submitted_on + 'T12:00:00'); d.setDate(d.getDate() + Math.round(pt.months * 30.4)); return d; })() : null;
  el.innerHTML = `<div class="toolbar"><a class="btn btn-sm" href="#/cases">← Cases</a><span id="viewing"></span><div class="grow"></div>
      ${state.profile.role === 'owner' ? `<button class="btn" id="risk" title="The AI reviews this file for common refusal reasons and what is missing">${icon('shield')} AI risk check</button>` : ''}
      ${can('documents.upload') ? `<button class="btn" id="f5476" title="Fill IRCC's Use of a Representative form from this file">${icon('file')} IMM 5476</button>` : ''}
      ${can('documents.upload') && /refugee|g5|group of five|5670|private sponsor/i.test(`${c.application_type || ''} ${c.title || ''}`) ? `<button class="btn" id="f5670" title="Fill IRCC's G5 Sponsorship Undertaking and Settlement Plan from this file">${icon('file')} IMM 5670</button>` : ''}
      ${can('documents.upload') ? `<button class="btn" id="f5406" title="Fill IRCC's Additional Family Information from the client file and questionnaire">${icon('file')} IMM 5406</button><button class="btn" id="f5669" title="Fill IRCC's Schedule A (Background/Declaration) from the client file">${icon('file')} IMM 5669</button>` : ''}
      ${can('documents.upload') && /spous|partner|common.?law|conjugal|5532|1344/i.test(`${c.application_type || ''} ${c.title || ''}`) ? `<button class="btn" id="f5532" title="Fill IRCC's Relationship Information and Sponsorship Evaluation">${icon('file')} IMM 5532</button>` : ''}
      ${can('documents.upload') && /spous|partner|common.?law|conjugal|sponsor|1344/i.test(`${c.application_type || ''} ${c.title || ''}`) ? `<button class="btn" id="f1344" title="Fill IRCC's Application to Sponsor, Sponsorship Agreement and Undertaking">${icon('file')} IMM 1344</button>` : ''}
      ${can('letters.edit') ? `<button class="btn" id="letter">${icon('note')} Submission letter</button>` : ''}
      ${canDraftAgreements() ? `<button class="btn" id="agr">${icon('file')} Retainer agreement</button>` : ''}
      ${can('finance.manage') ? `<button class="btn" id="inv">${icon('dollar')} Invoice this case</button>` : ''}
      ${can('crm.edit') ? `<button class="btn btn-primary" id="ed">Update case</button>` : ''}</div>
    <div class="card" style="margin-bottom:18px"><div class="card-b">
      <div class="row" style="justify-content:space-between;margin-bottom:16px"><div><small style="color:var(--muted)">${esc(c.case_number)} · ${esc(c.application_type || '')}</small>
        <h2 style="font-family:var(--serif);color:var(--navy);font-size:22px">${esc(c.title)}</h2>
        <a href="#/contacts/${c.contacts?.id}">${esc(c.contacts?.full_name || '')}</a></div><div class="row">${caseBadge(c.status)}${priorityBadge(c.priority)}</div></div>
      <div class="stepper">${steps.map((s, i) => `<div class="st ${i < at ? 'done' : i === at ? 'cur' : ''}"><i>${i < at ? '✓' : i + 1}</i><span>${label[s]}</span></div>`).join('')}</div>
    </div></div>
    <div class="card" id="appInfo" style="margin-bottom:18px" hidden></div>
    <div class="grid g-main">
      <div class="card"><div class="card-h"><h3>Key details</h3></div><div class="card-b"><dl class="kv">
        <dt>Opened</dt><dd>${fmtDate(c.opened_on)}</dd><dt>Submitted</dt><dd>${fmtDate(c.submitted_on)}</dd>${expected ? `<dt>Expected decision</dt><dd title="${esc(pt.note || '')}: ${pt.months} months typical">${expected.toLocaleDateString('en-CA', { month: 'long', year: 'numeric' })}${expected < new Date() ? ' <span class="badge b-AMBER">past typical time</span>' : ''}</dd>` : ''}
        <dt>Deadline</dt><dd style="color:${c.deadline && c.deadline < today() ? 'var(--red)' : 'inherit'}">${fmtDate(c.deadline)}</dd><dt>Decision</dt><dd>${fmtDate(c.decision_on)}</dd>
        <dt>IRCC file no.</dt><dd>${esc(c.ircc_file_number || '—')}</dd><dt>UCI</dt><dd>${esc(c.uci || '—')}</dd><dt>Assigned to</dt><dd>${esc(staffName(c.assigned_to))}</dd></dl>
        ${c.description ? `<p style="margin-top:14px;white-space:pre-wrap">${esc(c.description)}</p>` : ''}</div></div>
      <div class="grid">
        <div class="card"><div class="card-h"><h3>Checklists</h3>${can('checklists.work') ? `<button class="btn btn-gold btn-sm" id="startCl">${icon('plus')} Start checklist</button>` : ''}</div>
          <div class="card-b" style="padding-top:4px;padding-bottom:4px">${(lists || []).map((l) => `<a class="check" href="#/checklists/${l.id}" style="text-decoration:none;color:inherit"><span style="flex:1"><b>${esc(l.name)}</b><br><small style="color:var(--muted)">${esc(staffName(l.assigned_to))}</small></span>
            ${l.stage === 'approved' ? '' : `<span class="row" style="gap:6px;flex-wrap:nowrap">${progressBar(stepProgress(l))}</span>`}${clBadge(l.stage)}</a>`).join('')
            || `<div class="empty" style="padding:16px">No checklist yet.${can('checklists.work') ? ' Start one to track documents, forms and the RCIC’s final approval.' : ''}</div>`}</div></div>
        ${can('documents.view') ? `<div class="card"><div class="card-h"><h3>Documents</h3><small style="color:var(--muted)">OneDrive · this case</small></div><div class="card-b" id="docs"></div></div>` : ''}
        ${can('finance.view') ? `<div class="card"><div class="card-h"><h3>Billing</h3></div><div class="table-wrap">${(invs || []).length ? `<table class="t"><tbody>${invs.map((i) => `<tr class="click" onclick="location.hash='#/invoices/${i.id}'">
          <td>${esc(i.number)}<br><small style="color:var(--muted)">${fmtDate(i.issue_date)}</small></td><td>${invoiceBadge(i)}</td><td style="text-align:right">${money(i.total)}</td></tr>`).join('')}</tbody></table>`
          : '<div class="empty" style="padding:18px">No invoices linked to this case.</div>'}</div></div>` : ''}
        <div class="card"><div class="card-h"><h3>Open tasks for client</h3></div><div class="card-b" style="padding-top:4px;padding-bottom:4px">${(tasks || []).map((t) => `<div class="check"><span style="flex:1">${esc(t.title)}</span><small>${fmtDate(t.due_date)}</small></div>`).join('') || '<div class="empty" style="padding:16px">No open tasks.</div>'}</div></div>
        ${(log || []).length ? `<div class="card"><div class="card-h"><h3>History</h3></div><div class="card-b" style="font-size:13px">${log.map((l) => `<div class="check"><span style="flex:1">${l.action === 'created' ? 'Case opened' : `Status: ${esc(label[l.details.from] || l.details.from)} → <b>${esc(label[l.details.to] || l.details.to)}</b>`}</span><small>${fmtDateTime(l.created_at)}</small></div>`).join('')}</div></div>` : ''}
      </div></div>`;
  el.querySelector('#ed')?.addEventListener('click', () => editCase(c));
  // Spousal / dependent child / Group of Five: what each person must still give, and a link to ask for it
  if (can('crm.view')) import('../app-info.js').then(({ appInfoPanel }) => appInfoPanel(el.querySelector('#appInfo'), c)).catch(fail);
  // Who else has this file open right now
  import('../presence.js').then(({ viewersOf, onPresence }) => {
    const host = el.querySelector('#viewing'); if (!host) return;
    const show = () => { if (!host.isConnected) return off(); const ids = viewersOf(location.hash.split('?')[0]);
      host.innerHTML = ids.length ? `<span class="viewing">${icon('eye')} Also here now: <b>${ids.map((i) => esc(staffName(i))).join(', ')}</b></span>` : ''; };
    const off = onPresence(show); show();
  }).catch(() => {});
  // Time on this case: a running timer (kept in this browser until stopped) and the entries, for hourly billing
  if (can('crm.edit')) {
    el.insertAdjacentHTML('beforeend', '<div class="card" id="timeBox" style="margin-top:18px"></div>');
    const KEY = `gi_timer_${id}`, box = el.querySelector('#timeBox');
    const getT = () => { try { return +localStorage.getItem(KEY) || 0; } catch { return 0; } };
    let tick = null;
    const drawTime = async () => {
      const { data: te } = await db.from('time_entries').select('id, started_at, minutes, note, billed, user_id').eq('case_id', id).order('started_at', { ascending: false }).limit(100);
      if (!box.isConnected) return;
      const un = (te || []).filter((t) => !t.billed).reduce((s, t) => s + t.minutes, 0), started = getT();
      const hm = (m) => `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
      box.innerHTML = `<div class="card-h"><h3>${icon('clock')} Time on this case</h3><div class="row" style="gap:8px">
          <span class="dk-muted">${hm(un)} not billed yet</span>${started ? `<b id="tmr" style="font-variant-numeric:tabular-nums;color:#B42318"></b><button class="btn btn-sm btn-gold" id="tStop">■ Stop</button>` : `<button class="btn btn-sm btn-gold" id="tGo">▶ Start timer</button>`}<button class="btn btn-sm" id="tAdd">Add time</button>
          ${un && can('finance.manage') ? `<button class="btn btn-sm" id="tBill">Mark billed</button>` : ''}</div></div>
        <div class="card-b">${(te || []).length ? `<table class="t"><tbody>${te.slice(0, 12).map((t) => `<tr><td>${fmtDate(t.started_at)}</td><td>${esc(t.note || '')}</td><td>${esc(staffName(t.user_id))}</td><td style="text-align:right">${hm(t.minutes)}</td><td>${t.billed ? '<span class="badge">Billed</span>' : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="dk-muted" style="margin:0">No time recorded. Start the timer while you work on this file.</p>'}</div>`;
      clearInterval(tick);
      if (started) { const show = () => { const s = Math.floor((Date.now() - started) / 1000), t = box.querySelector('#tmr'); if (t) t.textContent = `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; else clearInterval(tick); }; show(); tick = setInterval(show, 1000); }
      box.querySelector('#tGo')?.addEventListener('click', () => { try { localStorage.setItem(KEY, Date.now()); } catch { /* storage off */ } drawTime(); });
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
    const b = e.currentTarget; b.disabled = true; b.innerHTML = 'Reviewing…';
    try {
      const [{ data: items }, { data: docs }, { data: dls }, { data: acts }, { data: ct }] = await Promise.all([
        db.from('case_checklist_items').select('label, stage, status, required').in('checklist_id', (lists || []).map((l) => l.id).concat('00000000-0000-0000-0000-000000000000')),
        db.from('client_documents').select('name, doc_type, category, created_at').eq('contact_id', c.contact_id).limit(200),
        db.from('deadlines').select('title, due_on, done, owner').eq('contact_id', c.contact_id).limit(50),
        db.from('activities').select('type, subject, body, occurred_at').eq('contact_id', c.contact_id).order('occurred_at', { ascending: false }).limit(25),
        db.from('contacts').select('citizenship, location, status_in_canada, date_of_birth, language, services').eq('id', c.contact_id).single()]);
      const file = { case: { type: c.application_type, title: c.title, status: c.status, opened: c.opened_on, submitted: c.submitted_on, visa_office: c.visa_office, applicant_country: c.applicant_country, notes: c.description, next_action: c.next_action },
        client: ct, checklist: items, documents: docs, deadlines: dls, recent_notes: (acts || []).map((a) => ({ type: a.type, when: a.occurred_at, subject: a.subject, text: String(a.body || '').slice(0, 800) })) };
      const r = await callFn('ai-intake', { mode: 'risk', file });
      const col = { low: '#067647', medium: '#B54708', high: '#B42318' }[r.level] || '#475467';
      modal({ title: `AI risk check · ${c.case_number}`, wide: true, body: `<p><b style="color:${col};text-transform:uppercase">${esc(r.level)} risk</b> · ${esc(r.summary)}</p>
        ${(r.risks || []).map((x) => `<div class="check" style="align-items:flex-start"><div><b>${esc(x.issue)}</b><br><small class="dk-muted">${esc(x.why)}</small><br><small><b>Fix:</b> ${esc(x.fix)}</small></div></div>`).join('')}
        ${(r.missing || []).length ? `<h4 style="margin:12px 0 4px">Missing</h4><ul style="margin-left:18px">${r.missing.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
        ${(r.next || []).length ? `<h4 style="margin:12px 0 4px">Next steps</h4><ol style="margin-left:18px">${r.next.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}
        <p class="dk-muted" style="font-size:12px">A second pair of eyes, not a decision: check each point against the current IRCC instructions.</p>`, actions: [{ label: 'Close' }] });
    } catch (err) { fail(err); }
    b.disabled = false; b.innerHTML = `${icon('shield')} AI risk check`;
  });
  if (el.querySelector('#docs')) import('../files.js').then(({ documentsPanel }) => documentsPanel(el.querySelector('#docs'), { contactId: c.contact_id, caseId: id }));
  el.querySelector('#startCl')?.addEventListener('click', () => startChecklist({ id, case_number: c.case_number, title: c.title, application_type: c.application_type, contacts: c.contacts }));
  el.querySelector('#f5476')?.addEventListener('click', async () => (await import('./ircc-fill.js')).startImm5476(c.contact_id, id));
  el.querySelector('#f1344')?.addEventListener('click', async () => (await import('./ircc-fill.js')).startForm(c.contact_id, id, 'IMM1344'));
  el.querySelector('#f5532')?.addEventListener('click', async () => (await import('./ircc-fill.js')).startForm(c.contact_id, id, 'IMM5532'));
  el.querySelector('#f5669')?.addEventListener('click', async () => (await import('./ircc-fill.js')).startForm(c.contact_id, id, 'IMM5669'));
  el.querySelector('#f5406')?.addEventListener('click', async () => (await import('./ircc-fill.js')).startForm(c.contact_id, id, 'IMM5406'));
  el.querySelector('#f5670')?.addEventListener('click', async () => (await import('./ircc-fill.js')).startForm(c.contact_id, id, 'IMM5670'));
  el.querySelector('#letter')?.addEventListener('click', async () => (await import('./letters.js')).newLetter({ contactId: c.contact_id, caseId: c.id }));
  el.querySelector('#agr')?.addEventListener('click', async () => (await import('./agreements.js')).newAgreement({ contactId: c.contact_id, caseId: id, type: 'retainer' }));
  el.querySelector('#inv')?.addEventListener('click', async () => {
    const { data, error: e } = await db.from('invoices').insert({ contact_id: c.contact_id, case_id: id }).select('id').single();
    if (!e) location.hash = `#/invoices/${data.id}`; else newInvoice(c.contact_id);
  });
  window.addEventListener('crm-changed', () => render(el, [id], { setTitle }), { once: true });
}
