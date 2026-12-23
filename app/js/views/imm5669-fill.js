// Review and fill IRCC's IMM 5669 (Schedule A, Background/Declaration). The draft starts from the client file: names
// and date of birth, parents from the questionnaire's family list, education and work from the questionnaire, the
// personal history, addresses and background answers kept on the client's IRCC file tab. Background questions are only
// pre-answered "No" when the client already said no; anything else is left for staff to answer. Approve fills IRCC's
// official PDF and saves it in the client's OneDrive as IMM5669_Given_Family.pdf. Signing happens in Adobe.
import { db, can, esc, icon, fmtDateTime, toast, fail, callFn, confirmBox, staffName } from '../core.js';

const Q = [
  ['a', 'been convicted of a crime or offence in Canada for which a pardon has not been granted?'],
  ['b', 'been convicted of, or are you currently charged with, on trial for, or party to a crime or offence, or subject of any criminal proceedings in any other country or territory?'],
  ['c', 'made previous claims for refugee protection in Canada or at a Canadian visa office abroad, in any other country or territory, or with the UNHCR?'],
  ['d', 'been refused refugee status, an immigrant or permanent resident visa (including a CSQ or a Provincial Nominee application) or a visitor or temporary resident visa, to Canada or any other country or territory?'],
  ['e', 'been refused admission to, or ordered to leave, Canada or any other country or territory?'],
  ['f', 'been involved in an act of genocide, a war crime or in the commission of a crime against humanity?'],
  ['g', 'used, planned or advocated the use of armed struggle or violence to reach political, religious or social objectives?'],
  ['h', 'been associated with a group that used, uses, advocated or advocates the use of armed struggle or violence to reach political, religious or social objectives?'],
  ['i', 'been a member of an organization that is or was engaged in an activity that is part of a pattern of criminal activity?'],
  ['j', 'been detained, incarcerated or put in jail?'],
  ['k', 'had any serious disease or physical or mental disorder?'],
];
const TABLES = {
  education: { title: 'Education', max: 5, cols: [['school', 'Name of institution'], ['city', 'City and country'], ['cert', 'Certificate or diploma'], ['field', 'Field of study']] },
  history: { title: 'Personal history', max: 5, note: 'Since age 18 or the last 10 years, whichever is shorter. No gaps: include unemployment, study, travel and time at home. Most recent first.',
    cols: [['activity', 'Activity'], ['city', 'City or town and country'], ['status', 'Status in country'], ['employer', 'Company, employer, school or facility']] },
  memberships: { title: 'Membership in organizations', max: 4, note: 'Political, social, youth or student organizations, trade unions, professional associations.',
    cols: [['org', 'Name of organization'], ['type', 'Type of organization'], ['position', 'Activities or positions held'], ['city', 'City and country']] },
  government: { title: 'Government positions', max: 4, note: 'Civil servant, judge, police officer, mayor, member of parliament, hospital administrator, employee in a security organization, etc.',
    cols: [['jurisdiction', 'Country and level of jurisdiction'], ['dept', 'Department or branch'], ['position', 'Activities or positions held']] },
  addresses: { title: 'Addresses', max: 10, note: 'Since age 18 or the last 10 years. No gaps. Most recent first.',
    cols: [['street', 'Street and number'], ['city', 'City or town'], ['province', 'Province, state or district'], ['postal', 'Postal code'], ['country', 'Country']] },
};
const MIL = [['branch', 'Branch, unit numbers, commanding officers'], ['rank', 'Rank(s)'], ['combat', 'Dates and places of active combat'], ['reason', 'Reason service ended']];

const fileName = (v) => `${['IMM5669', v.given, v.family].map((x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')).filter(Boolean).join('_').slice(0, 80)}.pdf`;
const getP = (o, p) => p.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
function setP(o, p, val) {
  const ks = p.split('.'); let x = o;
  ks.slice(0, -1).forEach((k, i) => { if (x[k] == null || typeof x[k] !== 'object') x[k] = /^\d+$/.test(ks[i + 1]) ? [] : {}; x = x[k]; });
  x[ks[ks.length - 1]] = val;
}
const split = (full) => { const w = String(full || '').trim().split(/\s+/).filter(Boolean); return w.length > 1 ? { family: w[w.length - 1].toUpperCase(), given: w.slice(0, -1).join(' ') } : { family: (w[0] || '').toUpperCase(), given: '' }; };
const iso = (d) => (/^\d{4}-\d{2}-\d{2}/.test(String(d || '')) ? String(d).slice(0, 10) : '');
const ym = (d) => (/^\d{4}-\d{2}/.test(String(d || '')) ? String(d).slice(0, 7) : '');
const place = (...x) => x.filter(Boolean).join(', ');

/** First answers, from the client file, the questionnaire and the IRCC file tab. */
export function prefill(c, file) {
  const pf = c.profile || {}, nm = split(c.full_name), h = (file && file.history) || {};
  const bgQ = pf.background || {}, bgF = h.background || {};
  const said = (k) => bgF[k] || (bgQ[k] ? String(bgQ[k]).toLowerCase() : '');
  const no = (...ks) => (ks.every((k) => said(k) === 'no') ? 'no' : '');
  const fam = Array.isArray(pf.family_members) ? pf.family_members : [];
  const parent = (rel) => { const m = fam.find((x) => String(x.relationship || '').toLowerCase() === rel); if (!m) return {}; return { ...split(m.name), dob: iso(m.dob), city: m.birth_city || '', country: m.birth_country || '', dead: m.deceased === 'Yes', death: iso(m.death_date) }; };
  const acts = (h.activities || []).length ? h.activities.map((r) => ({ from: ym(r.from), to: ym(r.to), activity: r.activity || '', city: place(r.city, r.country), status: r.status || '', employer: r.org || '' }))
    : (pf.work || []).map((r) => ({ from: ym(r.from), to: ym(r.to), activity: r.activity || '', city: place(r.city, r.country), status: r.status || '', employer: r.employer || '' }));
  const rows = (k) => (Array.isArray(pf[k]) ? pf[k] : []);
  // Military service grouped by country (the form has two country blocks).
  const mil = [];
  for (const r of rows('military')) { let g = mil.find((x) => x.country === (r.country || '')); if (!g && mil.length < 2) mil.push(g = { country: r.country || '', rows: [] }); g?.rows.push({ from: ym(r.from), to: ym(r.to), branch: r.branch || '', rank: r.rank || '', combat: r.combat || '', reason: r.ended || '' }); }
  while (mil.length < 2) mil.push({ country: '', rows: [] });
  const ed = pf.edu || {};
  return {
    who: 'pa', uci: pf.uci || '',
    family: (pf.family_name || nm.family || '').toUpperCase(), given: pf.given_names || nm.given, native_name: pf.native_name || '', dob: iso(c.date_of_birth),
    father: parent('father'), mother: parent('mother'),
    bg: { a: no('criminal'), b: no('criminal'), c: '', d: no('refused'), e: no('refused'), f: no('war'), g: '', h: '', i: '', j: no('detained'), k: no('medical') },
    bg_details: bgQ.details || '',
    years: { elementary: ed.elementary || '', secondary: ed.secondary || '', university: ed.university || '', trade: ed.trade || '' },
    education: (pf.education || []).map((r) => ({ from: ym(r.from), to: ym(r.to), school: r.school || '', city: place(r.city, r.country), cert: r.credential || '', field: r.field || '' })),
    history: acts,
    memberships: rows('organizations').map((r) => ({ from: ym(r.from), to: ym(r.to), org: r.name || '', type: r.type || '', position: r.role || '', city: r.place || '' })),
    government: rows('government').map((r) => ({ from: ym(r.from), to: ym(r.to), jurisdiction: r.country || '', dept: r.department || '', position: r.position || '' })),
    military: mil,
    addresses: (h.addresses || []).length ? h.addresses.map((r) => ({ from: ym(r.from), to: ym(r.to), street: r.address || '', city: r.city || '', province: '', postal: '', country: r.country || '' }))
      : rows('addresses').map((r) => ({ from: ym(r.from), to: ym(r.to), street: r.street || '', city: r.city || '', province: r.province || '', postal: r.postal || '', country: r.country || '' })),
  };
}
function shape(v) {
  v = v && typeof v === 'object' ? v : {};
  for (const k of ['father', 'mother', 'bg', 'years']) if (!v[k] || typeof v[k] !== 'object') v[k] = {};
  for (const k of Object.keys(TABLES)) if (!Array.isArray(v[k])) v[k] = [];
  if (!Array.isArray(v.military)) v.military = [];
  while (v.military.length < 2) v.military.push({});
  v.military.forEach((m) => { if (!Array.isArray(m.rows)) m.rows = []; });
  return v;
}

export async function render5669(el, d, { setTitle, reload } = {}) {
  setTitle?.(`IMM 5669 · ${d.contacts?.full_name || ''}`);
  const done = d.status === 'approved', edit = can('documents.upload') && d.status === 'review';
  let v = d.values && Object.keys(d.values).length ? d.values : null, fresh = false;
  if (!v) {
    const [{ data: c }, { data: f }] = await Promise.all([
      db.from('contacts').select('id, full_name, date_of_birth, profile').eq('id', d.contact_id).single(),
      db.from('client_files').select('history').eq('contact_id', d.contact_id).maybeSingle()]);
    v = prefill(c || {}, f); fresh = true;
  }
  v = shape(v);
  const dis = edit ? '' : 'disabled';
  const inp = (p, label, type = 'text', hint = '') => `<div class="field"><label>${esc(label)}${hint ? ` <small class="dk-muted">${esc(hint)}</small>` : ''}</label><input class="input" data-p="${p}" type="${type}" value="${esc(getP(v, p) || '')}" ${dis} maxlength="300"></div>`;
  const cell = (p, type = 'text', ph = '') => `<input class="input" data-p="${p}" type="${type}" value="${esc(getP(v, p) || '')}" placeholder="${ph}" ${dis} maxlength="200">`;
  const tbl = (path, list, cols, max) => `<div class="table-wrap"><table class="t s5-t"><thead><tr><th style="width:96px">From</th><th style="width:96px">To</th>${cols.map(([, l]) => `<th>${esc(l)}</th>`).join('')}${edit ? '<th style="width:36px"></th>' : ''}</tr></thead><tbody>
      ${list.map((_, i) => `<tr class="${i >= max ? 's5-over' : ''}"><td>${cell(`${path}.${i}.from`, 'text', 'YYYY-MM')}</td><td>${cell(`${path}.${i}.to`, 'text', 'YYYY-MM')}</td>${cols.map(([k]) => `<td>${cell(`${path}.${i}.${k}`)}</td>`).join('')}
        ${edit ? `<td><button class="btn btn-ghost btn-sm" data-del="${path}.${i}" title="Remove">${icon('trash')}</button></td>` : ''}</tr>`).join('') || `<tr><td colspan="${cols.length + 3}" class="dk-muted" style="font-size:13px">None.</td></tr>`}</tbody></table></div>
      ${list.length > max ? `<div class="alert warn" style="margin-top:8px">${icon('info')} The form has ${max} rows: the ${list.length - max} shaded row(s) are not printed on it. Put them on a separate sheet with the applicant's name and the form's title, as IRCC asks.</div>` : ''}
      ${edit ? `<button class="btn btn-sm" data-add="${path}" style="margin-top:8px">${icon('plus')} Add row</button>` : ''}`;
  const parent = (k, title, famLabel) => `<div class="card"><div class="card-h"><h3>${title}</h3></div><div class="card-b"><div class="if-fields">
      ${inp(`${k}.family`, famLabel)}${inp(`${k}.given`, 'Given name(s)')}${inp(`${k}.dob`, 'Date of birth', 'date')}${inp(`${k}.city`, 'Town or city of birth')}
      ${inp(`${k}.country`, 'Country or territory of birth')}${inp(`${k}.death`, 'Date of death, if deceased', 'date', getP(v, `${k}.dead`) && !getP(v, `${k}.death`) ? 'Deceased: add the date' : '')}</div></div></div>`;
  const open = Q.filter(([q]) => !v.bg[q]).length;

  el.innerHTML = `<style>
    .if-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:14px;color:#fff}.if-head h2{font-family:var(--serif);font-size:26px;margin:2px 0}
    .if-head p{margin:0;color:#E9D8AE}.if-code{font-size:12px;font-weight:800;letter-spacing:.12em;color:#F2C462}
    .if-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:16px;align-items:start;margin-top:14px}
    .if-fields{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}.if-fields .field{margin-bottom:10px}
    .s5-wide{grid-column:1/-1}.s5-t td{padding:4px!important}.s5-t .input{min-width:90px;padding:6px 8px;font-size:13px}.s5-t tr.s5-over td{background:#FFF4D6!important}
    .s5-q{display:grid;grid-template-columns:28px 1fr 150px;gap:10px;align-items:center;border-bottom:1px dotted var(--line);padding:7px 0;font-size:13.5px}.s5-q b{color:var(--navy)}
    .s5-q.open{background:#FFF8E6}.s5-yn{display:flex;gap:12px}
    @media (max-width:700px){.if-grid{grid-template-columns:1fr}.if-fields{grid-template-columns:1fr}.s5-q{grid-template-columns:24px 1fr}.s5-yn{grid-column:2}}</style>
    <div class="toolbar"><a class="btn btn-sm" href="#/contacts/${d.contact_id}">${icon('arrowL')} ${esc(d.contacts?.full_name || 'Client')}</a>
      ${d.cases ? `<a class="btn btn-sm" href="#/cases/${d.case_id}">${esc(d.cases.case_number)}</a>` : ''}<div class="grow"></div>
      ${edit ? `<button class="btn btn-ghost" id="no">Not needed</button><button class="btn" id="re" title="Start again from the client file and questionnaire">${icon('undo')} Refill from file</button><button class="btn" id="sv">Save</button><button class="btn btn-gold" id="ok">${icon('check')} Approve &amp; create form</button>` : ''}</div>
    <div class="if-head"><div><span class="if-code">IMM 5669</span><h2>Schedule A · Background/Declaration</h2><p>${esc(d.contacts?.full_name || '')}${d.edition ? ` · edition ${esc(d.edition)}` : ''}</p></div>
      <span class="badge ${done ? 'b-GREEN' : d.status === 'dismissed' ? '' : 'b-gold'}">${done ? 'Approved and saved' : d.status === 'dismissed' ? 'Not needed' : 'Waiting for your review'}</span></div>
    ${done ? `<div class="alert ok">${icon('check')} Saved in the client's OneDrive (Forms &amp; submissions) as <b>${esc(d.file_name || '')}</b>${d.approved_at ? ` · approved by ${esc(staffName(d.approved_by))} ${esc(fmtDateTime(d.approved_at))}` : ''}.
        <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-sm btn-gold" id="open">${icon('file')} Download to open in Adobe</button><button class="btn btn-sm" id="od">${icon('external')} Show in OneDrive</button></div>
        <small style="display:block;margin-top:6px">IRCC forms only display in Adobe Acrobat or Adobe Reader. In a browser they look blank or show "Please wait…", even though they are filled.</small></div>`
      : `<div class="alert info">${icon('sparkle')} ${fresh ? 'Prepared from the client file, their questionnaire and the IRCC file tab. ' : ''}Check every answer, then <b>Approve</b>: IRCC's current official form is filled and saved in the client's OneDrive as <b id="fn">${esc(fileName(v))}</b>. The applicant signs page 4 in Adobe.
        A Schedule A is needed for the principal applicant and for the spouse or partner and each dependent child 18 or older.</div>`}
    <div class="if-grid">
      <div class="card"><div class="card-h"><h3>1–3 · Applicant</h3></div><div class="card-b"><div class="if-fields">
        <div class="field"><label>This form is for</label><select class="input" data-p="who" ${dis}><option value="pa" ${v.who !== 'spouse' ? 'selected' : ''}>The principal applicant</option><option value="spouse" ${v.who === 'spouse' ? 'selected' : ''}>Spouse, partner or dependent child 18+</option></select></div>
        ${inp('uci', 'Client ID / UCI', 'text', 'If known')}${inp('family', 'Family name')}${inp('given', 'Given name(s)')}${inp('dob', 'Date of birth', 'date')}
        ${inp('native_name', 'Full name in native language or script', 'text', 'e.g. Ge’ez, Arabic')}</div></div></div>
      ${parent('father', '4 · Father', 'Family name')}
      ${parent('mother', '5 · Mother', 'Family name at birth')}
      <div class="card"><div class="card-h"><h3>Education · years of school</h3></div><div class="card-b"><div class="if-fields">
        ${inp('years.elementary', 'Elementary / primary', 'number')}${inp('years.secondary', 'Secondary / high school', 'number')}${inp('years.university', 'University / college', 'number')}${inp('years.trade', 'Trade or other post-secondary', 'number')}</div></div></div>
    </div>
    <div class="card" style="margin-top:16px"><div class="card-h"><h3>6 · Background questions</h3><small class="dk-muted">${open ? `${open} still to answer` : 'All answered'}</small></div><div class="card-b">
      <p style="margin:0 0 8px;font-size:13.5px">Has the applicant, or (for the principal applicant) any family member listed in the application, ever:</p>
      ${Q.map(([q, t]) => `<div class="s5-q ${v.bg[q] ? '' : 'open'}"><b>${q})</b><span>${esc(t)}</span><span class="s5-yn">
        <label class="row" style="gap:5px"><input type="radio" name="bg${q}" data-bg="${q}" value="yes" ${v.bg[q] === 'yes' ? 'checked' : ''} ${dis}> Yes</label>
        <label class="row" style="gap:5px"><input type="radio" name="bg${q}" data-bg="${q}" value="no" ${v.bg[q] === 'no' ? 'checked' : ''} ${dis}> No</label></span></div>`).join('')}
      <div class="field" style="margin-top:10px"><label>If any answer is Yes: details</label><textarea class="input" data-p="bg_details" rows="3" ${dis}>${esc(v.bg_details || '')}</textarea></div></div></div>
    ${Object.entries(TABLES).filter(([k]) => k !== 'addresses').map(([k, t]) => `<div class="card" style="margin-top:16px"><div class="card-h"><h3>${esc(t.title)}</h3>${t.note ? `<small class="dk-muted">${esc(t.note)}</small>` : ''}</div><div class="card-b">${tbl(k, v[k], t.cols, t.max)}</div></div>`).join('')}
    ${[0, 1].map((i) => `<div class="card" style="margin-top:16px"><div class="card-h"><h3>Military and police service · country ${i + 1}</h3><small class="dk-muted">Military, militia, civil defence, police or security service</small></div><div class="card-b">
      <div style="max-width:360px">${inp(`military.${i}.country`, 'Name of country or territory')}</div>${tbl(`military.${i}.rows`, v.military[i].rows, MIL, 6)}</div></div>`).join('')}
    <div class="card" style="margin-top:16px"><div class="card-h"><h3>${TABLES.addresses.title}</h3><small class="dk-muted">${esc(TABLES.addresses.note)}</small></div><div class="card-b">${tbl('addresses', v.addresses, TABLES.addresses.cols, TABLES.addresses.max)}</div></div>`;

  const read = () => {
    el.querySelectorAll('[data-p]').forEach((i) => setP(v, i.dataset.p, i.value.trim()));
    el.querySelectorAll('[data-bg]:checked').forEach((i) => (v.bg[i.dataset.bg] = i.value));
    const f = el.querySelector('#fn'); if (f) f.textContent = fileName(v); return v;
  };
  el.addEventListener('input', read); el.addEventListener('change', read);
  const save = async () => { read(); const { error: e } = await db.from('ircc_form_drafts').update({ values: v }).eq('id', d.id); if (e) throw e; };
  const again = () => (reload ? reload() : render5669(el, { ...d, values: v }, { setTitle }));
  el.querySelectorAll('[data-add]').forEach((b) => (b.onclick = async () => { read(); getP(v, b.dataset.add).push({}); try { await save(); again(); } catch (e) { fail(e); } }));
  el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    read(); const ks = b.dataset.del.split('.'), i = +ks.pop(); getP(v, ks.join('.')).splice(i, 1);
    try { await save(); again(); } catch (e) { fail(e); }
  }));
  el.querySelector('#sv')?.addEventListener('click', async () => { try { await save(); toast('Saved'); } catch (e) { fail(e); } });
  el.querySelector('#re')?.addEventListener('click', async () => {
    if (!(await confirmBox('Refill from the client file', 'Replace these answers with what is in the client file, questionnaire and IRCC file tab now? Changes made here are lost.', 'Refill'))) return;
    const { error: e } = await db.from('ircc_form_drafts').update({ values: {} }).eq('id', d.id); if (e) return fail(e);
    reload ? reload() : render5669(el, { ...d, values: {} }, { setTitle });
  });
  el.querySelector('#no')?.addEventListener('click', async () => {
    if (!(await confirmBox('Not needed', 'Mark this IMM 5669 as not needed? You can prepare a new one later.', 'Not needed'))) return;
    const { error: e } = await db.from('ircc_form_drafts').update({ status: 'dismissed' }).eq('id', d.id); if (e) return fail(e);
    toast('Marked as not needed'); reload?.();
  });
  el.querySelector('#ok')?.addEventListener('click', async (e) => {
    const b = e.currentTarget, old = b.innerHTML;
    read();
    const miss = [['family', 'the applicant’s family name'], ['dob', 'the applicant’s date of birth']].filter(([p]) => !getP(v, p)).map(([, l]) => l);
    if (miss.length) return fail(new Error(`Please add ${miss.join(' and ')}.`));
    const open = Q.filter(([q]) => !v.bg[q]).map(([q]) => q);
    if (open.length) return fail(new Error(`Answer every background question (6 ${open.join(', ')}).`));
    if (Q.some(([q]) => v.bg[q] === 'yes') && !String(v.bg_details || '').trim()) return fail(new Error('A background answer is Yes: add the details.'));
    if (!(await (await import('./ircc-fill.js')).checkRequired(d, v))) return;
    if (!(await confirmBox('Approve IMM 5669', `Fill IRCC's official IMM 5669 with these answers and save it in ${d.contacts?.full_name || 'the client'}'s OneDrive as ${fileName(v)}?`, 'Approve & create'))) return;
    b.disabled = true; b.innerHTML = 'Filling IRCC’s form…';
    try { await save(); const r = await callFn('files', { action: 'fill_ircc_form', draft_id: d.id, values: v }); toast(`Saved as ${r.name}`); reload?.(); }
    catch (err) { fail(err); b.disabled = false; b.innerHTML = old; }
  });
  el.querySelector('#open')?.addEventListener('click', async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try { const r = await callFn('files', { action: 'open', id: d.document_id }); const a = document.createElement('a'); a.href = r.url; a.download = d.file_name || 'IMM5669.pdf'; a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
      toast('Downloading. Open it with Adobe Acrobat'); } catch (err) { fail(err); }
    b.disabled = false;
  });
  el.querySelector('#od')?.addEventListener('click', async () => {
    const w = window.open('about:blank', '_blank');
    try { const r = await callFn('files', { action: 'open', id: d.document_id }); if (w) w.location = r.web_url || r.url; } catch (err) { w?.close(); fail(err); }
  });
}
