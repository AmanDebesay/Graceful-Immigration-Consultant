// "Transfers to make": the weekly trust → operating list (Trust page and Weekly report).
// (a) Earned fees waiting to be invoiced and moved (the open trust reminders, with each client's trust balance).
// (b) Payments taken from a client's trust funds: moved in the books, still to move at the bank. Tick them and
//     "Mark as moved at the bank" once the e-transfer or cheque from the trust account to the operating account is done.
// A move also drops off this list once its trust-bank line is ticked in Banking → Reconcile.
import { can, esc, icon, fmtDate, rpc, modal, toast, fail, today } from './core.js';
import { money, clearFinCache } from './fin.js';

export async function transfersCard(box) {
  if (!box) return;
  let d;
  try { d = await rpc('trust_transfers_due'); } catch (e) { box.innerHTML = `<div class="card-b"><div class="alert err">${esc(e.message)}</div></div>`; return; }
  const manage = can('finance.manage');
  const earned = d.earned || [], bank = d.to_bank || [];
  const tBank = bank.reduce((s, r) => s + +r.amount, 0);
  const link = (id, t) => `<a href="#/contacts/${id}" style="font-weight:700">${esc(t)}</a>`;
  box.innerHTML = `<div class="card-h"><h3>${icon('route')} Transfers to make: trust → operating</h3>
      <span class="badge ${earned.length || bank.length ? 'b-AMBER' : 'b-GREEN'}">${earned.length + bank.length}</span></div>
    <div class="card-b">
      <p class="dk-muted" style="margin:0 0 12px;font-size:13px">Check this at least once a week (a task reminds you every Friday). Order: invoice the work → Receive payment → <b>Transfer from client’s trust funds</b> → move the money at the bank → reconcile.</p>
      <h4 style="margin:0 0 6px;font-size:14px">1. Move at the bank ${bank.length ? `<span class="dk-muted" style="font-weight:500">· ${money(tBank)} in all</span>` : ''}</h4>
      ${bank.length ? `<table class="t"><thead><tr>${manage ? '<th style="width:28px"><input type="checkbox" id="ttAll" aria-label="Select all"></th>' : ''}<th>Date</th><th>Client</th><th>Receipt</th><th style="text-align:right">Amount</th></tr></thead><tbody>
        ${bank.map((r) => `<tr>${manage ? `<td><input type="checkbox" class="tt" value="${r.payment_id}" data-v="${r.amount}"></td>` : ''}<td>${fmtDate(r.date)}</td><td>${link(r.contact_id, r.client)}</td><td>${esc(r.number || '')}</td><td style="text-align:right"><b>${money(r.amount)}</b></td></tr>`).join('')}</tbody></table>
        ${manage ? `<div class="row" style="justify-content:flex-end;gap:8px;margin-top:8px;align-items:center"><small class="dk-muted" id="ttSel"></small><button class="btn btn-gold btn-sm" id="ttDone" disabled>${icon('check')} Mark as moved at the bank</button></div>` : ''}`
        : '<div class="dk-muted" style="font-size:13px">Nothing waiting: every amount taken from trust in the books has been moved at the bank.</div>'}
      <h4 style="margin:16px 0 6px;font-size:14px">2. Earned fees to invoice and move</h4>
      ${earned.length ? `<table class="t"><tbody>${earned.map((r) => `<tr><td>${link(r.contact_id, r.client)}<br><small class="dk-muted">${esc(r.why)}</small></td>
          <td style="text-align:right;white-space:nowrap">${money(r.balance)} <small class="dk-muted">in trust</small></td></tr>`).join('')}</tbody></table>`
        : '<div class="dk-muted" style="font-size:13px">Nothing waiting. An item appears when work is done (consultation, assessment final, case submitted or decided, milestone date, stage closed) and the client has money in trust.</div>'}
      <h4 style="margin:16px 0 6px;font-size:14px">3. Reconcile</h4>
      <div style="font-size:13px">Banking → Reconcile: the trust account (last done <b>${d.last_reconciled ? fmtDate(d.last_reconciled) : 'never'}</b>) and the operating account (last done <b>${d.last_reconciled_operating ? fmtDate(d.last_reconciled_operating) : 'never'}</b>). <a href="#/banking">Open Banking →</a></div>
    </div>`;
  if (!manage || !bank.length) return;
  const boxes = () => [...box.querySelectorAll('.tt')], picked = () => boxes().filter((b) => b.checked);
  const upd = () => { const p = picked(); box.querySelector('#ttDone').disabled = !p.length;
    box.querySelector('#ttSel').textContent = p.length ? `${p.length} selected · ${money(p.reduce((s, b) => s + +b.dataset.v, 0))}` : ''; };
  box.querySelector('#ttAll').onchange = (e) => { boxes().forEach((b) => { b.checked = e.target.checked; }); upd(); };
  boxes().forEach((b) => { b.onchange = upd; });
  box.querySelector('#ttDone').onclick = () => {
    const p = picked(), total = p.reduce((s, b) => s + +b.dataset.v, 0);
    modal({ title: 'Moved at the bank', body: `<p style="margin-top:0">Confirm that <b>${money(total)}</b> (${p.length} payment${p.length > 1 ? 's' : ''}) was moved from the trust account to the operating account at the bank.</p>
        <div class="row-2"><div class="field"><label>Date of the bank transfer</label><input class="input" type="date" id="ttD" value="${today()}"></div>
        <div class="field"><label>Reference <span class="dk-muted">(optional)</span></label><input class="input" id="ttN" placeholder="e.g. e-transfer ref or cheque no."></div></div><span data-noai></span>`,
      actions: [{ label: 'Cancel' }, { label: 'Mark as moved', cls: 'btn-gold', onClick: async (m) => {
        const date = m.querySelector('#ttD').value; if (!date) throw new Error('Enter the date of the bank transfer.');
        await rpc('mark_trust_moved', { p_ids: p.map((b) => b.value), p_date: date, p_note: m.querySelector('#ttN').value || null });
        clearFinCache(); toast('Marked as moved at the bank'); transfersCard(box).catch(fail);
      } }] });
  };
}
