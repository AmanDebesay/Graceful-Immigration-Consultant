// AI Intake (owner only): drop, choose or paste (Ctrl+V) files — any number up to 10 — or paste an email; Claude proposes what to do with it in the dashboard —
// which client and case, a note, tasks, IRCC deadlines, case or client details, where to save the file — and nothing
// happens until the owner approves each action here. Approved actions use the normal tables, permissions and IRCC checks.
import { db, state, esc, icon, toast, fail, callFn, fmtDate } from '../core.js';
import { checkUci, checkAppNo } from '../ircc-rules.js';

const KIND = { client_email: 'Client email', ircc_letter: 'IRCC letter', client_document: 'Client document', receipt: 'Receipt or bill', other: 'Other' };
const DL = { ircc_letter: 'IRCC letter response', medical: 'Medical', biometrics: 'Biometrics', passport: 'Passport / ID', imm5744: 'IMM 5744', status_check: 'Status check', court: 'Federal Court', internal: 'Internal', agreement_end: 'Agreement end', other: 'Other' };
const CAT = { correspondence: 'Correspondence', decisions: 'IRCC decisions', documents: 'Client documents', forms: 'Forms & submissions', agreements: 'Agreements', representative: 'Representative & consent' };
const CASE_F = { uci: 'UCI', ircc_file_number: 'Application no.', application_type: 'Application type', visa_office: 'Visa office', status: 'Status', submitted_on: 'Submitted on', decision_on: 'Decision on' };
const CONTACT_F = { email: 'Email', phone: 'Phone', date_of_birth: 'Date of birth', address: 'Address', city: 'City', country: 'Country', citizenship: 'Citizenship' };
const TITLE = { note: 'Add a note', task: 'Create a task', deadline: 'Add a deadline', case_update: 'Update the case', contact_update: 'Update the client', save_document: 'Save the file' };
const ICON = { note: 'note', task: 'checksq', deadline: 'clock', case_update: 'briefcase', contact_update: 'user', save_document: 'folder' };

export async function render(el) {
  if (state.profile.role !== 'owner') { el.innerHTML = `<div class="card"><div class="empty">${icon('lock')}<div>AI Intake is for the owner only.</div></div></div>`; return; }
  const [{ data: clients }, { data: cases }] = await Promise.all([
    db.from('contacts').select('id, full_name').order('full_name').limit(2000),
    db.from('cases').select('id, contact_id, case_number, title, application_type').order('created_at', { ascending: false }).limit(3000)]);
  let files = [], res = null;   // files: { file (the original, for saving), id }
  el.innerHTML = `${CSS}<div class="ai-head"><span class="ai-badge">${icon('sparkle')} AI Intake</span><h2>Drop it here: the assistant files it</h2>
      <p>Client emails, IRCC letters, client documents: several at once. The assistant reads them, finds the client and case, and proposes notes, tasks, deadlines and updates. <b>Nothing changes until you approve.</b></p></div>
    <div class="ai-in card"><div class="card-b">
      <label class="ai-drop" id="drop"><input type="file" id="f" hidden multiple>${icon('upload')}<b>Drop files here, click to choose, or paste (Ctrl+V) a screenshot</b>
        <small>Up to 10 files · PDF, photos, Word, Excel, emails (.eml), text · 20 MB together</small></label>
      <div class="ai-files" id="list"></div>
      <div class="field" style="margin-top:12px"><label>…and/or paste an email or message</label><textarea class="input" id="t" rows="5" placeholder="Paste the client's email or WhatsApp message, including who it is from"></textarea></div>
      <div class="ai-row"><div class="field" id="whoBox" style="flex:1;margin:0"><label>About client <small class="dk-muted">optional: leave empty and the assistant finds them</small></label>
        <select class="input" id="who"><option value="">Let the assistant find the client</option>${(clients || []).map((c) => `<option value="${c.id}">${esc(c.full_name)}</option>`).join('')}</select></div>
        <div class="field" id="caseBox" hidden style="flex:1;margin:0"><label>Case <small class="dk-muted">its checklist is used</small></label><select class="input" id="case"><option value="">No case: check each document on its own</option></select></div>
        <button class="btn btn-gold" id="go">${icon('sparkle')} Read it</button></div>
      <div class="seg" id="mode" style="margin-top:10px"><button data-m="act" class="on">Propose actions</button><button data-m="new">New client</button><button data-m="check">Check documents</button></div>
      <small class="dk-muted" id="modeHint" style="display:block;margin-top:4px">Reads the files and proposes notes, tasks, deadlines and updates for you to approve.</small>
      <p class="dk-muted ai-priv">${icon('lock')} Only you can use this. The content is sent to the AI service (Anthropic) to read it and is not stored by the dashboard.</p></div></div>
    <div class="card" id="irccBox" style="margin-top:14px"></div>
    <div id="out"></div>`;
  const $ = (q) => el.querySelector(q);
  const showFiles = () => {
    $('#list').innerHTML = files.map((x, n) => `<span class="ai-chip"><b>${n + 1}</b>${esc(x.file.name)}<small>${x.file.size > 1048576 ? (x.file.size / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(x.file.size / 1024)) + ' KB'}</small>
      <button type="button" data-rmf="${n}" title="Remove">${icon('x')}</button></span>`).join('');
    $('#list').querySelectorAll('[data-rmf]').forEach((b) => (b.onclick = () => { files.splice(+b.dataset.rmf, 1); showFiles(); }));
  };
  const add = (list) => {
    for (const f of list) {
      if (files.length >= 10) { fail(new Error('Up to 10 files at a time.')); break; }
      const bad = unsupported(f); if (bad) { fail(new Error(`${f.name}: ${bad}`)); continue; }
      files.push({ file: f });
    }
    showFiles();
  };
  $('#f').onchange = (e) => { add([...e.target.files]); e.target.value = ''; };
  const drop = $('#drop');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('on'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('on'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('on'); add([...e.dataTransfer.files]); });
  // Paste screenshots or copied files anywhere on the page (text pasted into the box stays text)
  const onPaste = (e) => {
    if (!el.isConnected) return window.removeEventListener('paste', onPaste);
    const got = [...(e.clipboardData?.files || [])];
    if (!got.length) return;
    e.preventDefault();
    add(got.map((f, n) => (f.name && f.name !== 'image.png' ? f : new File([f], `Pasted image ${files.length + n + 1}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: f.type }))));
    toast(`${got.length} pasted file${got.length > 1 ? 's' : ''} added`);
  };
  window.addEventListener('paste', onPaste);

  let mode = 'act';
  const fillCases = () => { const c = $('#who').value; $('#case').innerHTML = `<option value="">No case: check each document on its own</option>${(cases || []).filter((k) => !c || k.contact_id === c).map((k) => `<option value="${k.id}">${esc(k.case_number)} · ${esc(k.title || k.application_type || '')}</option>`).join('')}`; };
  $('#who').addEventListener('change', fillCases);
  $('#mode').onclick = (e) => {
    const m = e.target.closest('[data-m]'); if (!m) return;
    mode = m.dataset.m; $('#mode').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === m));
    $('#caseBox').hidden = mode !== 'check'; if (mode === 'check') fillCases();
    $('#whoBox').style.visibility = mode === 'new' ? 'hidden' : '';
    $('#modeHint').textContent = mode === 'check' ? 'Checks each client document: what it is, whose it is, which checklist item it fits, and problems (expired, pages missing, no translation, unreadable). Nothing is saved.'
      : mode === 'new' ? 'For someone not yet in the dashboard: reads their documents and your notes, fills in the client profile, case, deadlines and files for you to check, then tells you what is left (agreement, payment, consent…).'
      : 'Reads the files and proposes notes, tasks, deadlines and updates for you to approve.';
  };
  async function checkDocs(b) {
    if (!files.length) throw new Error('Add the client documents to check.');
    const prepared = [];
    for (const x of files) prepared.push(await prepare(x.file));
    const k = (cases || []).find((x) => x.id === $('#case').value);
    let checklist = [];
    if (k) {
      const { data: lists } = await db.from('case_checklists').select('id').eq('case_id', k.id);
      const ids = (lists || []).map((l) => l.id);
      if (ids.length) { const { data: items } = await db.from('case_checklist_items').select('label, stage').in('checklist_id', ids).eq('stage', 'documents').order('sort'); checklist = (items || []).map((i) => i.label); }
    }
    b.innerHTML = '<span class="spin" style="width:16px;height:16px;border-width:2px;margin:0"></span> Checking…';
    const r = await callFn('ai-intake', { mode: 'doccheck', files: prepared, checklist, application: k ? `${k.title || ''} ${k.application_type || ''}`.trim() : '' });
    const tone = { ok: ['#067647', '✓ OK'], problem: ['#B42318', '✗ Problem'], unclear: ['#B54708', '? Check'] };
    $('#out').innerHTML = `<div class="card" style="margin-top:14px"><div class="card-h"><h3>${icon('checksq')} Document check</h3></div><div class="card-b">
      <p style="margin-top:0">${esc(r.summary || '')}</p>
      <div class="table-wrap"><table class="t"><thead><tr><th>#</th><th>Document</th><th>Checklist item</th><th>Result</th></tr></thead><tbody>
      ${(r.documents || []).map((d) => `<tr><td>${d.file}</td><td><b>${esc(d.looks_like)}</b><br><small class="dk-muted">${esc(files[d.file - 1]?.file.name || '')}${d.person ? ' · ' + esc(d.person) : ''}${d.expires ? ' · expires ' + esc(d.expires) : ''}</small></td>
        <td>${esc(d.checklist_item || '—')}</td><td><b style="color:${(tone[d.status] || tone.unclear)[0]}">${(tone[d.status] || tone.unclear)[1]}</b>${(d.problems || []).length ? `<ul style="margin:4px 0 0 16px">${d.problems.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</td></tr>`).join('')}</tbody></table></div>
      ${(r.missing || []).length ? `<h4 style="margin:14px 0 6px;color:#B42318">Still missing from the checklist</h4><ul style="margin-left:18px">${r.missing.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      <p class="dk-muted" style="font-size:12px;margin-top:10px">Check the results yourself before relying on them. To save the files to the client's folder, switch to “Propose actions”.</p></div></div>`;
  }
  // ── New client from documents: the AI proposes the profile, case, deadlines and files; the owner checks and creates the file ──
  async function newClient(b, text) {
    if (!files.length && !text) throw new Error('Add the documents or paste some text about the new client.');
    const { APP_TYPES } = await import('../crm.js');
    b.innerHTML = '<span class="spin" style="width:16px;height:16px;border-width:2px;margin:0"></span> Preparing files…';
    const prepared = [];
    for (const x of files) prepared.push(await prepare(x.file));
    b.innerHTML = '<span class="spin" style="width:16px;height:16px;border-width:2px;margin:0"></span> Reading…';
    const r = await callFn('ai-intake', { mode: 'new_client', text, files: prepared, app_types: APP_TYPES });
    if (r.error) throw new Error(r.error);
    drawNew(r, APP_TYPES);
  }

  const NC_F = [['full_name', 'Full name *'], ['email', 'Email'], ['phone', 'Phone'], ['date_of_birth', 'Date of birth', 'date'], ['citizenship', 'Citizenship'], ['language', 'Language'],
    ['gender', 'Gender'], ['place_of_birth', 'Place of birth'], ['marital_status', 'Marital status'], ['passport_number', 'Passport no.'], ['passport_expiry', 'Passport expiry', 'date'],
    ['location', 'Where they are now'], ['status_in_canada', 'Status in Canada'], ['address', 'Address'], ['city', 'City'], ['province', 'Province / state'], ['postal_code', 'Postal code'], ['country', 'Country of residence']];
  const NC_PROFILE = ['gender', 'place_of_birth', 'marital_status', 'passport_number', 'passport_expiry'];
  const NC_CASE = [['title', 'Case title'], ['uci', 'UCI'], ['ircc_file_number', 'Application no.'], ['visa_office', 'Visa office'], ['applicant_country', 'Applicant lives in'], ['submitted_on', 'Submitted on', 'date']];
  const AGR = { consultation: 'Consultation agreement', retainer: 'Retainer agreement', limited_scope: 'Limited-scope agreement', doc_review: 'Document review agreement', monitoring: 'Monitoring plan',
    amendment: 'Amendment', non_engagement: 'Non-engagement letter', termination: 'Closing letter', payer: 'Third-party payer agreement', conflict: 'Conflict consent', consent_share: 'Consent to share information' };

  function drawNew(r, APP_TYPES) {
    const c = r.contact || {}, k = r.case || {};
    const kv = (g, [key, label, type], obj) => `<div class="ai-kv"><span>${label}</span><input class="input" data-nc="${g}" data-k="${key}" type="${type || 'text'}" value="${esc(obj[key] || '')}"></div>`;
    $('#out').innerHTML = `<div class="ai-res card"><div class="card-b">
        <div class="ai-sum"><span class="badge b-gold">New client</span><p>${esc(r.summary || '')}</p></div><div id="ncConf" class="dk-muted" style="font-size:12.5px">Checking for conflicts…</div></div></div>
      <div class="grid g-2" style="align-items:start;margin-top:12px">
        <div class="card"><div class="card-h"><h3>${icon('user')} Client profile</h3></div><div class="card-b">${NC_F.map((f) => kv('contact', f, c)).join('')}
          <div class="ai-kv"><span>Source</span><select class="input" data-nc="contact" data-k="source">${['other', 'phone', 'walk-in', 'referral', 'whatsapp', 'social', 'website', 'email'].map((x) => `<option ${x === (c.source || 'other') ? 'selected' : ''}>${x}</option>`).join('')}</select></div></div></div>
        <div class="card"><div class="card-h"><h3>${icon('briefcase')} Case</h3><label style="font-size:13px"><input type="checkbox" id="ncCase" ${k.needed ? 'checked' : ''}> Open a case</label></div><div class="card-b" id="ncCaseB">
          <div class="ai-kv"><span>Application type</span><select class="input" data-nc="case" data-k="application_type"><option value="">Choose…</option>${APP_TYPES.map((t) => `<option ${t === k.application_type ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
          ${NC_CASE.map((f) => kv('case', f, k)).join('')}
          <div class="field" style="margin-top:6px"><label>What the case is about</label><textarea class="input" rows="3" data-nc="case" data-k="description">${esc(k.description || '')}</textarea></div></div></div></div>
      <div class="card" style="margin-top:12px"><div class="card-b">
        ${(r.deadlines || []).length ? `<h4 style="margin:0 0 6px">${icon('clock')} Deadlines</h4>${r.deadlines.map((d, i) => `<label class="check"><input type="checkbox" data-dl="${i}" checked><span><b>${esc(d.text)}</b> · ${esc(fmtDate(d.date))} <small class="dk-muted">(${d.owner === 'client' ? 'client acts' : d.owner === 'ircc' ? 'waiting for IRCC' : 'we act'}) ${esc(d.why || '')}</small></span></label>`).join('')}` : ''}
        ${(r.documents || []).length ? `<h4 style="margin:12px 0 6px">${icon('folder')} Save to the client's folder</h4>${r.documents.map((d, i) => `<label class="check"><input type="checkbox" data-doc="${i}" checked><span><b>${esc(d.doc_name || d.doc_type)}</b> <small class="dk-muted">${esc(CAT[d.doc_category] || '')} · from ${esc(files[d.file - 1]?.file.name || 'file ' + d.file)}</small></span></label>`).join('')}` : ''}
        <div class="field" style="margin-top:12px"><label>Note for the file</label><textarea class="input" rows="4" id="ncNote">${esc([r.note, (r.others || []).length ? 'Other people: ' + r.others.join('; ') : ''].filter(Boolean).join('\n\n'))}</textarea></div>
        <h4 style="margin:12px 0 6px">${icon('checksq')} Still to do <small class="dk-muted" style="font-weight:400">ticked items become tasks for you</small></h4>
        ${(r.todo || []).map((t, i) => `<label class="check"><input type="checkbox" data-todo="${i}" checked><span>${esc(t)}</span></label>`).join('') || '<small class="dk-muted">Nothing listed.</small>'}
        ${r.agreement?.type ? `<p style="margin:10px 0 0;font-size:13px"><b>Suggested agreement:</b> ${esc(AGR[r.agreement.type] || r.agreement.type)}. <span class="dk-muted">${esc(r.agreement.why || '')}</span></p>` : ''}
        <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn btn-gold" id="ncGo">${icon('check')} Create the client file</button></div>
        <p class="dk-muted" style="font-size:12px;margin:6px 0 0">Check every value against the documents first. Nothing is saved until you press Create.</p></div></div>`;
    const val = (g, key) => el.querySelector(`[data-nc="${g}"][data-k="${key}"]`)?.value.trim() || '';
    const caseB = $('#ncCaseB'); const tog = () => { caseB.style.opacity = $('#ncCase').checked ? 1 : 0.45; }; $('#ncCase').onchange = tog; tog();
    // Conflict check (CICC Code), as in New client: same name, email or phone already in the dashboard, or a flagged person
    let conflicts = 'none';
    (async () => {
      const name = val('contact', 'full_name'), email = val('contact', 'email'), phone = val('contact', 'phone').replace(/\D/g, '').slice(-10);
      const parts = name.split(/\s+/).filter((x) => x.length > 2), ors = [...parts.map((x) => `full_name.ilike.%${x.replace(/[%_,()]/g, '')}%`), ...(email ? [`email.ilike.${email.replace(/[%_,()]/g, '')}`] : []), ...(phone.length >= 7 ? [`phone.ilike.%${phone.slice(-7)}%`] : [])];
      const [{ data: cs }, fl] = await Promise.all([ors.length ? db.from('contacts').select('id, full_name, email, phone').or(ors.join(',')).limit(8) : { data: [] },
        import('../flags.js').then(async (f) => f.matchFlags(await f.loadFlags(), { name, phone, email })).catch(() => [])]);
      const hits = [...(cs || []).map((x) => `<a href="#/contacts/${x.id}" target="_blank">${esc(x.full_name)}</a> <small>(${esc(x.email || x.phone || 'client')})</small>`), ...(fl || []).map((f) => `<b style="color:#B42318">⚑ ${esc(f.name)}</b> <small>(flagged)</small>`)];
      conflicts = hits.length ? hits.map((h) => h.replace(/<[^>]+>/g, '')).join('; ') : 'none';
      $('#ncConf').innerHTML = hits.length ? `<div class="alert info" style="margin:6px 0 0"><b>Conflict check:</b> already in the dashboard: ${hits.join(' · ')}. If this is the same person, don't create a second file: use <b>Propose actions</b> with that client instead.</div>` : '✓ Conflict check: no one with this name, email or phone in the dashboard.';
    })().catch(() => { $('#ncConf').textContent = ''; });

    $('#ncGo').onclick = async (e) => {
      const btn = e.currentTarget, me = state.profile.id, done = []; let ct = null;
      const row = Object.fromEntries(NC_F.map(([key]) => [key, val('contact', key) || null]));
      // facts with no column of their own go into the profile shown on What we know
      const profile = Object.fromEntries(NC_PROFILE.map((k) => [k, row[k]]).filter(([, x]) => x)); NC_PROFILE.forEach((k) => delete row[k]);
      if ((r.others || []).length) profile.people = r.others.join('\n');
      if (!row.full_name) return fail(new Error('Enter the client’s full name.'));
      row.email = row.email?.toLowerCase() || null;
      const withCase = $('#ncCase').checked, kc = Object.fromEntries([['application_type'], ...NC_CASE, ['description']].map(([key]) => [key, val('case', key) || null]));
      if (withCase) {
        if (!kc.application_type) return fail(new Error('Choose the application type, or untick "Open a case".'));
        const u = checkUci(kc.uci || ''), an = checkAppNo(kc.ircc_file_number || '', kc.application_type);
        if (!u.ok) return fail(new Error(u.msg)); if (!an.ok) return fail(new Error(an.msg));
        kc.uci = u.value || null; kc.ircc_file_number = an.value || null;
      }
      btn.disabled = true; btn.innerHTML = '<span class="spin" style="width:16px;height:16px;border-width:2px;margin:0"></span> Creating…';
      try {
        const { data: made, error } = await db.from('contacts').insert({ ...row, profile, source: val('contact', 'source') || 'other', stage: 'new', assigned_to: me, created_by: me }).select('id, full_name, email, phone').single();
        if (error) throw new Error(error.code === '23505' ? 'A client with this email already exists. Open that client and use Propose actions instead.' : error.message);
        ct = made;
        done.push('Client profile');
        await db.from('activities').insert({ type: 'note', contact_id: ct.id, author_id: me, body: `Conflict check when the file was opened (AI Intake): ${conflicts !== 'none' ? 'possible matches reviewed: ' + conflicts : 'no matches in the dashboard'}.` });
        const note = $('#ncNote').value.trim();
        if (note) { await db.from('notes').insert({ contact_id: ct.id, author_id: me, body: note }); done.push('File note'); }
        let kid = null;
        if (withCase) {
          const { data: kr, error: ke } = await db.from('cases').insert({ ...kc, title: kc.title || kc.application_type, status: r.case?.status || 'open', contact_id: ct.id, assigned_to: me, created_by: me }).select('id, case_number').single();
          if (ke) throw ke; kid = kr.id; done.push(`Case ${kr.case_number}`);
        }
        for (const cb of el.querySelectorAll('[data-dl]:checked')) {
          const d = r.deadlines[+cb.dataset.dl]; if (!d.date) continue;
          const { error: de } = await db.from('deadlines').insert({ contact_id: ct.id, case_id: kid, title: d.text, due_on: d.date, kind: d.kind || 'other', owner: d.owner || 'us', assigned_to: me, source: 'AI Intake', created_by: me });
          if (!de) done.push(`Deadline: ${d.text}`);
        }
        const todos = [...el.querySelectorAll('[data-todo]:checked')].map((cb) => r.todo[+cb.dataset.todo]);
        if (todos.length) { const { error: te } = await db.from('tasks').insert(todos.map((t) => ({ contact_id: ct.id, title: t.slice(0, 300), priority: 'normal', assigned_to: me, created_by: me }))); if (!te) done.push(`${todos.length} task${todos.length === 1 ? '' : 's'}`); }
        const { uploadFile } = await import('../files.js');
        let saved = 0, notSaved = [];
        for (const cb of el.querySelectorAll('[data-doc]:checked')) {
          const d = r.documents[+cb.dataset.doc], src = files[d.file - 1]?.file; if (!src) continue;
          const ext = (src.name.match(/\.[A-Za-z0-9]{1,6}$/) || [''])[0], nm = (d.doc_name || src.name).replace(/[\\/:*?"<>|]+/g, ' ').trim() || src.name;
          try { await uploadFile(new File([src], /\.[A-Za-z0-9]{1,6}$/.test(nm) ? nm : nm + ext, { type: src.type }), { contactId: ct.id, category: d.doc_category || 'documents', docType: d.doc_type || null, caseId: kid }); saved++; }
          catch (er) { notSaved.push(`${src.name} (${er.message})`); }
        }
        if (saved) done.push(`${saved} file${saved === 1 ? '' : 's'} saved`);
        window.dispatchEvent(new Event('refresh-counts'));
        const agr = r.agreement?.type;
        $('#out').innerHTML = `<div class="card ai-res"><div class="card-b">
          <h3 style="margin:0 0 6px">${icon('check')} ${esc(ct.full_name)}: client file created</h3>
          <p style="margin:0 0 10px">${done.map(esc).join(' · ')}</p>
          ${notSaved.length ? `<div class="alert err">Not saved: ${notSaved.map(esc).join('; ')}. Upload them on the client's Documents tab.</div>` : ''}
          <h4 style="margin:12px 0 6px">What's left for you</h4>
          <ol style="margin:0 0 12px 18px;line-height:1.7">${(todos.length ? todos : r.todo || []).map((t) => `<li>${esc(t)}</li>`).join('')}</ol>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <button class="btn btn-gold" id="ncAgr">${icon('file')} Generate ${esc(AGR[agr] || 'agreement')}</button>
            <button class="btn" id="ncInv">${icon('dollar')} New invoice</button>
            <button class="btn" id="ncBook">${icon('calendar')} Book consultation</button>
            <a class="btn btn-primary" href="#/contacts/${ct.id}">${icon('user')} Open the client file</a></div>
          <p class="dk-muted" style="font-size:12px;margin:10px 0 0">The client file's <b>Journey</b> keeps track of each step (agreement, payment, case, forms, letter, submission) as you do it.</p></div></div>`;
        $('#ncAgr').onclick = async () => (await import('./agreements.js')).newAgreement({ contactId: ct.id, caseId: kid || undefined, type: agr && AGR[agr] ? agr : 'retainer' }).catch(fail);
        $('#ncInv').onclick = async () => (await import('../fin.js')).newInvoice(ct.id).catch(fail);
        $('#ncBook').onclick = async () => (await import('../staff-booking.js')).bookConsultation({ contact: ct }).catch(fail);
        files = []; showFiles(); $('#t').value = '';
        toast('Client file created');
      } catch (er) {
        fail(er);
        if (!ct) { btn.disabled = false; btn.innerHTML = `${icon('check')} Create the client file`; return; }
        // the client exists now: never create it twice
        btn.outerHTML = `<a class="btn btn-primary" href="#/contacts/${ct.id}">${icon('user')} Open the client file to finish</a>`;
        toast(`Partly created: ${done.join(', ')}. Open the client to finish the rest.`);
      }
    };
  }

  // New IRCC emails (the "IRCC" folder in your mailbox): load one into the box to read it with the assistant.
  async function irccList() {
    const box = $('#irccBox');
    try {
      const mx = (op, p = {}) => callFn('comms', { action: 'mx', op, mailbox: 'me', ...p });
      const f = ((await mx('folders')).folders || []).find((x) => /^ircc$/i.test(x.name || ''));
      if (!f) { box.innerHTML = `<div class="card-b dk-muted" style="font-size:13px">${icon('mail')} Tip: set up the <b>IRCC</b> email folder (Email → Folders &amp; rules) and new IRCC emails appear here, ready to read with the assistant.</div>`; return; }
      const msgs = ((await mx('list', { folder: f.id })).messages || []).slice(0, 8);
      box.innerHTML = `<div class="card-h"><h3>${icon('globe')} Latest IRCC emails</h3><small class="dk-muted">${f.unread ? `${f.unread} unread` : 'from your IRCC folder'}</small></div><div class="card-b">
        ${msgs.length ? msgs.map((m) => `<div class="check"><div style="flex:1">${m.isRead ? '' : '<b style="color:#B42318">● </b>'}<b>${esc(m.subject)}</b><br><small class="dk-muted">${esc(m.fromName || m.from)} · ${esc(new Date(m.date).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</small></div>
          <button class="btn btn-sm" data-ircc="${esc(m.id)}">${icon('sparkle')} Read with AI</button></div>`).join('') : '<div class="dk-muted">No IRCC emails yet.</div>'}</div>`;
      box.querySelectorAll('[data-ircc]').forEach((b) => (b.onclick = () => loadIrcc(b.dataset.ircc)));
    } catch (e) { box.innerHTML = ''; }
  }
  async function loadIrcc(id) {
    try {
      const m = (await callFn('comms', { action: 'mx', op: 'read', mailbox: 'me', id })).message;
      const text = m.bodyType === 'html' ? new DOMParser().parseFromString(m.body || '', 'text/html').body.innerText : m.body || '';
      $('#t').value = `From: ${m.fromName || ''} <${m.from}>\nDate: ${m.date}\nSubject: ${m.subject}\n\n${text.trim()}`.slice(0, 60000);
      if (mode !== 'act') $('#mode [data-m="act"]').click();
      $('#t').scrollIntoView({ behavior: 'smooth', block: 'center' });
      toast('IRCC email loaded. Choose the client if you know it, then press Read it.' + ((m.attachments || []).length ? ' Its attachments are in Outlook: save the letter PDF and drop it here too.' : ''));
    } catch (e) { fail(e); }
  }
  irccList();
  // Files shared from the phone (Share → Practice Hub)
  if (location.hash.includes('shared=1') && 'caches' in window) (async () => {
    const cache = await caches.open('gi-share'), got = [];
    for (const req of await cache.keys()) {
      const r = await cache.match(req);
      if (req.url.endsWith('/share/text')) { const t = await r.text(); $('#t').value = t.slice(0, 60000); }
      else got.push(new File([await r.blob()], decodeURIComponent(r.headers.get('X-Name') || 'Shared file'), { type: r.headers.get('Content-Type') || '' }));
      await cache.delete(req);
    }
    if (got.length) add(got);
    if (got.length || $('#t').value) toast('Shared items added. Press Read it.');
  })().catch(() => {});
  { const q = new URLSearchParams(location.hash.split('?')[1] || ''); if (q.get('ircc')) loadIrcc(q.get('ircc')); }

  $('#go').onclick = async (e) => {
    const b = e.currentTarget, text = $('#t').value.trim();
    if (mode === 'check') {
      b.disabled = true; $('#out').innerHTML = '';
      try { await checkDocs(b); } catch (err) { fail(err); }
      b.disabled = false; b.innerHTML = `${icon('sparkle')} Read it`; return;
    }
    if (mode === 'new') {
      b.disabled = true; $('#out').innerHTML = '';
      try { await newClient(b, text); } catch (err) { fail(err); }
      b.disabled = false; b.innerHTML = `${icon('sparkle')} Read it`; return;
    }
    if (!files.length && !text) return fail(new Error('Add a file or paste an email first.'));
    b.disabled = true; b.innerHTML = '<span class="spin" style="width:16px;height:16px;border-width:2px;margin:0"></span> Preparing files…';
    $('#out').innerHTML = '';
    try {
      const prepared = [];
      for (const x of files) prepared.push(await prepare(x.file));
      const size = prepared.reduce((t, x) => t + (x.data ? x.data.length * 0.75 : x.text.length), 0);
      if (size > 20 * 1024 * 1024) throw new Error('The files are too large together (20 MB at most). Send fewer at a time.');
      b.innerHTML = '<span class="spin" style="width:16px;height:16px;border-width:2px;margin:0"></span> Reading…';
      res = await callFn('ai-intake', { text, contact_id: $('#who').value || undefined, files: prepared });
      res.actions = (res.actions || []).map((a, i) => ({ ...a, i, state: 'open' }));
      if ($('#who').value && !res.contact_id) res.contact_id = $('#who').value;
      draw();
    } catch (err) { fail(err); }
    b.disabled = false; b.innerHTML = `${icon('sparkle')} Read it`;
  };

  function draw() {
    const casesOf = (cid) => (cases || []).filter((k) => k.contact_id === cid);
    const fieldRows = (obj, labels, key, i) => Object.entries(labels).filter(([k]) => obj?.[k]).map(([k, l]) => `<div class="ai-kv"><span>${l}</span><input class="input" data-a="${i}" data-g="${key}" data-k="${k}" value="${esc(obj[k])}"></div>`).join('');
    const body = (a) => {
      if (a.type === 'note') return `<textarea class="input" rows="3" data-a="${a.i}" data-k="text">${esc(a.text)}</textarea>`;
      if (a.type === 'task') return `<div class="ai-two"><input class="input" data-a="${a.i}" data-k="text" value="${esc(a.text)}"><input class="input" type="date" data-a="${a.i}" data-k="date" value="${esc(a.date)}"></div>`;
      if (a.type === 'deadline') return `<div class="ai-two"><input class="input" data-a="${a.i}" data-k="text" value="${esc(a.text)}"><input class="input" type="date" data-a="${a.i}" data-k="date" value="${esc(a.date)}"></div>
        <div class="ai-two"><select class="input" data-a="${a.i}" data-k="deadline_kind">${Object.entries(DL).map(([k, l]) => `<option value="${k}" ${k === (a.deadline_kind || 'ircc_letter') ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <select class="input" data-a="${a.i}" data-k="owner">${[['us', 'We must act'], ['client', 'The client must act'], ['ircc', 'Waiting for IRCC']].map(([k, l]) => `<option value="${k}" ${k === (a.owner || 'us') ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`;
      if (a.type === 'case_update') return fieldRows(a.case_fields, CASE_F, 'case_fields', a.i) || '<small class="dk-muted">Nothing to change.</small>';
      if (a.type === 'contact_update') return fieldRows(a.contact_fields, CONTACT_F, 'contact_fields', a.i) || '<small class="dk-muted">Nothing to change.</small>';
      if (a.type === 'save_document') return files.length ? `<select class="input" data-a="${a.i}" data-k="file">${files.map((x, n) => `<option value="${n + 1}" ${n + 1 === +(a.file || 1) ? 'selected' : ''}>File ${n + 1}: ${esc(x.file.name)}</option>`).join('')}</select>
        <div class="ai-two"><input class="input" data-a="${a.i}" data-k="doc_name" value="${esc(a.doc_name || files[(+(a.file || 1)) - 1]?.file.name || '')}"><select class="input" data-a="${a.i}" data-k="doc_category">${Object.entries(CAT).map(([k, l]) => `<option value="${k}" ${k === (a.doc_category || 'documents') ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <input class="input" data-a="${a.i}" data-k="doc_type" value="${esc(a.doc_type || '')}" placeholder="What it is, e.g. Biometrics instruction letter">` : '<small class="dk-muted">Only for uploaded files.</small>';
      return '';
    };
    $('#out').innerHTML = `<div class="ai-res card"><div class="card-b">
        <div class="ai-sum"><span class="badge b-gold">${esc(KIND[res.kind] || res.kind)}</span><p>${esc(res.summary || '')}</p></div>
        ${res.kind === 'receipt' ? `<div class="alert info">${icon('camera')} This looks like a receipt or bill. <a href="#/receipts">Add it in Expense Receipts</a>, where it is read into the books for your approval.</div>` : ''}
        <div class="ai-row"><div class="field" style="flex:1;margin:0"><label>Client</label><select class="input" id="rc"><option value="">No client</option>${(clients || []).map((c) => `<option value="${c.id}" ${c.id === res.contact_id ? 'selected' : ''}>${esc(c.full_name)}</option>`).join('')}</select></div>
          <div class="field" style="flex:1;margin:0"><label>Case</label><select class="input" id="rk"><option value="">No case</option>${casesOf(res.contact_id).map((k) => `<option value="${k.id}" ${k.id === res.case_id ? 'selected' : ''}>${esc(k.case_number)} · ${esc(k.title || '')}</option>`).join('')}</select></div></div>
        <small class="dk-muted">${esc(res.match_reason || '')}</small></div></div>
      ${res.actions.length ? `<div class="ai-bar"><b>${res.actions.length} proposed action${res.actions.length === 1 ? '' : 's'}</b><div class="grow"></div><button class="btn btn-gold" id="all">${icon('check')} Approve all</button></div>` : ''}
      <div class="ai-acts">${res.actions.map((a) => `<div class="card ai-act ${a.state}" data-card="${a.i}"><div class="card-b">
          <div class="ai-at"><span class="ai-ic">${icon(ICON[a.type] || 'sparkle')}</span><b>${TITLE[a.type] || a.type}</b>${a.state === 'done' ? '<span class="badge b-GREEN">Done</span>' : a.state === 'skip' ? '<span class="badge">Skipped</span>' : ''}</div>
          <small class="ai-why">${esc(a.why || '')}</small>
          ${a.state === 'open' ? `<div class="ai-body">${body(a)}</div><div class="ai-btns"><button class="btn btn-sm" data-skip="${a.i}">Skip</button><button class="btn btn-sm btn-primary" data-ok="${a.i}">${icon('check')} Approve</button></div>` : ''}</div></div>`).join('')}</div>`;
    $('#rc').onchange = () => { res.contact_id = $('#rc').value; res.case_id = ''; draw(); };
    $('#rk').onchange = () => { res.case_id = $('#rk').value; };
    el.querySelectorAll('[data-a]').forEach((inp) => (inp.oninput = inp.onchange = () => { const a = res.actions[+inp.dataset.a]; if (inp.dataset.g) a[inp.dataset.g][inp.dataset.k] = inp.value; else a[inp.dataset.k] = inp.value; }));
    el.querySelectorAll('[data-skip]').forEach((b) => (b.onclick = () => { res.actions[+b.dataset.skip].state = 'skip'; draw(); }));
    el.querySelectorAll('[data-ok]').forEach((b) => (b.onclick = async () => { b.disabled = true; await approve(res.actions[+b.dataset.ok]); draw(); }));
    $('#all')?.addEventListener('click', async (e) => { e.currentTarget.disabled = true; for (const a of res.actions.filter((x) => x.state === 'open')) await approve(a); draw(); });
  }

  // Apply one approved action with the normal tables and checks
  async function approve(a) {
    const cid = res.contact_id, kid = res.case_id || null, me = state.profile.id;
    try {
      if (!cid && a.type !== 'task') throw new Error('Choose the client first.');
      let r;
      if (a.type === 'note') r = await db.from('notes').insert({ contact_id: cid, author_id: me, body: a.text.trim() });
      else if (a.type === 'task') r = await db.from('tasks').insert({ contact_id: cid || null, title: a.text.trim(), due_date: a.date || null, priority: a.priority || 'normal', assigned_to: me, created_by: me });
      else if (a.type === 'deadline') { if (!a.date) throw new Error('The deadline needs a date.');
        r = await db.from('deadlines').insert({ contact_id: cid, case_id: kid, title: a.text.trim(), due_on: a.date, kind: a.deadline_kind || 'ircc_letter', owner: a.owner || 'us', assigned_to: me, source: 'AI Intake', created_by: me }); }
      else if (a.type === 'case_update') {
        if (!kid) throw new Error('Choose the case first.');
        const f = Object.fromEntries(Object.entries(a.case_fields || {}).filter(([, v]) => String(v || '').trim()));
        if (f.uci) { const u = checkUci(f.uci); if (!u.ok) throw new Error(u.msg); f.uci = u.value; }
        if (f.ircc_file_number) { const t = (cases || []).find((k) => k.id === kid); const n = checkAppNo(f.ircc_file_number, f.application_type || t?.application_type); if (!n.ok) throw new Error(n.msg); f.ircc_file_number = n.value; }
        if (!Object.keys(f).length) throw new Error('Nothing to change.');
        r = await db.from('cases').update(f).eq('id', kid);
      } else if (a.type === 'contact_update') {
        const f = Object.fromEntries(Object.entries(a.contact_fields || {}).filter(([, v]) => String(v || '').trim()));
        if (!Object.keys(f).length) throw new Error('Nothing to change.');
        r = await db.from('contacts').update(f).eq('id', cid);
      } else if (a.type === 'save_document') {
        const src = files[(+(a.file || 1)) - 1]?.file;
        if (!src) throw new Error('Choose which file to save.');
        const { uploadFile } = await import('../files.js');
        // the original file, as you uploaded it, under the proposed name (keeping its extension)
        const ext = (src.name.match(/\.[A-Za-z0-9]{1,6}$/) || [''])[0], nm = (a.doc_name || src.name).replace(/[\\/:*?"<>|]+/g, ' ').trim() || src.name;
        const named = new File([src], /\.[A-Za-z0-9]{1,6}$/.test(nm) ? nm : nm + ext, { type: src.type });
        await uploadFile(named, { contactId: cid, category: a.doc_category || 'documents', docType: a.doc_type || null, caseId: kid });
      }
      if (r?.error) throw r.error;
      a.state = 'done'; toast(`${TITLE[a.type]}: done`);
      window.dispatchEvent(new Event('refresh-counts'));
    } catch (e) { fail(e); }
  }
}

// What the AI cannot read at all (everything else is read directly or turned into text first)
function unsupported(f) {
  const n = f.name.toLowerCase();
  if (/\.msg$/.test(n)) return 'Outlook .msg files can\u2019t be read. In Outlook, use File \u203a Save As \u203a PDF, or drag the email to your desktop as .eml, or copy and paste its text.';
  if (/\.(heic|heif)$/.test(n) || /heic|heif/.test(f.type)) return 'iPhone HEIC photos can\u2019t be read in the browser. Send it as JPG (on the iPhone: Settings \u203a Camera \u203a Formats \u203a Most Compatible), or take a screenshot.';
  if (/\.doc$/.test(n)) return 'old Word .doc files can\u2019t be read. Save it as .docx or PDF first.';
  if (/\.(zip|rar|7z)$/.test(n)) return 'unzip it and add the files inside.';
  if (/\.(mp4|mov|avi|mp3|wav|m4a)$/.test(n)) return 'audio and video can\u2019t be read. Add a written summary instead.';
  return '';
}
const libs = {};
const loadLib = (src, name) => (libs[src] = libs[src] || new Promise((ok, no) => { if (window[name]) return ok(window[name]); const sc = document.createElement('script'); sc.src = src; sc.onload = () => ok(window[name]); sc.onerror = () => no(new Error('Could not load the file reader. Check the internet connection.')); document.head.appendChild(sc); }));
const TEXTY = /\.(txt|csv|tsv|eml|html?|json|md|xml|rtf|log|vcf|ics)$/i;
/** → { name, mime, data } (PDF/photo, base64) or { name, mime, text } (Word, Excel, emails, text) */
export async function prepare(f) {
  const n = f.name, t = f.type || '';
  if (!f.size) throw new Error(`${n} is empty (0 bytes), so it can't be read. If it is in OneDrive, right-click it and choose "Always keep on this device", or save it again, then add it again.`);
  if (t === 'application/pdf' || /\.pdf$/i.test(n)) return { name: n, mime: 'application/pdf', data: await b64(f) };
  if (/\.docx$/i.test(n) || t.includes('wordprocessingml')) {
    const m = await loadLib('https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js', 'mammoth');
    const r = await m.extractRawText({ arrayBuffer: await f.arrayBuffer() });
    return { name: n, mime: 'text/plain', text: `[Word document: ${n}]\n${r.value}` };
  }
  if (/\.(xlsx|xls|ods)$/i.test(n) || /spreadsheet|ms-excel/.test(t)) {
    const X = await loadLib('https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js', 'XLSX');
    const wb = X.read(await f.arrayBuffer(), { type: 'array' });
    return { name: n, mime: 'text/plain', text: `[Spreadsheet: ${n}]\n` + wb.SheetNames.map((s) => `--- Sheet: ${s} ---\n${X.utils.sheet_to_csv(wb.Sheets[s])}`).join('\n') };
  }
  if (TEXTY.test(n) || t.startsWith('text/') || t === 'message/rfc822' || t === 'application/json') return { name: n, mime: 'text/plain', text: (await f.text()).slice(0, 200000) };
  if (t.startsWith('image/') || /\.(jpe?g|png|gif|webp|bmp|tiff?|avif)$/i.test(n)) {
    if (/^image\/(jpeg|png|webp|gif)$/.test(t) && f.size <= 3.5 * 1024 * 1024) return { name: n, mime: t, data: await b64(f) };
    // big or unusual photos: shrink to a clear JPG the AI can read (the original is what gets saved)
    let bmp; try { bmp = await createImageBitmap(f); } catch (e) { throw new Error(`${n}: this picture format can't be opened. Save it as JPG or PNG.`); }
    const k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const data = c.toDataURL('image/jpeg', 0.85).split(',')[1];
    if (!data) throw new Error(`${n}: this picture could not be prepared. Take a screenshot of it, or save it as JPG, and add it again.`);
    return { name: n, mime: 'image/jpeg', data };
  }
  // anything else: try it as text, otherwise ask for a PDF
  const txt = await f.text();
  if (txt && !/[\u0000-\u0008\u000E-\u001F]/.test(txt.slice(0, 2000))) return { name: n, mime: 'text/plain', text: txt.slice(0, 200000) };
  throw new Error(`${n}: this kind of file can't be read. Save it as PDF and add it again.`);
}

const b64 = (f) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => no(new Error('Could not read the file.')); r.readAsDataURL(f); });

const CSS = `<style>
.ai-head{display:block !important;color:#fff;margin-bottom:14px}.ai-head>*{display:block}.ai-head .ai-badge{display:inline-flex !important;white-space:nowrap;width:auto !important;background:none !important;border:0 !important;padding:0 !important}.ai-head h2{font-family:var(--serif);font-size:26px;margin:6px 0 4px}.ai-head p{margin:0;color:#E9D8AE;max-width:820px}
.ai-badge{display:inline-flex;gap:6px;align-items:center;font-size:12px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#F2C462}.ai-badge svg{width:15px;height:15px}
.ai-drop{display:flex;flex-direction:column;align-items:center;gap:4px;border:2px dashed #D9CBA8;border-radius:14px;padding:22px;cursor:pointer;background:#FFFCF4;color:#0B2A5C;text-align:center}
.ai-drop.on{border-color:#0B2A5C;background:#EEF2F8}.ai-drop svg{width:24px;height:24px;color:#B8861F}.ai-drop small{color:#667085}
.ai-files{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}.ai-files:empty{display:none}
.ai-chip{display:inline-flex;gap:6px;align-items:center;background:#fff;border:1px solid #E4DAC6;border-radius:99px;padding:4px 6px 4px 4px;font-size:12.5px;color:#1C2333;max-width:100%}
.ai-chip b{width:20px;height:20px;border-radius:50%;background:#0B2A5C;color:#fff;font-size:11px;display:grid;place-items:center;flex:none}
.ai-chip small{color:#667085}.ai-chip button{border:0;background:none;color:#98A2B3;cursor:pointer;padding:2px;display:grid}.ai-chip button svg{width:13px;height:13px}.ai-chip button:hover{color:#B42318}
.ai-row{display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;margin-top:6px}.ai-priv{display:flex;gap:6px;align-items:center;font-size:12px;margin:10px 0 0}.ai-priv svg{width:13px;height:13px}
.ai-res{margin-top:16px}.ai-sum{display:flex;gap:10px;align-items:flex-start;margin-bottom:10px}.ai-sum p{margin:0;font-size:14.5px;color:#1C2333}
.ai-bar{display:flex;align-items:center;gap:10px;margin:16px 0 10px;color:#fff}.ai-bar .grow{flex:1}
.ai-acts{display:grid;grid-template-columns:repeat(auto-fill,minmax(360px,1fr));gap:14px}
.ai-act.done{opacity:.75}.ai-act.skip{opacity:.5}.ai-at{display:flex;gap:8px;align-items:center}.ai-at b{color:#0B2A5C;flex:1}
.ai-ic{width:30px;height:30px;border-radius:9px;background:#FFF1D6;color:#B54708;display:grid;place-items:center}.ai-ic svg{width:16px;height:16px}
.ai-why{display:block;color:#667085;margin:6px 0 10px;font-size:12.5px;line-height:1.4}.ai-body{display:flex;flex-direction:column;gap:8px}
.ai-two{display:grid;grid-template-columns:1fr 160px;gap:8px}.ai-kv{display:grid;grid-template-columns:120px 1fr;gap:8px;align-items:center;font-size:13px;color:#475467}
.ai-btns{display:flex;justify-content:flex-end;gap:8px;margin-top:12px}
@media (max-width:700px){.ai-acts{grid-template-columns:1fr}.ai-two{grid-template-columns:1fr}}
</style>`;
