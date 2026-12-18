// Export to Excel: fills the Client Tracker workbook (app/templates/client-tracker.xlsx, made by
// scripts/make_client_tracker.py) with live Practice Hub data, so the owner has a full backup and check sheet.
// The template keeps every colour, drop-down, formula and the Dashboard; this code only adds rows.
// Row 2 of each data sheet is the formula pattern: it is copied for every record, then 200 empty rows for typing.
// Client IDs (C-XXXXXXXX) are the first 8 characters of the Hub's own ID, so a later upload can match rows back.
import { db, state, rpc } from './core.js';
import { placeFromContact, placeFromText, taxPlaces } from './tax.js';
import { hasPayer } from './agreement-templates.js';

const CAP = 5000, SPARE = 200, LASTROW = 5001;
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

let zipP = null;
const loadZip = () => (zipP = zipP || new Promise((res, rej) => {
  if (window.JSZip) return res(window.JSZip);
  const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
  s.onload = () => (window.JSZip ? res(window.JSZip) : rej(new Error('The Excel maker did not load.')));
  s.onerror = () => { zipP = null; rej(new Error('Could not load the Excel maker. Check your connection and try again.')); };
  document.head.appendChild(s);
}));

// ---------- small helpers
const id8 = (u) => String(u || '').replace(/-/g, '').slice(0, 8).toUpperCase();
const CID = (u) => (u ? `C-${id8(u)}` : '');
const D = (v) => (v ? { d: String(v).slice(0, 10) } : null);           // a date cell
const num = (v) => { const n = parseFloat(String(v ?? '').replace(/[,$\s]/g, '')); return Number.isFinite(n) ? n : 0; };
const short = (t, n = 300) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
let PLACES = [];
const rate = (code) => { const p = PLACES.find((x) => x.code === code); return p ? Number(p.rate) / 100 : 0; };
const round2 = (n) => Math.round(n * 100) / 100;

async function all(make, max = 50000) {
  const out = [];
  for (let i = 0; i < max; i += 1000) {
    const { data, error } = await make().range(i, i + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

// ---------- cell writing
const xesc = (s) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const serial = (iso) => { const [y, m, d] = iso.split('-').map(Number); return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000; };
const colNum = (c) => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);

function cellXml(ref, s, v) {
  const st = s ? ` s="${s}"` : '';
  if (v == null || v === '') return `<c r="${ref}"${st}/>`;
  if (typeof v === 'object' && v.d) return /^\d{4}-\d{2}-\d{2}$/.test(v.d) ? `<c r="${ref}"${st}><v>${serial(v.d)}</v></c>` : `<c r="${ref}"${st}/>`;
  if (typeof v === 'number') return Number.isFinite(v) ? `<c r="${ref}"${st}><v>${v}</v></c>` : `<c r="${ref}"${st}/>`;
  return `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${xesc(String(v).slice(0, 4000))}</t></is></c>`;
}

// Moves the row-2 references of a pattern formula to row r ($B2 -> $B7). Absolute rows ($B$2) stay.
const shift = (f, r) => f.replace(/(^|[^A-Za-z0-9_$.])(\$?[A-Z]{1,3})2(?![0-9])/g, `$1$2${r}`);

// Rewrites a data sheet: row 1 (headings) stays, rows from 2 are the records, then spare rows to type in.
function fillSheet(xml, rows) {
  const m = xml.match(/<row r="2"[^>]*>([\s\S]*?)<\/row>/);
  if (!m) throw new Error('The tracker template is damaged (no pattern row).');
  const pat = [...m[1].matchAll(/<c r="([A-Z]+)2"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(([, col, attrs, inner]) => ({
    col, s: (attrs.match(/ s="(\d+)"/) || [])[1], f: ((inner || '').match(/<f>([\s\S]*?)<\/f>/) || [])[1],
  }));
  const total = Math.min(LASTROW, Math.max(rows.length + 1 + SPARE, 2));
  let out = '';
  for (let r = 2; r <= total; r++) {
    const rec = rows[r - 2] || {};
    out += `<row r="${r}">` + pat.map(({ col, s, f }) => (f
      ? `<c r="${col}${r}"${s ? ` s="${s}"` : ''}><f>${shift(f, r)}</f></c>`
      : cellXml(`${col}${r}`, s, rec[col]))).join('') + '</row>';
  }
  const lastCol = pat.length ? pat[pat.length - 1].col : 'A';
  return xml.replace(/<row r="2"[\s\S]*<\/sheetData>/, out + '</sheetData>')
    .replace(/<dimension ref="[^"]*"\/>/, `<dimension ref="A1:${lastCol}${total}"/>`);
}

// Sets single cells (used for the Lists and Start Here sheets).
function setCells(xml, cells) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const sd = doc.getElementsByTagNameNS(NS, 'sheetData')[0];
  for (const [ref, v] of Object.entries(cells)) {
    const [, col, rs] = ref.match(/^([A-Z]+)(\d+)$/), r = +rs;
    let row = [...sd.children].find((x) => +x.getAttribute('r') === r);
    if (!row) {
      row = doc.createElementNS(NS, 'row'); row.setAttribute('r', r);
      sd.insertBefore(row, [...sd.children].find((x) => +x.getAttribute('r') > r) || null);
    }
    let c = [...row.children].find((x) => x.getAttribute('r') === ref);
    const s = c?.getAttribute('s');
    const fresh = new DOMParser().parseFromString(`<x xmlns="${NS}">${cellXml(ref, s, v)}</x>`, 'application/xml').documentElement.firstChild;
    const node = doc.importNode(fresh, true);
    if (c) row.replaceChild(node, c);
    else row.insertBefore(node, [...row.children].find((x) => colNum(x.getAttribute('r').replace(/\d+/g, '')) > colNum(col)) || null);
  }
  return new XMLSerializer().serializeToString(doc);
}

// ---------- mapping Hub words to the workbook's lists
const CASE_STAGE = { open: 'Collecting documents', in_progress: 'Preparing application', submitted: 'Submitted', decision_pending: 'Waiting for decision',
  approved: 'Decision received', refused: 'Decision received', withdrawn: 'Decision received', closed: 'Closed' };
const DECISION = { approved: 'Approved', refused: 'Refused', withdrawn: 'Withdrawn', submitted: 'Pending', decision_pending: 'Pending' };
const METHOD = { etransfer: 'e-Transfer', trust: 'Trust', card: 'Card', cash: 'Cash', cheque: 'Cheque', bank: 'Wire' };
const DL_KIND = { ircc_letter: 'ADR / document request', medical: 'Medical deadline', biometrics: 'Biometrics deadline', passport: 'PPR / passport request',
  status_check: 'Follow up', internal: 'Follow up', agreement_end: 'Other', court: 'Other', imm5744: 'Other', other: 'Other' };
const CLOSED_CASE = new Set(['approved', 'refused', 'withdrawn', 'closed']);

export async function exportTracker(onStep = () => {}) {
  if (state.profile?.role !== 'owner') throw new Error('Only the owner can export the client tracker.');
  onStep('Loading the workbook…');
  const [JSZip, tpl] = await Promise.all([loadZip(), fetch(`/app/templates/client-tracker.xlsx?x=${Date.now()}`).then((r) => {
    if (!r.ok) throw new Error('Could not load the tracker template.'); return r.arrayBuffer();
  })]);

  PLACES = await taxPlaces();
  onStep('Reading clients and files…');
  const [contacts, cases, agreements, staff, charges, invoices, apps] = await Promise.all([
    all(() => db.from('contacts').select('id, full_name, email, phone, address, city, province, postal_code, country, location, stage, source, assigned_to, created_at, services, status_in_canada').order('created_at')),
    all(() => db.from('cases').select('id, case_number, title, application_type, contact_id, status, assigned_to, ircc_file_number, uci, opened_on, submitted_on, deadline, decision_on, next_action, next_action_on, ircc_status, created_at').order('created_at')),
    all(() => db.from('agreements').select('id, number, contact_id, case_id, status, data, client_signed_at, paper_signed_on, rcic_signed_at, created_at').eq('status', 'signed').order('created_at')),
    all(() => db.from('profiles').select('id, full_name, role, active').neq('role', 'client')),
    all(() => db.from('billing_charges').select('*').neq('status', 'cancelled').order('created_at')),
    all(() => db.from('invoices').select('id, number, contact_id, case_id, issue_date, status, subtotal, tax_total, total, amount_paid, refunded, tax_place, notes').not('status', 'in', '(void,draft)').order('issue_date')),
    all(() => db.from('payment_applications').select('payment_id, invoice_id, amount, payments(payment_date, method, voided, number, reference)')),
  ]);
  onStep('Reading dates, documents and activity…');
  const [deadlines, keyDates, items, activities, corr, notes] = await Promise.all([
    all(() => db.from('deadlines').select('kind, title, note, due_on, done, owner, contact_id, case_id').order('due_on')),
    all(() => db.from('key_dates').select('doc_type, expires_on, notes, contact_id').order('expires_on')),
    all(() => db.from('case_checklist_items').select('label, section, status, note, done_at, stage, case_checklists(case_id, created_at)').eq('stage', 'documents')),
    all(() => db.from('activities').select('type, direction, subject, body, outcome, duration_min, occurred_at, contact_id, author_id').not('contact_id', 'is', null).order('occurred_at', { ascending: false }), CAP),
    all(() => db.from('correspondence').select('occurred_on, direction, party, channel, subject, summary, contact_id, case_id, created_by').order('occurred_on', { ascending: false }), CAP),
    all(() => db.from('notes').select('body, created_at, contact_id, author_id').order('created_at', { ascending: false }), CAP),
  ]);
  onStep('Reading the trust account…');
  const { data: accts, error: aErr } = await db.from('accounts').select('id, system_key').in('system_key', ['trust_liability', 'trust_bank']);
  if (aErr) throw aErr;
  const TL = accts.find((a) => a.system_key === 'trust_liability')?.id, TB = accts.find((a) => a.system_key === 'trust_bank')?.id;
  const [jl, ttx, pays, moves] = await Promise.all([
    TL ? all(() => db.from('journal_lines').select('id, entry_id, account_id, debit, credit, contact_id, description, cleared, journal_entries(entry_no, entry_date, source_type, source_id, memo)').in('account_id', [TL, TB].filter(Boolean)).order('id')) : [],
    all(() => db.from('trust_transactions').select('entry_id, number, reference, received_from')),
    all(() => db.from('payments').select('id, number, reference, method')),
    all(() => db.from('trust_bank_moves').select('payment_id')),
  ]);

  onStep('Building the sheets…');
  const who = (id) => staff.find((s) => s.id === id)?.full_name || '';
  const cById = new Map(contacts.map((c) => [c.id, c]));
  const caseById = new Map(cases.map((k) => [k.id, k]));
  const fileId = (k) => (k ? k.case_number || `F-${id8(k.id)}` : '');
  const casesOf = (cid) => cases.filter((k) => k.contact_id === cid);
  const signedOn = (a) => a ? String(a.client_signed_at || a.paper_signed_on || a.rcic_signed_at || a.created_at).slice(0, 10) : null;
  const agrOf = (cid) => agreements.filter((a) => a.contact_id === cid);
  const payerOf = (cid) => [...agrOf(cid)].reverse().find((a) => hasPayer(a.data || {}))?.data || null;
  const clientPlace = (c) => { const p = payerOf(c?.id); return (p && placeFromText(p.payer_address || '')) || placeFromContact(c) || ''; };

  // Clients
  const clients = contacts.map((c) => {
    const ks = casesOf(c.id), p = payerOf(c.id);
    let status = 'Lead';
    if (c.stage === 'retained') status = ks.length && ks.every((k) => CLOSED_CASE.has(k.status)) ? 'Closed' : 'Active';
    else if (c.stage === 'completed' || c.stage === 'abandoned' || c.stage === 'closed_lost') status = 'Closed';
    return { A: CID(c.id), B: c.full_name, C: c.email, D: c.phone,
      E: [c.address, c.city, c.province, c.postal_code, c.country].filter((x) => String(x || '').trim()).join(', '),
      F: placeFromContact(c) || '', G: p ? p.payer_name : '', H: p ? placeFromText(p.payer_address || '') || '' : '',
      K: status, L: who(c.assigned_to), M: D(c.created_at), N: c.source, O: 'Yes',
      U: short([c.status_in_canada, (c.services || []).join(', ')].filter(Boolean).join(' · '), 200) };
  });

  // Files
  const doneOn = (caseId, kind) => deadlines.filter((x) => x.case_id === caseId && x.kind === kind && x.done).map((x) => x.due_on).sort().pop();
  const files = cases.map((k) => {
    const signed = agreements.some((a) => a.case_id === k.id || (a.contact_id === k.contact_id && !a.case_id));
    return { A: fileId(k), B: CID(k.contact_id), D: k.application_type || k.title, E: CASE_STAGE[k.status] || 'Collecting documents',
      F: who(k.assigned_to), G: signed ? 'Yes' : 'No', H: D(k.opened_on || k.created_at), I: k.ircc_file_number, J: k.uci,
      K: D(k.submitted_on), M: D(doneOn(k.id, 'biometrics')), N: D(doneOn(k.id, 'medical')), O: DECISION[k.status] || '',
      P: D(k.decision_on), Q: k.next_action, R: D(k.next_action_on || k.deadline), V: short(k.ircc_status, 200) };
  });

  // Billing & Credit: every signed agreement milestone, every charge, and invoices with no charge
  const invById = new Map(invoices.map((i) => [i.id, i]));
  const appsOf = (invId) => apps.filter((p) => p.invoice_id === invId && p.payments && !p.payments.voided);
  const paidLeft = new Map(invoices.map((i) => [i.id, num(i.amount_paid)]));
  const usedInv = new Set();
  const billing = [];
  const invCols = (row, invId, total) => {
    const inv = invById.get(invId); if (!inv) return;
    usedInv.add(invId);
    const left = paidLeft.get(invId) || 0, take = round2(Math.min(left, total));
    paidLeft.set(invId, round2(left - take));
    const ps = appsOf(invId).sort((a, b) => String(a.payments.payment_date).localeCompare(String(b.payments.payment_date)));
    const last = ps[ps.length - 1]?.payments;
    Object.assign(row, { Q: inv.number, R: D(inv.issue_date), S: take, T: take > 0 ? D(last?.payment_date) : null, V: take > 0 ? METHOD[last?.method] || '' : '' });
    if (num(inv.refunded) > 0) row.X = short([row.X, `Refunded $${num(inv.refunded).toFixed(2)} on ${inv.number} (see the invoice)`].filter(Boolean).join(' · '), 200);
  };
  const chargeRow = (ch, a, i, m) => {
    const c = cById.get(ch?.contact_id || a?.contact_id);
    const place = ch?.place || a?.data?.tax_place || '';
    const fee = ch ? num(ch.amount) : num(m?.fee);
    const total = round2(fee * (1 + rate(place || clientPlace(c))));
    const caseRow = caseById.get(ch?.case_id || a?.case_id);
    const agr = a || agreements.find((x) => x.id === ch?.agreement_id) || agrOf(c?.id).slice(-1)[0];
    const approved = ch && (ch.approved_at || ch.status === 'invoiced' || ch.status === 'done_before');
    const row = { A: CID(c?.id), C: fileId(caseRow), D: D(signedOn(agr)), E: a ? i + 1 : null,
      F: ch?.description || m?.name || (a ? `Milestone ${i + 1}` : 'Service'), G: fee, H: place,
      M: ch ? D(ch.created_at) : null, N: who(ch?.prepared_by), O: ch ? (approved ? 'Yes' : 'No') : '', P: D(ch?.approved_at),
      X: short([ch?.status === 'done_before' ? 'Billed before the Hub' : '', ch?.why, ch?.notes].filter(Boolean).join(' · '), 200) };
    if (ch?.invoice_id) invCols(row, ch.invoice_id, total);
    else if (ch?.status === 'done_before') Object.assign(row, { Q: 'Before Hub', S: total, X: short(`Marked as billed and paid before the Hub${ch.notes ? ' · ' + ch.notes : ''}`, 200) });
    return row;
  };
  const chUsed = new Set();
  for (const a of agreements) {
    (a.data?.milestones || []).forEach((m, i) => {
      const ch = charges.find((x) => x.agreement_id === a.id && x.milestone_index === i);
      if (ch) chUsed.add(ch.id);
      if (ch || num(m.fee) > 0) billing.push(chargeRow(ch, a, i, m));
    });
  }
  for (const ch of charges) if (!chUsed.has(ch.id)) billing.push(chargeRow(ch, null, 0, null));   // extra services
  for (const inv of invoices) {
    if (usedInv.has(inv.id)) continue;
    const c = cById.get(inv.contact_id), sub = num(inv.subtotal), tax = num(inv.tax_total);
    const fits = (code) => code && Math.abs(round2(sub * rate(code)) - tax) < 0.02;
    const place = fits(inv.tax_place) ? inv.tax_place : fits(clientPlace(c)) ? '' : (PLACES.find((p) => fits(p.code))?.code || inv.tax_place || '');
    const k = caseById.get(inv.case_id);
    const agr = agreements.find((a) => inv.case_id && a.case_id === inv.case_id) || agrOf(inv.contact_id).slice(-1)[0];
    const row = { A: CID(inv.contact_id), C: fileId(k), D: D(signedOn(agr)), F: short(`Invoice ${inv.number}${inv.notes ? ' · ' + inv.notes : ''}`, 120), G: sub, H: place,
      M: D(inv.issue_date), O: 'Yes', P: D(inv.issue_date),
      X: !fits(place || clientPlace(c)) ? `Tax on the invoice: $${tax.toFixed(2)}` : 'Invoice not linked to an agreement milestone' };
    invCols(row, inv.id, round2(sub + tax));
    billing.push(row);
  }

  // Trust ledger (same source as the Trust page: the trust liability account)
  const bankLine = new Map(jl.filter((l) => l.account_id === TB).map((l) => [l.entry_id, l]));
  const ttxBy = new Map(ttx.map((t) => [t.entry_id, t]));
  const payBy = new Map(pays.map((p) => [p.id, p]));
  const moved = new Set(moves.map((m) => m.payment_id));
  const trust = jl.filter((l) => l.account_id === TL && l.contact_id && l.journal_entries)
    .sort((a, b) => String(a.journal_entries.entry_date).localeCompare(String(b.journal_entries.entry_date)) || (a.journal_entries.entry_no - b.journal_entries.entry_no))
    .map((l) => {
      const e = l.journal_entries, inn = num(l.credit) > 0, src = e.source_type;
      const t = ttxBy.get(l.entry_id), p = src === 'payment' || src === 'payment_void' ? payBy.get(e.source_id) : null;
      const invNos = p ? apps.filter((x) => x.payment_id === p.id).map((x) => invById.get(x.invoice_id)?.number).filter(Boolean).join(', ') : '';
      const bl = bankLine.get(l.entry_id);
      return { A: D(e.entry_date), B: CID(l.contact_id), D: inn ? 'Deposit' : src === 'payment' ? 'Paid to invoice' : 'Refund to client',
        E: num(inn ? l.credit : l.debit), H: invNos, I: t ? [t.number, t.reference].filter(Boolean).join(' · ') : p ? [p.number, p.reference].filter(Boolean).join(' · ') : '',
        J: bl ? (bl.cleared ? 'Yes' : 'No') : (p && moved.has(p.id) ? 'Yes' : 'No'),
        L: short([src === 'payment_void' ? 'Payment voided - money back in trust' : '', l.description, e.memo, t?.received_from ? `From ${t.received_from}` : ''].filter(Boolean).join(' · '), 200) };
    });

  // Key dates
  const keys = [
    ...keyDates.map((k) => ({ A: /passport/i.test(k.doc_type) ? 'Passport expiry' : 'Status / permit expiry', B: CID(k.contact_id), E: D(k.expires_on), H: 'No',
      J: short([k.doc_type, k.notes].filter(Boolean).join(' · '), 200) })),
    ...deadlines.map((x) => ({ A: DL_KIND[x.kind] || 'Other', B: CID(x.contact_id), D: fileId(caseById.get(x.case_id)), E: D(x.due_on), H: x.done ? 'Yes' : 'No',
      J: short([x.title, x.owner ? `On: ${x.owner === 'us' ? 'us' : x.owner}` : '', x.note].filter(Boolean).join(' · '), 200) })),
  ].sort((a, b) => String(a.E?.d || '').localeCompare(String(b.E?.d || '')));

  // Documents asked for (checklist document items)
  const DOC = { todo: 'Requested', done: 'Received', na: 'Not needed' };
  const docs = items.filter((it) => it.case_checklists).map((it) => {
    const k = caseById.get(it.case_checklists.case_id);
    return { A: fileId(k), B: CID(k?.contact_id), D: short([it.section, it.label].filter(Boolean).join(' - '), 200), E: D(it.case_checklists.created_at),
      F: it.status === 'done' ? D(it.done_at) : null, G: DOC[it.status] || 'Requested', J: short(it.note, 200) };
  }).sort((a, b) => String(a.A).localeCompare(String(b.A)));

  // Activity log: calls/emails/meetings, correspondence with IRCC and others, file notes (newest 5,000, oldest first)
  const T = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const act = [
    ...activities.map((x) => ({ at: x.occurred_at, A: D(x.occurred_at), B: CID(x.contact_id), E: short(`${T(x.type)}${x.direction ? ` (${x.direction})` : ''}: ${x.subject || x.outcome || ''}`, 200),
      F: who(x.author_id), G: x.duration_min || null, J: short(x.body, 300) })),
    ...corr.map((x) => ({ at: x.occurred_on, A: D(x.occurred_on), B: CID(x.contact_id), D: fileId(caseById.get(x.case_id)),
      E: short(`${x.direction === 'in' ? 'From' : 'To'} ${x.party === 'ircc' ? 'IRCC' : x.party}: ${x.subject}`, 200), F: who(x.created_by), J: short(x.summary, 300) })),
    ...notes.map((x) => ({ at: x.created_at, A: D(x.created_at), B: CID(x.contact_id), E: 'Note', F: who(x.author_id), J: short(x.body, 300) })),
  ].filter((x) => x.B).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, CAP).reverse();

  // ---------- write the workbook
  onStep('Writing the Excel file…');
  const zip = await JSZip.loadAsync(tpl);
  const wbXml = await zip.file('xl/workbook.xml').async('string');
  const rels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
  const path = {};
  for (const [, name, rid] of wbXml.matchAll(/<sheet [^>]*name="([^"]+)"[^>]*r:id="([^"]+)"/g)) {
    const tgt = (rels.match(new RegExp(`Id="${rid}"[^>]*Target="([^"]+)"|Target="([^"]+)"[^>]*Id="${rid}"`)) || []).slice(1).find(Boolean);
    if (tgt) path[name.replace(/&amp;/g, '&')] = 'xl/' + tgt.replace(/^\/?xl\//, '').replace(/^\//, '');
  }
  const put = async (name, fn) => { const p = path[name]; if (!p) throw new Error(`The tracker template has no ${name} sheet.`); zip.file(p, fn(await zip.file(p).async('string'))); };
  const cut = (rows, name) => { if (rows.length > CAP) warn.push(`${name}: only the first ${CAP} of ${rows.length} rows fit.`); return rows.slice(0, CAP); };
  const warn = [];
  await put('Clients', (x) => fillSheet(x, cut(clients, 'Clients')));
  await put('Files', (x) => fillSheet(x, cut(files, 'Files')));
  await put('Billing & Credit', (x) => fillSheet(x, cut(billing, 'Billing & Credit')));
  await put('Trust Ledger', (x) => fillSheet(x, cut(trust, 'Trust Ledger')));
  await put('Key Dates', (x) => fillSheet(x, cut(keys, 'Key Dates')));
  await put('Documents', (x) => fillSheet(x, cut(docs, 'Documents')));
  await put('Activity Log', (x) => fillSheet(x, act));
  const team = staff.filter((s) => s.active !== false && s.full_name).map((s) => s.full_name).sort().slice(0, 30);
  const listCells = {}; for (let i = 0; i < 30; i++) listCells[`D${i + 2}`] = team[i] || null;
  // GST/HST table (Lists L2:O15, same order as the template): today's rates from the Hub
  const ORDER = ['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT', 'OUT'];
  ORDER.forEach((code, i) => { const p = PLACES.find((x) => x.code === code); if (p) listCells[`N${i + 2}`] = Number(p.rate) / 100; });
  await put('Lists', (x) => setCells(x, listCells));
  const stamp = new Date().toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' });
  await put('Start Here', (x) => setCells(x, { B6: `Exported from the Practice Hub on ${stamp} by ${state.profile.full_name || 'the owner'}: ${clients.length} clients, ${files.length} files, ${billing.length} billing lines, ${trust.length} trust lines. Client IDs (C-...) and file numbers are the Hub's own, so a later upload can match rows. This is a snapshot: change things in the Hub, not here.` }));

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 },
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const name = `Graceful-Client-Tracker-${new Date().toLocaleDateString('en-CA')}.xlsx`;
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  rpc('log_audit', { p_action: 'export', p_entity: 'client_tracker', p_entity_id: name,
    p_details: { clients: clients.length, files: files.length, billing: billing.length, trust: trust.length } }).catch(() => {});
  return { name, counts: { clients: clients.length, files: files.length, billing: billing.length, trust: trust.length, keys: keys.length, docs: docs.length, act: act.length }, warn };
}
