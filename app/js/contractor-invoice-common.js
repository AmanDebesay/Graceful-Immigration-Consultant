// Contractor invoices: shared pieces for "My Invoices" (the contractor) and "Contractor Invoices" (the owner).
import { db, esc, fmtDate } from './core.js';

export const ST = { submitted: ['Waiting for review', 'b-gold'], approved: ['Approved, to be paid', 'b-blue'], rejected: ['Needs changes', 'b-red'], paid: ['Paid', 'b-GREEN'] };
export const CURRENCIES = ['USD', 'CAD', 'EUR', 'GBP', 'ETB'];
export const money = (n, c = 'USD') => `${c === 'CAD' ? 'CA$' : c === 'USD' ? 'US$' : c + ' '}${(Number(n) || 0).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const lineAmt = (l) => Math.round((l.qty === '' || l.qty == null ? 1 : Number(l.qty) || 0) * (Number(l.rate) || 0) * 100) / 100;
export const statusBadge = (s) => `<span class="badge ${ST[s]?.[1] || ''}">${ST[s]?.[0] || s}</span>`;

let orgP = null;
export const org = () => (orgP = orgP || db.from('org_settings').select('business_name, address, phone, email, gst_number').eq('id', 1).single().then((r) => r.data || {}));

/** The contractor's latest contractor agreement (signed first, else sent), for their name, address and fee. */
export async function contractorAgreement(profileId) {
  const { data } = await db.from('staff_agreements').select('id, status, data, pay, signed_on, employee_name').eq('profile_id', profileId).in('status', ['signed', 'sent']).order('status', { ascending: false }).order('created_at', { ascending: false }).limit(5);
  return (data || []).find((a) => a.data?.kind === 'contractor' && a.status === 'signed') || (data || []).find((a) => a.data?.kind === 'contractor') || null;
}

/** The formal invoice document (from the contractor to the company). */
export function invoiceHtml(inv, who = {}, o = {}) {
  const e = esc, c = inv.currency || 'USD', lines = (inv.lines || []).filter((l) => String(l.d || '').trim() || Number(l.rate));
  const sub = lines.reduce((n, l) => n + lineAmt(l), 0), tax = Number(inv.tax) || 0;
  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#1C2333;max-width:760px;margin:0 auto;background:#fff;font-size:13px;line-height:1.5">
    <table width="100%" cellpadding="0" cellspacing="0" style="border-bottom:3px solid #D6A23A;padding-bottom:12px"><tr>
      <td style="vertical-align:top"><div style="font-family:Georgia,serif;font-size:30px;font-weight:bold;color:#0B2A5C;letter-spacing:.04em">INVOICE</div>
        <div style="font-size:15px;font-weight:bold;margin-top:6px">${e(who.name || '')}</div><div style="color:#475467">${e(who.address || '').replace(/\n/g, '<br>')}${who.country ? `<br>${e(who.country)}` : ''}${who.email ? `<br>${e(who.email)}` : ''}${who.phone ? `<br>${e(who.phone)}` : ''}</div>
        <div style="color:#667085;font-size:11.5px;margin-top:4px">Independent contractor</div></td>
      <td style="vertical-align:top;text-align:right"><table cellpadding="0" cellspacing="0" style="margin-left:auto;font-size:12.5px">
        <tr><td style="color:#667085;padding:2px 10px">Invoice no.</td><td style="font-weight:bold">${e(inv.invoice_no || '')}</td></tr>
        <tr><td style="color:#667085;padding:2px 10px">Date</td><td>${inv.issue_date ? fmtDate(inv.issue_date) : ''}</td></tr>
        ${inv.period_start || inv.period_end ? `<tr><td style="color:#667085;padding:2px 10px">Service period</td><td>${inv.period_start ? fmtDate(inv.period_start) : ''} – ${inv.period_end ? fmtDate(inv.period_end) : ''}</td></tr>` : ''}
        <tr><td style="color:#667085;padding:2px 10px">Currency</td><td>${e(c)}</td></tr></table></td></tr></table>
    <div style="margin:16px 0 14px;padding:12px 14px;background:#F6F8FC;border-radius:8px"><div style="font-size:10.5px;letter-spacing:.14em;font-weight:bold;color:#0B2A5C">BILL TO</div>
      <b>${e(o.business_name || 'Graceful Immigration Consultant Inc.')}</b><br>${e(o.address || '')}${o.email ? `<br>${e(o.email)}` : ''}</div>
    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px">
      <thead><tr style="background:#0B2A5C;color:#fff"><th style="text-align:left;padding:8px 10px">Description</th><th style="text-align:right;padding:8px 10px;width:70px">Qty</th><th style="text-align:right;padding:8px 10px;width:110px">Rate</th><th style="text-align:right;padding:8px 10px;width:120px">Amount</th></tr></thead>
      <tbody>${lines.map((l, i) => `<tr style="background:${i % 2 ? '#FBFAF7' : '#fff'}"><td style="padding:8px 10px;border-bottom:1px solid #EEE8DB">${e(l.d || '')}</td><td style="padding:8px 10px;text-align:right;border-bottom:1px solid #EEE8DB">${l.qty === '' || l.qty == null ? 1 : e(l.qty)}</td>
        <td style="padding:8px 10px;text-align:right;border-bottom:1px solid #EEE8DB">${money(l.rate, c)}</td><td style="padding:8px 10px;text-align:right;border-bottom:1px solid #EEE8DB">${money(lineAmt(l), c)}</td></tr>`).join('')}</tbody></table>
    <table cellpadding="0" cellspacing="0" style="margin:10px 0 0 auto;font-size:13px;min-width:260px">
      <tr><td style="padding:4px 10px;color:#667085">Subtotal</td><td style="padding:4px 10px;text-align:right">${money(sub, c)}</td></tr>
      ${tax ? `<tr><td style="padding:4px 10px;color:#667085">Tax</td><td style="padding:4px 10px;text-align:right">${money(tax, c)}</td></tr>` : ''}
      <tr><td style="padding:8px 10px;font-weight:bold;border-top:2px solid #0B2A5C;color:#0B2A5C">Total due</td><td style="padding:8px 10px;text-align:right;font-weight:bold;font-size:16px;border-top:2px solid #0B2A5C;color:#0B2A5C">${money(sub + tax, c)}</td></tr></table>
    ${inv.pay_to ? `<div style="margin-top:16px;padding:10px 14px;border:1px solid #E3DCCD;border-radius:8px"><div style="font-size:10.5px;letter-spacing:.14em;font-weight:bold;color:#9A7420">PAYMENT DETAILS</div>${e(inv.pay_to).replace(/\n/g, '<br>')}</div>` : ''}
    ${inv.notes ? `<div style="margin-top:12px;color:#475467"><b>Notes:</b> ${e(inv.notes).replace(/\n/g, '<br>')}</div>` : ''}
    <div style="margin-top:22px;font-size:11px;color:#98A2B3;border-top:1px solid #EEE8DB;padding-top:8px">Invoice for services provided as an independent contractor under the Independent Contractor Agreement with ${e(o.business_name || 'Graceful Immigration Consultant Inc.')}. Submitted through the Practice Hub${inv.submitted_at ? ` on ${fmtDate(inv.submitted_at)}` : ''}.</div></div>`;
}

export function whoFrom(agr, profile) {
  const d = agr?.data || {};
  return { name: d.employee_name || profile?.full_name || '', address: d.employee_address || '', country: d.country || '', email: d.employee_email || profile?.email || '', phone: d.employee_phone || '' };
}
