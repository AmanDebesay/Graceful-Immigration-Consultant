import { db, state, can, canDraftAgreements, esc, icon, STAGES, stageOptions, triageBadge, priorityBadge, staffName, staffOptions, fmtDate, fmtDateTime, timeAgo,
  modal, confirmBox, toast, fail, today, SERVICE_LABEL, initials, rpc, callFn, clientAvatar, placeMenu } from '../core.js';
import { money, invoiceBadge, markHeld, newInvoice, receivePayment, trustTxn } from '../fin.js';
import { logActivity, editDeal, editCase, dealBadge, caseBadge, ACT_LABEL, ACT_ICON, composeEmail } from '../crm.js';

// The client page opens on the file's stage cards; clicking a card opens the full page for that stage (kept while you
// stay on this client).
let openedFor = null;
export async function render(el, [id], { setTitle }) {
  const { data: c, error } = await db.from('contacts').select('*, companies(id, name)').eq('id', id).single();
  if (error) { el.innerHTML = '<div class="alert err">Contact not found.</div>'; return; }
  setTitle(`<span class="cx-title">${icon('maple')}<span>${esc(c.full_name)}</span></span>`, true);
  const edit = can('crm.edit'), fin = can('finance.view');
  let tab = new URLSearchParams(location.hash.split('?')[1] || '').get('tab') || sessionStorage.getItem('gi_contact_tab') || 'activity';
  const [{ data: openDeals }, money360] = await Promise.all([
    db.from('deals').select('value, stage').eq('contact_id', id),
    fin ? Promise.all([db.from('invoices').select('id, balance, status, total').eq('contact_id', id).then(async (r) => { await markHeld(r.data || []); return r; }), rpc('trust_balance', { p_contact: id }).catch(() => 0)]) : [null, null],
  ]);
  const [invs, trust] = money360 || [];
  const owing = (invs?.data || []).filter((i) => ['open', 'partial'].includes(i.status) && !i._held).reduce((s, i) => s + +i.balance, 0);
  const heldSum = (invs?.data || []).filter((i) => i._held).reduce((s, i) => s + +i.balance, 0);   // paid by card at booking, waiting in trust
  const billed = (invs?.data || []).filter((i) => i.status !== 'void' && i.status !== 'draft').reduce((s, i) => s + +i.total, 0);
  const openDealsSum = (openDeals || []).filter((d) => !['won', 'lost'].includes(d.stage)).reduce((s, d) => s + +d.value, 0);

  // In the order of the client's journey: overview | before the retainer | the case | keeping in touch (null = a divider)
  const TABS = [['activity', 'Activity', 'pulse'], ['known', 'What we<br>know', 'idcard'], ...(state.profile.role === 'owner' ? [['assess', 'Assess<br>case', 'sparkle']] : []), null,
    ...(can('intake.view') || can('pathway.view') ? [['assessments', 'Intake &<br>assessments', 'bars']] : []), ['agreements', 'Agreements', 'pen'], ...(fin ? [['billing', 'Billing', 'coins']] : []), ...(fin || can('billing.prepare') ? [['credit', 'Credit', 'wallet']] : []), null,
    ['cases', 'Cases', 'briefcase'], ['file', 'File', 'folder'], ['forms', 'Forms', 'note'], ...(can('documents.view') ? [['documents', 'Documents', 'file']] : []),
    ...(can('letters.view') ? [['letters', 'Letters', 'mail']] : []), ['deadlines', 'Deadlines<br>& IRCC', 'calendar'], null,
    ['emails', 'Emails', 'mail'], ['tasks', 'Tasks', 'checksq'], ['portal', 'Portal', 'monitor'], ['deals', 'Deals', 'handshake']];
  // Always shown; the rest appear when this client's service needs them or they have records, or under More
  const CORE = ['activity', 'known', 'assess', 'agreements', 'billing', 'credit', 'documents', 'emails'];
  const kv = (ic, k, v) => `<div class="cx-kv">${icon(ic)}<span>${k}</span><b>${v}</b></div>`;
  const tile = (ic, label, val, red) => `<div class="cx-tile">${icon(ic)}<div><small>${label}</small><b ${red ? 'style="color:var(--red)"' : ''}>${val}</b></div></div>`;
  el.innerHTML = `
    <div class="cx">
    <div class="cx-bar"><a class="cx-back" href="#/contacts">${icon('arrowL')} Contacts</a><span id="viewing"></span><div class="grow"></div>
      ${c.phone ? `<a class="cx-btn" href="tel:${esc(c.phone)}">${icon('phone')} Call</a>` : ''}
      ${c.email && edit ? `<button class="cx-btn" id="emailBtn">${icon('mail')} Email</button>` : ''}
      <a class="cx-btn" href="#/chat?contact=${c.id}">${icon('chat')} Team chat</a>
      ${edit ? `<button class="cx-btn" id="logAct">${icon('bars')} Log activity</button>` : ''}
      ${can('letters.edit') ? `<button class="cx-btn" id="genLetter">${icon('note')} Submission letter</button>` : ''}
      ${canDraftAgreements() ? `<button class="cx-btn gold" id="genAgr">${icon('file')} Generate agreement</button>` : ''}
      <div style="position:relative"><button class="cx-btn blue" id="moreNew">${icon('plus')} New ${icon('down')}</button></div>
      ${edit ? `<button class="cx-btn" id="editBtn">${icon('edit')} Edit</button>` : ''}
      ${state.profile.role === 'owner' && !c.file_of ? `<button class="cx-btn" id="joinBtn" title="Join a sponsor, payer, family member or duplicate record into this file">${icon('users')} Join file</button>` : ''}
      ${can('crm.delete') ? `<button class="cx-btn" id="delBtn" aria-label="Delete">${icon('trash')}</button>` : ''}
    </div>
    <div id="fsHome"></div><div id="fsLeft" hidden></div>
    <div id="fstages"></div>
    <div class="detail" id="cxDetail">
      <section class="cx-hero" aria-label="Client">${clientAvatar(c, 'cx-av')}
        <div class="cxh-id">${c.file_no ? `<button class="cxh-fno" id="fileNo" title="Our client file number. Click to copy">${icon('hash')} File ${esc(c.file_no)}</button>` : ''}<h2>${esc(c.full_name)}</h2>
          <small><span id="heroSvc"></span>${[(STAGES.find(([k]) => k === c.stage) || [, c.stage])[1], c.citizenship && esc(c.citizenship), c.job_title && esc(c.job_title), c.companies && `<a href="#/companies/${c.companies.id}">${esc(c.companies.name)}</a>`, 'client since ' + fmtDate(c.created_at)].filter(Boolean).join(' · ')}</small>
          <div class="cx-pills">${c.priority ? triageBadge(c.priority) : ''}${c.last_activity_at ? `<span class="cx-pill">${icon('clock')} Last contact ${timeAgo(c.last_activity_at)}</span>` : ''}</div></div>
        <div class="cxh-dl" id="heroDl"></div>
        <div class="cxh-act">${c.email && edit ? `<button class="cxh-b gold" data-hero="email">${icon('mail')} Email</button>` : ''}${c.phone ? `<a class="cxh-b" href="tel:${esc(c.phone)}">${icon('phone')} Call</a>` : ''}${edit ? `<button class="cxh-b" data-hero="note">${icon('note')} Add note</button>` : ''}</div>
      </section>
      <div class="grid" style="gap:16px">
        <div class="cx-prof">
          <div class="cx-body">
            <div class="cx-field">${icon('briefcase')}<div class="field"><label>Service</label><button type="button" class="input" id="svcBtn" style="text-align:left;cursor:pointer;display:flex;justify-content:space-between;align-items:center" ${edit ? '' : 'disabled'} title="What we do for this client (sets the steps in Client journey)"><span id="svcLbl">…</span>${icon('down')}</button></div></div>
            <div class="cx-field">${icon('idcard')}<div class="field"><label>Status</label><select class="input" id="stage" ${edit ? '' : 'disabled'}>
              ${stageOptions(c.stage)}</select></div></div>
            <div class="cx-field">${icon('user')}<div class="field"><label>Owner</label><select class="input" id="assign" ${edit ? '' : 'disabled'}>${staffOptions(c.assigned_to)}</select></div></div>
            ${kv('mail', 'Email', c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : '—')}${kv('phone', 'Phone', esc(c.phone || '—'))}<div id="cxPayer"></div>
            <a href="#" id="allDetails" style="display:block;margin-top:10px;font-size:13px;font-weight:600">${icon('idcard')} All details in What we know →</a>
          </div></div>
        ${fin ? `<section class="cxm" aria-label="Money"><div class="cxm-h"><h3>Money</h3><a href="#" data-hero="billing">Billing →</a></div>
          <div class="cxm-g"><div><small>Billed</small><b>${money(billed)}</b></div><div class="ok"><small>Received</small><b>${money(Math.max(0, billed - owing))}</b></div>
            <div class="${owing > 0 ? 'bad' : ''}"><small>Owing</small><b>${money(owing)}</b></div><div class="tr"><small>In trust</small><b>${money(trust)}</b></div></div>
          ${heldSum > 0 ? `<span class="cxm-n" style="color:#8A6414">${icon('lock')} ${money(heldSum)} paid by card at booking, held in trust until the consultation is held: not owing</span>` : ''}
          ${billed > 0 ? `<div class="cxm-bar"><i style="width:${Math.round(Math.max(0, billed - owing) / billed * 100)}%"></i></div><span class="cxm-n">${Math.round(Math.max(0, billed - owing) / billed * 100)}% of what was billed is received</span>` : '<span class="cxm-n">Nothing billed yet</span>'}
          ${openDealsSum ? `<span class="cxm-n">${icon('handshake')} Open deals ${money(openDealsSum)}</span>` : ''}</section>`
          : `<div class="cx-money">${tile('handshake', 'Open deals', money(openDealsSum))}</div>`}
        <div id="caseNotes"></div>
      </div>
      <div class="cx-main">
        ${c.file_of ? `<div class="alert info" id="partOf" style="margin-bottom:10px">${icon('users')} This person is part of another client’s file. <a href="#/contacts/${c.file_of}">Open the main file →</a></div>` : ''}
        <div id="glance"></div>
        <div id="journey"></div>
        <div class="cx-tabs" id="tabs">${TABS.filter(Boolean).map((t) => `<button data-k="${t[0]}" ${CORE.includes(t[0]) ? '' : 'class="opt" hidden'}>${icon(t[2])}<span>${t[1]}</span></button>`).join('')}
          <button data-more class="cx-moreb" title="Show every tab">${icon('down')}<span>More</span></button></div>
        <div class="card-b" id="tabBody"></div>
      </div>
    </div></div>`;

  // Who else has this file open right now
  import('../presence.js').then(({ viewersOf, onPresence }) => {
    const host = el.querySelector('#viewing'); if (!host) return;
    const show = () => { if (!host.isConnected) return off(); const ids = viewersOf(location.hash.split('?')[0]);
      host.innerHTML = ids.length ? `<span class="viewing">${icon('eye')} Also here now: <b>${ids.map((i) => esc(staffName(i))).join(', ')}</b></span>` : ''; };
    const off = onPresence(show); show();
  }).catch(() => {});
  // Header actions
  // Flagged person? Show it at the top of their page.
  import('../flags.js').then(async ({ loadFlags, matchFlags, flagBanner }) => {
    const hits = matchFlags(await loadFlags(), { name: c.full_name, phone: c.phone, email: c.email });
    if (hits.length && el.isConnected) el.insertAdjacentHTML('afterbegin', flagBanner(hits));
  }).catch(() => {});
  el.querySelector('#genLetter')?.addEventListener('click', async () => (await import('./letters.js')).newLetter({ contactId: id }));
  el.querySelector('#logAct')?.addEventListener('click', () => logActivity({ contactId: id, companyId: c.company_id }));
  el.querySelector('#emailBtn')?.addEventListener('click', () => composeEmail({ contact: c }));
  el.querySelector('#genAgr')?.addEventListener('click', async () => (await import('./agreements.js')).newAgreement({ contactId: id }));
  el.querySelector('#moreNew').onclick = (e) => {
    e.stopPropagation();
    const old = document.querySelector('.dropdown'); if (old) return old.remove();
    const d = document.createElement('div'); d.className = 'dropdown';
    const items = [[can('crm.edit'), 'deal', 'trend', 'Deal'], [can('crm.edit'), 'case', 'briefcase', 'Case'], [canDraftAgreements(), 'agr', 'file', 'Agreement'], [can('finance.manage'), 'inv', 'file', 'Invoice'],
      [can('finance.manage'), 'pay', 'check', 'Payment received'], [can('finance.manage'), 'trust', 'lock', 'Retainer into trust'], [can('finance.manage'), 'quote', 'dollar', 'Quote'], [can('crm.edit'), 'corr', 'mail', 'IRCC letter / correspondence'], [can('crm.edit'), 'dl', 'clock', 'Deadline'], [can('esign.send'), 'esign', 'pen', 'Send a PDF for signature'], [true, 'task', 'checksq', 'Task']].filter((x) => x[0]);
    d.innerHTML = items.map(([, k, ic, l]) => `<button data-n="${k}">${icon(ic)} ${l}</button>`).join('');
    placeMenu(d, e.currentTarget, { align: 'left' });
    d.onclick = (ev) => {
      const k = ev.target.closest('[data-n]')?.dataset.n; d.remove();
      ({ agr: async () => (await import('./agreements.js')).newAgreement({ contactId: id }), deal: () => editDeal({}, { contactId: id }), case: () => editCase({}, { contactId: id }), inv: () => newInvoice(id), pay: () => receivePayment(id),
        trust: () => trustTxn('deposit', id), task: () => addTask(), esign: async () => (await import('./esign.js')).newEnvelope({ contactId: id }),
        quote: async () => (await import('../practice.js')).quoteEditor({ contactId: id }).then(() => tab === 'billing' && showTab()),
        corr: async () => { const f = await import('./file.js'); const { data: ks } = await db.from('cases').select('id, case_number, title').eq('contact_id', id); f.logCorrespondence({ contact: c, cases: ks || [], done: () => tab === 'deadlines' && showTab() }); },
        dl: async () => { const f = await import('./file.js'); const { data: ks } = await db.from('cases').select('id, case_number, title').eq('contact_id', id); f.deadlineModal({ contactId: id, cases: ks || [], done: () => tab === 'deadlines' && showTab() }); } })[k]?.();
    };
    setTimeout(() => document.addEventListener('click', () => d.remove(), { once: true }));
  };
  // Service type comes from Client journey (chosen, or guessed from the agreements and cases)
  el.querySelector('#journey').addEventListener('journey-plan', (e) => {
    const { label, guessed } = e.detail || {};
    const l = el.querySelector('#svcLbl'); if (l) l.innerHTML = `${esc(label)}${guessed ? ' <small class="dk-muted">(guessed, click to set)</small>' : ''}`;
    const h = el.querySelector('#heroSvc'); if (h) h.textContent = label ? `${label} · ` : '';
  });
  el.querySelector('#svcBtn')?.addEventListener('click', () => el.querySelector('#journey [data-plan]')?.click());
  el.querySelector('#stage').onchange = async (e) => {
    // Closing or reopening a file is a big step: ask first, and put the old status back if the answer is no.
    const to = e.target.value, from = c.stage, ENDED = ['completed', 'abandoned', 'closed_lost'];
    const ask = to === 'completed' ? ['Mark the service completed?', `${c.full_name}’s file moves to the Service completed section of Contacts and stops showing as an active client. You can move it back at any time.`, 'Yes, service completed']
      : to === 'closed_lost' ? ['Mark as lost?', `${c.full_name} never became a client. The file moves to the Lost section of Contacts and stops counting as an open lead. You can move it back at any time.`, 'Yes, mark as lost']
      : ENDED.includes(from) && !ENDED.includes(to) ? ['Reopen this file?', `${c.full_name}’s file was ${from === 'completed' ? 'service completed' : from === 'abandoned' ? 'abandoned' : 'lost'}. It will show as ${(STAGES.find(([k]) => k === to) || [, to])[1]} again.`, 'Yes, reopen'] : null;
    if (ask && !(await confirmBox(ask[0], ask[1], ask[2], to === 'closed_lost'))) { e.target.value = from; return; }
    if (to !== 'abandoned') c.stage = to;
    if (to === 'completed') {
      await update({ stage: 'completed' }, 'Service completed');
      c.stage = 'completed';
      if (fin && Number(trust) > 0) modal({ title: 'Money still in trust', body: `<p style="margin-top:0">This client still has <b>${money(trust)}</b> in trust. Now that the service is completed, move the earned fees out of trust to pay the invoice (Billing → Receive payment → Transfer from client's trust funds), or refund any unearned amount (Trust → Refund from trust).</p>`,
        actions: [{ label: 'Later' }, { label: 'Open Billing', cls: 'btn-primary', onClick: () => { el.querySelector('[data-k="billing"]')?.click(); } }] });
      return;
    }
    if (e.target.value !== 'abandoned') return update({ stage: e.target.value }, 'Status updated');
    const sel = e.target, before = c.stage; let saved = false;
    const REASONS = ['Stopped replying to us', 'Did not pay the fees', 'Did not send the documents', 'Chose another representative', 'Decided not to go ahead', 'Other'];
    const { el: m } = modal({ title: 'Abandoned by client', body: `<p class="dk-muted" style="margin-top:0">The file moves to the <b>Abandoned</b> section of Contacts and stops counting as an open lead. It stays on file and can be moved back at any time.</p>
        <div class="row-2"><div class="field"><label>Since</label><input class="input" type="date" id="abD" value="${new Date().toLocaleDateString('en-CA')}"></div>
          <div class="field"><label>Reason</label><select class="input" id="abR">${REASONS.map((r) => `<option>${r}</option>`).join('')}</select></div></div>
        <div class="field"><label>Note <span class="dk-muted">(optional: last contact, what was outstanding, any money in trust)</span></label><textarea class="input" id="abN" rows="3"></textarea></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Mark as abandoned', cls: 'btn-primary', onClick: async (mm) => {
        const on = mm.querySelector('#abD').value, why = mm.querySelector('#abR').value, note = mm.querySelector('#abN').value.trim();
        const { error: er } = await db.from('contacts').update({ stage: 'abandoned' }).eq('id', id);
        if (er) throw er;
        await db.from('notes').insert({ contact_id: id, author_id: state.profile.id, pinned: true, body: `Abandoned by client${on ? ` since ${on}` : ''}: ${why}.${note ? ` ${note}` : ''}` });
        saved = true; c.stage = 'abandoned'; toast('Marked as abandoned by client'); window.dispatchEvent(new Event('refresh-counts'));
      } }] });
    // closed without saving: put the stage back
    new MutationObserver((_, o) => { if (!m.isConnected) { o.disconnect(); if (!saved) sel.value = before; } }).observe(document.body, { childList: true });
  };
  el.querySelector('#assign').onchange = (e) => update({ assigned_to: e.target.value || null }, 'Owner saved');
  async function update(patch, msg) {
    const { error: er } = await db.from('contacts').update(patch).eq('id', id);
    if (er) return fail(er);
    toast(msg); window.dispatchEvent(new Event('refresh-counts'));
  }
  el.querySelector('#joinBtn')?.addEventListener('click', async () => {
    const { data: people } = await db.from('contacts').select('id, full_name, email, phone, stage, file_of').neq('id', id).is('file_of', null).order('full_name').limit(3000);
    const digits = (x) => String(x || '').replace(/\D/g, '').slice(-9), last = (x) => String(x || '').trim().split(/\s+/).slice(1).map((w) => w.toLowerCase());
    const myLast = last(c.full_name);
    const score = (p) => (c.phone && digits(p.phone) && digits(p.phone) === digits(c.phone) ? 3 : 0) + (c.email && p.email && p.email.toLowerCase() === c.email.toLowerCase() ? 3 : 0) + (last(p.full_name).some((w) => w.length > 2 && myLast.includes(w)) ? 1 : 0);
    const sugg = (people || []).filter((p) => score(p) > 0).sort((a, b) => score(b) - score(a)).slice(0, 6);
    modal({ title: `Join into ${c.full_name}’s file`, wide: true,
      body: `<p class="dk-muted" style="margin-top:0">Everything recorded under the other person (agreements, invoices, payments, trust, notes, calls, emails, documents, cases, deadlines, assessments) moves to <b>${esc(c.full_name)}</b>’s file. The person stays on this file (in Family &amp; people, and as Sponsor or Payer if you choose), so receipts and emails can still go to them, but they no longer show as a separate client. This can’t be split again automatically.</p>
        ${sugg.length ? `<div class="field"><label>Likely the same family (same phone, email or last name)</label><div class="row" style="gap:6px;flex-wrap:wrap">${sugg.map((p) => `<button type="button" class="btn btn-sm" data-pick="${p.id}">${esc(p.full_name)}${p.phone ? ` · ${esc(p.phone)}` : ''}</button>`).join('')}</div></div>` : ''}
        <div class="field"><label>Person to join into this file</label><select class="input" id="jo"><option value="">Choose…</option>${(people || []).map((p) => `<option value="${p.id}">${esc(p.full_name)}${p.email ? ` (${esc(p.email)})` : p.phone ? ` (${esc(p.phone)})` : ''}</option>`).join('')}</select></div>
        <div class="field"><label>They are</label><select class="input" id="jr"><option value="sponsor">The sponsor</option><option value="payer">The payer (pays for this file)</option><option value="family">A family member on the application</option><option value="duplicate">The same person (a duplicate record)</option><option value="other">Someone else on the file</option></select></div>
        <div id="jpv"></div>`,
      onOpen: (m) => {
        const pv = async () => {
          const oid = m.querySelector('#jo').value, box = m.querySelector('#jpv');
          if (!oid) { box.innerHTML = ''; return; }
          box.innerHTML = '<div class="dk-muted">Counting…</div>';
          const T = [['agreements', 'agreements'], ['invoices', 'invoices'], ['payments', 'payments'], ['trust_transactions', 'trust entries'], ['notes', 'notes'], ['activities', 'calls, emails and activity'], ['client_documents', 'documents'], ['cases', 'cases'], ['deadlines', 'deadlines']];
          const counts = await Promise.all(T.map(([t]) => db.from(t).select('id', { count: 'exact', head: true }).eq('contact_id', oid).then((r) => r.count || 0).catch(() => 0)));
          const parts = T.map(([, l], i) => (counts[i] ? `${counts[i]} ${l}` : '')).filter(Boolean);
          box.innerHTML = `<div class="alert info">Will move: ${parts.join(', ') || 'no records (only the person is joined)'}.</div>`;
        };
        m.querySelector('#jo').onchange = pv;
        m.querySelectorAll('[data-pick]').forEach((b) => (b.onclick = () => { m.querySelector('#jo').value = b.dataset.pick; pv(); }));
      },
      actions: [{ label: 'Cancel' }, { label: 'Join into this file', cls: 'btn-primary', onClick: async (m) => {
        const oid = m.querySelector('#jo').value, role = m.querySelector('#jr').value;
        if (!oid) throw new Error('Choose the person to join.');
        const other = people.find((p) => p.id === oid);
        if (!(await confirmBox('Join these files?', `${other.full_name}’s records move to ${c.full_name}’s file. This can’t be split again automatically.`, 'Join'))) return false;
        await rpc('join_contact_into', { p_main: id, p_other: oid, p_role: role });
        toast(`${other.full_name} joined into this file`); window.dispatchEvent(new Event('crm-changed'));
      } }] });
  });
  el.querySelector('#editBtn')?.addEventListener('click', async () => {
    const { data: companies } = await db.from('companies').select('id, name').order('name');
    modal({
      title: 'Edit contact', wide: true,
      onOpen: (m) => import('../address.js').then(({ addressSearch }) => addressSearch(m.querySelector('#ad'), { city: m.querySelector('#ci2'), province: m.querySelector('#pv'), postal: m.querySelector('#pc'), country: m.querySelector('#cn') })),
      body: `<div class="row-2"><div class="field"><label>Full name</label><input class="input" id="n" value="${esc(c.full_name)}"></div>
        <div class="field"><label>Date of birth</label><input class="input" type="date" id="dob" value="${c.date_of_birth || ''}"></div></div>
        <div class="row-2"><div class="field"><label>Email</label><input class="input" id="e" value="${esc(c.email || '')}"></div>
        <div class="field"><label>Phone</label><input class="input" id="p" value="${esc(c.phone || '')}"></div></div>
        <div class="row-2"><div class="field"><label>Company</label><select class="input" id="co"><option value="">None</option>${(companies || []).map((x) => `<option value="${x.id}" ${x.id === c.company_id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
        <div class="field"><label>Job title</label><input class="input" id="jt" value="${esc(c.job_title || '')}"></div></div>
        <div class="field"><label>Street address</label><input class="input" id="ad" value="${esc(c.address || '')}"></div>
        <div class="row-2"><div class="field"><label>City</label><input class="input" id="ci2" value="${esc(c.city || '')}"></div>
        <div class="row-2" style="gap:8px"><div class="field"><label>Province</label><input class="input" id="pv" value="${esc(c.province || '')}"></div><div class="field"><label>Postal code</label><input class="input" id="pc" value="${esc(c.postal_code || '')}"></div></div></div>
        <div class="row-2"><div class="field"><label>Country</label><input class="input" id="cn" value="${esc(c.country || '')}"></div>
        <div class="field"><label>Citizenship</label><input class="input" id="ci" value="${esc(c.citizenship || '')}"></div></div>
        <div class="row-2"><div class="field"><label>Language</label><input class="input" id="la" value="${esc(c.language || '')}"></div>
        <div class="field"><label>Priority</label><select class="input" id="pr"><option value="">None</option>${['RED', 'AMBER', 'GREEN'].map((l) => `<option ${l === c.priority ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async (m) => {
        const v = (s) => m.querySelector(s).value.trim() || null;
        const { error: er } = await db.from('contacts').update({ full_name: v('#n') || c.full_name, email: v('#e')?.toLowerCase() || null, phone: v('#p'),
          company_id: v('#co'), job_title: v('#jt'), date_of_birth: v('#dob'), address: v('#ad'), city: v('#ci2'), province: v('#pv'), postal_code: v('#pc'),
          country: v('#cn'), citizenship: v('#ci'), language: v('#la'), priority: v('#pr') }).eq('id', id);
        if (er) throw new Error(er.code === '23505' ? 'Another contact already uses this email.' : er.message);
        toast('Contact saved'); render(el, [id], { setTitle });
      } }],
    });
  });
  el.querySelector('#delBtn')?.addEventListener('click', async () => {
    // Say exactly what is in the way: sent/signed agreements and anything in the books must be kept; draft agreements go with the contact.
    const n = async (t) => (await db.from(t).select('id', { count: 'exact', head: true }).eq('contact_id', id)).count || 0;
    const [{ data: agr }, inv, pay, tr, docs, { count: paFinal }] = await Promise.all([db.from('agreements').select('id, number, status').eq('contact_id', id),
      n('invoices'), n('payments'), n('trust_transactions'), n('client_documents'),
      db.from('pathway_assessments').select('id', { count: 'exact', head: true }).eq('contact_id', id).eq('status', 'final')]);
    const kept = (agr || []).filter((a) => a.status !== 'draft'), drafts = (agr || []).filter((a) => a.status === 'draft');
    const blocks = [kept.length && `${kept.length} sent or signed agreement${kept.length > 1 ? 's' : ''} (${kept.map((a) => a.number).join(', ')}), which must be kept in the client file (void instead)`,
      paFinal && `${paFinal} final pathway assessment${paFinal > 1 ? 's' : ''}, which must be kept in the client file (reopen it first if it was a test)`,
      inv && `${inv} invoice${inv > 1 ? 's' : ''}`, pay && `${pay} payment${pay > 1 ? 's' : ''}`, tr && `${tr} trust transaction${tr > 1 ? 's' : ''}`].filter(Boolean);
    if (blocks.length) return fail(new Error(`${c.full_name} can't be deleted because they have ${blocks.join(', ')}.`));
    const extra = [drafts.length && `${drafts.length} draft agreement${drafts.length > 1 ? 's' : ''}`, docs && `${docs} document record${docs > 1 ? 's' : ''} (the files stay in OneDrive)`].filter(Boolean);
    if (!(await confirmBox('Delete contact', `Delete ${c.full_name} and their notes, activities, deals, cases, checklists and assessments${extra.length ? `, plus ${extra.join(' and ')}` : ''}? This can't be undone.`, 'Delete', true))) return;
    if (drafts.length) { const { error: de } = await db.from('agreements').delete().in('id', drafts.map((a) => a.id)); if (de) return fail(de); }
    const { error: er } = await db.from('contacts').delete().eq('id', id);
    if (er) return fail(new Error(/foreign key/i.test(er.message) ? `${c.full_name} is still linked to records that must be kept, so they can't be deleted.` : er.message));
    toast('Contact deleted'); location.hash = '#/contacts';
  });

  const tabs = el.querySelector('#tabs'), body = el.querySelector('#tabBody');
  const documentsTab = async () => (await import('../files.js')).documentsPanel(body, { contactId: c.id });
  if (!tabs.querySelector(`[data-k="${tab}"]`)) tab = 'activity';
  const needed = new Set(CORE);
  const fitTabs = (all) => tabs.querySelectorAll('button.opt').forEach((b) => (b.hidden = !(all || needed.has(b.dataset.k) || b.dataset.k === tab)));
  fitTabs(false);
  tabs.onclick = (e) => {
    if (e.target.closest('[data-more]')) { const m = tabs.querySelector('[data-more]'), open = !m.classList.contains('on'); m.classList.toggle('on', open); m.querySelector('span').textContent = open ? 'Less' : 'More'; return fitTabs(open); }
    const b = e.target.closest('[data-k]'); if (b) { tab = b.dataset.k; sessionStorage.setItem('gi_contact_tab', tab); showTab(); }
  };
  el.querySelector('#allDetails')?.addEventListener('click', (e) => { e.preventDefault(); tab = 'known'; sessionStorage.setItem('gi_contact_tab', tab); fitTabs(tabs.querySelector('[data-more]').classList.contains('on')); showTab(); });
  el.querySelector('#fileNo')?.addEventListener('click', async () => { try { await navigator.clipboard.writeText(c.file_no); toast(`Copied ${c.file_no}`); } catch { toast(c.file_no); } });
  el.querySelector('#cxDetail').addEventListener('click', (e) => {
    const k = e.target.closest('[data-hero]')?.dataset.hero; if (!k) return;
    e.preventDefault();
    if (k === 'email') composeEmail({ contact: c });
    if (k === 'note') { const t = el.querySelector('#cnText'); if (t) { t.scrollIntoView({ behavior: 'smooth', block: 'center' }); t.focus({ preventScroll: true }); } }
    if (k === 'billing' && tabs.querySelector('[data-k="billing"]')) { tab = 'billing'; sessionStorage.setItem('gi_contact_tab', tab); fitTabs(tabs.querySelector('[data-more]').classList.contains('on')); showTab(); tabs.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
  });
  // Deadline flag in the header: the nearest open deadline on this file, and a button to add one
  import('../deadline-flag.js').then((m) => m.heroFlag(el.querySelector('#heroDl'), c, { edit: can('crm.edit'), openTab: (stay) => {
    if (stay && tab !== 'deadlines') return;
    tab = 'deadlines'; sessionStorage.setItem('gi_contact_tab', tab); fitTabs(tabs.querySelector('[data-more]').classList.contains('on')); showTab();
    if (!stay) tabs.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } })).catch(() => {});
  const rerender = () => render(el, [id], { setTitle });
  window.addEventListener('crm-changed', rerender, { once: true });
  window.addEventListener('books-changed', rerender, { once: true });
  import('../link-payment.js').then((x) => x.payerSponsorBox(el.querySelector('#cxPayer'), c, edit)).catch(() => {});
  import('../case-notes.js').then((x) => x.caseNotes(el.querySelector('#caseNotes'), c)).catch(() => {});
  import('../file-glance.js').then((x) => x.fileGlance(el.querySelector('#glance'), c, { billed, owing, trust })).catch(() => {});
  showTab();
  // The client's journey above the tabs: click a step to open its tab.
  import('../journey.js').then(({ journeyBar }) => journeyBar(el.querySelector('#journey'), c, {
    onTabs: (set) => { set.forEach((k) => needed.add(k)); fitTabs(tabs.querySelector('[data-more]').classList.contains('on')); },
    openTab: (k) => { if (!tabs.querySelector(`[data-k="${k}"]`)) return; tab = k; sessionStorage.setItem('gi_contact_tab', tab); fitTabs(false); showTab(); tabs.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } })).catch((e) => console.warn('journey', e));

  // ── File stages: one file divided into Stage 1, 2, … by dates ──
  let stages = [], view = sessionStorage.getItem(`gi_stage_${id}`), money3 = { iv: [], tr: [] }, smap = new Map();
  const day = (d) => (d ? String(d).length === 10 ? d : new Date(d).toLocaleDateString('en-CA') : '');
  const addDay = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toLocaleDateString('en-CA'); };
  const win = () => { const st = stages.find((x) => String(x.number) === view); return st ? { from: st.number === 1 ? '' : st.started_on, to: st.closed_on || '' } : null; };
  const inWin = (d) => { const w = win(); if (!w) return true; const x = day(d); return (!w.from || x >= w.from) && (!w.to || x <= w.to); };
  // the stage a money record belongs to: the one the RCIC chose (Sort money into stages), else the one its date falls in
  const stageByDate = (d) => { const x = day(d); const st = stages.find((s2) => (s2.number === 1 || x >= s2.started_on) && (!s2.closed_on || x <= s2.closed_on)); return st ? st.number : (stages[stages.length - 1]?.number || 1); };
  const stageOfM = (kind, row, d) => smap.get(`${kind}:${row.id}`) || stageByDate(d);
  const inStageM = (kind, row, d) => (!stages.length || view === 'all' || !stages.some((x) => String(x.number) === view) ? true : stageOfM(kind, row, d) === +view);
  const stageNote = () => '';
  const stageNoteOld = () => { const w = win(); const st = stages.find((x) => String(x.number) === view); if (!w) return '';
    const what = st.closed_on ? `This stage is <b>closed</b>: this is its record.` : st.number > 1 ? `A <b>new stage</b>: the client’s basic information (What we know) carries over; agreements, billing, cases and activity start fresh.` : '';
    return `<div class="alert info" style="margin-bottom:10px">${icon('layers')} <b>Stage ${st.number}${st.name ? `: ${esc(st.name)}` : ''}</b> (${w.from ? fmtDate(w.from) : 'from the start'} – ${w.to ? fmtDate(w.to) : 'now'}). ${what} <a href="#" data-allst>See the whole file</a></div>`; };
  async function drawStages() {
    const box = el.querySelector('#fstages'); if (!box) return;
    const [{ data }, iv, tr, sm, ag] = await Promise.all([db.from('file_stages').select('*').eq('contact_id', id).order('number'),
      fin ? db.from('invoices').select('id, number, issue_date, total, amount_paid, balance, status').eq('contact_id', id) : { data: [] },
      fin ? db.from('trust_transactions').select('id, txn_date, type, amount, memo').eq('contact_id', id) : { data: [] },
      fin ? db.from('stage_money').select('kind, row_id, stage_no').eq('contact_id', id) : { data: [] },
      db.from('agreements').select('id, number, type, status, created_at').eq('contact_id', id).neq('status', 'void').order('created_at')]);
    stages = data || []; money3 = { iv: iv.data || [], tr: tr.data || [], ag: ag.data || [] };
    smap = new Map((sm.data || []).map((x) => [`${x.kind}:${x.row_id}`, x.stage_no]));
    const first = view === null;
    if (view === null || !stages.some((x) => String(x.number) === view)) view = stages.length ? String(stages[stages.length - 1].number) : 'all';
    if (first && stages.length) showTab();
    const curSt = stages[stages.length - 1];
    // each stage as its own card: dates, open or closed, and its money
    const sums = (st) => {
      const live = money3.iv.filter((i) => stageOfM('invoice', i, i.issue_date) === st.number && i.status !== 'void' && i.status !== 'draft');
      return { billed: live.reduce((a, i) => a + +i.total, 0), paid: live.reduce((a, i) => a + +(i.amount_paid || 0), 0),
        trust: money3.tr.filter((t) => stageOfM('trust', t, t.txn_date) === st.number).reduce((a, t) => a + (t.type === 'deposit' ? +t.amount : -t.amount), 0) };
    };
    // The stage header: which stage of the file you are in, its status, dates and money, a switcher and the actions.
    const cur = stages.find((x) => String(x.number) === view), whole = !cur;
    const col = cur ? ST_COL[(cur.number - 1) % ST_COL.length] : '#0B2A5C', st = cur ? stStatus(cur) : 'open';
    const live = money3.iv.filter((v) => v.status !== 'void' && v.status !== 'draft');
    const m3 = cur ? sums(cur) : { billed: live.reduce((a, v) => a + +v.total, 0), paid: live.reduce((a, v) => a + +(v.amount_paid || 0), 0), trust: money3.tr.reduce((a, t) => a + (t.type === 'deposit' ? +t.amount : -t.amount), 0) };
    const from = cur ? cur.started_on : day(c.created_at), to = cur ? cur.closed_on : null;
    box.innerHTML = `<div class="sh" style="--sc:${col}">
      <div class="sh-top">
        <button class="sh-back" data-home>${icon('arrowL')} All stages</button>
        ${stages.length ? `<div class="sh-sw">${stages.map((x) => `<button data-st="${x.number}" class="${view === String(x.number) ? 'on' : ''}" style="--c:${ST_COL[(x.number - 1) % ST_COL.length]}"><i></i>Stage ${x.number}</button>`).join('')}${stages.length > 1 ? `<button data-st="all" class="${view === 'all' ? 'on' : ''}" style="--c:#C9A24A"><i></i>Whole file</button>` : ''}</div>` : ''}
      </div>
      <div class="sh-main">
        <div class="sh-id"><div class="sh-k">${whole && stages.length > 1 ? 'Whole file · all stages' : `Stage ${cur ? cur.number : 1}`}<span class="fsl-st ${st}">${ST_LBL[st]}</span></div>
          <h2>${esc(cur?.name || (whole && stages.length > 1 ? c.full_name : stages.length ? 'Current stage' : 'The whole file so far'))}</h2>
          <div class="sh-meta"><span>${icon('user')} ${esc(c.full_name)}</span>${c.email ? `<span>${icon('mail')} ${esc(c.email)}</span>` : ''}${c.phone ? `<span>${icon('phone')} ${esc(c.phone)}</span>` : ''}<span>${icon('calendar')} ${from ? fmtDate(from) : 'Start'} – ${to ? fmtDate(to) : 'now'}</span></div>
          ${cur?.note ? `<p class="sh-note">${esc(cur.note)}</p>` : cur && cur.number > 1 && !to ? '<p class="sh-note">A new stage: What we know carries over; agreements, billing, cases and activity start fresh.</p>' : ''}</div>
        ${fin ? `<div class="sh-money"><div><small>Billed</small><b>${money(m3.billed)}</b></div><div><small>Paid</small><b>${money(m3.paid)}</b></div><div><small>In trust</small><b>${money(m3.trust)}</b></div><div class="${m3.billed - m3.paid > 0 ? 'due' : ''}"><small>Owing</small><b>${money(Math.max(0, m3.billed - m3.paid))}</b></div></div>` : ''}
      </div>
      ${edit || (fin && can('finance.manage')) ? `<div class="sh-act">
        ${edit && cur ? `<label>Mark as <select class="input" data-fstat="${cur.number}">${['open', 'closed', 'abandoned'].map((k) => `<option value="${k}" ${k === st ? 'selected' : ''} ${k === 'open' && cur !== curSt ? 'disabled' : ''}>${ST_LBL[k]}</option>`).join('')}</select></label>` : ''}
        <span style="flex:1"></span>
        ${fin && can('finance.manage') ? `<button class="btn btn-sm" data-linkpay title="Money sent by a parent, spouse or sponsor: issue the receipt to this client, or move a receipt issued under the sender's name">${icon('dollar')} Link a payment</button>` : ''}
        ${fin && can('finance.manage') && stages.length > 1 ? `<button class="btn btn-sm" data-sortm>${icon('dollar')} Sort money into stages</button>` : ''}
        ${edit && stages.length ? `<button class="btn btn-sm" data-edst>${icon('edit')} Names & dates</button>` : ''}
        ${edit ? `<button class="btn btn-sm btn-gold" data-close>${icon('plus')} Close stage ${curSt ? curSt.number : 1} and open stage ${curSt ? curSt.number + 1 : 2}</button>` : ''}</div>` : ''}
    </div>
    <style>
    .sh{border-radius:22px;overflow:hidden;margin:0 0 18px;background:#FFFEFB;box-shadow:0 18px 40px rgba(0,0,0,.35);border:1px solid rgba(226,174,69,.5)}
    .sh-top{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 16px;background:linear-gradient(135deg,var(--sc),color-mix(in srgb,var(--sc) 60%,#000))}
    .sh-back{border:1px solid rgba(255,255,255,.35);background:rgba(255,255,255,.1);color:#fff;border-radius:999px;padding:5px 12px;font:inherit;font-size:13px;font-weight:700;cursor:pointer;display:flex;gap:6px;align-items:center}.sh-back:hover{background:rgba(255,255,255,.2)}.sh-back svg{width:14px;height:14px}
    .sh-sw{display:flex;gap:6px;flex-wrap:wrap;margin-left:auto}.sh-sw button{border:0;background:rgba(255,255,255,.12);color:#E6ECF7;border-radius:999px;padding:5px 12px;font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;display:flex;gap:6px;align-items:center}
    .sh-sw button i{width:9px;height:9px;border-radius:50%;background:var(--c);box-shadow:0 0 0 2px #fff}.sh-sw button.on{background:#fff;color:#0B2A5C}
    .sh-main{display:flex;gap:20px;align-items:flex-start;flex-wrap:wrap;padding:18px 22px;background:linear-gradient(135deg,var(--sc),color-mix(in srgb,var(--sc) 70%,#000));color:#fff;position:relative}
    .sh-main::after{content:"";position:absolute;right:-60px;bottom:-60px;width:320px;height:120px;border-radius:50%;border-top:4px solid rgba(242,196,98,.8);transform:rotate(-12deg);pointer-events:none}
    .sh-id{flex:1;min-width:280px}.sh-k{display:flex;gap:10px;align-items:center;font-size:12px;letter-spacing:.14em;text-transform:uppercase;font-weight:800;color:#F2C462}
    .sh-id h2{margin:4px 0 8px;font-family:var(--serif,Georgia,serif);font-size:28px;line-height:1.15;color:#fff}
    .sh-meta{display:flex;gap:16px;flex-wrap:wrap;font-size:13.5px;color:#E1E8F5}.sh-meta span{display:flex;gap:6px;align-items:center}.sh-meta svg{width:14px;height:14px;color:#F2C462}
    .sh-note{margin:10px 0 0;font-size:13px;color:#D5DEEE;max-width:720px}
    .sh-money{display:grid;grid-template-columns:repeat(4,minmax(96px,1fr));gap:8px;position:relative;z-index:1}.sh-money div{background:rgba(255,255,255,.95);border-radius:14px;padding:9px 12px;color:#0B2A5C;box-shadow:0 6px 14px rgba(0,0,0,.18)}
    .sh-money small{display:block;font-size:11px;font-weight:700;color:#667085;text-transform:uppercase;letter-spacing:.05em}.sh-money b{font-size:18px}.sh-money .due b{color:#B42318}
    .sh-act{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:10px 16px;background:#FBF6EA;border-top:1px solid #EFE3C8}.sh-act label{display:flex;gap:8px;align-items:center;font-size:13px;font-weight:700;color:#0B2A5C}.sh-act select{padding:4px 8px;height:auto;width:auto;font-size:13px}
    @media(max-width:900px){.sh-money{grid-template-columns:repeat(2,1fr);width:100%}}
    </style>`;
    drawLeft(sums);
  }
  // One card per stage under the contact, each in its own colour: the client's name, email and phone, the stage's dates
  // and money, and its label (Open, Closed or Abandoned, with a button to change it). Click a card: the page shows that stage.
  const ST_COL = ['#0B2A5C', '#0E7C66', '#6941C6', '#9E1F4B', '#B54708', '#1570EF', '#475467'];
  const stStatus = (x) => (x.abandoned_at ? 'abandoned' : x.closed_on ? 'closed' : 'open');
  const ST_LBL = { open: 'Open', closed: 'Closed', abandoned: 'Abandoned' };
  function drawLeft(sums) {
    const box = el.querySelector('#fsLeft'), home = el.querySelector('#fsHome'); if (!box) return;
    const list = stages.length ? stages : [{ number: 1, name: '', started_on: day(c.created_at), closed_on: null, whole: true }];
    box.innerHTML = `<div class="fsl-h">${icon('layers')} File stages <small>click a card to open that stage</small></div>${list.map((x, i) => {
      const live = money3.iv.filter((v) => v.status !== 'void' && v.status !== 'draft');
      const m3 = x.whole ? { billed: live.reduce((a, v) => a + +v.total, 0), paid: live.reduce((a, v) => a + +(v.amount_paid || 0), 0), trust: money3.tr.reduce((a, t) => a + (t.type === 'deposit' ? +t.amount : -t.amount), 0) } : sums(x);
      const st = stStatus(x), on = x.whole || view === String(x.number), last = i === list.length - 1;
      return `<div class="fsl ${on ? 'on' : ''}" data-fsl="${x.whole ? '' : x.number}" style="--sc:${ST_COL[(x.number - 1) % ST_COL.length]}">
        <div class="fsl-band"><span class="fsl-no">Stage ${x.number}</span>${x.name ? `<span class="fsl-nm">${esc(x.name)}</span>` : ''}<span class="fsl-st ${st}">${ST_LBL[st]}</span></div>
        <div class="fsl-b"><b class="fsl-cn">${esc(c.full_name)}</b>
          <div class="fsl-kv">${icon('mail')}<span>${c.email ? esc(c.email) : '—'}</span></div>
          <div class="fsl-kv">${icon('phone')}<span>${c.phone ? esc(c.phone) : '—'}</span></div>
          <div class="fsl-kv">${icon('calendar')}<span>${x.started_on ? fmtDate(x.started_on) : 'Start'} – ${x.closed_on ? fmtDate(x.closed_on) : 'now'}</span></div>
          ${fin ? `<div class="fsl-m"><span><small>Billed</small>${money(m3.billed)}</span><span><small>Paid</small>${money(m3.paid)}</span><span><small>Trust</small>${money(m3.trust)}</span></div>` : ''}
          ${edit ? `<div class="fsl-ctl"><label>Mark as</label><select class="input" data-fstat="${x.whole ? 1 : x.number}">${['open', 'closed', 'abandoned'].map((k) => `<option value="${k}" ${k === st ? 'selected' : ''} ${k === 'open' && !last ? 'disabled' : ''}>${ST_LBL[k]}</option>`).join('')}</select></div>` : ''}
        </div></div>`; }).join('')}
      ${stages.length > 1 ? `<button class="fsl-all ${view === 'all' ? 'on' : ''}" data-fsl="all">${icon('layers')} Whole file (all stages)</button>` : ''}
      <style>#fsLeft{display:flex;flex-direction:column;gap:12px}.fsl-h{color:#F2C462;font-weight:800;font-size:12px;letter-spacing:.12em;text-transform:uppercase;display:flex;gap:6px;align-items:center;flex-wrap:wrap}.fsl-h svg{width:14px;height:14px}.fsl-h small{text-transform:none;letter-spacing:0;font-weight:500;color:#C9D3E6}
      .fsl{background:#FFFEFB;border-radius:18px;overflow:hidden;cursor:pointer;box-shadow:0 12px 26px rgba(0,0,0,.28);color:#1D2939;border:2px solid transparent;transition:transform .12s,border-color .12s}
      .fsl:hover{transform:translateY(-1px)}.fsl.on{border-color:#F2C462;box-shadow:0 0 0 3px rgba(242,196,98,.35),0 12px 26px rgba(0,0,0,.3)}
      .fsl-band{background:linear-gradient(135deg,var(--sc),color-mix(in srgb,var(--sc) 70%,#000));color:#fff;padding:10px 14px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      .fsl-no{font-family:Georgia,serif;font-weight:700;font-size:17px}.fsl-nm{font-size:12.5px;opacity:.9;flex:1;min-width:0}.fsl-band .fsl-st{margin-left:auto}
      .fsl-st{font-size:10.5px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;border-radius:999px;padding:2px 9px}.fsl-st.open{background:#D1FADF;color:#05603A}.fsl-st.closed{background:#EAECF0;color:#344054}.fsl-st.abandoned{background:#FEE4E2;color:#B42318}
      .fsl-b{padding:10px 14px 12px}.fsl-cn{display:block;font-size:15px;color:var(--sc);margin-bottom:4px}
      .fsl-kv{display:flex;gap:7px;align-items:center;font-size:12.5px;color:#475467;padding:1px 0;min-width:0}.fsl-kv svg{width:13px;height:13px;flex:none;color:var(--sc)}.fsl-kv span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .fsl-m{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:8px}.fsl-m span{background:#F9F5EC;border-radius:8px;padding:5px 7px;font-weight:700;color:#0B2A5C;font-size:13px}.fsl-m small{display:block;font-weight:600;color:#667085;font-size:10.5px}
      .fsl-ctl{display:flex;align-items:center;gap:8px;margin-top:8px;cursor:default}.fsl-ctl label{font-size:12px;color:#667085;font-weight:600}.fsl-ctl select{padding:4px 8px;height:auto;font-size:13px;flex:1}
      .fsl-all{border:1px dashed rgba(226,174,69,.7);background:transparent;color:#F2C462;border-radius:12px;padding:8px 12px;font:inherit;font-weight:700;cursor:pointer;display:flex;gap:6px;align-items:center;justify-content:center}.fsl-all.on{background:rgba(226,174,69,.18)}.fsl-all svg{width:14px;height:14px}</style>`;
    if (home) {
      home.innerHTML = `<div class="fsh-top"><div><div class="fsl-h">${icon('layers')} File stages</div><p>Click a stage card to open the client’s file for that stage.</p></div>
        ${edit ? `<button class="btn btn-gold" data-newst>${icon('plus')} Close stage ${stages.length ? stages[stages.length - 1].number : 1} and open stage ${stages.length ? stages[stages.length - 1].number + 1 : 2}</button>` : ''}</div>
        <div class="fsh-grid">${box.innerHTML.replace(/^<div class="fsl-h">[\s\S]*?<\/div>/, '')}</div>
        <style>#fsHome .fsh-top{display:flex;gap:12px;align-items:flex-end;justify-content:space-between;flex-wrap:wrap;margin:4px 0 14px}#fsHome .fsh-top p{margin:4px 0 0;color:#C9D3E6;font-size:13.5px}#fsHome .fsl-h{font-size:14px}
        #fsHome .fsh-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:16px;align-items:start}#fsHome .fsl.on{border-color:transparent;box-shadow:0 12px 26px rgba(0,0,0,.28)}#fsHome .fsl:hover{border-color:#F2C462}#fsHome .fsl-all{min-height:60px}</style>`;
    }
  }
  // Stage cards first; the full page for a stage after a click
  const applyOpen = () => { const o = openedFor === id; el.querySelector('#cxDetail').style.display = o ? '' : 'none'; el.querySelector('#fstages').style.display = o ? '' : 'none'; el.querySelector('#fsHome').style.display = o ? 'none' : ''; };
  const leave = () => { if (!location.hash.includes(id)) { openedFor = null; window.removeEventListener('hashchange', leave); } };
  window.addEventListener('hashchange', leave);
  applyOpen();
  el.querySelector('#fsHome')?.addEventListener('click', (e) => {
    if (e.target.closest('.fsl-ctl')) return;
    if (e.target.closest('[data-newst]')) return closeStage();
    const card = e.target.closest('[data-fsl]'); if (!card) return;
    view = card.dataset.fsl || 'all'; sessionStorage.setItem(`gi_stage_${id}`, view); openedFor = id; applyOpen(); drawStages(); showTab(); window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  el.querySelector('#fsHome')?.addEventListener('change', (e) => { const sel = e.target.closest('[data-fstat]'); if (sel) el.querySelector('#fsLeft').dispatchEvent(new CustomEvent('fstat', { detail: sel })); });
  el.querySelector('#fstages')?.addEventListener('click', (e) => { if (e.target.closest('[data-home]')) { openedFor = null; applyOpen(); drawStages(); window.scrollTo({ top: 0, behavior: 'smooth' }); } });
  el.querySelector('#fsLeft')?.addEventListener('click', (e) => {
    if (e.target.closest('.fsl-ctl')) return;
    const card = e.target.closest('[data-fsl]'); if (!card) return;
    if (card.dataset.fsl) { view = card.dataset.fsl; sessionStorage.setItem(`gi_stage_${id}`, view); drawStages(); showTab(); }
    el.querySelector('.cx-main')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  // Open / Closed / Abandoned
  const onStat = async (sel) => {
    const n = +sel.dataset.fstat, to = sel.value, x = stages.find((y) => y.number === n), today0 = new Date().toLocaleDateString('en-CA');
    const ok = await confirmBox(`Mark stage ${n} as ${ST_LBL[to]}`, to === 'open' ? `Stage ${n} is open again: new work and money count in it.` : to === 'closed' ? `Stage ${n} is closed${x?.closed_on ? '' : ' today'}. To start the next piece of work, use “Close stage and open the next”.` : `Stage ${n} is marked abandoned (the client stopped)${x?.closed_on ? '' : ' as of today'}. Nothing is deleted.`, `Mark ${ST_LBL[to]}`);
    if (!ok) { sel.value = x ? stStatus(x) : 'open'; return; }
    try {
      const patch = to === 'open' ? { closed_on: null, abandoned_at: null } : { closed_on: x?.closed_on || today0, abandoned_at: to === 'abandoned' ? new Date().toISOString() : null };
      const { error: er } = x ? await db.from('file_stages').update(patch).eq('id', x.id) : await db.from('file_stages').insert({ contact_id: id, number: 1, started_on: day(c.created_at), ...patch });
      if (er) throw er;
      toast(`Stage ${n}: ${ST_LBL[to]}`); await drawStages(); showTab();
    } catch (err) { fail(err); sel.value = x ? stStatus(x) : 'open'; }
  };
  el.querySelector('#fsLeft')?.addEventListener('change', (e) => { const sel = e.target.closest('[data-fstat]'); if (sel) onStat(sel); });
  el.querySelector('#fsLeft')?.addEventListener('fstat', (e) => onStat(e.detail));
  el.querySelector('#fstages')?.addEventListener('change', (e) => { const sel = e.target.closest('[data-fstat]'); if (sel) onStat(sel); });
  el.querySelector('#fstages')?.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.st) { view = b.dataset.st; sessionStorage.setItem(`gi_stage_${id}`, view); drawStages(); return showTab(); }
    if (b.hasAttribute('data-close')) return closeStage();
    if (b.hasAttribute('data-edst')) return editStages();
    if (b.hasAttribute('data-sortm')) return sortMoney();
    if (b.hasAttribute('data-linkpay')) return import('../link-payment.js').then((x) => x.linkPayment(c)).catch(fail);
  });
  el.addEventListener('click', (e) => { if (e.target.closest('[data-allst]')) { e.preventDefault(); view = 'all'; sessionStorage.setItem(`gi_stage_${id}`, view); drawStages(); showTab(); } });
  function closeStage() {
    const curSt = stages[stages.length - 1], n = curSt ? curSt.number : 1;
    modal({ title: `Close stage ${n} and open stage ${n + 1}`, body: `<p class="dk-muted" style="margin-top:0">Everything dated up to the close date (agreements, invoices, payments, trust, cases, notes and activity) belongs to stage ${n}; everything after it to stage ${n + 1}. Nothing is deleted, and each tab can show one stage or all of them.</p>
        <div class="row-2"><div class="field"><label>Close stage ${n} on</label><input class="input" type="date" id="fsD" value="${new Date().toLocaleDateString('en-CA')}"></div>
          <div class="field"><label>Name of stage ${n} <span class="dk-muted">(optional)</span></label><input class="input" id="fsN1" value="${esc(curSt?.name || '')}" placeholder="e.g. Consultation and refusal review"></div></div>
        <div class="field"><label>Name of stage ${n + 1} <span class="dk-muted">(optional)</span></label><input class="input" id="fsN2" placeholder="e.g. Reconsideration request"></div>
        <div class="field"><label>Why is stage ${n} closing?</label><textarea class="input" id="fsNote" rows="2" placeholder="What was done in this stage and why the next stage starts, e.g. Refusal review done; client retained us for a new application"></textarea></div>
        <div class="alert info" style="margin:6px 0 8px;font-size:13px">Closing a stage does <b>not</b> move any money. If money is still in trust you’ll be asked what to do next, and it is listed in Trust → Transfers to make.</div>
        <label style="display:flex;gap:8px;align-items:flex-start;font-size:14px"><input type="checkbox" id="fsSure" style="margin-top:3px"> <span>Yes, I’m sure stage ${n} is finished and should be closed.</span></label><span data-noai></span>`,
      actions: [{ label: 'Cancel' }, { label: `Close stage ${n}`, cls: 'btn-primary', onClick: async (m) => {
        const d = m.querySelector('#fsD').value; if (!d) throw new Error('Choose the close date.');
        const n1 = m.querySelector('#fsN1').value.trim() || null, n2 = m.querySelector('#fsN2').value.trim() || null, note = m.querySelector('#fsNote').value.trim() || null;
        if (!note) throw new Error(`Write why stage ${n} is closing.`);
        if (!m.querySelector('#fsSure').checked) throw new Error(`Tick “Yes, I’m sure” to close stage ${n}.`);
        if (curSt) {
          if (d < (curSt.started_on || '')) throw new Error(`Stage ${n} started on ${fmtDate(curSt.started_on)}: close it on or after that date.`);
          const { error: er } = await db.from('file_stages').update({ closed_on: curSt.closed_on && curSt.closed_on < d ? curSt.closed_on : d, name: n1 || curSt.name, note: note || curSt.note }).eq('id', curSt.id); if (er) throw er;
        } else {
          const { error: er } = await db.from('file_stages').insert({ contact_id: id, number: 1, name: n1, started_on: day(c.created_at), closed_on: d, note }); if (er) throw er;
        }
        const { error: e2 } = await db.from('file_stages').insert({ contact_id: id, number: n + 1, name: n2, started_on: addDay(d, 1) }); if (e2) throw e2;
        await db.from('notes').insert({ contact_id: id, author_id: state.profile.id, body: `Stage ${n}${n1 ? ` (${n1})` : ''} closed on ${d}; stage ${n + 1}${n2 ? ` (${n2})` : ''} opened.${note ? ` ${note}` : ''}` });
        view = String(n + 1); sessionStorage.setItem(`gi_stage_${id}`, view);
        toast(`Stage ${n} closed. Stage ${n + 1} is open.`); await drawStages(); showTab();
        trustCheck(n, d);
      } }] });
  }
  /** Stage closed with money still in trust: move the earned fees to operating now, or get a reminder. */
  async function trustCheck(n, closedOn) {
    if (!fin) return;
    const tb = Number(await rpc('trust_balance', { p_contact: id }).catch(() => 0));
    if (!(tb > 0)) return;
    const inThree = addDay(new Date().toLocaleDateString('en-CA'), 3), mg = can('finance.manage');
    // Always keep a reminder (it closes itself when the trust payment is recorded); "Remind me" only changes its date.
    const key = `trust:stage:${id}:${n}`;
    const task = { contact_id: id, title: `Move stage ${n} earned fees from trust to operating (${money(tb)} in trust)`, due_date: inThree, priority: 'high',
      assigned_to: state.profile.id, created_by: state.profile.id, link: `#/contacts/${id}`, auto_key: key,
      details: `Stage ${n} of ${c.full_name}'s file closed on ${closedOn}. Invoice the stage ${n} work if not done, then Receive payment → Transfer from client's trust funds, and move the money between the bank accounts. This task closes itself when the trust payment is recorded.` };
    await db.from('tasks').insert(task).then(() => {}, () => {});   // already there (same auto_key): the unique index refuses it, which is fine
    modal({ title: `Stage ${n} closed: ${money(tb)} is still in trust`, body: `<p style="margin-top:0">Fees earned in stage ${n} should be moved from the trust account to the operating account. Unearned money stays in trust (or is refunded).</p>
        <ol style="margin:0 0 12px;padding-left:20px;font-size:14px"><li>Make sure there is an invoice for the stage ${n} work (Billing → New invoice).</li><li>Receive payment → <b>Transfer from client’s trust funds</b> against that invoice. The books record the move from trust to operating.</li><li>Transfer the money between the bank accounts the same day.</li></ol>
        <p class="dk-muted" style="font-size:13px;margin:0 0 8px">A reminder is in your Tasks and in Trust → Transfers to make.</p><div class="field"><label>Remind me on</label><input class="input" type="date" id="rmD" value="${inThree}"></div>`,
      actions: [{ label: 'Not now' }, ...(stages.length > 1 && mg ? [{ label: 'Sort money into stages', onClick: () => { sortMoney(); } }] : []), { label: 'Remind me', onClick: async (m) => {
          const due = m.querySelector('#rmD').value || inThree;
          const { error: er } = await db.from('tasks').update({ due_date: due }).eq('auto_key', key).eq('done', false);
          if (er) throw er;
          toast(`Reminder set for ${fmtDate(due)}`);
        } },
        ...(mg ? [{ label: 'Bill and move now', cls: 'btn-primary', onClick: async () => {
          const { count } = await db.from('invoices').select('id', { count: 'exact', head: true }).eq('contact_id', id).in('status', ['open', 'partial']);
          if (count) receivePayment(id, { method: 'trust' }); else { toast('First make the invoice for the stage work, then choose Receive payment → Transfer from trust.'); newInvoice(id); }
        } }] : [])] });
  }
  /** Which stage each trust deposit, payment and invoice belongs to. The owner can ask the AI, which asks back when unsure. */
  async function sortMoney() {
    const [{ data: tr }, { data: pay }, { data: inv }] = await Promise.all([
      db.from('trust_transactions').select('id, txn_date, type, amount, memo').eq('contact_id', id).order('txn_date'),
      db.from('payments').select('id, payment_date, amount, method, memo, voided').eq('contact_id', id).eq('voided', false).order('payment_date'),
      db.from('invoices').select('id, number, issue_date, total, status').eq('contact_id', id).neq('status', 'void').order('issue_date')]);
    const rows = [...(tr || []).map((t) => ({ kind: 'trust', id: t.id, d: t.txn_date, amt: t.amount, what: `Trust ${t.type === 'deposit' ? 'deposit' : t.type}`, memo: t.memo })),
      ...(pay || []).map((x) => ({ kind: 'payment', id: x.id, d: x.payment_date, amt: x.amount, what: `Payment (${x.method || ''})`, memo: x.memo })),
      ...(inv || []).map((x) => ({ kind: 'invoice', id: x.id, d: x.issue_date, amt: x.total, what: `Invoice ${x.number || ''} (${x.status})`, memo: '' }))].sort((a, b) => String(a.d).localeCompare(String(b.d)));
    if (!rows.length) return toast('There is no money on this file yet.');
    const owner = state.profile.role === 'owner';
    let qs = [];
    const opts = (cur) => stages.map((x) => `<option value="${x.number}" ${cur === x.number ? 'selected' : ''}>Stage ${x.number}${x.name ? `: ${esc(x.name)}` : ''}</option>`).join('');
    const { el: m } = modal({ title: 'Sort money into stages', wide: true, body: `<p class="dk-muted" style="margin-top:0">Each record counts in the stage its date falls in, unless you choose another stage here (for example a retainer for stage 2 that came before stage 1 was closed). The money itself is not changed.</p>
        <table class="t"><thead><tr><th>Date</th><th>Record</th><th style="text-align:right">Amount</th><th>Stage</th><th></th></tr></thead><tbody>${rows.map((r, i) => `<tr data-i="${i}"><td>${fmtDate(r.d)}</td><td>${esc(r.what)}${r.memo ? `<br><small class="dk-muted">${esc(r.memo)}</small>` : ''}</td>
          <td style="text-align:right">${money(r.amt)}</td><td><select class="input" data-st style="min-width:190px">${opts(stageOfM(r.kind, r, r.d))}</select>${smap.has(`${r.kind}:${r.id}`) ? '' : '<br><small class="dk-muted">by date</small>'}</td><td data-why style="font-size:12.5px;max-width:260px"></td></tr>`).join('')}</tbody></table>
        ${owner ? `<div class="sm-ai"><div id="smQs"></div><textarea class="input" id="smTxt" rows="2" placeholder="Optional: tell the AI what each payment was for, e.g. '$100 was the consultation; the two payments on Dec 3 are the retainer for the reconsideration letter'"></textarea>
          <div class="row" style="gap:8px;margin-top:6px;align-items:center"><button class="btn btn-sm" id="smAi" type="button">${icon('sparkle')} Ask AI to sort them</button><span class="dk-muted" id="smState" style="font-size:12.5px"></span></div><div id="smSum" style="font-size:13px;margin-top:6px"></div></div>` : ''}
        <style>.sm-ai{margin-top:12px;border:1px solid #E9D8AE;background:#FFFCF4;border-radius:12px;padding:10px 12px}.sm-q{margin-bottom:8px}.sm-q b{display:block;font-size:13px;margin-bottom:3px}.sm-unsure select{border-color:#E2B93B;background:#FFF6CC}</style>`,
      actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async (mm) => {
        const ups = rows.map((r, i) => ({ kind: r.kind, row_id: r.id, contact_id: id, stage_no: +mm.querySelector(`tr[data-i="${i}"] [data-st]`).value,
          note: mm.querySelector(`tr[data-i="${i}"] [data-why]`).textContent.trim().slice(0, 500) || null }));
        const { error: er } = await db.from('stage_money').upsert(ups, { onConflict: 'kind,row_id' }); if (er) throw er;
        toast('Money sorted into stages'); await drawStages(); showTab();
      } }] });
    m.querySelector('#smAi')?.addEventListener('click', async (e) => {
      const b = e.currentTarget, stt = m.querySelector('#smState'), t0 = Date.now();
      const answers = qs.map((q, i) => ({ q, a: m.querySelector(`[data-qa="${i}"]`)?.value.trim() || '' })).filter((x) => x.a);
      b.disabled = true; const tick = setInterval(() => (stt.textContent = `Reading the file, agreements and payments… ${Math.round((Date.now() - t0) / 1000)} s`), 500);
      try {
        const r = await callFn('ai-intake', { mode: 'stage_money', contact_id: id, answers, text: m.querySelector('#smTxt').value.trim() });
        for (const x of r.rows || []) {
          const i = rows.findIndex((y) => y.kind === x.kind && y.id === x.id); if (i < 0) continue;
          const tr2 = m.querySelector(`tr[data-i="${i}"]`); tr2.querySelector('[data-st]').value = String(x.stage);
          tr2.classList.toggle('sm-unsure', !x.sure); tr2.querySelector('[data-why]').textContent = `${x.sure ? '' : 'Not sure: '}${x.why || ''}`;
        }
        qs = r.questions || [];
        m.querySelector('#smQs').innerHTML = qs.length ? `<p style="margin:0 0 6px;font-size:13px"><b>The AI asks:</b> answer what you can, then press Ask AI again.</p>${qs.map((q, i) => `<div class="sm-q"><b>${esc(q)}</b><input class="input" data-qa="${i}" placeholder="Your answer"></div>`).join('')}` : '';
        m.querySelector('#smSum').innerHTML = r.summary ? `${icon('check')} ${esc(r.summary)}` : '';
        b.innerHTML = `${icon('sparkle')} ${qs.length ? 'Ask AI again with my answers' : 'Ask AI again'}`;
      } catch (err) { fail(err); } finally { clearInterval(tick); stt.textContent = ''; b.disabled = false; }
    });
  }
  function editStages() {
    modal({ title: 'File stages', wide: true, body: `<p class="dk-muted" style="margin-top:0">Rename a stage or change its dates. A stage ends on its close date; the next one starts the day after.</p>
        ${stages.map((x) => `<div class="row-2" data-row="${x.id}" style="align-items:end"><div class="field"><label>Stage ${x.number} name</label><input class="input" data-k="name" value="${esc(x.name || '')}"></div>
          <div class="field"><label>Closed on ${x.closed_on ? '' : '<span class="dk-muted">(still open)</span>'}</label><input class="input" type="date" data-k="closed_on" value="${esc(x.closed_on || '')}" ${x.closed_on ? '' : 'disabled'}></div></div>`).join('')}
        ${stages.length > 1 ? `<button class="btn btn-sm btn-ghost" id="fsUndo" type="button">${icon('history')} Reopen stage ${stages[stages.length - 2].number} (remove stage ${stages[stages.length - 1].number})</button>` : ''}`,
      onOpen: (m) => m.querySelector('#fsUndo')?.addEventListener('click', async () => {
        const last = stages[stages.length - 1], prev = stages[stages.length - 2];
        if (!(await confirmBox(`Reopen stage ${prev.number}?`, `Stage ${last.number} is removed and its records go back into stage ${prev.number}. Nothing else is deleted.`, 'Reopen'))) return;
        await db.from('file_stages').delete().eq('id', last.id);
        if (prev.number === 1 && stages.length === 2) await db.from('file_stages').delete().eq('id', prev.id);
        else await db.from('file_stages').update({ closed_on: null }).eq('id', prev.id);
        m.closest('.overlay')?.remove(); view = 'all'; sessionStorage.setItem(`gi_stage_${id}`, view); toast(`Stage ${prev.number} reopened`); await drawStages(); showTab();
      }),
      actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async (m) => {
        for (const [i, x] of stages.entries()) {
          const row = m.querySelector(`[data-row="${x.id}"]`), name = row.querySelector('[data-k=name]').value.trim() || null, cl = row.querySelector('[data-k=closed_on]').value || null;
          const { error: er } = await db.from('file_stages').update({ name, ...(x.closed_on ? { closed_on: cl } : {}) }).eq('id', x.id); if (er) throw er;
          const nx = stages[i + 1]; if (nx && cl) await db.from('file_stages').update({ started_on: addDay(cl, 1) }).eq('id', nx.id);
        }
        toast('Stages saved'); await drawStages(); showTab();
      } }] });
  }
  drawStages();

  async function showTab() {
    tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.k === tab));
    body.innerHTML = '<div class="loading" style="min-height:120px"><div class="spin"></div></div>';
    ({ file: async () => (await import('./file.js')).filePanel(body, c), deadlines: async () => (await import('./file.js')).deadlinesPanel(body, c), forms: async () => (await import('./file.js')).formsPanel(body, c),
      emails: emailsTab, documents: documentsTab, agreements: agreementsTab, letters: async () => (await import('./letters.js')).lettersPanel(body, id), activity: activityTab, deals: dealsTab, cases: casesTab, billing: billingTab, tasks: tasksTab, assessments: assessmentsTab,
      portal: async () => (await import('./portal-inbox.js')).portalPanel(body, c),
      credit: async () => (await import('./credit.js')).creditPanel(body, c),
      assess: async () => (await import('./assess.js')).assessPanel(body, c),
      known: async () => (await import('./known.js')).knownPanel(body, c, { billed, owing, trust, money, openEdit: () => el.querySelector('#editBtn')?.click() }) })[tab]();
  }

  async function activityTab() {
    const [acts, notes, subs] = await Promise.all([
      db.from('activities').select('*').eq('contact_id', id).order('occurred_at', { ascending: false }).limit(200),
      db.from('notes').select('*').eq('contact_id', id).order('created_at', { ascending: false }),
      can('intake.view') ? db.from('intake_submissions').select('id, triage_level, created_at, source').eq('contact_id', id) : { data: [] },
    ]);
    const items = [
      ...(acts.data || []).map((a) => ({ at: a.occurred_at, ico: ACT_ICON[a.type], html: `<div class="meta">${ACT_LABEL[a.type]}${a.direction ? ' · ' + a.direction : ''} · ${esc(staffName(a.author_id))} · ${fmtDateTime(a.occurred_at)}${a.outcome ? ` · <b>${esc(a.outcome)}</b>` : ''}</div>
        ${a.subject ? `<b>${esc(a.subject)}</b>` : ''}${a.body ? `<div class="text" style="margin-top:4px">${esc(a.body)}</div>` : ''}` })),
      ...(notes.data || []).map((n) => ({ at: n.created_at, ico: 'note', html: `<div class="meta">Note · ${esc(staffName(n.author_id))} · ${timeAgo(n.created_at)}</div><div class="text">${esc(n.body)}</div>` })),
      ...(subs.data || []).map((s) => ({ at: s.created_at, ico: 'clipboard', html: `<div class="meta">${timeAgo(s.created_at)}</div>Assessment submitted ${s.source === 'staff' ? 'by staff' : 'on the website'} ${triageBadge(s.triage_level)} · <a href="#/assessments/${s.id}">Open</a>` })),
    ].filter((i) => inWin(i.at)).sort((a, b) => new Date(b.at) - new Date(a.at));
    body.innerHTML = `${stageNote()}${edit ? `<div style="margin-bottom:18px"><textarea class="input" id="nb" placeholder="Quick note… (call summary, advice given, next steps)"></textarea>
      <div class="row" style="justify-content:flex-end;margin-top:8px"><button class="btn btn-sm" id="fullLog">${icon('phone')} Log call / meeting</button><button class="btn btn-primary btn-sm" id="saveNote">Save note</button></div></div>` : ''}
      <div class="timeline">${items.map((i) => `<div class="tl"><div class="tl-dot">${icon(i.ico)}</div><div class="tl-body">${i.html}</div></div>`).join('') || '<div class="empty">No activity yet.</div>'}</div>`;
    body.querySelector('#fullLog')?.addEventListener('click', () => logActivity({ contactId: id, companyId: c.company_id }));
    body.querySelector('#saveNote')?.addEventListener('click', async () => {
      const text = body.querySelector('#nb').value.trim(); if (!text) return;
      const { error: er } = await db.from('activities').insert({ type: 'note', body: text, contact_id: id, author_id: state.profile.id });
      if (er) return fail(er);
      toast('Note saved'); showTab();
    });
  }
  async function emailsTab() {
    const sent = await db.from('activities').select('id, subject, body, occurred_at, author_id').eq('contact_id', id).eq('type', 'email').order('occurred_at', { ascending: false }).limit(50);
    body.innerHTML = `<div class="row" style="justify-content:space-between;margin-bottom:12px"><small class="dk-muted">${c.email ? `Emails with <b>${esc(c.email)}</b> from your Outlook and the shared mailbox.` : 'Add an email address to this client to see and send emails.'}</small>
        ${c.email && edit ? `<button class="btn btn-primary btn-sm" id="ce">${icon('mail')} New email</button>` : ''}</div>
      <div id="outlook"><div class="loading" style="min-height:80px"><div class="spin"></div>Checking Outlook…</div></div>
      <h4 style="margin:18px 0 8px;color:var(--navy)">Sent from the Practice Hub</h4>
      ${(sent.data || []).length ? `<div class="timeline">${sent.data.map((a) => `<div class="tl"><div class="tl-dot">${icon('mail')}</div><div class="tl-body"><div class="meta">${esc(staffName(a.author_id))} · ${fmtDateTime(a.occurred_at)}</div><b>${esc(a.subject || '')}</b><div class="text" style="margin-top:4px">${esc(a.body || '')}</div></div></div>`).join('')}</div>`
        : '<div class="dk-muted">Nothing sent from the dashboard yet.</div>'}`;
    body.querySelector('#ce')?.addEventListener('click', () => composeEmail({ contact: c }));
    const box = body.querySelector('#outlook');
    if (!c.email) { box.innerHTML = ''; return; }
    try {
      const r = await callFn('comms', { action: 'inbox', contact_id: id });
      if (!box.isConnected) return;
      box.innerHTML = (r.messages || []).length ? `<div class="mail-list">${r.messages.map((m) => `<a class="mail-row" ${m.webLink ? `href="${esc(m.webLink)}" target="_blank" rel="noopener"` : ''}>
          <span class="mail-dir ${m.from.toLowerCase() === c.email.toLowerCase() ? 'in' : 'out'}">${m.from.toLowerCase() === c.email.toLowerCase() ? 'From client' : 'To client'}</span>
          <span class="mail-main"><b>${esc(m.subject)}</b><small>${esc(m.preview)}</small></span>
          <span class="mail-meta">${fmtDateTime(m.date)}<small>${esc(m.mailbox)}</small></span></a>`).join('')}</div>`
        : '<div class="dk-muted">No emails with this client in Outlook yet.</div>';
      if ((r.warnings || []).length) box.insertAdjacentHTML('beforeend', `<div class="alert err" style="margin-top:8px">${esc(r.warnings.join(' · '))}</div>`);
    } catch (err) {
      if (box.isConnected) box.innerHTML = `<div class="alert info">${esc(err.message)}</div>`;
    }
  }
  async function agreementsTab() {
    const { agrBadge, AGR_TYPE, newAgreement } = await import('./agreements.js');
    const { data: all } = await db.from('agreements').select('id, number, type, status, created_at, client_signed_at').eq('contact_id', id).order('created_at', { ascending: false });
    const data = (all || []).filter((g) => inWin(g.client_signed_at || g.created_at));
    body.innerHTML = `${stageNote()}${canDraftAgreements() ? `<div class="row" style="justify-content:flex-end;margin-bottom:10px"><button class="btn btn-primary btn-sm" id="na">${icon('plus')} Generate agreement</button></div>` : ''}
      ${(data || []).length ? `<table class="t"><tbody>${data.map((g) => `<tr class="click" onclick="location.hash='#/agreements/${g.id}'"><td><b>${esc(g.number)}</b><br><small style="color:var(--muted)">${esc(AGR_TYPE[g.type])}</small></td>
        <td>${agrBadge(g.status)}</td><td>${g.client_signed_at ? 'Signed ' + fmtDate(g.client_signed_at) : fmtDate(g.created_at)}</td></tr>`).join('')}</tbody></table>`
      : '<div class="empty">No agreements yet. An Initial Consultation Agreement is required before paid advice, and a Retainer Agreement for representation.</div>'}`;
    body.querySelector('#na')?.addEventListener('click', () => newAgreement({ contactId: id }));
  }
  async function dealsTab() {
    const { data } = await db.from('deals').select('*, items(name)').eq('contact_id', id).order('created_at', { ascending: false });
    body.innerHTML = `${edit ? `<div class="row" style="justify-content:flex-end;margin-bottom:10px"><button class="btn btn-primary btn-sm" id="nd">${icon('plus')} New deal</button></div>` : ''}
      ${(data || []).length ? `<table class="t"><tbody>${data.map((d) => `<tr class="click" data-d="${d.id}"><td><b>${esc(d.title)}</b><br><small style="color:var(--muted)">${esc(d.items?.name || '')}</small></td>
        <td>${dealBadge(d.stage)}</td><td>${d.expected_close ? fmtDate(d.expected_close) : ''}</td><td style="text-align:right"><b>${money(d.value)}</b></td></tr>`).join('')}</tbody></table>` : '<div class="empty">No deals yet.</div>'}`;
    body.querySelector('#nd')?.addEventListener('click', () => editDeal({}, { contactId: id }));
    body.querySelectorAll('[data-d]').forEach((tr) => (tr.onclick = () => editDeal(data.find((d) => d.id === tr.dataset.d))));
  }
  async function casesTab() {
    const { data: all } = await db.from('cases').select('*').eq('contact_id', id).order('created_at', { ascending: false });
    const data = (all || []).filter((k) => inWin(k.opened_on || k.created_at));
    body.innerHTML = `${stageNote()}${edit ? `<div class="row" style="justify-content:flex-end;margin-bottom:10px"><button class="btn btn-primary btn-sm" id="nc">${icon('plus')} Open case</button></div>` : ''}
      ${(data || []).length ? `<table class="t"><tbody>${data.map((k) => `<tr class="click" onclick="location.hash='#/cases/${k.id}'"><td><b>${esc(k.case_number)}</b><br><small style="color:var(--muted)">${esc(k.title)}</small></td>
        <td>${caseBadge(k.status)}</td><td>${k.deadline ? 'Deadline ' + fmtDate(k.deadline) : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No cases yet.</div>'}`;
    body.querySelector('#nc')?.addEventListener('click', () => editCase({}, { contactId: id }));
  }
  async function billingTab() {
    const [{ data: iv0 }, { data: tr0 }] = await Promise.all([
      db.from('invoices').select('*').eq('contact_id', id).order('issue_date', { ascending: false }),
      db.from('trust_transactions').select('*').eq('contact_id', id).order('txn_date', { ascending: false })]);
    await markHeld(iv0 || []);
    const iv = (iv0 || []).filter((i) => inStageM('invoice', i, i.issue_date)), tr = (tr0 || []).filter((t) => inStageM('trust', t, t.txn_date));
    const mg = can('finance.manage');
    // totals for the stage shown (or the whole file)
    const live = iv.filter((i) => i.status !== 'void' && i.status !== 'draft');
    const tIn = tr.filter((t) => t.type === 'deposit').reduce((a, t) => a + +t.amount, 0), tOut = tr.filter((t) => t.type !== 'deposit').reduce((a, t) => a + +t.amount, 0);
    const totals = `<div class="fs-tot"><div><small>Billed</small><b>${money(live.reduce((a, i) => a + +i.total, 0))}</b></div><div><small>Paid</small><b>${money(live.reduce((a, i) => a + +(i.amount_paid || 0), 0))}</b></div>
      <div><small>Balance owing</small><b>${money(live.reduce((a, i) => a + +i.balance, 0))}</b></div><div><small>Into trust</small><b>${money(tIn)}</b></div>${tOut ? `<div><small>Out of trust</small><b>${money(tOut)}</b></div>` : ''}</div>
      <style>.fs-tot{display:flex;gap:10px;flex-wrap:wrap;margin:0 0 12px}.fs-tot>div{flex:1;min-width:120px;border:1px solid #E4DAC6;border-radius:10px;padding:8px 12px;background:#fff}.fs-tot small{display:block;color:#667085;font-size:12px}.fs-tot b{font-size:16px;color:#0B2A5C}</style>`;
    body.innerHTML = `${stageNote()}${totals}${mg ? `<div class="row" style="justify-content:flex-end;margin-bottom:10px">
        ${edit ? `<button class="btn btn-sm" id="free" title="Pro bono, free consultation or fee waived: closes the Payment step">${icon('heart')} Free / pro bono</button>` : ''}
        <button class="btn btn-sm" id="tdep">${icon('lock')} Retainer into trust</button><button class="btn btn-sm" id="rp">${icon('check')} Receive payment</button>
        <button class="btn btn-primary btn-sm" id="ni">${icon('plus')} New invoice</button></div>` : ''}
      <div id="quotesBox"></div>
      <h4 style="color:var(--navy);margin:18px 0 8px">Invoices</h4>
      ${(iv || []).length ? `<table class="t"><tbody>${iv.map((i) => `<tr class="click" onclick="location.hash='#/invoices/${i.id}'"><td><b>${esc(i.number)}</b><br><small style="color:var(--muted)">${fmtDate(i.issue_date)}</small></td>
        <td>${invoiceBadge(i)}</td><td style="text-align:right">${money(i.total)}</td><td style="text-align:right">${i.status === 'void' ? '' : 'Bal ' + money(i.balance)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty" style="padding:16px">No invoices.</div>'}
      <h4 style="color:var(--navy);margin:18px 0 8px">Trust transactions</h4>
      ${(tr || []).length ? `<table class="t"><tbody>${tr.map((t) => `<tr><td>${fmtDate(t.txn_date)}</td><td>${t.type === 'deposit' ? 'Retainer deposited' : 'Refund'}</td><td style="text-align:right">${money(t.amount)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty" style="padding:16px">No trust activity. Payments from trust appear in Payments.</div>'}`;
    (await import('../practice.js')).quotesPanel(body.querySelector('#quotesBox'), id);
    body.querySelector('#ni')?.addEventListener('click', () => newInvoice(id));
    body.querySelector('#rp')?.addEventListener('click', () => receivePayment(id));
    body.querySelector('#tdep')?.addEventListener('click', () => trustTxn('deposit', id));
    body.querySelector('#free')?.addEventListener('click', async () => (await import('../journey.js')).markFree(c, rerender));
  }
  async function tasksTab() {
    const { data } = await db.from('tasks').select('*').eq('contact_id', id).order('done').order('due_date', { nullsFirst: false });
    body.innerHTML = `<div class="row" style="justify-content:flex-end;margin-bottom:10px"><button class="btn btn-primary btn-sm" id="newTask">${icon('plus')} Add task</button></div>
      ${(data || []).map((t) => `<div class="check ${t.done ? 'done' : ''}"><input type="checkbox" data-id="${t.id}" ${t.done ? 'checked' : ''} aria-label="Done">
        <div style="flex:1"><div class="title" style="font-weight:600">${esc(t.title)}</div>
        <small style="color:${!t.done && t.due_date && t.due_date < today() ? 'var(--red)' : 'var(--muted)'}">${t.due_date ? 'Due ' + fmtDate(t.due_date) : 'No due date'} · ${esc(staffName(t.assigned_to))}</small></div>${priorityBadge(t.priority)}</div>`).join('')
        || '<div class="empty">No tasks for this contact.</div>'}`;
    body.querySelectorAll('input[type=checkbox]').forEach((cb) => (cb.onchange = async () => {
      const { error: er } = await db.from('tasks').update({ done: cb.checked, done_at: cb.checked ? new Date().toISOString() : null }).eq('id', cb.dataset.id);
      if (er) return fail(er);
      window.dispatchEvent(new Event('refresh-counts')); showTab();
    }));
    body.querySelector('#newTask').onclick = addTask;
  }
  function addTask() {
    modal({
      title: 'Add task',
      body: `<div class="field"><label>Task</label><input class="input" id="tt"></div>
        <div class="row-2"><div class="field"><label>Due date</label><input class="input" type="date" id="td" value="${today()}"></div>
        <div class="field"><label>Priority</label><select class="input" id="tp"><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option><option value="low">Low</option></select></div></div>
        <div class="field"><label>Assign to</label><select class="input" id="ta">${staffOptions(state.profile.id, { blank: 'Me' })}</select></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Add task', cls: 'btn-primary', onClick: async (m) => {
        const title = m.querySelector('#tt').value.trim(); if (!title) throw new Error('Enter a task name.');
        const { error: er } = await db.from('tasks').insert({ title, contact_id: id, due_date: m.querySelector('#td').value || null,
          priority: m.querySelector('#tp').value, assigned_to: m.querySelector('#ta').value || state.profile.id, created_by: state.profile.id });
        if (er) throw er; toast('Task added'); window.dispatchEvent(new Event('refresh-counts')); if (tab === 'tasks') showTab();
      } }],
    });
  }
  async function assessmentsTab() {
    const pw = await import('./pathways.js');
    const [{ data }, { data: pas }] = await Promise.all([
      can('intake.view') ? db.from('intake_submissions').select('id, triage_level, status, created_at, source').eq('contact_id', id).order('created_at', { ascending: false }) : { data: null },
      can('pathway.view') ? db.from('pathway_assessments').select('id, number, status, top_route, urgent_flags, updated_at, updated_by, created_by').eq('contact_id', id).order('created_at', { ascending: false }) : { data: null }]);
    const pathHtml = pas ? `<div class="row" style="justify-content:space-between;margin-bottom:8px"><h4 style="margin:0">Pathway assessments</h4>
        ${can('pathway.edit') ? `<button class="btn btn-sm btn-gold" id="newPa">${icon('plus')} New pathway assessment</button>` : ''}</div>
      ${pas.length ? pw.pathwayRows(pas, false) : '<div class="empty" style="padding:14px">None yet. Start one once the Initial Consultation Agreement is signed.</div>'}` : '';
    const intakeHtml = data ? `<h4 style="margin:${pas ? '22px' : '0'} 0 8px">Intake assessments</h4>${data.length ? `<table class="t"><tbody>${data.map((s) => `<tr class="click" onclick="location.hash='#/assessments/${s.id}'">
      <td>${triageBadge(s.triage_level)}</td><td>${fmtDateTime(s.created_at)}</td><td>${esc(s.status.replace('_', ' '))}</td><td>${s.source === 'staff' ? 'Staff' : 'Website'}</td></tr>`).join('')}</tbody></table>`
      : `<div class="empty">No intake assessments yet. <a href="#/assessments/new">Start one</a></div>`}` : '';
    body.innerHTML = pathHtml + intakeHtml;
    body.querySelector('#newPa')?.addEventListener('click', () => pw.startPathway({ contactId: id }).catch(fail));
    pw.wirePathwayDelete(body, assessmentsTab);
  }
}
