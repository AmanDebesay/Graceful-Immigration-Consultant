// "What we know" tab on a client: one fact sheet built only from what was entered by hand or through AI Intake.
// Sections: applicant, contact & address, payer, status & history, family & people, services & agreements, application,
// money, deadlines & documents, and every note and logged activity (searchable, pinned first). Each section says what is
// still missing ("Ask the client") and has its own Edit window (where the owner also gets Fill with AI from documents).
import { db, state, can, esc, icon, fmtDate, fmtDateTime, staffName, modal, toast, fail } from '../core.js';

const ACT = { call: 'Call', meeting: 'Meeting', email: 'Email', note: 'Note', sms: 'Text', whatsapp: 'WhatsApp', task: 'Task' };
const CAT = { correspondence: 'Correspondence', decisions: 'IRCC decisions', documents: 'Client documents', forms: 'Forms & submissions', agreements: 'Agreements', representative: 'Representative & consent' };
const MARITAL = ['Single', 'Married', 'Common-law', 'Separated', 'Divorced', 'Widowed', 'Annulled marriage'];

export async function knownPanel(body, c, opts = {}) {
  const { billed = 0, owing = 0, trust = 0, money = (n) => n } = opts;
  const again = () => knownPanel(body, c, opts);
  const edit = can('crm.edit'), fin = can('finance.view');
  const q = (p) => p.then((r) => r.data || []).catch(() => []);
  const [{ loadJourney, servicesOf, SVC_TYPE }, cases, notes, acts, dls, docs, { AGR_TYPE, agrBadge }, file, payer] = await Promise.all([
    import('../journey.js'),
    q(db.from('cases').select('id, case_number, title, application_type, status, uci, ircc_file_number, visa_office, submitted_on, decision_on, next_action, next_action_on, description').eq('contact_id', c.id).order('created_at')),
    q(db.from('notes').select('*').eq('contact_id', c.id).order('created_at', { ascending: false })),
    q(db.from('activities').select('id, type, direction, subject, body, outcome, occurred_at, author_id').eq('contact_id', c.id).order('occurred_at', { ascending: false }).limit(500)),
    q(db.from('deadlines').select('title, due_on, owner, done').eq('contact_id', c.id).eq('done', false).order('due_on').limit(20)),
    can('documents.view') ? q(db.from('client_documents').select('category').eq('contact_id', c.id).limit(3000)) : [],
    import('./agreements.js'),
    db.from('client_files').select('aliases, interpreter_needed, interpreter_language, payer_contact_id, sponsor_contact_id, related').eq('contact_id', c.id).maybeSingle().then((r) => r.data || {}).catch(() => ({})),
    import('../fin.js').then((f) => f.payerFor(c.id)).catch(() => null)]);
  const jd = await loadJourney(c.id), svcs = servicesOf(jd), agr = [...(jd.agr || [])].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const sponsor = file.sponsor_contact_id ? (await db.from('contacts').select('id, full_name').eq('id', file.sponsor_contact_id).maybeSingle()).data : null;
  if (!body.isConnected) return;
  const pf = c.profile || {};

  // ── helpers ──
  const row = (label, v, warn) => `<div class="kn-kv"><span>${label}</span><b ${warn ? 'style="color:#B42318"' : ''}>${v}</b></div>`;
  const rows = (list) => list.filter(([, v]) => v != null && String(v).trim() !== '').map(([l, v, w]) => row(l, v, w)).join('');
  const ask = (list) => { const miss = list.filter(([, v]) => v == null || String(v).trim() === '').map(([l]) => l); return miss.length ? `<div class="kn-ask">${icon('alert')} <span><b>Ask the client:</b> ${miss.map(esc).join(' · ')}</span></div>` : ''; };
  const box = (id, ic, title, inner, editable = true) => `<div class="kn-box" id="${id}"><div class="kn-h"><h4>${icon(ic)} ${title}</h4>${editable && edit ? `<button class="btn btn-sm btn-ghost" data-ed="${id}">${icon('edit')} Edit</button>` : ''}</div>${inner}</div>`;
  const passDays = pf.passport_expiry ? Math.round((new Date(pf.passport_expiry) - Date.now()) / 864e5) : null;
  const addr = [c.address, c.city, c.province, c.postal_code, c.country].filter(Boolean).join(', ');

  const applicant = [['Full name', esc(c.full_name)], ['Other names used', esc(file.aliases || '')], ['Date of birth', c.date_of_birth ? fmtDate(c.date_of_birth) : ''], ['Gender', esc(pf.gender || '')],
    ['Place of birth', esc(pf.place_of_birth || '')], ['Citizenship', esc(c.citizenship || '')], ['Marital status', esc(pf.marital_status || '')], ['Passport no.', esc(pf.passport_number || '')],
    ['Passport expires', pf.passport_expiry ? `${fmtDate(pf.passport_expiry)}${passDays != null && passDays < 183 ? ` (${passDays < 0 ? 'expired' : `in ${passDays} days`})` : ''}` : '', passDays != null && passDays < 183],
    ['Language', esc(c.language || '')], ['Interpreter', file.interpreter_needed ? `Needed${file.interpreter_language ? ' · ' + esc(file.interpreter_language) : ''}` : ''], ['Status in Canada', esc(c.status_in_canada || '')]];
  const contactRows = [['Email', c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : ''], ['Phone', esc(c.phone || '')], ['Prefers', esc(c.contact_pref || '')], ['Address', esc(addr)]];
  const samePayer = file.payer_contact_id === c.id;
  const payerRows = payer ? [['Name', esc(payer.name)], ['Relationship', esc(pf.payer_relationship || payer.relationship || '')], ['Email', esc(payer.email || '')], ['Phone', esc(payer.phone || '')], ['Address', esc(payer.address || '')]] : [];
  const docCount = docs.reduce((m, d) => ((m[d.category] = (m[d.category] || 0) + 1), m), {});
  const people = String(pf.people || '').split('\n').map((x) => x.trim()).filter(Boolean);
  const feed = [...notes.map((n) => ({ at: n.created_at, kind: 'note', id: n.id, pinned: n.pinned, mine: n.author_id === state.profile.id, who: n.author_id, title: n.pinned ? '📌 Pinned note' : 'Note', text: n.body })),
    ...acts.map((a) => ({ at: a.occurred_at, kind: 'act', who: a.author_id, title: `${ACT[a.type] || a.type}${a.direction ? ' · ' + a.direction : ''}${a.outcome ? ' · ' + a.outcome : ''}`, text: [a.subject, a.body].filter(Boolean).join('\n') }))]
    .filter((x) => String(x.text || '').trim()).sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || new Date(b.at) - new Date(a.at));

  body.innerHTML = `<style>.kn{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px}.kn-h{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px}
      .kn h4{margin:0;color:var(--navy);display:flex;gap:6px;align-items:center;font-size:15px}.kn h4 svg{width:16px;height:16px;color:#B8861F}
      .kn-box{background:#fff;border:1px solid #E6DCC8;border-radius:12px;padding:12px 14px}.kn-kv{display:grid;grid-template-columns:140px 1fr;gap:6px;font-size:13px;padding:4px 0;border-bottom:1px dashed #EEE6D6}.kn-kv span{color:#667085}
      .kn-ask{display:flex;gap:6px;align-items:flex-start;margin-top:8px;font-size:12.5px;color:#93370D;background:#FFFAEB;border:1px solid #FEDF89;border-radius:8px;padding:6px 9px}.kn-ask svg{width:14px;height:14px;flex:0 0 14px;margin-top:2px}
      .kn-sub{margin:10px 0 4px;font-size:12px;font-weight:700;color:#667085;text-transform:uppercase;letter-spacing:.04em}.kn-feed .tl-body .text{white-space:pre-wrap}.kn-wide{grid-column:1/-1}@media (max-width:900px){.kn{grid-template-columns:1fr}}</style>
    <div class="kn">
      ${box('knApp', 'user', 'Applicant information', rows(applicant) + ask(applicant.filter(([l]) => !['Other names used', 'Interpreter'].includes(l))))}
      ${box('knCon', 'pin', 'Contact &amp; address', rows(contactRows) + ask(contactRows.filter(([l]) => l !== 'Prefers')))}
      ${box('knPay', 'wallet', 'Payer information', samePayer ? '<p style="margin:0">The client pays for themselves.</p>'
        : payer ? rows(payerRows) + ask(payerRows.filter(([l]) => l !== 'Address')) : `<div class="kn-ask">${icon('alert')} <span><b>Not recorded yet:</b> who pays? The client, or someone else (spouse, parent, employer)?</span></div>`)}
      ${box('knHis', 'history', 'Status &amp; history', rows([['Immigration history', esc(pf.history || '').replace(/\n/g, '<br>')], ['Refusals', esc(pf.refusals || '').replace(/\n/g, '<br>')]])
        + (pf.history || pf.refusals ? '' : ask([['Earlier applications, visas or refusals', '']])))}
      ${box('knFam', 'users', 'Family &amp; people', `${rows([['Spouse / partner', esc(pf.spouse || '')], ['Children', esc(pf.children ?? '')]])}${people.length ? people.map((x) => `<div class="kn-kv"><span>${esc(x.split(':')[0])}</span><b>${esc(x.includes(':') ? x.slice(x.indexOf(':') + 1).trim() : '')}</b></div>`).join('') : ''}
        ${sponsor ? row('Sponsor', `<a href="#/contacts/${sponsor.id}">${esc(sponsor.full_name)}</a>`) : ''}${(file.related || []).map((r) => row(esc(r.role), `<a href="#/contacts/${r.contact_id}">${esc(r.name)}</a>`)).join('')}
        ${people.length || pf.spouse || sponsor || (file.related || []).length ? '' : ask([['Spouse, children, sponsor, others on the application', '']])}`)}
      ${box('knSvc', 'layers', 'Services &amp; agreements', `${svcs.length ? svcs.map((s) => row(`Service ${s.n} · ${esc(SVC_TYPE[s.g.type] || s.g.type)}`, `${esc(s.g.number)} · ${fmtDate(s.start)} – ${s.end ? `${fmtDate(s.end.on)} <small class="dk-muted">(${esc(s.end.reason)})</small>` : `<span style="color:var(--green)">running</span>${s.g.end_date ? ` · ends ${fmtDate(s.g.end_date)}` : ''}`}`)).join('') : '<p class="dk-muted" style="margin:0">No signed retainer yet.</p>'}
        ${agr.length ? `<div class="kn-sub">Agreements</div>${agr.map((g) => row(esc(AGR_TYPE[g.type] || g.type), `<a href="#/agreements/${g.id}">${esc(g.number)}</a> ${agrBadge(g.status)} ${g.client_signed_at ? 'signed ' + fmtDate(g.client_signed_at) : ''}`)).join('')}` : ''}`, false)}
      ${box('knCase', 'briefcase', 'Application', cases.length ? cases.map((k) => `<div style="margin-bottom:10px"><a href="#/cases/${k.id}"><b>${esc(k.case_number)}</b></a> · ${esc(k.title || k.application_type || '')} · <b>${esc(String(k.status || '').replace(/_/g, ' '))}</b>
          ${rows([['UCI', esc(k.uci || '')], ['Application no.', esc(k.ircc_file_number || '')], ['Visa office', esc(k.visa_office || '')], ['Submitted', k.submitted_on ? fmtDate(k.submitted_on) : ''], ['Decision', k.decision_on ? fmtDate(k.decision_on) : ''], ['Next', esc(k.next_action ? `${k.next_action}${k.next_action_on ? ' · ' + fmtDate(k.next_action_on) : ''}` : '')]])}
          ${k.description ? `<div class="dk-muted" style="font-size:12.5px;margin-top:4px;white-space:pre-wrap">${esc(k.description)}</div>` : ''}</div>`).join('') : '<p class="dk-muted" style="margin:0">No case yet.</p>', false)}
      ${box('knMon', 'coins', fin ? 'Money, deadlines &amp; documents' : 'Deadlines &amp; documents', `${fin ? row('Total billed', money(billed)) + row('Balance owing', money(owing), owing > 0) + row('Held in the client account', money(trust)) : ''}
        <div class="kn-sub">Open deadlines</div>${dls.length ? dls.map((x) => row(fmtDate(x.due_on), `${esc(x.title)} <small class="dk-muted">(${x.owner === 'client' ? 'client acts' : x.owner === 'ircc' ? 'waiting for IRCC' : 'we act'})</small>`)).join('') : '<p class="dk-muted" style="margin:0">None.</p>'}
        ${can('documents.view') ? `<div class="kn-sub">Documents</div>${Object.keys(docCount).length ? Object.entries(docCount).map(([k, n]) => row(esc(CAT[k] || k), n)).join('') : '<p class="dk-muted" style="margin:0">None yet.</p>'}` : ''}`, false)}
      <div class="kn-box kn-wide" id="knQst"><div class="kn-h"><h4>${icon('clipboard')} Client questionnaire</h4>${edit ? `<button class="btn btn-sm btn-primary" data-qsend>${icon('send')} Send questionnaire</button>` : ''}</div><div id="knQstB"><p class="dk-muted" style="margin:0">Loading…</p></div></div>
      <div class="kn-box kn-wide"><div class="kn-h"><h4>${icon('note')} Notes &amp; history <small class="dk-muted" style="font-weight:400">${feed.length} entr${feed.length === 1 ? 'y' : 'ies'} · pinned first</small></h4></div>
        ${edit ? `<textarea class="input" id="knNote" rows="3" placeholder="Add what we know: facts, advice given, what the client told you…"></textarea>
          <div class="row" style="justify-content:space-between;margin:8px 0 12px"><label class="check" style="margin:0"><input type="checkbox" id="knPin"><span>Pin it to the top</span></label><button class="btn btn-primary btn-sm" id="knSave">Save note</button></div>` : ''}
        <input class="input" id="knQ" placeholder="Search the notes and history…" style="margin-bottom:10px">
        <div class="timeline kn-feed" id="knFeed"></div></div>
    </div>`;

  const $ = (s) => body.querySelector(s);
  // Read passport: fills the applicant's passport details from a photo of the passport page (read on this computer)
  if (edit) { const eb = $('#knApp [data-ed]'); eb?.insertAdjacentHTML('beforebegin', `<button class="btn btn-sm btn-ghost" id="knPass" style="margin-left:auto;margin-right:4px">${icon('idcard')} Read passport</button>`);
    $('#knPass')?.addEventListener('click', () => import('../passport.js').then((x) => x.readPassport(c, again)).catch(fail)); }
  import('../questionnaires.js').then(async ({ questionnaireBox }) => {
    const qb = await questionnaireBox(c, again); if (!body.isConnected) return;
    $('#knQstB').innerHTML = qb.html; qb.wire($('#knQst'));
  }).catch(() => { const x = $('#knQstB'); if (x) x.innerHTML = '<p class="dk-muted" style="margin:0">Could not load questionnaires.</p>'; });
  const draw = () => {
    const words = $('#knQ').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = feed.filter((x) => words.every((w) => `${x.title} ${x.text}`.toLowerCase().includes(w)));
    $('#knFeed').innerHTML = list.map((x) => `<div class="tl"><div class="tl-dot">${icon(x.kind === 'note' ? 'note' : 'pulse')}</div><div class="tl-body">
      <div class="meta">${esc(x.title)} · ${esc(staffName(x.who))} · ${fmtDateTime(x.at)}${x.kind === 'note' && (x.mine || state.profile.role === 'owner') ? ` · <a href="#" data-pin="${x.id}">${x.pinned ? 'Unpin' : 'Pin'}</a>` : ''}</div>
      <div class="text">${esc(x.text)}</div></div></div>`).join('') || `<div class="empty">${words.length ? 'Nothing matches.' : 'No notes yet.'}</div>`;
  };
  draw();
  $('#knQ').oninput = draw;
  $('#knFeed').onclick = async (e) => {
    const a = e.target.closest('[data-pin]'); if (!a) return; e.preventDefault();
    const n = feed.find((x) => x.id === a.dataset.pin);
    const { error } = await db.from('notes').update({ pinned: !n.pinned }).eq('id', n.id);
    if (error) return fail(error); again();
  };
  $('#knSave')?.addEventListener('click', async () => {
    const text = $('#knNote').value.trim(); if (!text) return;
    const { error } = await db.from('notes').insert({ contact_id: c.id, author_id: state.profile.id, body: text, pinned: $('#knPin').checked });
    if (error) return fail(error); toast('Saved to What we know'); again();
  });

  // ── Edit windows (one per section) ──
  const f = (id, label, v, type = 'text', ph = '') => `<div class="field"><label for="${id}">${label}</label><input class="input" id="${id}" type="${type}" value="${esc(v ?? '')}" placeholder="${esc(ph)}"></div>`;
  const ta = (id, label, v, ph = '') => `<div class="field"><label for="${id}">${label}</label><textarea class="input" id="${id}" rows="4" placeholder="${esc(ph)}">${esc(v ?? '')}</textarea></div>`;
  const sel = (id, label, v, opts) => `<div class="field"><label for="${id}">${label}</label><select class="input" id="${id}"><option value="">—</option>${opts.map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></div>`;
  const save = async (contactPatch, profilePatch, filePatch) => {
    const patch = { ...contactPatch };
    if (profilePatch) patch.profile = { ...(c.profile || {}), ...profilePatch };
    if (Object.keys(patch).length) {
      const { error } = await db.from('contacts').update(patch).eq('id', c.id);
      if (error) throw new Error(error.code === '23505' ? 'Another contact already uses this email.' : error.message);
      Object.assign(c, patch);
    }
    if (filePatch) await (await import('../practice.js')).saveFile(c.id, filePatch);
    toast('Saved'); window.dispatchEvent(new Event('crm-changed'));
  };
  const v = (m, id) => m.querySelector('#' + id).value.trim() || null;
  const EDIT = {
    knApp: () => modal({ title: 'Applicant information', wide: true,
      body: `<div class="row-2">${f('a_n', 'Full name (as on the passport)', c.full_name)}${f('a_al', 'Other names used', file.aliases)}</div>
        <div class="row-2">${f('a_dob', 'Date of birth', c.date_of_birth, 'date')}${sel('a_g', 'Gender', pf.gender, ['Female', 'Male', 'Another gender'])}</div>
        <div class="row-2">${f('a_pob', 'Place of birth (city, country)', pf.place_of_birth)}${f('a_ci', 'Citizenship', c.citizenship)}</div>
        <div class="row-2">${sel('a_ms', 'Marital status', pf.marital_status, MARITAL)}${f('a_st', 'Status in Canada', c.status_in_canada, 'text', 'e.g. Visitor, Work permit, Outside Canada')}</div>
        <div class="row-2">${f('a_pn', 'Passport no.', pf.passport_number)}${f('a_pe', 'Passport expiry date', pf.passport_expiry, 'date')}</div>
        <div class="row-2">${f('a_la', 'Language', c.language)}${f('a_il', 'Interpreter language (if needed)', file.interpreter_needed ? file.interpreter_language || '' : '')}</div>`,
      actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async (m) => {
        if (!v(m, 'a_n')) throw new Error('Enter the full name.');
        await save({ full_name: v(m, 'a_n'), date_of_birth: v(m, 'a_dob'), citizenship: v(m, 'a_ci'), status_in_canada: v(m, 'a_st'), language: v(m, 'a_la') },
          { gender: v(m, 'a_g'), place_of_birth: v(m, 'a_pob'), marital_status: v(m, 'a_ms'), passport_number: v(m, 'a_pn'), passport_expiry: v(m, 'a_pe') },
          { aliases: v(m, 'a_al'), interpreter_needed: !!v(m, 'a_il'), interpreter_language: v(m, 'a_il') });
      } }] }),
    knCon: () => modal({ title: 'Contact & address', wide: true,
      body: `<div class="row-2">${f('c_e', 'Email', c.email, 'email')}${f('c_p', 'Phone', c.phone, 'tel')}</div>
        ${sel('c_pr', 'Prefers to be contacted by', c.contact_pref, ['Phone', 'Email', 'WhatsApp', 'Text message'])}
        ${f('c_ad', 'Street address (start typing to search)', c.address)}
        <div class="row-2">${f('c_ci', 'City', c.city)}<div class="row-2" style="gap:8px">${f('c_pv', 'Province / state', c.province)}${f('c_pc', 'Postal code', c.postal_code)}</div></div>
        ${f('c_cn', 'Country', c.country)}
        <small class="dk-muted">Address search covers Canada first; tick “Search outside Canada” for other countries, or type the address by hand.</small>`,
      onOpen: (m) => import('../address.js').then(({ addressSearch }) => addressSearch(m.querySelector('#c_ad'), { city: m.querySelector('#c_ci'), province: m.querySelector('#c_pv'), postal: m.querySelector('#c_pc'), country: m.querySelector('#c_cn') })),
      actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async (m) => {
        await save({ email: v(m, 'c_e')?.toLowerCase() || null, phone: v(m, 'c_p'), contact_pref: v(m, 'c_pr'), address: v(m, 'c_ad'), city: v(m, 'c_ci'), province: v(m, 'c_pv'), postal_code: v(m, 'c_pc'), country: v(m, 'c_cn') });
      } }] }),
    knPay: async () => {
      const { data: people } = await db.from('contacts').select('id, full_name').neq('id', c.id).order('full_name').limit(2000);
      modal({ title: 'Payer information', wide: true,
        body: `<p class="dk-muted" style="margin-top:0">Who pays the fees. The client and the payer are kept separate; only the client gives instructions. Receipts go to the payer.</p>
          <label class="check"><input type="radio" name="pw" value="self" ${samePayer ? 'checked' : ''}><span>The client pays for themselves</span></label>
          <label class="check"><input type="radio" name="pw" value="pick" ${!samePayer && file.payer_contact_id ? 'checked' : ''}><span>Someone already in Contacts</span></label>
          <div class="field" id="pwPick" style="margin-left:24px"><select class="input" id="p_pick"><option value="">Choose…</option>${(people || []).map((x) => `<option value="${x.id}" ${x.id === file.payer_contact_id ? 'selected' : ''}>${esc(x.full_name)}</option>`).join('')}</select></div>
          <label class="check"><input type="radio" name="pw" value="new" ${!file.payer_contact_id ? 'checked' : ''}><span>A new person</span></label>
          <div id="pwNew" style="margin-left:24px"><div class="row-2">${f('p_n', 'Payer full name', '')}${f('p_r', 'Relationship to the client', pf.payer_relationship, 'text', 'e.g. Spouse, Brother, Employer')}</div>
            <div class="row-2">${f('p_e', 'Email', '', 'email')}${f('p_p', 'Phone', '', 'tel')}</div>
            ${f('p_ad', 'Street address (start typing to search)', '')}<div class="row-2">${f('p_ci', 'City', '')}<div class="row-2" style="gap:8px">${f('p_pv', 'Province / state', '')}${f('p_pc', 'Postal code', '')}</div></div>${f('p_cn', 'Country', '')}</div>
          <div class="field" id="pwRel" style="margin-left:24px">${f('p_r2', 'Relationship to the client', pf.payer_relationship)}</div>
          ${payer && !file.payer_contact_id ? `<small class="dk-muted">Now shown from the agreement: ${esc(payer.name)}. Saving here records the payer on the file as well.</small>` : ''}`,
        onOpen: (m) => {
          const tog = () => { const w = m.querySelector('[name=pw]:checked')?.value; m.querySelector('#pwPick').hidden = w !== 'pick'; m.querySelector('#pwNew').hidden = w !== 'new'; m.querySelector('#pwRel').hidden = w !== 'pick'; };
          m.querySelectorAll('[name=pw]').forEach((r) => (r.onchange = tog)); tog();
          import('../address.js').then(({ addressSearch }) => addressSearch(m.querySelector('#p_ad'), { city: m.querySelector('#p_ci'), province: m.querySelector('#p_pv'), postal: m.querySelector('#p_pc'), country: m.querySelector('#p_cn') }));
        },
        actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async (m) => {
          const w = m.querySelector('[name=pw]:checked')?.value;
          if (w === 'self') return save({}, { payer_relationship: null }, { payer_contact_id: c.id });
          if (w === 'pick') { if (!v(m, 'p_pick')) throw new Error('Choose the payer.'); return save({}, { payer_relationship: v(m, 'p_r2') }, { payer_contact_id: v(m, 'p_pick') }); }
          if (!v(m, 'p_n')) throw new Error('Enter the payer’s name.');
          const { data: np, error } = await db.from('contacts').insert({ full_name: v(m, 'p_n'), email: v(m, 'p_e')?.toLowerCase() || null, phone: v(m, 'p_p'), address: v(m, 'p_ad'), city: v(m, 'p_ci'),
            province: v(m, 'p_pv'), postal_code: v(m, 'p_pc'), country: v(m, 'p_cn'), source: 'other', created_by: state.profile.id }).select('id').single();
          if (error) throw new Error(error.code === '23505' ? 'A contact with this email already exists: choose them under “Someone already in Contacts”.' : error.message);
          await save({}, { payer_relationship: v(m, 'p_r') }, { payer_contact_id: np.id });
        } }] });
    },
    knHis: () => modal({ title: 'Status & history', wide: true,
      body: `${ta('h_h', 'Immigration history (earlier visas, permits, applications, travel to Canada)', pf.history, 'e.g. Visitor visa 2019 (approved); study permit refused 2022…')}
        ${ta('h_r', 'Refusals, removals or inadmissibility (any country)', pf.refusals, 'e.g. US visa refused 2018; none known')}`,
      actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async (m) => save({}, { history: v(m, 'h_h'), refusals: v(m, 'h_r') }) }] }),
    knFam: () => modal({ title: 'Family & people', wide: true,
      body: `${ta('fm_p', 'One person per line: Name: relationship, details', pf.people, 'Haben Tesfay: spouse, in Eritrea, not on the application\nSelam: daughter, 2015')}
        ${f('fm_x', 'Number of children', pf.children ?? '', 'number')}${f('fm_y', 'Spouse / partner name', pf.spouse || '')}
        <small class="dk-muted">The sponsor and joint clients are set on the File tab (they link to their own contact).</small>`,
      actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async (m) => save({}, { people: v(m, 'fm_p'), children: v(m, 'fm_x'), spouse: v(m, 'fm_y') }) }] }),
  };
  body.querySelectorAll('[data-ed]').forEach((b) => (b.onclick = () => Promise.resolve(EDIT[b.dataset.ed]?.()).catch(fail)));
}
