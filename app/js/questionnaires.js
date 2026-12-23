// Client questionnaires on the "What we know" tab: send a secure link (the client fills it without an account),
// see where each one stands, and review the answers side by side with the file before applying them.
// Nothing reaches the client file until a staff member ticks what to keep and presses Apply.
import { db, state, can, esc, icon, fmtDate, fmtDateTime, modal, toast, fail, callFn } from './core.js';

const Q = () => import('/public/js/qfields.js?v=4');
const STATUS = { sent: ['Sent', '#175CD3', '#EFF8FF'], in_progress: ['Client started', '#B54708', '#FFFAEB'], submitted: ['Ready to review', '#067647', '#ECFDF3'],
  applied: ['Applied to file', '#475467', '#F2F4F7'], cancelled: ['Replaced', '#98A2B3', '#F9FAFB'] };
const badge = (s) => { const [t, c, b] = STATUS[s] || [s, '#475467', '#F2F4F7']; return `<span style="font-size:12px;font-weight:600;color:${c};background:${b};border-radius:99px;padding:2px 9px">${t}</span>`; };

/** Value now on file for a target like c.city, p.passport_number or p.background.refused. */
const getTo = (c, to) => { const [k, ...path] = to.split('.'); let v = k === 'c' ? c : (c.profile || {}); for (const p of path) v = v?.[p]; return v; };

/** The box's inner HTML plus its wiring. `again` redraws the whole tab. */
export async function questionnaireBox(c, again) {
  const { data } = await db.from('client_questionnaires').select('id, sections, status, sent_to, sent_at, opened_at, submitted_at, applied_at, expires_at, docs, files, message, reply').eq('contact_id', c.id).order('sent_at', { ascending: false }).limit(20);
  const list = (data || []).filter((q, i) => q.status !== 'cancelled' || i < 3);
  const { sectionByKey, SECTIONS, sectionState } = await Q();
  const pf = c.profile || {};
  const onFile = SECTIONS.filter((s) => s.list).map((s) => [s.to.slice(2), s.title.split(' ')[0] === 'Your' ? s.title : s.title]).filter(([k]) => Array.isArray(pf[k]) && pf[k].length);
  const more = SECTIONS.filter((s) => !s.list && !CORE.includes(s.key) && sectionState(c, s).done);
  const html = `${list.length ? list.map((q) => `<div class="kn-kv" style="grid-template-columns:1fr auto;align-items:center"><span style="color:inherit">
      ${badge(q.status === 'sent' || q.status === 'in_progress' ? (Date.parse(q.expires_at) < Date.now() ? 'cancelled' : q.status) : q.status)}
      <small class="dk-muted">${[...q.sections.map((s) => esc(sectionByKey(s)?.title || s)), (q.docs || []).length ? `${q.docs.length} document${q.docs.length === 1 ? '' : 's'} asked` : '', q.message ? 'message' : ''].filter(Boolean).join(' · ')}</small>
      ${(q.files || []).length || q.reply ? `<small style="color:#067647;font-weight:600"> · ${[(q.files || []).length ? `${q.files.length} file${q.files.length === 1 ? '' : 's'} received` : '', q.reply ? 'client replied' : ''].filter(Boolean).join(' · ')}</small>` : ''}<br>
      <small class="dk-muted">Sent ${fmtDate(q.sent_at)}${q.sent_to ? ' to ' + esc(q.sent_to) : ''}${q.opened_at ? ' · opened' : ''}${q.submitted_at ? ' · received ' + fmtDateTime(q.submitted_at) : ''}${q.applied_at ? ' · applied ' + fmtDate(q.applied_at) : ''}</small></span>
      ${['submitted', 'applied'].includes(q.status) ? `<button class="btn btn-sm ${q.status === 'submitted' ? 'btn-primary' : 'btn-ghost'}" data-qrev="${q.id}">${q.status === 'submitted' ? 'Review &amp; apply' : 'View answers'}</button>` : ''}</div>`).join('')
    : '<p class="dk-muted" style="margin:0">No questionnaire sent yet. Send one so the client types their own details (names, passport, address, education, work, travel, family) instead of you copying them.</p>'}
    ${onFile.length ? `<div class="kn-sub">Lists on file</div><div class="row" style="gap:6px;flex-wrap:wrap">${onFile.map(([k, t]) => `<button class="btn btn-sm btn-ghost" data-qlist="${k}">${esc(t)} (${pf[k].length})</button>`).join('')}</div>` : ''}
    ${more.length ? `<div class="kn-sub">More answers on file</div><div class="row" style="gap:6px;flex-wrap:wrap">${more.map((s) => `<button class="btn btn-sm btn-ghost" data-qsec="${s.key}">${esc(s.title)}</button>`).join('')}</div>` : ''}`;
  const wire = (root) => {
    root.querySelector('[data-qsend]')?.addEventListener('click', () => sendQuestionnaire(c, again).catch(fail));
    root.querySelectorAll('[data-qrev]').forEach((b) => (b.onclick = () => review(c, b.dataset.qrev, again).catch(fail)));
    root.querySelectorAll('[data-qlist]').forEach((b) => (b.onclick = () => showList(c, b.dataset.qlist).catch(fail)));
    root.querySelectorAll('[data-qsec]').forEach((b) => (b.onclick = () => showSection(c, b.dataset.qsec).catch(fail)));
  };
  return { html, wire, canSend: can('crm.edit') };
}

// The everyday sections; the rest (spousal, Group of Five, PR detail) are asked from the case's Application information panel.
const CORE = ['personal', 'passport', 'contact', 'status', 'education', 'work', 'travel', 'family', 'background'];

/** Send dialog. opts.pre: sections to tick (default: core sections still missing); opts.caseId; opts.who: e.g. "Sponsor in Canada". */
export async function sendQuestionnaire(c, again, opts = {}) {
  const { SECTIONS } = await Q();
  const pf = c.profile || {};
  // Documents can be asked from the case checklist (still to do). Without a case given, use this file's newest open case.
  let caseId = opts.caseId || null;
  if (!caseId) {
    const { data: cs } = await db.from('cases').select('id').in('contact_id', [c.id, c.file_of].filter(Boolean)).not('status', 'in', '(approved,refused,withdrawn,closed)').order('opened_on', { ascending: false }).limit(1);
    caseId = cs?.[0]?.id || null;
  }
  const { data: lists } = caseId ? await db.from('case_checklists').select('name, case_checklist_items(id, label, section, stage, status, sort)').eq('case_id', caseId) : { data: [] };
  const items = (lists || []).flatMap((l) => (l.case_checklist_items || []).filter((i) => i.stage === 'documents' && i.status === 'todo').sort((x, y) => (x.sort ?? 0) - (y.sort ?? 0)));
  // Suggest only what is still missing; everything can be ticked.
  const missing = (s) => opts.pre ? opts.pre.includes(s.key) : CORE.includes(s.key) && (s.list ? !(getTo(c, s.to) || []).length : s.fields.some((f) => f.req && !getTo(c, f.to)));
  modal({ title: `Send a questionnaire${opts.who ? ' · ' + esc(c.full_name) : ''}`, wide: true,
    body: `${opts.who ? `<p style="margin-top:0"><b>${esc(opts.who)}</b> · ticked: what this person's file is still missing for the application.</p>` : ''}<p class="dk-muted" style="margin-top:0">The client gets a private link by email (30 days, no account needed). They can save and come back. You review the answers before anything goes into the file.</p>
      <div class="field"><label>Sections to ask</label><div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 14px">${SECTIONS.map((s) => `<label class="check" style="margin:0"><input type="checkbox" name="qs" value="${s.key}" ${missing(s) ? 'checked' : ''}><span>${esc(s.title)}</span></label>`).join('')}</div>
        <small class="dk-muted">Ticked: what the file is still missing.${pf.passport_number ? '' : ' Tip: the passport details can also be read from a photo with Read passport (Applicant information).'}</small></div>
      <div class="field"><label>Documents to upload <small class="dk-muted">(optional)</small></label>
        ${items.length ? `<div style="max-height:190px;overflow:auto;border:1px solid var(--line,#E4E7EC);border-radius:10px;padding:6px 10px">${items.map((i) => `<label class="check" style="margin:2px 0"><input type="checkbox" name="qd" value="${i.id}" data-label="${esc(i.label)}" ${opts.docs?.includes(i.id) ? 'checked' : ''}><span>${i.section ? `<small class="dk-muted">${esc(i.section)} · </small>` : ''}${esc(i.label)}</span></label>`).join('')}</div>
          <small class="dk-muted">From the case checklist (still to do). Files go to the client's OneDrive folder, and the checklist item gets a note to check them.</small>` : '<small class="dk-muted" style="display:block">No case checklist with open documents. You can still type documents below.</small>'}
        <textarea class="input" id="qDocs" rows="2" style="margin-top:6px" placeholder="Other documents, one per line (e.g. Photos of your wedding)"></textarea></div>
      <div class="field"><label for="qMsg">Message to the client <small class="dk-muted">(optional, English)</small></label><textarea class="input" id="qMsg" rows="3" placeholder="e.g. Please upload a clear photo of every page of your passport."></textarea></div>
      <div class="field"><label for="qTr">Same message in the client's language <small class="dk-muted">(optional: paste your own translation)</small></label><textarea class="input" id="qTr" rows="3" dir="auto"></textarea>
        <small class="dk-muted">The client sees the translation first, then the English. The client can reply in the box at the end of their page.</small></div>
      <div class="field"><label for="qTo">Client email</label><input class="input" id="qTo" type="email" value="${esc(c.email || '')}" placeholder="name@example.com"></div>
      <label class="check"><input type="checkbox" id="qSend" checked><span>Email the link to the client now</span></label>
      <small class="dk-muted">Sending a new link turns off any earlier unfinished one for this client. Questions are in English; add a translated message above if needed.</small>`,
    actions: [{ label: 'Cancel' }, { label: 'Send', cls: 'btn-primary', onClick: async (m) => {
      const sections = [...m.querySelectorAll('[name=qs]:checked')].map((x) => x.value);
      const docs = [...m.querySelectorAll('[name=qd]:checked')].map((x) => ({ item_id: x.value, label: x.dataset.label }))
        .concat(m.querySelector('#qDocs').value.split('\n').map((t) => t.trim()).filter(Boolean).map((label) => ({ label })));
      const message = m.querySelector('#qMsg').value.trim(), message_tr = m.querySelector('#qTr').value.trim();
      if (message_tr && !message) throw new Error('Add the English message too, so the file shows what was asked.');
      if (!sections.length && !docs.length && !message) throw new Error('Tick at least one section, or ask for a document, or write a message.');
      const send = m.querySelector('#qSend').checked;
      const r = await callFn('questionnaire', { action: 'create', contact_id: c.id, case_id: caseId, sections, docs, message, message_tr, email: m.querySelector('#qTo').value.trim(), send });
      if (r?.error) throw new Error(r.error);
      if (r.emailed) toast('Questionnaire emailed to the client');
      if (!r.emailed || r.warning) modal({ title: 'Questionnaire link', body: `${r.warning ? `<p style="color:#B42318">${esc(r.warning)}</p>` : '<p>Send this private link to the client yourself (it works for 30 days and is shown only now):</p>'}
        <input class="input" id="qLink" readonly value="${esc(r.link)}">`, actions: [{ label: 'Close' }, { label: 'Copy link', cls: 'btn-primary', onClick: async (mm) => { await navigator.clipboard.writeText(mm.querySelector('#qLink').value); toast('Link copied'); } }] });
      again();
    } }] });
}

const show = (v) => (v == null || String(v).trim() === '' ? '<span class="dk-muted">—</span>' : esc(String(v)).replace(/\n/g, '<br>'));

async function review(c, id, again) {
  const { data: q, error } = await db.from('client_questionnaires').select('*').eq('id', id).single();
  if (error) throw error;
  return reviewAnswers(c, q, again);
}

/** Side-by-side review of answers (from the client's link, or read from documents when q has no id), applied only when ticked. */
export async function reviewAnswers(c, q, again, opts = {}) {
  const { sectionByKey } = await Q();
  const a = q.answers || {}, ro = q.status !== 'submitted' || !can('crm.edit'), who = opts.who || "Client's answer";
  const parts = [];
  for (const key of q.sections) {
    const s = sectionByKey(key); if (!s) continue;
    if (s.list) {
      const rows = (a[key] || []).filter((r) => Object.values(r).some((x) => String(x).trim()));
      const now = getTo(c, s.to) || [];
      parts.push(`<h4 style="margin:16px 0 6px;color:var(--navy)">${esc(s.title)}</h4>${rows.length ? `<div style="overflow:auto"><table class="table" style="font-size:12.5px"><thead><tr>${s.fields.map((f) => `<th>${esc(f.label)}</th>`).join('')}</tr></thead>
        <tbody>${rows.map((r) => `<tr>${s.fields.map((f) => `<td>${show(r[f.k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
        ${ro ? '' : `<label class="check"><input type="checkbox" data-list="${key}" ${now.length && opts.who ? '' : 'checked'}><span>Save these ${rows.length} row${rows.length === 1 ? '' : 's'} to the file${now.length ? ` (replaces the ${now.length} on file now)` : ''}</span></label>`}` : '<p class="dk-muted">Left empty.</p>'}`);
      continue;
    }
    const sec = a[key] || {};
    const rows = s.fields.map((f) => {
      const nv = String(sec[f.k] ?? '').trim(), cur = getTo(c, f.to);
      if (!nv) return '';
      const same = String(cur ?? '').trim().toLowerCase() === nv.toLowerCase();
      return `<tr><td>${ro || same ? '' : `<input type="checkbox" data-f="${key}.${f.k}" ${cur == null || String(cur).trim() === '' ? 'checked' : ''}>`}</td><td>${esc(f.label)}</td><td>${show(cur)}</td><td ${same ? 'class="dk-muted"' : 'style="font-weight:600"'}>${show(nv)}${same ? ' <small>(same)</small>' : ''}</td></tr>`;
    }).join('');
    parts.push(`<h4 style="margin:16px 0 6px;color:var(--navy)">${esc(s.title)}</h4>${rows ? `<table class="table" style="font-size:13px"><thead><tr><th style="width:28px"></th><th>Question</th><th>On file now</th><th>${esc(who)}</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="dk-muted">Left empty.</p>'}`);
  }
  if (q.message) parts.unshift(`<h4 style="margin:4px 0 6px;color:var(--navy)">Your message</h4><div style="white-space:pre-wrap;font-size:13px">${esc(q.message)}</div>${q.message_tr ? `<div dir="auto" style="white-space:pre-wrap;font-size:13px;color:var(--muted);margin-top:6px">${esc(q.message_tr)}</div>` : ''}`);
  if (q.reply) parts.unshift(`<div class="alert info" style="white-space:pre-wrap"><b>Client's reply:</b><br><span dir="auto">${esc(q.reply)}</span></div>`);
  if ((q.docs || []).length) {
    const ids = (q.files || []).map((f) => f.doc_id).filter(Boolean);
    const { data: dd } = ids.length ? await db.from('client_documents').select('id, web_url').in('id', ids) : { data: [] };
    const url = Object.fromEntries((dd || []).map((d) => [d.id, d.web_url]));
    parts.push(`<h4 style="margin:16px 0 6px;color:var(--navy)">Documents asked</h4>${q.docs.map((d, i) => { const got = (q.files || []).filter((f) => f.req === i);
      return `<div style="padding:5px 0;border-bottom:1px solid var(--line,#EEF0F5);font-size:13px"><b>${esc(d.label)}</b> ${got.length ? got.map((f) => url[f.doc_id] ? `<a href="${esc(url[f.doc_id])}" target="_blank" rel="noopener">✓ ${esc(f.name)}</a>` : `✓ ${esc(f.name)}`).join(' · ') : '<span style="color:#B42318">not sent</span>'}</div>`; }).join('')}
      <small class="dk-muted">Files are already in the client's documents (OneDrive). Tick the checklist items once you have checked them.</small>`);
  }
  const p = a.personal || {}, fullName = [p.given_names, p.family_name].map((x) => String(x || '').trim()).filter(Boolean).join(' ');
  const nameRow = !ro && fullName && fullName.toLowerCase() !== String(c.full_name || '').toLowerCase()
    ? `<label class="check"><input type="checkbox" id="qName"><span>Also change the client's name on file from “${esc(c.full_name)}” to “${esc(fullName)}”</span></label>` : '';
  if (opts.summary) parts.unshift(`<div class="alert info"><b>What the AI found:</b> ${esc(opts.summary)}${(opts.missing || []).length ? `<br><b>Still missing:</b> ${opts.missing.map(esc).join('; ')}` : ''}<br><small>Check each answer against the document before applying.</small></div>`);
  modal({ title: opts.title || `Questionnaire answers · received ${q.submitted_at ? fmtDateTime(q.submitted_at) : ''}`, wide: true,
    body: `${ro ? '' : `<p class="dk-muted" style="margin-top:0">Ticked answers will be written to the client file. Empty fields on file are ticked for you; changes to something already on file are left for you to decide.</p>
      <div class="row" style="gap:8px;margin-bottom:6px"><button class="btn btn-sm btn-ghost" data-all="1">Tick all changes</button><button class="btn btn-sm btn-ghost" data-all="0">Untick all</button></div>`}
      ${parts.join('')}${nameRow}`,
    onOpen: (m) => m.querySelectorAll('[data-all]').forEach((b) => (b.onclick = () => m.querySelectorAll('[data-f],[data-list]').forEach((x) => (x.checked = b.dataset.all === '1')))),
    actions: ro ? [{ label: 'Close' }] : [{ label: 'Cancel' }, { label: q.sections.length ? 'Apply to client file' : 'Mark as reviewed', cls: 'btn-primary', onClick: async (m) => {
      const contact = {}, profile = structuredClone(c.profile || {});
      let n = 0;
      m.querySelectorAll('[data-f]:checked').forEach((x) => {
        const [key, k] = x.dataset.f.split('.'); const f = sectionByKey(key).fields.find((y) => y.k === k);
        const val = String(a[key][k]).trim(), [root, ...path] = f.to.split('.');
        if (root === 'c') contact[path[0]] = path[0] === 'email' ? val.toLowerCase() : val;
        else { let o = profile; path.slice(0, -1).forEach((pp) => (o = o[pp] = (o[pp] && typeof o[pp] === 'object' ? o[pp] : {}))); o[path.at(-1)] = val; }
        n++;
      });
      m.querySelectorAll('[data-list]:checked').forEach((x) => {
        const s = sectionByKey(x.dataset.list);
        profile[s.to.split('.')[1]] = (a[s.key] || []).filter((r) => Object.values(r).some((v) => String(v).trim()));
        n++;
      });
      if (m.querySelector('#qName')?.checked) { contact.full_name = fullName; n++; }
      if (!n && q.sections.length && m.querySelector('[data-f],[data-list]')) throw new Error('Nothing is ticked.');
      // Keep the old profile wording in sync where the "What we know" tab still reads it.
      if (profile.country_of_birth && profile.place_of_birth && !String(profile.place_of_birth).includes(',')) profile.place_of_birth = `${profile.place_of_birth}, ${profile.country_of_birth}`;
      const { error: e1 } = n ? await db.from('contacts').update({ ...contact, profile }).eq('id', c.id) : { error: null };
      if (e1) throw new Error(e1.code === '23505' ? 'Another contact already uses that email. Untick the email and try again.' : e1.message);
      if (q.id) {
        const { error: e2 } = await db.from('client_questionnaires').update({ status: 'applied', applied_by: state.profile.id, applied_at: new Date().toISOString() }).eq('id', q.id);
        if (e2) throw e2;
      }
      await db.from('activities').insert({ type: 'note', contact_id: c.id, author_id: state.profile.id, body: `${opts.source || 'Questionnaire answers'} applied to the file (${n} item${n === 1 ? '' : 's'}).` });
      Object.assign(c, contact, { profile });
      toast('Applied to the client file'); window.dispatchEvent(new Event('crm-changed')); again();
    } }] });
}

async function showList(c, key) {
  const { SECTIONS } = await Q();
  const s = SECTIONS.find((x) => x.to === 'p.' + key), rows = (c.profile || {})[key] || [];
  modal({ title: s.title, wide: true, body: `<div style="overflow:auto"><table class="table" style="font-size:12.5px"><thead><tr>${s.fields.map((f) => `<th>${esc(f.label)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${s.fields.map((f) => `<td>${show(r[f.k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`, actions: [{ label: 'Close' }] });
}

async function showSection(c, key) {
  const { sectionByKey } = await Q();
  const s = sectionByKey(key);
  modal({ title: s.title, wide: true, body: `<table class="table" style="font-size:13px"><tbody>${s.fields.map((f) => `<tr><td style="width:55%">${esc(f.label)}</td><td>${show(getTo(c, f.to))}</td></tr>`).join('')}</tbody></table>`, actions: [{ label: 'Close' }] });
}
