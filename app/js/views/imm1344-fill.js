// Review and fill IRCC's IMM 1344 (Application to Sponsor, Sponsorship Agreement and Undertaking). The client is the
// person being sponsored (principal applicant); the sponsor is the person chosen as "Sponsor or related party" on the
// client's IRCC file tab (or a sponsor joined to the file). The sponsor's details come from their own file and
// questionnaire; the eligibility questions are answered here with the sponsor (only "18 or older" is worked out from
// the date of birth). Approve fills IRCC's official PDF and saves it in the client's OneDrive. Everyone signs in Adobe.
import { db, can, esc, icon, fmtDateTime, toast, fail, callFn, confirmBox, staffName } from '../core.js';
import { COUNTRIES, countryCode, PROVINCES, MARITAL, GENDER, PHONE_TYPE } from '../ircc-codes.js';

const EA_Q = [
  ['q1', 'Are you 18 years of age or older?'],
  ['q2', 'Are you a Canadian citizen or permanent resident?'],
  ['q3', 'Are you sponsoring a member of the family class or of the spouse or common-law partner in Canada class?'],
  ['q4', 'Do you reside in Canada and in no other country?'],
  ['q5', 'In the five years before this application, did you become a permanent resident after being sponsored as a spouse, common-law or conjugal partner?'],
  ['q6', 'Have you submitted a previous application, not yet finally decided, for the person being sponsored and their family members?'],
  ['q7', 'Are you receiving social assistance for a reason other than disability?'],
  ['q8', 'Are you an undischarged bankrupt under the Bankruptcy and Insolvency Act?', 'qc'],
  ['q9', 'Have persons you previously sponsored, or their family members, received social assistance during the validity of the undertaking?', 'qc'],
  ['q10', 'Did you co-sign an undertaking where the sponsored person or their family members received social assistance during its validity?', 'qc'],
  ['q11', 'Have you been ordered to leave Canada?'],
  ['q12', 'Are you late on a required payment on an immigration loan, performance bond or other amount owed under immigration law, with no arrangement to defer?'],
  ['q13', 'Are you currently detained in jail, prison, penitentiary or reformatory?'],
  ['q14', 'Have you been convicted of a sexual offence or serious violent offence, or an offence causing bodily harm to a relative (or an attempt)?'],
  ['q15', 'Are you in default of court-ordered support payments (for example, spousal or child support)?', 'qc'],
  ['q16', 'Are you the subject of an application to revoke your Canadian citizenship?'],
  ['q17', 'Are you the subject of a report on inadmissibility?'],
  ['q18', 'Have you been charged with an offence under an Act of Parliament punishable by a maximum of at least 10 years in prison?'],
];
const CO_SKIP = new Set(['q3', 'q5', 'q6']);
const REL = [['11', 'Spouse (outside Canada)'], ['12', 'Spouse (in Canada)'], ['88', 'Spouse in Canada, Family Class'], ['13', 'Common-law partner (outside Canada)'], ['19', 'Common-law partner (in Canada)'],
  ['14', 'Conjugal partner (outside Canada)'], ['02', 'Dependent child'], ['15', 'Child to be adopted'], ['05', 'Parent'], ['37', 'Adoptive parent'], ['17', 'Grandparent'],
  ['16', 'Orphaned brother, sister, nephew, niece or grandchild'], ['18', 'Other relative'], ['86', 'Guardian'], ['87', 'Agent']];
const STATUS = [['1', 'Canadian citizen by birth'], ['2', 'Canadian citizen by descent'], ['3', 'Naturalized Canadian citizen'], ['4', 'Permanent resident'], ['5', 'Registered Indian (Indian Act)']];
const CO_REL = [['10', 'Spouse'], ['01', 'Common-law partner'], ['85', 'Other']];
const PREV_TYPE = [['01', 'Married'], ['03', 'Common-law']];
const LANG = [['01', 'English'], ['02', 'French']];
const PROV_NAME = { alberta: 'AB', 'british columbia': 'BC', manitoba: 'MB', 'new brunswick': 'NB', newfoundland: 'NL', 'newfoundland and labrador': 'NL', 'nova scotia': 'NS',
  'northwest territories': 'NT', nunavut: 'NU', ontario: 'ON', 'prince edward island': 'PE', quebec: 'QC', 'québec': 'QC', saskatchewan: 'SK', yukon: 'YT' };

const fileName = (v) => `${['IMM1344', v.sp?.given, v.sp?.family].map((x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')).filter(Boolean).join('_').slice(0, 80)}.pdf`;
const getP = (o, p) => p.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
function setP(o, p, val) { const ks = p.split('.'); let x = o; ks.slice(0, -1).forEach((k) => { if (x[k] == null || typeof x[k] !== 'object') x[k] = {}; x = x[k]; }); x[ks[ks.length - 1]] = val; }
const split = (full) => { const w = String(full || '').trim().split(/\s+/).filter(Boolean); return w.length > 1 ? { family: w[w.length - 1].toUpperCase(), given: w.slice(0, -1).join(' ') } : { family: (w[0] || '').toUpperCase(), given: '' }; };
const iso = (d) => (/^\d{4}-\d{2}-\d{2}/.test(String(d || '')) ? String(d).slice(0, 10) : '');
const isCanada = (x) => /^\s*canada\s*$/i.test(String(x || ''));
const provCode = (x) => { const s = String(x || '').trim(), a = s.length === 2 ? s.toUpperCase() : PROV_NAME[s.toLowerCase()]; return (PROVINCES.find(([, ab]) => ab === a) || [''])[0]; };
const gender = (g) => (/^f/i.test(g || '') ? 'Female' : /^m/i.test(g || '') ? 'Male' : /another|x\b/i.test(g || '') ? 'Unspecified' : '');
const marital = (m) => ({ married: '01', 'common-law': '03', single: '02', divorced: '04', separated: '05', widowed: '06', 'annulled marriage': '09' })[String(m || '').toLowerCase()] || '';
const city = (pob) => String(pob || '').split(',')[0].trim();
const phone = (p) => { const d = String(p || '').replace(/\D/g, ''); if (!d) return { na: true, number: '', type: '02' };
  const na = (d.length === 10 && !/^\+/.test(String(p).trim())) || (d.length === 11 && d[0] === '1');
  return na ? { na: true, number: d.slice(-10), type: '02' } : { na: false, cc: '', number: d, type: '02' }; };
const age = (dob) => { if (!iso(dob)) return null; const b = new Date(dob), n = new Date(); return n.getFullYear() - b.getFullYear() - (n < new Date(n.getFullYear(), b.getMonth(), b.getDate()) ? 1 : 0); };

/** First answers: the sponsor from their file and questionnaire, the person being sponsored from the client file. */
export function prefill(c, sp) {
  const s = sp?.profile || {}, p = c?.profile || {}, sn = split(sp?.full_name), pn = split(c?.full_name);
  const spM = marital(s.marital_status), born = isCanada(s.country_of_birth);
  const status = /permanent/i.test(sp?.status_in_canada || '') ? '4' : /citizen/i.test(sp?.status_in_canada || '') ? (born ? '1' : '') : '';
  const paFamily = (p.family_name || pn.family || '').toUpperCase(), paGiven = p.given_names || pn.given;
  const inCan = isCanada(c?.country), pm = marital(p.marital_status) || spM;
  const a = age(sp?.date_of_birth);
  // Answers the sponsor gave by questionnaire (Your status as the sponsor, eligibility questions, previous relationships).
  const so = s.sponsor || {}, el = s.eligibility || {}, prev = (Array.isArray(s.previous_relationships) ? s.previous_relationships : [])[0];
  const yn = (x) => (x === 'Yes' ? 'Y' : x === 'No' ? 'N' : '');
  const ea = { q1: a == null ? '' : a >= 18 ? 'Y' : 'N' };
  for (let i = 1; i <= 18; i++) if (yn(el['q' + i])) ea['q' + i] = yn(el['q' + i]);
  const st = status || (/permanent/i.test(so.status || '') ? '4' : /indian/i.test(so.status || '') ? '5' : '');
  const prN = split(so.name_at_pr), pv = prev ? split(prev.name) : {};
  return {
    lang: '01', proceed: '', cosigner: so.cosigner === 'Yes' ? 'Y' : 'N',
    pa: { family: paFamily, given: paGiven, dob: iso(c?.date_of_birth), rel: pm === '01' ? (inCan ? '12' : '11') : pm === '03' ? (inCan ? '19' : '13') : '', relOther: '', conjugalFrom: '' },
    sp: { family: (s.family_name || sn.family || '').toUpperCase(), given: s.given_names || sn.given, dob: iso(sp?.date_of_birth), alias: s.other_names ? 'Y' : '', aliasFamily: '', aliasGiven: s.other_names || '',
      sex: gender(s.gender), birthCity: city(s.place_of_birth), birthCountry: countryCode(s.country_of_birth), status: st, uci: s.uci || '', statusDate: iso(so.since), sameName: so.name_at_pr ? 'N' : '', prFamily: so.name_at_pr ? prN.family : '', prGiven: so.name_at_pr ? prN.given : '',
      marital: spM, marriageDate: iso(s.marriage_date), spouseFamily: ['01', '03'].includes(spM) ? paFamily : '', spouseGiven: ['01', '03'].includes(spM) ? paGiven : '',
      prev: prev ? 'Y' : '', prevFamily: pv.family || '', prevGiven: pv.given || '', prevDob: iso(prev?.dob), prevType: prev?.type === 'Married' ? '01' : prev?.type === 'Common-law' ? '03' : '', prevFrom: iso(prev?.from), prevTo: iso(prev?.to) },
    mail: { pobox: '', apt: '', num: '', street: sp?.address || '', city: sp?.city || '', country: countryCode(sp?.country), province: isCanada(sp?.country) ? provCode(sp?.province) : '', postal: sp?.postal_code || '', district: '' },
    sameAddr: sp?.address ? 'Y' : '', home: {}, phone: phone(sp?.phone), alt: { na: true, number: '', type: '' }, email: sp?.email || '',
    outsideCan: so.lives_in_canada === 'Yes' ? 'N' : sp?.country ? (isCanada(sp.country) ? 'N' : '') : '', liveQC: sp?.country ? (provCode(sp?.province) === '05' ? 'Y' : 'N') : '',
    ea, eaDetails: el.details || '',
    co: { phone: { na: true, number: '', type: '02' } }, cea: {}, ceaDetails: '',
  };
}
function shape(v) {
  v = v && typeof v === 'object' ? v : {};
  for (const k of ['pa', 'sp', 'mail', 'home', 'phone', 'alt', 'ea', 'co', 'cea']) if (!v[k] || typeof v[k] !== 'object') v[k] = {};
  if (!v.co.phone || typeof v.co.phone !== 'object') v.co.phone = {};
  return v;
}

export async function render1344(el, d, { setTitle, reload } = {}) {
  setTitle?.(`IMM 1344 · ${d.contacts?.full_name || ''}`);
  const done = d.status === 'approved', edit = can('documents.upload') && d.status === 'review';
  const cols = 'id, full_name, date_of_birth, email, phone, address, city, province, postal_code, country, status_in_canada, profile';
  let v = d.values && Object.keys(d.values).length ? d.values : null, fresh = false, noSponsor = false;
  if (!v) {
    const [{ data: c }, { data: f }] = await Promise.all([db.from('contacts').select(cols).eq('id', d.contact_id).single(),
      db.from('client_files').select('sponsor_contact_id').eq('contact_id', d.contact_id).maybeSingle()]);
    let spId = f?.sponsor_contact_id;
    if (!spId) { const { data: j } = await db.from('contacts').select('id').eq('file_of', d.contact_id).eq('file_role', 'sponsor').limit(1); spId = j?.[0]?.id; }
    const sp = spId ? (await db.from('contacts').select(cols).eq('id', spId).single()).data : null;
    noSponsor = !sp; v = prefill(c || {}, sp); fresh = true;
  }
  v = shape(v);
  const dis = edit ? '' : 'disabled';
  const inp = (p, label, type = 'text', hint = '') => `<div class="field"><label>${esc(label)}${hint ? ` <small class="dk-muted">${esc(hint)}</small>` : ''}</label><input class="input" data-p="${p}" type="${type}" value="${esc(getP(v, p) || '')}" ${dis} maxlength="200"></div>`;
  const sel = (p, label, opts, hint = '') => { const cur = getP(v, p) || ''; return `<div class="field"><label>${esc(label)}${hint ? ` <small class="dk-muted">${esc(hint)}</small>` : ''}</label><select class="input" data-p="${p}" ${dis}><option value="">—</option>${opts.map(([k, l]) => `<option value="${esc(k)}" ${cur === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`; };
  const country = (p, label) => sel(p, label, COUNTRIES);
  const yn = (p, q, yes = 'Yes', no = 'No', wide = false) => { const cur = getP(v, p) || ''; return `<div class="s5-q ${wide ? 'wide' : ''} ${cur ? '' : 'open'}"><span>${q}</span><span class="s5-yn">
      <label class="row" style="gap:5px"><input type="radio" name="yn_${p}" data-yn="${p}" value="Y" ${cur === 'Y' ? 'checked' : ''} ${dis}> ${yes}</label>
      <label class="row" style="gap:5px"><input type="radio" name="yn_${p}" data-yn="${p}" value="N" ${cur === 'N' ? 'checked' : ''} ${dis}> ${no}</label></span></div>`; };
  const area = (p, label) => `<div class="field s5-wide"><label>${esc(label)}</label><textarea class="input" data-p="${p}" rows="2" ${dis} maxlength="2000">${esc(getP(v, p) || '')}</textarea></div>`;
  const tel = (p, label) => { const ph = getP(v, p) || {}; return `<div class="field s5-wide"><label>${esc(label)}</label><div class="s5-tel">
      <select class="input" data-p="${p}.na" style="max-width:130px" ${dis}><option value="true" ${ph.na !== false && ph.na !== 'false' ? 'selected' : ''}>Canada/US</option><option value="false" ${ph.na === false || ph.na === 'false' ? 'selected' : ''}>Other</option></select>
      <input class="input" data-p="${p}.cc" placeholder="Country code" style="max-width:110px" value="${esc(ph.cc || '')}" ${dis} maxlength="4">
      <input class="input" data-p="${p}.number" placeholder="Number" value="${esc(ph.number || '')}" ${dis} maxlength="20">
      <select class="input" data-p="${p}.type" style="max-width:130px" ${dis}><option value="">Type</option>${PHONE_TYPE.map(([k, l]) => `<option value="${k}" ${ph.type === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>`; };
  const card = (title, body, note = '') => `<div class="card" style="margin-top:16px"><div class="card-h"><h3>${title}</h3>${note ? `<small class="dk-muted">${esc(note)}</small>` : ''}</div><div class="card-b">${body}</div></div>`;
  const left = () => EA_Q.filter(([q]) => !v.ea[q]).length;
  const coOn = v.cosigner === 'Y';

  el.innerHTML = `<style>
    .if-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:14px;color:#fff}.if-head h2{font-family:var(--serif);font-size:26px;margin:2px 0}
    .if-head p{margin:0;color:#E9D8AE}.if-code{font-size:12px;font-weight:800;letter-spacing:.12em;color:#F2C462}
    .if-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:16px;align-items:start;margin-top:14px}
    .if-fields{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}.if-fields .field{margin-bottom:10px}.s5-wide{grid-column:1/-1}
    .s5-q{display:grid;grid-template-columns:1fr 170px;gap:10px;align-items:center;border-bottom:1px dotted var(--line);padding:7px 0;font-size:13.5px}.s5-q.open{background:#FFF8E6}.s5-yn{display:flex;gap:12px}.s5-q.wide{grid-template-columns:1fr 1.3fr}.s5-q.wide .s5-yn{flex-direction:column;gap:6px}.s5-tel{display:flex;gap:6px;flex-wrap:nowrap}
    .s5-q small{color:var(--muted)}.s5-part{margin:22px 0 0;color:#fff;font-family:var(--serif);font-size:20px}.s5-part small{display:block;font-family:var(--sans);font-size:12.5px;color:#E9D8AE}
    @media (max-width:700px){.if-grid{grid-template-columns:1fr}.if-fields{grid-template-columns:1fr}.s5-q{grid-template-columns:1fr}}</style>
    <div class="toolbar"><a class="btn btn-sm" href="#/contacts/${d.contact_id}">${icon('arrowL')} ${esc(d.contacts?.full_name || 'Client')}</a>
      ${d.cases ? `<a class="btn btn-sm" href="#/cases/${d.case_id}">${esc(d.cases.case_number)}</a>` : ''}<div class="grow"></div>
      ${edit ? `<button class="btn btn-ghost" id="no">Not needed</button><button class="btn" id="re" title="Start again from the client files">${icon('undo')} Refill from file</button><button class="btn" id="sv">Save</button><button class="btn btn-gold" id="ok">${icon('check')} Approve &amp; create form</button>` : ''}</div>
    <div class="if-head"><div><span class="if-code">IMM 1344</span><h2>Application to Sponsor, Sponsorship Agreement and Undertaking</h2><p>${esc(d.contacts?.full_name || '')}${d.edition ? ` · edition ${esc(d.edition)}` : ''}</p></div>
      <span class="badge ${done ? 'b-GREEN' : d.status === 'dismissed' ? '' : 'b-gold'}">${done ? 'Approved and saved' : d.status === 'dismissed' ? 'Not needed' : 'Waiting for your review'}</span></div>
    ${done ? `<div class="alert ok">${icon('check')} Saved in the client's OneDrive (Forms &amp; submissions) as <b>${esc(d.file_name || '')}</b>${d.approved_at ? ` · approved by ${esc(staffName(d.approved_by))} ${esc(fmtDateTime(d.approved_at))}` : ''}.
        <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-sm btn-gold" id="open">${icon('file')} Download to open in Adobe</button><button class="btn btn-sm" id="od">${icon('external')} Show in OneDrive</button></div>
        <small style="display:block;margin-top:6px">IRCC forms only display in Adobe Acrobat or Adobe Reader. The sponsor, any co-signer and the applicant sign there.</small></div>`
      : `<div class="alert info">${icon('sparkle')} ${fresh ? 'Prepared from the client and sponsor files. ' : ''}${noSponsor ? '<b>No sponsor is linked to this file</b>: choose one under “Sponsor or related party” on the client’s IRCC file tab, then Refill, or type the sponsor’s details below. ' : ''}Check everything with the sponsor and answer the eligibility questions, then <b>Approve</b>: IRCC's official form is filled and saved as <b id="fn">${esc(fileName(v))}</b>. ${EA_Q.length - left()} of ${EA_Q.length} eligibility questions answered.</div>`}

    <h3 class="s5-part">Application details</h3>
    ${card('1–3 · About this application', `${yn('proceed', 'If the sponsor is found not eligible, what should IRCC do?', 'Proceed with the PR application <small>(fees kept)</small>', 'Withdraw <small>(fees refunded, less sponsorship fee)</small>', true)}
      <div class="if-fields" style="margin-top:10px">${sel('lang', 'Language for letters', LANG)}</div>${yn('cosigner', 'Is there a co-signer on this application?')}`)}
    ${card('4–5 · The person being sponsored (principal applicant)', `<div class="if-fields">${inp('pa.family', 'Family name', 'text', 'As on passport')}${inp('pa.given', 'Given name(s)', 'text', 'As on passport')}${inp('pa.dob', 'Date of birth', 'date')}
      ${sel('pa.rel', 'The principal applicant is your', REL, 'Check in or outside Canada')}${inp('pa.relOther', 'Other (if “Other relative”)')}${inp('pa.conjugalFrom', 'Conjugal or common-law since', 'date', 'If partner')}</div>`)}

    <h3 class="s5-part">Sponsor<small>Personal details, contact information and eligibility</small></h3>
    <div class="if-grid">
      <div class="card"><div class="card-h"><h3>1–5 · Personal details</h3></div><div class="card-b"><div class="if-fields">
        ${inp('sp.family', 'Family name')}${inp('sp.given', 'Given name(s)')}${sel('sp.sex', 'Sex', GENDER)}${inp('sp.dob', 'Date of birth', 'date')}
        ${inp('sp.birthCity', 'City/town of birth')}${country('sp.birthCountry', 'Country of birth')}</div>
        ${yn('sp.alias', 'Have you ever used any other name (nickname, maiden name, alias)?')}<div class="if-fields" style="margin-top:8px">${inp('sp.aliasFamily', 'Other family name')}${inp('sp.aliasGiven', 'Other given name(s)')}</div></div></div>
      <div class="card"><div class="card-h"><h3>6–7 · Status in Canada</h3></div><div class="card-b"><div class="if-fields">
        ${sel('sp.status', 'Status in Canada', STATUS)}${inp('sp.statusDate', 'Date you got this status', 'date')}${inp('sp.uci', 'UCI / client ID')}</div>
        ${yn('sp.sameName', 'Is your name the same as on your citizenship or PR document?')}<div class="if-fields" style="margin-top:8px">${inp('sp.prFamily', 'If no: family name on the document')}${inp('sp.prGiven', 'Given name(s) on the document')}</div></div></div>
    </div>
    ${card('8–9 · Marital status and previous relationships', `<div class="if-fields">${sel('sp.marital', 'Current marital status', MARITAL)}${inp('sp.marriageDate', 'Date of marriage or start of common-law', 'date')}
      ${inp('sp.spouseFamily', 'Spouse/partner family name')}${inp('sp.spouseGiven', 'Spouse/partner given name(s)')}</div>
      ${yn('sp.prev', 'Have you previously been married or in a common-law relationship?')}<div class="if-fields" style="margin-top:8px">${inp('sp.prevFamily', 'Previous spouse/partner family name')}${inp('sp.prevGiven', 'Given name(s)')}
      ${inp('sp.prevDob', 'Their date of birth', 'date')}${sel('sp.prevType', 'Type of relationship', PREV_TYPE)}${inp('sp.prevFrom', 'From', 'date')}${inp('sp.prevTo', 'To', 'date')}</div>`)}
    ${card('Contact information', `<div class="if-fields">${inp('mail.pobox', 'P.O. box')}${inp('mail.apt', 'Apt/unit')}${inp('mail.num', 'Street number')}${inp('mail.street', 'Street name')}
      ${inp('mail.city', 'City/town')}${country('mail.country', 'Country')}${sel('mail.province', 'Province', PROVINCES.map(([k, a]) => [k, a]), 'If Canada')}${inp('mail.postal', 'Postal code')}</div>
      ${yn('sameAddr', 'Is your residential address the same as your mailing address?')}
      <div class="if-fields" style="margin-top:8px">${inp('home.apt', 'Home apt/unit')}${inp('home.num', 'Home street number')}${inp('home.street', 'Home street name')}${inp('home.city', 'Home city/town')}
      ${country('home.country', 'Home country')}${sel('home.province', 'Home province', PROVINCES)}${inp('home.postal', 'Home postal code')}</div>
      <div class="if-fields" style="margin-top:8px">${tel('phone', 'Telephone')}${tel('alt', 'Other telephone')}${inp('email', 'Email', 'email')}</div>`, 'Home address only if different')}
    ${card('Residency declaration', yn('outsideCan', 'Are you a Canadian citizen living exclusively outside Canada?') + yn('liveQC', 'Do you live in, or plan to live in, Quebec?'))}
    ${card('Sponsor eligibility assessment', `${EA_Q.map(([q, t, qc]) => yn(`ea.${q}`, `${q.slice(1)}. ${esc(t)}${qc ? ' <small>(not needed if living in Quebec)</small>' : ''}`)).join('')}
      <div class="if-fields" style="margin-top:8px">${area('eaDetails', 'If “Yes” to 13, 16, 17 or 18: details, including date and place')}</div>`, '“No” to 1–4 or “Yes” to 5 means not eligible')}

    ${coOn ? `<h3 class="s5-part">Co-signer<small>The sponsor's spouse or common-law partner</small></h3>
    ${card('Co-signer details', `<div class="if-fields">${inp('co.family', 'Family name')}${inp('co.given', 'Given name(s)')}${sel('co.sex', 'Sex', GENDER)}${inp('co.dob', 'Date of birth', 'date')}
      ${inp('co.birthCity', 'City/town of birth')}${country('co.birthCountry', 'Country of birth')}${sel('co.status', 'Status in Canada', STATUS)}${inp('co.statusDate', 'Date of this status', 'date')}
      ${inp('co.uci', 'UCI / client ID')}${sel('co.rel', 'Relationship to the sponsor', CO_REL)}${sel('co.marital', 'Marital status', MARITAL)}${inp('co.email', 'Email', 'email')}${tel('co.phone', 'Telephone')}</div>
      ${yn('co.outsideCan', 'Is the co-signer a Canadian citizen living exclusively outside Canada?')}${yn('co.liveQC', 'Does the co-signer live in, or plan to live in, Quebec?')}`)}
    ${card('Co-signer eligibility assessment', `${EA_Q.filter(([q]) => !CO_SKIP.has(q)).map(([q, t]) => yn(`cea.${q}`, `${q.slice(1)}. ${esc(t)}`)).join('')}
      <div class="if-fields" style="margin-top:8px">${area('ceaDetails', 'If “Yes” to 13, 16, 17 or 18: details, including date and place')}</div>`)}` : ''}`;

  const read = () => {
    el.querySelectorAll('[data-p]').forEach((i) => setP(v, i.dataset.p, i.value.trim()));
    el.querySelectorAll('[data-yn]:checked').forEach((i) => setP(v, i.dataset.yn, i.value));
    const f = el.querySelector('#fn'); if (f) f.textContent = fileName(v); return v;
  };
  el.addEventListener('input', read); el.addEventListener('change', read);
  const save = async () => { read(); const { error: e } = await db.from('ircc_form_drafts').update({ values: v }).eq('id', d.id); if (e) throw e; };
  // Turning the co-signer on or off shows or hides that part
  el.querySelectorAll('[data-yn="cosigner"]').forEach((r) => r.addEventListener('change', async () => { try { await save(); reload ? reload() : render1344(el, { ...d, values: v }, { setTitle }); } catch (e) { fail(e); } }));
  el.querySelector('#sv')?.addEventListener('click', async () => { try { await save(); toast('Saved'); } catch (e) { fail(e); } });
  el.querySelector('#re')?.addEventListener('click', async () => {
    if (!(await confirmBox('Refill from the client files', 'Replace these answers with what is in the client and sponsor files now? Answers given here (including the eligibility questions) are lost.', 'Refill'))) return;
    const { error: e } = await db.from('ircc_form_drafts').update({ values: {} }).eq('id', d.id); if (e) return fail(e);
    reload ? reload() : render1344(el, { ...d, values: {} }, { setTitle });
  });
  el.querySelector('#no')?.addEventListener('click', async () => {
    if (!(await confirmBox('Not needed', 'Mark this IMM 1344 as not needed? You can prepare a new one later.', 'Not needed'))) return;
    const { error: e } = await db.from('ircc_form_drafts').update({ status: 'dismissed' }).eq('id', d.id); if (e) return fail(e);
    toast('Marked as not needed'); reload?.();
  });
  el.querySelector('#ok')?.addEventListener('click', async (e) => {
    const b = e.currentTarget, old = b.innerHTML;
    read();
    if (!v.sp.family || !v.pa.family) return fail(new Error('Add the sponsor’s and the principal applicant’s family names.'));
    const bad = ['q1', 'q2', 'q3', 'q4'].filter((q) => v.ea[q] === 'N').concat(v.ea.q5 === 'Y' && ['11', '12', '88', '13', '19', '14'].includes(v.pa.rel) ? ['q5'] : []);
    if (bad.length && !(await confirmBox('The sponsor may not be eligible', `The answer to question ${bad.map((q) => q.slice(1)).join(', ')} means the sponsor is not eligible (IRCC says not to submit). Fill the form anyway?`, 'Fill anyway'))) return;
    const n = left();
    if (n && !(await confirmBox('Some questions are not answered', `${n} eligibility question(s) are still blank. They can be answered in Adobe, but IRCC returns incomplete forms. Fill the form anyway?`, 'Fill anyway'))) return;
    if (!(await (await import('./ircc-fill.js')).checkRequired(d, v))) return;
    if (!(await confirmBox('Approve IMM 1344', `Fill IRCC's official IMM 1344 with these answers and save it in ${d.contacts?.full_name || 'the client'}'s OneDrive as ${fileName(v)}?`, 'Approve & create'))) return;
    b.disabled = true; b.innerHTML = 'Filling IRCC’s form…';
    try { await save(); const r = await callFn('files', { action: 'fill_ircc_form', draft_id: d.id, values: v }); toast(`Saved as ${r.name}`); reload?.(); }
    catch (err) { fail(err); b.disabled = false; b.innerHTML = old; }
  });
  el.querySelector('#open')?.addEventListener('click', async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try { const r = await callFn('files', { action: 'open', id: d.document_id }); const a = document.createElement('a'); a.href = r.url; a.download = d.file_name || 'IMM1344.pdf'; a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
      toast('Downloading. Open it with Adobe Acrobat'); } catch (err) { fail(err); }
    b.disabled = false;
  });
  el.querySelector('#od')?.addEventListener('click', async () => {
    const w = window.open('about:blank', '_blank');
    try { const r = await callFn('files', { action: 'open', id: d.document_id }); if (w) w.location = r.web_url || r.url; } catch (err) { w?.close(); fail(err); }
  });
}
