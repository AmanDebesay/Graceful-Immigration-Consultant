// Review and fill IRCC's IMM 5532 (Relationship Information and Sponsorship Evaluation). The client is the spouse or
// partner being sponsored; the sponsor is the person chosen as "Sponsor or related party" on the client's IRCC file tab
// (or a sponsor joined to the file). Prepared from both people's files and questionnaires; the relationship questions
// (Part C) are answered here with the couple. Approve fills IRCC's official PDF and saves it in the client's OneDrive.
import { db, can, esc, icon, fmtDateTime, toast, fail, callFn, confirmBox, staffName } from '../core.js';

const T = {
  employment: { max: 5, cols: [['from', 'From', 'ym'], ['to', 'To', 'ym'], ['employer', 'Employer: name, full address and phone'], ['occupation', 'Occupation'], ['income', 'Monthly gross income ($)']] },
  undertakings: { max: 5, cols: [['family', 'Family name'], ['given', 'Given name(s)'], ['dob', 'Date of birth', 'date'], ['role', 'Sponsor or co-signer']] },
  dependants: { max: 4, cols: [['family', 'Family name'], ['given', 'Given name(s)'], ['dob', 'Date of birth', 'date']] },
  addresses: { max: 5, cols: [['from', 'From', 'ym'], ['to', 'To', 'ym'], ['street', 'Street and number'], ['city', 'City'], ['province', 'Province/state'], ['postal', 'Postal code'], ['country', 'Country']] },
  prevA: { max: 3, cols: [['dob', 'Date of birth', 'date'], ['family', 'Family name'], ['given', 'Given name(s)'], ['from', 'From', 'ym'], ['to', 'To', 'ym'], ['end', 'Divorce/death/separation', 'ym']] },
  prevB: { max: 3, cols: [['dob', 'Date of birth', 'date'], ['family', 'Family name'], ['given', 'Given name(s)'], ['from', 'From', 'ym'], ['to', 'To', 'ym'], ['end', 'Divorce/death/separation', 'ym']] },
  relatedB: { max: 4, cols: [['family', 'Family name'], ['given', 'Given name(s)'], ['dob', 'Date of birth', 'date'], ['rel', 'Relationship']] },
  relativesB: { max: 4, cols: [['family', 'Family name'], ['given', 'Given name(s)'], ['dob', 'Date of birth', 'date'], ['pob', 'Place of birth'], ['marital', 'Marital status'], ['rel', 'Relationship'], ['address', 'Current address']] },
  visits: { max: 5, cols: [['from', 'From', 'date'], ['to', 'To', 'date'], ['who', 'Who travelled to visit whom?'], ['same', 'Stayed together?', 'yn'], ['where', 'Where did you stay?']] },
  knowers: { max: 5, cols: [['family', 'Family name'], ['given', 'Given name(s)'], ['related', 'Related to sponsor or applicant?'], ['rel', 'Relationship'], ['met', 'Date they met you', 'date']] },
  ceremonies: { max: 5, cols: [['date', 'Date', 'date'], ['desc', 'Ceremony or event'], ['location', 'Location'], ['guests', 'Guests'], ['officiant', 'Who performed it']] },
};

const fileName = (v) => `${['IMM5532', v.sponsor?.given, v.sponsor?.family].map((x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')).filter(Boolean).join('_').slice(0, 80)}.pdf`;
const getP = (o, p) => p.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
function setP(o, p, val) {
  const ks = p.split('.'); let x = o;
  ks.slice(0, -1).forEach((k, i) => { if (x[k] == null || typeof x[k] !== 'object') x[k] = /^\d+$/.test(ks[i + 1]) ? [] : {}; x = x[k]; });
  x[ks[ks.length - 1]] = val;
}
const split = (full) => { const w = String(full || '').trim().split(/\s+/).filter(Boolean); return w.length > 1 ? { family: w[w.length - 1].toUpperCase(), given: w.slice(0, -1).join(' ') } : { family: (w[0] || '').toUpperCase(), given: '' }; };
const iso = (d) => (/^\d{4}-\d{2}-\d{2}/.test(String(d || '')) ? String(d).slice(0, 10) : '');
const ym = (d) => (/^\d{4}-\d{2}/.test(String(d || '')) ? String(d).slice(0, 7) : '');
const who = (c) => { if (!c) return {}; const pf = c.profile || {}, n = split(c.full_name); return { family: (pf.family_name || n.family || '').toUpperCase(), given: pf.given_names || n.given, dob: iso(c.date_of_birth), uci: pf.uci || '' }; };
const EDU = [['', '—'], ['elementary', 'Elementary/primary'], ['secondary', 'Secondary/high school'], ['college', 'College/university'], ['post', 'Post-graduate']];

/** First answers: the sponsor's work, schooling and addresses; the couple's details from their files. */
export function prefill(c, sp, spFile) {
  const s = sp?.profile || {}, h = spFile?.history || {}, fiveAgo = `${new Date().getFullYear() - 5}-01`;
  const recent = (r) => !r.to || ym(r.to) >= fiveAgo;
  const edu = (s.education || []).map((e) => String(e.credential || '').toLowerCase());
  let level = edu.some((x) => /master|phd|doctor|post.?grad/.test(x)) ? 'post' : edu.some((x) => /bachelor|degree|diploma|college|univ|bsc|ba\b/.test(x)) ? 'college' : edu.length ? 'secondary' : '';
  // Questionnaire answers: the applicant's account of the relationship first, the sponsor's where the applicant left it empty.
  const a = c?.profile || {}, R = { ...(s.relationship || {}), ...Object.fromEntries(Object.entries(a.relationship || {}).filter(([, x]) => String(x || '').trim())) };
  const list = (o, k) => (Array.isArray(o[k]) ? o[k] : []);
  const yes = (x) => (x === 'Yes' ? 'yes' : x === 'No' ? 'no' : '');
  const se = s.edu || {}, hi = String(se.highest || '');
  if (hi) level = /master|doctor/i.test(hi) ? 'post' : /college|bachelor|trade/i.test(hi) ? 'college' : /secondary/i.test(hi) ? 'secondary' : /primary/i.test(hi) ? 'elementary' : level;
  const years = ['elementary', 'secondary', 'university', 'trade'].reduce((t, k) => t + (Number(se[k]) || 0), 0);
  const prev = (o) => list(o, 'previous_relationships').map((r) => ({ ...split(r.name), dob: iso(r.dob), from: ym(r.from), to: ym(r.to), end: ym(r.to) }));
  const prevA = prev(s), prevB = prev(a), unders = list(s, 'past_sponsorships').map((r) => ({ ...split(r.name), dob: iso(r.dob), role: 'Sponsor' }));
  const visits = (list(a, 'rel_visits').length ? list(a, 'rel_visits') : list(s, 'rel_visits')).map((r) => ({ from: iso(r.from), to: iso(r.to), who: r.what || '', same: '', where: r.place || '' }));
  const lives = s.sponsor?.lives_in_canada;
  return {
    sponsor: who(sp), pa: who(c),
    yn: { inCanada: yes(lives) || (sp && /^\s*canada\s*$/i.test(sp.country || '') ? 'yes' : ''), arranged: yes(R.arranged), pastUndertaking: unders.length ? 'yes' : '',
      prevRelA: prevA.length ? 'yes' : '', prevRelB: prevB.length ? 'yes' : '', visited: visits.length ? 'yes' : '' },
    text: { metWhere: [R.first_meeting, R.first_meeting_place].filter(Boolean).join(', '), metHow: R.how_met || '', togetherSince: R.lived_together || '', notTogetherWhy: R.apart_why || '',
      languages: R.language || '', communication: R.contact_how || '', more: R.plans || '' },
    employment: (s.work || []).filter(recent).map((r) => ({ from: ym(r.from), to: ym(r.to), employer: [r.employer, r.city, r.country].filter(Boolean).join(', '), occupation: r.activity || '', income: '' })),
    undertakings: unders, dependants: [], edu: { level, years: years || '' },
    addresses: (h.addresses || []).length ? h.addresses.filter(recent).map((r) => ({ from: ym(r.from), to: ym(r.to), street: r.address || '', city: r.city || '', province: '', postal: '', country: r.country || '' }))
      : list(s, 'addresses').filter(recent).map((r) => ({ from: ym(r.from), to: ym(r.to), street: r.street || '', city: r.city || '', province: r.province || '', postal: r.postal || '', country: r.country || '' })),
    prevA, prevB, relatedB: [], relativesB: [], visits, knowers: [], ceremonies: R.ceremony || R.married ? [{ date: '', desc: R.ceremony || 'Wedding', location: R.married || '', guests: '', officiant: '' }] : [],
  };
}
function shape(v) {
  v = v && typeof v === 'object' ? v : {};
  for (const k of ['sponsor', 'pa', 'yn', 'text', 'edu']) if (!v[k] || typeof v[k] !== 'object') v[k] = {};
  for (const k of Object.keys(T)) if (!Array.isArray(v[k])) v[k] = [];
  return v;
}

export async function render5532(el, d, { setTitle, reload } = {}) {
  setTitle?.(`IMM 5532 · ${d.contacts?.full_name || ''}`);
  const done = d.status === 'approved', edit = can('documents.upload') && d.status === 'review';
  let v = d.values && Object.keys(d.values).length ? d.values : null, fresh = false, noSponsor = false;
  if (!v) {
    const [{ data: c }, { data: f }] = await Promise.all([
      db.from('contacts').select('id, full_name, date_of_birth, country, profile').eq('id', d.contact_id).single(),
      db.from('client_files').select('sponsor_contact_id').eq('contact_id', d.contact_id).maybeSingle()]);
    let spId = f?.sponsor_contact_id;
    if (!spId) { const { data: j } = await db.from('contacts').select('id').eq('file_of', d.contact_id).eq('file_role', 'sponsor').limit(1); spId = j?.[0]?.id; }
    let sp = null, spFile = null;
    if (spId) [{ data: sp }, { data: spFile }] = await Promise.all([db.from('contacts').select('id, full_name, date_of_birth, country, profile').eq('id', spId).single(), db.from('client_files').select('history').eq('contact_id', spId).maybeSingle()]);
    noSponsor = !sp; v = prefill(c || {}, sp, spFile); fresh = true;
  }
  v = shape(v);
  const dis = edit ? '' : 'disabled';
  const inp = (p, label, type = 'text', hint = '') => `<div class="field"><label>${esc(label)}${hint ? ` <small class="dk-muted">${esc(hint)}</small>` : ''}</label><input class="input" data-p="${p}" type="${type}" value="${esc(getP(v, p) || '')}" ${dis} maxlength="300"></div>`;
  const area = (k, label) => `<div class="field s5-wide"><label>${esc(label)}</label><textarea class="input" data-p="text.${k}" rows="2" ${dis}>${esc(v.text[k] || '')}</textarea></div>`;
  const yn = (k, q) => `<div class="s5-q ${v.yn[k] ? '' : 'open'}"><span>${esc(q)}</span><span class="s5-yn">
      <label class="row" style="gap:5px"><input type="radio" name="yn_${k}" data-yn="${k}" value="yes" ${v.yn[k] === 'yes' ? 'checked' : ''} ${dis}> Yes</label>
      <label class="row" style="gap:5px"><input type="radio" name="yn_${k}" data-yn="${k}" value="no" ${v.yn[k] === 'no' ? 'checked' : ''} ${dis}> No</label></span></div>`;
  const cell = (p, type) => type === 'yn' ? `<select class="input" data-p="${p}" ${dis}><option value="">—</option><option value="yes" ${getP(v, p) === 'yes' ? 'selected' : ''}>Yes</option><option value="no" ${getP(v, p) === 'no' ? 'selected' : ''}>No</option></select>`
    : `<input class="input" data-p="${p}" type="${type === 'date' ? 'date' : 'text'}" value="${esc(getP(v, p) || '')}" ${type === 'ym' ? 'placeholder="YYYY-MM"' : ''} ${dis} maxlength="300">`;
  const tbl = (k) => { const t = T[k], list = v[k]; return `<div class="table-wrap"><table class="t s5-t"><thead><tr>${t.cols.map(([, l]) => `<th>${esc(l)}</th>`).join('')}${edit ? '<th style="width:36px"></th>' : ''}</tr></thead><tbody>
      ${list.map((_, i) => `<tr class="${i >= t.max ? 's5-over' : ''}">${t.cols.map(([c, , ty]) => `<td>${cell(`${k}.${i}.${c}`, ty)}</td>`).join('')}${edit ? `<td><button class="btn btn-ghost btn-sm" data-del="${k}.${i}" title="Remove">${icon('trash')}</button></td>` : ''}</tr>`).join('') || `<tr><td colspan="${t.cols.length + 1}" class="dk-muted" style="font-size:13px">None.</td></tr>`}</tbody></table></div>
      ${list.length > t.max ? `<div class="alert warn" style="margin-top:8px">${icon('info')} The form has ${t.max} rows: the shaded row(s) go on a separate sheet (write the part and question number).</div>` : ''}
      ${edit ? `<button class="btn btn-sm" data-add="${k}" style="margin-top:8px">${icon('plus')} Add row</button>` : ''}`; };
  const card = (title, body, note = '') => `<div class="card" style="margin-top:16px"><div class="card-h"><h3>${title}</h3>${note ? `<small class="dk-muted">${esc(note)}</small>` : ''}</div><div class="card-b">${body}</div></div>`;
  const open = Object.values(v.yn).filter(Boolean).length;

  el.innerHTML = `<style>
    .if-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:14px;color:#fff}.if-head h2{font-family:var(--serif);font-size:26px;margin:2px 0}
    .if-head p{margin:0;color:#E9D8AE}.if-code{font-size:12px;font-weight:800;letter-spacing:.12em;color:#F2C462}
    .if-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:16px;align-items:start;margin-top:14px}
    .if-fields{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}.if-fields .field{margin-bottom:10px}.s5-wide{grid-column:1/-1}
    .s5-t td{padding:4px!important}.s5-t .input{min-width:90px;padding:6px 8px;font-size:13px}.s5-t tr.s5-over td{background:#FFF4D6!important}
    .s5-q{display:grid;grid-template-columns:1fr 150px;gap:10px;align-items:center;border-bottom:1px dotted var(--line);padding:7px 0;font-size:13.5px}.s5-q.open{background:#FFF8E6}.s5-yn{display:flex;gap:12px}
    .s5-part{margin:22px 0 0;color:#fff;font-family:var(--serif);font-size:20px}.s5-part small{display:block;font-family:var(--sans);font-size:12.5px;color:#E9D8AE}
    @media (max-width:700px){.if-grid{grid-template-columns:1fr}.if-fields{grid-template-columns:1fr}.s5-q{grid-template-columns:1fr}}</style>
    <div class="toolbar"><a class="btn btn-sm" href="#/contacts/${d.contact_id}">${icon('arrowL')} ${esc(d.contacts?.full_name || 'Client')}</a>
      ${d.cases ? `<a class="btn btn-sm" href="#/cases/${d.case_id}">${esc(d.cases.case_number)}</a>` : ''}<div class="grow"></div>
      ${edit ? `<button class="btn btn-ghost" id="no">Not needed</button><button class="btn" id="re" title="Start again from the client files">${icon('undo')} Refill from file</button><button class="btn" id="sv">Save</button><button class="btn btn-gold" id="ok">${icon('check')} Approve &amp; create form</button>` : ''}</div>
    <div class="if-head"><div><span class="if-code">IMM 5532</span><h2>Relationship Information and Sponsorship Evaluation</h2><p>${esc(d.contacts?.full_name || '')}${d.edition ? ` · edition ${esc(d.edition)}` : ''}</p></div>
      <span class="badge ${done ? 'b-GREEN' : d.status === 'dismissed' ? '' : 'b-gold'}">${done ? 'Approved and saved' : d.status === 'dismissed' ? 'Not needed' : 'Waiting for your review'}</span></div>
    ${done ? `<div class="alert ok">${icon('check')} Saved in the client's OneDrive (Forms &amp; submissions) as <b>${esc(d.file_name || '')}</b>${d.approved_at ? ` · approved by ${esc(staffName(d.approved_by))} ${esc(fmtDateTime(d.approved_at))}` : ''}.
        <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-sm btn-gold" id="open">${icon('file')} Download to open in Adobe</button><button class="btn btn-sm" id="od">${icon('external')} Show in OneDrive</button></div>
        <small style="display:block;margin-top:6px">IRCC forms only display in Adobe Acrobat or Adobe Reader.</small></div>`
      : `<div class="alert info">${icon('sparkle')} ${fresh ? 'Prepared from the client and sponsor files. ' : ''}${noSponsor ? '<b>No sponsor is linked to this file</b>: choose one under “Sponsor or related party” on the client’s IRCC file tab, then Refill, or type the sponsor’s details below. ' : ''}Answer the relationship questions with the couple, then <b>Approve</b>: IRCC's official form is filled and saved as <b id="fn">${esc(fileName(v))}</b>. Both sign in Adobe. ${open} of 21 yes/no questions answered.</div>`}
    <div class="if-grid">
      <div class="card"><div class="card-h"><h3>Sponsor</h3></div><div class="card-b"><div class="if-fields">${inp('sponsor.family', 'Family name')}${inp('sponsor.given', 'Given name(s)')}${inp('sponsor.dob', 'Date of birth', 'date')}${inp('sponsor.uci', 'Client ID', 'text', 'If known')}</div></div></div>
      <div class="card"><div class="card-h"><h3>Spouse or partner (principal applicant)</h3></div><div class="card-b"><div class="if-fields">${inp('pa.family', 'Family name')}${inp('pa.given', 'Given name(s)')}${inp('pa.dob', 'Date of birth', 'date')}${inp('pa.uci', 'Client ID', 'text', 'If known')}</div></div></div>
    </div>
    <h3 class="s5-part">Part A · About the sponsor<small>Filled out by the sponsor</small></h3>
    ${card('1 · Employment, last five years', tbl('employment'), 'Current employer first, no gaps')}
    ${card('2 · Past sponsorships', yn('pastUndertaking', 'Have you ever signed an undertaking as a sponsor or co-signer?') + tbl('undertakings'))}
    ${card('3 · Other financially dependent people', tbl('dependants'), 'Not already listed above')}
    ${card('4 · Highest level of education', `<div class="if-fields"><div class="field"><label>Level completed</label><select class="input" data-p="edu.level" ${dis}>${EDU.map(([k, l]) => `<option value="${k}" ${v.edu.level === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>${inp('edu.years', 'Years completed', 'number')}</div>`)}
    ${card('5 · Addresses, last five years', tbl('addresses'), 'No P.O. boxes')}
    ${card('6 · Residence in Canada', `${yn('inCanada', 'Do you live in Canada now?')}<div class="if-fields" style="margin-top:10px">${area('lastLive', 'If no: when did you last live in Canada?')}${inp('planReturn', 'When do you plan to return?')}${inp('planLive', 'Where will you live?')}</div>`)}
    ${card('7 · Previous relationships of the sponsor', yn('prevRelA', 'Have you ever been married or in a common-law relationship with another person?') + tbl('prevA'))}
    ${card('8 · Consent to disclose', yn('consentA', 'If there is an investigation into marriage fraud about you, do you consent to IRCC and CBSA releasing the results to your spouse or partner?'))}
    <h3 class="s5-part">Part B · About the spouse or partner<small>Filled out by the principal applicant</small></h3>
    ${card('1 · Related before the relationship', yn('relatedB', 'Before this relationship, was your sponsor related to you in any way?') + tbl('relatedB'))}
    ${card('2 · Relatives living in Canada', tbl('relativesB'), 'Aunts, uncles, cousins … (not family listed in other forms)')}
    ${card('3 · Previous relationships of the applicant', yn('prevRelB', 'Have you ever been married or in a common-law relationship with another person?') + tbl('prevB'))}
    ${card('4 · Consent to disclose', yn('consentB', 'If there is an investigation into marriage fraud about you, do you consent to IRCC and CBSA releasing the results to your sponsor?'))}
    <h3 class="s5-part">Part C · About the relationship<small>Filled out by the sponsor and the principal applicant together</small></h3>
    ${card('1 · First meeting in person', `<div class="if-fields">${area('metWhere', 'Where')}${area('metHow', 'Describe the circumstances of your first meeting')}</div>${yn('introduced', 'Did anyone introduce you?')}<div class="if-fields" style="margin-top:8px">${area('introducedBy', 'If yes, who introduced you?')}</div>`)}
    ${card('2 · Contact before meeting', yn('contactBefore', 'Did you have any contact before you met in person?') + `<div class="if-fields" style="margin-top:8px">${area('contactDetails', 'If yes: who started it, when, and how (phone, letter, email, internet)')}</div>`)}
    ${card('3 · Living together', yn('together', 'Are you living together now?') + `<div class="if-fields" style="margin-top:8px">${area('togetherSince', 'If yes: how long, and the period(s) you have lived together')}${area('notTogetherWhy', 'If no: why not; when and where you lived together in the past')}</div>`)}
    ${card('4 · Visits', yn('visited', 'If you are not living together, have you visited each other during your relationship?') + `<div class="if-fields" style="margin:8px 0">${area('notVisitedWhy', 'If no, explain why not')}</div>` + tbl('visits'))}
    ${card('5–6 · Communication', `<div class="if-fields">${area('languages', 'What language(s) do you use with each other?')}${area('communication', 'How often and how do you communicate when apart?')}</div>`)}
    ${card('7 · Who knows about the relationship', yn('know', 'Do your close friends, family and children know about your relationship?') + `<div class="if-fields" style="margin:8px 0">${area('knowNotWhy', 'If no, explain why not')}</div>` + tbl('knowers'))}
    ${card('8 · Arranged marriage', yn('arranged', 'If you are married: was your marriage arranged?') + `<div class="if-fields" style="margin-top:8px">${area('arrangedHow', 'If yes: by whom, when and where')}</div>`)}
    ${card('9 · Ceremonies and events', yn('ceremony', 'Were there formal ceremonies or events to recognize or celebrate your relationship?') + `<div class="if-fields" style="margin:8px 0">${area('ceremonyNoWhy', 'If no, explain why not')}</div>` + tbl('ceremonies') + `
      <p style="margin:14px 0 4px;font-size:13.5px"><b>Did any of these people go to any of the events?</b></p>
      ${yn('attA', 'a) The applicant’s parent(s)')}${yn('attB', 'b) The applicant’s child(ren), if any')}${yn('attC', 'c) The applicant’s other family members or relatives')}
      ${yn('attD', 'd) The sponsor’s parent(s)')}${yn('attE', 'e) The sponsor’s child(ren), if any')}${yn('attF', 'f) The sponsor’s other family members or relatives')}
      <div class="if-fields" style="margin-top:8px">${area('notAttendedWhy', 'If any of them did not go, explain why')}</div>`)}
    ${card('10–11 · Pregnancy and more information', yn('pregnant', 'Are either of you pregnant?') + `<div class="if-fields" style="margin-top:8px">${inp('dueDate', 'If yes, due date', 'date')}${area('more', 'Is there more information you wish to share to support your relationship?')}</div>`)}`;

  const read = () => {
    el.querySelectorAll('[data-p]').forEach((i) => setP(v, i.dataset.p, i.value.trim()));
    el.querySelectorAll('[data-yn]:checked').forEach((i) => (v.yn[i.dataset.yn] = i.value));
    const f = el.querySelector('#fn'); if (f) f.textContent = fileName(v); return v;
  };
  el.addEventListener('input', read); el.addEventListener('change', read);
  const save = async () => { read(); const { error: e } = await db.from('ircc_form_drafts').update({ values: v }).eq('id', d.id); if (e) throw e; };
  const again = () => (reload ? reload() : render5532(el, { ...d, values: v }, { setTitle }));
  el.querySelectorAll('[data-add]').forEach((b) => (b.onclick = async () => { read(); v[b.dataset.add].push({}); try { await save(); again(); } catch (e) { fail(e); } }));
  el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => { read(); const [k, i] = b.dataset.del.split('.'); v[k].splice(+i, 1); try { await save(); again(); } catch (e) { fail(e); } }));
  el.querySelector('#sv')?.addEventListener('click', async () => { try { await save(); toast('Saved'); } catch (e) { fail(e); } });
  el.querySelector('#re')?.addEventListener('click', async () => {
    if (!(await confirmBox('Refill from the client files', 'Replace these answers with what is in the client and sponsor files now? Answers given here (including the relationship questions) are lost.', 'Refill'))) return;
    const { error: e } = await db.from('ircc_form_drafts').update({ values: {} }).eq('id', d.id); if (e) return fail(e);
    reload ? reload() : render5532(el, { ...d, values: {} }, { setTitle });
  });
  el.querySelector('#no')?.addEventListener('click', async () => {
    if (!(await confirmBox('Not needed', 'Mark this IMM 5532 as not needed? You can prepare a new one later.', 'Not needed'))) return;
    const { error: e } = await db.from('ircc_form_drafts').update({ status: 'dismissed' }).eq('id', d.id); if (e) return fail(e);
    toast('Marked as not needed'); reload?.();
  });
  el.querySelector('#ok')?.addEventListener('click', async (e) => {
    const b = e.currentTarget, old = b.innerHTML;
    read();
    if (!v.sponsor.family || !v.pa.family) return fail(new Error('Add the sponsor’s and the spouse or partner’s family names.'));
    const left = 21 - Object.values(v.yn).filter(Boolean).length;
    if (left && !(await confirmBox('Some questions are not answered', `${left} yes/no question(s) are still blank. They can be answered in Adobe, but IRCC returns incomplete forms. Fill the form anyway?`, 'Fill anyway'))) return;
    if (!(await (await import('./ircc-fill.js')).checkRequired(d, v))) return;
    if (!(await confirmBox('Approve IMM 5532', `Fill IRCC's official IMM 5532 with these answers and save it in ${d.contacts?.full_name || 'the client'}'s OneDrive as ${fileName(v)}?`, 'Approve & create'))) return;
    b.disabled = true; b.innerHTML = 'Filling IRCC’s form…';
    try { await save(); const r = await callFn('files', { action: 'fill_ircc_form', draft_id: d.id, values: v }); toast(`Saved as ${r.name}`); reload?.(); }
    catch (err) { fail(err); b.disabled = false; b.innerHTML = old; }
  });
  el.querySelector('#open')?.addEventListener('click', async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try { const r = await callFn('files', { action: 'open', id: d.document_id }); const a = document.createElement('a'); a.href = r.url; a.download = d.file_name || 'IMM5532.pdf'; a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
      toast('Downloading. Open it with Adobe Acrobat'); } catch (err) { fail(err); }
    b.disabled = false;
  });
  el.querySelector('#od')?.addEventListener('click', async () => {
    const w = window.open('about:blank', '_blank');
    try { const r = await callFn('files', { action: 'open', id: d.document_id }); if (w) w.location = r.web_url || r.url; } catch (err) { w?.close(); fail(err); }
  });
}
