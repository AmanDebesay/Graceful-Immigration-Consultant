// Review a prepared IRCC form (IMM 5476, Use of a Representative) before it is filled.
// Prepared automatically when a client is retained (or with "IMM 5476" on a case), from the client profile, the case and
// the representative details. The RCIC checks and edits every answer here, then Approve fills IRCC's official PDF and
// saves it in the client's OneDrive (Forms & submissions) as IMM5476_Given_Family.pdf. Signing happens in Adobe.
import { db, can, esc, icon, fmtDateTime, toast, fail, callFn, confirmBox, staffName, modal } from '../core.js';

const ACTIONS = [['1', 'Appointing a representative'], ['2', 'Updating the contact information of an appointed representative']];
const A = [
  ['a_family', 'Family name (surname)', 'As shown on the passport or travel document'], ['a_given', 'Given name(s)', 'As shown on the passport'],
  ['a_dob', 'Date of birth', '', 'date'], ['a_email', 'Email address'], ['a_contact_alt', 'If no email: telephone number or address'],
  ['a_app_type', 'Type of application', 'e.g. permanent residence, extension of study permit'], ['a_app_no', 'Application number (if known)'], ['a_uci', 'UCI (if known)'],
];
const B = [
  ['r_family', 'Family name (surname)'], ['r_given', 'Given name(s)'], ['r_cicc', 'CICC membership ID number', 'e.g. R1056136'],
  ['r_org', 'Name of firm or organization'], ['r_unit', 'Apt/Unit'], ['r_street_no', 'Street no.'], ['r_street', 'Street name'], ['r_city', 'City/Town'],
  ['r_province', 'Province/State/Territory', 'e.g. AB'], ['r_postal', 'Postal code', 'A9A 9A9'], ['r_country', 'Country or territory'],
  ['r_phone_cc', 'Phone country code'], ['r_phone', 'Telephone (area code and number)'], ['r_fax_cc', 'Fax country code'], ['r_fax', 'Fax (if any)'], ['r_email', 'Email address'],
];
const fileName = (v) => `${['IMM5476', v.a_given, v.a_family].map((x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')).filter(Boolean).join('_').slice(0, 80)}.pdf`;

export async function render(el, [id], { setTitle } = {}) {
  const { data: d, error } = await db.from('ircc_form_drafts').select('*, contacts(id, full_name), cases(id, case_number)').eq('id', id).single();
  if (error) { el.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
  if (d.code === 'IMM1344') return (await import('./imm1344-fill.js')).render1344(el, d, { setTitle, reload: () => render(el, [id], { setTitle }) });
  if (d.code === 'IMM5532') return (await import('./imm5532-fill.js')).render5532(el, d, { setTitle, reload: () => render(el, [id], { setTitle }) });
  if (d.code === 'IMM5669') return (await import('./imm5669-fill.js')).render5669(el, d, { setTitle, reload: () => render(el, [id], { setTitle }) });
  if (d.code === 'IMM5406') return (await import('./imm5406-fill.js')).render5406(el, d, { setTitle, reload: () => render(el, [id], { setTitle }) });
  if (d.code === 'IMM5670') return (await import('./imm5670-fill.js')).render5670(el, d, { setTitle, reload: () => render(el, [id], { setTitle }) });
  setTitle?.(`IMM 5476 · ${d.contacts?.full_name || ''}`);
  const v = { ...(d.values || {}) }, done = d.status === 'approved', edit = can('documents.upload') && d.status === 'review';
  const field = ([k, label, hint, type]) => `<div class="field"><label>${esc(label)}${hint ? ` <small class="dk-muted">${esc(hint)}</small>` : ''}</label>
    <input class="input" data-k="${k}" type="${type || 'text'}" value="${esc(v[k] || '')}" ${edit ? '' : 'disabled'} maxlength="200"></div>`;
  el.innerHTML = `${CSS}<div class="toolbar"><a class="btn btn-sm" href="#/contacts/${d.contact_id}">${icon('arrowL')} ${esc(d.contacts?.full_name || 'Client')}</a>
      ${d.cases ? `<a class="btn btn-sm" href="#/cases/${d.case_id}">${esc(d.cases.case_number)}</a>` : ''}<div class="grow"></div>
      ${edit ? `<button class="btn btn-ghost" id="no">Not needed</button><button class="btn" id="sv">Save</button><button class="btn btn-gold" id="ok">${icon('check')} Approve &amp; create form</button>` : ''}</div>
    <div class="if-head"><div><span class="if-code">IMM 5476</span><h2>Use of a Representative</h2><p>${esc(d.contacts?.full_name || '')}${d.edition ? ` · edition ${esc(d.edition)}` : ''}</p></div>
      <span class="badge ${done ? 'b-GREEN' : d.status === 'dismissed' ? '' : 'b-gold'}">${done ? 'Approved and saved' : d.status === 'dismissed' ? 'Not needed' : 'Waiting for your review'}</span></div>
    ${done ? `<div class="alert ok">${icon('check')} Saved in the client's OneDrive (Forms &amp; submissions) as <b>${esc(d.file_name || '')}</b>${d.approved_at ? ` · approved by ${esc(staffName(d.approved_by))} ${esc(fmtDateTime(d.approved_at))}` : ''}.
        <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-sm btn-gold" id="open">${icon('file')} Download to open in Adobe</button><button class="btn btn-sm" id="od">${icon('external')} Show in OneDrive</button></div>
        <small style="display:block;margin-top:6px">IRCC forms only display in Adobe Acrobat or Adobe Reader. In a browser or OneDrive's viewer they look blank or show "Please wait…", even though they are filled.</small></div>`
      : `<div class="alert info">${icon('sparkle')} Prepared from the client's profile, their case and your representative details. Check every answer, then <b>Approve</b>: IRCC's current official form is filled and saved in the client's OneDrive as <b id="fn">${esc(fileName(v))}</b>. Open it in Adobe, click <b>Validate</b>, and sign.</div>`}
    <div class="if-grid">
      <div class="card"><div class="card-h"><h3>What you are doing</h3></div><div class="card-b">
        <select class="input" data-k="action" ${edit ? '' : 'disabled'}>${ACTIONS.map(([k, l]) => `<option value="${k}" ${String(v.action || '1') === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <p class="dk-muted" style="font-size:12.5px;margin:8px 0 0">Both are Sections A, B and E of the form. Cancelling or withdrawing a representative is done in Adobe for now.</p></div></div>
      <div class="card"><div class="card-h"><h3>Section A · Applicant</h3></div><div class="card-b if-fields">${A.map(field).join('')}</div></div>
      <div class="card"><div class="card-h"><h3>Section B · Representative (paid, CICC member)</h3><small class="dk-muted">Remembered for the next form</small></div><div class="card-b if-fields">${B.map(field).join('')}</div></div>
      <div class="card"><div class="card-h"><h3>Signatures</h3></div><div class="card-b"><p style="margin:0;font-size:13.5px">After you open the filled form in Adobe and click <b>Validate</b>:
        you sign Section B (question 8), and the applicant signs Section E (and the spouse or partner, for a sponsorship). Then save it back to the client's folder.</p></div></div>
    </div>`;
  const read = () => { el.querySelectorAll('[data-k]').forEach((i) => (v[i.dataset.k] = i.type === 'date' ? i.value : i.value.trim())); const f = el.querySelector('#fn'); if (f) f.textContent = fileName(v); return v; };
  el.addEventListener('input', read);
  const save = async () => { read(); const { error: e } = await db.from('ircc_form_drafts').update({ values: v }).eq('id', id); if (e) throw e; };
  el.querySelector('#sv')?.addEventListener('click', async () => { try { await save(); toast('Saved'); } catch (e) { fail(e); } });
  el.querySelector('#no')?.addEventListener('click', async () => {
    if (!(await confirmBox('Not needed', 'Mark this IMM 5476 as not needed? Its task is closed. You can prepare a new one from the case later.', 'Not needed'))) return;
    const { error: e } = await db.from('ircc_form_drafts').update({ status: 'dismissed' }).eq('id', id); if (e) return fail(e);
    if (d.task_id) await db.from('tasks').update({ done: true, done_at: new Date().toISOString() }).eq('id', d.task_id);
    toast('Marked as not needed'); render(el, [id], { setTitle });
  });
  el.querySelector('#ok')?.addEventListener('click', async (e) => {
    const b = e.currentTarget, old = b.innerHTML;
    read();
    const miss = [['a_family', 'the applicant’s family name'], ['r_family', 'your family name'], ['r_cicc', 'your CICC number']].filter(([k]) => !v[k]).map(([, l]) => l);
    if (miss.length) return fail(new Error(`Please add ${miss.join(', ')}.`));
    if (!(await checkRequired({ id }, v))) return;
    if (!(await confirmBox('Approve IMM 5476', `Fill IRCC's official IMM 5476 with these answers and save it in ${d.contacts?.full_name || 'the client'}'s OneDrive as ${fileName(v)}?`, 'Approve & create'))) return;
    b.disabled = true; b.innerHTML = 'Filling IRCC’s form…';
    try { await save(); const r = await callFn('files', { action: 'fill_ircc_form', draft_id: id, values: v }); toast(`Saved as ${r.name}`); render(el, [id], { setTitle }); }
    catch (err) { fail(err); b.disabled = false; b.innerHTML = old; }
  });
  // Download the PDF (IRCC forms only display in Adobe), or show it in its OneDrive folder
  el.querySelector('#open')?.addEventListener('click', async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try { const r = await callFn('files', { action: 'open', id: d.document_id }); const a = document.createElement('a'); a.href = r.url; a.download = d.file_name || 'IMM5476.pdf'; a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
      toast('Downloading. Open it with Adobe Acrobat'); } catch (err) { fail(err); }
    b.disabled = false;
  });
  el.querySelector('#od')?.addEventListener('click', async () => {
    const w = window.open('about:blank', '_blank');
    try { const r = await callFn('files', { action: 'open', id: d.document_id }); if (w) w.location = r.web_url || r.url; } catch (err) { w?.close(); fail(err); }
  });
}

/** Before approving: fill IRCC's form on the server (nothing saved) and list the answers it requires that are still
 * blank. → true to go on filling, false to go back and fix them. */
export async function checkRequired(d, v) {
  toast('Checking the answers against IRCC’s form…');
  let r;
  try { r = await callFn('files', { action: 'check_ircc_form', draft_id: d.id, values: v }); }
  catch (err) { return confirmBox('Could not check the form', `${err.message || err} Fill the form anyway? Use Validate in Adobe before submitting.`, 'Fill anyway'); }
  const miss = r?.missing || [];
  if (!miss.length) { if (r?.required) toast(`All ${r.required} answers IRCC’s form requires are filled`); return true; }
  const groups = miss.reduce((a, m) => { (a[m.section || 'Form'] = a[m.section || 'Form'] || []).push(m.label); return a; }, {});
  return new Promise((resolve) => modal({ title: `${miss.length} required answer${miss.length > 1 ? 's are' : ' is'} still blank`, icon: 'alert', wide: true,
    body: `<p style="margin-top:0">IRCC’s form marks these as required. Add them here, or they will have to be completed in Adobe before submitting. IRCC returns incomplete applications.</p>
      <div style="max-height:50vh;overflow:auto">${Object.entries(groups).map(([s, l]) => `<p style="margin:10px 0 4px"><b>${esc(s)}</b></p><ul style="margin:0;padding-left:20px">${l.map((x) => `<li style="margin:2px 0">${esc(x)}</li>`).join('')}</ul>`).join('')}</div>
      <p class="dk-muted" style="font-size:12.5px">Answers that are required only after another answer (for example “if yes, give details”) are checked by Adobe’s Validate.</p>`,
    actions: [{ label: 'Fill anyway', onClick: () => resolve(true) }, { label: 'Go back and fix', cls: 'btn-primary', onClick: () => resolve(false) }] }));
}

/** From a case or client page: open the form waiting for review, or prepare one (IMM 5476, IMM 5670, IMM 5406, IMM 5669, IMM 5532 or IMM 1344). */
export async function startForm(contactId, caseId = null, code = 'IMM5476') {
  try { const { data, error } = await db.rpc('ircc_form_draft', { p_contact: contactId, p_case: caseId, p_code: code }); if (error) throw error; location.hash = `#/ircc-fill/${data}`; }
  catch (e) { fail(e); }
}
export const startImm5476 = (contactId, caseId = null) => startForm(contactId, caseId, 'IMM5476');

const CSS = `<style>
.if-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:14px;color:#fff}.if-head h2{font-family:var(--serif);font-size:26px;margin:2px 0}
.if-head p{margin:0;color:#E9D8AE}.if-code{font-size:12px;font-weight:800;letter-spacing:.12em;color:#F2C462}
.if-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:16px;align-items:start;margin-top:14px}
.if-fields{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}.if-fields .field{margin-bottom:10px}
@media (max-width:700px){.if-grid{grid-template-columns:1fr}.if-fields{grid-template-columns:1fr}}
</style>`;
