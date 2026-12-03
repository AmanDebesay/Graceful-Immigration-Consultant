import { db, can, esc, icon, fmtDate, rpc, toast, fail, today } from '../core.js';
import { money, num, accounts, isBank, newTransfer, downloadCsv, expenseForm, transferForm, billPaymentForm, issueReceipt } from '../fin.js';
import { parseBankCsv, statementEnd, matchLines } from '../bank-import.js';

const SRC = { invoice: 'Invoice', invoice_void: 'Invoice void', payment: 'Payment', payment_void: 'Payment void', expense: 'Expense', expense_void: 'Expense void',
  bill: 'Bill', bill_void: 'Bill void', bill_payment: 'Bill payment', trust: 'Trust', transfer: 'Transfer', manual: 'Journal' };

// Kept while the page re-draws after a change (e.g. recording a bank fee from an imported bank file)
const keep = { mode: null, account: null, files: {} };

export async function render(el) {
  const all = await accounts(), accs = all.filter((a) => isBank(a) && a.active);
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  let accountId = qs.get('a') || (accs.some((a) => a.id === keep.account) ? keep.account : accs[0]?.id);
  let mode = keep.mode || 'register';
  const manage = can('finance.manage');

  const balances = {};
  for (const a of accs) {
    const { data } = await db.from('journal_lines').select('debit, credit').eq('account_id', a.id);
    balances[a.id] = (data || []).reduce((s, l) => s + +l.debit - +l.credit, 0);
  }

  el.innerHTML = `<div class="bank-cards">${accs.map((a) => `<button class="card bank-card" data-a="${a.id}">
      <small>${esc(a.code)} · ${a.subtype === 'trust_bank' ? 'Trust' : a.subtype === 'credit_card' ? 'Credit card' : 'Bank'}</small><b>${esc(a.name)}</b>
      <span>${money(a.subtype === 'credit_card' ? -balances[a.id] : balances[a.id])}</span><em>In books</em></button>`).join('')}</div>
    <div class="toolbar"><div class="seg" id="mode"><button data-k="register">Register</button>${manage ? '<button data-k="reconcile">Reconcile</button>' : ''}</div>
      <div class="grow"></div><button class="btn" id="csv">${icon('file')} Export</button>${manage ? `<button class="btn" id="xfer">Transfer</button>` : ''}</div>
    <div id="body"></div>`;
  el.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => { accountId = keep.account = b.dataset.a; draw(); }));
  el.querySelector('#mode').onclick = (e) => { if (e.target.dataset.k) { mode = keep.mode = e.target.dataset.k; draw(); } };
  el.querySelector('#xfer')?.addEventListener('click', () => newTransfer());
  window.addEventListener('books-changed', () => render(el), { once: true });
  let lines = [];

  async function draw() {
    el.querySelectorAll('[data-a]').forEach((b) => b.classList.toggle('sel', b.dataset.a === accountId));
    el.querySelectorAll('#mode button').forEach((b) => b.classList.toggle('on', b.dataset.k === mode));
    const acct = accs.find((a) => a.id === accountId);
    const body = el.querySelector('#body');
    if (!acct) { body.innerHTML = '<div class="empty">No bank accounts. Add one in Chart of Accounts.</div>'; return; }
    const { data } = await db.from('journal_lines').select('id, entry_id, debit, credit, description, cleared, reconciled_id, journal_entries(id, entry_date, memo, source_type, source_id, entry_no), contacts(full_name), vendors(name)')
      .eq('account_id', accountId).limit(5000);
    lines = (data || []).sort((a, b) => a.journal_entries.entry_date.localeCompare(b.journal_entries.entry_date) || a.id - b.id);
    const liability = acct.subtype === 'credit_card';
    if (mode === 'register') {
      let run = 0;
      const rows = lines.map((l) => { run += +l.debit - +l.credit; return { ...l, run }; }).reverse();
      body.innerHTML = `<div class="card"><div class="card-h"><h3>${esc(acct.name)} register</h3><small style="color:var(--muted)">${lines.length} transactions</small></div>
        <div class="table-wrap">${rows.length ? `<table class="t"><thead><tr><th>Date</th><th>Type</th><th>Payee / client</th><th>Memo</th><th style="text-align:right">${liability ? 'Charge' : 'Payment'}</th><th style="text-align:right">${liability ? 'Payment' : 'Deposit'}</th><th style="text-align:center">✓</th><th style="text-align:right">Balance</th><th></th></tr></thead><tbody>
        ${rows.map((l) => `<tr><td>${fmtDate(l.journal_entries.entry_date)}</td><td><span class="badge plain">${SRC[l.journal_entries.source_type] || ''}</span></td>
          <td>${esc(l.contacts?.full_name || l.vendors?.name || '')}</td><td>${esc(l.description || l.journal_entries.memo || '')}</td>
          <td style="text-align:right">${+l.credit ? money(l.credit) : ''}</td><td style="text-align:right">${+l.debit ? money(l.debit) : ''}</td>
          <td style="text-align:center">${l.reconciled_id ? '<b title="Reconciled">R</b>' : l.cleared ? 'C' : ''}</td><td style="text-align:right"><b>${money(liability ? -l.run : l.run)}</b></td><td style="text-align:right;white-space:nowrap">${action(l)}</td></tr>`).join('')}</tbody></table>`
        : `<div class="empty">${icon('briefcase')}<div>No transactions in this account yet.</div></div>`}</div></div>`;
      body.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => editLine(lines.find((x) => String(x.id) === b.dataset.edit))));
      return;
    }
    // Reconcile
    const { data: last } = await db.from('reconciliations').select('*').eq('account_id', accountId).order('statement_date', { ascending: false }).limit(1);
    const begin = lines.filter((l) => l.reconciled_id).reduce((s, l) => s + +l.debit - +l.credit, 0);
    const open = lines.filter((l) => !l.reconciled_id);
    body.innerHTML = `<div class="card"><div class="card-h"><h3>Reconcile ${esc(acct.name)}</h3><small style="color:var(--muted)">${last?.[0] ? 'Last reconciled to ' + fmtDate(last[0].statement_date) : 'Never reconciled'}</small></div>
      <div class="card-b">
        <div class="row-2" style="max-width:560px"><div class="field"><label>Statement ending date</label><input class="input" type="date" id="sd" value="${today()}"></div>
          <div class="field"><label>Statement ending balance${liability ? ' (amount owed)' : ''}</label><input class="input" type="number" step="0.01" id="sb"></div></div>
        <div class="recon-sum"><div><small>Beginning balance</small><b>${money(liability ? -begin : begin)}</b></div><div><small>Cleared</small><b id="rc">—</b></div>
          <div><small>Statement</small><b id="rs">—</b></div><div><small>Difference</small><b id="rd">—</b></div></div>
        <div class="row" style="gap:10px;flex-wrap:wrap;margin:8px 0"><button class="btn btn-gold" id="imp">${icon('upload')} Import bank file (CSV)</button><input type="file" id="impf" accept=".csv,text/csv" hidden>
          <small class="dk-muted" style="flex:1;min-width:240px" id="impn">TD EasyWeb: My Accounts, the account, Download (the arrow icon), choose the dates, CSV. RBC: the account, Download, CSV. Matching lines are ticked for you.</small></div>
        <div id="bankx"></div>
        <p style="color:var(--muted);margin:10px 0">Tick each transaction that appears on your bank statement. When the difference is $0.00, finish.</p>
        <div class="table-wrap">${open.length ? `<table class="t"><thead><tr><th style="width:40px"><input type="checkbox" id="all" aria-label="Select all"></th><th>Date</th><th>Description</th><th style="text-align:right">Out</th><th style="text-align:right">In</th></tr></thead><tbody>
          ${open.map((l) => `<tr><td><input type="checkbox" class="rl" data-id="${l.id}" data-v="${+l.debit - +l.credit}"></td><td>${fmtDate(l.journal_entries.entry_date)}</td>
            <td>${esc(l.contacts?.full_name || l.vendors?.name || '')} ${esc(l.description || l.journal_entries.memo || '')} <span data-tag="${l.id}"></span></td>
            <td style="text-align:right">${+l.credit ? money(l.credit) : ''}</td><td style="text-align:right">${+l.debit ? money(l.debit) : ''}</td></tr>`).join('')}</tbody></table>`
          : '<div class="empty">Everything is reconciled.</div>'}</div>
        <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn btn-gold" id="finish" disabled>Finish reconciliation</button></div>
      </div></div>`;
    const calc = () => {
      const cleared = begin + [...body.querySelectorAll('.rl:checked')].reduce((s, c) => s + +c.dataset.v, 0);
      const stmtRaw = body.querySelector('#sb').value;
      const stmt = stmtRaw === '' ? null : (liability ? -num(stmtRaw) : num(stmtRaw));
      body.querySelector('#rc').textContent = money(liability ? -cleared : cleared);
      body.querySelector('#rs').textContent = stmt === null ? '—' : money(liability ? -stmt : stmt);
      const diff = stmt === null ? null : num(stmt - cleared);
      body.querySelector('#rd').textContent = diff === null ? '—' : money(diff);
      body.querySelector('#rd').style.color = diff === 0 ? 'var(--green)' : 'var(--red)';
      body.querySelector('#finish').disabled = diff !== 0;
      return stmt;
    };
    body.addEventListener('input', calc); body.addEventListener('change', calc);
    body.querySelector('#all')?.addEventListener('change', (e) => { body.querySelectorAll('.rl').forEach((c) => (c.checked = e.target.checked)); calc(); });
    // Bank file: tick the book lines it shows, fill in the statement end, and list what the books are missing.
    const applyFile = () => {
      const f = keep.files[accountId]; if (!f) return;
      const book = open.map((l) => ({ id: l.id, v: num(+l.debit - +l.credit), date: l.journal_entries.entry_date }));
      const pairs = matchLines(f.rows, book), hit = new Set([...pairs.values()].flat()), end = statementEnd(f.rows);
      body.querySelectorAll('.rl').forEach((c) => { if (hit.has(+c.dataset.id)) c.checked = true; });
      if (end.date) body.querySelector('#sd').value = end.date;
      if (end.balance !== null) body.querySelector('#sb').value = liability ? Math.abs(end.balance) : end.balance;
      open.forEach((l) => { const t = body.querySelector(`[data-tag="${l.id}"]`); if (!t) return;
        t.innerHTML = hit.has(l.id) ? '<span class="badge b-GREEN">On the bank file</span>' : l.journal_entries.entry_date <= (end.date || '') ? '<span class="badge b-RED">Not on the bank file</span>' : ''; });
      const miss = f.rows.map((r, i) => ({ ...r, i })).filter((r) => !pairs.has(r.i));
      body.querySelector('#impn').innerHTML = `<b>${esc(f.name)}</b>: ${f.rows.length} line${f.rows.length === 1 ? '' : 's'}, ${pairs.size} matched to the books and ticked${end.balance !== null ? `, statement balance ${money(end.balance)} on ${fmtDate(end.date)}` : ''}. <a href="#" id="impx">Remove file</a>`;
      body.querySelector('#impx').onclick = (e) => { e.preventDefault(); delete keep.files[accountId]; draw(); };
      const isFee = (d) => /fee|charge|plan|service|interac-sc|frais/i.test(d);
      body.querySelector('#bankx').innerHTML = miss.length ? `<div class="alert err" style="display:block"><b>${miss.length} bank line${miss.length === 1 ? ' is' : 's are'} not in the books yet.</b> Record ${miss.length === 1 ? 'it' : 'each one'} with the right button; it is then matched and ticked.
        <table class="t" style="margin-top:8px;background:#fff"><tbody>${miss.map((r) => `<tr><td style="white-space:nowrap">${fmtDate(r.date)}</td><td>${esc(r.desc)}</td><td style="text-align:right;white-space:nowrap"><b>${r.amount < 0 ? '−' : '+'}${money(Math.abs(r.amount))}</b></td>
          <td style="text-align:right;white-space:nowrap">${r.amount < 0 ? `${isFee(r.desc) ? `<button class="btn btn-sm btn-gold" data-fee="${r.i}">Bank fee</button> ` : ''}<button class="btn btn-sm" data-exp="${r.i}">Expense…</button> <button class="btn btn-sm" data-xf="${r.i}">Transfer…</button>`
            : `<button class="btn btn-sm btn-gold" data-rec="${r.i}">Receipt…</button> <button class="btn btn-sm" data-xf="${r.i}">Transfer…</button>`}</td></tr>`).join('')}</tbody></table></div>` : '';
      const fee = all.find((a) => a.code === '5200');
      body.querySelectorAll('[data-fee]').forEach((b) => (b.onclick = async () => {
        const r = f.rows[+b.dataset.fee]; b.disabled = true;
        try {
          await rpc('record_expense', { p: { date: r.date, payee: r.desc || 'Bank fee', account_id: fee?.id, payment_account_id: accountId, amount: Math.abs(r.amount), tax: 0, memo: 'Bank fee (from the bank file)' } });
          toast('Bank fee recorded'); window.dispatchEvent(new Event('books-changed'));
        } catch (e) { b.disabled = false; fail(e); }
      }));
      body.querySelectorAll('[data-exp]').forEach((b) => (b.onclick = () => expenseForm()));
      body.querySelectorAll('[data-xf]').forEach((b) => (b.onclick = () => newTransfer()));
      body.querySelectorAll('[data-rec]').forEach((b) => (b.onclick = () => issueReceipt()));
    };
    body.querySelector('#imp').onclick = () => body.querySelector('#impf').click();
    body.querySelector('#impf').onchange = async (e) => {
      const file = e.target.files[0]; if (!file) return;
      const rows = parseBankCsv(await file.text());
      if (!rows.length) return fail(new Error('No transactions found in this file. Download the CSV (comma-separated) file from the bank.'));
      keep.files[accountId] = { name: file.name, rows }; draw();
    };
    body.querySelector('#finish').onclick = async () => {
      try {
        await rpc('complete_reconciliation', { p_account: accountId, p_statement_date: body.querySelector('#sd').value, p_ending: calc(),
          p_line_ids: [...body.querySelectorAll('.rl:checked')].map((c) => +c.dataset.id) });
        delete keep.files[accountId]; toast('Reconciliation complete'); mode = keep.mode = 'register'; draw();
      } catch (e) { fail(e); }
    };
    applyFile(); calc();
  }
  // Edit straight from the register: expenses, transfers and bill payments open their form; other types open their page.
  const EDIT = ['expense', 'transfer', 'bill_payment'];
  const OPEN = { payment: () => '#/invoices', invoice: (e) => `#/invoices/${e.source_id}`, trust: () => '#/trust', manual: () => '#/journal' };
  function action(l) {
    const e = l.journal_entries;
    if (l.reconciled_id) return `<span title="Reconciled with the bank statement, so it can't be changed" style="color:var(--muted)">${icon('lock')}</span>`;
    if (manage && EDIT.includes(e.source_type)) return `<button class="btn btn-sm" data-edit="${l.id}">Edit</button>`;
    if (OPEN[e.source_type]) return `<a class="btn btn-sm btn-ghost" href="${OPEN[e.source_type](e)}">Open</a>`;
    return '';
  }
  async function editLine(l) {
    const e = l.journal_entries;
    try {
      if (e.source_type === 'expense') {
        const { data: x, error } = await db.from('expenses').select('*, receipts(id, file_path, file_name)').eq('id', e.source_id).single();
        if (error) throw error;
        if (x.voided) throw new Error('This expense was voided, so it can\u2019t be edited.');
        return expenseForm(x);
      }
      if (e.source_type === 'bill_payment') {
        const { data: bp, error } = await db.from('bill_payments').select('*, bills(bill_number, amount, vendors(name))').eq('id', e.source_id).single();
        if (error) throw error;
        return billPaymentForm(bp);
      }
      const { data: ls } = await db.from('journal_lines').select('account_id, debit, credit').eq('entry_id', e.id);
      const to = ls.find((x) => +x.debit > 0), from = ls.find((x) => +x.credit > 0);
      return transferForm({ id: e.id, date: e.entry_date, from: from?.account_id, to: to?.account_id, amount: to ? +to.debit : '', memo: e.memo === 'Transfer' ? '' : e.memo });
    } catch (err) { fail(err); }
  }
  el.querySelector('#csv').onclick = () => downloadCsv('register.csv', [['Date', 'Type', 'Payee', 'Memo', 'Debit', 'Credit', 'Cleared'],
    ...lines.map((l) => [l.journal_entries.entry_date, SRC[l.journal_entries.source_type], l.contacts?.full_name || l.vendors?.name, l.description || l.journal_entries.memo, l.debit, l.credit, l.reconciled_id ? 'R' : ''])]);
  draw();
}
