// Staff agreements: employment agreements for new hires, generated on the letterhead.
// The owner can change every fact (role, address, term, pay, duties, schedules) and even edit the text directly.
import { db, state, esc, icon, fmtDate, timeAgo, modal, confirmBox, toast, fail, rpc, callFn } from '../core.js';
import { fillSignatures, staffCertificate, signaturePad } from '../staff-sign-common.js';
import { render as renderDoc, staffDefaults, ROLE_PRESETS, PROVINCES, docTitle, subtitle, endDate, missing } from '../staff-agreement-template.js';

const BADGE = { draft: '<span class="badge b-gold">Draft</span>', sent: '<span class="badge b-blue">Out for signature</span>', signed: '<span class="badge b-GREEN">Signed</span>', void: '<span class="badge">Void</span>', superseded: '<span class="badge" title="Replaced by an amended version">Replaced</span>' };
const EMPLOYER_KEYS = ['business_name', 'business_address', 'business_phone', 'business_email', 'website', 'rcic_name', 'rcic_id', 'rcic_designation', 'supervisor_name', 'supervisor_id'];

export async function render(el, [id], ctx) {
  if (id) return editor(el, id, ctx);
  const tab = new URLSearchParams(location.hash.split('?')[1] || '').get('tab') === 'files' ? 'files' : 'agr';
  el.innerHTML = `<div class="toolbar"><div class="seg" id="tabs"><button data-t="agr" class="${tab === 'agr' ? 'on' : ''}">${icon('file')} Agreements</button><button data-t="files" class="${tab === 'files' ? 'on' : ''}">${icon('folder')} Staff files</button></div>
      <div class="grow"></div>${tab === 'agr' ? `<button class="btn btn-primary" id="new">${icon('plus')} New staff agreement</button>` : ''}</div><div id="pane"></div>`;
  el.querySelectorAll('#tabs button').forEach((b) => (b.onclick = () => { location.hash = b.dataset.t === 'files' ? '#/staff-agreements?tab=files' : '#/staff-agreements'; }));
  if (tab === 'files') return (await import('./staff-files.js')).render(el.querySelector('#pane'));
  el.querySelector('#pane').innerHTML = `<div class="alert info">Employment and contractor agreements on the company letterhead. Fill in the facts, then <b>Send for e-signature</b>: you sign in the dashboard, the employee signs from a private email link, and every step is recorded. Payroll uses the pay terms of signed agreements.</div>
    <div class="card"><div class="table-wrap" id="list"></div></div>`;
  el.querySelector('#new').onclick = () => newAgreement().catch(fail);
  const { data, error } = await db.from('staff_agreements').select('id, number, employee_name, role_title, status, data, signed_on, updated_at, employee_signed_at, employer_signed_at, viewed_at, sign_method').order('updated_at', { ascending: false });
  const box = el.querySelector('#list');
  if (error) { box.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
  box.innerHTML = data.length ? `<table class="t"><thead><tr><th>Number</th><th>Employee</th><th>Role</th><th>Start</th><th>Status</th><th>Updated</th></tr></thead><tbody>
    ${data.map((a) => `<tr class="click" data-id="${a.id}"><td><b>${esc(a.number)}</b></td><td>${esc(a.employee_name || '—')}</td><td>${esc(a.role_title || '—')}</td>
      <td>${a.data?.start_date ? fmtDate(a.data.start_date) : '—'}</td><td>${BADGE[a.status]}${a.signed_on ? ` <small class="dk-muted">${fmtDate(a.signed_on)}${a.sign_method === 'electronic' ? ' · e-signed' : a.sign_method === 'uploaded' ? ' · uploaded' : ''}</small>` : ''}${a.status === 'sent' ? `<br><small class="dk-muted">${a.employee_signed_at ? '✓ employee signed' : a.viewed_at ? 'opened by employee' : 'not opened yet'} · ${a.employer_signed_at ? '✓ you signed' : 'you have not signed'}</small>` : ''}</td><td>${timeAgo(a.updated_at)}</td></tr>`).join('')}</tbody></table>`
    : `<div class="empty">${icon('file')}<div>No staff agreements yet.</div></div>`;
  box.querySelectorAll('tr[data-id]').forEach((tr) => (tr.onclick = () => (location.hash = `#/staff-agreements/${tr.dataset.id}`)));
}

// New agreement: choose the role; employer details come from the last agreement (or Business Settings).
async function newAgreement(copyOf = null) {
  const [{ data: org }, { data: last }, { data: staff }] = await Promise.all([
    db.from('org_settings').select('*').eq('id', 1).single(),
    db.from('staff_agreements').select('data').order('created_at', { ascending: false }).limit(1).maybeSingle(),
    db.from('profiles').select('id, full_name, email, job_title, role').neq('role', 'client').order('full_name')]);
  if (copyOf) return create({ ...copyOf.data, employee_name: '', employee_address: '', employee_email: '', employee_phone: '', start_date: '', end_date: '', agreement_date: new Date().toLocaleDateString('en-CA') }, null);
  modal({ title: 'New staff agreement',
    body: `<div class="field"><label>Role</label><select class="input" id="r">${Object.entries(ROLE_PRESETS).map(([k, p]) => `<option value="${k}">${esc(p.label)}</option>`).join('')}<option value="blank">Other role (start from the case assistant text)</option></select></div>
      <div class="field"><label>Team member (optional)</label><select class="input" id="p"><option value="">Not invited yet</option>${(staff || []).map((s) => `<option value="${s.id}">${esc(s.full_name || s.email)} · ${esc(s.email)}</option>`).join('')}</select>
        <small class="dk-muted">If they already have a login, their name and email are filled in.</small></div>`,
    actions: [{ label: 'Cancel' }, { label: 'Create', cls: 'btn-primary', onClick: async (m) => {
      const preset = m.querySelector('#r').value, prof = (staff || []).find((s) => s.id === m.querySelector('#p').value);
      const d = staffDefaults(org || {}, preset === 'blank' ? 'case_assistant' : preset);
      if (preset === 'blank') d.role_title = '';
      if (last?.data) EMPLOYER_KEYS.forEach((k) => { if (last.data[k]) d[k] = last.data[k]; });
      if (prof) { d.employee_name = prof.full_name || ''; d.employee_email = prof.email || ''; if (preset === 'blank' && prof.job_title) d.role_title = prof.job_title; }
      await create(d, prof?.id || null);
    } }] });
}
async function create(d, profile_id) {
  const { data, error } = await db.from('staff_agreements').insert({ data: d, employee_name: d.employee_name || '', employee_email: d.employee_email || null, role_title: d.role_title || '', profile_id }).select('id').single();
  if (error) throw error;
  location.hash = `#/staff-agreements/${data.id}`;
}

const F = {
  text: (k, label, d, extra = '') => `<div class="field"><label>${label}</label><input class="input" data-k="${k}" value="${esc(d[k] ?? '')}" ${extra}></div>`,
  num: (k, label, d, extra = '') => `<div class="field"><label>${label}</label><input class="input" type="number" min="0" step="any" data-k="${k}" value="${esc(d[k] ?? '')}" ${extra}></div>`,
  date: (k, label, d) => `<div class="field"><label>${label}</label><input class="input" type="date" data-k="${k}" value="${esc(d[k] || '')}"></div>`,
  sel: (k, label, d, opts) => `<div class="field"><label>${label}</label><select class="input" data-k="${k}">${opts.map(([v, l]) => `<option value="${v}" ${String(d[k]) === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`,
  area: (k, label, d, rows, hint = '') => `<div class="field"><label>${label}</label><textarea class="input" data-k="${k}" rows="${rows}">${esc(d[k] || '')}</textarea>${hint ? `<small class="dk-muted">${hint}</small>` : ''}</div>`,
  check: (k, label, d) => `<label class="row" style="gap:8px;margin:4px 0 8px"><input type="checkbox" data-k="${k}" ${d[k] ? 'checked' : ''}> ${label}</label>`,
};
// Form for an independent contractor outside Canada (no payroll, hours or vacation).
const contractorForm = (d) => `${group('Contractor and role', true, `${F.text('role_title', 'Role', d)}${F.text('employee_name', 'Contractor’s full legal name', d)}
    ${F.text('employee_address', 'Contractor’s address (street, city)', d)}${F.text('country', 'Country where they work', d)}
    <div class="row-2">${F.text('employee_email', 'Email', d, 'type="email"')}${F.text('employee_phone', 'Phone / WhatsApp', d)}</div>`)}
  ${group('Start and notice', true, `<div class="row-2">${F.date('agreement_date', 'Agreement date', d)}${F.date('start_date', 'Start date', d)}</div>
    <div class="row-2">${F.num('trial_months', 'Trial period (months, 0 = none)', d)}${F.num('notice_days', 'Notice to end (days)', d)}</div>`)}
  ${group('Fee', true, `<div class="row-2">${F.num('fee_amount', 'Fee amount', d)}${F.sel('fee_currency', 'Currency', d, [['USD', 'US dollars (USD)'], ['CAD', 'Canadian dollars (CAD)'], ['ETB', 'Ethiopian birr (ETB)']])}</div>
    ${F.sel('fee_period', 'Paid', d, [['month', 'Per month'], ['two_weeks', 'Every two weeks'], ['week', 'Per week'], ['project', 'Per project']])}
    ${F.text('payment_terms', 'When it is paid', d)}${F.text('payment_method', 'How it is paid', d)}`)}
  ${group('Work and minimum deliverables', true, `<div class="row-2">${F.num('videos_min', 'At least this many videos', d)}${F.sel('videos_period', 'Per', d, [['day', 'Day'], ['week', 'Week'], ['month', 'Month']])}</div>
    ${F.text('platforms', 'Platforms', d)}<div class="row-2">${F.num('reply_hours', 'Check comments/messages every (hours)', d)}${F.num('approval_hours', 'RCIC approval time (hours)', d)}</div>
    ${F.area('duties', 'Services (one per line)', d, 8)}${F.area('not_allowed', 'What the contractor must not do (one per line)', d, 7)}`)}
  ${group('Access and other terms', false, `${F.area('access', 'Schedule B: access and security (Item | Rule)', d, 7)}
    ${F.num('non_solicit_months', 'No directing clients elsewhere after leaving (months, 0 = leave out)', d)}${F.check('include_witness', 'Witness signature lines', d)}
    ${F.area('extra_terms', 'Additional terms (each line is a clause)', d, 4)}`)}`;
const group = (title, open, html) => `<details class="sa-g" ${open ? 'open' : ''}><summary>${title}</summary><div class="sa-gb">${html}</div></details>`;
const CSS = `<style>
.sa-wrap{display:grid;grid-template-columns:minmax(330px,420px) minmax(0,1fr);gap:16px;align-items:start}
.sa-form{max-height:calc(100vh - var(--tabh,0px) - 150px);overflow:auto;padding:4px}
.sa-g{background:#FFFDF8;border:1px solid #E7DFCC;border-radius:12px;margin-bottom:10px;color:#1C2333}
.sa-g summary{cursor:pointer;padding:11px 14px;font-weight:700;color:#0B2A5C;font-family:var(--serif,Georgia);font-size:15.5px}
.sa-gb{padding:0 14px 8px}.sa-gb .field{margin-bottom:10px}.sa-gb textarea{font-size:13px;line-height:1.45}
.sa-prev{background:#fff;border-radius:12px;padding:34px 38px;box-shadow:0 10px 30px rgba(3,12,32,.25);max-height:calc(100vh - var(--tabh,0px) - 150px);overflow:auto;color:#1C2333}
.sa-prev[contenteditable=true]{outline:3px dashed #C9A24A;outline-offset:-3px}
.sa-miss{font-size:13px}
.sx-panel{margin-bottom:14px}.sx-steps{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}
.sx-step{flex:1;min-width:120px;display:flex;flex-direction:column;gap:2px;padding:10px 12px;border-radius:12px;background:#F6F2E8;border:1px solid #EADFC8;position:relative}
.sx-step i{width:22px;height:22px;border-radius:50%;border:2px solid #C9BFA8;display:grid;place-items:center;background:#fff}.sx-step i svg{width:13px;height:13px}
.sx-step.on{background:#ECFDF3;border-color:#ABEFC6}.sx-step.on i{background:#12B76A;border-color:#12B76A;color:#fff}
.sx-step b{font-size:13px;color:#0B2A5C}.sx-step small{font-size:11.5px;color:#667085}
.sx-row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.sx-row label{font-weight:600;font-size:13px;color:#344054}.sx-row select{max-width:260px}
.sx-pay{margin-left:auto;display:inline-flex;gap:6px;align-items:center;background:#FFF8E8;border:1px solid #F0DDB0;border-radius:99px;padding:6px 12px;font-size:13px;color:#5B3F06}.sx-pay svg{width:15px;height:15px}
@media (max-width:1000px){.sa-wrap{grid-template-columns:1fr}.sa-form,.sa-prev{max-height:none}.sa-prev{padding:18px}}
</style>`;

async function editor(el, id, { setTitle }) {
  const { data: a, error } = await db.from('staff_agreements').select('*').eq('id', id).single();
  if (error) { el.innerHTML = '<div class="alert err">Agreement not found.</div>'; return; }
  const d = a.data || {};
  const locked = a.status !== 'draft';
  const { data: newer } = await db.from('staff_agreements').select('id, number, status').eq('amends_id', id).neq('status', 'void').order('created_at', { ascending: false }).limit(1).maybeSingle();
  const { data: older } = a.amends_id ? await db.from('staff_agreements').select('id, number, signed_on').eq('id', a.amends_id).maybeSingle() : { data: null };
  const amendNote = (older ? `<div class="alert info">${icon('history')} <b>Amended version of <a href="#/staff-agreements/${older.id}">${esc(older.number)}</a>.</b> ${a.status === 'signed' ? 'It replaced the earlier agreement when it was signed.' : 'Change what you need (for example the start date), then send it for e-signature. When both of you sign, it replaces the earlier agreement and payroll switches to these terms.'}</div>` : '')
    + (newer ? `<div class="alert ${a.status === 'superseded' ? 'warn' : 'info'}">${icon('history')} ${a.status === 'superseded' ? 'Replaced by' : 'An amended version is in progress:'} <a href="#/staff-agreements/${newer.id}"><b>${esc(newer.number)}</b></a> (${esc(newer.status === 'signed' ? 'signed' : newer.status === 'sent' ? 'out for signature' : 'draft')}).</div>` : '');
  const { data: events } = a.status === 'draft' ? { data: [] } : await db.from('staff_agreement_events').select('event, ip, user_agent, created_at').eq('agreement_id', id).order('created_at');
  let custom = a.body_html || '', editing = false, timer = null, saved = JSON.stringify([d, custom]);
  setTitle(`${a.number} · ${d.employee_name || 'New staff agreement'}`);

  el.innerHTML = `${CSS}<div class="toolbar"><a class="btn btn-sm" href="#/staff-agreements">← Staff agreements</a>${BADGE[a.status]}
      <span id="st" class="dk-muted" style="font-size:13px">${a.status === 'superseded' ? 'Replaced by a newer version · kept as the record' : a.status === 'signed' ? `Signed ${a.signed_on ? fmtDate(a.signed_on) : ''} · locked` : a.status === 'void' ? 'Void' : a.status === 'sent' ? 'Locked while out for signature' : 'Saves automatically'}</span><div class="grow"></div>
      ${locked ? '' : `<button class="btn" id="edit">${icon('edit')} Edit text directly</button>`}
      <button class="btn btn-gold" id="print">${icon('file')} Print / PDF</button>
      ${a.status === 'draft' ? `<button class="btn btn-primary" id="esend">${icon('pen')} Send for e-signature</button>` : ''}
      ${a.status === 'sent' && !a.employer_signed_at ? `<button class="btn btn-primary" id="esignEmp">${icon('pen')} Sign as employer</button>` : ''}
      ${a.status === 'sent' && !a.employee_signed_at ? `<button class="btn" id="eresend">${icon('mail')} Email link again</button><button class="btn" id="elink">${icon('external')} Copy link</button>` : ''}
      ${a.status === 'sent' ? `<button class="btn" id="erecall" title="Cancel the link and signatures so you can edit">Recall to edit</button>` : ''}
      ${['draft', 'sent'].includes(a.status) ? `<button class="btn" id="sign" title="Both signed a printed copy">${icon('check')} Signed on paper</button>` : ''}
      ${a.status === 'signed' && a.sign_method !== 'uploaded' ? `<button class="btn btn-primary" id="amend" title="Change a signed agreement: a new version that both of you sign">${icon('edit')} Amend</button>` : ''}
      <button class="btn" id="copy" title="New agreement with the same terms">Copy</button>
      ${a.status === 'sent' || a.status === 'signed' ? `<button class="btn" id="void">Void</button>` : ''}
      ${a.status === 'draft' ? `<button class="btn btn-danger" id="del" aria-label="Delete draft">${icon('trash')}</button>` : ''}</div>
    <div id="banner"></div>
    <div class="sa-wrap">
      ${locked ? '' : `<div class="sa-form" id="form">
        ${d.kind === 'contractor' ? contractorForm(d) : `${group('Employee and role', true, `${F.sel('preset', 'Role template', d, [...Object.entries(ROLE_PRESETS).filter(([, p]) => !p.kind).map(([k, p]) => [k, p.label]), ['custom', 'Custom']])}
          ${F.text('role_title', 'Job title', d)}${F.text('employee_name', 'Employee’s full legal name', d)}
          ${F.text('employee_address', 'Employee’s address (street, city, province, postal code)', d)}
          <div class="row-2">${F.text('employee_email', 'Email', d, 'type="email"')}${F.text('employee_phone', 'Phone', d)}</div>
          ${F.sel('work_province', 'Province where they work (employment standards law)', d, Object.entries(PROVINCES).map(([k, [n]]) => [k, n]))}`)}
        ${group('Term', true, `${F.sel('term_type', 'Type of employment', d, [['fixed', 'Fixed term (ends on a set date)'], ['permanent', 'Permanent (no end date)']])}
          <div class="row-2">${F.date('agreement_date', 'Agreement date', d)}${F.date('start_date', 'Start date', d)}</div>
          <div class="row-2" data-show="fixed">${F.num('term_months', 'Length (months)', d)}${F.date('end_date', 'End date (blank = worked out)', d)}</div>
          <div data-show="permanent">${F.num('probation_months', 'Probation (months, 0 = none)', d)}</div>
          ${F.num('early_notice_weeks', 'Notice to end early (weeks)', d)}`)}
        ${group('Hours and place of work', false, `${F.sel('hours_type', 'Hours', d, [['part_time', 'Part-time, as needed'], ['part_time_fixed', 'Part-time, set hours'], ['full_time', 'Full-time']])}
          <div class="row-2">${F.text('hours_expected', 'About how many hours a week', d)}${F.text('hours_max', 'Most hours a week', d)}</div>
          ${F.sel('work_place', 'Where they work', d, [['remote', 'Remote'], ['office', 'In the office'], ['hybrid', 'Hybrid']])}
          ${F.text('work_place_text', 'Location (e.g. Ontario, or the office address)', d)}`)}
        ${group('Pay and vacation', false, `<div class="row-2">${F.sel('pay_type', 'Pay', d, [['hourly', 'Hourly wage'], ['salary', 'Yearly salary']])}${F.num('wage', 'Amount ($)', d)}</div>
          <div class="row-2">${F.text('pay_frequency', 'Paid', d)}${F.num('vacation_pct', 'Vacation pay (%)', d)}</div>
          ${F.area('benefits', 'Benefits', d, 2)}`)}
        ${group('Duties and limits', false, `${F.area('duties', 'Duties (one per line)', d, 8)}${F.area('not_allowed', 'What the employee must not do (one per line)', d, 7)}${F.area('escalation', 'Schedule B: must ask the RCIC before… (one per line)', d, 6)}`)}
        ${group('Schedules and other terms', false, `${F.area('access', 'Schedule A: system access (one row per line: Item | Rule)', d, 8)}
          ${F.check('include_training', 'Include training (section and Schedule C)', d)}${F.area('training', 'Schedule C: training plan (lines starting with # are headings)', d, 10)}
          ${F.num('non_solicit_months', 'No soliciting clients after leaving (months, 0 = leave out)', d)}${F.check('include_witness', 'Witness signature lines', d)}
          ${F.area('extra_terms', 'Additional terms (each line is a clause)', d, 4)}`)}`}
        ${group('Employer and supervisor', false, `${F.text('business_name', 'Business name', d)}${F.text('business_address', 'Business address', d)}
          <div class="row-2">${F.text('business_phone', 'Phone', d)}${F.text('business_email', 'Email', d)}</div>${F.text('website', 'Website', d)}
          <div class="row-2">${F.text('rcic_name', 'Signing RCIC', d)}${F.text('rcic_id', 'CICC licence no.', d)}</div>${F.text('rcic_designation', 'Designation', d)}
          <div class="row-2">${F.text('supervisor_name', 'Supervising Consultant', d)}${F.text('supervisor_id', 'Supervisor licence no.', d)}</div>`)}
        ${group('Title', false, `${F.text('doc_title', 'Document title (blank = automatic)', d, `placeholder="${esc(docTitle(d))}"`)}${F.text('subtitle', 'Subtitle (blank = automatic)', d, `placeholder="${esc(subtitle(d))}"`)}`)}
      </div>`}
      <div class="sa-prev" id="prev"></div></div>`;
  if (locked) el.querySelector('.sa-wrap').style.gridTemplateColumns = 'minmax(0,1fr)';

  const prev = el.querySelector('#prev'), st = el.querySelector('#st'), banner = el.querySelector('#banner');
  const paint = () => {
    el.querySelectorAll('[data-show]').forEach((x) => (x.hidden = x.dataset.show !== (d.term_type || 'fixed')));
    const endInput = el.querySelector('[data-k=end_date]'); if (endInput) endInput.placeholder = endDate({ ...d, end_date: '' });
    if (!editing) prev.innerHTML = a.status === 'draft' ? (custom || renderDoc(d)) : fillSignatures(a.body_html || a.sent_html || custom || renderDoc(d), a);
    const miss = missing(d);
    banner.innerHTML = amendNote + signPanel() + (custom && !locked ? `<div class="alert info row" style="gap:10px;flex-wrap:wrap">You edited the text directly, so changes in the form are not shown. <button class="btn btn-sm" id="rebuild">Rebuild from the form</button> <small class="dk-muted">(your direct edits will be lost)</small></div>` : '')
      + (miss.length && !locked ? `<div class="alert err sa-miss">Still blank: ${miss.map(esc).join(', ')}. Blanks print as lines to fill in by hand.</div>` : '');
    banner.querySelector('#rebuild')?.addEventListener('click', async () => {
      if (!(await confirmBox('Rebuild from the form', 'Replace the text you edited directly with the text built from the form?', 'Rebuild'))) return;
      custom = ''; paint(); schedule();
    });
  };
  async function save() {
    clearTimeout(timer); timer = null;
    if (locked) return;
    const now = JSON.stringify([d, custom]); if (now === saved) return;
    st.textContent = 'Saving…';
    const { error: e } = await db.from('staff_agreements').update({ data: d, body_html: custom || null, employee_name: d.employee_name || '', employee_email: d.employee_email || null, role_title: d.role_title || '' }).eq('id', id);
    if (e) { st.textContent = 'Not saved'; return fail(e); }
    saved = now; st.textContent = `Saved ${new Date().toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' })}`;
    setTitle(`${a.number} · ${d.employee_name || 'New staff agreement'}`);
  }
  const schedule = () => { st.textContent = 'Unsaved changes…'; clearTimeout(timer); timer = setTimeout(save, 900); };
  const onLeave = () => { if (timer) save(); window.removeEventListener('hashchange', onLeave); };
  window.addEventListener('hashchange', onLeave);

  el.querySelector('#form')?.addEventListener('input', (ev) => {
    const k = ev.target.dataset.k; if (!k) return;
    if (k === 'preset') return;
    d[k] = ev.target.type === 'checkbox' ? ev.target.checked : ev.target.value;
    if (['duties', 'access', 'training'].includes(k) && d.preset !== 'custom') { d.preset = 'custom'; el.querySelector('[data-k=preset]').value = 'custom'; }
    paint(); schedule();
  });
  el.querySelector('[data-k=preset]')?.addEventListener('change', async (ev) => {
    const p = ROLE_PRESETS[ev.target.value];
    if (!p) { d.preset = 'custom'; schedule(); return; }
    if (!(await confirmBox('Change role', `Use the ${p.label} template? The job title, duties, system access and training plan will be replaced. Everything else stays.`, 'Use template'))) { ev.target.value = d.preset || 'custom'; return; }
    const base = staffDefaults({}, ev.target.value);
    Object.assign(d, { preset: ev.target.value, role_title: p.role_title, duties: base.duties, access: base.access, training: base.training });
    ['role_title', 'duties', 'access', 'training'].forEach((k) => { el.querySelector(`[data-k=${k}]`).value = d[k]; });
    paint(); schedule();
  });

  el.querySelector('#edit')?.addEventListener('click', (ev) => {
    editing = !editing;
    if (editing) {
      if (!custom) prev.innerHTML = renderDoc(d);
      prev.contentEditable = 'true'; prev.focus();
      el.querySelector('#form').style.opacity = '.45'; el.querySelector('#form').style.pointerEvents = 'none';
      ev.currentTarget.innerHTML = `${icon('check')} Done editing`; ev.currentTarget.classList.add('btn-primary');
      toast('Click anywhere in the agreement and type. Click Done when you finish.');
    } else {
      prev.contentEditable = 'false';
      const html = prev.innerHTML; if (html !== renderDoc(d)) custom = html;
      el.querySelector('#form').style.opacity = ''; el.querySelector('#form').style.pointerEvents = '';
      ev.currentTarget.innerHTML = `${icon('edit')} Edit text directly`; ev.currentTarget.classList.remove('btn-primary');
      paint(); schedule();
    }
  });
  const html = () => (editing ? prev.innerHTML : a.status === 'draft' ? custom || renderDoc(d) : fillSignatures(a.body_html || a.sent_html || custom || renderDoc(d), a) + (['signed', 'superseded'].includes(a.status) && a.sign_method === 'electronic' ? staffCertificate(a, events || []) : ''));
  // Signing progress, who it is shown to, and the pay terms payroll uses.
  function signPanel() {
    if (a.status === 'draft') return '';
    const f = (t) => (t ? new Date(t).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
    const stp = (done, label, when) => `<div class="sx-step${done ? ' on' : ''}"><i>${done ? icon('check') : ''}</i><b>${label}</b><small>${when || (done ? '' : 'waiting')}</small></div>`;
    const pay = a.pay || {}, payTxt = pay.type === 'contract' ? `${pay.currency || ''} ${pay.amount ?? '—'} ${({ month: 'per month', two_weeks: 'every two weeks', week: 'per week', project: 'per project' })[pay.period] || ''}`
      : pay.type ? `$${pay.rate ?? '—'} ${pay.type === 'salary' ? 'a year' : 'an hour'}, paid ${pay.frequency || ''}${pay.type === 'hourly' ? `, ${pay.vacation_pct ?? 4}% vacation pay` : ''}` : '';
    return `<div class="card sx-panel"><div class="card-b">
      ${a.sign_method === 'electronic' || a.status === 'sent' ? `<div class="sx-steps">${stp(!!a.sent_at, 'Sent', f(a.sent_at))}${stp(!!a.viewed_at, 'Opened by employee', f(a.viewed_at))}${stp(!!a.employee_signed_at, 'Employee signed', f(a.employee_signed_at))}${stp(!!a.employer_signed_at, 'Employer signed', f(a.employer_signed_at))}${stp(a.status === 'signed', 'Completed', a.signed_on ? fmtDate(a.signed_on) : '')}</div>` : `<b>${a.sign_method === 'uploaded' ? 'Uploaded signed copy' : 'Signed on paper'}</b>${a.signed_on ? ` · ${fmtDate(a.signed_on)}` : ''}`}
      <div class="sx-row"><label>Shown in the dashboard of</label><select class="input" id="sxWho"><option value="">Nobody yet (no login linked)</option>${state.staff.filter((x) => x.active).map((x) => `<option value="${x.id}" ${x.id === a.profile_id ? 'selected' : ''}>${esc(x.full_name || x.email)}</option>`).join('')}</select>
        ${a.status === 'signed' && payTxt ? `<span class="sx-pay">${icon('coins')} Payroll uses: <b>${esc(payTxt)}</b></span>` : ''}</div></div></div>`;
  }
  el.querySelector('#print').onclick = async () => {
    if (editing) el.querySelector('#edit').click();
    await save();
    const { printDoc } = await import('./agreement.js');
    const miss = missing(d);
    printDoc(html(), `${a.number} ${docTitle(d)} - ${d.employee_name || 'employee'}`, a.status === 'void' ? 'VOID: this agreement is no longer in effect.' : '');
    if (miss.length && a.status === 'draft') toast(`Printed with blanks: ${miss.join(', ')}`);
  };
  const setStatus = async (patch, msg) => {
    await save();
    const { error: e } = await db.from('staff_agreements').update(patch).eq('id', id);
    if (e) return fail(e);
    toast(msg); editor(el, id, { setTitle });
  };
  // ── E-signature ──
  const reload = () => editor(el, id, { setTitle });
  el.querySelector('#esend')?.addEventListener('click', async () => {
    if (editing) el.querySelector('#edit').click();
    await save();
    const miss = missing(d);
    if (miss.length && !(await confirmBox('Blanks in the agreement', `Still blank: ${miss.join(', ')}. Send it anyway? Blanks show as lines.`, 'Send anyway'))) return;
    let pad = null;
    modal({ title: 'Send for e-signature', wide: true,
      body: `<div class="pf-g2"><div class="field"><label>Employee email</label><input class="input" id="em" type="email" value="${esc(d.employee_email || a.employee_email || '')}"></div>
          <div class="field"><label>Show it in this person's dashboard</label><select class="input" id="who"><option value="">No login yet</option>${state.staff.filter((x) => x.active).map((x) => `<option value="${x.id}" ${x.id === a.profile_id || (!a.profile_id && x.email?.toLowerCase() === String(d.employee_email || '').toLowerCase()) ? 'selected' : ''}>${esc(x.full_name || x.email)}</option>`).join('')}</select></div></div>
        <div class="field"><label>Message in the email (optional)</label><textarea class="input" id="msg" rows="2" placeholder="e.g. Welcome to the team! Please sign by Friday."></textarea></div>
        <label class="row" style="gap:8px;margin:6px 0 10px"><input type="checkbox" id="now" checked> <b>Sign now as the employer</b> (recommended: the employee sees it is already signed)</label>
        <div id="padBox"></div>`,
      onOpen: (m) => { pad = signaturePad(m.querySelector('#padBox'), { name: d.rcic_name || state.profile.full_name || '' }); m.querySelector('#now').onchange = (ev) => { m.querySelector('#padBox').hidden = !ev.target.checked; }; },
      actions: [{ label: 'Cancel' }, { label: 'Sign & send', cls: 'btn-gold', onClick: async (m) => {
        const em = m.querySelector('#em').value.trim(), now = m.querySelector('#now').checked;
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) throw new Error('Enter the employee’s email address.');
        if (now && (pad.name().length < 2 || !pad.signature())) throw new Error('Type your name and add your signature, or untick “Sign now”.');
        d.employee_email = em;
        const { error: e1 } = await db.from('staff_agreements').update({ data: d, employee_email: em, profile_id: m.querySelector('#who').value || null }).eq('id', id); if (e1) throw e1;
        await rpc('staff_agreement_send', { p_id: id, p_html: custom || renderDoc(d) });
        if (now) await rpc('staff_sign_in_app', { p_id: id, p_as: 'employer', p_name: pad.name(), p_signature: pad.signature(), p_ua: navigator.userAgent });
        const r = await callFn('staff-sign', { action: 'email', id, message: m.querySelector('#msg').value });
        toast(`Sent to ${r.to}. You will be told when they sign.`); reload();
      } }] });
  });
  el.querySelector('#esignEmp')?.addEventListener('click', () => {
    let pad = null;
    modal({ title: 'Sign as the employer', wide: true, body: `<p class="dk-muted" style="margin-bottom:10px">${a.employee_signed_at ? `${esc(a.employee_signed_name)} has signed. Your signature completes the agreement.` : 'The employee has not signed yet. It is complete once both have signed.'}</p><div id="padBox"></div>`,
      onOpen: (m) => { pad = signaturePad(m.querySelector('#padBox'), { name: d.rcic_name || state.profile.full_name || '' }); },
      actions: [{ label: 'Cancel' }, { label: 'Sign', cls: 'btn-gold', onClick: async () => {
        if (pad.name().length < 2 || !pad.signature()) throw new Error('Type your name and add your signature.');
        const r = await rpc('staff_sign_in_app', { p_id: id, p_as: 'employer', p_name: pad.name(), p_signature: pad.signature(), p_ua: navigator.userAgent });
        toast(r.complete ? 'Signed. The agreement is complete.' : 'Signed. Waiting for the employee.'); reload();
      } }] });
  });
  el.querySelector('#eresend')?.addEventListener('click', async (ev) => { ev.currentTarget.disabled = true; try { const r = await callFn('staff-sign', { action: 'email', id }); toast(`Link emailed again to ${r.to}`); } catch (e) { fail(e); } ev.currentTarget.disabled = false; });
  el.querySelector('#elink')?.addEventListener('click', async () => { const u = `https://gracefulimmigration.ca/public/staff-sign.html?t=${a.sign_token}`; try { await navigator.clipboard.writeText(u); toast('Signing link copied. Send it only to the employee.'); } catch { modal({ title: 'Signing link', body: `<input class="input" value="${esc(u)}" readonly onclick="this.select()">` }); } });
  el.querySelector('#erecall')?.addEventListener('click', async () => {
    if (!(await confirmBox('Recall to edit', 'Cancel the signing link and any signatures so you can change the agreement? You will need to send it again.', 'Recall', true))) return;
    try { await rpc('staff_agreement_recall', { p_id: id }); toast('Recalled. You can edit it now.'); reload(); } catch (e) { fail(e); }
  });
  el.querySelector('#sxWho')?.addEventListener('change', async (ev) => { const { error: e } = await db.from('staff_agreements').update({ profile_id: ev.target.value || null }).eq('id', id); if (e) return fail(e); toast(ev.target.value ? 'They can now see it in My Documents' : 'Unlinked'); });
  el.querySelector('#sign')?.addEventListener('click', () => modal({ title: 'Signed on paper',
    body: `<p class="dk-muted" style="margin-bottom:12px">Use this when both of you signed a printed copy. The text is then locked as the record. Upload the scanned copy in Staff files.</p>
      <div class="field"><label>Date signed</label><input class="input" type="date" id="sd" value="${new Date().toLocaleDateString('en-CA')}"></div>`,
    actions: [{ label: 'Cancel' }, { label: 'Mark signed', cls: 'btn-primary', onClick: async (m) => {
      if (editing) el.querySelector('#edit').click();
      await setStatus({ status: 'signed', sign_method: 'paper', signed_on: m.querySelector('#sd').value || null, body_html: a.sent_html || custom || renderDoc(d) }, 'Agreement marked signed');
    } }] }));
  el.querySelector('#void')?.addEventListener('click', async () => {
    if (!(await confirmBox('Void agreement', `Void ${a.number}? It stays in the records but is no longer in effect.`, 'Void', true))) return;
    setStatus({ status: 'void' }, 'Agreement voided');
  });
  el.querySelector('#copy').onclick = () => newAgreement({ data: d }).catch(fail);
  el.querySelector('#amend')?.addEventListener('click', async () => {
    if (newer && newer.status !== 'signed') { location.hash = `#/staff-agreements/${newer.id}`; return toast('An amended version is already in progress. Opening it.'); }
    if (!(await confirmBox('Amend this agreement', `A signed agreement can't be edited, so a new version of ${a.number} is made with the same terms. Change what you need (for example the start date), then send it for e-signature. When both of you sign, it replaces ${a.number} (kept as the record) and payroll uses the new terms.`, 'Make amended version'))) return;
    const nd = { ...d, agreement_date: new Date().toLocaleDateString('en-CA'), replaces: a.number, replaces_date: a.signed_on || d.agreement_date || '' };
    const { data: x, error: e } = await db.from('staff_agreements').insert({ data: nd, employee_name: a.employee_name, employee_email: a.employee_email, role_title: a.role_title, profile_id: a.profile_id, amends_id: a.id }).select('id').single();
    if (e) return fail(e);
    toast('Amended version created. Make your changes, then send it for e-signature.'); location.hash = `#/staff-agreements/${x.id}`;
  });
  el.querySelector('#del')?.addEventListener('click', async () => {
    if (!(await confirmBox('Delete draft', `Delete draft ${a.number}? This can't be undone.`, 'Delete', true))) return;
    clearTimeout(timer); timer = null;
    const { error: e } = await db.from('staff_agreements').delete().eq('id', id);
    if (e) return fail(e);
    toast('Draft deleted'); location.hash = '#/staff-agreements';
  });
  paint();
}
