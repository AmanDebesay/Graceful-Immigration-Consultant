// Client receipts: a receipt for every payment received (PMT-) and every retainer paid into trust (TRD-).
// Receipts are addressed to whoever paid: the client, or the fee payer named in the agreement / on the invoice.
// The client stays on the receipt as the person the services are for.
import { db, state, can, esc, icon, fmtDate, toast, fail, rpc, modal, today, confirmBox, callFn } from '../core.js';
import { receiptHtml, receiptEmailHtml, receiptPdf } from '../receipt-template.js';
import { money, num, METHOD_LABEL, orgSettings, receivePayment, trustTxn, quickSale, payerFor, downloadCsv, accounts, itemsList, clearFinCache, issueReceipt } from '../fin.js';

export async function render(el, [kind, id] = [], ctx = {}) {
  if (kind === 'combined' && id) return combined(el, id, ctx);
  if (kind && id) return receipt(el, kind, id, ctx);
  return list(el);
}

// ── List ──
async function list(el) {
  const manage = can('finance.manage');
  let filter = 'all', q = '', rows = [];
  el.innerHTML = `<div class="toolbar">
      <div class="seg" id="flt"><button data-f="all">All</button><button data-f="unsent">Not sent yet</button><button data-f="payment">Payments</button><button data-f="trust">Retainers in trust</button></div>
      <input class="input" id="q" placeholder="Search name or number" style="max-width:240px">
      <div class="grow"></div><button class="btn" id="csv">${icon('file')} Export</button>
      ${manage ? `<button class="btn btn-gold" id="issue">${icon('plus')} Issue a receipt</button>` : ''}</div>
    <div class="alert info" style="margin-bottom:14px">Every payment you record gets a receipt here, addressed to whoever paid. When a fee payer (a spouse, parent or employer) pays for a client, the receipt is issued to the payer and names the client as the person the services are for.</div>
    <div id="etr"></div><div id="pend"></div><div id="comb"></div><div class="card"><div class="table-wrap" id="tbl"></div></div>`;
  const picked = new Set();   // "kind:id" of receipts ticked to combine into one

  el.querySelector('#issue')?.addEventListener('click', () => issueReceipt().catch(fail));
  el.querySelector('#flt').onclick = (e) => { if (e.target.dataset.f) { filter = e.target.dataset.f; draw(); } };
  el.querySelector('#q').oninput = (e) => { q = e.target.value.trim().toLowerCase(); draw(); };
  window.addEventListener('books-changed', () => load(), { once: true });

  async function load() {
    const [{ data: pays }, { data: trust }] = await Promise.all([
      db.from('payments').select('id, number, payment_date, amount, method, reference, voided, moved_to_trust, received_from, receipt_sent_at, receipt_pending, contacts(full_name, email), payment_applications(invoices(number, bill_to))')
        .order('payment_date', { ascending: false }).limit(1000),
      db.from('trust_transactions').select('id, number, txn_date, amount, method, reference, received_from, receipt_sent_at, moved_to_payment, contacts(full_name)')
        .eq('type', 'deposit').order('txn_date', { ascending: false }).limit(1000),
    ]);
    rows = [
      ...(pays || []).map((p) => ({ kind: 'payment', id: p.id, number: p.number, date: p.payment_date, amount: p.amount, method: p.method, ref: p.reference, voided: p.voided, moved: !!p.moved_to_trust, sent: p.receipt_sent_at,
        pending: p.receipt_pending && !p.receipt_sent_at && !p.voided, email: p.payment_applications?.find((a) => a.invoices?.bill_to?.email)?.invoices.bill_to.email || p.contacts?.email || '',
        client: p.contacts?.full_name || '', from: p.received_from || p.payment_applications?.find((a) => a.invoices?.bill_to?.name)?.invoices.bill_to.name || p.contacts?.full_name || '',
        what: (p.payment_applications || []).map((a) => a.invoices?.number).filter(Boolean).join(', ') })),
      ...(trust || []).map((t) => ({ kind: 'trust', id: t.id, number: t.number, date: t.txn_date, amount: t.amount, method: t.method, ref: t.reference, voided: !!t.moved_to_payment, moved: !!t.moved_to_payment, sent: t.receipt_sent_at,
        client: t.contacts?.full_name || '', from: t.received_from || t.contacts?.full_name || '', what: 'Retainer held in trust' })),
    ].sort((a, b) => (b.date || '').localeCompare(a.date || '') || String(b.number).localeCompare(String(a.number)));
    draw(); etransfers();
  }
  // e-Transfers found in the payments@ / clientfunds@ emails that have no receipt yet.
  async function etransfers(checked) {
    const box = el.querySelector('#etr');
    if (!manage) return;
    const [{ data: list }, { data: integ }] = await Promise.all([
      db.from('etransfers').select('*, contacts(full_name)').eq('status', 'new').order('received_at', { ascending: false }).limit(100),
      db.from('integration_settings').select('etransfer_checked_at').eq('id', 1).maybeSingle()]);
    const rows = list || [], at = integ?.etransfer_checked_at;
    const acct = (a) => a === 'trust' ? '<span class="badge b-blue">Client (trust) account</span>' : a === 'operating' ? '<span class="badge b-GREEN">Operating account</span>' : '<span class="badge">Not sure: you choose</span>';
    box.innerHTML = `<div class="card" style="margin-bottom:14px"><div class="card-h"><h3>${icon('mail')} New e-Transfers ${rows.length ? `<span class="badge b-RED">${rows.length}</span>` : ''}</h3>
        <small class="dk-muted">${checked || (at ? `From the Interac emails · checked ${fmtDate(at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'From the Interac emails to payments@ and clientfunds@')}</small><div class="grow"></div>
        <button class="btn btn-sm btn-gold" id="etOne" hidden>${icon('check')} One receipt for the ticked</button><button class="btn btn-sm" id="etCheck">${icon('history')} Check email now</button></div>
      ${rows.length ? `<div class="table-wrap"><table class="t"><thead><tr><th title="Tick two or more from the same person for one receipt"></th><th>Received</th><th>From</th><th>Message</th><th>Went into</th><th>Client</th><th style="text-align:right">Amount</th><th></th></tr></thead><tbody>
        ${rows.map((r) => `<tr><td style="width:30px"><input type="checkbox" data-etp="${r.id}" title="Tick two or more for one combined receipt"></td><td>${fmtDate(r.received_at)}</td><td><b>${esc(r.sender_name || 'Unknown')}</b>${r.reference ? `<br><small class="dk-muted">Ref ${esc(r.reference)}</small>` : ''}</td>
          <td>${esc(r.message || '—')}</td><td>${acct(r.account)}</td><td>${r.contacts?.full_name ? esc(r.contacts.full_name) : '<span class="dk-muted">choose</span>'}</td>
          <td style="text-align:right"><b>${money(r.amount)}</b>${Number(r.receipted_amount) > 0 ? `<br><small class="dk-muted">${money(r.amount - r.receipted_amount)} left</small>` : ''}</td>
          <td style="text-align:right;white-space:nowrap"><button class="btn btn-sm btn-gold" data-et="${r.id}">${icon('check')} Issue receipt</button> <button class="btn btn-sm" data-etl="${r.id}" title="You already issued the receipt(s) for this money">Already has receipts</button> <button class="btn btn-sm btn-ghost" data-etx="${r.id}" title="Not a client payment (e.g. a transfer between your own accounts)">Not a client payment</button></td></tr>`).join('')}</tbody></table></div>`
        : '<div class="card-b dk-muted" style="font-size:13.5px">No new e-Transfers. Each Interac “money deposited” email to payments@ (operating) or clientfunds@ (client trust) shows here within 15 minutes, ready for a receipt.</div>'}</div>`;
    box.querySelector('#etCheck').onclick = async (e) => {
      const b = e.currentTarget; b.disabled = true; b.innerHTML = 'Checking…';
      try {
        const r = await callFn('etransfer-inbox', {});
        const bad = Object.entries(r.errors || {}).filter(([, v]) => !/alias/.test(v));
        toast(r.added ? `${r.added} new e-Transfer${r.added > 1 ? 's' : ''} found` : 'No new e-Transfers');
        etransfers(bad.length ? `Couldn't read ${bad.map(([k, v]) => `${k} (${v})`).join(', ')}` : '');
        if (r.added) window.dispatchEvent(new Event('refresh-counts'));
        // Every Interac email that was read but not listed, with the reason, so you can see nothing was missed
        if (r.skipped?.length) modal({ title: `${r.skipped.length} Interac email${r.skipped.length > 1 ? 's' : ''} not listed`, wide: true,
          body: `<p style="margin-bottom:10px;font-size:13.5px">These came from Interac in the last 60 days but are not money received, so they are not on the list. If one of them <b>is</b> a payment, record it with <b>Issue a receipt</b> and tell us, so the check can learn that email.</p>
            <div class="table-wrap"><table class="t"><thead><tr><th>Received</th><th>Subject</th><th>Why not listed</th><th>Mailbox</th></tr></thead><tbody>
            ${r.skipped.map((s) => `<tr><td style="white-space:nowrap">${fmtDate(s.received)}</td><td>${esc(s.subject)}</td><td>${esc(s.reason)}</td><td><small>${esc(s.mailbox)}</small></td></tr>`).join('')}</tbody></table></div>`,
          actions: [{ label: 'Close', cls: 'btn-primary' }] });
      } catch (err) { fail(err); b.disabled = false; b.innerHTML = `${icon('history')} Check email now`; }
    };
    box.querySelectorAll('[data-et]').forEach((b) => (b.onclick = () => issueReceipt(rows.find((r) => r.id === b.dataset.et)).catch(fail)));
    // Several e-Transfers from one person (e.g. $300 then $100) → one receipt for the total
    const ticked = () => [...box.querySelectorAll('[data-etp]:checked')].map((cb) => rows.find((r) => r.id === cb.dataset.etp));
    box.querySelectorAll('[data-etp]').forEach((cb) => (cb.onchange = () => { const t = ticked(), b = box.querySelector('#etOne'); b.hidden = t.length < 2; b.innerHTML = `${icon('check')} One receipt for ${t.length} · ${money(t.reduce((n, r) => n + Number(r.amount) - Number(r.receipted_amount || 0), 0))}`; }));
    box.querySelector('#etOne').onclick = async () => {
      const t = ticked();
      if (new Set(t.map((r) => r.account || '')).size > 1) return fail(new Error('These e-Transfers went into different bank accounts (operating and client trust), so they need separate receipts.'));
      const names = new Set(t.map((r) => String(r.sender_name || '').trim().toUpperCase()));
      if (names.size > 1 && !(await confirmBox('Different senders', `These came from different people (${[...names].join(', ')}). One receipt names one person as having paid. Combine them anyway?`, 'Combine'))) return;
      issueReceipt(t).catch(fail);
    };
    box.querySelectorAll('[data-etl]').forEach((b) => (b.onclick = () => linkExisting(rows.find((r) => r.id === b.dataset.etl))));
    box.querySelectorAll('[data-etx]').forEach((b) => (b.onclick = async () => {
      if (!(await confirmBox('Not a client payment', 'Remove this e-Transfer from the list without a receipt? Use this for money that is not from a client (for example a transfer between your own accounts).', 'Remove'))) return;
      const { error } = await db.from('etransfers').update({ status: 'ignored' }).eq('id', b.dataset.etx);
      if (error) return fail(error);
      toast('Removed'); window.dispatchEvent(new Event('refresh-counts')); etransfers();
    }));
  }
  // Link receipts already issued for this e-Transfer (e.g. one $400 e-Transfer = two $200 retainer receipts).
  function linkExisting(et) {
    const used = new Set((et.receipts || []).map((x) => x.id));
    const day = Date.parse(et.received_at), near = (d) => Math.abs(Date.parse(d + 'T12:00:00') - day) <= 10 * 86400000;
    const cands = rows.filter((r) => !r.voided && !used.has(r.id) && r.date && near(r.date));
    const left = num(Number(et.amount) - Number(et.receipted_amount || 0));
    modal({ title: `Receipts for ${money(et.amount)} from ${et.sender_name || 'this e-Transfer'}`,
      body: `<p class="dk-muted" style="margin-bottom:10px">Tick the receipts you already issued for this money (${money(left)} left). Receipts from 10 days around ${fmtDate(et.received_at)} are shown.</p>
        ${cands.length ? `<div class="table-wrap"><table class="t"><tbody>${cands.map((r) => `<tr><td><input type="checkbox" data-lk="${r.id}" data-amt="${r.amount}" data-k="${r.kind}" ${String(r.from).toUpperCase() === String(et.sender_name || '').toUpperCase() ? 'checked' : ''}></td>
          <td><b>${esc(r.number || '')}</b><br><small class="dk-muted">${fmtDate(r.date)}</small></td><td>${esc(r.from)}${r.client && r.client !== r.from ? `<br><small class="dk-muted">for ${esc(r.client)}</small>` : ''}</td><td>${esc(r.what || '')}</td><td style="text-align:right"><b>${money(r.amount)}</b></td></tr>`).join('')}</tbody></table></div>
          <p style="text-align:right;margin-top:8px">Ticked: <b id="lkSum">${money(0)}</b></p>` : '<div class="empty">No receipts around that date. Use Issue receipt instead.</div>'}`,
      onOpen: (m) => { const sum = () => { m.querySelector('#lkSum') && (m.querySelector('#lkSum').textContent = money([...m.querySelectorAll('[data-lk]:checked')].reduce((n, i) => n + Number(i.dataset.amt), 0))); }; m.addEventListener('change', sum); sum(); },
      actions: [{ label: 'Cancel' }, { label: 'Link', cls: 'btn-primary', onClick: async (m) => {
        const picked = [...m.querySelectorAll('[data-lk]:checked')].map((i) => ({ kind: i.dataset.k, id: i.dataset.lk, amount: Number(i.dataset.amt) }));
        if (!picked.length) throw new Error('Tick at least one receipt.');
        const tot = num(picked.reduce((n, x) => n + x.amount, 0));
        if (tot > left + 0.001) throw new Error(`The ticked receipts (${money(tot)}) are more than the ${money(left)} left on this e-Transfer.`);
        const done = num(Number(et.receipted_amount || 0) + tot);
        const { error } = await db.from('etransfers').update({ receipted_amount: done, receipts: [...(et.receipts || []), ...picked], status: done >= Number(et.amount) - 0.005 ? 'receipted' : 'new' }).eq('id', et.id);
        if (error) throw error;
        toast(done >= Number(et.amount) - 0.005 ? 'Linked. This e-Transfer is fully receipted.' : `Linked. ${money(et.amount - done)} still needs a receipt.`);
        window.dispatchEvent(new Event('refresh-counts')); etransfers();
      } }] });
  }
  function drawPending() {
    const pend = rows.filter((r) => r.pending), box = el.querySelector('#pend');
    box.innerHTML = pend.length && manage ? `<div class="card rc-pend"><div class="card-h"><h3>${icon('bell')} Waiting for your OK before sending <span class="badge b-RED">${pend.length}</span></h3><small class="dk-muted">Online card payments: check each receipt, then send it to the client</small></div>
      <div class="table-wrap"><table class="t"><tbody>${pend.map((r) => `<tr><td><b>${esc(r.number)}</b><br><small class="dk-muted">${fmtDate(r.date)}</small></td><td>${esc(r.from)}<br><small class="dk-muted">${esc(r.email || 'no email on file')}</small></td>
        <td>${esc(r.what || '')}</td><td style="text-align:right"><b>${money(r.amount)}</b></td>
        <td style="text-align:right;white-space:nowrap"><a class="btn btn-sm btn-gold" href="#/client-receipts/payment/${r.id}?confirm=1">${icon('check')} Review &amp; send</a> <button class="btn btn-sm" data-skip="${r.id}" title="Remove from this list without sending">Don't send</button></td></tr>`).join('')}</tbody></table></div></div>` : '';
    box.querySelectorAll('[data-skip]').forEach((b) => (b.onclick = async () => {
      if (!(await confirmBox('Don’t send this receipt', 'Remove it from the waiting list? You can still open and email it later from the list below.', 'Don’t send'))) return;
      try { await rpc('receipt_skip', { p_id: b.dataset.skip }); toast('Removed from the waiting list'); window.dispatchEvent(new Event('refresh-counts')); load(); } catch (e) { fail(e); }
    }));
  }
  function draw() {
    drawPending();
    el.querySelectorAll('#flt button').forEach((b) => b.classList.toggle('on', b.dataset.f === filter));
    const shown = rows.filter((r) => (filter === 'all' || (filter === 'unsent' ? !r.sent && !r.voided : r.kind === filter))
      && (!q || [r.number, r.client, r.from].some((x) => String(x || '').toLowerCase().includes(q))));
    el.querySelector('#tbl').innerHTML = shown.length ? `<table class="t"><thead><tr>${manage ? '<th title="Tick two or more to combine them into one receipt"></th>' : ''}<th>Date</th><th>Receipt no.</th><th>Received from</th><th>Client</th><th>For</th><th>Method</th><th style="text-align:right">Amount</th><th>Receipt</th></tr></thead><tbody>
      ${shown.map((r) => `<tr class="click" data-k="${r.kind}" data-id="${r.id}" style="${r.voided ? 'opacity:.5;text-decoration:line-through' : ''}">${manage ? `<td style="width:30px"><input type="checkbox" data-pick="${r.kind}:${r.id}" ${r.voided ? 'disabled' : ''} ${picked.has(`${r.kind}:${r.id}`) ? 'checked' : ''} title="Combine into one receipt"></td>` : ''}<td>${fmtDate(r.date)}</td><td><b>${esc(r.number || '')}</b></td>
        <td>${esc(r.from)}</td><td>${r.from !== r.client ? esc(r.client) : '<span class="dk-muted">same</span>'}</td><td>${esc(r.what || '—')}</td>
        <td>${esc(METHOD_LABEL[r.method] || r.method || '')}</td><td style="text-align:right"><b>${money(r.amount)}</b></td>
        <td>${r.moved ? '<span class="badge b-blue">Moved</span>' : r.voided ? '<span class="badge">Void</span>' : r.sent ? `<span class="badge b-GREEN" title="${esc(fmtDate(r.sent))}">Sent</span>` : r.pending ? '<span class="badge b-RED">Needs your OK</span>' : '<span class="badge b-AMBER">Not sent</span>'}</td></tr>`).join('')}</tbody></table>`
      : `<div class="empty">${icon('dollar')}<div>${rows.length ? 'Nothing matches.' : 'No payments received yet. Use “Issue a receipt” when a client pays you.'}</div></div>`;
    el.querySelectorAll('tr[data-id]').forEach((tr) => (tr.onclick = (e) => { if (e.target.closest('[data-pick]')) return; location.hash = `#/client-receipts/${tr.dataset.k}/${tr.dataset.id}`; }));
    el.querySelectorAll('[data-pick]').forEach((cb) => (cb.onchange = () => { cb.checked ? picked.add(cb.dataset.pick) : picked.delete(cb.dataset.pick); combineBar(); }));
    combineBar();
  }
  // Two or more receipts from the same person (e.g. $300 then $100) → one official receipt for $400. The payments stay as they are in the books.
  function combineBar() {
    const box = el.querySelector('#comb'), list = [...picked].map((k) => rows.find((r) => `${r.kind}:${r.id}` === k)).filter(Boolean);
    if (list.length < 2) { box.innerHTML = list.length ? '<div class="alert info" style="margin-bottom:12px">Tick one more receipt from the same person to combine them into one receipt.</div>' : ''; return; }
    const kinds = new Set(list.map((r) => r.kind)), clients = new Set(list.map((r) => r.client));
    const total = list.reduce((t, r) => t + Number(r.amount), 0);
    const bad = kinds.size > 1 ? 'Fee payments and retainers held in trust can’t go on the same receipt: tick only one kind.' : clients.size > 1 ? 'These receipts are for different clients. Tick receipts for one client only.' : '';
    box.innerHTML = `<div class="alert ${bad ? 'err' : 'info'}" style="margin-bottom:12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span style="flex:1"><b>${list.length} receipts ticked</b> (${list.map((r) => esc(r.number)).join(' + ')}) · total <b>${money(total)}</b>. ${bad}</span>
      ${bad ? '' : `<a class="btn btn-gold btn-sm" href="#/client-receipts/combined/${[...kinds][0]}:${list.map((r) => r.id).join(',')}">${icon('file')} Combine into one receipt</a>`}<button class="btn btn-sm" id="combClear">Clear</button></div>`;
    box.querySelector('#combClear').onclick = () => { picked.clear(); draw(); };
  }
  el.querySelector('#csv').onclick = () => downloadCsv('client-receipts.csv', [['Date', 'Receipt no.', 'Received from', 'Client', 'For', 'Method', 'Reference', 'Amount', 'Sent', 'Void'],
    ...rows.map((r) => [r.date, r.number, r.from, r.client, r.what, METHOD_LABEL[r.method] || r.method, r.ref, r.amount, r.sent ? String(r.sent).slice(0, 10) : '', r.voided ? 'yes' : ''])]);
  load();
}

// ── One receipt ──
// Issued by whoever prints or sends it: their name, title and saved handwritten signature go on the receipt.
async function receipt(el, kind, id, { setTitle } = {}) {
  const manage = can('finance.manage');
  const [s, { data: mine }, { data: prof }] = await Promise.all([orgSettings(),
    db.from('user_signatures').select('signature').eq('user_id', state.profile.id).maybeSingle(),
    db.from('profiles').select('full_name, job_title, email_sig').eq('id', state.profile.id).single()]);
  let r, apps = [], payer = null;
  if (kind === 'payment') {
    const { data, error } = await db.from('payments').select('*, contacts(id, full_name, email, phone, address, city, province, postal_code), payment_applications(amount, invoices(id, number, issue_date, total, tax_total, balance, bill_to, status))').eq('id', id).single();
    if (error || !data) { el.innerHTML = '<div class="alert err">Receipt not found.</div>'; return; }
    r = { ...data, date: data.payment_date };
    apps = data.payment_applications || [];
    payer = apps.find((a) => a.invoices?.bill_to?.name)?.invoices.bill_to || null;
  } else {
    const { data, error } = await db.from('trust_transactions').select('*, contacts(id, full_name, email, phone, address, city, province, postal_code)').eq('id', id).eq('type', 'deposit').single();
    if (error || !data) { el.innerHTML = '<div class="alert err">Receipt not found.</div>'; return; }
    r = { ...data, date: data.txn_date, voided: !!data.moved_to_payment };
    payer = await payerFor(data.contact_id);
  }
  const c = r.contacts || {}, ed = r.receipt_edits || {};
  const fromName = r.received_from || payer?.name || c.full_name || '';
  const byPayer = payer && fromName === payer.name;              // the payer's address and email go on the receipt
  const fromClient = fromName === c.full_name;
  // An email typed in Edit (details under Received from) wins, e.g. a corrected address.
  const edMail = ed.from_lines != null ? (String(ed.from_lines).match(/[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}/) || [])[0] : null;
  const email = edMail || (byPayer ? payer.email : fromClient ? c.email : (payer?.email || c.email || ''));
  const gst = apps.reduce((t, a) => t + (Number(a.invoices?.total) ? num(Number(a.amount) * Number(a.invoices.tax_total) / Number(a.invoices.total)) : 0), 0);
  const sg = prof?.email_sig || {};
  const autoLines = byPayer ? [payer.address, payer.email, payer.phone] : fromClient ? [[c.address, c.city, c.province, c.postal_code].filter(Boolean).join(', '), c.email] : [];
  const clientName = ed.client_name || c.full_name || '';
  const model = {
    org: s, number: r.number || '', date: ed.date || r.date, amount: r.amount, method: ed.method || METHOD_LABEL[r.method] || r.method || '', reference: ed.reference ?? r.reference, kind, memo: r.memo, voided: r.voided,
    from: { name: fromName, lines: ed.from_lines != null ? String(ed.from_lines).split('\n') : autoLines },
    client: fromName === clientName ? '' : clientName,
    desc: ed.desc_title || ed.desc_detail ? { title: ed.desc_title || '', detail: ed.desc_detail || '' } : null, note: ed.note || '',
    apps: apps.map((a) => ({ number: a.invoices?.number, date: a.invoices?.issue_date, total: a.invoices?.total, paid: a.amount, balance: a.invoices?.status === 'void' ? 0 : a.invoices?.balance })),
    gst, issuer: { name: prof?.full_name || state.profile.full_name, credentials: sg.credentials || '', title: sg.title || prof?.job_title || '' },
    signature: mine?.signature || '', issued: today(),
  };
  const html = receiptHtml(model);
  // Which account the money is recorded in, and links between moved receipts.
  const accs = await accounts();
  const heldIn = kind === 'trust' ? (accs.find((a) => a.subtype === 'trust_bank')?.name || 'Trust bank account')
    : r.method === 'trust' ? 'Paid from trust into the operating account' : (accs.find((a) => a.id === r.deposit_account_id)?.name || 'Operating bank account');
  let movedBanner = '';
  if (kind === 'trust' && r.moved_to_payment) {
    const { data: np } = await db.from('payments').select('id, number').eq('id', r.moved_to_payment).maybeSingle();
    movedBanner = `<div class="alert info">This money was moved out of trust on ${esc(fmtDate(r.moved_at))} (it was recorded in trust by mistake). This receipt is no longer valid. ${np ? `The receipt now is <a href="#/client-receipts/payment/${np.id}"><b>${esc(np.number)}</b></a>.` : ''}</div>`;
  } else if (kind === 'payment' && r.moved_to_trust) {
    const { data: nt } = await db.from('trust_transactions').select('id, number').eq('id', r.moved_to_trust).maybeSingle();
    movedBanner = `<div class="alert info">This payment was moved into trust (it was really a retainer). This receipt is no longer valid. ${nt ? `The receipt now is <a href="#/client-receipts/trust/${nt.id}"><b>${esc(nt.number)}</b></a>.` : ''}</div>`;
  } else if (kind === 'payment' && r.moved_from_trust) {
    const { data: ot } = await db.from('trust_transactions').select('id, number').eq('id', r.moved_from_trust).maybeSingle();
    movedBanner = ot ? `<div class="alert info" style="margin-bottom:8px">Moved here from trust receipt <a href="#/client-receipts/trust/${ot.id}"><b>${esc(ot.number)}</b></a>.</div>` : '';
  }
  const fileName = `Receipt ${model.number}.pdf`;
  setTitle?.(`Receipt ${model.number}`);

  el.innerHTML = `
    <div class="toolbar"><a class="btn btn-sm" href="#/client-receipts">← Client Receipts</a><div class="grow"></div>
      ${r.receipt_sent_at ? `<span class="badge b-GREEN">Sent ${esc(fmtDate(r.receipt_sent_at))}</span>` : ''}
      ${manage && !r.voided ? `<button class="btn btn-primary" id="edit">${icon('edit')} Edit</button><button class="btn" id="from">${icon('users')} Received from</button>` : ''}
      <button class="btn" id="print">${icon('file')} Print</button><button class="btn" id="pdf">${icon('file')} Download PDF</button>
      ${manage && !r.voided ? `${r.receipt_sent_at ? '' : '<button class="btn" id="given" title="You gave or sent it another way">Mark as sent</button>'}<button class="btn" id="mail" title="Open the email first to change the wording or recipients">${icon('edit')} Edit email</button><button class="btn btn-gold" id="send" title="Email the receipt with the PDF now">${icon('send')} ${r.receipt_sent_at ? 'Send again' : 'Send receipt'}</button>` : ''}
    </div>
    ${manage && r.receipt_pending && !r.receipt_sent_at && !r.voided ? `<div class="rc-ok"><div><b>${icon('bell')} Online payment: this receipt is waiting for your OK</b><span>Check the receipt below. <b>Confirm &amp; send</b> emails it to <b>${esc(email || 'no email on file')}</b> from the office mailbox, in a formal email with your logo and the PDF receipt attached.</span></div>
      <div class="rc-ok-b"><button class="btn btn-gold" id="okSend" ${email ? '' : 'disabled'}>${icon('check')} Confirm &amp; send</button><button class="btn" id="okEdit">${icon('edit')} Edit message first</button><button class="btn" id="okSkip">Don't send</button></div></div>` : ''}
    ${movedBanner}${r.voided && !movedBanner ? '<div class="alert err">This payment was voided, so this receipt is no longer valid.</div>' : ''}
    ${!r.voided ? `<div class="row" style="gap:8px;margin-bottom:12px;font-size:14px"><span class="dk-muted">Held in:</span><b>${esc(heldIn)}</b>${manage ? `<button class="btn btn-sm" id="move">${icon('wallet')} Change account</button>` : ''}</div>` : ''}
    ${!mine?.signature && !r.voided ? `<div class="alert info">Your handwritten signature isn't saved yet, so your name is printed in script. <button class="btn btn-sm" id="addSig">Add my signature</button></div>` : ''}
    <div class="card" style="padding:0;overflow:auto;max-width:818px"><div id="doc">${html}</div></div>`;

  const again = () => receipt(el, kind, id, { setTitle });
  el.querySelector('#print').onclick = async () => (await import('./agreement.js')).printDoc(html, fileName.replace(/\.pdf$/, ''));
  el.querySelector('#pdf').onclick = async (ev) => {
    const b = ev.currentTarget; b.disabled = true;
    try { const { blob } = await receiptPdf(html); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fileName; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
    catch (e) { fail(e); } finally { b.disabled = false; }
  };
  el.querySelector('#addSig')?.addEventListener('click', async () => {
    const { signaturePad } = await import('./agreement.js');
    let pad;
    modal({ title: 'Your handwritten signature', body: '<p class="dk-muted" style="margin-bottom:10px">Saved to your profile and printed on the receipts you issue. Only you can use it.</p><div id="pad"></div>',
      onOpen: async (m) => { pad = await signaturePad(m.querySelector('#pad')); },
      actions: [{ label: 'Cancel' }, { label: 'Save signature', cls: 'btn-primary', onClick: async () => {
        const sig = pad?.(); if (!sig) throw new Error('Draw or type your signature first.');
        const { error } = await db.from('user_signatures').upsert({ user_id: state.profile.id, signature: sig, updated_at: new Date().toISOString() });
        if (error) throw error; toast('Signature saved'); again();
      } }] });
  });
  el.querySelector('#given')?.addEventListener('click', async () => {
    try { await rpc('update_receipt', { p_kind: kind, p_id: id, p_sent: true }); toast('Marked as sent'); again(); } catch (e) { fail(e); }
  });
  // Correct what the receipt shows. The amount stays tied to the payment record so the books always match.
  el.querySelector('#edit')?.addEventListener('click', () => {
    const f = (id, label, v, extra = '') => `<div class="field"><label>${label}</label><input class="input" id="${id}" value="${esc(v ?? '')}" ${extra}></div>`;
    const defDesc = kind === 'trust' ? ['Retainer paid in advance', "Held in the RCIC's client (trust) account until earned"] : apps.length ? ['', ''] : ['Immigration and citizenship services', r.memo || ''];
    modal({ title: `Edit receipt ${model.number}`,
      body: `${r.receipt_sent_at ? `<div class="alert info" style="margin-bottom:10px">This receipt was already sent on ${esc(fmtDate(r.receipt_sent_at))}. After saving, email the corrected receipt again.</div>` : ''}
        <div class="row-2">${f('e_from', 'Received from (name)', fromName)}${f('e_client', 'Client (name)', clientName)}</div>
        ${c.id ? `<label class="row" style="gap:8px;margin:-4px 0 10px"><input type="checkbox" id="e_fix"> Also correct the client’s name in Contacts${c.full_name ? ` (now “${esc(c.full_name)}”)` : ''}</label>` : ''}
        <div class="field"><label>Details under “Received from” (one per line: address, email, phone)</label><textarea class="input" id="e_lines" rows="3">${esc(model.from.lines.filter(Boolean).join('\n'))}</textarea></div>
        <div class="row-2">${f('e_date', 'Date received', model.date, 'type="date"')}${f('e_method', 'Paid by', model.method)}</div>
        ${f('e_ref', 'Reference', model.reference || '')}
        <div class="row-2">${f('e_dt', 'Description', ed.desc_title || defDesc[0], apps.length && !ed.desc_title ? 'placeholder="Blank = list the invoices paid"' : '')}${f('e_dd', 'Description details', ed.desc_detail || defDesc[1])}</div>
        <div class="field"><label>Extra note on the receipt (optional)</label><textarea class="input" id="e_note" rows="2">${esc(ed.note || '')}</textarea></div>
        <p class="dk-muted" style="font-size:12.5px">Amount: <b>${money(r.amount)}</b> (cannot be edited here). If the amount is wrong, void the payment and record it again, so the books and trust records stay correct. Every edit is kept in the Audit Log.</p>`,
      actions: [
        ...(Object.keys(ed).length ? [{ label: 'Undo all edits', onClick: async () => { await rpc('edit_receipt', { p_kind: kind, p_id: id, p_edits: {}, p_received_from: null }); toast('Receipt back to the original'); again(); } }] : []),
        { label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async (m) => {
          const v = (q) => m.querySelector(q).value.trim();
          const from = v('#e_from'); if (!from) throw new Error('Enter who the money was received from.');
          const edits = {};
          const put = (k, val, orig) => { if (val !== String(orig ?? '').trim()) edits[k] = val; };
          put('client_name', v('#e_client'), c.full_name);
          put('from_lines', v('#e_lines'), autoLines.filter(Boolean).join('\n'));
          put('date', v('#e_date'), r.date);
          put('method', v('#e_method'), METHOD_LABEL[r.method] || r.method || '');
          put('reference', v('#e_ref'), r.reference);
          put('desc_title', v('#e_dt'), defDesc[0]); put('desc_detail', v('#e_dd'), defDesc[1]);
          if (edits.desc_title !== undefined || edits.desc_detail !== undefined) { edits.desc_title = v('#e_dt'); edits.desc_detail = v('#e_dd'); }
          if (v('#e_note')) edits.note = v('#e_note');
          if (edits.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(edits.date)) throw new Error('Choose the date received.');
          await rpc('edit_receipt', { p_kind: kind, p_id: id, p_edits: edits, p_received_from: from });
          if (m.querySelector('#e_fix')?.checked && v('#e_client') && v('#e_client') !== c.full_name) {
            const { error } = await db.from('contacts').update({ full_name: v('#e_client') }).eq('id', c.id); if (error) throw error;
          }
          toast('Receipt updated'); again();
        } }] });
  });
  el.querySelector('#move')?.addEventListener('click', () => moveAccount());
  async function moveAccount() {
    const banks = accs.filter((a) => a.subtype === 'bank' && a.active !== false);
    const opt = (list, sel) => list.map((a) => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${esc(a.code ? a.code + ' · ' : '')}${esc(a.name)}</option>`).join('');
    const realMoney = `<div class="alert" style="margin-top:10px;font-size:13px"><b>This fixes the records only.</b> Make sure the real money is in that bank account too. A retainer for work not done yet must be in the trust account (CICC rules); if it went into the operating account, transfer it to the trust account. Everything is kept in the Audit Log.</div>`;
    if (kind === 'trust') {
      const [{ data: open }, items] = await Promise.all([db.from('invoices').select('id, number, issue_date, balance').eq('contact_id', r.contact_id).in('status', ['open', 'partial']).order('issue_date'), itemsList()]);
      const gstOn = !!s.gst_number;
      modal({ title: `Move ${model.number} out of trust`, wide: true,
        body: `<p style="margin-bottom:10px">Use this when this money was <b>recorded in trust by mistake</b>, for example a consultation fee that was paid into the operating account. ${money(r.amount)} is taken out of ${esc(c.full_name || 'the client')}’s trust balance and recorded as a payment in the account you choose. You get a new receipt (PMT-…) and this one is marked as moved.</p>
          <div class="alert info" style="font-size:13px;margin-bottom:10px">If the money really is in the trust account and the work is now done, don’t use this: invoice the client and pay the invoice <b>from trust</b> (Sales &amp; Invoices → Receive payment → “Transfer from trust”).</div>
          <div class="field"><label>Money is in</label><select class="input" id="mv_acc">${opt(banks, accs.find((a) => a.system_key === 'operating_bank')?.id)}</select></div>
          ${(open || []).length ? `<div class="field"><label>Apply to open invoices</label>${open.map((i) => `<div class="row" style="gap:8px;margin-bottom:4px"><label class="row" style="gap:6px;min-width:220px"><input type="checkbox" data-inv="${i.id}"> ${esc(i.number)} · ${esc(fmtDate(i.issue_date))} · balance ${money(i.balance)}</label><input class="input" type="number" step="0.01" data-amt="${i.id}" style="max-width:120px" placeholder="0.00" data-max="${i.balance}"></div>`).join('')}</div>` : ''}
          <div class="field"><label>For the rest: what was it for? (a paid invoice is made for it)</label><div class="row-2"><select class="input" id="mv_item"><option value="">— Product / service —</option>${items.map((it) => `<option value="${it.id}">${esc(it.name)}</option>`).join('')}</select>
            <input class="input" id="mv_desc" placeholder="e.g. 1-hour consultation, Nov 27"></div></div>
          ${gstOn ? `<label class="row" style="gap:8px"><input type="checkbox" id="mv_gst"> GST is included in this amount (the client lives in Canada)</label>` : ''}
          <p class="dk-muted" style="font-size:13px;margin-top:8px" id="mv_sum"></p>${realMoney}`,
        onOpen: (m) => {
          const sum = () => { let ap = 0; m.querySelectorAll('[data-amt]').forEach((x) => { if (m.querySelector(`[data-inv="${x.dataset.amt}"]`).checked) ap += num(x.value); });
            m.querySelector('#mv_sum').textContent = `Applied to invoices: ${money(ap)} · New paid invoice: ${money(Math.max(0, num(r.amount) - ap))} · Total ${money(r.amount)}`; };
          let left = num(r.amount);
          m.querySelectorAll('[data-inv]').forEach((cb) => (cb.onchange = () => { const a = m.querySelector(`[data-amt="${cb.dataset.inv}"]`);
            if (cb.checked && !num(a.value)) { const used = [...m.querySelectorAll('[data-inv]:checked')].filter((x) => x !== cb).reduce((t, x) => t + num(m.querySelector(`[data-amt="${x.dataset.inv}"]`).value), 0);
              a.value = Math.min(num(a.dataset.max), Math.max(0, left - used)).toFixed(2); } if (!cb.checked) a.value = ''; sum(); }));
          m.querySelectorAll('[data-amt]').forEach((x) => (x.oninput = sum));
          m.querySelector('#mv_item').onchange = (e) => { const it = items.find((x) => x.id === e.target.value); if (it && !m.querySelector('#mv_desc').value) m.querySelector('#mv_desc').value = it.description || it.name; if (it && m.querySelector('#mv_gst')) m.querySelector('#mv_gst').checked = !!it.taxable; };
          sum();
        },
        actions: [{ label: 'Cancel' }, { label: 'Move out of trust', cls: 'btn-gold', onClick: async (m) => {
          const apps = [...m.querySelectorAll('[data-inv]:checked')].map((cb) => ({ invoice_id: cb.dataset.inv, amount: num(m.querySelector(`[data-amt="${cb.dataset.inv}"]`).value) })).filter((a) => a.amount > 0);
          const applied = apps.reduce((t, a) => t + a.amount, 0), desc = m.querySelector('#mv_desc').value.trim();
          if (applied > num(r.amount) + 0.001) throw new Error('The invoice amounts are more than the money received.');
          if (applied < num(r.amount) - 0.001 && !desc) throw new Error('Describe what the rest was for (or apply it all to invoices).');
          if (!(await confirmBox('Move out of trust', `Take ${money(r.amount)} out of the trust records and record it in ${m.querySelector('#mv_acc').selectedOptions[0].textContent}?`, 'Move'))) return false;
          const pid = await rpc('move_trust_to_operating', { p_trust: id, p_deposit_account: m.querySelector('#mv_acc').value, p_apps: apps,
            p_item: m.querySelector('#mv_item').value || null, p_desc: desc || null, p_gst_included: !!m.querySelector('#mv_gst')?.checked });
          clearFinCache(); toast('Moved out of trust. Here is the new receipt.');
          location.hash = `#/client-receipts/payment/${pid}`;
        } }] });
    } else {
      if (r.method === 'trust') return toast('This payment was paid out of trust for earned fees, so it is already in the operating account.');
      const trustBank = accs.find((a) => a.subtype === 'trust_bank');
      const invs = apps.map((a) => a.invoices?.number).filter(Boolean);
      modal({ title: `Change the account for ${model.number}`,
        body: `<div class="field"><label>Money is in</label><select class="input" id="mv_to"><option value="trust">${esc(trustBank?.name || 'Trust Bank Account (Client Funds)')} — it was a retainer</option>${opt(accs.filter((a) => a.subtype === 'bank' && a.active !== false), r.deposit_account_id)}</select></div>
          <div id="mv_note" class="dk-muted" style="font-size:13px"></div>${realMoney}`,
        onOpen: (m) => { const note = () => { m.querySelector('#mv_note').innerHTML = m.querySelector('#mv_to').value === 'trust'
            ? `This payment is voided and the money is recorded as a retainer in trust for ${esc(c.full_name || 'the client')}, with a new trust receipt (TRD-…).${invs.length ? ` Invoice ${esc(invs.join(', '))} becomes unpaid again: void it if it was only made for this payment.` : ''}`
            : 'The receipt stays the same; the books record that the money is in this account instead.'; };
          m.querySelector('#mv_to').onchange = note; note(); },
        actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-gold', onClick: async (m) => {
          const to = m.querySelector('#mv_to').value;
          if (to === 'trust') {
            if (!(await confirmBox('Move into trust', `Void ${model.number} and record ${money(r.amount)} as a retainer held in trust?`, 'Move into trust'))) return false;
            const tid = await rpc('move_payment_to_trust', { p_payment: id });
            clearFinCache(); toast('Moved into trust. Here is the new trust receipt.'); location.hash = `#/client-receipts/trust/${tid}`;
          } else {
            if (to === r.deposit_account_id) return;
            await rpc('change_payment_account', { p_payment: id, p_account: to }); clearFinCache(); toast('Account changed'); again();
          }
        } }] });
    }
  }
  el.querySelector('#from')?.addEventListener('click', () => modal({
    title: 'Received from',
    body: `<div class="field"><label>Name shown on the receipt</label><input class="input" id="rf" value="${esc(fromName)}"></div>
      <div class="row" style="gap:8px;flex-wrap:wrap">${[c.full_name, payer?.name].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).map((v) => `<button class="btn btn-sm" type="button" data-v="${esc(v)}">${esc(v)}${v === c.full_name ? ' (client)' : ' (fee payer)'}</button>`).join('')}</div>`,
    onOpen: (m) => m.querySelectorAll('[data-v]').forEach((b) => (b.onclick = () => (m.querySelector('#rf').value = b.dataset.v))),
    actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async (m) => {
      const v = m.querySelector('#rf').value.trim(); if (!v) throw new Error('Enter a name.');
      await rpc('update_receipt', { p_kind: kind, p_id: id, p_received_from: v }); toast('Saved'); again();
    } }],
  }));
  // One click: the formal email with the PDF receipt, from the office mailbox.
  el.querySelector('#send')?.addEventListener('click', async (ev) => {
    const b = ev.currentTarget;
    if (!email) return fail(new Error('There is no email address for whoever paid. Add it on the contact, or use “Edit email” to type one.'));
    if (!(await confirmBox(r.receipt_sent_at ? 'Send the receipt again' : 'Send the receipt', `Email receipt ${model.number} (${money(r.amount)}) with the PDF to ${email}?`, 'Send'))) return;
    quickSend(b);
  });
  el.querySelector('#okSend')?.addEventListener('click', (ev) => quickSend(ev.currentTarget));
  async function quickSend(b) {
    if (!email) return fail(new Error('There is no email address for whoever paid. Add it on the contact, or use “Edit email”.'));
    const old = b.innerHTML; b.disabled = true; b.innerHTML = 'Sending…';
    try {
      const pdf = await receiptPdf(html), first = String(fromName).split(' ')[0] || 'there';
      const text = `Hello ${first},\n\nThank you for your payment of ${money(r.amount)} received on ${fmtDate(model.date, { year: 'numeric', month: 'long', day: 'numeric' })}${model.client ? ` on behalf of ${model.client}` : ''}. Your official receipt is attached as a PDF, and the details are below.\n\nIf you have any questions, please reply to this email or call ${s.phone}.`;
      await callFn('comms', { action: 'send', contact_id: c.id || null, from: 'shared', to: email, subject: `Official receipt ${model.number} · ${s.business_name}`, body: text,
        html: receiptEmailHtml(model, text), attachments: [{ name: fileName, contentType: 'application/pdf', contentBytes: pdf.base64 }] });
      await rpc('update_receipt', { p_kind: kind, p_id: id, p_sent: true });
      toast(`Receipt sent to ${email}`); window.dispatchEvent(new Event('refresh-counts')); again();
    } catch (e) { fail(e); b.disabled = false; b.innerHTML = old; }
  }
  el.querySelector('#okEdit')?.addEventListener('click', () => el.querySelector('#mail')?.click());
  el.querySelector('#okSkip')?.addEventListener('click', async () => {
    if (!(await confirmBox('Don’t send this receipt', 'Remove it from the waiting list without sending? You can still email it later.', 'Don’t send'))) return;
    try { await rpc('receipt_skip', { p_id: id }); toast('Removed from the waiting list'); window.dispatchEvent(new Event('refresh-counts')); again(); } catch (e) { fail(e); }
  });
  el.querySelector('#mail')?.addEventListener('click', async (ev) => {
    const b = ev.currentTarget; b.disabled = true; toast('Preparing the PDF receipt…');
    let pdf;
    try { pdf = await receiptPdf(html); } catch (e) { b.disabled = false; return fail(e); }
    b.disabled = false;
    const first = String(fromName).split(' ')[0] || 'there';
    const body = `Hello ${first},\n\nThank you for your payment of ${money(r.amount)} received on ${fmtDate(model.date, { year: 'numeric', month: 'long', day: 'numeric' })}${model.client ? ` on behalf of ${model.client}` : ''}. Your official receipt is attached as a PDF, and the details are below.\n\nIf you have any questions, please reply to this email or call ${s.phone}.`;
    (await import('../crm.js')).composeEmail({ contact: c, to: email || '', subject: `Official receipt ${model.number} · ${s.business_name}`, body,
      html: (text) => receiptEmailHtml(model, text), files: [{ name: fileName, contentType: 'application/pdf', contentBytes: pdf.base64 }],
      onSent: async () => { await rpc('update_receipt', { p_kind: kind, p_id: id, p_sent: true }).catch(() => {}); window.dispatchEvent(new Event('refresh-counts')); again(); } });
  });
}

// ── Combined receipt: one official receipt for several payments from the same person ──
// Each payment keeps its own record (and receipt number) in the books; this document adds them up. Sending it marks each one as sent.
async function combined(el, spec, { setTitle } = {}) {
  const manage = can('finance.manage');
  const [kind, idList] = String(spec).split(':'), ids = (idList || '').split(',').filter(Boolean);
  if (!['payment', 'trust'].includes(kind) || ids.length < 2) { el.innerHTML = '<div class="alert err">Choose two or more receipts to combine.</div>'; return; }
  const [s, { data: mine }, { data: prof }] = await Promise.all([orgSettings(),
    db.from('user_signatures').select('signature').eq('user_id', state.profile.id).maybeSingle(),
    db.from('profiles').select('full_name, job_title, email_sig').eq('id', state.profile.id).single()]);
  const cols = 'contacts(id, full_name, email, phone, address, city, province, postal_code)';
  const { data, error } = kind === 'payment'
    ? await db.from('payments').select(`*, ${cols}, payment_applications(amount, invoices(id, number, issue_date, total, tax_total, balance, bill_to, status))`).in('id', ids)
    : await db.from('trust_transactions').select(`*, ${cols}`).in('id', ids).eq('type', 'deposit');
  if (error || (data || []).length !== ids.length) { el.innerHTML = '<div class="alert err">Some of these receipts were not found.</div>'; return; }
  const list = data.map((x) => ({ ...x, date: x.payment_date || x.txn_date, voided: kind === 'payment' ? x.voided : !!x.moved_to_payment })).sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.number).localeCompare(String(b.number)));
  if (list.some((x) => x.voided)) { el.innerHTML = '<div class="alert err">One of these receipts is void or was moved, so it can’t be combined.</div>'; return; }
  if (new Set(list.map((x) => x.contact_id)).size > 1) { el.innerHTML = '<div class="alert err">These receipts are for different clients.</div>'; return; }
  const c = list[0].contacts || {}, apps = list.flatMap((x) => x.payment_applications || []);
  const payer = kind === 'payment' ? apps.find((a) => a.invoices?.bill_to?.name)?.invoices.bill_to || null : await payerFor(list[0].contact_id);
  const fromName = list.map((x) => x.received_from).find(Boolean) || payer?.name || c.full_name || '';
  const byPayer = payer && fromName === payer.name, fromClient = fromName === c.full_name;
  const email = byPayer ? payer.email : fromClient ? c.email : (payer?.email || c.email || '');
  const total = num(list.reduce((t, x) => t + Number(x.amount), 0));
  const gst = apps.reduce((t, a) => t + (Number(a.invoices?.total) ? num(Number(a.amount) * Number(a.invoices.tax_total) / Number(a.invoices.total)) : 0), 0);
  const methods = [...new Set(list.map((x) => METHOD_LABEL[x.method] || x.method))];
  const first = list[0].date, last = list[list.length - 1].date;
  const long = (d) => fmtDate(d, { year: 'numeric', month: 'long', day: 'numeric' });
  const sg = prof?.email_sig || {};
  const number = list.map((x) => x.number).join(' + ');
  const model = {
    org: s, number, date: last, dateText: first === last ? long(first) : `${long(first)} ${list.length > 2 ? 'to' : 'and'} ${long(last)}`,
    amount: total, method: methods.length === 1 ? methods[0] : 'Several methods (see below)', reference: '', kind, voided: false,
    from: { name: fromName, lines: byPayer ? [payer.address, payer.email, payer.phone] : fromClient ? [[c.address, c.city, c.province, c.postal_code].filter(Boolean).join(', '), c.email] : [] },
    client: fromName === c.full_name ? '' : c.full_name || '',
    parts: list.map((x) => {
      const inv = (x.payment_applications || []).map((a) => a.invoices?.number).filter(Boolean);
      return { title: `Payment received ${long(x.date)}`, amount: x.amount,
        detail: [`Receipt ${x.number}`, METHOD_LABEL[x.method] || x.method, x.reference ? `ref. ${x.reference}` : '', inv.length ? `toward invoice ${inv.join(', ')}` : kind === 'trust' ? 'retainer held in trust until earned' : ''].filter(Boolean).join(' · ') };
    }),
    apps: [], gst, note: `This receipt combines receipts ${list.map((x) => x.number).join(', ')} into one total of ${money(total)}.`,
    issuer: { name: prof?.full_name || state.profile.full_name, credentials: sg.credentials || '', title: sg.title || prof?.job_title || '' },
    signature: mine?.signature || '', issued: today(),
  };
  const html = receiptHtml(model), fileName = `Receipt ${list.map((x) => x.number).join('+')}.pdf`;
  const sent = list.every((x) => x.receipt_sent_at);
  setTitle?.(`Receipt ${number}`);
  el.innerHTML = `<div class="toolbar"><a class="btn btn-sm" href="#/client-receipts">← Client Receipts</a><div class="grow"></div>
      ${sent ? '<span class="badge b-GREEN">Sent</span>' : ''}
      <button class="btn" id="print">${icon('file')} Print</button><button class="btn" id="pdf">${icon('file')} Download PDF</button>
      ${manage ? `<button class="btn" id="mail">${icon('edit')} Edit email</button><button class="btn btn-gold" id="send">${icon('send')} ${sent ? 'Send again' : 'Send combined receipt'}</button>` : ''}</div>
    <div class="alert info">One receipt for <b>${list.length} payments</b> from ${esc(fromName)}: ${list.map((x) => `<a href="#/client-receipts/${kind}/${x.id}">${esc(x.number)}</a> ${money(x.amount)}`).join(' + ')} = <b>${money(total)}</b>. The payments stay as they are in the books; sending this marks each of them as sent.</div>
    <div class="card" style="padding:0;overflow:auto;max-width:818px"><div id="doc">${html}</div></div>`;
  el.querySelector('#print').onclick = async () => (await import('./agreement.js')).printDoc(html, fileName.replace(/\.pdf$/, ''));
  el.querySelector('#pdf').onclick = async (ev) => {
    const b = ev.currentTarget; b.disabled = true;
    try { const { blob } = await receiptPdf(html); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fileName; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
    catch (e) { fail(e); } finally { b.disabled = false; }
  };
  const markSent = async () => { for (const x of list) await rpc('update_receipt', { p_kind: kind, p_id: x.id, p_sent: true }).catch(() => {}); window.dispatchEvent(new Event('refresh-counts')); };
  const text = `Hello ${String(fromName).split(' ')[0] || 'there'},\n\nThank you for your payments totalling ${money(total)}, received ${first === last ? 'on ' + long(first) : `between ${long(first)} and ${long(last)}`}${model.client ? ` on behalf of ${model.client}` : ''}. Your official receipt for the total is attached as a PDF, and the details are below.\n\nIf you have any questions, please reply to this email or call ${s.phone}.`;
  el.querySelector('#send')?.addEventListener('click', async (ev) => {
    const b = ev.currentTarget;
    if (!email) return fail(new Error('There is no email address for whoever paid. Add it on the contact, or use “Edit email” to type one.'));
    if (!(await confirmBox('Send the combined receipt', `Email one receipt for ${money(total)} (${number}) with the PDF to ${email}?`, 'Send'))) return;
    b.disabled = true; b.innerHTML = 'Sending…';
    try {
      const pdf = await receiptPdf(html);
      await callFn('comms', { action: 'send', contact_id: c.id || null, from: 'shared', to: email, subject: `Official receipt ${number} · ${s.business_name}`, body: text,
        html: receiptEmailHtml(model, text), attachments: [{ name: fileName, contentType: 'application/pdf', contentBytes: pdf.base64 }] });
      await markSent(); toast(`Combined receipt sent to ${email}`); combined(el, spec, { setTitle });
    } catch (e) { fail(e); b.disabled = false; b.innerHTML = `${icon('send')} Send combined receipt`; }
  });
  el.querySelector('#mail')?.addEventListener('click', async (ev) => {
    const b = ev.currentTarget; b.disabled = true; toast('Preparing the PDF receipt…');
    let pdf; try { pdf = await receiptPdf(html); } catch (e) { b.disabled = false; return fail(e); }
    b.disabled = false;
    (await import('../crm.js')).composeEmail({ contact: c, to: email || '', subject: `Official receipt ${number} · ${s.business_name}`, body: text,
      html: (t) => receiptEmailHtml(model, t), files: [{ name: fileName, contentType: 'application/pdf', contentBytes: pdf.base64 }],
      onSent: async () => { await markSent(); combined(el, spec, { setTitle }); } });
  });
}

// Styles for the approval list and banner.
document.head.insertAdjacentHTML('beforeend', `<style id="rc-ok-css">
.rc-pend{margin-bottom:16px;border:1.5px solid #E2AE45 !important}
.rc-ok{display:flex;gap:14px;align-items:center;flex-wrap:wrap;border:1.5px solid #E2AE45;border-radius:16px;padding:14px 16px;margin-bottom:14px;background:linear-gradient(180deg,#FFFBEF,#FFF3D6);color:#2A1C04}
.rc-ok>div:first-child{flex:1;min-width:260px;display:flex;flex-direction:column;gap:4px}.rc-ok b svg{width:16px;height:16px;vertical-align:-3px}
.rc-ok-b{display:flex;gap:8px;flex-wrap:wrap}
</style>`);
