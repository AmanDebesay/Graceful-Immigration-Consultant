import { db, state, can, canDraftAgreements, esc, icon, STAGES, triageBadge, priorityBadge, staffName, staffOptions, fmtDate, fmtDateTime, timeAgo,
  modal, confirmBox, toast, fail, today, SERVICE_LABEL, initials, rpc, callFn, clientAvatar } from '../core.js';
import { money, invoiceBadge, newInvoice, receivePayment, trustTxn } from '../fin.js';
import { logActivity, editDeal, editCase, dealBadge, caseBadge, ACT_LABEL, ACT_ICON, composeEmail } from '../crm.js';

export async function render(el, [id], { setTitle }) {
  const { data: c, error } = await db.from('contacts').select('*, companies(id, name)').eq('id', id).single();
  if (error) { el.innerHTML = '<div class="alert err">Contact not found.</div>'; return; }
  setTitle(`<span class="cx-title">${icon('maple')}<span>${esc(c.full_name)}</span></span>`, true);
  const edit = can('crm.edit'), fin = can('finance.view');
  let tab = sessionStorage.getItem('gi_contact_tab') || 'activity';
  const [{ data: openDeals }, money360] = await Promise.all([
    db.from('deals').select('value, stage').eq('contact_id', id),
    fin ? Promise.all([db.from('invoices').select('balance, status, total').eq('contact_id', id), rpc('trust_balance', { p_contact: id }).catch(() => 0)]) : [null, null],
  ]);
  const [invs, trust] = money360 || [];
  const owing = (invs?.data || []).filter((i) => ['open', 'partial'].includes(i.status)).reduce((s, i) => s + +i.balance, 0);
  const billed = (invs?.data || []).filter((i) => i.status !== 'void' && i.status !== 'draft').reduce((s, i) => s + +i.total, 0);

  // In the order of the client's journey: overview | before the retainer | the case | keeping in touch (null = a divider)
  const TABS = [['activity', 'Activity', 'pulse'], ['known', 'What we<br>know', 'idcard'], ...(state.profile.role === 'owner' ? [['assess', 'Assess<br>case', 'sparkle']] : []), null,
    ...(can('intake.view') || can('pathway.view') ? [['assessments', 'Intake &<br>assessments', 'bars']] : []), ['agreements', 'Agreements', 'pen'], ...(fin ? [['billing', 'Billing', 'coins']] : []), null,
    ['cases', 'Cases', 'briefcase'], ['file', 'File', 'folder'], ['forms', 'Forms', 'note'], ...(can('documents.view') ? [['documents', 'Documents', 'file']] : []),
    ...(can('letters.view') ? [['letters', 'Letters', 'mail']] : []), ['deadlines', 'Deadlines<br>& IRCC', 'calendar'], null,
    ['emails', 'Emails', 'mail'], ['tasks', 'Tasks', 'checksq'], ['portal', 'Portal', 'monitor'], ['deals', 'Deals', 'handshake']];
  // Always shown; the rest appear when this client's service needs them or they have records, or under More
  const CORE = ['activity', 'known', 'assess', 'agreements', 'billing', 'documents', 'emails'];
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
      ${can('crm.delete') ? `<button class="cx-btn" id="delBtn" aria-label="Delete">${icon('trash')}</button>` : ''}
    </div>
    <div class="detail">
      <div class="grid" style="gap:16px">
        <div class="cx-prof">
          <div class="cx-head">${clientAvatar(c, 'cx-av')}
            <div><h2>${esc(c.full_name)}</h2>
              <small>${c.job_title ? esc(c.job_title) + (c.companies ? ' at ' : '') : ''}${c.companies ? `<a href="#/companies/${c.companies.id}">${esc(c.companies.name)}</a>` : ''}${!c.job_title && !c.companies ? 'Added ' + fmtDate(c.created_at) + ' · ' + esc(c.source) : ''}</small>
              <div class="cx-pills">${c.priority ? triageBadge(c.priority) : ''}${c.last_activity_at ? `<span class="cx-pill">${icon('clock')} Last contact ${timeAgo(c.last_activity_at)}</span>` : ''}</div></div></div>
          <div class="cx-body">
            <div class="cx-field">${icon('idcard')}<div class="field"><label>Lifecycle stage</label><select class="input" id="stage" ${edit ? '' : 'disabled'}>
              ${STAGES.map(([k, l]) => `<option value="${k}" ${k === c.stage ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
            <div class="cx-field">${icon('user')}<div class="field"><label>Owner</label><select class="input" id="assign" ${edit ? '' : 'disabled'}>${staffOptions(c.assigned_to)}</select></div></div>
            ${kv('mail', 'Email', c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : '—')}${kv('phone', 'Phone', esc(c.phone || '—'))}
            <a href="#" id="allDetails" style="display:block;margin-top:10px;font-size:13px;font-weight:600">${icon('idcard')} All details in What we know →</a>
          </div></div>
        <div class="cx-money">${tile('handshake', 'Open deals', money((openDeals || []).filter((d) => !['won', 'lost'].includes(d.stage)).reduce((s, d) => s + +d.value, 0)))}
          ${fin ? tile('file', 'Total billed', money(billed)) + tile('wallet', 'Balance owing', money(owing), owing > 0) + tile('shield', 'Held in trust', money(trust)) : ''}</div>
      </div>
      <div class="cx-main">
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
    const d = document.createElement('div'); d.className = 'dropdown'; d.style.left = '0'; d.style.right = 'auto';
    const items = [[can('crm.edit'), 'deal', 'trend', 'Deal'], [can('crm.edit'), 'case', 'briefcase', 'Case'], [canDraftAgreements(), 'agr', 'file', 'Agreement'], [can('finance.manage'), 'inv', 'file', 'Invoice'],
      [can('finance.manage'), 'pay', 'check', 'Payment received'], [can('finance.manage'), 'trust', 'lock', 'Retainer into trust'], [can('finance.manage'), 'quote', 'dollar', 'Quote'], [can('crm.edit'), 'corr', 'mail', 'IRCC letter / correspondence'], [can('crm.edit'), 'dl', 'clock', 'Deadline'], [true, 'task', 'checksq', 'Task']].filter((x) => x[0]);
    d.innerHTML = items.map(([, k, ic, l]) => `<button data-n="${k}">${icon(ic)} ${l}</button>`).join('');
    e.currentTarget.parentElement.appendChild(d);
    d.onclick = (ev) => {
      const k = ev.target.closest('[data-n]')?.dataset.n; d.remove();
      ({ agr: async () => (await import('./agreements.js')).newAgreement({ contactId: id }), deal: () => editDeal({}, { contactId: id }), case: () => editCase({}, { contactId: id }), inv: () => newInvoice(id), pay: () => receivePayment(id),
        trust: () => trustTxn('deposit', id), task: () => addTask(),
        quote: async () => (await import('../practice.js')).quoteEditor({ contactId: id }).then(() => tab === 'billing' && showTab()),
        corr: async () => { const f = await import('./file.js'); const { data: ks } = await db.from('cases').select('id, case_number, title').eq('contact_id', id); f.logCorrespondence({ contact: c, cases: ks || [], done: () => tab === 'deadlines' && showTab() }); },
        dl: async () => { const f = await import('./file.js'); const { data: ks } = await db.from('cases').select('id, case_number, title').eq('contact_id', id); f.deadlineModal({ contactId: id, cases: ks || [], done: () => tab === 'deadlines' && showTab() }); } })[k]?.();
    };
    setTimeout(() => document.addEventListener('click', () => d.remove(), { once: true }));
  };
  el.querySelector('#stage').onchange = (e) => {
    if (e.target.value !== 'abandoned') return update({ stage: e.target.value }, 'Stage updated');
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
  const rerender = () => render(el, [id], { setTitle });
  window.addEventListener('crm-changed', rerender, { once: true });
  window.addEventListener('books-changed', rerender, { once: true });
  showTab();
  // The client's journey above the tabs: click a step to open its tab.
  import('../journey.js').then(({ journeyBar }) => journeyBar(el.querySelector('#journey'), c, {
    onTabs: (set) => { set.forEach((k) => needed.add(k)); fitTabs(tabs.querySelector('[data-more]').classList.contains('on')); },
    openTab: (k) => { if (!tabs.querySelector(`[data-k="${k}"]`)) return; tab = k; sessionStorage.setItem('gi_contact_tab', tab); fitTabs(false); showTab(); tabs.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } })).catch((e) => console.warn('journey', e));

  async function showTab() {
    tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.k === tab));
    body.innerHTML = '<div class="loading" style="min-height:120px"><div class="spin"></div></div>';
    ({ file: async () => (await import('./file.js')).filePanel(body, c), deadlines: async () => (await import('./file.js')).deadlinesPanel(body, c), forms: async () => (await import('./file.js')).formsPanel(body, c),
      emails: emailsTab, documents: documentsTab, agreements: agreementsTab, letters: async () => (await import('./letters.js')).lettersPanel(body, id), activity: activityTab, deals: dealsTab, cases: casesTab, billing: billingTab, tasks: tasksTab, assessments: assessmentsTab,
      portal: async () => (await import('./portal-inbox.js')).portalPanel(body, c),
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
    ].sort((a, b) => new Date(b.at) - new Date(a.at));
    body.innerHTML = `${edit ? `<div style="margin-bottom:18px"><textarea class="input" id="nb" placeholder="Quick note… (call summary, advice given, next steps)"></textarea>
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
    const { data } = await db.from('agreements').select('id, number, type, status, created_at, client_signed_at').eq('contact_id', id).order('created_at', { ascending: false });
    body.innerHTML = `${canDraftAgreements() ? `<div class="row" style="justify-content:flex-end;margin-bottom:10px"><button class="btn btn-primary btn-sm" id="na">${icon('plus')} Generate agreement</button></div>` : ''}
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
    const { data } = await db.from('cases').select('*').eq('contact_id', id).order('created_at', { ascending: false });
    body.innerHTML = `${edit ? `<div class="row" style="justify-content:flex-end;margin-bottom:10px"><button class="btn btn-primary btn-sm" id="nc">${icon('plus')} Open case</button></div>` : ''}
      ${(data || []).length ? `<table class="t"><tbody>${data.map((k) => `<tr class="click" onclick="location.hash='#/cases/${k.id}'"><td><b>${esc(k.case_number)}</b><br><small style="color:var(--muted)">${esc(k.title)}</small></td>
        <td>${caseBadge(k.status)}</td><td>${k.deadline ? 'Deadline ' + fmtDate(k.deadline) : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No cases yet.</div>'}`;
    body.querySelector('#nc')?.addEventListener('click', () => editCase({}, { contactId: id }));
  }
  async function billingTab() {
    const [{ data: iv }, { data: tr }] = await Promise.all([
      db.from('invoices').select('*').eq('contact_id', id).order('issue_date', { ascending: false }),
      db.from('trust_transactions').select('*').eq('contact_id', id).order('txn_date', { ascending: false })]);
    const mg = can('finance.manage');
    body.innerHTML = `${mg ? `<div class="row" style="justify-content:flex-end;margin-bottom:10px">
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
