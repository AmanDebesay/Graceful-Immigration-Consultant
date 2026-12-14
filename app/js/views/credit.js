// Credit: billing the work done for a client, matched to the milestones of their signed agreement.
//   creditPanel(body, contact)  the client file's Credit tab: every milestone and its state, extra services, and checks
//                               that the invoices match the agreement
//   render(el)                  #/billing: the work to bill for the whole firm — to prepare, waiting for approval,
//                               invoiced, catch-up for older files, and the tax rates
// Staff prepare a charge (check the work is done, confirm where the client pays from); only the owner approves it.
// Approving posts the invoice, takes the fee from the client's trust funds when there is money there, and opens the
// invoice email for the owner to send.
import { db, state, can, esc, icon, fmtDate, rpc, toast, fail, modal, staffOptions, staffName } from '../core.js';
import { money, num, orgSettings, itemsList, clearFinCache } from '../fin.js';
import { placeFromContact } from '../tax.js';

const isOwner = () => state.profile?.role === 'owner';
const canPrep = () => can('billing.prepare') || can('finance.manage');
const canBooks = () => can('finance.manage');

const ST = { todo: ['To prepare', 'b-navy'], ready: ['Waiting for approval', 'b-gold'], invoiced: ['Invoiced', 'cr-ok'], done_before: ['Billed before', 'plain'], cancelled: ['Cancelled', 'plain'] };
const chip = (s, extra = '') => `<span class="badge ${ST[s]?.[1] || ''}">${esc(ST[s]?.[0] || s)}${extra}</span>`;

let placesCache = null;
async function places() {
  if (!placesCache) { const { data, error } = await db.from('tax_places').select('*').order('sort'); if (error) throw error; placesCache = data || []; }
  return placesCache;
}
/** Where the client's address says they are: a province code, OUT (outside Canada), or null when we can't tell. */
export const guessPlace = (c) => placeFromContact(c);

const milestones = (a) => (Array.isArray(a?.data?.milestones) ? a.data.milestones : []);
const fee = (m) => num(m?.fee);

// ── Prepare: where the client pays from, notes, assignee → waiting for approval ──
export async function prepareCharge(ch, contact, onDone) {
  const [pl, s, ag] = await Promise.all([places(), orgSettings(),
    ch.agreement_id ? db.from('agreements').select('number, data').eq('id', ch.agreement_id).maybeSingle().then((r) => r.data) : null]);
  const guess = guessPlace(contact);
  // The agreement already says where the fees are paid from (payer's or client's address, or set by hand)
  const agrPlace = ag?.data?.tax_place && pl.some((p) => p.code === ag.data.tax_place) ? ag.data.tax_place : null;
  if (!ch.place && agrPlace) ch = { ...ch, place: agrPlace };
  const extra = !ch.agreement_id;
  const reg = !!s.gst_number;
  modal({
    title: `Prepare charge · ${contact?.full_name || ''}`, wide: true,
    body: `<p style="margin-bottom:10px"><b>${esc(ch.description)}</b>${ch.why ? `<br><small style="color:var(--muted)">${esc(ch.why)}</small>` : ''}</p>
      ${extra ? `<div class="row-2"><div class="field"><label>Service</label><input class="input" id="pd" value="${esc(ch.description)}"></div>
        <div class="field"><label>Price (before tax)</label><input class="input" type="number" step="0.01" min="0" id="pa" value="${esc(ch.amount)}"></div></div>`
        : `<div class="alert info" style="margin-bottom:10px">The fee comes from the signed agreement: <b>${money(ch.amount)}</b>. To bill a different amount, the agreement must be changed first.</div>`}
      <div class="field"><label>Where is the client paying from? <span style="color:var(--red)">*</span></label>
        <select class="input" id="pp"><option value="">— Choose the province, or outside Canada —</option>${pl.map((p) => `<option value="${p.code}" ${p.code === ch.place ? 'selected' : ''}>${esc(p.name)} · ${p.code === 'OUT' ? 'no GST/HST (zero-rated)' : `${p.label} ${num(p.rate)}%`}</option>`).join('')}</select>
        <small style="color:var(--muted)">${agrPlace ? `Agreement ${esc(ag.number)} charges tax for <b>${esc(pl.find((p) => p.code === agrPlace)?.name)}</b>${ag.data.tax_mode === 'auto' || !ag.data.tax_mode ? ' (from the address of whoever pays)' : ' (set by hand)'}: keep this so the invoice matches the agreement. ` : ''}${guess ? `The client's address says <b>${esc(pl.find((p) => p.code === guess)?.name || guess)}</b>. <a href="#" id="useG">Use this</a>` : 'The client\'s address does not show the province: ask the client.'} Tax follows where the client lives (place of supply).</small></div>
      <div class="field"><label>Notes for the owner (what was done, anything to check)</label><textarea class="input" id="pn" rows="3">${esc(ch.notes || '')}</textarea></div>
      <div class="field"><label>Person responsible</label><select class="input" id="pw">${staffOptions(ch.assigned_to)}</select></div>
      <div class="cr-calc" id="pc"></div>
      ${reg ? '' : '<div class="alert info" style="margin-top:8px">No GST/HST number is set in Business details, so no tax will be added.</div>'}`,
    onOpen: (m) => {
      const calc = () => {
        const p = pl.find((x) => x.code === m.querySelector('#pp').value);
        const amt = extra ? num(m.querySelector('#pa').value) : num(ch.amount);
        const rate = p && reg ? num(p.rate) : 0, tax = num(amt * rate / 100);
        m.querySelector('#pc').innerHTML = `<div><span>Fee</span><b>${money(amt)}</b></div><div><span>${p ? (p.code === 'OUT' ? 'Tax (zero-rated)' : `${p.label} ${num(p.rate)}%`) : 'Tax'}</span><b>${p ? money(tax) : '—'}</b></div><div class="grand"><span>Total</span><b>${p ? money(amt + tax) : '—'}</b></div>`;
      };
      m.querySelector('#useG')?.addEventListener('click', (e) => { e.preventDefault(); m.querySelector('#pp').value = guess; calc(); });
      m.addEventListener('input', calc); m.addEventListener('change', calc); calc();
    },
    actions: [
      { label: 'Close' },
      ...(ch.status === 'todo' ? [{ label: 'Save person responsible', onClick: async (m) => { await rpc('billing_assign', { p_id: ch.id, p_user: m.querySelector('#pw').value || null }); toast('Saved'); onDone?.(); } }] : []),
      { label: 'Send for approval', cls: 'btn-gold', onClick: async (m) => {
        const place = m.querySelector('#pp').value;
        if (!place) throw new Error('Choose where the client is paying from.');
        const who = m.querySelector('#pw').value || null;
        if (who !== (ch.assigned_to || null)) await rpc('billing_assign', { p_id: ch.id, p_user: who });
        await rpc('billing_prepare', { p_id: ch.id, p_place: place, p_notes: m.querySelector('#pn').value,
          p_description: extra ? m.querySelector('#pd').value : null, p_amount: extra ? num(m.querySelector('#pa').value) : null });
        toast(isOwner() ? 'Ready for your approval' : 'Sent to the owner for approval'); onDone?.();
      } }],
  });
}

// ── Owner: approve → invoice posted, taken from trust, email opened ──
export async function approveCharge(ch, contact, onDone) {
  const [pl, s, bal] = await Promise.all([places(), orgSettings(), rpc('trust_balance', { p_contact: ch.contact_id }).catch(() => 0)]);
  const p = pl.find((x) => x.code === ch.place);
  const rate = s.gst_number && p ? num(ch.tax_rate ?? p.rate) : 0;
  const tax = num(ch.amount * rate / 100), total = num(num(ch.amount) + tax), take = Math.min(num(bal), total);
  modal({
    title: `Approve charge · ${contact?.full_name || ''}`, wide: true,
    body: `<div class="cr-calc" style="margin-bottom:12px"><div><span>${esc(ch.description)}</span><b>${money(ch.amount)}</b></div>
        <div><span>${p ? (p.code === 'OUT' ? 'Outside Canada · zero-rated' : `${esc(p.name)} · ${p.label} ${num(rate)}%`) : 'Tax'}</span><b>${money(tax)}</b></div>
        <div class="grand"><span>Invoice total</span><b>${money(total)}</b></div></div>
      ${ch.notes ? `<div class="field"><label>Notes from ${esc(staffName(ch.prepared_by))}</label><div style="white-space:pre-wrap">${esc(ch.notes)}</div></div>` : ''}
      ${num(bal) > 0 ? `<label class="check" style="gap:10px"><input type="checkbox" id="ft" checked><span>Take <b>${money(take)}</b> from the client's trust funds (${money(bal)} available)${take < total ? `; ${money(total - take)} stays owing` : ''}.</span></label>
        <small style="color:var(--muted);display:block;margin:4px 0 0 28px">The invoice is issued first, then the earned fee moves out of trust (CICC Client Account Regulation). Move the money at the bank afterwards; it shows in Trust → Transfers.</small>`
        : '<div class="alert info">The client has no money in trust: the invoice will be open for them to pay.</div>'}
      <p style="margin-top:12px;color:var(--muted)">After you approve, the invoice is created and the email to the client opens for you to check and send.</p>`,
    actions: [
      { label: 'Cancel' },
      { label: 'Send back', onClick: async () => {
        const note = prompt('What should be checked or changed?'); if (note === null) return false;
        await rpc('billing_send_back', { p_id: ch.id, p_note: note }); toast('Sent back'); onDone?.();
      } },
      { label: 'Approve and create invoice', cls: 'btn-gold', onClick: async (m) => {
        const r = await rpc('billing_approve', { p_id: ch.id, p_from_trust: !!m.querySelector('#ft')?.checked });
        clearFinCache();
        toast(`Invoice ${r.number} created${num(r.from_trust) > 0 ? `, ${money(r.from_trust)} taken from trust` : ''}`);
        onDone?.();
        (await import('./invoice.js')).emailInvoice(r.invoice_id).catch(fail);
      } }],
  });
}

// ── Extra service (not in the agreement) ──
async function addService(contact, onDone) {
  const items = await itemsList();
  modal({
    title: `Add a service · ${contact.full_name}`,
    body: `<div class="field"><label>Product / service</label><select class="input" id="si"><option value="">— Choose, or type below —</option>${items.filter((i) => i.active !== false).map((i) => `<option value="${i.id}">${esc(i.name)}${Number(i.unit_price) ? ` · ${money(i.unit_price)}` : ''}</option>`).join('')}</select></div>
      <div class="row-2"><div class="field"><label>Description</label><input class="input" id="sd"></div><div class="field"><label>Price (before tax)</label><input class="input" type="number" step="0.01" min="0" id="sa"></div></div>
      <div class="field"><label>What was done</label><input class="input" id="sw" placeholder="e.g. Extra letter of explanation, March 3"></div>
      <small style="color:var(--muted)">Use this for work that is not a milestone in the signed agreement. Agreement milestones are billed from the agreement itself.</small>`,
    onOpen: (m) => { m.querySelector('#si').onchange = () => { const it = items.find((x) => x.id === m.querySelector('#si').value); if (it) { m.querySelector('#sd').value = it.description || it.name; m.querySelector('#sa').value = it.unit_price || ''; } }; },
    actions: [{ label: 'Cancel' }, { label: 'Add and prepare', cls: 'btn-primary', onClick: async (m) => {
      const id = await rpc('billing_add', { p_contact: contact.id, p_agreement: null, p_index: null, p_description: m.querySelector('#sd').value, p_amount: num(m.querySelector('#sa').value),
        p_item: m.querySelector('#si').value || null, p_case: null, p_assigned: null, p_why: m.querySelector('#sw').value || null });
      const { data } = await db.from('billing_charges').select('*').eq('id', id).single();
      onDone?.(); if (data) prepareCharge(data, contact, onDone);
    } }],
  });
}

// ── Catch-up: a milestone billed before (linked to an invoice, or noted) ──
function doneBefore(a, i, invoices, onDone) {
  const m = milestones(a)[i];
  const posted = invoices.filter((x) => !['draft', 'void'].includes(x.status));
  modal({
    title: 'Billed before',
    body: `<p style="margin-bottom:10px"><b>${esc(a.number)} · ${esc(m.name || `Milestone ${i + 1}`)}</b> · ${money(fee(m))}</p>
      <div class="field"><label>The invoice for it</label><select class="input" id="bi"><option value="">— No invoice in the Hub —</option>${posted.map((x) => `<option value="${x.id}">${esc(x.number)} · ${fmtDate(x.issue_date)} · ${money(x.total)}${x.status === 'paid' ? ' · paid' : ''}</option>`).join('')}</select></div>
      <div class="field"><label>Note ${posted.length ? '(needed if there is no invoice)' : '(how it was billed)'}</label><input class="input" id="bn" placeholder="e.g. paid in cash on signing; invoiced in the old system"></div>`,
    actions: [{ label: 'Cancel' }, { label: 'Mark as billed', cls: 'btn-primary', onClick: async (md) => {
      await rpc('billing_mark_done_before', { p_agreement: a.id, p_index: i, p_invoice: md.querySelector('#bi').value || null, p_note: md.querySelector('#bn').value || null });
      toast('Marked as billed'); onDone?.();
    } }],
  });
}

async function cancelCharge(ch, onDone) {
  const r = prompt('Why is this not being billed?'); if (!r) return;
  try { await rpc('billing_cancel', { p_id: ch.id, p_reason: r }); toast('Charge cancelled'); onDone?.(); } catch (e) { fail(e); }
}

// ── The client's Credit tab ──
export async function creditPanel(body, c) {
  const load = async () => {
    const [ag, ch, inv, bal] = await Promise.all([
      db.from('agreements').select('id, number, title, status, data, case_id, client_signed_at').eq('contact_id', c.id).neq('status', 'void').order('created_at'),
      db.from('billing_charges').select('*').eq('contact_id', c.id).order('created_at'),
      db.from('invoices').select('id, number, issue_date, total, amount_paid, balance, status').eq('contact_id', c.id).order('issue_date'),
      rpc('trust_balance', { p_contact: c.id }).catch(() => 0),
    ]);
    return { ags: ag.data || [], charges: ch.data || [], invoices: inv.data || [], trust: num(bal) };
  };
  const draw = async () => {
    const { ags, charges, invoices, trust } = await load();
    const signed = ags.filter((a) => a.status === 'signed'), unsigned = ags.filter((a) => a.status !== 'signed');
    const live = charges.filter((x) => x.status !== 'cancelled');
    const of = (a, i) => live.find((x) => x.agreement_id === a.id && x.milestone_index === i);
    const invById = Object.fromEntries(invoices.map((x) => [x.id, x]));
    const billedSt = ['invoiced', 'done_before'];
    const agrFees = signed.reduce((s, a) => s + milestones(a).reduce((t, m) => t + fee(m), 0), 0);
    const billedAgr = live.filter((x) => x.agreement_id && billedSt.includes(x.status)).reduce((s, x) => s + num(x.amount), 0);
    const billedExtra = live.filter((x) => !x.agreement_id && billedSt.includes(x.status)).reduce((s, x) => s + num(x.amount), 0);
    const paid = invoices.filter((x) => x.status !== 'void').reduce((s, x) => s + num(x.amount_paid), 0);
    const owing = invoices.filter((x) => ['open', 'partial'].includes(x.status)).reduce((s, x) => s + num(x.balance), 0);
    const today = new Date().toLocaleDateString('en-CA');

    // Checks: everything must match the agreement
    const warn = [];
    for (const a of signed) milestones(a).forEach((m, i) => {
      const x = of(a, i);
      if (x && num(x.amount) !== fee(m)) warn.push(`${esc(a.number)} · ${esc(m.name || `Milestone ${i + 1}`)}: the agreement says ${money(fee(m))} but the charge is ${money(x.amount)}.`);
      if (!x && fee(m) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(m.due || '') && m.due < today) warn.push(`${esc(a.number)} · ${esc(m.name || `Milestone ${i + 1}`)}: its date (${fmtDate(m.due)}) has passed and it is not billed.`);
    });
    for (const x of live) if (x.agreement_id && !signed.some((a) => a.id === x.agreement_id)) warn.push(`${esc(x.description)}: its agreement is no longer signed.`);
    if (billedAgr > agrFees + 0.005) warn.push(`More has been billed for agreement work (${money(billedAgr)}) than the agreements allow (${money(agrFees)}).`);
    const linked = new Set(live.map((x) => x.invoice_id).filter(Boolean));
    const loose = invoices.filter((x) => !['draft', 'void'].includes(x.status) && !linked.has(x.id));

    const row = (a, m, i) => {
      const x = of(a, i), iv = x?.invoice_id ? invById[x.invoice_id] : null;
      let st = '', act = '';
      if (!x) {
        st = fee(m) > 0 ? '<span class="badge plain">Not started</span>' : '<span class="badge plain">No fee</span>';
        if (fee(m) > 0) act = `${canPrep() ? `<button class="btn btn-sm btn-primary" data-wd="${a.id}:${i}">${icon('check')} Work done</button>` : ''}${canBooks() ? `<button class="btn btn-sm" data-db="${a.id}:${i}" title="For files done before: this milestone was already invoiced or paid">Billed before</button>` : ''}`;
      } else if (x.status === 'todo') {
        st = chip('todo', x.assigned_to ? ` · ${esc(staffName(x.assigned_to))}` : '');
        act = `${canPrep() ? `<button class="btn btn-sm btn-primary" data-prep="${x.id}">Prepare</button><button class="btn btn-sm btn-ghost" data-cancel="${x.id}">Cancel</button>` : ''}`;
      } else if (x.status === 'ready') {
        st = chip('ready');
        act = `${isOwner() ? `<button class="btn btn-sm btn-gold" data-appr="${x.id}">Approve</button>` : ''}${canPrep() ? `<button class="btn btn-sm" data-prep="${x.id}">Edit</button>` : ''}`;
      } else {
        st = chip(x.status, iv ? ` · ${esc(iv.number)}` : '') + (iv ? ` ${iv.status === 'paid' ? '<span class="badge cr-ok">Paid</span>' : iv.status === 'void' ? '<span class="badge cr-bad">Invoice void</span>' : `<span class="badge b-gold">${money(iv.balance)} owing</span>`}` : '');
        act = `${iv ? `<a class="btn btn-sm" href="#/invoices/${iv.id}">Invoice</a>` : ''}${x.status === 'done_before' && canBooks() ? `<button class="btn btn-sm btn-ghost" data-undo="${x.id}">Undo</button>` : ''}`;
      }
      return `<tr><td><b>${esc(m.name || `Milestone ${i + 1}`)}</b>${m.included ? `<div class="cr-sub">${esc(String(m.included).slice(0, 160))}</div>` : ''}${x?.why && ['todo', 'ready'].includes(x.status) ? `<div class="cr-sub">${esc(x.why)}</div>` : ''}</td>
        <td>${m.due ? fmtDate(m.due) : '—'}</td><td style="text-align:right">${money(fee(m))}</td><td>${st}</td><td class="cr-act">${act}</td></tr>`;
    };
    const extras = live.filter((x) => !x.agreement_id);

    body.innerHTML = `
      <div class="cr-sum">
        <div><span>Agreement fees</span><b>${money(agrFees)}</b></div>
        <div><span>Billed</span><b>${money(billedAgr + billedExtra)}</b>${billedExtra ? `<small>${money(billedExtra)} extra services</small>` : ''}</div>
        <div><span>Left to bill</span><b>${money(Math.max(0, agrFees - billedAgr))}</b></div>
        <div><span>Paid</span><b>${money(paid)}</b>${owing ? `<small>${money(owing)} owing</small>` : ''}</div>
        <div class="cr-credit"><span>Credit (in trust)</span><b>${money(trust)}</b></div>
      </div>
      ${warn.length ? `<div class="alert err" style="margin:12px 0"><b>Check:</b><ul style="margin:6px 0 0 18px">${warn.map((w) => `<li>${w}</li>`).join('')}</ul></div>`
        : signed.length ? `<div class="alert ok" style="margin:12px 0">${icon('check')} Everything billed matches the signed agreement${signed.length > 1 ? 's' : ''}.</div>` : ''}
      ${signed.length ? signed.map((a) => `<div class="card cr-agr"><div class="cr-h"><div><b>${esc(a.number)}</b> · ${esc(a.title)}${a.client_signed_at ? ` <small style="color:var(--muted)">signed ${fmtDate(a.client_signed_at)}</small>` : ''}</div><a class="btn btn-sm btn-ghost" href="#/agreements/${a.id}">Agreement</a></div>
          ${milestones(a).length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Milestone</th><th>Date</th><th style="text-align:right">Fee</th><th>Status</th><th></th></tr></thead><tbody>${milestones(a).map((m, i) => row(a, m, i)).join('')}</tbody></table></div>`
            : '<p style="color:var(--muted);padding:6px 0">This agreement has no milestones (hourly or daily billing): use Add a service for the work done.</p>'}</div>`).join('')
        : '<div class="empty" style="padding:18px">No signed agreement yet. Billing by milestone starts when the client signs.</div>'}
      ${unsigned.length ? `<p style="color:var(--muted);margin:6px 0 12px">${unsigned.map((a) => `${esc(a.number)} is ${esc(a.status)}`).join(' · ')}: billing starts once it is signed.</p>` : ''}
      <div class="card cr-agr"><div class="cr-h"><b>Other services</b>${canPrep() ? `<button class="btn btn-sm" id="crAdd">${icon('plus')} Add a service</button>` : ''}</div>
        ${extras.length ? `<div class="table-wrap"><table class="t"><tbody>${extras.map((x) => {
          const iv = x.invoice_id ? invById[x.invoice_id] : null;
          return `<tr><td><b>${esc(x.description)}</b>${x.why ? `<div class="cr-sub">${esc(x.why)}</div>` : ''}</td><td style="text-align:right">${money(x.amount)}</td><td>${chip(x.status, iv ? ` · ${esc(iv.number)}` : '')}</td>
            <td class="cr-act">${x.status === 'todo' && canPrep() ? `<button class="btn btn-sm btn-primary" data-prep="${x.id}">Prepare</button><button class="btn btn-sm btn-ghost" data-cancel="${x.id}">Cancel</button>` : ''}
              ${x.status === 'ready' && isOwner() ? `<button class="btn btn-sm btn-gold" data-appr="${x.id}">Approve</button>` : ''}${x.status === 'ready' && canPrep() ? `<button class="btn btn-sm" data-prep="${x.id}">Edit</button>` : ''}
              ${iv ? `<a class="btn btn-sm" href="#/invoices/${iv.id}">Invoice</a>` : ''}</td></tr>`; }).join('')}</tbody></table></div>`
          : '<p style="color:var(--muted);padding:6px 0">Extra work not in the agreement (for example an added letter or form) is billed here.</p>'}</div>
      ${loose.length ? `<div class="card cr-agr"><div class="cr-h"><b>Invoices not matched to a milestone or service</b></div>
        <p style="color:var(--muted);margin-bottom:6px">Older invoices from before Credit. If one was for an agreement milestone, use <b>Billed before</b> on that milestone and choose this invoice.</p>
        ${loose.map((x) => `<div class="check"><span style="flex:1"><a href="#/invoices/${x.id}">${esc(x.number)}</a> · ${fmtDate(x.issue_date)}</span><b>${money(x.total)}</b></div>`).join('')}</div>` : ''}`;
  };

  const refresh = () => draw().catch(fail);
  body.onclick = async (e) => {
    const t = e.target.closest('button,[data-wd]'); if (!t) return;
    const byId = async (id) => (await db.from('billing_charges').select('*').eq('id', id).single()).data;
    try {
      if (t.dataset.wd) {
        const [aid, i] = t.dataset.wd.split(':');
        const id = await rpc('billing_add', { p_contact: c.id, p_agreement: aid, p_index: +i, p_description: null, p_amount: null, p_item: null, p_case: null, p_assigned: null, p_why: 'Work marked done' });
        await refresh(); const ch = await byId(id); if (ch) prepareCharge(ch, c, refresh);
      }
      if (t.dataset.db) {
        const [aid, i] = t.dataset.db.split(':');
        const [{ data: a }, { data: inv }] = await Promise.all([db.from('agreements').select('id, number, data').eq('id', aid).single(),
          db.from('invoices').select('id, number, issue_date, total, status').eq('contact_id', c.id).order('issue_date')]);
        doneBefore(a, +i, inv || [], refresh);
      }
      if (t.dataset.prep) { const ch = await byId(t.dataset.prep); if (ch) prepareCharge(ch, c, refresh); }
      if (t.dataset.appr) { const ch = await byId(t.dataset.appr); if (ch) approveCharge(ch, c, refresh); }
      if (t.dataset.cancel) { const ch = await byId(t.dataset.cancel); if (ch) cancelCharge(ch, refresh); }
      if (t.dataset.undo) { if (confirm('Undo "billed before" for this milestone?')) { await rpc('billing_undo_done_before', { p_id: t.dataset.undo }); refresh(); } }
      if (t.id === 'crAdd') addService(c, refresh);
    } catch (er) { fail(er); }
  };
  await draw();
}

// ── #/billing: the work to bill for the whole firm ──
export async function render(el, _p, { setTitle }) {
  setTitle('Work to bill');
  let tab = new URLSearchParams(location.hash.split('?')[1] || '').get('tab') || (isOwner() ? 'ready' : 'todo');
  let mine = !isOwner();
  const CSEL = 'id, full_name, province, country, location';

  const draw = async () => {
    const tabs = [['todo', 'To prepare'], ['ready', 'Waiting for approval'], ['invoiced', 'Invoiced'], ['catchup', 'Catch up'], ...(isOwner() ? [['tax', 'Tax rates']] : [])];
    const [{ count: nTodo }, { count: nReady }] = await Promise.all([
      db.from('billing_charges').select('id', { count: 'exact', head: true }).eq('status', 'todo'),
      db.from('billing_charges').select('id', { count: 'exact', head: true }).eq('status', 'ready')]);
    const n = { todo: nTodo || 0, ready: nReady || 0 };
    el.innerHTML = `<div class="toolbar"><div class="tabs">${tabs.map(([k, l]) => `<button class="tab ${k === tab ? 'on' : ''}" data-tab="${k}">${l}${n[k] ? ` <span class="count">${n[k]}</span>` : ''}</button>`).join('')}</div><div class="grow"></div>
        ${tab === 'todo' ? `<label class="check" style="gap:6px"><input type="checkbox" id="mine" ${mine ? 'checked' : ''}> Only mine</label>` : ''}</div>
      <p style="color:var(--muted);margin:0 0 12px">${{ todo: 'Work done that needs to be billed. Check the work, confirm where the client pays from, and send it for approval.',
        ready: isOwner() ? 'Charges waiting for you. Approving creates the invoice, takes the fee from trust when the client has money there, and opens the email to the client.' : 'Charges the owner has not approved yet.',
        invoiced: 'Charges approved and invoiced in the last 120 days.', catchup: 'Signed agreements with milestones that are not billed and not marked as billed. Open each client\'s Credit tab to mark what was billed before, or start billing.',
        tax: 'GST/HST by where the client pays from. Tax is only added when a GST/HST number is set in Business details. Check the rates with your accountant.' }[tab]}</p>
      <div id="bl"><div class="loading" style="min-height:120px"><div class="spin"></div></div></div>`;
    const bl = el.querySelector('#bl');

    if (tab === 'tax') {
      const pl = await places();
      bl.innerHTML = `<div class="card"><table class="t"><thead><tr><th>Where the client pays from</th><th>Tax</th><th style="width:140px">Rate %</th><th></th></tr></thead><tbody>
        ${pl.map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.label)}</td><td><input class="input" type="number" step="0.01" min="0" max="30" value="${num(p.rate)}" data-rate="${p.code}" ${p.code === 'OUT' ? 'disabled' : ''}></td>
          <td>${p.code === 'OUT' ? '<small style="color:var(--muted)">Services to clients outside Canada are zero-rated</small>' : `<button class="btn btn-sm" data-save="${p.code}">Save</button>`}</td></tr>`).join('')}</tbody></table></div>`;
      return;
    }
    if (tab === 'catchup') {
      const [{ data: ags }, { data: chs }] = await Promise.all([
        db.from('agreements').select(`id, number, data, contact_id, contacts(full_name)`).eq('status', 'signed').limit(2000),
        db.from('billing_charges').select('agreement_id, milestone_index, status').not('agreement_id', 'is', null).neq('status', 'cancelled').limit(10000)]);
      const has = new Set((chs || []).map((x) => `${x.agreement_id}:${x.milestone_index}`));
      const byC = {};
      for (const a of ags || []) milestones(a).forEach((m, i) => {
        if (fee(m) <= 0 || has.has(`${a.id}:${i}`)) return;
        const k = a.contact_id; (byC[k] ||= { name: a.contacts?.full_name || '—', n: 0, sum: 0, agrs: new Set() });
        byC[k].n++; byC[k].sum += fee(m); byC[k].agrs.add(a.number);
      });
      const rows = Object.entries(byC).sort((x, y) => x[1].name.localeCompare(y[1].name));
      bl.innerHTML = rows.length ? `<div class="card"><table class="t"><thead><tr><th>Client</th><th>Agreements</th><th style="text-align:right">Milestones</th><th style="text-align:right">Fees</th><th></th></tr></thead><tbody>
        ${rows.map(([id, r]) => `<tr><td><b>${esc(r.name)}</b></td><td>${esc([...r.agrs].join(', '))}</td><td style="text-align:right">${r.n}</td><td style="text-align:right">${money(r.sum)}</td>
          <td><a class="btn btn-sm btn-primary" href="#/contacts/${id}?tab=credit">Open Credit</a></td></tr>`).join('')}</tbody></table></div>`
        : `<div class="alert ok">${icon('check')} Every milestone in every signed agreement is billed, marked as billed before, or being prepared.</div>`;
      return;
    }
    let q = db.from('billing_charges').select(`*, contacts(${CSEL}), invoices(id, number, status, balance)`);
    if (tab === 'invoiced') q = q.in('status', ['invoiced', 'done_before']).gte('updated_at', new Date(Date.now() - 120 * 864e5).toISOString()).order('approved_at', { ascending: false }).limit(300);
    else q = q.eq('status', tab).order('created_at');
    if (tab === 'todo' && mine) q = q.eq('assigned_to', state.profile.id);
    const { data, error } = await q; if (error) throw error;
    const list = data || [];
    bl.innerHTML = list.length ? `<div class="card"><div class="table-wrap"><table class="t"><thead><tr><th>Client</th><th>Work</th><th style="text-align:right">Fee</th><th>${tab === 'invoiced' ? 'Invoice' : 'Person responsible'}</th><th></th></tr></thead><tbody>
      ${list.map((x) => `<tr><td><a href="#/contacts/${x.contact_id}?tab=credit"><b>${esc(x.contacts?.full_name || '—')}</b></a></td>
        <td>${esc(x.description)}${x.why ? `<div class="cr-sub">${esc(x.why)}</div>` : ''}${x.notes && tab === 'ready' ? `<div class="cr-sub">Note: ${esc(x.notes)}</div>` : ''}</td>
        <td style="text-align:right">${money(x.amount)}${x.place ? `<div class="cr-sub">${esc(x.place)}${x.tax_rate != null ? ` · ${num(x.tax_rate)}%` : ''}</div>` : ''}</td>
        <td>${tab === 'invoiced' ? (x.invoices ? `<a href="#/invoices/${x.invoices.id}">${esc(x.invoices.number)}</a> ${x.invoices.status === 'paid' ? '<span class="badge cr-ok">Paid</span>' : `<span class="badge b-gold">${money(x.invoices.balance)} owing</span>`}` : chip(x.status)) : esc(x.assigned_to ? staffName(x.assigned_to) : 'Unassigned')}</td>
        <td class="cr-act">${tab === 'todo' && canPrep() ? `<button class="btn btn-sm btn-primary" data-prep="${x.id}">Prepare</button>` : ''}
          ${tab === 'ready' && isOwner() ? `<button class="btn btn-sm btn-gold" data-appr="${x.id}">Review & approve</button>` : ''}${tab === 'ready' && canPrep() ? `<button class="btn btn-sm" data-prep="${x.id}">Edit</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div></div>`
      : `<div class="empty" style="padding:24px">${{ todo: mine ? 'Nothing assigned to you to prepare.' : 'Nothing to prepare.', ready: 'Nothing waiting for approval.', invoiced: 'Nothing invoiced yet.' }[tab]}</div>`;
    bl._list = list;
  };

  const refresh = () => draw().catch(fail);
  el.onclick = async (e) => {
    const t = e.target.closest('button'); if (!t) return;
    try {
      if (t.dataset.tab) { tab = t.dataset.tab; history.replaceState(null, '', `#/billing?tab=${tab}`); return refresh(); }
      const list = el.querySelector('#bl')?._list || [];
      const x = list.find((r) => r.id === (t.dataset.prep || t.dataset.appr));
      if (t.dataset.prep && x) prepareCharge(x, x.contacts, refresh);
      if (t.dataset.appr && x) approveCharge(x, x.contacts, refresh);
      if (t.dataset.save) {
        const v = el.querySelector(`[data-rate="${t.dataset.save}"]`).value;
        await rpc('tax_place_set', { p_code: t.dataset.save, p_rate: num(v) }); placesCache = null; toast('Rate saved');
      }
    } catch (er) { fail(er); }
  };
  el.onchange = (e) => { if (e.target.id === 'mine') { mine = e.target.checked; refresh(); } };
  await draw();
}
