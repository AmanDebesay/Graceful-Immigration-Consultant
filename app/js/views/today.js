// Today: everything that needs you, most urgent first, each with a one-click action. Calls to return, deadlines this week,
// your tasks, agreements waiting, earned fees to move from trust, client updates ready to send (owner), new IRCC emails (owner)
// and money checks (finance): client account short, e-Transfers waiting for a receipt, card money at Stripe and where its
// payout goes, and bank accounts to reconcile for last month.
import { db, state, can, esc, icon, fmtDate, timeAgo, toast, fail, callFn, modal, rpc } from '../core.js';

const CSS = `<style>
.td-head{color:#fff;margin-bottom:16px}.td-kick{display:inline-flex;gap:6px;align-items:center;color:#F2C462;font-weight:800;letter-spacing:.1em;font-size:12px;text-transform:uppercase}.td-kick svg{width:16px;height:16px}
.td-start{display:inline-flex;gap:6px;align-items:center;margin-top:10px;font-size:12.5px;color:#E9D8AE;cursor:pointer}
.pro .td-kick{color:var(--accent)}.pro .td-start{color:var(--muted)}.td-head h2{font-family:var(--serif);font-size:28px;margin:4px 0}.td-head p{margin:0;color:#E9D8AE}
.td-chips{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.td-chip{display:inline-flex;gap:6px;align-items:center;padding:6px 12px;border-radius:999px;background:rgba(255,255,255,.1);color:#fff;font-size:13px;font-weight:600;text-decoration:none;border:1px solid rgba(255,255,255,.18)}
.td-chip b{font-size:15px}.td-chip.r{background:rgba(217,45,32,.25);border-color:rgba(255,120,110,.5)}.td-chip.ok{background:rgba(18,183,106,.2)}
.td-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(380px,1fr));gap:16px}
.td-card{background:#FFFEFB;border:1px solid #EBD39A;border-radius:18px;box-shadow:0 12px 28px rgba(0,0,0,.18);color:#1C2333;overflow:hidden;animation:tdIn .35s ease both}
.td-card h3{display:flex;gap:8px;align-items:center;margin:0;padding:14px 16px 10px;font-family:var(--serif);font-size:17px;color:#0B2A5C}.td-card h3 svg{width:18px;height:18px;color:#B8861F}
.td-card h3 .n{margin-left:auto;font:700 12px var(--sans);background:#F2F4F7;color:#475467;border-radius:999px;padding:2px 9px}.td-card h3 .n.r{background:#FEE4E2;color:#B42318}
.td-row{display:flex;gap:10px;align-items:center;padding:9px 16px;border-top:1px solid #F2EBDD}.td-row:hover{background:#FFF8E8}
.td-row .m{flex:1;min-width:0}.td-row .m b{display:block;font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.td-row .m small{color:#667085;font-size:12px}
.td-row .acts{display:flex;gap:6px;flex:none}.td-ok{padding:14px 16px;color:#067647;font-weight:600;display:flex;gap:6px;align-items:center}.td-ok svg{width:16px;height:16px}
.td-due{font-size:11px;font-weight:800;border-radius:6px;padding:2px 6px;flex:none}.td-due.r{background:#FEE4E2;color:#B42318}.td-due.y{background:#FEF0C7;color:#B54708}.td-due.g{background:#ECFDF3;color:#067647}
@keyframes tdIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@media (max-width:640px){.td-grid{grid-template-columns:1fr}}
</style>`;

const day = (n = 0) => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Edmonton' });
const days = (d) => Math.round((new Date(d + 'T12:00:00') - new Date(day() + 'T12:00:00')) / 864e5);
const due = (d) => { const n = days(d); return `<span class="td-due ${n < 0 ? 'r' : n <= 2 ? 'y' : 'g'}">${n < 0 ? `${-n}d late` : n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `${n} days`}</span>`; };
const q = (on, p) => (on ? p.then((r) => r.data || []).catch(() => []) : Promise.resolve([]));

export async function render(el) {
  const me = state.profile.id, owner = state.profile.role === 'owner', crm = can('crm.view'), fin = can('finance.view');
  const hour = +new Date().toLocaleString('en-CA', { timeZone: 'America/Edmonton', hour: 'numeric', hour12: false });
  el.innerHTML = `${CSS}<div class="td-head"><span class="td-kick">${icon('sun')} Today</span>
    <h2>Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, ${esc((state.profile.full_name || '').split(' ')[0])}</h2>
    <p>${new Date().toLocaleDateString('en-CA', { timeZone: 'America/Edmonton', weekday: 'long', month: 'long', day: 'numeric' })} · everything that needs you, most urgent first.</p><div class="td-chips" id="chips"></div>
    <label class="td-start"><input type="checkbox" id="startToday" ${localStorage.getItem('gi_start') === 'today' ? 'checked' : ''}> Open the dashboard on Today</label></div>
    <div id="tdBar"></div><div class="td-grid" id="grid"><div class="loading"><div class="spin"></div>Gathering your day…</div></div>`;
  const [calls, dls, tasks, agrs, trust, invs, drafts, appts, tt] = await Promise.all([
    q(crm, db.from('calls').select('id, occurred_at, direction, status, from_number, to_number, caller_name, called_back_at, category, contact_id').gte('occurred_at', new Date(Date.now() - 21 * 864e5).toISOString()).order('occurred_at', { ascending: false }).limit(500)),
    q(crm, db.from('deadlines').select('id, title, due_on, owner, contact_id, contacts(full_name)').eq('done', false).lte('due_on', day(7)).order('due_on').limit(30)),
    q(true, db.from('tasks').select('id, title, due_date, priority, contact_id, link, contacts(full_name)').eq('done', false).eq('assigned_to', me).lte('due_date', day(1)).order('due_date').limit(30)),
    q(can('agreements.manage') || crm, db.from('agreements').select('id, number, status, sent_at, client_signed_at, copy_sent_at, contacts(full_name)').in('status', ['sent', 'viewed', 'signed']).order('sent_at', { ascending: false }).limit(80)),
    q(fin, db.from('tasks').select('id, title, details, due_date, contact_id').like('auto_key', 'trust:%').not('auto_key', 'like', 'trust:weekly:%').eq('done', false).order('created_at')),
    q(fin, db.from('invoices').select('id, number, due_date, balance, status, contact_id, contacts(full_name)').in('status', ['open', 'partial']).order('due_date').limit(40)),
    q(owner, db.from('client_update_drafts').select('id, subject, body, contact_id, case_id, created_at, contacts(full_name, email)').eq('status', 'draft').order('created_at')),
    q(crm, db.from('appointments').select('id, title, kind, starts_at, meeting_link, contact_id').gte('starts_at', new Date().toISOString()).lt('starts_at', new Date(day(1) + 'T23:59:00').toISOString()).order('starts_at')),
    fin ? rpc('trust_transfers_due').catch(() => null) : Promise.resolve(null),
  ]);
  if (!el.isConnected) return;

  // Missed calls still open: no later call with the same number (ours, or an answered one), not marked called back
  const key = (n) => String(n || '').replace(/\D/g, '').slice(-10);
  const later = new Map();
  for (const c of calls) if (c.direction === 'outbound' || c.status === 'answered') { const k = key(c.direction === 'outbound' ? c.to_number : c.from_number), t = +new Date(c.occurred_at); if (k && (later.get(k) || 0) < t) later.set(k, t); }
  const seen = new Set();
  const back = calls.filter((c) => c.direction === 'inbound' && ['missed', 'voicemail'].includes(c.status) && !c.called_back_at && !['spam', 'wrong_number', 'personal'].includes(c.category)
    && !((later.get(key(c.from_number)) || 0) > +new Date(c.occurred_at)) && !seen.has(key(c.from_number) || c.id) && seen.add(key(c.from_number) || c.id));
  const waitSign = agrs.filter((a) => a.status !== 'signed'), noCopy = agrs.filter((a) => a.status === 'signed' && !a.copy_sent_at);

  const slug = (t) => t.toLowerCase().replace(/<[^>]+>|&[a-z]+;/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const card = (ico, title, n, body, red) => `<div data-card="${slug(title)}"><section class="td-card"><h3>${icon(ico)}${title}<span class="n${red && n ? ' r' : ''}">${n}</span></h3>${body}</section></div>`;
  const ok = (t) => `<div class="td-ok">${icon('check')} ${t}</div>`;
  const row = (main, sub, acts = '', lead = '') => `<div class="td-row">${lead}<div class="m"><b>${main}</b><small>${sub}</small></div><div class="acts">${acts}</div></div>`;
  const cards = [];
  if (crm) cards.push([back.length * 3, card('phone', 'Calls to return', back.length, back.slice(0, 8).map((c) => row(esc(c.caller_name || c.from_number || 'Unknown'), `${c.status === 'voicemail' ? 'Voicemail' : 'Missed'} · ${timeAgo(c.occurred_at)}`,
    `${c.from_number ? `<a class="btn btn-sm btn-gold" href="tel:${esc(c.from_number)}">${icon('phone')} Call</a>` : ''}<button class="btn btn-sm" data-called="${c.id}">Done</button>`)).join('') + (back.length > 8 ? `<div class="td-row"><a href="#/calls">All ${back.length} in Call back →</a></div>` : '') || ok('No calls waiting'), true)]);
  if (crm) cards.push([dls.filter((d) => days(d.due_on) <= 2).length * 4, card('clock', 'Deadlines this week', dls.length, dls.slice(0, 8).map((d) => row(esc(d.title), `${esc(d.contacts?.full_name || '')} · ${d.owner === 'client' ? 'client must act' : d.owner === 'ircc' ? 'waiting on IRCC' : 'we must act'} · ${fmtDate(d.due_on)}`,
    `<a class="btn btn-sm" href="#/contacts/${d.contact_id}">Open</a><button class="btn btn-sm" data-dl="${d.id}">Done</button>`, due(d.due_on))).join('') || ok('No deadlines in the next 7 days'), true)]);
  cards.push([tasks.filter((t) => t.due_date && days(t.due_date) < 0).length * 2 + tasks.length, card('checksq', 'Your tasks', tasks.length, tasks.slice(0, 10).map((t) => row(esc(t.title), `${esc(t.contacts?.full_name || '')}${t.due_date ? ' · due ' + fmtDate(t.due_date) : ''}`,
    `${t.link || t.contact_id ? `<a class="btn btn-sm" href="${esc(t.link || `#/contacts/${t.contact_id}`)}">Open</a>` : ''}<button class="btn btn-sm" data-later="task:${t.id}" title="Move it to a later day">Later</button><button class="btn btn-sm" data-task="${t.id}">Done</button>`, t.due_date ? due(t.due_date) : '')).join('') || ok('Nothing due today'))]);
  if (agrs.length || can('agreements.manage')) cards.push([noCopy.length * 2 + waitSign.length, card('pen', 'Agreements waiting', waitSign.length + noCopy.length,
    noCopy.map((a) => row(`${esc(a.number)} · ${esc(a.contacts?.full_name || '')}`, 'Signed: give the client their copy', `<a class="btn btn-sm btn-gold" href="#/agreements/${a.id}">Send copy</a>`)).join('')
    + waitSign.slice(0, 6).map((a) => row(`${esc(a.number)} · ${esc(a.contacts?.full_name || '')}`, `${a.status === 'viewed' ? 'Opened, not signed' : 'Not opened yet'} · sent ${timeAgo(a.sent_at)}`, `<a class="btn btn-sm" href="#/agreements/${a.id}">Remind</a>`)).join('') || ok('Nothing waiting for a signature'))]);
  if (fin) cards.push([trust.length * 3, card('coins', 'Earned fees to move from trust', trust.length, trust.map((t) => row(esc(t.title.replace(/^Move earned fees from trust: /, '')), esc((t.details || '').split('\n')[0]), `<a class="btn btn-sm btn-gold" href="#/contacts/${t.contact_id}">Invoice</a>`, t.due_date ? due(t.due_date) : '')).join('') || ok('No earned fees waiting'), true)]);
  if (fin) {
    const late = invs.filter((i) => i.due_date && days(i.due_date) < 0), owed = invs.reduce((s, i) => s + +i.balance, 0);
    const m$ = (n) => Number(n || 0).toLocaleString('en-CA', { style: 'currency', currency: 'CAD' });
    cards.push([late.length * 2, card('dollar', 'Unpaid invoices', invs.length, invs.slice(0, 8).map((i) => row(`${esc(i.number || 'Invoice')} · ${esc(i.contacts?.full_name || '')}`,
      `${m$(i.balance)} owing${i.status === 'partial' ? ' (part paid)' : ''}`, `<a class="btn btn-sm" href="#/invoices/${i.id}">Open</a>`, i.due_date ? due(i.due_date) : '')).join('')
      + (invs.length > 8 ? `<div class="td-row"><div class="m"><small>${invs.length - 8} more · ${m$(owed)} owing in all</small></div><div class="acts"><a class="btn btn-sm" href="#/invoices">All invoices</a></div></div>` : '')
      || ok('No unpaid invoices'), true)]);
    const bank = tt?.to_bank || [], tb = bank.reduce((s, r) => s + +r.amount, 0);
    if (bank.length) cards.push([bank.length * 3, card('route', 'Move at the bank: trust → operating', bank.length, bank.slice(0, 6).map((r) => row(`${m$(r.amount)} · ${esc(r.client)}`,
      `Taken from trust in the books ${fmtDate(r.date)}${r.number ? ` · ${esc(r.number)}` : ''}. Do the transfer at the bank, then mark it.`)).join('')
      + `<div class="td-row"><div class="m"><b>${m$(tb)} in all</b><small>Mark each one as moved on the Trust page</small></div><div class="acts"><a class="btn btn-sm btn-gold" href="#/trust">Open Trust</a></div></div>`, true)]);
  }
  if (owner) cards.push([drafts.length * 2, card('mail', 'Client updates to send', drafts.length, drafts.map((d) => row(esc(d.subject), `${esc(d.contacts?.full_name || '')} · ${esc(d.contacts?.email || 'no email')}`,
    `<button class="btn btn-sm btn-gold" data-upd="${d.id}">Review &amp; send</button><button class="btn btn-sm" data-skip="${d.id}">Skip</button>`)).join('') || ok('No client updates waiting. They are drafted when a case moves to a new stage.'))]);
  if (crm) cards.push([appts.length, card('calendar', 'Appointments today and tomorrow', appts.length, appts.map((a) => row(esc(a.title), new Date(a.starts_at).toLocaleString('en-CA', { timeZone: 'America/Edmonton', weekday: 'short', hour: 'numeric', minute: '2-digit' }),
    a.meeting_link ? `<a class="btn btn-sm btn-gold" href="${esc(a.meeting_link)}" target="_blank" rel="noopener">${icon('video')} Join</a>` : a.contact_id ? `<a class="btn btn-sm" href="#/contacts/${a.contact_id}">Open</a>` : '')).join('') || ok('No appointments today or tomorrow'))]);
  if (fin) cards.push([5, '<div data-card="money"><section class="td-card" id="moneyCard"><h3>' + icon('shield') + 'Money checks<span class="n">…</span></h3><div class="td-ok" style="color:#667085">Checking the books…</div></section></div>']);
  if (owner) cards.push([0, '<div data-card="ircc"><section class="td-card" id="irccCard"><h3>' + icon('globe') + 'New IRCC emails<span class="n">…</span></h3><div class="td-ok" style="color:#667085">Checking your IRCC folder…</div></section></div>']);
  // Most urgent first
  el.querySelector('#grid').innerHTML = cards.sort((a, b) => b[0] - a[0]).map((c) => c[1]).join('');
  // cards can be dragged into any order (remembered for each person)
  import('../sortable-cards.js').then((m) => m.sortableCards(el.querySelector('#grid'), 'today', { bar: el.querySelector('#tdBar') })).catch(() => {});
  const chip = (n, label, href, red) => `<a class="td-chip${n ? red ? ' r' : '' : ' ok'}" href="${href}"><b>${n}</b> ${label}</a>`;
  el.querySelector('#chips').innerHTML = [crm && chip(back.length, 'calls to return', '#/calls', true), crm && chip(dls.length, 'deadlines this week', '#/deadlines', true),
    chip(tasks.length, 'tasks', '#/tasks'), fin && chip(trust.length, 'fees to move', '#/trust', true), fin && chip(invs.filter((i) => i.due_date && days(i.due_date) < 0).length, 'invoices overdue', '#/invoices', true), owner && chip(drafts.length, 'client updates', '#/today')].filter(Boolean).join('');

  el.querySelector('#startToday').onchange = (e) => { if (e.target.checked) localStorage.setItem('gi_start', 'today'); else localStorage.removeItem('gi_start'); toast(e.target.checked ? 'The dashboard will open on Today' : 'The dashboard will open on the main page'); };
  // Later: the task moves to the chosen day
  const snooze = (b) => {
    document.querySelector('.td-later')?.remove();
    const id = b.dataset.later.split(':')[1];
    const menu = document.createElement('div'); menu.className = 'dropdown td-later'; menu.style.cssText = 'position:absolute;right:0;top:100%;z-index:30';
    menu.innerHTML = [[1, 'Tomorrow'], [3, 'In 3 days'], [7, 'Next week']].map(([n, l]) => `<button data-n="${n}">${l}</button>`).join('');
    b.parentElement.style.position = 'relative'; b.parentElement.appendChild(menu);
    const off = (ev) => { if (!menu.contains(ev.target)) { menu.remove(); document.removeEventListener('mousedown', off); } };
    setTimeout(() => document.addEventListener('mousedown', off));
    menu.onclick = async (ev) => {
      const n = +ev.target.closest('[data-n]')?.dataset.n; if (!n) return;
      menu.remove();
      try {
        const { error } = await db.from('tasks').update({ due_date: day(n) }).eq('id', id); if (error) throw error;
        b.closest('.td-row').style.opacity = '.35'; toast(`Moved to ${fmtDate(day(n))}`);
      } catch (err) { fail(err); }
    };
  };
  if (owner) irccCard(el.querySelector('#irccCard'));
  if (fin) moneyCard(el.querySelector('#moneyCard'));
  el.onclick = async (e) => {
    const lt = e.target.closest('[data-later]'); if (lt) return snooze(lt);
    const t = e.target.closest('[data-called],[data-dl],[data-task],[data-upd],[data-skip]'); if (!t) return;
    try {
      if (t.dataset.called) { const { error } = await db.from('calls').update({ called_back_at: new Date().toISOString(), handled_by: me }).eq('id', t.dataset.called); if (error) throw error; }
      if (t.dataset.dl) { const { error } = await db.from('deadlines').update({ done: true, done_at: new Date().toISOString() }).eq('id', t.dataset.dl); if (error) throw error; }
      if (t.dataset.task) { const { error } = await db.from('tasks').update({ done: true, done_at: new Date().toISOString() }).eq('id', t.dataset.task); if (error) throw error; window.dispatchEvent(new Event('refresh-counts')); }
      if (t.dataset.skip) { const { error } = await db.from('client_update_drafts').update({ status: 'skipped', done_at: new Date().toISOString(), done_by: me }).eq('id', t.dataset.skip); if (error) throw error; }
      if (t.dataset.upd) return sendUpdate(drafts.find((d) => d.id === t.dataset.upd), () => render(el));
      t.closest('.td-row').style.opacity = '.35'; t.disabled = true; toast('Done');
    } catch (err) { fail(err); }
  };
}

function sendUpdate(d, done) {
  if (!d?.contacts?.email) return fail(new Error('This client has no email address on file.'));
  modal({ title: `Client update · ${d.contacts.full_name}`, wide: true,
    body: `<p class="dk-muted" style="margin-top:0">Sent from the office mailbox to <b>${esc(d.contacts.email)}</b> and saved on the client's file. Edit anything first.</p>
      <div class="field"><label>Subject</label><input class="input" id="us" value="${esc(d.subject)}"></div>
      <div class="field"><label>Message</label><textarea class="input" id="ub" rows="12">${esc(d.body)}</textarea></div>
      <div class="row" style="gap:8px"><select class="input" id="ul" style="max-width:200px"><option>Tigrinya</option><option>Amharic</option><option>Arabic</option><option>French</option><option>Spanish</option><option>Somali</option><option>Oromo</option></select>
        <button type="button" class="btn btn-sm" id="utr">${icon('globe')} Add a translation below</button><small class="dk-muted">Check it with a native speaker when you can.</small></div>`,
    onOpen: (m) => { m.querySelector('#utr').onclick = async (e) => {
      const b = e.currentTarget; b.disabled = true; b.textContent = 'Translating…';
      try {
        const lang = m.querySelector('#ul').value, r = await callFn('ai-intake', { mode: 'translate', language: lang, subject: m.querySelector('#us').value, body: m.querySelector('#ub').value });
        m.querySelector('#ub').value += `\n\n———— ${lang} ————\n\n${r.body}`;
      } catch (err) { fail(err); }
      b.disabled = false; b.innerHTML = `${icon('globe')} Add a translation below`;
    }; },
    actions: [{ label: 'Cancel' }, { label: 'Send to client', cls: 'btn-gold', onClick: async (m) => {
      const subject = m.querySelector('#us').value.trim(), body = m.querySelector('#ub').value.trim();
      if (!subject || !body) throw new Error('Write a subject and a message.');
      await callFn('comms', { action: 'send', contact_id: d.contact_id, from: 'shared', to: d.contacts.email, subject, body });
      await db.from('client_update_drafts').update({ status: 'sent', subject, body, done_at: new Date().toISOString(), done_by: state.profile.id }).eq('id', d.id);
      toast(`Update sent to ${d.contacts.email}`); done();
    } }] });
}

// Money checks: what this week's bank reconciliation taught. Nothing here changes the books without a click.
async function moneyCard(box) {
  try {
    const h = await rpc('money_health');
    const stripe = Number(h.stripe_waiting) > 0.004 ? await callFn('pay', { action: 'payouts' }).catch(() => null) : null;
    if (!box.isConnected) return;
    const rows = [], money = (n) => Number(n || 0).toLocaleString('en-CA', { style: 'currency', currency: 'CAD' });
    const row = (main, sub, acts = '', red = false) => `<div class="td-row"${red ? ' style="background:#FEF3F2"' : ''}><div class="m"><b${red ? ' style="color:#B42318"' : ''}>${main}</b><small>${sub}</small></div><div class="acts">${acts}</div></div>`;
    if (Number(h.shortfall) > 0.004) rows.push(row(`Client account short by ${money(h.shortfall)}`, `Holds ${money(h.trust_bank)}, owes clients ${money(h.owed_to_clients)}. Put the business's own money in today (s. 8.1).`, '<a class="btn btn-sm btn-gold" href="#/trust">Fix</a>', true));
    (h.negative_clients || []).forEach((c) => rows.push(row(`${esc(c.name)} is below zero in the client account`, `${money(c.balance)}: more was paid out than received (s. 6.3)`, `<a class="btn btn-sm" href="#/contacts/${c.contact_id}">Open</a>`, true)));
    if (+h.etransfers_waiting) rows.push(row(`${h.etransfers_waiting} e-Transfer${+h.etransfers_waiting === 1 ? '' : 's'} waiting for a receipt`, `${money(h.etransfers_waiting_amount)} from the bank emails. Receipt from the list, so the account and amount come from the bank.`, '<a class="btn btn-sm btn-gold" href="#/client-receipts">Receipt</a>'));
    if (Number(h.stripe_waiting) > 0.004) {
      const recorded = new Set(((await db.from('journal_entries').select('memo').ilike('memo', 'Stripe payout po_%')).data || []).map((e) => e.memo.split(' ')[2]));
      const next = (stripe?.payouts || []).find((p) => ['pending', 'in_transit'].includes(p.status));
      const toTrust = (l4) => l4 && stripe?.trust_last4 && String(l4).slice(-3) === String(stripe.trust_last4).slice(-3);
      const where = (l4, bank) => (l4 ? `${bank ? esc(bank) + ' ' : ''}account ending ${esc(l4)}${toTrust(l4) ? ' (the CLIENT account)' : stripe?.operating_last4 && String(l4).slice(-3) === String(stripe.operating_last4).slice(-3) ? ' (operating)' : ''}` : 'bank account not known yet');
      rows.push(row(`${money(h.stripe_waiting)} card money at Stripe`, next ? `Payout of ${money(next.amount)} arrives ${fmtDate(next.arrival)} in the ${where(next.last4, next.bank)}.` : stripe ? `Stripe holds ${money(stripe.pending)} pending, ${money(stripe.available)} available. It pays out to the ${where(stripe.destination)}.` : 'Recorded in the books; paid out to the bank by Stripe a few days after each payment.',
        '<a class="btn btn-sm" href="https://dashboard.stripe.com/payouts" target="_blank" rel="noopener">Stripe</a>'));
      const dest = next?.last4 || stripe?.destination;
      if (dest && stripe?.trust_last4 && !toTrust(dest)) rows.push(row('Stripe pays out to an account that is not the client account', 'Consultation fees paid at booking are the client\'s money until the consultation is held. In Stripe: Settings, Linked accounts and payouts, make the client account the CAD default.', '', true));
      (stripe?.payouts || []).filter((p) => p.status === 'paid' && !recorded.has(p.id)).slice(0, 3).forEach((p) => rows.push(row(`Stripe payout ${money(p.amount)} arrived ${fmtDate(p.arrival)}`, `In the ${where(p.last4, p.bank)}. Record it so the books show the money in the bank.`, `<button class="btn btn-sm btn-gold" data-po="${esc(p.id)}" data-amt="${p.amount}" data-dt="${esc(p.arrival)}" data-to="${toTrust(p.last4) ? 'trust' : 'operating'}">Record</button>`)));
    }
    (h.to_reconcile || []).forEach((a) => rows.push(row(`Reconcile ${esc(a.name)}`, `Not reconciled to ${fmtDate(h.month_end)} yet${a.last ? ` (last: ${fmtDate(a.last)})` : ''}. Import the bank file and match.${/trust/i.test(a.name) || a.code === '1010' ? ' CICC requires the client account every month.' : ''}`, `<a class="btn btn-sm" href="#/banking?a=${a.id}">Reconcile</a>`)));
    const red = rows.filter((r) => r.includes('#FEF3F2')).length;
    box.innerHTML = `<h3>${icon('shield')}Money checks<span class="n${red ? ' r' : ''}">${rows.length}</span></h3>${rows.join('') || `<div class="td-ok">${icon('check')} Client account covered${Number(h.own_funds) > 0.004 ? ` (plus ${money(h.own_funds)} of the business's own money for fees)` : ''}, no e-Transfers waiting, nothing at Stripe, banks reconciled.</div>`}`;
    box.querySelectorAll('[data-po]').forEach((b) => (b.onclick = async () => {
      b.disabled = true;
      try {
        await rpc('stripe_payout_record', { p_payout: b.dataset.po, p_date: b.dataset.dt, p_amount: +b.dataset.amt, p_to: b.dataset.to });
        b.closest('.td-row').style.opacity = '.35';
        toast(b.dataset.to === 'trust' ? 'Payout recorded in the client account. Card money for work already done shows on Trust as the business\'s own money: move it back with Own money for fees.' : 'Payout recorded');
      } catch (e) { b.disabled = false; fail(e); }
    }));
  } catch (e) { if (box.isConnected) box.innerHTML = `<h3>${icon('shield')}Money checks</h3><div class="td-ok" style="color:#667085;font-weight:500">${esc(e.message)}</div>`; }
}

async function irccCard(box) {
  try {
    const mx = (op, p = {}) => callFn('comms', { action: 'mx', op, mailbox: 'me', ...p });
    const f = ((await mx('folders')).folders || []).find((x) => /^ircc$/i.test(x.name || ''));
    if (!box.isConnected) return;
    if (!f) { box.innerHTML = `<h3>${icon('globe')}New IRCC emails</h3><div class="td-ok" style="color:#667085;font-weight:500">Set up the IRCC email folder (Email → Folders &amp; rules) to see new IRCC emails here.</div>`; return; }
    const unread = ((await mx('list', { folder: f.id })).messages || []).filter((m) => !m.isRead).slice(0, 6);
    box.innerHTML = `<h3>${icon('globe')}New IRCC emails<span class="n${unread.length ? ' r' : ''}">${unread.length}</span></h3>${unread.map((m) => `<div class="td-row"><div class="m"><b>${esc(m.subject)}</b><small>${esc(m.fromName || m.from)} · ${timeAgo(m.date)}</small></div>
      <div class="acts"><a class="btn btn-sm btn-gold" href="#/intake?ircc=${encodeURIComponent(m.id)}">${icon('sparkle')} Read with AI</a></div></div>`).join('') || '<div class="td-ok">' + icon('check') + ' No unread IRCC emails</div>'}`;
  } catch (e) { if (box.isConnected) box.innerHTML = `<h3>${icon('globe')}New IRCC emails</h3><div class="td-ok" style="color:#667085;font-weight:500">${esc(e.message)}</div>`; }
}
