// Contractor Invoices (owner / finance): invoices sent by contractors. Review the formal invoice and their attached PDF,
// then Approve, ask for changes (with a reason), or Mark paid (date, method, reference and the CAD amount that left
// the bank). The contractor is notified at each step. Excel export for the books.
import { db, state, can, esc, icon, fmtDate, modal, toast, fail, timeAgo } from '../core.js';
import { ST, money, statusBadge, org, contractorAgreement, invoiceHtml, whoFrom } from '../contractor-invoice-common.js';

const nameOf = (id) => state.staff.find((x) => x.id === id)?.full_name || 'Contractor';
const METHODS = ['Wise', 'Bank wire', 'Remitly', 'PayPal', 'Western Union', 'Interac e-Transfer', 'Other'];

export async function render(el) {
  let filter = sessionStorage.getItem('gi_ci_f') || 'submitted';
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  let openId = qs.get('i');
  const o = await org();

  async function draw() {
    const { data, error } = await db.from('contractor_invoices').select('*').order('submitted_at', { ascending: false });
    if (error) { el.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
    const all = data || [], list = all.filter((i) => filter === 'all' || i.status === filter);
    const sum = (l) => Object.entries(l.reduce((m, i) => ({ ...m, [i.currency]: (m[i.currency] || 0) + Number(i.total) }), {})).map(([c, n]) => money(n, c)).join(' + ') || '—';
    const yr = String(new Date().getFullYear()), paidYr = all.filter((i) => i.status === 'paid' && (i.paid_on || '').startsWith(yr));
    el.innerHTML = `<div class="alert info" style="margin-bottom:14px">Contractors send their invoices from their own dashboard (<b>My Invoices</b>). Check the work was delivered, then <b>Approve</b> and <b>Mark paid</b> when the money is sent. Record the payment in <a href="#/expenses">Expenses &amp; Bills</a> too (account: Contractors / subcontractors).</div>
      <div class="pd-kpis" style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:14px">
        ${[['Waiting for review', all.filter((i) => i.status === 'submitted').length, sum(all.filter((i) => i.status === 'submitted'))], ['Approved, to pay', all.filter((i) => i.status === 'approved').length, sum(all.filter((i) => i.status === 'approved'))],
          [`Paid in ${yr}`, paidYr.length, `${sum(paidYr)}${paidYr.some((i) => i.paid_cad) ? ` · CA$${paidYr.reduce((n, i) => n + Number(i.paid_cad || 0), 0).toLocaleString('en-CA', { minimumFractionDigits: 2 })} from the bank` : ''}`], ['Needs changes', all.filter((i) => i.status === 'rejected').length, '']]
          .map(([l, n, s]) => `<div class="card" style="padding:12px 14px"><small class="dk-muted" style="font-weight:600">${l}</small><div style="font-size:24px;font-family:Georgia,serif;color:#0B2A5C;font-weight:bold">${n}</div><small>${s}</small></div>`).join('')}</div>
      <div class="toolbar"><div class="seg" id="f">${[['submitted', 'To review'], ['approved', 'To pay'], ['paid', 'Paid'], ['rejected', 'Needs changes'], ['all', 'All']].map(([k, l]) => `<button data-k="${k}" class="${filter === k ? 'on' : ''}">${l}</button>`).join('')}</div><div class="grow"></div><button class="btn" id="xl">${icon('file')} Excel</button></div>
      <div class="card"><div class="table-wrap">${list.length ? `<table class="t"><thead><tr><th>Contractor</th><th>Invoice</th><th>Period</th><th>Total</th><th>Status</th><th></th></tr></thead><tbody>${list.map((i) => `<tr>
        <td><b>${esc(nameOf(i.profile_id))}</b></td><td><b>${esc(i.invoice_no)}</b><br><small class="dk-muted">${fmtDate(i.issue_date)} · received ${timeAgo(i.submitted_at)}</small></td>
        <td>${i.period_start ? `${fmtDate(i.period_start, { month: 'short', day: 'numeric' })} – ${fmtDate(i.period_end)}` : '—'}</td><td><b>${money(i.total, i.currency)}</b>${i.paid_cad ? `<br><small class="dk-muted">CA$${Number(i.paid_cad).toFixed(2)} paid</small>` : ''}</td>
        <td>${statusBadge(i.status)}${i.status === 'paid' ? `<br><small class="dk-muted">${i.paid_on ? fmtDate(i.paid_on) : ''}${i.paid_method ? ' · ' + esc(i.paid_method) : ''}</small>` : ''}</td>
        <td style="text-align:right"><button class="btn btn-sm${i.status === 'submitted' || i.status === 'approved' ? ' btn-gold' : ''}" data-open="${i.id}">${i.status === 'submitted' ? 'Review' : i.status === 'approved' ? 'Mark paid' : 'Open'}</button></td></tr>`).join('')}</tbody></table>`
        : `<div class="empty">${icon('file')}<div>${filter === 'submitted' ? 'No invoices waiting for review.' : 'Nothing here.'}</div></div>`}</div></div>`;
    el.querySelector('#f').onclick = (e) => { const k = e.target.closest('[data-k]')?.dataset.k; if (k) { filter = k; sessionStorage.setItem('gi_ci_f', k); draw(); } };
    el.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => open(all.find((x) => x.id === b.dataset.open))));
    el.querySelector('#xl').onclick = async (e) => { const b = e.currentTarget; b.disabled = true; try {
      const { downloadXlsx } = await import('../fin.js');
      await downloadXlsx(`Contractor invoices ${new Date().toLocaleDateString('en-CA')}.xlsx`, [['Invoices', [['Contractor', 'Invoice no.', 'Invoice date', 'Period from', 'Period to', 'Currency', 'Subtotal', 'Tax', 'Total', 'Status', 'Received', 'Paid on', 'Method', 'Reference', 'CAD paid', 'Lines', 'Office note'],
        ...all.map((i) => [nameOf(i.profile_id), i.invoice_no, i.issue_date, i.period_start || '', i.period_end || '', i.currency, Number(i.subtotal), Number(i.tax), Number(i.total), ST[i.status]?.[0] || i.status, i.submitted_at.slice(0, 10), i.paid_on || '', i.paid_method || '', i.paid_reference || '', i.paid_cad == null ? '' : Number(i.paid_cad),
          (i.lines || []).map((l) => `${l.d} (${l.qty ?? 1} × ${l.rate})`).join('; '), i.review_note || ''])], [22, 14, 12, 12, 12, 9, 11, 9, 11, 18, 12, 12, 14, 16, 11, 50, 30]]]);
    } catch (err) { fail(err); } b.disabled = false; };
    if (openId) { const i = all.find((x) => x.id === openId); openId = null; if (i) open(i); }
  }

  async function open(i) {
    const p = state.staff.find((x) => x.id === i.profile_id), agr = await contractorAgreement(i.profile_id), who = whoFrom(agr, p);
    const html = invoiceHtml(i, who, o), fee = agr?.data?.fee_amount, boss = can('staff.manage') || can('finance.manage');
    const acts = [];
    if (i.file_path) acts.push({ label: 'Their attached PDF', onClick: async () => { const { data: u, error: e } = await db.storage.from('staff-files').createSignedUrl(i.file_path, 600); if (e) throw e; window.open(u.signedUrl, '_blank', 'noopener'); return false; } });
    acts.push({ label: 'Print / PDF', onClick: async () => { (await import('./agreement.js')).printDoc(html, `Invoice ${i.invoice_no} - ${who.name}`, ''); return false; } });
    if (boss && ['submitted', 'approved'].includes(i.status)) acts.push({ label: 'Needs changes', onClick: () => { reject(i); } });
    if (boss && i.status === 'submitted') acts.push({ label: 'Approve', cls: 'btn-primary', onClick: async () => { const { error } = await db.from('contractor_invoices').update({ status: 'approved' }).eq('id', i.id); if (error) throw error; toast(`Approved. ${nameOf(i.profile_id)} is notified.`); draw(); } });
    if (boss && ['submitted', 'approved'].includes(i.status)) acts.push({ label: 'Mark paid', cls: 'btn-gold', onClick: () => { pay(i); } });
    modal({ title: `${nameOf(i.profile_id)} · invoice ${i.invoice_no}`, wide: true,
      body: `<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:10px">${statusBadge(i.status)}<small class="dk-muted">Received ${fmtDate(i.submitted_at)}</small>
          ${agr ? `<small>Agreement: <b>${agr.status === 'signed' ? 'signed' : 'not signed yet'}</b>${fee ? ` · agreed fee ${money(fee, agr.data.fee_currency || 'USD')} per ${esc(agr.data.fee_period || 'month')}` : ''}</small>` : '<small style="color:#B42318">No contractor agreement found for this person</small>'}
          ${fee && Number(i.total) > Number(fee) && agr?.data?.fee_period === 'month' ? '<span class="badge b-red">More than the monthly fee</span>' : ''}</div>
        ${i.review_note ? `<div class="alert info" style="margin-bottom:10px">Your note: ${esc(i.review_note)}</div>` : ''}
        <div style="max-height:60vh;overflow:auto;background:#fff;padding:22px;border:1px solid #ECE6DA;border-radius:10px">${html}</div>`,
      actions: [...acts, { label: 'Close' }] });
  }

  function reject(i) {
    modal({ title: `Ask for changes: ${i.invoice_no}`, body: `<p class="dk-muted">${esc(nameOf(i.profile_id))} is notified and can fix and resend the invoice.</p><textarea class="input" id="r" rows="3" placeholder="e.g. Please list the videos delivered and correct the period."></textarea>`,
      actions: [{ label: 'Cancel' }, { label: 'Send back', cls: 'btn-primary', onClick: async (m) => { const r = m.querySelector('#r').value.trim(); if (r.length < 3) throw new Error('Write what needs to change.');
        const { error } = await db.from('contractor_invoices').update({ status: 'rejected', review_note: r }).eq('id', i.id); if (error) throw error; toast('Sent back for changes'); draw(); } }] });
  }

  function pay(i) {
    modal({ title: `Mark paid: ${i.invoice_no} · ${money(i.total, i.currency)}`,
      body: `<div class="row-2"><div class="field"><label>Paid on</label><input class="input" type="date" id="d" value="${new Date().toLocaleDateString('en-CA')}"></div>
        <div class="field"><label>Method</label><select class="input" id="m">${METHODS.map((x) => `<option>${x}</option>`).join('')}</select></div></div>
        <div class="row-2"><div class="field"><label>Reference / transfer no.</label><input class="input" id="r"></div>
        <div class="field"><label>Amount that left your bank (CAD)</label><input class="input" type="number" min="0" step="0.01" id="c" placeholder="incl. fees"></div></div>
        <p class="dk-muted" style="font-size:12.5px">The CAD amount is what you record as the expense for your books (keep the transfer receipt).</p>`,
      actions: [{ label: 'Cancel' }, { label: 'Mark paid', cls: 'btn-gold', onClick: async (m) => {
        const c = m.querySelector('#c').value;
        const { error } = await db.from('contractor_invoices').update({ status: 'paid', paid_on: m.querySelector('#d').value || null, paid_method: m.querySelector('#m').value, paid_reference: m.querySelector('#r').value.trim() || null, paid_cad: c === '' ? null : Number(c) }).eq('id', i.id);
        if (error) throw error; toast(`Marked paid. ${nameOf(i.profile_id)} is notified.`); draw();
      } }] });
  }

  draw();
}
