// My Invoices (contractors): send an invoice to the office for the work of a period, see its status, fix it when the
// office asks for changes, and see when it is paid. The office is notified (bell + Teams) when an invoice arrives.
import { db, state, esc, icon, fmtDate, modal, confirmBox, toast, fail, timeAgo } from '../core.js';
import { ST, CURRENCIES, money, lineAmt, statusBadge, org, contractorAgreement, invoiceHtml, whoFrom } from '../contractor-invoice-common.js';

const ymd = (d) => d.toLocaleDateString('en-CA');
const PERIOD = { month: 'month', week: 'week', 'two weeks': 'two weeks', project: 'project', video: 'video' };

export async function render(el) {
  const me = state.profile;
  const [{ data, error }, agr, o] = await Promise.all([db.from('contractor_invoices').select('*').eq('profile_id', me.id).order('issue_date', { ascending: false }).order('created_at', { ascending: false }), contractorAgreement(me.id), org()]);
  if (error) { el.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
  const list = data || [], d = agr?.data || {}, who = whoFrom(agr, me);
  const cur = d.fee_currency || 'USD', fee = Number(String(d.fee_amount || '').replace(/[^0-9.]/g, '')) || 0;
  const paidYr = list.filter((i) => i.status === 'paid' && (i.paid_on || '').startsWith(String(new Date().getFullYear())));
  const open = list.filter((i) => ['submitted', 'approved'].includes(i.status));
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');

  el.innerHTML = `<div class="pd-hero" style="display:flex;gap:16px;align-items:flex-end;flex-wrap:wrap;background:linear-gradient(135deg,#0B2A5C,#163C7A);color:#fff;border-radius:18px;padding:20px 22px;margin-bottom:14px;border-bottom:4px solid #D6A23A">
      <div style="flex:1;min-width:260px"><div style="font-size:11px;letter-spacing:.2em;font-weight:700;color:#F2C462">CONTRACTOR</div><h2 style="margin:2px 0 4px;font-family:Georgia,serif;font-size:26px;color:#fff">My invoices</h2>
        <p style="margin:0;color:#D5DEEE;font-size:13.5px;max-width:640px">At the end of each ${esc(PERIOD[d.fee_period] || 'period')}, send your invoice here. The office reviews it and pays ${esc(d.payment_terms || 'after approval')}. You are notified at each step.</p></div>
      <button class="btn btn-gold" id="new">${icon('plus')} New invoice</button></div>
    ${agr ? `<div class="card" style="margin-bottom:14px"><div class="card-b" style="display:flex;gap:22px;flex-wrap:wrap;align-items:center">
      <div><small class="dk-muted">Your agreement</small><br><b>${esc(agr.status === 'signed' ? 'Signed' : 'Waiting for signature')}</b></div>
      ${fee ? `<div><small class="dk-muted">Agreed fee</small><br><b>${money(fee, cur)} per ${esc(d.fee_period || 'month')}</b></div>` : ''}
      ${d.payment_method ? `<div><small class="dk-muted">Paid by</small><br><b>${esc(d.payment_method)}</b></div>` : ''}
      <div><small class="dk-muted">Open invoices</small><br><b>${open.length ? money(open.reduce((n, i) => n + Number(i.total), 0), open[0].currency) : '—'}</b></div>
      <div><small class="dk-muted">Paid in ${new Date().getFullYear()}</small><br><b>${paidYr.length ? money(paidYr.reduce((n, i) => n + Number(i.total), 0), paidYr[0].currency) : '—'}</b></div></div></div>`
      : '<div class="alert info" style="margin-bottom:14px">Your contractor agreement isn’t in the dashboard yet. You can still send an invoice; the office will match it to your agreement.</div>'}
    <div class="card"><div class="card-h"><h3>${icon('file')} Invoices</h3></div><div class="table-wrap">
      ${list.length ? `<table class="t"><thead><tr><th>Invoice</th><th>Period</th><th>Total</th><th>Status</th><th></th></tr></thead><tbody>${list.map((i) => `<tr>
        <td><b>${esc(i.invoice_no)}</b><br><small class="dk-muted">${fmtDate(i.issue_date)} · sent ${timeAgo(i.submitted_at)}</small></td>
        <td>${i.period_start ? `${fmtDate(i.period_start, { month: 'short', day: 'numeric' })} – ${fmtDate(i.period_end)}` : '—'}</td><td><b>${money(i.total, i.currency)}</b></td>
        <td>${statusBadge(i.status)}${i.status === 'rejected' && i.review_note ? `<br><small style="color:#B42318">${esc(i.review_note)}</small>` : ''}${i.status === 'paid' ? `<br><small class="dk-muted">${i.paid_on ? fmtDate(i.paid_on) : ''}${i.paid_method ? ' · ' + esc(i.paid_method) : ''}${i.paid_reference ? ' · ref ' + esc(i.paid_reference) : ''}</small>` : ''}</td>
        <td style="text-align:right;white-space:nowrap"><button class="btn btn-sm" data-view="${i.id}">${icon('file')} View</button>${['submitted', 'rejected'].includes(i.status) ? ` <button class="btn btn-sm${i.status === 'rejected' ? ' btn-gold' : ''}" data-edit="${i.id}">${icon('edit')} ${i.status === 'rejected' ? 'Fix and resend' : 'Edit'}</button>` : ''}${i.status === 'submitted' ? ` <button class="btn btn-sm btn-ghost" data-del="${i.id}" title="Withdraw">${icon('trash')}</button>` : ''}</td></tr>`).join('')}</tbody></table>`
        : `<div class="empty">${icon('file')}<div><b>No invoices yet</b><br>Click “New invoice” at the end of your first ${esc(d.fee_period || 'period')}.</div></div>`}</div></div>`;

  el.querySelector('#new').onclick = () => edit(null);
  el.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => edit(list.find((x) => x.id === b.dataset.edit))));
  el.querySelectorAll('[data-view]').forEach((b) => (b.onclick = () => view(list.find((x) => x.id === b.dataset.view))));
  el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => { const i = list.find((x) => x.id === b.dataset.del); if (!(await confirmBox('Withdraw invoice', `Withdraw invoice ${i.invoice_no}?`, 'Withdraw', true))) return; const { error: e } = await db.from('contractor_invoices').delete().eq('id', i.id); if (e) return fail(e); toast('Invoice withdrawn'); render(el); }));
  if (qs.get('i')) { const i = list.find((x) => x.id === qs.get('i')); if (i) view(i); }

  function view(i) {
    const html = invoiceHtml(i, who, o);
    modal({ title: `Invoice ${i.invoice_no}`, wide: true, body: `<div style="margin-bottom:10px">${statusBadge(i.status)}${i.review_note ? ` <small>${esc(i.review_note)}</small>` : ''}</div><div style="max-height:62vh;overflow:auto;background:#fff;padding:22px;border:1px solid #ECE6DA;border-radius:10px">${html}</div>`,
      actions: [...(i.file_path ? [{ label: 'My attached PDF', onClick: async () => { const { data: u, error: e } = await db.storage.from('staff-files').createSignedUrl(i.file_path, 600); if (e) throw e; window.open(u.signedUrl, '_blank', 'noopener'); return false; } }] : []),
        { label: 'Print / PDF', onClick: async () => { (await import('./agreement.js')).printDoc(html, `Invoice ${i.invoice_no} - ${who.name}`, ''); return false; } }, { label: 'Close', cls: 'btn-primary' }] });
  }

  function edit(i0) {
    const isNew = !i0, last = list[0];
    const now = new Date(), firstThis = new Date(now.getFullYear(), now.getMonth(), 1), lastPrev = new Date(firstThis - 864e5), firstPrev = new Date(lastPrev.getFullYear(), lastPrev.getMonth(), 1);
    const useThis = now.getDate() >= 25, ps = useThis ? firstThis : firstPrev, pe = useThis ? new Date(now.getFullYear(), now.getMonth() + 1, 0) : lastPrev;
    const monthName = ps.toLocaleDateString('en-CA', { month: 'long', year: 'numeric' });
    const nextNo = () => { const y = now.getFullYear(), n = list.filter((x) => String(x.invoice_no).startsWith(`INV-${y}-`)).length + 1; return `INV-${y}-${String(n).padStart(3, '0')}`; };
    const inv = i0 ? { ...i0, lines: (i0.lines || []).map((l) => ({ ...l })) } : {
      invoice_no: nextNo(), issue_date: ymd(now), period_start: ymd(ps), period_end: ymd(pe), currency: cur, tax: 0, pay_to: last?.pay_to || d.payment_details || '', notes: '',
      lines: [{ d: `${agr?.data?.role_title || 'Marketing, graphics and social media services'} for ${monthName}`, qty: 1, rate: fee || '' }] };
    let file = null;
    modal({ title: isNew ? 'New invoice' : `Edit invoice ${inv.invoice_no}`, wide: true,
      body: `<div class="ci-grid"><div>
        ${i0?.status === 'rejected' && i0.review_note ? `<div class="alert err" style="margin-bottom:10px"><b>The office asked:</b> ${esc(i0.review_note)}</div>` : ''}
        <div class="row-2"><div class="field"><label>Invoice number</label><input class="input" id="no" value="${esc(inv.invoice_no)}" maxlength="40"></div><div class="field"><label>Invoice date</label><input class="input" type="date" id="dt" value="${esc(inv.issue_date)}"></div></div>
        <div class="row-2"><div class="field"><label>Work from</label><input class="input" type="date" id="ps" value="${esc(inv.period_start || '')}"></div><div class="field"><label>Work to</label><input class="input" type="date" id="pe" value="${esc(inv.period_end || '')}"></div></div>
        <div class="field"><label>What you are charging for</label><div id="ls"></div><button type="button" class="btn btn-sm" id="addL">${icon('plus')} Add line</button></div>
        <div class="row-2"><div class="field"><label>Currency</label><select class="input" id="cu">${CURRENCIES.map((c) => `<option ${c === inv.currency ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
          <div class="field"><label>Tax (if you charge any)</label><input class="input" type="number" min="0" step="0.01" id="tx" value="${esc(inv.tax || 0)}"></div></div>
        <div class="field"><label>How you want to be paid <small class="dk-muted">(bank / transfer details: remembered for next time)</small></label><textarea class="input" id="pt" rows="2">${esc(inv.pay_to || '')}</textarea></div>
        <div class="field"><label>Notes <small class="dk-muted">(optional) e.g. list of videos delivered</small></label><textarea class="input" id="nt" rows="2">${esc(inv.notes || '')}</textarea></div>
        <div class="field"><label>Attach your own invoice PDF <small class="dk-muted">(optional)</small></label><input type="file" id="fl" accept="application/pdf,image/*" class="input"></div>
      </div><div><div style="font-size:12px;font-weight:700;color:var(--muted);margin-bottom:6px;text-transform:uppercase;letter-spacing:.06em">Preview</div><div id="pv" class="ci-pv"></div></div></div>
      <style>.ci-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);gap:18px}.ci-pv{border:1px solid #ECE6DA;border-radius:10px;padding:16px;background:#fff;max-height:66vh;overflow:auto;zoom:.8}
      .ci-l{display:grid;grid-template-columns:minmax(0,1fr) 64px 96px 30px;gap:6px;margin-bottom:6px}@media(max-width:900px){.ci-grid{grid-template-columns:1fr}}</style>`,
      onOpen: (m) => {
        const $ = (q) => m.querySelector(q);
        const read = () => { inv.invoice_no = $('#no').value.trim(); inv.issue_date = $('#dt').value; inv.period_start = $('#ps').value || null; inv.period_end = $('#pe').value || null;
          inv.currency = $('#cu').value; inv.tax = Number($('#tx').value) || 0; inv.pay_to = $('#pt').value.trim(); inv.notes = $('#nt').value.trim(); };
        const prev = () => { read(); $('#pv').innerHTML = invoiceHtml(inv, who, o); };
        const drawL = () => { $('#ls').innerHTML = inv.lines.map((l, k) => `<div class="ci-l" data-k="${k}"><input class="input" data-f="d" value="${esc(l.d || '')}" placeholder="e.g. 12 short videos"><input class="input" data-f="qty" type="number" min="0" step="any" value="${esc(l.qty ?? 1)}" title="Quantity"><input class="input" data-f="rate" type="number" min="0" step="0.01" value="${esc(l.rate ?? '')}" placeholder="Rate"><button type="button" class="btn btn-sm btn-ghost" data-rm="${k}">${icon('x')}</button></div>`).join(''); prev(); };
        drawL();
        $('#ls').addEventListener('input', (e) => { const r = e.target.closest('.ci-l'); if (r) { inv.lines[+r.dataset.k][e.target.dataset.f] = e.target.value; prev(); } });
        $('#ls').addEventListener('click', (e) => { const b = e.target.closest('[data-rm]'); if (b) { inv.lines.splice(+b.dataset.rm, 1); drawL(); } });
        $('#addL').onclick = () => { inv.lines.push({ d: '', qty: 1, rate: '' }); drawL(); };
        m.querySelectorAll('#no,#dt,#ps,#pe,#cu,#tx,#pt,#nt').forEach((x) => x.addEventListener('input', prev));
        $('#cu').addEventListener('change', prev);
        $('#fl').onchange = (e) => { file = e.target.files[0] || null; if (file && file.size > 20 * 1048576) { file = null; e.target.value = ''; fail(new Error('The file must be under 20 MB.')); } };
      },
      actions: [{ label: 'Cancel' }, { label: isNew ? 'Send invoice to the office' : i0.status === 'rejected' ? 'Resend invoice' : 'Save changes', cls: 'btn-gold', onClick: async (m) => {
        const $ = (q) => m.querySelector(q);
        inv.invoice_no = $('#no').value.trim(); inv.issue_date = $('#dt').value; inv.period_start = $('#ps').value || null; inv.period_end = $('#pe').value || null; inv.currency = $('#cu').value; inv.tax = Number($('#tx').value) || 0; inv.pay_to = $('#pt').value.trim(); inv.notes = $('#nt').value.trim();
        const lines = inv.lines.filter((l) => String(l.d || '').trim() && Number(l.rate) > 0).map((l) => ({ d: String(l.d).trim(), qty: l.qty === '' ? 1 : Number(l.qty), rate: Number(l.rate) }));
        if (!inv.invoice_no) throw new Error('Add an invoice number.');
        if (!lines.length || !lines.some((l) => lineAmt(l) > 0)) throw new Error('Add at least one line with a description and an amount.');
        if (inv.period_start && inv.period_end && inv.period_end < inv.period_start) throw new Error('“Work to” must be after “Work from”.');
        if (!inv.pay_to) throw new Error('Add how you want to be paid.');
        let file_path = i0?.file_path || null;
        if (file) { const path = `${me.id}/invoices/${Date.now()}-${file.name.replace(/[^\w.-]+/g, '_')}`; const { error: e } = await db.storage.from('staff-files').upload(path, file, { contentType: file.type || undefined }); if (e) throw e; file_path = path; }
        const row = { invoice_no: inv.invoice_no, issue_date: inv.issue_date || ymd(new Date()), period_start: inv.period_start, period_end: inv.period_end, currency: inv.currency, lines, tax: inv.tax, pay_to: inv.pay_to, notes: inv.notes || null, file_path };
        const { error: e } = isNew ? await db.from('contractor_invoices').insert(row) : await db.from('contractor_invoices').update(row).eq('id', i0.id);
        if (e) throw new Error(/duplicate|unique/i.test(e.message) ? 'You already used this invoice number. Use a new one.' : e.message);
        toast(isNew ? 'Invoice sent. The office is notified.' : 'Invoice updated'); render(el);
      } }] });
  }
}
