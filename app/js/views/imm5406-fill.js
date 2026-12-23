// Review and fill IRCC's IMM 5406 (Additional Family Information). The draft starts from the client file: the client's
// own details, and the family list from the client questionnaire (spouse or partner, parents, children, brothers and
// sisters). Every answer is checked and edited here; Approve fills IRCC's official PDF and saves it in the client's
// OneDrive (Forms & submissions) as IMM5406_Given_Family.pdf. The applicant signs and dates it in Adobe.
import { db, can, esc, icon, fmtDateTime, toast, fail, callFn, confirmBox, staffName } from '../core.js';

const MARITAL = ['Single', 'Married', 'Common-law', 'Conjugal', 'Legally separated', 'Divorced', 'Annulled marriage', 'Widowed', 'Unknown'];
const CHILD_REL = ['Son', 'Daughter', 'Step-son', 'Step-daughter', 'Adopted son', 'Adopted daughter'];
const SIB_REL = ['Brother', 'Sister', 'Half brother', 'Half sister', 'Step-brother', 'Step-sister'];

const fileName = (v) => `${['IMM5406', v.app?.given, v.app?.family].map((x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')).filter(Boolean).join('_').slice(0, 80)}.pdf`;
const getP = (o, p) => p.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
function setP(o, p, val) {
  const ks = p.split('.'); let x = o;
  ks.slice(0, -1).forEach((k, i) => { if (x[k] == null || typeof x[k] !== 'object') x[k] = /^\d+$/.test(ks[i + 1]) ? [] : {}; x = x[k]; });
  x[ks[ks.length - 1]] = val;
}

/** The client file's marital status in the form's words. */
export function marital(x) {
  const s = String(x || '').toLowerCase().replace(/[_-]+/g, ' ').trim();
  if (!s) return '';
  if (s.startsWith('common')) return 'Common-law';
  if (s.includes('separat')) return 'Legally separated';
  if (s.startsWith('annul')) return 'Annulled marriage';
  return MARITAL.find((m) => m.toLowerCase() === s) || '';
}
const split = (full) => { const w = String(full || '').trim().split(/\s+/).filter(Boolean); return w.length > 1 ? { family: w[w.length - 1].toUpperCase(), given: w.slice(0, -1).join(' ') } : { family: (w[0] || '').toUpperCase(), given: '' }; };
const iso = (d) => (/^\d{4}-\d{2}-\d{2}/.test(String(d || '')) ? String(d).slice(0, 10) : '');

/** First answers, from the client file and the questionnaire's family list. */
export function prefill(c) {
  const pf = c.profile || {}, nm = split(c.full_name);
  const v = {
    app: { family: (pf.family_name || nm.family || '').toUpperCase(), given: pf.given_names || nm.given, dob: iso(c.date_of_birth),
      cob: pf.country_of_birth || '', address: [c.address, c.city, c.province, c.country].filter(Boolean).join(', '), marital: marital(pf.marital_status), email: c.email || '' },
    spouse: {}, parents: [{}, {}], children: [], siblings: [],
  };
  for (const m of Array.isArray(pf.family_members) ? pf.family_members : []) {
    const n = split(m.name), p = { ...n, dob: iso(m.dob), cob: m.birth_country || '', address: m.address || '', email: m.email || '', marital: marital(m.marital), deceased: m.deceased === 'Yes' || m.deceased === true };
    const r = String(m.relationship || '').toLowerCase();
    if (r.startsWith('spouse') && !v.spouse.family) v.spouse = p;
    else if (r === 'mother' && !v.parents[0].family) v.parents[0] = p;
    else if (r === 'father' && !v.parents[1].family) v.parents[1] = p;
    else if (r === 'son' || r === 'daughter') v.children.push({ ...p, rel: r === 'son' ? 'Son' : 'Daughter' });
    else if (r === 'brother' || r === 'sister') v.siblings.push({ ...p, rel: r === 'brother' ? 'Brother' : 'Sister' });
  }
  return v;
}
function shape(v) {
  v = v && typeof v === 'object' ? v : {};
  for (const k of ['app', 'spouse']) if (!v[k] || typeof v[k] !== 'object') v[k] = {};
  if (!Array.isArray(v.parents)) v.parents = [];
  while (v.parents.length < 2) v.parents.push({});
  for (const k of ['children', 'siblings']) if (!Array.isArray(v[k])) v[k] = [];
  return v;
}

export async function render5406(el, d, { setTitle, reload } = {}) {
  setTitle?.(`IMM 5406 · ${d.contacts?.full_name || ''}`);
  const done = d.status === 'approved', edit = can('documents.upload') && d.status === 'review';
  let v = d.values && Object.keys(d.values).length ? d.values : null, fresh = false;
  if (!v) {
    const { data: c } = await db.from('contacts').select('id, full_name, date_of_birth, email, address, city, province, country, profile').eq('id', d.contact_id).single();
    v = prefill(c || {}); fresh = true;
  }
  v = shape(v);
  const dis = edit ? '' : 'disabled';
  const inp = (p, label, type = 'text', hint = '') => `<div class="field"><label>${esc(label)}${hint ? ` <small class="dk-muted">${esc(hint)}</small>` : ''}</label><input class="input" data-p="${p}" type="${type}" value="${esc(getP(v, p) || '')}" ${dis} maxlength="300"></div>`;
  const sel = (p, label, opts) => `<div class="field"><label>${esc(label)}</label><select class="input" data-p="${p}" ${dis}><option value="">—</option>${opts.map((o) => `<option ${getP(v, p) === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></div>`;
  const person = (b, opt = {}) => `<div class="if-fields">
      ${opt.rel ? sel(`${b}.rel`, 'Relationship', opt.rel) : ''}
      ${inp(`${b}.family`, 'Family name')}${inp(`${b}.given`, 'Given name(s)')}${inp(`${b}.dob`, 'Date of birth', 'date')}${inp(`${b}.cob`, 'Country or territory of birth')}
      ${sel(`${b}.marital`, 'Marital status', MARITAL)}${inp(`${b}.email`, 'Email address')}
      <div class="field" style="grid-column:1/-1">${inp(`${b}.address`, 'Present address', 'text', opt.dead === false ? '' : 'For someone who has died: the city and date of death')}</div>
      ${opt.dead === false ? '' : `<label class="row" style="gap:8px;margin:0 0 8px"><input type="checkbox" data-p="${b}.deceased" ${getP(v, `${b}.deceased`) ? 'checked' : ''} ${dis}> Deceased</label>`}
      ${opt.inPerson ? `<div class="field" style="grid-column:1/-1"><label>If married: were both of you physically present at the ceremony?</label><select class="input" data-p="${b}.in_person" ${dis}><option value="">—</option><option value="yes" ${getP(v, `${b}.in_person`) === 'yes' ? 'selected' : ''}>Yes</option><option value="no" ${getP(v, `${b}.in_person`) === 'no' ? 'selected' : ''}>No</option></select></div>` : ''}
    </div>`;
  const list = (k, title, rels) => `<div class="card"><div class="card-h"><h3>${title}</h3>${edit ? `<button class="btn btn-sm" data-add="${k}">${icon('plus')} Add</button>` : ''}</div><div class="card-b">
      ${v[k].length ? v[k].map((_, i) => `<div class="if-row"><div class="row" style="justify-content:space-between"><b>${i + 1}.</b>${edit ? `<button class="btn btn-ghost btn-sm" data-del="${k}.${i}" title="Remove">${icon('trash')}</button>` : ''}</div>${person(`${k}.${i}`, { rel: rels })}</div>`).join('')
        : `<p class="dk-muted" style="margin:0;font-size:13px">None listed. IRCC asks for all of them, wherever they live, including step and adopted ${k === 'children' ? 'children' : 'brothers and sisters'}.</p>`}</div></div>`;

  el.innerHTML = `<style>
    .if-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:14px;color:#fff}.if-head h2{font-family:var(--serif);font-size:26px;margin:2px 0}
    .if-head p{margin:0;color:#E9D8AE}.if-code{font-size:12px;font-weight:800;letter-spacing:.12em;color:#F2C462}
    .if-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:16px;align-items:start;margin-top:14px}
    .if-fields{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}.if-fields .field{margin-bottom:10px}
    .if-row{border-top:1px dashed var(--line);padding-top:10px;margin-top:10px}.if-row:first-child{border-top:0;margin-top:0;padding-top:0}
    @media (max-width:700px){.if-grid{grid-template-columns:1fr}.if-fields{grid-template-columns:1fr}}</style>
    <div class="toolbar"><a class="btn btn-sm" href="#/contacts/${d.contact_id}">${icon('arrowL')} ${esc(d.contacts?.full_name || 'Client')}</a>
      ${d.cases ? `<a class="btn btn-sm" href="#/cases/${d.case_id}">${esc(d.cases.case_number)}</a>` : ''}<div class="grow"></div>
      ${edit ? `<button class="btn btn-ghost" id="no">Not needed</button><button class="btn" id="re" title="Start again from the client file and questionnaire">${icon('undo')} Refill from file</button><button class="btn" id="sv">Save</button><button class="btn btn-gold" id="ok">${icon('check')} Approve &amp; create form</button>` : ''}</div>
    <div class="if-head"><div><span class="if-code">IMM 5406</span><h2>Additional Family Information</h2><p>${esc(d.contacts?.full_name || '')}${d.edition ? ` · edition ${esc(d.edition)}` : ''}</p></div>
      <span class="badge ${done ? 'b-GREEN' : d.status === 'dismissed' ? '' : 'b-gold'}">${done ? 'Approved and saved' : d.status === 'dismissed' ? 'Not needed' : 'Waiting for your review'}</span></div>
    ${done ? `<div class="alert ok">${icon('check')} Saved in the client's OneDrive (Forms &amp; submissions) as <b>${esc(d.file_name || '')}</b>${d.approved_at ? ` · approved by ${esc(staffName(d.approved_by))} ${esc(fmtDateTime(d.approved_at))}` : ''}.
        <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-sm btn-gold" id="open">${icon('file')} Download to open in Adobe</button><button class="btn btn-sm" id="od">${icon('external')} Show in OneDrive</button></div>
        <small style="display:block;margin-top:6px">IRCC forms only display in Adobe Acrobat or Adobe Reader. In a browser they look blank or show "Please wait…", even though they are filled.</small></div>`
      : `<div class="alert info">${icon('sparkle')} ${fresh ? 'Prepared from the client file and their questionnaire. ' : ''}Check every answer, then <b>Approve</b>: IRCC's current official form is filled and saved in the client's OneDrive as <b id="fn">${esc(fileName(v))}</b>. Open it in Adobe, click <b>Validate</b>, and have the applicant sign and date Section D.
        Every applicant 18 or older, and the spouse or partner, fills their own IMM 5406.</div>`}
    <div class="if-grid">
      <div class="card"><div class="card-h"><h3>Section A · Applicant</h3></div><div class="card-b">${person('app', { inPerson: true, dead: false })}</div></div>
      <div class="card"><div class="card-h"><h3>Section A · Spouse or common-law partner</h3></div><div class="card-b">${person('spouse', { inPerson: true })}</div></div>
      <div class="card"><div class="card-h"><h3>Section A · Mother</h3></div><div class="card-b">${person('parents.0')}</div></div>
      <div class="card"><div class="card-h"><h3>Section A · Father</h3></div><div class="card-b">${person('parents.1')}</div></div>
      ${list('children', 'Section B · Children', CHILD_REL)}
      ${list('siblings', 'Section C · Brothers and sisters', SIB_REL)}
    </div>`;

  const read = () => {
    el.querySelectorAll('[data-p]').forEach((i) => setP(v, i.dataset.p, i.type === 'checkbox' ? i.checked : i.value.trim()));
    const f = el.querySelector('#fn'); if (f) f.textContent = fileName(v); return v;
  };
  el.addEventListener('input', read);
  const save = async () => { read(); const { error: e } = await db.from('ircc_form_drafts').update({ values: v }).eq('id', d.id); if (e) throw e; };
  const again = () => (reload ? reload() : render5406(el, { ...d, values: v }, { setTitle }));
  el.querySelectorAll('[data-add]').forEach((b) => (b.onclick = async () => { read(); v[b.dataset.add].push({}); try { await save(); again(); } catch (e) { fail(e); } }));
  el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => { read(); const [k, i] = b.dataset.del.split('.'); v[k].splice(+i, 1); try { await save(); again(); } catch (e) { fail(e); } }));
  el.querySelector('#sv')?.addEventListener('click', async () => { try { await save(); toast('Saved'); } catch (e) { fail(e); } });
  el.querySelector('#re')?.addEventListener('click', async () => {
    if (!(await confirmBox('Refill from the client file', 'Replace these answers with what is in the client file and questionnaire now? Changes made here are lost.', 'Refill'))) return;
    const { error: e } = await db.from('ircc_form_drafts').update({ values: {} }).eq('id', d.id); if (e) return fail(e);
    reload ? reload() : render5406(el, { ...d, values: {} }, { setTitle });
  });
  el.querySelector('#no')?.addEventListener('click', async () => {
    if (!(await confirmBox('Not needed', 'Mark this IMM 5406 as not needed? You can prepare a new one later.', 'Not needed'))) return;
    const { error: e } = await db.from('ircc_form_drafts').update({ status: 'dismissed' }).eq('id', d.id); if (e) return fail(e);
    toast('Marked as not needed'); reload?.();
  });
  el.querySelector('#ok')?.addEventListener('click', async (e) => {
    const b = e.currentTarget, old = b.innerHTML;
    read();
    const miss = [['app.family', 'the applicant’s family name'], ['app.dob', 'the applicant’s date of birth']].filter(([p]) => !getP(v, p)).map(([, l]) => l);
    if (miss.length) return fail(new Error(`Please add ${miss.join(' and ')}.`));
    const noRel = [...v.children, ...v.siblings].some((p) => (p.family || p.given) && !p.rel);
    if (noRel) return fail(new Error('Choose the relationship for every child, brother and sister.'));
    if (!(await (await import('./ircc-fill.js')).checkRequired(d, v))) return;
    if (!(await confirmBox('Approve IMM 5406', `Fill IRCC's official IMM 5406 with these answers and save it in ${d.contacts?.full_name || 'the client'}'s OneDrive as ${fileName(v)}?`, 'Approve & create'))) return;
    b.disabled = true; b.innerHTML = 'Filling IRCC’s form…';
    try { await save(); const r = await callFn('files', { action: 'fill_ircc_form', draft_id: d.id, values: v }); toast(`Saved as ${r.name}`); reload?.(); }
    catch (err) { fail(err); b.disabled = false; b.innerHTML = old; }
  });
  el.querySelector('#open')?.addEventListener('click', async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try { const r = await callFn('files', { action: 'open', id: d.document_id }); const a = document.createElement('a'); a.href = r.url; a.download = d.file_name || 'IMM5406.pdf'; a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
      toast('Downloading. Open it with Adobe Acrobat'); } catch (err) { fail(err); }
    b.disabled = false;
  });
  el.querySelector('#od')?.addEventListener('click', async () => {
    const w = window.open('about:blank', '_blank');
    try { const r = await callFn('files', { action: 'open', id: d.document_id }); if (w) w.location = r.web_url || r.url; } catch (err) { w?.close(); fail(err); }
  });
}
