// Agreement templates built from the CICC "Guide for Developing Your Service Agreement" (2024),
// the Code of Professional Conduct s.24 and the Retainer Agreement Regulation (RA).
// render() returns self-contained HTML; it is frozen and hashed when the RCIC signs & sends.

const e = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => Number(n || 0).toLocaleString('en-CA', { style: 'currency', currency: 'CAD' });
// GST or HST, from where the fees are paid from (set in the agreement editor)
const TX = (d) => (Number(d.gst_rate) > 0 ? (['GST', 'HST'].includes(d.tax_label) ? d.tax_label : Number(d.gst_rate) > 5 ? 'HST' : 'GST') : 'GST/HST');
const NOTAX = (d) => (d.tax_place === 'OUT' ? 'GST/HST not applicable (zero-rated)' : 'GST/HST not applicable');
const lines = (t) => String(t || '').split(/\n+/).map((s) => s.trim()).filter(Boolean);
const bullets = (t, fallback = '') => { const l = lines(t); return l.length ? `<ul>${l.map((x) => `<li>${e(x)}</li>`).join('')}</ul>` : fallback; };
const para = (t) => lines(t).map((x) => `<p>${e(x)}</p>`).join('');
const longDate = (d) => (d ? new Date(d + 'T00:00:00').toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' }) : '________________');

export const CICC = {
  name: 'College of Immigration and Citizenship Consultants (CICC)',
  address: '5500 North Service Road, Suite 1002, Burlington, Ontario L7L 6W6',
  phone: '289-348-0422 · Toll-free 1-877-836-7543',
  email: 'info@college-ic.ca',
  web: 'https://college-ic.ca',
  complaints: 'https://college-ic.ca/protecting-the-public/complaints-process',
  code: 'https://laws.justice.gc.ca/eng/regulations/SOR-2022-128/index.html',
};

export function defaults(type, { contact = {}, settings = {}, caseRow = null, pkg = null, consult = null, proBono = null, parent = null } = {}) {
  const today = new Date().toLocaleDateString('en-CA');
  const base = {
    agreement_date: today, language: 'English',
    client_name: contact.full_name || '', client_dob: contact.date_of_birth || '', client_email: contact.email || '', client_phone: contact.phone || '',
    client_address: [contact.address, contact.city, contact.province, contact.postal_code, contact.country].filter(Boolean).join(', '),
    rcic_name: settings.rcic_name || '', rcic_id: settings.licence_number || '', business_name: settings.business_name || '',
    business_address: settings.address || '', business_phone: settings.phone || '', business_email: settings.email || '',
    pay_email: settings.pay_email || 'payments@gracefulimmigration.ca', trust_email: settings.trust_email || 'clientfunds@gracefulimmigration.ca',
    gst_rate: settings.gst_number ? Number(settings.gst_rate || 5) : 0, gst_number: settings.gst_number || '', province: 'Alberta', tax_mode: 'auto',
    fee_basis: proBono ? 'pro_bono' : 'paid', pro_bono_reason: proBono || '', relationship: '', pro_bono_note: '',
    payer_other: false, payer_name: '', payer_relationship: '', payer_email: '', payer_phone: '', payer_address: '', payer_contact_id: '', payer_refund_to: 'payer',
    co_clients: [], joint_instructions: 'Any of the Clients may give routine instructions; decisions that affect the application need the agreement of all the Clients.',
  };
  // Letters and amendments start from the agreement they relate to (parent), when there is one.
  const pd = parent?.data || {};
  const fromParent = parent ? { parent_number: parent.number, parent_date: pd.agreement_date || String(parent.created_at || '').slice(0, 10), co_clients: pd.co_clients || [],
    client_name: pd.client_name || base.client_name, client_address: pd.client_address || base.client_address, client_phone: pd.client_phone || base.client_phone, client_email: pd.client_email || base.client_email } : {};
  if (EXTRA_TYPES.includes(type)) return extraDefaults(type, base, { caseRow, parent, pkg });
  if (type === 'amendment') return { ...base, ...fromParent, reason: '', changes: '', fee_change: '', effective_date: today };
  if (type === 'non_engagement') return { ...base, contact_date: today, matter: '', reason_kind: 'scope', reason_note: '', advice_given: false, deadlines: '',
    documents: 'No original documents were received from you. Copies of anything you sent us are kept confidentially in our records.', fees_note: 'No fees are owing.' };
  if (type === 'termination') return { ...base, ...fromParent, close_kind: 'completed', effective_date: today, reason: '', file_status: '', deadlines: '', next_steps: '',
    documents: '', final_account: '', trust_refund: 0, refund_days: 30, notify_ircc: true, authority: 'Immigration, Refugees and Citizenship Canada (IRCC)', retention_years: 6 };
  if (type === 'consultation') {
    return { ...base, purpose: 'Initial assessment of eligibility and immigration options in Canada.', consult_date: today, consult_length: `${consult?.minutes || 60} minutes`,
      consult_method: 'Video call (Zoom or Microsoft Teams)', fee: proBono ? 0 : Number(consult?.fee ?? 60), payment_method: proBono ? 'Not applicable (no fee)' : `Interac e-Transfer to ${settings.pay_email || 'payments@gracefulimmigration.ca'} before the consultation, or by phone` };
  }
  const d = { ...base,
    file_number: caseRow?.case_number || '', program: caseRow?.application_type ? `${caseRow.application_type}` : '',
    preliminary_advice: '', consultation_ref: '', assistants: '', comm_methods: 'Email and telephone; WhatsApp for scheduling only', response_time: '2 business days',
    update_time: '2 business days',
    scope: 'Assessment of eligibility and advice\nPreparation of document checklist and review of client documents\nCompletion and review of all application forms\nPreparation of submission letter where appropriate\nSubmission of the application to IRCC on the client\'s behalf\nCommunication and follow-up with IRCC until a final decision is made',
    timeframes: 'Document checklist provided within 5 business days of signing this agreement\nApplication prepared within 15 business days of receiving all required documents\nGovernment processing times are set by IRCC and are outside the RCIC\'s control',
    instructions: '', designate: '', excluded: 'Judicial review or appeals before the Federal Court (lawyers only)\nCriminal law advice\nAny application not listed in the Services to be Provided section',
    billing: 'flat', milestones: [{ name: 'Signing of this agreement', included: 'Eligibility assessment, document checklist and file opening', fee: 0 },
      { name: 'Application ready for submission', included: 'Forms completed, documents reviewed, submission letter prepared', fee: 0 },
      { name: 'Application submitted to IRCC', included: 'Submission and acknowledgement of receipt', fee: 0 }],
    hourly_rate: 0, est_hours: 0, hourly_schedule: 'Invoiced monthly for hours worked',
    retainer: 0, retainer_replenish: 'The retainer will not be replenished unless agreed in writing.',
    disbursements: 'Courier and postage: at cost (estimated $0–$50)\nCertified translations: at cost, quoted before ordering\nDocument notarization: at cost',
    payment_days: 14, interest: 0, admin_fee: 0, cooling_off: true, dispute_days: 30, successor: '',
    payment_methods: `Interac e-Transfer to ${settings.pay_email || 'payments@gracefulimmigration.ca'} (invoices), cheque, or cash with receipt` };
  if (pkg) {
    d.program = pkg.program || d.program;
    if (pkg.scope) d.scope = pkg.scope;
    if ((pkg.milestones || []).length) d.milestones = pkg.milestones.map((m) => ({ name: m.name || '', included: m.included || '', fee: Number(m.fee || 0) }));
  }
  if (proBono) { d.milestones = d.milestones.map((m) => ({ ...m, fee: 0 })); d.billing = 'flat'; d.cooling_off = false; }
  return d;
}

const LOGO = 'https://gracefulimmigration.ca/public/img/logo-emblem.png';
const BILLING = {
  flat: 'Flat fee billing with payment by milestones',
  flat_dates: 'Flat fee billing with payment on predetermined dates',
  hourly: 'Billing by the hour',
  daily: 'Billing by the day',
};

// Pro bono: no professional fees. Family/friend files add a personal-relationship disclosure (conflict of interest, informed consent).
export const isProBono = (d) => d.fee_basis === 'pro_bono';
const PB_WHY = {
  family: 'because the Client is a family member of the RCIC',
  friend: 'because the Client is a personal friend of the RCIC',
  hardship: 'to help the Client, who is facing financial hardship',
  community: 'as community and charitable service',
};
const pbWhy = (d) => PB_WHY[d.pro_bono_reason] || (d.pro_bono_note ? `for the following reason: ${e(d.pro_bono_note)}` : '');
const personal = (d) => isProBono(d) && ['family', 'friend'].includes(d.pro_bono_reason);
function relationshipClause(d) {
  if (!personal(d)) return '';
  return `<p class="callout"><b>Personal relationship disclosure.</b> The RCIC has disclosed that the Client is ${d.pro_bono_reason === 'family' ? 'a family member' : 'a personal friend'} of the RCIC${d.relationship ? ` (${e(d.relationship)})` : ''}. The RCIC confirms that this relationship will not affect their professional judgment, independence, confidentiality or the standard of care owed under the Code of Professional Conduct, and that the Client will be treated as any other client. The Client was told they are free to choose a different representative and to seek independent advice, and consents to the RCIC acting for them. If the relationship ever creates a conflict of interest, the RCIC will tell the Client and, where required, withdraw.</p>`;
}

// Fee payer: someone other than the client pays (spouse, parent, employer). The client stays the client;
// invoices and receipts are addressed to the payer. Shared with the invoice and receipt pages.
export const hasPayer = (d) => !!d.payer_other && !!String(d.payer_name || '').trim();
const payerWho = (d) => `${e(d.payer_name)}${d.payer_relationship ? ` (${e(d.payer_relationship)})` : ''}`;
// The agreement can be made with the payer instead of the applicant: the payer is the Client (signs and pays),
// and the person the services are for is named as the Applicant.
export const byPayer = (d) => d.party === 'payer' && !!String(d.applicant_name || '').trim();
function applicantBox(d) {
  const contact = [d.applicant_address, [d.applicant_phone, d.applicant_email].filter(Boolean).join(' · ')].filter((x) => String(x || '').trim()).map(e).join('<br>');
  return `<div class="payer" data-sec="parties"><span class="lbl">Applicant — the person the services are for (not a party to this Agreement)</span><span class="nm">${e(d.applicant_name)}</span>${d.applicant_dob ? `Date of birth: ${longDate(d.applicant_dob)}<br>` : ''}${contact}</div>`;
}
function applicantClause(d) {
  const A = e(d.applicant_name);
  return `<p class="callout"><b>Services for another person.</b> The Client engages the RCIC to provide the services in this Agreement for ${A} (the “Applicant”)${d.client_relationship ? `, the Client's ${e(d.client_relationship)}` : ''}, and is responsible for the fees and disbursements. The immigration application is the Applicant's: the Applicant will be asked to appoint the RCIC as their representative (Use of a Representative form, IMM 5476) and to give or confirm instructions about it, and the RCIC acts honestly and in the Applicant's best interests in the application. Information about the Applicant's application is shared with the Client as the Applicant allows. Refunds of unearned fees go to the Client.</p>`;
}
function payerBox(d) {
  if (byPayer(d)) return applicantBox(d);
  if (!hasPayer(d)) return '';
  const contact = [d.payer_address, [d.payer_phone, d.payer_email].filter(Boolean).join(' · ')].filter((x) => String(x || '').trim()).map(e).join('<br>');
  return `<div class="payer" data-sec="parties"><span class="lbl">Fee payer — pays on the Client's behalf (not a client)</span><span class="nm">${e(d.payer_name)}</span>${d.payer_relationship ? `${e(d.payer_relationship)}<br>` : ''}${contact || 'Address: ________________'}</div>`;
}
function payerClause(d) {
  if (byPayer(d)) return applicantClause(d);
  if (!hasPayer(d)) return '';
  const C = isJoint(d) ? 'the Clients' : 'the Client';
  return `<p class="callout"><b>Fees paid by another person.</b> The fees under this Agreement will be paid on ${isJoint(d) ? "the Clients'" : "the Client's"} behalf by ${payerWho(d)} (the “Payer”), and ${C} consent${isJoint(d) ? '' : 's'} to this. Invoices and receipts will be addressed to the Payer${d.payer_email ? ` and sent to ${e(d.payer_email)}` : ''}. The Payer is not a client of the RCIC and is not a party to this Agreement: the RCIC's duties, including loyalty and confidentiality, are owed only to ${C}, and only ${C} give${isJoint(d) ? '' : 's'} instructions on the file. The RCIC will share with the Payer only what is needed for billing (invoices, receipts and amounts owing), unless ${C} authorize${isJoint(d) ? '' : 's'} more in writing. ${C.charAt(0).toUpperCase() + C.slice(1)} remain${isJoint(d) ? '' : 's'} responsible for any fees the Payer does not pay. Any refund of unearned fees will be paid to ${d.payer_refund_to === 'client' ? C : 'the Payer, who provided the funds'}.</p>`;
}

// Joint agreements: additional clients (data.co_clients) sign with their own links; the main client is client 1.
export const coClients = (d) => (d.co_clients || []).filter((c) => String(c.name || '').trim());
const isJoint = (d) => coClients(d).length > 0;
const clientNames = (d) => [d.client_name, ...coClients(d).map((c) => c.name)].map(e).join(', ').replace(/, ([^,]*)$/, ' and $1');
const iniBox = (d) => `<div class="ini">Client initials <span class="gi-initials">______</span>${coClients(d).map((c, i) => ` <span class="gi-initials" data-ini="${i + 2}">______</span>`).join('')}</div>`;
function jointClause(d, consultation = false) {
  if (!isJoint(d)) return '';
  const free = d.fee_basis === 'pro_bono';
  return `<p class="callout"><b>Joint ${consultation ? 'consultation' : 'representation'}.</b> This Agreement is made with more than one client (${clientNames(d)}), and “the Client” means each of them, jointly and individually. Each Client understands and agrees that:</p>
  <ul><li>information any Client gives the RCIC about this matter may be shared with the other Clients; it will not be kept confidential between them;</li>
    ${consultation ? '' : `<li>${e(d.joint_instructions || 'All the Clients must agree on instructions about the application.')}</li>`}
    <li>if the Clients' interests come into conflict (for example a separation or a disagreement about the application), the RCIC will tell all the Clients and may have to stop acting for one or all of them, as required by the Code of Professional Conduct;</li>
    ${free ? '' : `<li>the Clients are jointly and individually responsible for the ${consultation ? 'consultation fee, which is payable once for the joint consultation' : 'fees and disbursements in this Agreement'};</li>`}
    <li>each Client may seek independent advice before agreeing to joint ${consultation ? 'consultation' : 'representation'}, and signs this Agreement personally.</li></ul>
  ${String(d.continuing_relationship || '').trim() ? `<p><b>Continuing relationship.</b> ${e(d.continuing_relationship)}</p>` : ''}`;
}

const STYLE = `<style>
.gi-agr{font-family:Georgia,'Times New Roman',serif;color:#1C2333;font-size:14px;line-height:1.62;max-width:820px;margin:0 auto;position:relative}
.gi-agr *{box-sizing:border-box}
.gi-agr .lh{display:flex;align-items:center;gap:18px;padding-bottom:14px;border-bottom:3px double #C9A24A}
.gi-agr .lh img{width:74px;height:auto;flex:none}
.gi-agr .lh-name{flex:1}
.gi-agr .lh-name b{display:block;font-size:24px;color:#0B2A5C;letter-spacing:.06em;line-height:1.1}
.gi-agr .lh-name span{display:block;font-family:Arial,Helvetica,sans-serif;font-size:10.5px;letter-spacing:.2em;text-transform:uppercase;color:#9A7420;margin-top:4px}
.gi-agr .lh-name small{display:block;font-family:Arial,Helvetica,sans-serif;font-size:11.5px;color:#5B6476;margin-top:5px}
.gi-agr .lh-contact{text-align:right;font-family:Arial,Helvetica,sans-serif;font-size:11.5px;color:#3B4456;line-height:1.55}
.gi-agr .title{text-align:center;margin:26px 0 6px}
.gi-agr .title h1{font-size:25px;letter-spacing:.14em;color:#0B2A5C;margin:0;font-weight:700}
.gi-agr .title .kind{font-family:Arial,Helvetica,sans-serif;font-size:11px;letter-spacing:.24em;text-transform:uppercase;color:#9A7420;margin-top:4px}
.gi-agr .orn{display:flex;align-items:center;justify-content:center;gap:10px;margin:10px 0 4px;color:#C9A24A}
.gi-agr .orn i{display:block;height:1px;width:90px;background:linear-gradient(90deg,transparent,#C9A24A)}.gi-agr .orn i:last-child{background:linear-gradient(90deg,#C9A24A,transparent)}
.gi-agr .meta{display:flex;justify-content:center;flex-wrap:wrap;gap:8px;margin:10px 0 22px;font-family:Arial,Helvetica,sans-serif;font-size:11.5px}
.gi-agr .meta span{border:1px solid #E3D3AA;background:#FFFBF2;border-radius:999px;padding:3px 12px;color:#3B4456}.gi-agr .meta b{color:#0B2A5C}
.gi-agr .parties{display:grid;grid-template-columns:1fr 1fr;gap:0;border:1px solid #E3DCCD;border-radius:10px;overflow:hidden;margin:0 0 16px;font-size:13.2px}
.gi-agr .parties > div{padding:14px 16px}.gi-agr .parties > div + div{border-left:1px solid #E3DCCD;background:#FCFAF5}
.gi-agr .parties .lbl{display:block;font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:#9A7420;margin-bottom:6px}
.gi-agr .payer{border:1px dashed #D9C79A;border-radius:10px;padding:10px 16px;margin:-6px 0 16px;font-size:13.2px;background:#FFFDF7}
.gi-agr .payer .lbl{display:block;font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:#9A7420;margin-bottom:4px}
.gi-agr .payer .nm{display:block;font-size:15px;color:#0B2A5C;font-weight:700}
.gi-agr .parties .nm{display:block;font-size:16px;color:#0B2A5C;font-weight:700;margin-bottom:2px}
.gi-agr .glance{border:1px solid #D9C48E;background:linear-gradient(180deg,#FFFBF2,#FFF7E6);border-radius:10px;padding:12px 16px;margin:0 0 18px;font-family:Arial,Helvetica,sans-serif;font-size:12.5px}
.gi-agr .glance h3{font-family:Georgia,serif;font-size:14px;color:#0B2A5C;margin:0 0 8px;letter-spacing:.06em;text-transform:uppercase}
.gi-agr .glance dl{display:grid;grid-template-columns:170px 1fr;gap:5px 12px;margin:0}.gi-agr .glance dt{color:#6B5A2E;font-weight:700}.gi-agr .glance dd{margin:0;color:#1C2333}
.gi-agr .intro{font-size:13.6px;color:#2A3142;text-align:justify}
.gi-agr h2{display:flex;align-items:center;gap:10px;font-family:Arial,Helvetica,sans-serif;font-size:13.5px;letter-spacing:.08em;text-transform:uppercase;color:#0B2A5C;margin:24px 0 8px;padding-bottom:6px;border-bottom:1px solid #EFE6D2;page-break-after:avoid;break-after:avoid}
.gi-agr h2 .n{display:inline-flex;align-items:center;justify-content:center;min-width:26px;height:26px;border-radius:50%;background:#0B2A5C;color:#F2C462;font-size:12px;letter-spacing:0}
.gi-agr p{margin:0 0 9px;text-align:justify}.gi-agr ul{margin:0 0 9px 22px;padding:0}.gi-agr li{margin-bottom:4px}
.gi-agr table{width:100%;border-collapse:collapse;margin:8px 0 12px;font-size:12.5px;font-family:Arial,Helvetica,sans-serif;page-break-inside:avoid}
.gi-agr th,.gi-agr td{border:1px solid #DED6C4;padding:7px 9px;text-align:left;vertical-align:top}
.gi-agr thead th{background:#0B2A5C;color:#fff;font-weight:600;border-color:#0B2A5C}
.gi-agr tfoot th{background:#FBF4E3;color:#0B2A5C}
.gi-agr .r{text-align:right;white-space:nowrap}
.gi-agr .ini{display:flex;justify-content:flex-end;align-items:center;gap:8px;font-family:Arial,Helvetica,sans-serif;font-size:11px;color:#6B7385;margin:2px 0 10px;letter-spacing:.06em;text-transform:uppercase}
.gi-agr .gi-initials{display:inline-block;min-width:64px;text-align:center;font-weight:700;font-size:13px;color:#0B2A5C;border:1px solid #C9A24A;border-radius:6px;padding:2px 8px;letter-spacing:.1em;background:#FFFDF8}
.gi-agr .callout{border-left:3px solid #C9A24A;background:#FCFAF5;padding:8px 12px;margin:6px 0 10px;font-size:13.2px}
.gi-agr .sigpage{margin-top:28px;border:1px solid #E3DCCD;border-radius:12px;padding:18px 20px 14px;background:#FFFEFB;page-break-inside:avoid;break-inside:avoid}
.gi-agr .sigpage h2{margin-top:0}
.gi-agr .sigs{display:grid;grid-template-columns:1fr 1fr;gap:30px;margin-top:18px}
.gi-agr .sig{font-family:Arial,Helvetica,sans-serif;font-size:12.5px;color:#3B4456}
.gi-agr .sig .gi-sig{height:74px;display:flex;align-items:flex-end;border-bottom:1.5px solid #1C2333;margin-bottom:6px}
.gi-agr .sig img{max-height:70px;max-width:260px}.gi-agr .typed{font-family:'Brush Script MT','Segoe Script',cursive;font-size:30px;color:#0B2A5C}
.gi-agr .sig b{color:#0B2A5C}
.gi-agr .todo{color:#B42318;background:#FEF3F2;border:1px dashed #F04438;border-radius:4px;padding:1px 6px;font-family:Arial,Helvetica,sans-serif;font-size:12px}
.gi-agr .note{font-size:11.5px;color:#6B7385;font-family:Arial,Helvetica,sans-serif}
.gi-agr .foot{margin-top:22px;padding-top:10px;border-top:3px double #C9A24A;display:flex;justify-content:space-between;gap:10px;font-family:Arial,Helvetica,sans-serif;font-size:10.5px;color:#6B7385}
.gi-agr .runfoot{display:none}
@media (max-width:640px){.gi-agr .lh{flex-wrap:wrap}.gi-agr .lh-contact{text-align:left;width:100%}.gi-agr .parties,.gi-agr .sigs{grid-template-columns:1fr}.gi-agr .parties > div + div{border-left:0;border-top:1px solid #E3DCCD}.gi-agr .glance dl{grid-template-columns:1fr}}
@media print{
  @page{margin:16mm 15mm 20mm}
  .gi-agr{font-size:11.5pt;max-width:none}
}
</style>`;

const H = (n, t) => `<h2 data-sec="${n}"><span class="n">${n}</span>${t}</h2>`;
const todo = (what) => `<span class="todo">[To fill in: ${what}]</span>`;
const glanceRow = (k, v) => (v ? `<dt>${k}</dt><dd>${v}</dd>` : '');

export const LH_DEFAULTS = { tagline: 'Guide · Support · Belong', rcic_designation: 'Regulated Canadian Immigration Consultant (RCIC-IRB)', website: 'gracefulimmigration.ca' };
const lhv = (d, k) => (String(d[k] ?? '').trim() || LH_DEFAULTS[k]);
function letterhead(d, title, kind, extra = '') {
  return `<div class="lh" data-sec="lh"><img src="${LOGO}" alt="Graceful Immigration Consultant Inc.">
    <div class="lh-name"><b>${e(d.business_name)}</b><span>${e(lhv(d, 'tagline'))}</span><small>${e(d.rcic_name)}, ${e(lhv(d, 'rcic_designation'))} · College ID ${e(d.rcic_id)}</small></div>
    <div class="lh-contact">${e(d.business_address)}<br>${e(d.business_phone)}<br>${e(d.business_email)}<br>${e(lhv(d, 'website'))}</div></div>
  <div class="title" data-sec="title"><h1>${e(String(d.doc_title || '').trim() || title)}</h1><div class="kind">${e(String(d.doc_subtitle || '').trim() || kind)}</div><div class="orn"><i></i>✦<i></i></div></div>
  <div class="meta" data-sec="title">${d.number ? `<span>${e(d.number_label || 'Agreement no.')} <b>${e(d.number)}</b></span>` : ''}<span>Date <b>${longDate(d.agreement_date)}</b></span>${extra}<span>Written in <b>English</b></span></div>
  <div class="parties" data-sec="parties"><div><span class="lbl">Licensee (RCIC)</span><span class="nm">${e(d.rcic_name)}</span>${e(lhv(d, 'rcic_designation'))} · College ID ${e(d.rcic_id)}<br>${e(d.business_name)}<br>${e(d.business_address)}<br>${e(d.business_phone)} · ${e(d.business_email)}</div>
    <div><span class="lbl">${isJoint(d) ? 'Clients (joint)' : byPayer(d) ? 'Client (pays and signs)' : 'Client'}</span><span class="nm">${e(d.client_name)}</span>${d.client_dob ? `Date of birth: ${longDate(d.client_dob)}<br>` : ''}${e(d.client_address || 'Address: ________________')}<br>${e(d.client_phone || 'Phone: ________________')}${d.client_email ? ' · ' + e(d.client_email) : ''}
      ${coClients(d).map((c) => `<span class="nm" style="margin-top:10px">${e(c.name)}</span>${c.relationship ? `${e(c.relationship)}<br>` : ''}${c.dob ? `Date of birth: ${longDate(c.dob)}<br>` : ''}${c.address ? e(c.address) : `Address: same as ${e(d.client_name)}`}<br>${[c.phone, c.email].filter(Boolean).map(e).join(' · ')}`).join('')}</div></div>${payerBox(d)}`;
}
// Printed page footer, drawn in the page's bottom margin so it can never overlap the text.
function runningFooter(d, title) {
  const css = (v) => String(v ?? '').replace(/[\\"]/g, '\\$&').replace(/[\n\r<>]/g, ' ');
  return `<style>@media print{@page{@bottom-left{content:"${css(d.business_name)} · ${css(title)}${d.number ? ' · ' + css(d.number) : ''}";font:8pt Arial,Helvetica,sans-serif;color:#6B7385}
    @bottom-right{content:"Client initials: ________   Page " counter(page) " of " counter(pages);font:8pt Arial,Helvetica,sans-serif;color:#6B7385}}}</style>`;
}
function signatures(d, title, n) {
  return `<div class="sigpage">${H(n, 'Signatures')}
  <p>IN WITNESS WHEREOF, the Client${isJoint(d) ? 's' : ''} and the RCIC have each read this ${e(title)} and signed it personally (not through a designate) on the dates written below. Where the parties are not physically together, signatures are given electronically, a method both parties agree to.</p>
  <div class="sigs"><div class="sig"><div class="gi-sig" data-sig="client"></div><b>${e(d.client_name)}</b><br>Client<br>Date: <span data-sig-date="client">________________</span></div>
    ${coClients(d).map((c, i) => `<div class="sig"><div class="gi-sig" data-sig="client-${i + 2}"></div><b>${e(c.name)}</b><br>Client<br>Date: <span data-sig-date="client-${i + 2}">________________</span></div>`).join('')}
    <div class="sig"><div class="gi-sig" data-sig="rcic"></div><b>${e(d.rcic_name)}</b><br>Regulated Canadian Immigration Consultant · College ID ${e(d.rcic_id)}<br>Date: <span data-sig-date="rcic">________________</span></div></div>
  <p class="note" style="margin-top:14px">Electronic signatures are legally recognized under the Personal Information Protection and Electronic Documents Act (PIPEDA), Alberta's Electronic Transactions Act and CICC By-law 2021-2, s.1.1(aa). The signed document is fingerprinted (SHA-256) so any later change can be detected.</p></div>`;
}
function closing(d) {
  return `<div class="foot" data-sec="lh"><span>${e(d.business_name)} · ${e(d.business_address)}</span><span>${e(d.rcic_name)} · CICC College ID ${e(d.rcic_id)}</span></div>`;
}
const regulator = `<p>The RCIC is a Licensee of the ${CICC.name}, the national regulator of immigration and citizenship consultants in Canada. ${CICC.address}. Telephone ${CICC.phone}. Email ${CICC.email}. Website ${CICC.web}.</p>`;

function consultation(d) {
  const free = isProBono(d);
  const tax = free ? 0 : Math.round(Number(d.fee || 0) * Number(d.gst_rate || 0)) / 100;
  const total = free ? 0 : Number(d.fee || 0) + tax;
  const T = isJoint(d) ? 'Joint Initial Consultation Agreement' : 'Initial Consultation Agreement';
  return `${STYLE}<div class="gi-agr">${letterhead(d, T.toUpperCase(), 'Retainer Agreement Regulation, section 4.1')}
  <div class="glance" data-sec="glance"><h3>Key terms at a glance</h3><dl>${glanceRow('Consultation', `${longDate(d.consult_date)} · ${e(d.consult_length)} · ${e(d.consult_method)}`)}${glanceRow('Purpose', e(d.purpose))}
    ${glanceRow('Fee', free ? '<b>No fee — pro bono</b>' : `${money(total)} CAD${d.gst_rate ? ` (incl. ${TX(d)} ${money(tax)})` : ` (${NOTAX(d)})`}`)}${!free && hasPayer(d) ? glanceRow('Fee paid by', payerWho(d)) : ''}${glanceRow('Language of service', e(d.language))}</dl></div>
  <p class="intro">This Initial Consultation Agreement (the “Agreement”) is made between the Regulated Canadian Immigration Consultant named above (the “RCIC”) and the Client, as required by section 4.1 of the Retainer Agreement Regulation of the College of Immigration and Citizenship Consultants${free ? '. Although no fee is charged, it records' : ' before advice is given for a fee. It records'} the purpose, the fee and the date of the consultation.</p>
  ${H(1, 'Purpose and scope of the consultation')}
  <p>This Agreement is for a one-time initial consultation only, specifically for: <b>${e(d.purpose)}</b></p>
  <p>The consultation will take place on ${longDate(d.consult_date)}, for ${e(d.consult_length)}, by ${e(d.consult_method)}.</p>
  <p>No immigration application preparation, submission or ongoing representation is included. Any further services require a separate written Retainer (Service) Agreement.</p>
  ${relationshipClause(d)}${jointClause(d, true)}
  ${H(2, 'Limited-scope service')}
  <ul><li>The consultation is limited to general information, assessment and guidance based on the information the Client provides.</li>
    <li>The RCIC will not act as the Client's representative before Immigration, Refugees and Citizenship Canada (IRCC), the Immigration and Refugee Board (IRB) or any other authority under this Agreement.</li>
    <li>No forms will be filed and no submissions made on the Client's behalf unless a separate Retainer Agreement is signed.</li></ul>
  ${H(3, 'No guarantee of outcome')}
  <p>Any opinion given is based solely on the information the Client provides at the time of the consultation. The RCIC does not guarantee eligibility, approval, processing times or any particular outcome; all decisions are made by government authorities.</p>
  ${H(4, 'Consultation fee')}
  ${free ? `<p>This consultation is provided <b>pro bono, free of charge</b>${pbWhy(d) ? ', ' + pbWhy(d) : ''}. No fee, tax or deposit is payable. Providing the consultation without charge does not lower the standard of professional care, confidentiality or any other duty the RCIC owes the Client.</p>` : `<table><thead><tr><th>Description</th><th class="r">Amount (CAD)</th></tr></thead><tbody><tr><td>Consultation fee</td><td class="r">${money(d.fee)}</td></tr>
    <tr><td>${TX(d)} ${d.gst_rate ? `(${e(d.gst_rate)}%)` : ''}</td><td class="r">${d.gst_rate ? money(tax) : 'Not applicable'}</td></tr></tbody>
    <tfoot><tr><th>Total payable in advance</th><th class="r">${money(total)}</th></tr></tfoot></table>
  <p>Payment method: ${e(d.payment_method)}. The fee is earned once the consultation has taken place. <b>Cancellation and refunds:</b> if the Client cancels at least three (3) hours before the scheduled start, the fee is refunded in full; if the Client cancels less than three hours before the start, or does not attend, the fee is non-refundable, unless otherwise required by law. If the RCIC cancels and the consultation is not rescheduled, the fee will be refunded in full.</p>${payerClause(d)}`}
  ${H(5, 'Confidentiality and privacy')}
  <p>The RCIC must keep confidential all information about the Client acquired in the professional relationship, as required by the Code of Professional Conduct, unless disclosure is authorized by the Client or required by law. The Client consents to the collection, use and secure storage in Canada of personal information for this consultation, in accordance with PIPEDA and Alberta's Personal Information Protection Act, and accepts the risks of communication by email or other electronic means. The RCIC may use an artificial intelligence assistant (Anthropic Claude, processed in the United States) for research and drafting; the Client's name, contact details and identification numbers are removed before any information is sent, it is not used to train AI models, and the RCIC personally reviews all work and gives all advice.</p>
  ${H(6, 'Language')}<p>This Agreement is written in English. The consultation will be provided in ${e(d.language)}. The Client may bring or arrange an interpreter.</p>
  ${H(7, 'Regulator and complaints')}${regulator}<p>Information about the College's complaints process: ${CICC.complaints}</p>
  ${H(8, 'Governing law')}<p>This Agreement is governed by the laws of the Province of ${e(d.province)} and the federal laws of Canada applicable therein.</p>
  ${H(9, 'Acknowledgement')}<p>The Client acknowledges that they have read and understood this Agreement, had the opportunity to ask questions, and agree to be bound by its terms. The Client will receive a copy of the signed Agreement by email.</p>
  ${iniBox(d)}
  ${signatures(d, T, 10)}${closing(d)}${runningFooter(d, T)}</div>`;
}

function retainer(d) {
  const free = isProBono(d);
  const rate = Number(d.gst_rate || 0);
  const billing = BILLING[d.billing] ? d.billing : 'flat';
  const ms = (d.milestones || []).filter((m) => m.name);
  const msTotal = ms.reduce((s, m) => s + Number(m.fee || 0), 0);
  const disbTotal = ms.reduce((s, m) => s + Number(m.disb || 0), 0);
  const tax = (v) => Math.round(Number(v || 0) * rate) / 100;
  const per = billing === 'daily' ? ['day', d.daily_rate, d.est_days] : ['hour', d.hourly_rate, d.est_hours];
  const est = Number(per[1] || 0) * Number(per[2] || 0);
  const totalFees = billing === 'hourly' || billing === 'daily' ? est : msTotal;
  const fees = free
    ? `<p>The RCIC will provide the services in this Agreement <b>pro bono</b>${pbWhy(d) ? ', ' + pbWhy(d) : ''}. <b>No professional fees will be charged</b> for them, and no advance payment or retainer is required. Providing the services without charge does not lower the standard of professional care, diligence, confidentiality or any other duty the RCIC owes the Client.</p>
       <p>The services are completed in these stages:</p>${ms.length ? `<ul>${ms.map((m) => `<li><b>${e(m.name)}</b>${m.included ? ` — ${e(m.included)}` : ''}</li>`).join('')}</ul>` : '<p>As described in section 4.</p>'}
       <p>Professional fees may be charged only under a new written agreement, or an amendment signed by both parties, before any paid work begins.</p>`
    : billing === 'hourly' || billing === 'daily'
    ? `<p>Professional fees are determined by <b>${BILLING[billing].toLowerCase()}</b>. This method will not change for the services in this Agreement.</p>
       <table><thead><tr><th>Rate</th><th>Anticipated ${per[0]}s</th><th class="r">Estimated professional fees</th><th class="r">${TX(d)}</th><th class="r">Estimated total</th></tr></thead>
       <tbody><tr><td>${money(per[1])} per ${per[0]}</td><td>${e(per[2])}</td><td class="r">${money(est)}</td><td class="r">${rate ? money(tax(est)) : 'Not applicable'}</td><td class="r">${money(est + tax(est))}</td></tr></tbody></table>
       <p>Schedule of payments: ${e(d.hourly_schedule)}. Invoices will be provided ${e(d.invoice_frequency || 'monthly')} and will list the services rendered, the dates and the time spent.</p>`
    : `<p>Professional fees are determined by <b>${BILLING[billing].toLowerCase()}</b>. This method will not change for the services in this Agreement; if the Agreement ends early, earned fees are those of the milestones completed. The milestones below are listed in chronological order.</p>
       <table><thead><tr><th>#</th><th>Milestone${billing === 'flat_dates' ? ' and due date' : ' (fee earned when completed)'}</th><th>What is included</th><th class="r">Professional fee</th><th class="r">${TX(d)}</th><th class="r">Est. disbursements</th></tr></thead>
       <tbody>${ms.map((m, i) => `<tr><td>${i + 1}</td><td>${e(m.name)}${billing === 'flat_dates' && m.due ? `<br><small>Due ${longDate(m.due)}</small>` : ''}</td><td>${e(m.included)}</td><td class="r">${money(m.fee)}</td><td class="r">${rate ? money(tax(m.fee)) : 'N/A'}</td><td class="r">${Number(m.disb) ? money(m.disb) : '—'}</td></tr>`).join('')}</tbody>
       <tfoot><tr><th colspan="3">Totals</th><th class="r">${money(msTotal)}</th><th class="r">${rate ? money(tax(msTotal)) : 'N/A'}</th><th class="r">${disbTotal ? money(disbTotal) : '—'}</th></tr>
       <tr><th colspan="5">Total professional fees including ${TX(d)}</th><th class="r">${money(msTotal + tax(msTotal))}</th></tr></tfoot></table>
       <p>${billing === 'flat_dates' ? 'Each payment is due on the date shown.' : 'An invoice is issued when each milestone is completed.'} Invoices are payable within ${e(d.payment_days)} days.</p>`;
  const T = isJoint(d) ? 'Joint Retainer Agreement' : 'Retainer Agreement';
  return `${STYLE}<div class="gi-agr">${letterhead(d, T.toUpperCase(), 'Service Agreement for Immigration and Citizenship Services', d.file_number ? `<span>File no. <b>${e(d.file_number)}</b></span>` : '')}
  <div class="glance" data-sec="glance"><h3>Key terms at a glance</h3><dl>${isJoint(d) ? glanceRow('Clients (joint)', clientNames(d)) : ''}${glanceRow('Category and program', d.program ? e(d.program) : todo('category and program'))}${free ? glanceRow('Fee arrangement', '<b>Pro bono — no professional fees</b>') : glanceRow('Billing method', BILLING[billing])
    + glanceRow(billing === 'hourly' || billing === 'daily' ? 'Estimated professional fees' : 'Total professional fees', `${money(totalFees)} + ${rate ? `${TX(d)} ${money(tax(totalFees))}` : NOTAX(d)} = <b>${money(totalFees + tax(totalFees))}</b> CAD`)
    + glanceRow('Retainer held in trust', Number(d.retainer) > 0 ? money(d.retainer) : 'None') + (hasPayer(d) ? glanceRow('Fees paid by', payerWho(d)) : '')}${glanceRow('Language of service', e(d.language))}
    ${glanceRow('Preferred correspondence', e(d.comm_methods))}</dl></div>
  <p class="intro">This Retainer Agreement (the “Agreement”) sets out the exact duties of the Regulated Canadian Immigration Consultant named above (the “RCIC”) and of the Client, so that both parties have clear expectations about what will be provided, how it will be provided and at what cost. It is made in accordance with the College of Immigration and Citizenship Consultants Act, the Code of Professional Conduct and the Retainer Agreement Regulation. The RCIC is a Licensee of the College of Immigration and Citizenship Consultants (the “College”).</p>

  ${H(1, 'Summary of preliminary advice')}
  ${para(d.preliminary_advice) || `<p>${todo('summary of the preliminary advice given to the client — form section “1–2”')}</p>`}${d.consultation_ref ? `<p>Reference: Initial Consultation Agreement ${e(d.consultation_ref)}.</p>` : ''}
  <p>The RCIC has also advised that any existing or potential criminal matter may affect the outcome and that additional documents may be required; the RCIC does not provide criminal law advice.</p>
  ${iniBox(d)}

  ${H(2, 'General provisions')}
  <p>The RCIC commits to providing quality immigration and/or citizenship services and to adequately supervising any person who assists with them. People likely to assist the RCIC: ${e(d.assistants || 'none at this time; the Client will be told in writing if this changes')}.</p>
  ${String(d.other_licensees || '').trim() ? `<p>Other Licensees of the firm who will provide services on this file, and their functions: ${e(d.other_licensees)}. The RCIC signing this Agreement remains responsible for all of its elements, and every Licensee working on the file is jointly and severally responsible for the quality of the work and is subject to the College's by-laws, Code of Professional Conduct and regulations.</p>` : ''}
  <p>When necessary, the RCIC will obtain assistance from other professionals or services, including an interpreter or translator, and will obtain the Client's written consent before any additional fees are incurred. The RCIC will provide professional, ethical and competent services as required by the College's Code of Professional Conduct (${CICC.code}).</p>
  ${relationshipClause(d)}${jointClause(d)}
  <p>The RCIC will provide services in <b>${e(d.language)}</b>; this Agreement is written in English. Original documents provided by the Client will be returned as soon as their purpose is complete.</p>
  <p>The RCIC will keep the Client informed of the status of the file, including new government requests or decisions and the completion of key milestones. Government correspondence will be shared within ${e(d.update_time)} of receipt, and the RCIC will respond to the Client's inquiries within ${e(d.response_time)}.</p>

  ${H(3, 'Authorization to act')}
  <p>The Client expressly authorizes the RCIC to act on the Client's behalf to the extent of the specific services described in this Agreement, including by completing a Use of a Representative form (IMM 5476) where required. Once this Agreement is signed, the Client may appoint a designate in writing to deal with the RCIC on their behalf.</p>

  ${H(4, 'Services to be provided')}
  <p>The RCIC will represent the Client in the following immigration and/or citizenship category and program: <b>${d.program ? e(d.program) : todo('category and program — form section “3–6”')}</b></p>
  <p>The scope of services and major steps:</p>${bullets(d.scope)}
  <p>Estimated timeframes:</p>${bullets(d.timeframes)}
  <p class="callout">Once an application is submitted, government processing times are outside the RCIC's control and may change at any time.</p>

  ${H(5, 'Client instructions and designate')}
  ${para(d.instructions) || '<p>No additional instructions.</p>'}
  <p>Designate authorized to receive file updates or communicate with the RCIC: ${e(d.designate || 'none. A designate must be appointed by the Client in writing, stating the duties conferred and the duration of the authority; a designate may not be paid for acting as designate')}.</p>

  ${H(6, 'Services not included')}${bullets(d.excluded, '<p>None listed.</p>')}
  <p>This Agreement applies only to immigration and citizenship services. If the Client requests additional services, a separate Retainer Agreement or a signed addendum to this Agreement will be required before that work begins.</p>

  ${H(7, free ? 'Professional fees (pro bono)' : 'Professional fees and billing method')}${fees}
  ${free ? '' : `<p>All amounts are in <b>Canadian dollars (CAD)</b>. Applicable taxes: ${rate ? `${TX(d)} at ${e(rate)}% (${e(d.tax_place_name || d.province)})${d.gst_number ? `, GST/HST registration no. ${e(d.gst_number)}` : ''}` : `<b>Not applicable</b>${d.tax_place === 'OUT' ? ' (services to a client outside Canada are zero-rated)' : ''}`}. Contingency billing (payment only on a successful decision) is not used. All fees are fair and reasonable.</p>
  <p><b>Retainer held in trust:</b> ${Number(d.retainer) > 0 ? `The Client will deposit ${money(d.retainer)} in advance. These funds will be held in the RCIC's client (trust) account until earned, withdrawn only after an invoice is issued, and maintained in accordance with the College's Client Account Regulation. The Client sends this deposit by Interac e-Transfer to <b>${e(d.trust_email || 'clientfunds@gracefulimmigration.ca')}</b>, which deposits directly into the client (trust) account. ${e(d.retainer_replenish)}` : 'No funds will be held in trust; no advance payment is required.'}</p>
  <p><b>Invoices:</b> each invoice will state the Client's name, the services rendered, the dates they were rendered and the total professional fees payable for them.</p>`}

  ${H(8, 'Disbursements and government fees')}
  <p>The following disbursements may be incurred. They are billed to the Client at cost on the next invoice, with receipts:</p>${bullets(d.disbursements, '<p>None expected.</p>')}
  <p>If disbursements will exceed these estimates, the RCIC will obtain the Client's written agreement first. Government fees (for example processing, biometrics and right of permanent residence fees) are the Client's responsibility, are paid directly to the government and may change without notice: https://www.cic.gc.ca/english/information/fees/fees.asp</p>

  ${H(9, 'Terms of payment')}
  ${free ? `<p>No professional fees are invoiced. Disbursements, if any, are invoiced at cost with receipts and are payable within ${e(d.payment_days)} days of issue by: ${e(d.payment_methods)}. No interest or administrative fee is charged.</p>` : `<p>Invoices are payable within ${e(d.payment_days)} days of issue by: ${e(d.payment_methods)}. ${Number(d.interest) > 0 ? `Interest of ${e(d.interest)}% per month may be charged on overdue amounts.` : 'No interest is charged on overdue amounts.'} ${Number(d.admin_fee) > 0 ? `An administrative fee of ${money(d.admin_fee)} applies to processing a Client-initiated discharge of representation or early termination of this Agreement.` : 'No administrative fee is charged for a Client-initiated discharge or early termination.'}</p>${payerClause(d)}`}

  ${H(10, 'Refund policy')}
  ${free ? `<p>No professional fees are paid under this Agreement, so no refund of professional fees arises, including if an application is refused. If the Agreement ends, the Client will receive an itemized account of any disbursements, and any amount the Client advanced for disbursements and that was not used will be returned.</p>` : `${d.cooling_off ? '<p>The Client may cancel this Agreement in writing within forty-eight (48) hours of signing it for a full refund of all amounts paid.</p>' : ''}
  <p>If this Agreement ends, the Client will receive an itemized account of all funds received and services provided, and an invoice for any outstanding services or disbursements. Unused or unearned fees will be refunded in accordance with the College's Client File Management Regulation and Client Account Regulation.</p>
  <p class="callout"><b>Fees are not refundable in the event of an application refusal</b>, provided the RCIC performed the agreed services professionally. If an error or omission by the RCIC requires a refund, it will be provided and the RCIC will notify their professional liability insurer.</p>`}
  ${iniBox(d)}

  ${H(11, 'Obligations of the Client')}
  <p>The Client: (a) is responsible for providing the RCIC with all required documentation to process the file; (b) is responsible for providing up-to-date and reliable contact information in a timely manner; (c) is responsible for providing accurate information, and understands that any inaccuracies may negatively affect the outcome of the application; and (d) understands that the RCIC's obligations under this Agreement are null and void if the Client knowingly provides inaccurate, misleading or false material information, and that the Client's financial obligations remain.</p>
  <p>The Client will also inform the RCIC promptly of any material change in their circumstances and of any direct contact from a government authority.</p>
  ${iniBox(d)}

  ${H(12, 'Confidentiality and correspondence')}
  <p>The Client's personal information and documents are collected and protected according to the Code of Professional Conduct, PIPEDA and Alberta's Personal Information Protection Act. They are stored in an encrypted, access-controlled system hosted in Canada, seen only by people working on the file, and kept confidential indefinitely, except where disclosure is authorized by the Client, required for the applications in this Agreement or required by law. Another person may access the file only with the Client's written authorization. The RCIC may use an artificial intelligence assistant (Anthropic Claude, processed in the United States) for research and drafting; the Client's name, contact details and identification numbers are removed before any information is sent, it is not used to train AI models, and the RCIC personally reviews all work and gives all advice. Client documents are kept in the firm's Microsoft 365 OneDrive, in a private folder for the Client's file.</p>
  <p>Preferred method of correspondence: <b>${e(d.comm_methods)}</b>. The Client accepts the risks of electronic communication and will share documents only through the secure method the RCIC provides.</p>

  ${H(13, 'Discharge or withdrawal of representation')}
  <p><b>Discharge by the Client.</b> The Client may discharge the RCIC at any time by written notice, in accordance with the laws of ${e(d.province)}. The Client will then pay ${free ? 'only for disbursements incurred up to that date, with no professional fees' : 'only for services rendered and disbursements incurred up to that date'}${!free && Number(d.admin_fee) > 0 ? `, plus the administrative fee of ${money(d.admin_fee)}` : ''}; any unearned funds will be refunded.</p>
  <p><b>Withdrawal by the RCIC.</b> The RCIC may withdraw if the Client fails to honour this Agreement${free ? '' : ', including non-payment after reasonable notice'}, unless serious prejudice to the Client would result. The RCIC must withdraw if discharged, if instructed to act illegally or contrary to the Code of Professional Conduct, if a conflict of interest arises, or if the RCIC is not competent to handle the matter, and may withdraw where there has been a serious loss of confidence (for example deception, inadequate instructions, or refusal to act on the RCIC's advice on a significant point). Withdrawal will never be done for an improper purpose or so as to prejudice the Client.</p>
  <p><b>What happens next.</b> On discharge or withdrawal the RCIC will: deliver to the Client all documents, files and property belonging to the Client; give the Client all information required about the matter; provide an invoice for services rendered (or an account of time spent); provide an itemized account of all Client funds and refund unearned funds; promptly account for outstanding fees and disbursements; co-operate with any successor to minimize expense and avoid prejudice; and make best efforts to notify, in writing within ten (10) calendar days, any government agency where the RCIC is the Client's representative.</p>

  ${H(14, 'If the RCIC cannot be reached')}
  <p>If the Client is unable to contact the RCIC and has reason to believe the RCIC may be dead, incapacitated or otherwise unable to fulfil their duties, the Client should contact the College (details in section 15). ${e(d.successor || 'The RCIC maintains arrangements so that the Client\'s file can be returned or transferred without prejudice to the Client.')}</p>

  ${H(15, 'Disputes, complaints and the regulator')}
  ${regulator}
  <p>If a dispute arises, the Client should first present the concern in writing to the RCIC, who will respond within ${e(d.dispute_days)} business days. If the dispute remains unresolved, or the Client believes the RCIC has not met their obligations under the Code of Professional Conduct, the Client may file a complaint with the College. Information about the complaints process: ${CICC.complaints} (College website, section “Protecting the public — Complaints process”).</p>

  ${H(16, 'Changes to this Agreement and general terms')}
  <p>Any change to this Agreement after it is signed must be agreed in writing by the Client and the RCIC, and each change initialled by both. This Agreement is governed by the laws of the Province of ${e(d.province)} and the federal laws of Canada applicable therein. It is the entire agreement between the parties; if any provision is found invalid, the rest remains in force.</p>

  ${H(17, 'Acknowledgement and copy')}
  <p>The Client acknowledges having read and understood this Agreement, had the opportunity to ask questions and to seek independent legal advice, and received access to the Code of Professional Conduct, and agrees to be bound by these terms. The RCIC will send the Client a signed copy of this Agreement by email as confirmation and keep a copy, with that confirmation, in the Client's file.</p>
  ${iniBox(d)}
  ${signatures(d, T, 18)}${closing(d)}${runningFooter(d, T)}</div>`;
}


// ── Amendment, non-engagement and closing/termination letters ──
// The client acknowledges the two letters (same signing link); an amendment is signed by everyone, like the agreement it changes.
export const NE_REASON = {
  scope: 'Outside the services we provide', conflict: 'Conflict of interest', capacity: 'We cannot take it on in the time it needs',
  not_proceeding: 'The client decided not to proceed', other: 'Other reason',
};
export const CLOSE_KIND = { completed: 'File completed — closing letter', client: 'Client ended the services', rcic: 'RCIC withdraws from representation' };
const NE_TEXT = {
  scope: 'the matter you asked about is outside the services we provide',
  conflict: 'acting for you would create a conflict of interest, which the Code of Professional Conduct does not allow us to accept',
  capacity: 'we are not able to give your matter the time and attention it needs within the time limits that apply',
  not_proceeding: 'you told us that you do not wish to proceed with our services',
};
function ackSig(d, title, n) {
  return `<div class="sigpage">${H(n, 'Signature and acknowledgement')}
  <div class="sigs"><div class="sig"><div class="gi-sig" data-sig="rcic"></div><b>${e(d.rcic_name)}</b><br>Regulated Canadian Immigration Consultant · College ID ${e(d.rcic_id)}<br>Date: <span data-sig-date="rcic">________________</span></div></div>
  <p style="margin-top:18px">Acknowledgement: I confirm that I received and read this ${e(title.toLowerCase())}. Signing confirms receipt only; it does not mean I agree with its contents.</p>
  <div class="sigs"><div class="sig"><div class="gi-sig" data-sig="client"></div><b>${e(d.client_name)}</b><br>Client<br>Date: <span data-sig-date="client">________________</span></div>
    ${coClients(d).map((c, i) => `<div class="sig"><div class="gi-sig" data-sig="client-${i + 2}"></div><b>${e(c.name)}</b><br>Client<br>Date: <span data-sig-date="client-${i + 2}">________________</span></div>`).join('')}</div></div>`;
}
const ref = (d) => d.parent_number ? `${e(d.parent_number)}${d.parent_date ? `, dated ${longDate(d.parent_date)}` : ''}` : todo('number and date of the agreement');
const findHelp = `<p>To find another licensed representative, use the College's public register (${CICC.web}) for Regulated Canadian Immigration Consultants, or contact a lawyer or, in Quebec, a notary who is a member of a provincial or territorial law society or the Chambre des notaires du Québec.</p>`;

function amendment(d) {
  d = { ...d, number_label: 'Amendment no.' };
  const T = isJoint(d) ? 'Amendment to Joint Retainer Agreement' : 'Amendment to Retainer Agreement';
  return `${STYLE}<div class="gi-agr">${letterhead(d, T.toUpperCase(), 'Written amendment signed by all parties')}
  <p class="intro">This Amendment changes the Retainer Agreement no. ${ref(d)} (the “Agreement”) between the RCIC and the Client${isJoint(d) ? 's' : ''} named above. Changes to a retainer agreement are valid only when made in writing and signed by the Client${isJoint(d) ? 's' : ''} and the RCIC.</p>
  ${H(1, 'Reason for the amendment')}${lines(d.reason).length ? para(d.reason) : `<p>${todo('why the agreement is being changed')}</p>`}
  ${H(2, 'What changes')}${bullets(d.changes, `<p>${todo('each change, one per line (scope, fees, timelines…)')}</p>`)}
  ${lines(d.fee_change).length ? `${H(3, 'Fees')}${bullets(d.fee_change)}<p>Unless stated above, the fees, billing method and payment terms of the Agreement do not change.</p>` : `${H(3, 'Fees')}<p>This Amendment does not change the fees, billing method or payment terms of the Agreement.</p>`}
  ${H(4, 'Effective date')}<p>This Amendment takes effect on ${longDate(d.effective_date)}.</p>
  ${H(5, 'Everything else stays the same')}<p>All other terms of the Agreement remain in full force. If this Amendment and the Agreement conflict, this Amendment applies. The Client may seek independent advice before signing and receives a copy of the signed Amendment by email.</p>
  ${iniBox(d)}${signatures(d, T, 6)}${closing(d)}${runningFooter(d, T)}</div>`;
}

function nonEngagement(d) {
  d = { ...d, number_label: 'Letter no.' };
  const T = 'Non-Engagement Letter';
  const why = d.reason_kind === 'other' ? e(d.reason_note) || todo('reason') : NE_TEXT[d.reason_kind] || NE_TEXT.scope;
  return `${STYLE}<div class="gi-agr">${letterhead(d, 'NON-ENGAGEMENT LETTER', 'We are not acting for you')}
  <p>Dear ${e(String(d.client_name || '').split(' ')[0] || 'Client')},</p>
  <p>Thank you for contacting ${e(d.business_name)} on ${longDate(d.contact_date)} about ${lines(d.matter).length ? e(d.matter) : todo('the matter they asked about')}. This letter confirms in writing that <b>we will not be representing you</b> in this matter, because ${why}.</p>
  ${H(1, 'What this means for you')}
  <ul><li>We have not been retained by you. There is no retainer agreement between us for this matter.</li>
    <li>We have not filed, and will not file, any application, form, submission or appeal for you, and we will not contact any government authority on your behalf.</li>
    <li>${d.advice_given ? 'Any general information shared during our discussion was preliminary, based only on what you told us at the time, and is not an opinion you should rely on.' : 'We have not given you an opinion on the merits of your matter, and nothing we discussed should be taken as one.'}</li>
    <li>Not taking your matter is not an opinion that you have a weak case.</li></ul>
  ${H(2, 'Time limits')}
  <p><b>Immigration, refugee and citizenship matters often have strict deadlines, and missing one can end your options.</b> Please act promptly.</p>
  ${lines(d.deadlines).length ? `<div class="callout"><b>Deadlines we are aware of:</b>${bullets(d.deadlines)}</div>` : ''}
  ${findHelp}
  ${H(3, 'Your documents and fees')}${para(d.documents || 'No original documents were received from you.')}${para(d.fees_note || 'No fees are owing.')}
  ${H(4, 'Confidentiality')}<p>Everything you told us remains confidential under the Code of Professional Conduct, even though we are not acting for you.</p>
  <p>Yours truly,</p>
  ${ackSig(d, T, 5)}${closing(d)}${runningFooter(d, T)}</div>`;
}

function termination(d) {
  d = { ...d, number_label: 'Letter no.' };
  const kind = d.close_kind || 'completed';
  const [T, sub] = { completed: ['File Closing Letter', 'Completion of services'], client: ['Termination of Services', 'At the Client’s request'], rcic: ['Withdrawal of Representation', 'Written notice under the Code of Professional Conduct'] }[kind];
  const first = e(String(d.client_name || '').split(' ')[0] || 'Client');
  return `${STYLE}<div class="gi-agr">${letterhead(d, T.toUpperCase(), sub)}
  <p>Dear ${first},</p>
  <p>${kind === 'completed' ? `The services under Retainer Agreement no. ${ref(d)} are complete, and we are closing your file effective ${longDate(d.effective_date)}.`
    : kind === 'client' ? `As you instructed, our services under Retainer Agreement no. ${ref(d)} end effective ${longDate(d.effective_date)}. This letter confirms the end of our services in writing.`
    : `This letter gives you written notice that we are withdrawing from representing you under Retainer Agreement no. ${ref(d)}, effective ${longDate(d.effective_date)}.`}</p>
  ${kind === 'rcic' ? `${H(1, 'Reason')}${lines(d.reason).length ? para(d.reason) : `<p>${todo('the reason for withdrawing')}</p>`}<p>We are giving you reasonable notice so that you can arrange other representation, and we will not withdraw in a way that harms your matter.</p>`
    : kind === 'client' && lines(d.reason).length ? `${H(1, 'Your instructions')}${para(d.reason)}` : ''}
  ${H(2, 'Status of your file')}${lines(d.file_status).length ? bullets(d.file_status) : `<p>${todo('what was done and where the application stands')}</p>`}
  ${H(3, 'Deadlines and next steps')}
  ${lines(d.deadlines).length ? `<div class="callout"><b>Important deadlines:</b>${bullets(d.deadlines)}</div>` : `<p>${kind === 'completed' ? 'There are no outstanding deadlines on this file that we are aware of.' : todo('upcoming deadlines (or state there are none)')}</p>`}
  ${lines(d.next_steps).length ? bullets(d.next_steps) : ''}
  ${kind !== 'completed' ? `<p><b>From the effective date you are responsible for your matter</b>, including meeting every deadline, unless you appoint a new representative.</p>${findHelp}` : '<p>If you need help in the future, for example to renew a status document, please contact us. A new agreement will be needed for any new service.</p>'}
  ${H(4, 'Government authorities')}<p>${d.notify_ircc ? `We will notify ${e(d.authority || 'Immigration, Refugees and Citizenship Canada (IRCC)')} that we no longer represent you, so that correspondence goes directly to you${kind === 'completed' ? ' from now on' : ' or your new representative'}.` : 'We do not need to notify any authority, because no representation is on file with one.'}</p>
  ${H(5, 'Your documents and file')}${para(d.documents || 'All original documents you gave us are returned with this letter, or are available for you to collect.')}
  <p>${kind === 'completed' ? '' : 'If you appoint a new representative, we will provide your file to them promptly when you authorize us in writing. '}As required, we keep a copy of your file confidentially for ${e(d.retention_years || 6)} years, then destroy it securely.</p>
  ${H(6, 'Fees and money held in trust')}${lines(d.final_account).length ? bullets(d.final_account) : `<p>${todo('final account: fees earned, final invoice, refund of any unearned fees')}</p>`}
  ${Number(d.trust_refund) > 0 ? `<p>We will refund <b>${money(d.trust_refund)}</b> held in trust for you within ${e(d.refund_days || 30)} days, with a final statement of account.</p>` : '<p>We hold no money in trust for you.</p>'}
  <p>Our duty of confidentiality to you continues after this file is closed.</p>
  <p>Yours truly,</p>
  ${ackSig(d, T, 7)}${closing(d)}${runningFooter(d, T)}</div>`;
}


// ── More agreement types (Practice Operating System, section 3) ──
// limited_scope (LS), doc_review (DR), payer (PA), conflict (CC), monitoring (MP), consent_share (CS).
// Other signers (the payer, the sponsor, other parties) are stored in data.co_clients so each signs with their own link.
export const EXTRA_TYPES = ['limited_scope', 'doc_review', 'payer', 'conflict', 'monitoring', 'consent_share'];
const others = (d) => coClients(d);
const solo = (d) => ({ ...d, co_clients: [] });   // letterhead shows only the client; other parties get their own box
function otherBox(d, label) {
  if (!others(d).length) return '';
  return `<div class="payer" data-sec="parties"><span class="lbl">${e(label)}</span>${others(d).map((c) => `<span class="nm">${e(c.name)}</span>${c.relationship ? `${e(c.relationship)}<br>` : ''}${[c.address, [c.phone, c.email].filter(Boolean).join(' · ')].filter((x) => String(x || '').trim()).map(e).join('<br>')}`).join('<div style="height:8px"></div>')}</div>`;
}
function sigBlock(d, title, n, otherLabel = 'Party') {
  return `<div class="sigpage">${H(n, 'Signatures')}
  <p>Each person below has read this ${e(title)} and signs it personally on the date written beside their name. Where the parties are not together, signatures are given electronically, a method everyone agrees to.</p>
  <div class="sigs"><div class="sig"><div class="gi-sig" data-sig="client"></div><b>${e(d.client_name)}</b><br>Client<br>Date: <span data-sig-date="client">________________</span></div>
    ${others(d).map((c, i) => `<div class="sig"><div class="gi-sig" data-sig="client-${i + 2}"></div><b>${e(c.name)}</b><br>${e(c.relationship || otherLabel)}<br>Date: <span data-sig-date="client-${i + 2}">________________</span></div>`).join('')}
    <div class="sig"><div class="gi-sig" data-sig="rcic"></div><b>${e(d.rcic_name)}</b><br>Regulated Canadian Immigration Consultant · College ID ${e(d.rcic_id)}<br>Date: <span data-sig-date="rcic">________________</span></div></div>
  <p class="note" style="margin-top:14px">Electronic signatures are legally recognized under PIPEDA, Alberta's Electronic Transactions Act and CICC By-law 2021-2, s.1.1(aa). The signed document is fingerprinted (SHA-256) so any later change can be detected.</p></div>`;
}
function taskFees(d, what = 'Task') {
  if (isProBono(d)) return `<p>These services are provided <b>pro bono</b>${pbWhy(d) ? ', ' + pbWhy(d) : ''}. <b>No professional fees</b> are charged, and this does not lower the standard of care, confidentiality or any other duty the RCIC owes the Client.</p>`;
  const rate = Number(d.gst_rate || 0), tax = (v) => Math.round(Number(v || 0) * rate) / 100;
  const ms = (d.milestones || []).filter((m) => m.name), tot = ms.reduce((s, m) => s + Number(m.fee || 0), 0);
  return `<table><thead><tr><th>#</th><th>${e(what)}</th><th>What is included</th><th class="r">Professional fee</th><th class="r">${TX(d)}</th></tr></thead>
    <tbody>${ms.map((m, i) => `<tr><td>${i + 1}</td><td>${e(m.name)}</td><td>${e(m.included)}</td><td class="r">${money(m.fee)}</td><td class="r">${rate ? money(tax(m.fee)) : 'N/A'}</td></tr>`).join('') || `<tr><td colspan="5">${todo('each task and its fee')}</td></tr>`}</tbody>
    <tfoot><tr><th colspan="3">Total</th><th class="r">${money(tot)}</th><th class="r">${rate ? money(tax(tot)) : 'N/A'}</th></tr><tr><th colspan="4">Total including ${TX(d)}</th><th class="r">${money(tot + tax(tot))}</th></tr></tfoot></table>
    <p>The fee for each task is earned when that task is completed and invoiced then. Invoices are payable within ${e(d.payment_days || 14)} days by: ${e(d.payment_methods || 'Interac e-Transfer')}. All amounts are in Canadian dollars. Fees are not contingent on the outcome of any application. Disbursements (for example courier or translation) are charged at cost with receipts, only with the Client's approval. Government fees are paid by the Client directly to the government.</p>${payerClause(d)}`;
}
const commonTail = (d, n) => `${H(n, 'Confidentiality')}<p>The RCIC keeps confidential all information about the Client, as required by the Code of Professional Conduct, PIPEDA and Alberta's Personal Information Protection Act, unless the Client authorizes disclosure in writing or the law requires it. Files are stored in an encrypted, access-controlled system hosted in Canada.</p>
  ${H(n + 1, 'Regulator, complaints and governing law')}${regulator}<p>Concerns should first be raised in writing with the RCIC, who will respond within ${e(d.dispute_days || 30)} business days. Complaints may be made to the College: ${CICC.complaints}. This document is governed by the laws of the Province of ${e(d.province)} and the federal laws of Canada applicable therein.</p>`;

function limitedScope(d) {
  const T = 'Limited-Scope Retainer Agreement';
  return `${STYLE}<div class="gi-agr">${letterhead(solo(d), T.toUpperCase(), 'Named services only')}${otherBox(d, 'Also a client under this agreement')}
  <div class="glance" data-sec="glance"><h3>Key terms at a glance</h3><dl>${glanceRow('Services', (d.milestones || []).filter((m) => m.name).map((m) => e(m.name)).join('; ') || todo('the named tasks'))}${glanceRow('Ends', d.end_date ? longDate(d.end_date) : e(d.end_trigger || 'when the named tasks are completed'))}${hasPayer(d) ? glanceRow('Fees paid by', payerWho(d)) : ''}</dl></div>
  <p class="intro">This Agreement is for the specific services named below only. It is made under the College of Immigration and Citizenship Consultants Act, the Code of Professional Conduct and the Retainer Agreement Regulation.</p>
  ${H(1, 'Services provided (and nothing else)')}<p>The RCIC will provide only these services${d.program ? `, relating to <b>${e(d.program)}</b>` : ''}:</p><ul>${(d.milestones || []).filter((m) => m.name).map((m) => `<li><b>${e(m.name)}</b>${m.included ? ` — ${e(m.included)}` : ''}</li>`).join('') || `<li>${todo('each named task')}</li>`}</ul>
  ${relationshipClause(d)}
  ${H(2, 'Services not included')}<p>Everything not listed in section 1 is excluded, including${lines(d.excluded).length ? ':' : ' preparing or submitting any application, responding to further IRCC requests, and appeals or judicial review.'}</p>${bullets(d.excluded)}
  <p>If the Client wants more help, a signed addendum or a new agreement is needed before that work starts.</p>
  ${H(3, 'Representation and correspondence')}<p>${d.needs_5476 === false ? 'The RCIC will not communicate with IRCC on the Client\'s behalf, so no Use of a Representative form (IMM 5476) is needed.' : 'Where a named service requires the RCIC to communicate with Immigration, Refugees and Citizenship Canada (IRCC) for the Client, the Client will sign a Use of a Representative form (IMM 5476) in ink. The RCIC acts only for the named services and will withdraw it (Section D) when they end.'}</p>
  <p class="callout"><b>Forward all correspondence.</b> The Client will forward every letter, email or message from IRCC or any other authority to the RCIC within ${e(d.forward_days || 2)} business days of receiving it. Unless a matter is within the named services, the RCIC is not monitoring the file or its deadlines; deadlines in other correspondence remain the Client's responsibility.</p>
  ${H(4, 'Fees')}${taskFees(d)}
  ${H(5, 'End of this agreement')}<p>This Agreement ends ${d.end_date ? `on ${longDate(d.end_date)}` : e(d.end_trigger || 'when the named services are completed')}, or earlier if either party ends it in writing. The Client then pays only for completed services; any money paid for services not completed is refunded${hasPayer(d) && d.payer_refund_to !== 'client' ? ' to the Payer' : ''}. The RCIC will confirm the end of services in writing.</p>
  ${commonTail(d, 6)}${iniBox(solo(d))}${sigBlock(d, T, 8, 'Client')}${closing(d)}${runningFooter(d, T)}</div>`;
}

function docReview(d) {
  const T = 'Document Review Agreement';
  return `${STYLE}<div class="gi-agr">${letterhead(solo(d), T.toUpperCase(), 'Review of documents prepared by the Client or another person')}
  <p class="intro">The Client (or another person) prepared an application or documents. The RCIC will review only what is provided and give the Client written comments. The RCIC does not prepare, sign or submit the application and is not the Client's representative before any authority under this Agreement.</p>
  ${H(1, 'Documents reviewed')}<p>Prepared by: <b>${e(d.prepared_by || 'the Client')}</b>${d.program ? `, for <b>${e(d.program)}</b>` : ''}. The RCIC will review only these documents:</p>${bullets(d.documents_list, `<p>${todo('list of documents to be reviewed')}</p>`)}
  ${H(2, 'What the Client receives')}<p>${e(d.deliverable || 'A written list of errors, omissions, inconsistencies and risks found in the documents, with suggested corrections')}, within ${e(d.review_days || 5)} business days of receiving all the documents.</p>
  ${H(3, 'Limits of the review')}<ul><li>The review is based only on the documents and information provided. The RCIC is not responsible for facts that were not disclosed, documents not provided, or changes made after the review.</li>
    <li>The Client decides whether to make the suggested corrections and submits the application personally. The Client remains responsible for the truth and completeness of everything submitted.</li>
    <li>No Use of a Representative form (IMM 5476) is filed, and the RCIC will not monitor the application, its deadlines or IRCC correspondence.</li>
    <li>The RCIC gives no guarantee of any outcome; decisions are made by government authorities.</li></ul>
  ${H(4, 'Fees')}${taskFees(d, 'Review')}
  ${commonTail(d, 5)}${iniBox(solo(d))}${sigBlock(d, T, 7)}${closing(d)}${runningFooter(d, T)}</div>`;
}

function payerAgreement(d) {
  const T = 'Third-Party Payer Agreement';
  const p = others(d)[0] || {};
  return `${STYLE}<div class="gi-agr">${letterhead(solo(d), T.toUpperCase(), 'Someone other than the Client pays the fees')}${otherBox(d, 'Payer — pays on the Client’s behalf (not a client)')}
  <p class="intro">${e(p.name || 'The Payer')} (the “Payer”) has offered to pay fees for services the RCIC provides to ${e(d.client_name)} (the “Client”)${d.agreement_ref ? ` under agreement no. ${e(d.agreement_ref)}` : ''}. The Client and the Payer both agree to the following.</p>
  ${H(1, 'The Payer is not a client')}<ul><li>The RCIC's duties — loyalty, confidentiality and acting on instructions — are owed <b>only to the Client</b>.</li>
    <li>The Payer cannot give instructions on the file, cannot change the scope of the services and has no access to the Client's file or documents.</li>
    <li>Paying the fees does not entitle the Payer to any information about the application or its outcome.</li></ul>
  ${H(2, 'Information the Payer receives')}<p>The Payer receives only: invoices, receipts, amounts owing and a general “in progress” or “completed” status. ${d.consent_more ? `In addition, with the Client's written consent: ${e(d.consent_more)}.` : 'Anything more requires the Client\'s separate written consent (a Consent to Share Information), which the Client may withdraw at any time.'} Sensitive information (for example detention, military history, health, criminal matters or IRCC notes) is never shared with the Payer.</p>
  ${H(3, 'Payment and refunds')}<p>The Payer will pay ${d.payer_amount ? `<b>${money(d.payer_amount)}</b>` : 'the invoices issued under the Client\'s agreement'} within ${e(d.payment_days || 14)} days of each invoice, by ${e(d.payment_methods || 'Interac e-Transfer')}. Money paid before the work is done is held in the RCIC's client (trust) account until earned. Any refund of unearned money will be paid to <b>${d.payer_refund_to === 'client' ? 'the Client' : 'the Payer'}</b>. The Client remains responsible for any fees the Payer does not pay.</p>
  ${H(4, 'If interests conflict')}<p>If the Payer's wishes and the Client's interests come into conflict, the RCIC will follow the Client's instructions and may stop accepting payment from the Payer, or stop acting, as the Code of Professional Conduct requires. The Payer may stop paying at any time by written notice; fees already earned remain payable.</p>
  ${commonTail(d, 5)}${sigBlock(d, T, 7, 'Payer')}${closing(d)}${runningFooter(d, T)}</div>`;
}

function conflictConsent(d) {
  const sep = d.conflict_kind === 'separate';
  const T = sep ? 'Separate Representation and Conflict Statement' : 'Conflict of Interest Disclosure and Consent';
  return `${STYLE}<div class="gi-agr">${letterhead(solo(d), T.toUpperCase(), 'Code of Professional Conduct — informed written consent')}${otherBox(d, sep ? 'Other party (separate retainer)' : 'Other person(s) affected')}
  ${H(1, 'The situation')}${lines(d.conflict_desc).length ? para(d.conflict_desc) : `<p>${todo('plain description of the possible conflict')}</p>`}
  ${sep ? `${H(2, 'Two files, two retainers')}<p>The RCIC acts for ${e(d.client_name)} and for ${others(d).map((c) => e(c.name)).join(' and ') || todo('the other party')} under <b>separate retainer agreements</b>, with separate files and separate scopes, because their interests in this matter may differ (for example a sponsor and the person sponsored).</p>
    <ul><li>Information each person gives the RCIC is kept confidential from the other${lines(d.shared_info).length ? ', except:' : ' unless that person consents in writing.'}</li>${bullets(d.shared_info)}
    <li>The RCIC will not advise one person against the other's interests.</li></ul>`
  : `${H(2, 'Why the RCIC can still act')}${lines(d.manage).length ? bullets(d.manage) : '<p>The RCIC believes it is reasonable to act because the parties\' interests are aligned on the matter and the safeguards below are in place.</p>'}`}
  ${H(3, 'What each person agrees to')}<ul><li>Each person has had the conflict explained in plain language and had the chance to ask questions.</li>
    <li>Each person may get <b>independent advice</b> (another licensed representative or a lawyer) before signing.</li>
    <li>If the conflict becomes serious — for example a separation, a dispute about the application, or one person asking the RCIC to act against the other — the RCIC will tell everyone and may have to stop acting for one or all of them.</li>
    <li>Each person may withdraw this consent in writing at any time.</li></ul>
  ${commonTail(d, 4)}${sigBlock(d, T, 6, 'Consents')}${closing(d)}${runningFooter(d, T)}</div>`;
}

function monitoring(d) {
  const T = 'Ongoing Monitoring Plan';
  const rate = Number(d.gst_rate || 0), fee = Number(d.monthly_fee || 0), tax = Math.round(fee * rate) / 100;
  return `${STYLE}<div class="gi-agr">${letterhead(solo(d), T.toUpperCase(), 'Monthly monitoring of an application or file')}
  <div class="glance" data-sec="glance"><h3>Key terms at a glance</h3><dl>${glanceRow('Starts', longDate(d.start_date))}${glanceRow('Monthly fee', isProBono(d) ? 'No fee — pro bono' : `${money(fee)} + ${rate ? `${TX(d)} ${money(tax)}` : 'no GST/HST'} = <b>${money(fee + tax)}</b>`)}${glanceRow('Cancellation', `${e(d.cancel_days || 30)} days' written notice`)}${hasPayer(d) ? glanceRow('Fees paid by', payerWho(d)) : ''}</dl></div>
  ${H(1, 'What is monitored')}${bullets(d.monitored, `<p>${todo('each application or file monitored, with its number')}</p>`)}
  ${H(2, 'What the RCIC does each month')}${bullets(d.monitor_tasks || 'Check the application status in the IRCC account or with IRCC\nReport the status to the Client in writing\nTell the Client about any request or deadline found, within 2 business days')}
  ${H(3, 'Response times')}<p>The RCIC reports at least ${e(d.report_frequency || 'once a month')} and responds to the Client's questions within ${e(d.response_time || '2 business days')}.</p>
  ${H(4, 'Not included')}${bullets(d.excluded || 'Responding to IRCC requests, procedural fairness letters or refusals\nPreparing or submitting any application\nAppeals and judicial review')}<p>Any of these needs a signed addendum or a new agreement before the work starts.</p>
  ${H(5, 'Fees and cancellation')}${isProBono(d) ? taskFees(d) : `<p>The monthly fee is earned at the end of each month of monitoring and invoiced then. Invoices are payable within ${e(d.payment_days || 14)} days. Fees are not contingent on any outcome.</p>${payerClause(d)}`}
  <p>Either party may cancel with ${e(d.cancel_days || 30)} days' written notice. The Client pays only for months (or part months) of monitoring provided.</p>
  ${commonTail(d, 6)}${iniBox(solo(d))}${sigBlock(d, T, 8)}${closing(d)}${runningFooter(d, T)}</div>`;
}

function consentShare(d) {
  const T = 'Consent to Share Information';
  return `${STYLE}<div class="gi-agr">${letterhead(solo(d), T.toUpperCase(), 'Authorization by the Client')}
  <p class="intro">I, ${e(d.client_name)}, authorize ${e(d.business_name)} and ${e(d.rcic_name)} (RCIC, College ID ${e(d.rcic_id)}) to share information about my immigration matter with the person named below, only as set out here.</p>
  ${H(1, 'Person who may receive information')}<p><b>${e(d.share_name) || todo('name')}</b>${d.share_relationship ? ` — ${e(d.share_relationship)}` : ''}${d.share_contact ? `<br>${e(d.share_contact)}` : ''}</p>
  <p>This person is not my representative and cannot give instructions on my file.</p>
  ${H(2, 'Information that may be shared')}${bullets(d.share_what, `<p>${todo('exactly what may be shared')}</p>`)}
  ${H(3, 'Information that will NOT be shared')}${bullets(d.share_not || 'GCMS notes, IRCC letters and decisions, unless listed above\nHealth, criminal, detention, military or security information\nIdentity documents and copies of forms')}
  ${H(4, 'Duration and withdrawal')}<p>This consent is valid ${d.share_until ? `until ${longDate(d.share_until)}` : 'until the end of the services'}, unless I withdraw it earlier. I may withdraw it at any time by telling the RCIC in writing; withdrawal does not affect information already shared.</p>
  ${H(5, 'How it is shared')}<p>${e(d.share_how || 'By email or telephone. Documents are shared only through a secure link, never as email attachments.')}</p>
  ${sigBlock(d, T, 6, 'Client')}${closing(d)}${runningFooter(d, T)}</div>`;
}

export function extraDefaults(type, base, { caseRow = null, parent = null, pkg = null } = {}) {
  const common = { program: caseRow?.application_type || pkg?.program || '', payment_days: 14, payment_methods: `Interac e-Transfer to ${base.pay_email || 'payments@gracefulimmigration.ca'}, or by phone`, dispute_days: 30,
    milestones: [], excluded: '', agreement_ref: parent?.number || '' };
  if (type === 'limited_scope') return { ...base, ...common, milestones: [{ name: 'Application status check and report', included: 'Check the status with IRCC and report in writing', fee: 0 }],
    end_trigger: 'when the named services are completed', end_date: '', forward_days: 2, needs_5476: true,
    excluded: 'Preparing or submitting any application\nResponding to procedural fairness letters or further IRCC requests\nAppeals and judicial review (lawyers only)' };
  if (type === 'doc_review') return { ...base, ...common, milestones: [{ name: 'Review of the application package', included: 'Written list of errors, omissions and risks with suggested corrections', fee: 0 }],
    prepared_by: 'the Client', documents_list: '', deliverable: '', review_days: 5 };
  if (type === 'payer') return { ...base, ...common, payer_refund_to: 'payer', payer_amount: '', consent_more: '' };
  if (type === 'conflict') return { ...base, conflict_kind: 'general', conflict_desc: '', manage: '', shared_info: '' };
  if (type === 'monitoring') return { ...base, ...common, start_date: base.agreement_date, monthly_fee: 0, cancel_days: 30, monitored: '', report_frequency: 'once a month', response_time: '2 business days',
    monitor_tasks: 'Check the application status in the IRCC account or with IRCC\nReport the status to the Client in writing\nTell the Client about any request or deadline found, within 2 business days',
    excluded: 'Responding to IRCC requests, procedural fairness letters or refusals\nPreparing or submitting any application\nAppeals and judicial review' };
  if (type === 'consent_share') return { ...base, share_name: '', share_relationship: '', share_contact: '', share_what: 'Invoices, receipts and amounts owing\nA general status: “in progress” or “completed”',
    share_not: '', share_until: '', share_how: '' };
  return base;
}
export const EXTRA_TITLES = {
  limited_scope: ['LIMITED-SCOPE RETAINER AGREEMENT', 'Named services only'], doc_review: ['DOCUMENT REVIEW AGREEMENT', 'Review of documents prepared by the Client or another person'],
  payer: ['THIRD-PARTY PAYER AGREEMENT', 'Someone other than the Client pays the fees'], monitoring: ['ONGOING MONITORING PLAN', 'Monthly monitoring of an application or file'],
  consent_share: ['CONSENT TO SHARE INFORMATION', 'Authorization by the Client'],
};
function extraMissing(type, d) {
  const miss = [];
  const tasks = (d.milestones || []).filter((m) => m.name);
  if (['limited_scope', 'doc_review'].includes(type)) {
    if (!tasks.length) miss.push(type === 'doc_review' ? 'What is reviewed (at least one line)' : 'At least one named service');
    if (!isProBono(d) && !tasks.some((m) => Number(m.fee) > 0)) miss.push('A fee for at least one service');
  }
  if (type === 'doc_review' && !lines(d.documents_list).length) miss.push('List of documents reviewed');
  if (type === 'payer' && !others(d).length) miss.push('The payer (add them in Parties & date, at the bottom)');
  if (type === 'conflict') { if (!lines(d.conflict_desc).length) miss.push('Description of the conflict'); if (!others(d).length) miss.push('The other person(s) who consent'); }
  if (type === 'monitoring') { if (!lines(d.monitored).length) miss.push('What is monitored'); if (!isProBono(d) && !(Number(d.monthly_fee) > 0)) miss.push('Monthly fee'); }
  if (type === 'consent_share') { if (!String(d.share_name || '').trim()) miss.push('Person who may receive information'); if (!lines(d.share_what).length) miss.push('What may be shared'); }
  return miss;
}

export function render(type, d) { return ({ consultation, retainer, amendment, non_engagement: nonEngagement, termination, limited_scope: limitedScope, doc_review: docReview,
  payer: payerAgreement, conflict: conflictConsent, monitoring, consent_share: consentShare }[type] || retainer)(d); }
export function defaultTitles(type, d) {
  const j = isJoint(d);
  if (type === 'amendment') return [j ? 'AMENDMENT TO JOINT RETAINER AGREEMENT' : 'AMENDMENT TO RETAINER AGREEMENT', 'Written amendment signed by all parties'];
  if (type === 'non_engagement') return ['NON-ENGAGEMENT LETTER', 'We are not acting for you'];
  if (type === 'conflict') return d.conflict_kind === 'separate' ? ['SEPARATE REPRESENTATION AND CONFLICT STATEMENT', 'Code of Professional Conduct — informed written consent'] : ['CONFLICT OF INTEREST DISCLOSURE AND CONSENT', 'Code of Professional Conduct — informed written consent'];
  if (EXTRA_TITLES[type]) return EXTRA_TITLES[type];
  if (type === 'termination') return ({ completed: ['FILE CLOSING LETTER', 'Completion of services'], client: ['TERMINATION OF SERVICES', 'At the Client’s request'], rcic: ['WITHDRAWAL OF REPRESENTATION', 'Written notice under the Code of Professional Conduct'] })[d.close_kind || 'completed'];
  return type === 'consultation'
    ? [j ? 'JOINT INITIAL CONSULTATION AGREEMENT' : 'INITIAL CONSULTATION AGREEMENT', 'Retainer Agreement Regulation, section 4.1']
    : [j ? 'JOINT RETAINER AGREEMENT' : 'RETAINER AGREEMENT', 'Service Agreement for Immigration and Citizenship Services'];
}

export function requiredMissing(type, d) {
  const need = [['client_name', 'Client name'], ['client_address', 'Client address'], ['client_phone', 'Client phone'], ['rcic_name', 'RCIC name'],
    ['rcic_id', 'College ID'], ['business_address', 'Business address'], ['business_phone', 'Business phone']];
  const free = isProBono(d);
  if (type === 'amendment') need.push(['parent_number', 'Agreement being amended'], ['reason', 'Reason for the amendment'], ['changes', 'What changes'], ['effective_date', 'Effective date']);
  else if (type === 'non_engagement') { need.splice(1, 1); need.push(['matter', 'What the person asked about'], ['contact_date', 'Date they contacted you']); if (d.reason_kind === 'other') need.push(['reason_note', 'Reason']); }
  else if (type === 'termination') { need.push(['parent_number', 'Agreement'], ['effective_date', 'Effective date'], ['file_status', 'Status of the file'], ['final_account', 'Final account']); if (d.close_kind === 'rcic') need.push(['reason', 'Reason for withdrawing']); if (d.close_kind !== 'completed') need.push(['deadlines', 'Upcoming deadlines (or “None”)']); }
  else if (type === 'consultation') need.push(['purpose', 'Purpose of consultation'], ...(free ? [] : [['fee', 'Consultation fee']]));
  else if (type === 'retainer') need.push(['program', 'Category and program'], ['scope', 'Scope of services'], ['preliminary_advice', 'Summary of preliminary advice']);
  const miss = need.filter(([k]) => !String(d[k] ?? '').trim()).map(([, l]) => l);
  (d.co_clients || []).forEach((c, i) => {
    if (!String(c.name || '').trim()) miss.push(`Name of additional client ${i + 2}`);
    else if (!String(c.phone || '').trim()) miss.push(`Phone number for ${c.name}`);
  });
  if (d.payer_other && !isProBono(d) && ['consultation', 'retainer'].includes(type)) {
    if (!String(d.payer_name || '').trim()) miss.push('Fee payer name');
    else if (!String(d.payer_email || '').trim() && !String(d.payer_address || '').trim()) miss.push(`Email or address for ${d.payer_name} (fee payer)`);
  }
  if (free && ['family', 'friend'].includes(d.pro_bono_reason) && !String(d.relationship || '').trim()) miss.push('Relationship to the RCIC');
  if (free && d.pro_bono_reason === 'other' && !String(d.pro_bono_note || '').trim()) miss.push('Reason for pro bono');
  if (EXTRA_TYPES.includes(type)) miss.push(...extraMissing(type, d));
  if (!['consultation', 'retainer'].includes(type)) return miss;
  if (type === 'retainer' && free) { if (!String(d.comm_methods || '').trim()) miss.push('Preferred method of correspondence'); }
  else if (type === 'retainer') {
    if (['flat', 'flat_dates'].includes(d.billing || 'flat') && !(d.milestones || []).some((m) => m.name && Number(m.fee) > 0)) miss.push('At least one milestone with a fee');
    if (d.billing === 'flat_dates' && (d.milestones || []).some((m) => m.name && !m.due)) miss.push('A due date for every milestone');
    if (d.billing === 'hourly' && !(Number(d.hourly_rate) > 0)) miss.push('Hourly rate');
    if (d.billing === 'daily' && !(Number(d.daily_rate) > 0)) miss.push('Daily rate');
    if (!String(d.comm_methods || '').trim()) miss.push('Preferred method of correspondence');
  }
  return miss;
}

// Fill signature placeholders in frozen HTML for display (signatures are stored separately from the hashed body)
export function withSignatures(html, a) {
  const sig = (s) => !s ? '' : s.startsWith('data:image') ? `<img src="${s}" alt="signature">` : `<span class="typed">${e(s)}</span>`;
  const d = (t) => t ? new Date(t).toLocaleString('en-CA', { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '________________';
  return html
    .replace('<div class="gi-sig" data-sig="client"></div>', `<div class="gi-sig" data-sig="client">${sig(a.client_signature)}</div>`)
    .replace('<div class="gi-sig" data-sig="rcic"></div>', `<div class="gi-sig" data-sig="rcic">${sig(a.rcic_signature)}</div>`)
    .replace('<span data-sig-date="client">________________</span>', `<span data-sig-date="client">${d(a.client_signed_at)}</span>`)
    .replace('<span data-sig-date="rcic">________________</span>', `<span data-sig-date="rcic">${d(a.rcic_signed_at)}</span>`)
    .replace(/<span class="gi-initials">______<\/span>/g, `<span class="gi-initials">${a.client_initials ? e(a.client_initials) : '______'}</span>`)
    .replace(/<div class="gi-sig" data-sig="client-(\d+)"><\/div>/g, (m, n) => `<div class="gi-sig" data-sig="client-${n}">${sig(signer(a, n)?.signature)}</div>`)
    .replace(/<span data-sig-date="client-(\d+)">________________<\/span>/g, (m, n) => `<span data-sig-date="client-${n}">${d(signer(a, n)?.signed_at)}</span>`)
    .replace(/<span class="gi-initials" data-ini="(\d+)">______<\/span>/g, (m, n) => `<span class="gi-initials" data-ini="${n}">${signer(a, n)?.initials ? e(signer(a, n).initials) : '______'}</span>`);
}
const signer = (a, n) => (a.signers || a.agreement_signers || []).find((x) => String(x.position) === String(n));

export function certificate(a, events = []) {
  const f = (t) => t ? new Date(t).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'medium' }) : '—';
  return `<div class="gi-agr" style="margin-top:30px;border:1px solid #E3DCCD;border-radius:8px;padding:16px 18px;font-family:Arial,sans-serif;font-size:12.5px">
    <h2 style="margin-top:0">Signature certificate</h2>
    <table><tr><th>Document</th><td>${e(a.number)} · ${e(a.title)}</td></tr><tr><th>Document fingerprint (SHA-256)</th><td style="word-break:break-all">${e(a.body_sha256 || '—')}</td></tr>
    ${a.sign_method === 'paper' ? `<tr><th>Signing method</th><td>Signed by hand on the printed copy${a.paper_signed_on ? ` on ${e(a.paper_signed_on)}` : ''}; the scanned signed copy is kept on file</td></tr>` : ''}
    <tr><th>RCIC signature</th><td>${e(a.rcic_name || '')} · ${f(a.rcic_signed_at)}</td></tr>
    <tr><th>Client signature</th><td>${e(a.client_name || '—')}${a.client_initials ? ` (initials ${e(a.client_initials)})` : ''} · ${f(a.client_signed_at)}${a.client_ip ? ` · IP ${e(a.client_ip)}` : ''}</td></tr>
    ${[...(a.signers || a.agreement_signers || [])].sort((x, y) => x.position - y.position).map((x) => `<tr><th>Client ${x.position} signature</th><td>${e(x.signed_name || x.name)}${x.initials ? ` (initials ${e(x.initials)})` : ''} · ${f(x.signed_at)}${x.ip ? ` · IP ${e(x.ip)}` : ''}</td></tr>`).join('')}</table>
    ${events.length ? `<table><tr><th>Event</th><th>When</th><th>IP / device</th></tr>${events.map((v) => `<tr><td>${e(v.event)}</td><td>${f(v.created_at)}</td><td style="word-break:break-all">${e([v.ip, (v.user_agent || '').slice(0, 80)].filter(Boolean).join(' · '))}</td></tr>`).join('')}</table>` : ''}
  </div>`;
}


// ── Pathway assessment summary for the client (given with the signed agreement) ──
// d: business details (as in defaults), number, assessment_date, agreement_number, file_number, first_name, last_name, dob, email,
//    facts [[question, answer]], routes [{tier, name, group, blurb, why, risks, next, block}], dates [{t, why}], note, refs [{title, cite}], show_facts, show_blocked
const PA_TIERS = [['rec', 'Recommended options', 'These routes fit your situation best, based on what you told us.', '#0A7A57', '#E6F4EE'],
  ['poss', 'Possible options', 'These may work, but something needs to be confirmed or strengthened first.', '#2A68AE', '#E8F0FA'],
  ['weak', 'Less likely options', 'These are open to you but face real obstacles at this time.', '#935D0F', '#F8EEDB'],
  ['block', 'Not available at this time', 'A legal requirement is not met right now. This can change if your situation changes.', '#A5342C', '#F9E6E4']];
const PSTYLE = `<style>
.gi-agr .who{display:grid;grid-template-columns:repeat(3,1fr);gap:0;border:1px solid #E3DCCD;border-radius:10px;overflow:hidden;margin:0 0 18px;font-family:Arial,Helvetica,sans-serif}
.gi-agr .who div{padding:10px 14px;border-right:1px solid #EFE6D2;border-bottom:1px solid #EFE6D2}.gi-agr .who div:nth-child(3n){border-right:0}
.gi-agr .who span{display:block;font-size:9.5px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:#9A7420;margin-bottom:3px}
.gi-agr .who b{font-family:Georgia,serif;font-size:15px;color:#0B2A5C;word-break:break-word}
.gi-agr .tierh{display:flex;align-items:baseline;gap:10px;margin:20px 0 4px;font-family:Arial,Helvetica,sans-serif;page-break-after:avoid;break-after:avoid}
.gi-agr .tierh b{font-size:13px;letter-spacing:.1em;text-transform:uppercase;color:var(--c)}.gi-agr .tierh i{flex:1;height:1px;background:linear-gradient(90deg,var(--c),transparent);opacity:.5}
.gi-agr .tierp{font-size:12px;color:#6B7385;font-family:Arial,Helvetica,sans-serif;margin:0 0 10px}
.gi-agr .route{border:1px solid #E3DCCD;border-left:5px solid var(--c);border-radius:10px;padding:12px 16px 6px;margin:0 0 12px;background:#fff;page-break-inside:avoid;break-inside:avoid}
.gi-agr .route h4{display:flex;align-items:center;gap:10px;margin:0 0 4px;font-size:16px;color:#0B2A5C}
.gi-agr .route h4 .pill{margin-left:auto;font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--c);background:var(--bg);border-radius:999px;padding:3px 10px;white-space:nowrap}
.gi-agr .route .bl{font-size:13px;color:#3B4456;margin:0 0 8px;text-align:left}
.gi-agr .route .cols{display:grid;grid-template-columns:1fr 1fr;gap:4px 22px;font-size:12.8px}
.gi-agr .route .cols h5{font-family:Arial,Helvetica,sans-serif;font-size:10.5px;letter-spacing:.12em;text-transform:uppercase;color:#9A7420;margin:6px 0 3px}
.gi-agr .route ul{margin:0 0 8px 18px}.gi-agr .route li{margin-bottom:3px}
.gi-agr .route .why-not{background:#FDF3F2;border-radius:6px;padding:7px 10px;color:#7A271A;font-size:12.8px;margin:2px 0 8px}
.gi-agr .facts{display:grid;grid-template-columns:1fr 1fr;gap:0 22px;font-size:12.5px;font-family:Arial,Helvetica,sans-serif;margin:0 0 6px}
.gi-agr .facts div{display:flex;justify-content:space-between;gap:12px;padding:5px 0;border-bottom:1px dotted #E3DCCD}.gi-agr .facts span{color:#6B7385}.gi-agr .facts b{color:#1C2333;text-align:right;font-weight:600}
.gi-agr .msg{border:1px solid #D9C48E;background:linear-gradient(180deg,#FFFBF2,#FFF7E6);border-radius:10px;padding:12px 16px;margin:6px 0 10px;white-space:pre-wrap;font-size:13.6px}
.gi-agr .dates li b{color:#0B2A5C}
@media (max-width:640px){.gi-agr .who{grid-template-columns:1fr 1fr}.gi-agr .route .cols,.gi-agr .facts{grid-template-columns:1fr}}
</style>`;
export function pathwaySummary(d) {
  const full = [d.first_name, d.last_name].filter(Boolean).join(' ');
  const li = (arr) => (arr || []).length ? `<ul>${arr.map((x) => `<li>${e(x)}</li>`).join('')}</ul>` : '';
  const route = (r, [, , , c, bg]) => `<div class="route" style="--c:${c};--bg:${bg}"><h4>${e(r.name)}<span class="pill">${e(r.group || '')}</span></h4>
    <p class="bl">${e(r.blurb)}</p>${r.block ? `<div class="why-not"><b>Why not now:</b> ${e(r.block)}</div>` : ''}
    <div class="cols">${(r.why || []).length && !r.block ? `<div><h5>Why it may suit you</h5>${li(r.why.slice(0, 4))}</div>` : ''}
      ${(r.risks || []).length ? `<div><h5>What to be aware of</h5>${li(r.risks.slice(0, 4))}</div>` : ''}
      ${(r.next || []).length && !r.block ? `<div><h5>Next steps</h5>${li(r.next.slice(0, 4))}</div>` : ''}</div></div>`;
  let n = 0;
  const H2 = (t) => H(++n, t);
  const tiers = PA_TIERS.filter(([k]) => k !== 'block' || d.show_blocked).map((t) => [t, (d.routes || []).filter((r) => r.tier === t[0])]).filter(([, l]) => l.length);
  return `${STYLE}${PSTYLE}<div class="gi-agr">
  <div class="lh"><img src="${LOGO}" alt="Graceful Immigration Consultant Inc.">
    <div class="lh-name"><b>${e(d.business_name)}</b><span>${e(lhv(d, 'tagline'))}</span><small>${e(d.rcic_name)}, ${e(lhv(d, 'rcic_designation'))} · College ID ${e(d.rcic_id)}</small></div>
    <div class="lh-contact">${e(d.business_address)}<br>${e(d.business_phone)}<br>${e(d.business_email)}<br>${e(lhv(d, 'website'))}</div></div>
  <div class="title"><h1>IMMIGRATION PATHWAY ASSESSMENT</h1><div class="kind">Summary of your options</div><div class="orn"><i></i>✦<i></i></div></div>
  <div class="meta"><span>Assessment no. <b>${e(d.number)}</b></span><span>Date <b>${longDate(d.assessment_date)}</b></span>${d.agreement_number ? `<span>Agreement no. <b>${e(d.agreement_number)}</b></span>` : ''}</div>
  <div class="who"><div><span>First name</span><b>${e(d.first_name || '—')}</b></div><div><span>Last name</span><b>${e(d.last_name || '—')}</b></div><div><span>Date of birth</span><b>${d.dob ? longDate(d.dob) : '—'}</b></div>
    <div><span>File number</span><b>${e(d.file_number || '—')}</b></div><div><span>Email</span><b style="font-size:13px">${e(d.email || '—')}</b></div><div><span>Prepared by</span><b style="font-size:13px">${e(d.rcic_name)}</b></div></div>
  <p class="intro">Dear ${e(d.first_name || full || 'Client')}, thank you for your consultation with ${e(String(d.business_name || '').replace(/\.$/, ''))}. This summary sets out the immigration routes we reviewed for you, which ones we recommend, what to be aware of, and the next steps. It is based on the information you gave us${d.agreement_number ? ` under agreement ${e(d.agreement_number)}` : ''} and on the law and policy in force on ${longDate(d.assessment_date)}.</p>
  ${d.note ? `${H2('A message from your consultant')}<div class="msg">${e(d.note)}</div>` : ''}
  ${(d.dates || []).length ? `${H2('Important dates')}<ul class="dates">${d.dates.map((x) => `<li><b>${e(x.t)}.</b> ${e(x.why)}</li>`).join('')}</ul>` : ''}
  ${H2('Your options')}
  ${tiers.map(([t, list]) => `<div class="tierh" style="--c:${t[3]}"><b>${e(t[1])}</b><i></i></div><p class="tierp">${e(t[2])}</p>${list.map((r) => route(r, t)).join('')}`).join('') || '<p>No options were assessed.</p>'}
  ${d.show_facts && (d.facts || []).length ? `${H2('What you told us')}<p class="note" style="margin-bottom:6px">Please tell us right away if anything here is wrong or changes. A change can affect your options.</p>
    <div class="facts">${d.facts.map(([q, a]) => `<div><span>${e(q)}</span><b>${e(a)}</b></div>`).join('')}</div>` : ''}
  ${H2('Please note')}
  <ul><li>This summary is professional advice based on the facts you gave us. It is not a guarantee: Immigration, Refugees and Citizenship Canada (IRCC), the Immigration and Refugee Board and other decision-makers make the final decision.</li>
    <li>Immigration law, policy, fees and processing times change often. We will confirm the requirements again before any application is filed.</li>
    <li>Options marked “not available at this time” may become available if your circumstances change. Please keep us informed.</li>
    <li>Work on an application starts only under a signed Retainer (Service) Agreement.</li></ul>
  ${(d.refs || []).length ? `<p class="note"><b>Laws and policies considered:</b> ${d.refs.map((r) => e(r.title) + (r.cite ? ` (${e(r.cite)})` : '')).join('; ')}.</p>` : ''}
  ${d.show_sign ? `<div class="sigpage">${H2('Acknowledgement')}
    <p>I, ${e(full || 'the Client')}, confirm that I received and read this summary of my immigration options.</p>
    <div class="sigs"><div class="sig"><div class="gi-sig"></div><b>${e(full || 'Client')}</b><br>Client<br>Date: ________________</div>
      <div class="sig"><div class="gi-sig"></div><b>${e(d.rcic_name)}</b><br>Regulated Canadian Immigration Consultant · College ID ${e(d.rcic_id)}<br>Date: ________________</div></div></div>`
    : `<p style="margin-top:18px">If you have any questions about this summary, please reply to our email${d.business_phone ? ` or call us at ${e(d.business_phone)}` : ''}.</p><p>${e(d.rcic_name)}<br>Regulated Canadian Immigration Consultant · College ID ${e(d.rcic_id)}</p>`}
  ${closing(d)}</div>`;
}
