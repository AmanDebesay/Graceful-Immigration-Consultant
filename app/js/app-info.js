// Application information panel on a case (sponsorships, Super Visa, Group of Five, economic PR, permits, visits, citizenship): who must answer what, what is
// already on each person's file, and a button that sends that person a private link with only what is missing.
// People: by default the case's client is the applicant and people joined to the file as Sponsor or Family fill their own parts;
// "Who is who" changes that per case (e.g. the main contact is the sponsoring parent and the child is joined to the file).
// Staff can also upload documents they already have (kept as submitted forms or client documents), and the owner can have the
// AI read them and propose answers, which are only saved once ticked and applied.
import { db, state, can, esc, icon, fmtDate, fail, modal, toast, callFn } from './core.js';

const CHIP = { full: ['✓', '#067647', '#ECFDF3', 'On file'], part: ['◐', '#B54708', '#FFFAEB', 'Partly on file'], none: ['✗', '#B42318', '#FEF3F2', 'Missing'], opt: ['–', '#667085', '#F2F4F7', 'Empty (fine if none)'] };
const FORMS = { child: 'IMM 0008, 5669, 5406, 5562, 1344, 5604', spousal: 'IMM 0008, 5669, 5406, 5562, 1344, 5532', pgp: 'IMM 0008, 5669, 5406, 5562, 1344, 5768',
  supervisa: 'IMM 5257, 5645, letter of invitation', g5: 'IMM 0008 + Schedule 2, 5669, 5406, 5670, 5492, 5373B', economic: 'IMM 0008, 5669, 5406, 5562', work: 'IMM 1295 / 5710', study: 'IMM 1294 / 5709',
  visitor: 'IMM 5257 / 5708, 5645', citizenship: 'CIT 0002', prcard: 'IMM 5444' };
const QSTATE = { sent: 'Link sent', in_progress: 'Client is filling it', submitted: 'Answers received: review them', applied: 'Answers applied', cancelled: 'Replaced' };
const ROLES = ['applicant', 'sponsor', 'family'];
const changed = () => window.dispatchEvent(new Event('crm-changed'));

export async function appInfoPanel(box, cs) {
  const Q = await import('/public/js/qfields.js?v=3');
  const kit = Q.kitFor(cs.application_type, cs.title);
  if (!kit || !cs.contact_id) return;
  let open = !cs.app_info_hidden && ['open', 'in_progress'].includes(cs.status);
  const draw = async () => {
    const [{ data: main }, { data: cf }, { data: joined }] = await Promise.all([
      db.from('contacts').select('*').eq('id', cs.contact_id).single(),
      db.from('client_files').select('sponsor_contact_id').eq('contact_id', cs.contact_id).maybeSingle(),
      db.from('contacts').select('*').eq('file_of', cs.contact_id).order('full_name'),
    ]);
    if (!main) return;
    // everyone who could be on the application, with the role they have by default
    const all = [{ c: main, def: 'applicant' }, ...(joined || []).map((c) => ({ c, def: ['sponsor', 'family'].includes(c.file_role) ? c.file_role : 'none' }))];
    if (cf?.sponsor_contact_id) {
      const known = all.find((p) => p.c.id === cf.sponsor_contact_id);
      if (known) { if (known !== all[0]) known.def = 'sponsor'; }
      else { const { data: sp } = await db.from('contacts').select('*').eq('id', cf.sponsor_contact_id).maybeSingle(); if (sp) all.splice(1, 0, { c: sp, def: 'sponsor' }); }
    }
    const set = cs.app_roles || {};
    all.forEach((p) => (p.role = [...ROLES, 'none'].includes(set[p.c.id]) ? set[p.c.id] : p.def));
    const people = all.filter((p) => kit.people[p.role]).sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role));
    const ids = people.map((p) => p.c.id);
    const { data: qs } = ids.length ? await db.from('client_questionnaires').select('contact_id, status, sent_at, submitted_at, expires_at').in('contact_id', ids).neq('status', 'cancelled').order('sent_at', { ascending: false }) : { data: [] };
    const lastQ = (id) => (qs || []).find((q) => q.contact_id === id);
    let total = 0, have = 0;
    const rows = people.map(({ c, role }) => {
      const spec = kit.people[role];
      const st = spec.sections.map((k) => { const s = Q.sectionByKey(k); return s && { s, ...Q.sectionState(c, s) }; }).filter(Boolean);
      const missing = st.filter((x) => x.state === 'none' || x.state === 'part');
      total += st.filter((x) => x.state !== 'opt').length; have += st.filter((x) => x.state === 'full').length;
      const q = lastQ(c.id), qOld = q && ['sent', 'in_progress'].includes(q.status) && Date.parse(q.expires_at) < Date.now();
      return `<div style="border:1px solid var(--line,#E4E7EC);border-radius:12px;padding:12px 14px;margin-top:10px">
        <div class="row" style="justify-content:space-between;gap:10px;flex-wrap:wrap"><div><b><a href="#/contacts/${c.id}?tab=known">${esc(c.full_name)}</a></b> <small class="dk-muted">· ${esc(spec.label)}</small><br>
          <small class="dk-muted">${missing.length ? `${missing.length} of ${st.length} sections still missing` : 'Everything asked is on file'}${q ? ` · ${qOld ? 'Link expired' : esc(QSTATE[q.status] || q.status)} (${fmtDate(q.submitted_at || q.sent_at)})` : ''}</small></div>
          <div class="row" style="gap:6px">${q?.status === 'submitted' ? `<a class="btn btn-sm btn-primary" href="#/contacts/${c.id}?tab=known">Review answers</a>` : ''}
          ${can('crm.edit') && missing.length ? `<button class="btn btn-sm btn-gold" data-ask="${c.id}">Ask for what's missing</button>` : ''}</div></div>
        <div class="row" style="gap:5px;flex-wrap:wrap;margin-top:8px">${st.map((x) => { const [i, col, bg, t] = CHIP[x.state];
          return `<span title="${t}${x.of ? ` · ${x.done} of ${x.of} answers` : x.done ? ` · ${x.done} row${x.done === 1 ? '' : 's'}` : ''}" style="font-size:12px;font-weight:600;color:${col};background:${bg};border-radius:99px;padding:2px 9px">${i} ${esc(x.s.title)}</span>`; }).join('')}</div></div>`;
    });
    const noSponsor = !!kit.people.sponsor && !people.some((p) => p.role === 'sponsor'), who = { g5: 'Group of Five member', supervisa: 'host (the child or grandchild in Canada)' }[kit.key] || 'sponsor';
    const before = ['open', 'in_progress'].includes(cs.status), owner = state.profile.role === 'owner', up = can('documents.upload');
    box.hidden = false;
    box.innerHTML = `<div class="card-h" style="flex-wrap:wrap;gap:8px"><h3>Application information · ${esc(kit.title)}</h3>
        <div class="row" style="gap:6px;flex-wrap:wrap"><small class="dk-muted">${have} of ${total} sections on file${before ? '' : ' · already with IRCC'}</small>
        ${up || owner ? `<button class="btn btn-sm" id="aiUp" title="Upload documents you already have; the owner can have them read to fill this information">${icon('file')} Upload / read documents</button>` : ''}
        ${open && can('crm.edit') ? `<button class="btn btn-sm" id="aiWho" title="Change who is the applicant, sponsor or family member on this application">${icon('users')} Who is who</button>` : ''}
        ${before && can('crm.edit') ? `<button class="btn btn-sm" id="aiSub" title="The application is already with IRCC: record the date and move on">Already submitted to IRCC</button>` : ''}
        <button class="btn btn-sm btn-ghost" id="aiTog">${open ? 'Hide' : 'Show'}</button></div></div>
      ${open ? `<div class="card-b" style="padding-top:2px">
        <p class="dk-muted" style="margin:0">What each person must give for the forms${FORMS[kit.key] ? ` (${FORMS[kit.key]})` : ''}. Each person gets their own private link with only what is missing; nothing goes into the file until you review and apply it. Documents to collect are on the case checklist.</p>
        ${rows.join('') || '<div class="alert info" style="margin-top:10px">Nobody is set as the applicant. Press <b>Who is who</b>.</div>'}
        ${noSponsor ? `<div class="alert info" style="margin-top:10px">No ${who} on this application yet. If they are the main contact or already joined to the file, press <b>Who is who</b>. Otherwise open the client, press <b>Join file</b> and choose the role <b>Sponsor</b>${kit.key === 'g5' ? ' for each member of the group' : ''} (family members 18+: role <b>Family</b>).</div>` : ''}
      </div>` : ''}`;
    box.querySelector('#aiTog').onclick = async () => {
      open = !open;
      // a case still being prepared remembers "hidden" for everyone; after submission it is folded by default anyway
      if (can('crm.edit') && before && !!cs.app_info_hidden !== !open) {
        const { error } = await db.from('cases').update({ app_info_hidden: !open }).eq('id', cs.id);
        if (!error) cs.app_info_hidden = !open;
      }
      draw().catch(fail);
    };
    box.querySelector('#aiSub')?.addEventListener('click', () => import('./case-stage.js').then((m) => m.setStage(cs, 'submitted')).catch(fail));
    box.querySelector('#aiWho')?.addEventListener('click', () => whoIsWho(cs, kit, all, () => draw().catch(fail)));
    box.querySelector('#aiUp')?.addEventListener('click', () => readDocs(cs, kit, Q, people));
    box.querySelectorAll('[data-ask]').forEach((b) => (b.onclick = async () => {
      const p = people.find((x) => x.c.id === b.dataset.ask), spec = kit.people[p.role];
      const pre = spec.sections.filter((k) => { const s = Q.sectionByKey(k); return s && ['none', 'part'].includes(Q.sectionState(p.c, s).state); });
      const { sendQuestionnaire } = await import('./questionnaires.js');
      sendQuestionnaire(p.c, () => draw().catch(fail), { pre, caseId: cs.id, who: spec.label }).catch(fail);
    }));
  };
  await draw();
}

// Who is the applicant, sponsor (host / Group of Five member) or family member on this application
function whoIsWho(cs, kit, all, done) {
  const opts = [...ROLES.filter((r) => kit.people[r]).map((r) => [r, kit.people[r].label]), ['none', 'Not on this application']];
  modal({
    title: 'Who is who on this application', icon: 'users',
    sub: 'For this case only. The list has the main contact and everyone joined to the file.',
    body: `<table class="table" style="font-size:13px"><tbody>${all.map((p, i) => `<tr><td><b>${esc(p.c.full_name)}</b>${i === 0 ? ' <small class="dk-muted">(main contact)</small>' : p.c.file_role ? ` <small class="dk-muted">(joined as ${esc(p.c.file_role)})</small>` : ''}</td>
      <td style="width:55%"><select class="input" data-pid="${p.c.id}">${opts.map(([v, l]) => `<option value="${v}" ${v === (kit.people[p.role] ? p.role : 'none') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table>
      <p class="dk-muted" style="margin-bottom:0">Someone missing? Open the client, press <b>Join file</b>, then come back here.</p>`,
    actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async (m) => {
      const roles = {};
      m.querySelectorAll('[data-pid]').forEach((s) => (roles[s.dataset.pid] = s.value));
      const apps = Object.values(roles).filter((r) => r === 'applicant').length;
      if (!apps) throw new Error('Choose who the applicant is.');
      if (apps > 1) throw new Error('Only one person can be the applicant.');
      const { error } = await db.from('cases').update({ app_roles: roles }).eq('id', cs.id);
      if (error) throw error;
      cs.app_roles = roles; toast('Saved'); done();
    } }],
  });
}

// Upload documents the RCIC already has: keep them as submitted forms or client documents, and (owner only) have them read
function readDocs(cs, kit, Q, people) {
  const owner = state.profile.role === 'owner', up = can('documents.upload');
  modal({
    title: 'Upload or read documents', icon: 'file',
    sub: 'For documents you already have: a package already submitted to IRCC, old forms, passports, certificates.',
    body: `<div class="nf">
      <div class="field"><label>Files</label><input class="input" type="file" id="rdF" multiple></div>
      ${up ? `<div class="field"><label>Save them to this case's documents as</label><select class="input" id="rdK">
        <option value="forms">Submitted to IRCC (Forms &amp; submissions)</option><option value="documents">Client documents</option>${owner ? '<option value="">Don\'t save, only read them</option>' : ''}</select></div>` : ''}
      ${owner && people.length ? `<label class="check"><input type="checkbox" id="rdAi" checked><span>Read them with AI and propose answers for:</span></label>
        <div class="field" style="margin-top:6px"><select class="input" id="rdP">${people.map((p) => `<option value="${p.c.id}">${esc(p.c.full_name)} · ${esc(kit.people[p.role].label)}</option>`).join('')}</select>
        <small class="dk-muted">Owner only. The documents are sent to the AI provider (Anthropic) to be read; nothing goes into the file until you tick and apply each answer. Up to 10 files, 20 MB together.</small></div>` : ''}
      <div id="rdProg" style="font-size:13px"></div></div>`,
    actions: [{ label: 'Cancel' }, { label: owner ? 'Go' : 'Upload', cls: 'btn-gold', onClick: async (m) => {
      const files = [...m.querySelector('#rdF').files], prog = m.querySelector('#rdProg');
      if (!files.length) throw new Error('Choose at least one file.');
      const kind = up ? m.querySelector('#rdK').value : '', read = !!m.querySelector('#rdAi')?.checked;
      if (!kind && !read) throw new Error('Choose to save the files, read them, or both.');
      if (read && files.length > 10) throw new Error('The AI reads up to 10 files at a time. Choose fewer.');
      if (kind) {
        const { uploadFile } = await import('./files.js');
        for (const [i, f] of files.entries()) {
          prog.textContent = `Saving ${i + 1} of ${files.length}: ${f.name}…`;
          await uploadFile(f, { contactId: cs.contact_id, caseId: cs.id, category: kind, docType: kind === 'forms' ? 'Completed application package (as submitted)' : null },
            (p) => { prog.textContent = `Saving ${i + 1} of ${files.length}: ${f.name} — ${Math.round(p * 100)}%`; });
        }
        toast(`${files.length} file${files.length > 1 ? 's' : ''} saved to the case documents`);
      }
      if (!read) { changed(); return; }
      const p = people.find((x) => x.c.id === m.querySelector('#rdP').value);
      if (!p) throw new Error('Choose whose information the documents are about.');
      const spec = kit.people[p.role], secs = spec.sections.map((k) => Q.sectionByKey(k)).filter(Boolean);
      prog.textContent = 'Preparing the files…';
      const { prepare } = await import('./views/intake.js');
      const prepared = [];
      for (const f of files) prepared.push(await prepare(f));
      const current = {};
      secs.forEach((s) => {
        if (s.list) { const v = Q.getTo(p.c, s.to); if (v?.length) current[s.key] = v; return; }
        const o = {}; s.fields.forEach((f) => { const v = Q.getTo(p.c, f.to); if (v != null && v !== '') o[f.k] = v; });
        if (Object.keys(o).length) current[s.key] = o;
      });
      prog.textContent = 'The AI is reading the documents… this can take a minute or two.';
      const r = await callFn('ai-intake', { mode: 'appinfo', contact_id: p.c.id, role: spec.label, kit: kit.title, current, files: prepared,
        sections: secs.map((s) => ({ key: s.key, title: s.title, list: !!s.list, fields: s.fields.map((f) => ({ k: f.k, label: f.label, options: f.options || null })) })) });
      const keys = Object.keys(r.answers || {});
      if (kind) changed();
      if (!keys.length) { modal({ title: 'Nothing found', body: `<p>${esc(r.summary || 'The documents did not answer any of the questions.')}</p>`, actions: [{ label: 'Close' }] }); return; }
      const { reviewAnswers } = await import('./questionnaires.js');
      await reviewAnswers(p.c, { sections: secs.map((s) => s.key).filter((k) => keys.includes(k)), answers: r.answers, status: 'submitted' }, changed,
        { title: `Read from the documents · ${p.c.full_name}`, who: 'From the documents', summary: r.summary, missing: r.missing, source: 'Answers read from documents' });
    } }],
  });
}
