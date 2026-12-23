import { db, state, can, esc, icon, fmtDate, fmtDateTime, staffName, rpc, toast, fail, modal, confirmBox, today } from '../core.js';
import { CL_STAGE, CL_LABEL, ITEM_STAGE, stepProgress } from './checklists.js';
import { uploadFile, openDoc, canUploadDocs } from '../files.js';
import { TABS, CSS, menu } from '../case-ui.js';

// Checklist page, in the case page's look: header with the hand-off button, the case tabs, progress and summary,
// the items as one table (tick, file, note, request from the client), and next steps, history and notes beside it.
const PART = [['documents', 'Documents from the client'], ['forms', 'Forms'], ['review', 'RCIC final review']];
// Who can receive each step (the default roles; the owner can widen this on Team & Access).
const WORKERS = ['owner', 'rcic', 'case_manager', 'assistant'];
const people = (stage) => state.staff.filter((s) => s.active && (['rcic_review', 'approved'].includes(stage) ? ['owner', 'rcic'] : WORKERS).includes(s.role));
const CL_CSS = `
.clt{width:100%;border-collapse:collapse;font-size:13.5px}.clt th{text-align:left;font-size:12.5px;color:#475467;font-weight:600;padding:8px 6px;border-bottom:1px solid var(--line,#E4E7EC);white-space:nowrap}
.clt td{padding:8px 6px;border-bottom:1px solid #F2F4F7;vertical-align:middle}.clt tr.grp td{background:#F8F9FC;font-weight:700;color:var(--navy);font-size:12.5px;text-transform:uppercase;letter-spacing:.03em}
.clt tr.sec td{font-weight:600;color:#475467;font-size:12.5px;padding-top:12px}.clt tr.na td:not(:last-child){color:#98A2B3}
.clt .lbl{font-weight:600;color:#101828}.clt .meta{display:block;color:#667085;font-size:11.5px;font-weight:400}.clt input[type=checkbox]{width:18px;height:18px;accent-color:#16A34A}
.clt .note{width:100%;min-width:140px;font-size:12.5px;padding:6px 8px}.clt a.f{display:flex;gap:5px;align-items:center;font-size:12.5px;color:#344054;max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.clt a.f .svg{width:15px;height:15px;color:#1849A9;flex:none}.cl-flt{display:flex;gap:6px;flex-wrap:wrap}.cl-flt button{border:1px solid var(--line,#E4E7EC);background:#fff;border-radius:8px;padding:5px 12px;font:inherit;font-size:12.5px;font-weight:600;cursor:pointer;color:#344054}
.cl-flt button.on{background:#1849A9;border-color:#1849A9;color:#fff}.cl-tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-top:12px}
.cl-tiles div{border-radius:12px;padding:10px;text-align:center;border:1px solid}.cl-tiles b{display:block;font-size:22px}.cl-tiles span{font-size:12.5px;font-weight:600}
.cl-sw{position:relative;width:38px;height:22px;display:inline-block;vertical-align:middle}.cl-sw input{opacity:0;width:0;height:0}.cl-sw i{position:absolute;inset:0;background:#D0D5DD;border-radius:99px;cursor:pointer;transition:.2s}
.cl-sw i::before{content:'';position:absolute;width:16px;height:16px;left:3px;top:3px;background:#fff;border-radius:50%;transition:.2s}.cl-sw input:checked+i{background:#1849A9}.cl-sw input:checked+i::before{transform:translateX(16px)}
@media (max-width:1200px){.cl-top{grid-template-columns:1fr !important}}
`;

export async function render(el, [id], { setTitle }) {
  const { data: c, error } = await db.from('case_checklists').select('*, case_checklist_items(*), cases(id, case_number, title, application_type, contact_id, status, contacts(id, full_name, email, phone))').eq('id', id).single();
  if (error) { el.innerHTML = '<div class="alert err">Checklist not found.</div>'; return; }
  const client = c.cases?.contacts || {};
  setTitle(`${c.name} · ${client.full_name || ''}`);
  const work = can('checklists.work'), approve = can('cases.approve'), locked = c.stage === 'approved';
  const items = [...(c.case_checklist_items || [])].sort((x, y) => x.sort - y.sort);
  const ids = items.map((i) => i.id);
  const [{ data: files }, { data: tasks }, { data: notes }] = await Promise.all([
    db.from('client_documents').select('id, name, checklist_item_id, created_at').in('checklist_item_id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000']),
    db.from('tasks').select('id, title, due_date, priority').eq('contact_id', client.id).eq('done', false).order('due_date').limit(5),
    db.from('activities').select('body, occurred_at, author_id').eq('contact_id', client.id).eq('type', 'note').order('occurred_at', { ascending: false }).limit(3),
  ]);
  const filesOf = (iid) => (files || []).filter((f) => f.checklist_item_id === iid);
  const at = CL_STAGE.findIndex(([k]) => k === c.stage);
  const p = stepProgress(c);
  const mine = c.assigned_to === state.profile.id;
  const openDocs = items.filter((i) => i.stage === 'documents' && i.status === 'todo');
  const sent = ['submitted', 'decision_pending', 'approved', 'refused'].includes(c.cases?.status);

  // summary: received/done, waiting to be checked (a file or a note is there), missing, not applicable
  const nDone = items.filter((i) => i.status === 'done').length, nNa = items.filter((i) => i.status === 'na').length;
  const todo = items.filter((i) => i.status === 'todo'), nPend = todo.filter((i) => filesOf(i.id).length || (i.note || '').trim()).length, nMiss = todo.length - nPend;
  const pct = items.length - nNa ? Math.round((nDone / (items.length - nNa)) * 100) : 0;

  // the main button moves the checklist to its next step
  const mainBtn = c.stage === 'documents' && work ? ['next', `${icon('check')} Documents complete`] : c.stage === 'forms' && work ? ['next', `${icon('check')} Send to RCIC review`]
    : c.stage === 'rcic_review' && approve ? ['approve', `${icon('check')} Approve: ready to submit`] : locked && approve ? ['reopen', 'Reopen'] : null;
  const canReassign = !locked && (c.stage === 'rcic_review' ? approve : work);

  const steps = [...CL_STAGE.map(([k, l], i) => ({ l: k === 'approved' ? 'Approved, ready to submit' : l, s: i < at || locked ? 'done' : i === at ? 'cur' : '' })), { l: 'Submitted to IRCC', s: sent ? 'done' : '' }];
  let n = 0;
  const row = (i) => {
    const canTick = !locked && (i.stage === 'review' ? approve : work), fs = filesOf(i.id); n++;
    const st = i.status === 'done' ? ['ok', i.stage === 'documents' ? 'Received' : 'Completed'] : i.status === 'na' ? ['na', 'N/A'] : fs.length || (i.note || '').trim() ? ['wait', 'To check'] : ['wait', 'Pending'];
    return `<tr data-id="${i.id}" data-st="${i.status}" class="${i.status === 'na' ? 'na' : ''}">
      <td><input type="checkbox" data-tick ${i.status === 'done' ? 'checked' : ''} ${canTick ? '' : 'disabled'} title="${i.stage === 'documents' ? 'Received' : 'Done'}"></td><td>${n}</td>
      <td><span class="lbl">${esc(i.label)}</span>${i.required ? '' : ' <small class="dk-muted">if applicable</small>'}${i.done_at ? `<span class="meta">${i.status === 'na' ? 'Marked N/A' : i.stage === 'documents' ? 'Received' : 'Done'} by ${esc(staffName(i.done_by))} · ${fmtDate(i.done_at)}</span>` : ''}</td>
      <td><span class="cv-chip ${st[0]}">${st[1]}</span></td>
      <td>${fs.map((f) => `<a href="#" class="f" data-file="${f.id}" title="${esc(f.name)}">${icon('file')}${esc(f.name)}</a>`).join('') || '<span class="dk-muted">—</span>'}</td>
      <td>${canTick ? `<input class="input note" data-note value="${esc(i.note || '')}" placeholder="Add note…">` : `<small class="dk-muted">${esc(i.note || '')}</small>`}</td>
      <td style="white-space:nowrap;text-align:right">${canTick && i.stage === 'documents' && i.status === 'todo' && work ? `<button class="btn btn-sm" data-req title="Send the client a private link to upload this">${icon('send')} Request</button>` : ''}
        ${canTick ? `<button class="btn btn-sm btn-ghost" data-more aria-label="More">${icon('dots')}</button>` : ''}<input type="file" data-up multiple hidden></td></tr>`;
  };
  const body = PART.map(([k, title]) => {
    const list = items.filter((i) => i.stage === k); if (!list.length && k === 'review') return '';
    let section = null;
    return `<tr class="grp"><td colspan="7">${esc(title)}${ITEM_STAGE[c.stage] === k && !locked ? ' · <span style="color:#B54708">current step</span>' : ''}</td></tr>`
      + list.map((i) => { const h = i.section && i.section !== section ? `<tr class="sec"><td></td><td colspan="6">${esc(i.section)}</td></tr>` : ''; section = i.section; return h + row(i); }).join('');
  }).join('');
  const hist = [...(c.history || [])].reverse();

  el.innerHTML = `<style>${CSS}${CL_CSS}</style><div class="cv">
    <div class="card" style="margin-bottom:0"><div class="card-b" style="padding-bottom:4px">
      <div class="cv-head"><div class="cv-ic">${icon('clipboard')}</div>
        <div style="min-width:0;flex:1"><h2>${esc(c.cases?.case_number || '')} · ${esc(c.name)}</h2>
          <div class="sub">Principal: <a href="#/contacts/${client.id}">${esc(client.full_name || '')}</a> · Assigned to <b>${mine ? 'you' : esc(staffName(c.assigned_to))}</b></div></div>
        <div class="cv-acts"><div class="row">
          ${canReassign ? `<button class="btn btn-sm" id="reassign">${icon('user')} Reassign</button>` : ''}
          ${openDocs.length && work && !locked ? `<button class="btn btn-sm" id="askMenu">${icon('mail')} Request missing docs ▾</button>` : ''}
          <button class="btn btn-sm" id="dl">${icon('download')} Download checklist</button>
          ${mainBtn ? `<button class="btn btn-gold" id="${mainBtn[0]}">${mainBtn[1]}</button>` : ''}
          ${(c.stage === 'forms' && work) || (c.stage === 'rcic_review' && approve) || (approve && !locked) ? '<button class="btn btn-sm" id="clMore">More ▾</button>' : ''}</div></div></div>
      <div class="cv-tabs">${TABS.map(([k, l]) => `<button data-ctab="${k}" class="${k === 'checklists' ? 'on' : ''}">${l}</button>`).join('')}</div></div></div>

    <div class="cl-top" style="display:grid;grid-template-columns:minmax(0,1.55fr) minmax(0,1fr);gap:18px;margin:18px 0">
      <div class="card" style="margin:0"><div class="card-h"><h3>${icon('clipboard')} Application progress</h3><span class="cv-chip blue" style="font-size:13px;padding:5px 12px">${locked ? 'Approved, ready to submit' : `Current step: ${esc(CL_LABEL[c.stage])}`}</span></div>
        <div class="card-b" style="padding-top:8px"><div class="stepper">${steps.map((s, i) => `<div class="st ${s.s}"><i>${s.s === 'done' ? '✓' : i + 1}</i><span>${esc(s.l)}</span></div>`).join('')}</div>
        <p class="dk-muted" style="margin:12px 0 0;font-size:12.5px">${locked ? `Approved by ${esc(staffName(c.approved_by))} · ${fmtDateTime(c.approved_at)}. After submitting, move the case to “Submitted to IRCC” and add the IRCC file number.` : `${esc(CL_STAGE[at]?.[2] || '')} Tick each item when it is in the file, or mark it N/A with a note.`}</p></div></div>
      <div class="card" style="margin:0"><div class="card-h"><h3>${icon('checksq')} Checklist summary</h3><small class="dk-muted">${nDone} of ${items.length - nNa} completed</small></div><div class="card-b" style="padding-top:6px">
        <div class="row" style="gap:10px;flex-wrap:nowrap"><div class="cv-bar" style="flex:1;margin:0"><i style="width:${pct}%"></i></div><b>${pct}%</b></div>
        <div class="cl-tiles"><div style="background:#ECFDF3;border-color:#ABEFC6;color:#067647"><b>${nDone}</b><span>Completed</span></div>
          <div style="background:#FFFAEB;border-color:#FEDF89;color:#B54708" title="A file or a note is there: check it, then tick"><b>${nPend}</b><span>To check</span></div>
          <div style="background:#FEF3F2;border-color:#FECDCA;color:#B42318"><b>${nMiss}</b><span>Missing</span></div>
          <div style="background:#F4F3FF;border-color:#D9D6FE;color:#5925DC"><b>${nNa}</b><span>N/A</span></div></div></div></div>
    </div>

    <div class="cv-grid" style="grid-template-columns:minmax(0,2fr) minmax(0,1fr)">
      <div class="card" style="margin:0"><div class="card-h"><h3>${icon('file')} Required documents · ${esc(c.name)}</h3>
        <div class="cl-flt">${[['all', `All (${items.length})`], ['todo', `Pending (${todo.length})`], ['done', `Completed (${nDone})`], ['na', `N/A (${nNa})`]].map(([k, l], i) => `<button data-flt="${k}" class="${i ? '' : 'on'}">${l}</button>`).join('')}</div></div>
        <div class="card-b" style="padding-top:0;overflow-x:auto"><table class="clt"><thead><tr><th style="width:30px"></th><th style="width:28px">#</th><th>Document / requirement</th><th>Status</th><th>Client file</th><th>Notes / details</th><th style="text-align:right">Actions</th></tr></thead>
          <tbody>${body || '<tr><td colspan="7" class="dk-muted">No items.</td></tr>'}</tbody></table>
          <div class="row" style="justify-content:space-between;margin-top:12px;flex-wrap:wrap;gap:10px">
            ${!locked && work ? `<div class="row" style="gap:6px;flex-wrap:nowrap"><select class="input" id="addSt" style="width:auto">${PART.filter(([k]) => k !== 'review' || approve).map(([k, l]) => `<option value="${k}" ${ITEM_STAGE[c.stage] === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
              <input class="input" id="addL" placeholder="New item" style="min-width:200px"><button class="btn btn-sm" id="addB">${icon('plus')} Add item</button></div>` : '<span></span>'}
            <label class="row" style="gap:8px;font-size:13px">Show N/A items <span class="cl-sw"><input type="checkbox" id="showNa" checked><i></i></span></label></div></div></div>
      <div class="cv-col">
        <div class="card"><div class="card-h"><h3>${icon('flag')} Next steps</h3><a class="btn btn-sm" href="#/cases/${c.case_id}" data-ctab="tasks">${icon('plus')}</a></div><div class="card-b" style="padding-top:2px">
          ${(tasks || []).length ? tasks.map((t) => `<div class="cv-li"><span style="flex:1">${esc(t.title)}</span><small style="white-space:nowrap;color:${t.due_date && t.due_date < today() ? '#B42318' : 'var(--muted)'}">${t.due_date ? `Due ${fmtDate(t.due_date)}` : ''}</small></div>`).join('') : '<div class="empty" style="padding:12px">No open tasks for this client.</div>'}</div></div>
        <div class="card"><div class="card-h"><h3>${icon('layers')} History</h3></div><div class="card-b" style="padding-top:2px">
          ${hist.length ? `<div class="cv-tl">${hist.map((h) => `<div class="cv-li" style="display:block"><b style="font-size:13px">${h.from ? (h.from === h.to ? 'Reassigned' : `${esc(CL_LABEL[h.from])} → ${esc(CL_LABEL[h.to])}`) : 'Checklist started'}</b>${h.assignee && h.to !== 'approved' ? ` <small>· to ${esc(staffName(h.assignee))}</small>` : ''}
            <span class="meta" style="display:block;color:#667085;font-size:12px">${fmtDateTime(h.at)} · ${esc(staffName(h.by))}</span>${h.note && h.note !== 'Checklist started' ? `<small class="dk-muted">“${esc(h.note)}”</small>` : ''}</div>`).join('')}</div>` : '<div class="empty" style="padding:12px">Nothing yet.</div>'}</div></div>
        <div class="card"><div class="card-h"><h3>${icon('note')} Notes</h3></div><div class="card-b" style="padding-top:2px">
          ${(notes || []).map((x) => `<div class="cv-li" style="display:block;font-size:13px"><span style="white-space:pre-wrap">${esc(String(x.body || '').slice(0, 300))}</span><span style="display:block;color:#667085;font-size:11.5px">${fmtDateTime(x.occurred_at)} · ${esc(staffName(x.author_id))}</span></div>`).join('')}
          ${can('crm.edit') ? `<textarea class="input" id="ntx" rows="3" placeholder="Add a note about this checklist…" style="margin-top:8px"></textarea><div class="row" style="justify-content:flex-end;margin-top:8px"><button class="btn btn-sm btn-primary" id="ntb">Add note</button></div>` : ''}</div></div>
        <div class="card"><div class="card-b" style="font-size:12.5px;color:var(--muted)">Lists are a guide. Always confirm against IRCC's current instruction guide and document checklist for this application before submitting.</div></div>
      </div>
    </div></div>`;

  const reload = () => render(el, [id], { setTitle });
  // case tabs go back to the case page on that tab
  el.querySelectorAll('[data-ctab]').forEach((b) => (b.onclick = (e) => { e.preventDefault(); try { sessionStorage.setItem(`gi_case_tab_${c.case_id}`, b.dataset.ctab); } catch { /* storage off */ } location.hash = `#/cases/${c.case_id}`; }));

  // filters
  let flt = 'all';
  const applyFlt = () => {
    const showNa = el.querySelector('#showNa').checked;
    el.querySelectorAll('.clt tbody tr[data-id]').forEach((r) => (r.hidden = !((flt === 'all' || r.dataset.st === flt) && (showNa || r.dataset.st !== 'na' || flt === 'na'))));
  };
  el.querySelectorAll('[data-flt]').forEach((b) => (b.onclick = () => { flt = b.dataset.flt; el.querySelectorAll('[data-flt]').forEach((x) => x.classList.toggle('on', x === b)); applyFlt(); }));
  el.querySelector('#showNa').onchange = applyFlt;

  // items
  const setStatus = async (it, tr, status) => {
    const note = tr.querySelector('[data-note]')?.value.trim() || null;
    if (status === 'na' && it.required && !note) { toast('Add a short note saying why it is not applicable'); tr.querySelector('[data-note]')?.focus(); return; }
    const { error: e } = await db.from('case_checklist_items').update({ status, note }).eq('id', it.id);
    if (e) return fail(e);
    reload();
  };
  const askClient = async (docIds) => {
    const { data: ct } = await db.from('contacts').select('*').eq('id', client.id).single();
    const { sendQuestionnaire } = await import('../questionnaires.js');
    sendQuestionnaire(ct, reload, { caseId: c.case_id, pre: [], docs: docIds }).catch(fail);
  };
  el.querySelectorAll('.clt tbody tr[data-id]').forEach((tr) => {
    const it = items.find((x) => x.id === tr.dataset.id);
    tr.querySelector('[data-tick]')?.addEventListener('change', (e) => setStatus(it, tr, e.target.checked ? 'done' : 'todo'));
    tr.querySelector('[data-note]')?.addEventListener('change', async (ev) => {
      const { error: e } = await db.from('case_checklist_items').update({ note: ev.target.value.trim() || null }).eq('id', it.id);
      e ? fail(e) : toast('Note saved');
    });
    tr.querySelector('[data-req]')?.addEventListener('click', () => askClient([it.id]));
    const up = tr.querySelector('[data-up]');
    up.addEventListener('change', async () => {
      const fs = [...up.files]; if (!fs.length) return;
      const cell = tr.children[4];
      try {
        for (const [k, f] of fs.entries()) await uploadFile(f, { contactId: client.id, caseId: c.case_id, category: it.stage === 'forms' ? 'forms' : 'documents', docType: it.label, checklistItemId: it.id },
          (q) => { cell.textContent = `${fs.length > 1 ? `${k + 1}/${fs.length} ` : ''}${Math.round(q * 100)}%`; });
        if (it.status === 'todo') await db.from('case_checklist_items').update({ status: 'done' }).eq('id', it.id);
        toast('Saved to the client folder'); reload();
      } catch (e) { fail(e); reload(); }
    });
    tr.querySelector('[data-more]')?.addEventListener('click', (e) => menu(e.currentTarget, [
      ...(canUploadDocs() && it.stage !== 'review' ? [[`${icon('upload')} Upload a file (and tick it)`, () => up.click()]] : []),
      it.status === 'na' ? [`${icon('undo')} Not N/A any more`, () => setStatus(it, tr, 'todo')] : [`${icon('x')} Mark N/A (not applicable)`, () => setStatus(it, tr, 'na')],
      ...(work ? ['-', [`${icon('trash')} Remove item`, async () => {
        if (!(await confirmBox('Remove item', `Remove “${it.label}” from this checklist?`, 'Remove', true))) return;
        const { error: er } = await db.from('case_checklist_items').delete().eq('id', it.id);
        er ? fail(er) : reload();
      }]] : []),
    ]));
  });
  el.querySelectorAll('[data-file]').forEach((a) => (a.onclick = (e) => { e.preventDefault(); openDoc(a.dataset.file); }));
  el.querySelector('#addB')?.addEventListener('click', async () => {
    const k = el.querySelector('#addSt').value, inp = el.querySelector('#addL'), label = inp.value.trim();
    if (!label) return inp.focus();
    const last = items.filter((i) => i.stage === k).pop();
    const { error: e } = await db.from('case_checklist_items').insert({ checklist_id: id, stage: k, section: last?.section || null, label, required: true, sort: Math.max(0, ...items.map((i) => i.sort)) + 1 });
    e ? fail(e) : reload();
  });
  el.querySelector('#ntb')?.addEventListener('click', async () => {
    const t = el.querySelector('#ntx').value.trim(); if (!t) return el.querySelector('#ntx').focus();
    const { error: e } = await db.from('activities').insert({ type: 'note', contact_id: client.id, author_id: state.profile.id, body: `${c.name}: ${t}` });
    if (e) return fail(e);
    toast('Note added'); reload();
  });

  // Download a printable copy of the checklist
  el.querySelector('#dl').onclick = () => {
    const w = window.open('', '_blank'); if (!w) return fail(new Error('Allow pop-ups to download the checklist.'));
    const st = (i) => (i.status === 'done' ? 'Done' : i.status === 'na' ? 'N/A' : 'Pending');
    w.document.write(`<!doctype html><title>${esc(c.cases?.case_number || '')} ${esc(c.name)}</title><style>body{font:13px Arial,sans-serif;margin:28px;color:#101828}h1{font-size:18px;margin:0}table{width:100%;border-collapse:collapse;margin-top:14px}th,td{border:1px solid #D0D5DD;padding:6px 8px;text-align:left;vertical-align:top}th{background:#F2F4F7}.g td{background:#F8F9FC;font-weight:bold}</style>
      <h1>${esc(c.cases?.case_number || '')} · ${esc(c.name)}</h1><div>Principal: ${esc(client.full_name || '')} · ${esc(c.cases?.application_type || '')} · Step: ${esc(CL_LABEL[c.stage])} · ${nDone} of ${items.length - nNa} completed · printed ${fmtDate(today())}</div>
      <table><tr><th>#</th><th>Document / requirement</th><th>Status</th><th>Note</th></tr>${PART.map(([k, t]) => { const l = items.filter((i) => i.stage === k); return l.length ? `<tr class="g"><td colspan="4">${esc(t)}</td></tr>${l.map((i) => `<tr><td>${items.indexOf(i) + 1}</td><td>${esc(i.label)}${i.required ? '' : ' (if applicable)'}</td><td>${st(i)}</td><td>${esc(i.note || '')}</td></tr>`).join('')}` : ''; }).join('')}</table>
      <p style="color:#667085;font-size:11px;margin-top:14px">GRACEFUL Immigration Consultant Inc. Confirm against IRCC's current instruction guide and document checklist before submitting.</p><script>print()<\/script>`);
    w.document.close();
  };

  // Hand-offs
  const handoff = (to, { title, intro, button, needPerson = true, cls = 'btn-gold' }) => modal({
    title,
    body: `${intro ? `<p style="margin-bottom:10px">${intro}</p>` : ''}
      ${needPerson ? `<div class="field"><label>Who works on it next</label><select class="input" id="who">${people(to).map((s) => `<option value="${s.id}">${esc(s.full_name || s.email)}${s.id === state.profile.id ? ' (me)' : ''} — ${esc(s.job_title || s.role.replace('_', ' '))}</option>`).join('')}</select></div>` : ''}
      <div class="field"><label>Note${c.stage === 'rcic_review' && !['approved', 'rcic_review'].includes(to) ? ' — what needs to change' : ' (optional)'}</label><textarea class="input" id="nt" rows="3"></textarea></div>`,
    actions: [{ label: 'Cancel' }, { label: button, cls, onClick: async (m) => {
      const note = m.querySelector('#nt').value.trim();
      if (c.stage === 'rcic_review' && to !== 'approved' && to !== c.stage && !note) throw new Error('Say what needs to change.');
      await rpc('checklist_handoff', { p_id: id, p_stage: to, p_assignee: needPerson ? m.querySelector('#who').value : null, p_note: note || null });
      toast('Done'); window.dispatchEvent(new Event('refresh-counts')); reload();
    } }],
  });
  const back = () => handoff('documents', { title: 'Back to document collection', intro: 'Send it back when a document is missing or needs replacing.', button: 'Send back', cls: 'btn-primary' });
  const ret = () => modal({
    title: 'Return for changes',
    body: `<div class="field"><label>Send back to</label><select class="input" id="to"><option value="forms">Forms preparation</option><option value="documents">Document collection</option></select></div>`,
    actions: [{ label: 'Cancel' }, { label: 'Next', cls: 'btn-primary', onClick: async (m) => {
      const to = m.querySelector('#to').value;
      setTimeout(() => handoff(to, { title: `Return to ${CL_LABEL[to].toLowerCase()}`, intro: 'Say exactly what needs to change. The person you choose gets a task with your note.', button: 'Return', cls: 'btn-primary' }));
    } }],
  });
  const del = async () => {
    if (!(await confirmBox('Delete checklist', 'Delete this checklist and everything ticked in it?', 'Delete', true))) return;
    const { error: e } = await db.from('case_checklists').delete().eq('id', id);
    if (e) return fail(e);
    toast('Checklist deleted'); location.hash = `#/cases/${c.case_id}`;
  };
  el.querySelector('#next')?.addEventListener('click', () => {
    if (p.done < p.total) return fail(new Error(`${p.total - p.done} required item(s) in this step are still open. Tick them, or mark them N/A with a note.`));
    c.stage === 'documents'
      ? handoff('forms', { title: 'Hand off for forms', intro: 'All required documents are in. Choose the case manager or RCIC who will prepare the forms. They get a task.', button: 'Hand off' })
      : handoff('rcic_review', { title: 'Send to RCIC for final review', intro: 'Forms are complete. The RCIC gets a task to review and approve the file.', button: 'Send for review' });
  });
  el.querySelector('#approve')?.addEventListener('click', () => {
    if (p.done < p.total) return fail(new Error(`${p.total - p.done} final review item(s) are still open.`));
    handoff('approved', { title: 'Approve — ready to submit', intro: 'You confirm the package is complete and accurate and can be submitted to IRCC. The person who prepared the forms gets a task to submit it.', button: 'Approve', needPerson: false });
  });
  el.querySelector('#reopen')?.addEventListener('click', () => handoff('rcic_review', { title: 'Reopen for review', button: 'Reopen', cls: 'btn-primary' }));
  el.querySelector('#reassign')?.addEventListener('click', () => handoff(c.stage, { title: 'Reassign this step', intro: `Give “${CL_LABEL[c.stage]}” to someone else. They get a task.`, button: 'Reassign', cls: 'btn-primary' }));
  el.querySelector('#clMore')?.addEventListener('click', (e) => menu(e.currentTarget, [
    ...(c.stage === 'forms' && work ? [[`${icon('undo')} Back to document collection`, back]] : []),
    ...(c.stage === 'rcic_review' && approve ? [[`${icon('undo')} Return for changes`, ret]] : []),
    ...(approve && !locked ? [[`${icon('trash')} Delete checklist`, del]] : []),
  ]));

  // Ask the client for the missing documents
  const first = String(client.full_name || '').split(' ')[0];
  const listText = () => openDocs.map((i) => `• ${i.label}`).join('\n');
  const message = () => `Hello ${first},\n\nTo prepare your ${c.cases?.application_type || 'application'}, we still need the following documents:\n\n${listText()}\n\nYou can reply with clear scans or photos (every page). If anything is hard to get, let us know and we will help.\n\nThank you,\nGraceful Immigration Consultant Inc.\n(403) 915-4230`;
  el.querySelector('#askMenu')?.addEventListener('click', (e) => menu(e.currentTarget, [
    [`${icon('send')} Private upload link (all ${openDocs.length} missing)`, () => askClient(openDocs.map((i) => i.id))],
    ...(client.email ? [[`${icon('mail')} Email the list`, async () => (await import('../crm.js')).composeEmail({ contact: client, subject: `Documents needed for your ${c.cases?.application_type || 'application'}`, body: message() })]] : []),
    ...(client.phone ? [[`${icon('chat')} WhatsApp the list`, () => window.open(`https://wa.me/${String(client.phone).replace(/\D/g, '').replace(/^(?=\d{10}$)/, '1')}?text=${encodeURIComponent(message())}`, '_blank', 'noopener')]] : []),
    [`${icon('clip')} Copy the list`, async () => { await navigator.clipboard.writeText(message()).catch(() => {}); toast('Message copied'); }],
  ]));
}
