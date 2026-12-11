import { db, can, esc, icon, fmtDate, rpc, fail, modal, toast, today } from '../core.js';
import { money, num, trustTxn, receivePayment, downloadCsv, clearFinCache } from '../fin.js';

export async function render(el) {
  const manage = can('finance.manage');
  const [ledger, { data: txns }, health] = await Promise.all([
    rpc('trust_ledger'),
    db.from('journal_lines').select('debit, credit, description, contacts(full_name), journal_entries(entry_date, source_type, memo)')
      .eq('account_id', (await db.from('accounts').select('id').eq('system_key', 'trust_liability').single()).data.id).limit(2000),
    rpc('money_health').catch(() => null),
  ]);
  const total = (ledger || []).reduce((s, r) => s + +r.balance, 0);
  const rows = (txns || []).sort((a, b) => b.journal_entries.entry_date.localeCompare(a.journal_entries.entry_date));

  el.innerHTML = `<div class="alert info">Client money received before the work is done must be kept in a separate trust (client) account until it is earned, as CICC requires. Deposit retainers here. When work is done (a consultation, a case submitted or decided, an agreement milestone) you get a to-do reminder to <b>invoice first</b>, then use <b>Receive payment → Transfer from client's trust funds</b>.</div>
    ${trustCheck(health)}
    <div class="toolbar"><div class="card kpi" style="padding:12px 18px"><div><small>Total held in trust</small><b>${money(total)}</b></div></div><div class="grow"></div>
      <button class="btn" id="csv">${icon('file')} Export ledger</button>
      ${manage ? `<button class="btn" id="own" title="The business's own money in the client account, to pay its bank fees">Own money for fees</button><button class="btn" id="ref">Refund from trust</button><button class="btn" id="use">Pay invoice from trust</button><button class="btn btn-gold" id="dep">${icon('plus')} Deposit retainer</button>` : ''}</div>
    <div class="grid g-2">
      <div class="card"><div class="card-h"><h3>Client trust balances</h3></div><div class="table-wrap">${(ledger || []).length ? `<table class="t"><thead><tr><th>Client</th><th style="text-align:right">Received</th><th style="text-align:right">Used / refunded</th><th style="text-align:right">Balance</th></tr></thead><tbody>
        ${ledger.map((r) => `<tr class="click" onclick="location.hash='#/contacts/${r.contact_id}'"><td><b>${esc(r.contact_name)}</b><br><small style="color:var(--muted)">Last activity ${fmtDate(r.last_activity)}</small></td>
          <td style="text-align:right">${money(r.deposits)}</td><td style="text-align:right">${money(r.withdrawals)}</td><td style="text-align:right"><b>${money(r.balance)}</b></td></tr>`).join('')}</tbody></table>`
        : `<div class="empty">${icon('lock')}<div>No client funds in trust.</div></div>`}</div></div>
      <div class="card"><div class="card-h"><h3>Trust transactions</h3></div><div class="table-wrap">${rows.length ? `<table class="t"><tbody>
        ${rows.map((r) => `<tr><td>${fmtDate(r.journal_entries.entry_date)}</td><td>${esc(r.contacts?.full_name || '')}<br><small style="color:var(--muted)">${esc(r.description || r.journal_entries.memo || '')}</small></td>
          <td style="text-align:right;color:${+r.credit ? 'var(--green)' : 'var(--red)'}">${+r.credit ? '+' + money(r.credit) : '-' + money(r.debit)}</td></tr>`).join('')}</tbody></table>`
        : '<div class="empty">No trust transactions yet.</div>'}</div></div>
    </div>`;
  el.querySelector('#dep')?.addEventListener('click', () => trustTxn('deposit'));
  el.querySelector('#ref')?.addEventListener('click', () => trustTxn('refund'));
  el.querySelector('#own')?.addEventListener('click', () => ownFunds(health));
  el.querySelector('#use')?.addEventListener('click', () => receivePayment());
  el.querySelector('#csv').onclick = () => downloadCsv('trust-ledger.csv', [['Date', 'Client', 'Description', 'In', 'Out'],
    ...rows.map((r) => [r.journal_entries.entry_date, r.contacts?.full_name, r.description || r.journal_entries.memo, r.credit, r.debit])]);
  el.insertAdjacentHTML('beforeend', `<div class="card" style="margin-top:16px" id="ttr"></div>`);
  import('../trust-transfers.js').then((x) => x.transfersCard(el.querySelector('#ttr'))).catch(fail);
  el.insertAdjacentHTML('beforeend', `<div class="grid g-2" style="margin-top:16px"><div class="card" id="rem"></div><div class="card" id="car"></div></div><div class="card" style="margin-top:16px" id="mc"></div>`);
  reminders(el.querySelector('#rem'));
  reportCard(el.querySelector('#car'));
  (await import('./weekly.js')).monthClose(el.querySelector('#mc'));
  window.addEventListener('books-changed', () => render(el), { once: true });
}

// The client account must always hold at least what is owed to clients (CICC Client Account Regulation s. 8.1). The
// business's own money may sit there to pay bank fees (s. 5.1(a)); it is shown apart so it is never taken for client money.
export function trustCheck(h) {
  if (!h) return '';
  const neg = h.negative_clients || [];
  if (Number(h.shortfall) > 0.004 || neg.length) return `<div class="alert err" style="display:block;margin:12px 0"><b>${icon('alert')} The client account is short.</b>
    ${Number(h.shortfall) > 0.004 ? ` It holds <b>${money(h.trust_bank)}</b> in the books but <b>${money(h.owed_to_clients)}</b> is owed to clients: <b>${money(h.shortfall)} missing</b>. Usually a bank fee taken from it. Move at least that much of the business's own money into the client account at the bank today, record it with <b>Own money for fees</b> below, and find the cause (Banking → Reconcile with the bank file).` : ''}
    ${neg.length ? ` Clients below zero (more paid out than they gave): ${neg.map((c) => `<a href="#/contacts/${c.contact_id}">${esc(c.name)}</a> ${money(c.balance)}`).join(', ')}. Not allowed (s. 6.3).` : ''}</div>`;
  return `<div class="alert" style="display:block;margin:12px 0;background:#ECFDF3;border-color:#ABEFC6;color:#05603A">${icon('check')} <b>Client account covers every client.</b> In the books: ${money(h.trust_bank)} · owed to clients: ${money(h.owed_to_clients)}${Number(h.own_funds) > 0.004 ? ` · <b>${money(h.own_funds)}</b> is the business's own money for bank fees (allowed, s. 5.1(a); not client money)` : ''}.</div>`;
}

// The business's own money into the client account for bank fees, or the extra back to operating (never client money)
function ownFunds(h) {
  const spare = Math.max(Number(h?.own_funds) || 0, 0), short = Number(h?.shortfall) || 0;
  modal({ title: 'Own money for bank fees',
    body: `<p style="margin-top:0">CICC allows a reasonable amount of the business's own money in the client account to pay its bank fees (Client Account Regulation s. 5.1(a)). Move it at the bank first, then record it here. It is kept apart from client money.</p>
      <div class="row-2"><div class="field"><label>Direction</label><select class="input" id="od"><option value="in">Into the client account (from operating)</option><option value="out" ${spare > 0 && !short ? '' : 'disabled'}>Back to operating (only the business's own money)</option></select></div>
        <div class="field"><label>Amount</label><input class="input" type="number" step="0.01" min="0" id="oa" value="${short > 0 ? Math.ceil(short + 20) : ''}"></div></div>
      <div class="field"><label>Date of the bank transfer</label><input class="input" type="date" id="odt" value="${today()}"></div>
      <small class="dk-muted">Business's own money in the client account now: <b>${money(spare)}</b>${short > 0 ? ` · short by <b>${money(short)}</b>` : ''}.</small>`,
    actions: [{ label: 'Cancel' }, { label: 'Record', cls: 'btn-gold', onClick: async (m) => {
      await rpc('trust_own_funds', { p_date: m.querySelector('#odt').value, p_amount: num(m.querySelector('#oa').value), p_in: m.querySelector('#od').value === 'in' });
      clearFinCache(); toast('Recorded'); window.dispatchEvent(new Event('books-changed'));
    } }] });
}

// Open "move earned fees" reminders (made automatically when work is done and the client has money in trust)
async function reminders(box) {
  const { data } = await db.from('tasks').select('id, title, details, due_date, contact_id, created_at').like('auto_key', 'trust:%').not('auto_key', 'like', 'trust:weekly:%').eq('done', false).order('created_at');
  box.innerHTML = `<div class="card-h"><h3>${icon('clock')} Earned fees to move</h3></div><div class="card-b">${(data || []).length ? data.map((t) => `<div class="check"><div style="flex:1">
      <a href="#/contacts/${t.contact_id}" style="font-weight:700">${esc(t.title.replace(/^Move earned fees from trust: /, ''))}</a>
      <div class="dk-muted" style="font-size:12.5px">${esc((t.details || '').split('\n')[0])}</div></div><small class="dk-muted">${t.due_date ? 'Due ' + fmtDate(t.due_date) : ''}</small></div>`).join('')
    : `<div class="empty" style="padding:14px">Nothing waiting. A reminder appears here and in your Tasks when a consultation ends, a pathway assessment is marked final, a case is submitted or decided, or an agreement milestone date passes, and the client has money in trust.</div>`}</div>`;
}

// Monthly client account report for CICC (Client Account Regulation 2021-001 s. 9.1)
function reportCard(box) {
  const months = [...Array(12)].map((_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); return d.toLocaleDateString('en-CA').slice(0, 8) + '01'; });
  const label = (m) => new Date(m + 'T12:00:00').toLocaleDateString('en-CA', { month: 'long', year: 'numeric' });
  box.innerHTML = `<div class="card-h"><h3>${icon('shield')} Client account report (CICC)</h3></div><div class="card-b">
    <p class="dk-muted" style="font-size:12.5px;margin-top:0">The monthly reconciliation the CICC Client Account Regulation requires: each client's balance, every movement in and out with the invoice it paid, and the book balance against the bank statement. Print it, sign it and keep it with the bank statement for 6 years. CICC can ask to see it.</p>
    <div class="row" style="gap:8px;flex-wrap:wrap"><select class="input" id="rm" style="max-width:220px">${months.map((m, i) => `<option value="${m}" ${i === 1 ? 'selected' : ''}>${label(m)}</option>`).join('')}</select>
      <button class="btn btn-gold" id="rp">${icon('file')} View &amp; print</button><button class="btn" id="rc">${icon('file')} CSV</button></div></div>`;
  const get = () => rpc('client_account_report', { p_month: box.querySelector('#rm').value });
  box.querySelector('#rp').onclick = async () => { try { const r = await get(); const { printDoc } = await import('./agreement.js'); printDoc(await reportHtml(r, label(r.from)), `Client account report ${r.from.slice(0, 7)}`); } catch (e) { fail(e); } };
  box.querySelector('#rc').onclick = async () => { try { const r = await get(); downloadCsv(`client-account-${r.from.slice(0, 7)}.csv`, [['Client', 'Opening', 'Received', 'Paid out', 'Closing'],
    ...r.clients.map((c) => [c.name, c.opening, c.received, c.paid_out, c.closing]), [], ['Date', 'Client', 'Description', 'Reference', 'Invoices', 'In', 'Out'],
    ...r.movements.map((x) => [x.date, x.name, x.what, x.ref, x.invoices || '', x.in, x.out])]); } catch (e) { fail(e); } };
}

async function reportHtml(r, month) {
  const { data: org } = await db.from('org_settings').select('*').eq('id', 1).single();
  const { defaults } = await import('../agreement-templates.js');
  const b = defaults('consultation', { settings: org || {} });
  const m = (n) => money(+n || 0), eq = (a, c) => Math.abs((+a || 0) - (+c || 0)) < 0.005;
  const ok = (good) => good ? '<b style="color:#067647">✓ Matches</b>' : '<b style="color:#B42318">✗ Does not match: find the difference before signing</b>';
  const st = r.bank_statement, neg = r.clients.some((c) => +c.closing < 0);
  return `<style>.car{font:13px/1.5 Arial,Helvetica,sans-serif;color:#1C2333;max-width:820px;margin:0 auto}.car h1{font:700 20px Georgia,serif;color:#0B2A5C;margin:0}.car h2{font:700 14px Arial,sans-serif;color:#0B2A5C;margin:20px 0 6px;border-bottom:2px solid #E2AE45;padding-bottom:3px}
    .car table{width:100%;border-collapse:collapse}.car td,.car th{border-bottom:1px solid #E4E7EC;padding:5px 6px;text-align:left;vertical-align:top}.car th{font-size:11px;text-transform:uppercase;color:#667085}.car .n{text-align:right;white-space:nowrap}.car tfoot td{font-weight:700;border-top:2px solid #98A2B3}
    .car .hd{display:flex;justify-content:space-between;gap:16px;border-bottom:3px solid #0B2A5C;padding-bottom:10px;margin-bottom:10px}.car small{color:#667085}.car .sig{display:flex;gap:40px;margin-top:34px}.car .sig div{flex:1;border-top:1px solid #344054;padding-top:4px}</style>
  <div class="car"><div class="hd"><div><h1>Client Account Monthly Reconciliation</h1><b>${esc(month)}</b> · ${esc(r.from)} to ${esc(r.to)}</div>
    <div style="text-align:right">${esc(b.business_name)}<br>${esc(b.rcic_name)}, RCIC · College ID ${esc(b.rcic_id)}<br><small>CICC Client Account Regulation 2021-001, s. 9.1</small></div></div>
  <h2>1. Reconciliation</h2><table><tbody>
    <tr><td>Bank statement balance of the client account${st ? ` on ${esc(st.date)}` : ''}</td><td class="n">${st ? m(st.balance) : '$ ____________'}</td><td>${st ? ok(eq(st.balance, r.bank_book)) : '<small>No reconciliation saved in Banking for this month: write the statement balance here.</small>'}</td></tr>
    <tr><td>Client account balance in the books (1010) on ${esc(r.to)}</td><td class="n">${m(r.bank_book)}</td><td></td></tr>
    <tr><td>Total of all client balances (list below)</td><td class="n">${m(r.liability_total)}</td><td>${eq(r.bank_book, r.liability_total) ? ok(true) : +r.bank_book > +r.liability_total ? '<b style="color:#067647">✓ Covered</b>' : '<b style="color:#B42318">✗ Short: the client account holds less than is owed to clients (s. 8.1)</b>'}</td></tr>
    ${+r.bank_book - +r.liability_total > 0.004 ? `<tr><td>The licensee's own money in the client account for bank fees (s. 5.1(a); not client money)</td><td class="n">${m(+r.bank_book - +r.liability_total)}</td><td></td></tr>` : ''}
    <tr><td>Any client balance below zero</td><td class="n">${neg ? 'Yes' : 'No'}</td><td>${neg ? '<b style="color:#B42318">✗ Not allowed (s. 6.3)</b>' : '<b style="color:#067647">✓</b>'}</td></tr></tbody></table>
  <h2>2. Money held for each client</h2>${r.clients.length ? `<table><thead><tr><th>Client</th><th class="n">Start of month</th><th class="n">Received</th><th class="n">Paid out</th><th class="n">End of month</th></tr></thead><tbody>
    ${r.clients.map((c) => `<tr><td>${esc(c.name)}</td><td class="n">${m(c.opening)}</td><td class="n">${m(c.received)}</td><td class="n">${m(c.paid_out)}</td><td class="n"><b>${m(c.closing)}</b></td></tr>`).join('')}</tbody>
    <tfoot><tr><td>Total</td><td class="n">${m(r.clients.reduce((x, c) => x + +c.opening, 0))}</td><td class="n">${m(r.clients.reduce((x, c) => x + +c.received, 0))}</td><td class="n">${m(r.clients.reduce((x, c) => x + +c.paid_out, 0))}</td><td class="n">${m(r.liability_total)}</td></tr></tfoot></table>` : '<p>No client money held this month.</p>'}
  <h2>3. Movements in the month</h2>${r.movements.length ? `<table><thead><tr><th>Date</th><th>Client</th><th>What</th><th>Reference / invoice</th><th class="n">In</th><th class="n">Out</th></tr></thead><tbody>
    ${r.movements.map((x) => `<tr><td>${esc(x.date)}</td><td>${esc(x.name || '')}</td><td>${esc(x.what || '')}${x.method ? ` <small>(${esc(x.method)})</small>` : ''}</td><td>${esc([x.ref, x.invoices].filter(Boolean).join(' · '))}</td><td class="n">${+x.in ? m(x.in) : ''}</td><td class="n">${+x.out ? m(x.out) : ''}</td></tr>`).join('')}</tbody></table>` : '<p>No money in or out this month.</p>'}
  <p><small>Money leaves the client account only for fees or disbursements already invoiced to the client, refunds, or transfers the client directed in writing (s. 6.1), by cheque or by electronic transfer to the business account in the licensee's name (s. 6.4). Reconcile within 90 days after the month ends, and keep this report, the bank statement and the supporting documents at the principal business address for at least 6 years (s. 9.1).</small></p>
  ${r.signed_off ? `<p><b>Month signed off</b> on ${esc(fmtDate(r.signed_off.at))}${r.signed_off.note ? ` · ${esc(r.signed_off.note)}` : ''}</p>` : ''}
  <div class="sig"><div>Reconciled by (RCIC)</div><div>Signature</div><div>Date</div></div></div>`;
}
