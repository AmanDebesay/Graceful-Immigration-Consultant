// The assessment summary sent to a client by email, on the company letterhead: logo and name, a "Assessment summary" title,
// the editable header lines (date, to, re, file no.), the letter, and the practice's details at the foot.
import { SITE } from './receipt-template.js';

const e = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const longDate = (d) => (d ? new Date(String(d).length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' }) : '');

/** h = { title, date (YYYY-MM-DD), to, re, file } — all editable in the summary window. */
export function summaryEmailHtml(o = {}, h = {}, text = '') {
  const paras = e(text).split(/\n{2,}/).map((p) => {
    const lines = p.split('\n');
    // a short line on its own (no full stop) is a heading
    if (lines.length === 1 && p.length < 70 && !/[.:,;?!]$/.test(p.trim()) && !/^(Dear|Hello|Hi|Warm regards|Kind regards|Sincerely)\b/i.test(p.trim()))
      return `<p style="margin:16px 0 6px;font-family:Georgia,'Times New Roman',serif;font-size:15.5px;color:#0B2A5C;font-weight:bold">${p}</p>`;
    if (lines.every((l) => /^\s*[-•]\s+/.test(l)))
      return `<ul style="margin:0 0 12px;padding-left:20px">${lines.map((l) => `<li style="margin:0 0 4px">${l.replace(/^\s*[-•]\s+/, '')}</li>`).join('')}</ul>`;
    return `<p style="margin:0 0 12px">${p.replace(/\n/g, '<br>')}</p>`;
  }).join('');
  const row = (k, v) => (v ? `<tr><td style="padding:2px 14px 2px 0;color:#6B7385;font-size:12.5px;white-space:nowrap;vertical-align:top">${k}</td><td style="padding:2px 0;font-size:13px;color:#1C2333"><b>${e(v)}</b></td></tr>` : '');
  const foot = [o.address, o.phone, o.email, 'gracefulimmigration.ca'].filter(Boolean).map(e).join(' &nbsp;·&nbsp; ');
  return `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:680px;font-family:Arial,Helvetica,sans-serif;border-collapse:collapse">
  <tr><td style="padding:0 0 10px"><table cellpadding="0" cellspacing="0" border="0" width="100%"><tr>
    <td style="vertical-align:middle;width:96px"><img src="${SITE}/public/img/logo-full.png" width="86" alt="${e(o.business_name || 'Graceful Immigration Consultant Inc.')}" style="display:block;width:86px;height:auto;border:0"></td>
    <td style="vertical-align:middle;text-align:right;font-size:12px;color:#4A5468;line-height:1.5"><span style="font-family:Georgia,'Times New Roman',serif;font-size:17px;color:#0B2A5C;font-weight:bold">${e(o.business_name)}</span><br>${e(h.title || 'Assessment summary')}</td></tr></table></td></tr>
  <tr><td style="border-top:2.5px solid #C9A24A;border-bottom:1px solid #0B2A5C;height:2px;line-height:2px;font-size:1px">&nbsp;</td></tr>
  <tr><td style="padding:14px 0 6px"><table cellpadding="0" cellspacing="0" border="0">${row('Date', longDate(h.date))}${row('To', h.to)}${row('Re', h.re)}${row('Our file no.', h.file)}</table></td></tr>
  <tr><td style="padding:10px 0 4px;font-size:14px;line-height:1.6;color:#1C2333">${paras}</td></tr>
  <tr><td style="padding:14px 0 0;border-top:1px solid #E3DCCD;font-size:11.5px;color:#6B7385;line-height:1.6">
    <b style="color:#0B2A5C">${e(o.business_name)}</b>${o.rcic_name ? ` &nbsp;·&nbsp; ${e(o.rcic_name)}, Regulated Canadian Immigration Consultant${o.licence_number ? ` (CICC ${e(o.licence_number)})` : ''}` : ''}<br>${foot}<br>
    <span style="font-size:10.5px">This summary is based on the information you gave us and the rules in force on its date. Immigration decisions are made by IRCC; no outcome can be guaranteed.</span></td></tr></table>`;
}
