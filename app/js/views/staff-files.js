// Staff files: a private folder per employee (agreements, ID, tax forms, banking, certificates…).
// "Upload signed agreement" records an agreement signed outside the dashboard, with the pay terms payroll uses.
// Each employee sees their own folder under My Documents.
import { db, state, esc, icon, fmtDate, modal, confirmBox, toast, fail, avatarHtml, ROLE_LABEL } from '../core.js';

export const KINDS = [['agreement', 'Agreement'], ['id', 'ID / work permit'], ['tax', 'Tax form (TD1 etc.)'], ['banking', 'Banking / direct deposit'], ['certificate', 'Certificate / training'], ['performance', 'Performance review'], ['other', 'Other']];
const KIND = Object.fromEntries(KINDS);
const FREQ = [['every two weeks', 'Every two weeks'], ['twice a month', 'Twice a month'], ['monthly', 'Monthly'], ['weekly', 'Weekly']];
const size = (n) => (!n ? '' : n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const BUCKET = 'staff-files';
export async function openFile(path) {
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(path, 600);
  if (error) return fail(error);
  window.open(data.signedUrl, '_blank', 'noopener');
}
const safe = (n) => String(n || 'file').replace(/[^\w.\- ]+/g, '_').slice(-80);

export async function render(host) {
  const people = state.staff.filter((s) => s.role !== 'client').sort((a, b) => (b.active - a.active) || String(a.full_name).localeCompare(b.full_name));
  const [{ data: docs }, { data: agrs }] = await Promise.all([db.from('staff_documents').select('profile_id'), db.from('staff_agreements').select('profile_id, status').in('status', ['sent', 'signed'])]);
  const cnt = {}, signed = {};
  for (const d of docs || []) cnt[d.profile_id] = (cnt[d.profile_id] || 0) + 1;
  for (const a of agrs || []) if (a.profile_id) { if (a.status === 'signed') signed[a.profile_id] = true; cnt[a.profile_id] = (cnt[a.profile_id] || 0) + 1; }
  host.innerHTML = `<div class="alert info">${icon('lock')} A private folder for each team member. Only you can upload or delete; each person can open their own folder in <b>My Documents</b>.</div>
    <div class="sf-grid">${people.map((p) => `<button class="card sf-folder" data-p="${p.id}"><div class="card-b"><span class="sf-ic">${icon('folder')}</span>${avatarHtml(p, 'avatar')}
      <div class="sf-t"><b>${esc(p.full_name || p.email)}</b><small>${esc(p.job_title || ROLE_LABEL[p.role] || '')}${p.active ? '' : ' · former staff'}</small></div>
      <div class="sf-m"><span>${cnt[p.id] || 0} file${cnt[p.id] === 1 ? '' : 's'}</span>${signed[p.id] ? '<span class="badge b-GREEN">Agreement signed</span>' : '<span class="badge b-AMBER">No signed agreement</span>'}</div></div></button>`).join('')}</div>
    ${CSS}`;
  host.querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => folder(host, people.find((p) => p.id === b.dataset.p))));
}

async function folder(host, p) {
  const [{ data: docs, error }, { data: agrs }] = await Promise.all([
    db.from('staff_documents').select('*').eq('profile_id', p.id).order('created_at', { ascending: false }),
    db.from('staff_agreements').select('id, number, role_title, status, signed_on, sign_method, file_path, file_name, pay, sent_at, amends_id').eq('profile_id', p.id).neq('status', 'draft').order('created_at', { ascending: false })]);
  if (error) { host.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
  host.innerHTML = `${CSS}<div class="toolbar"><button class="btn btn-sm" id="back">${icon('arrowL')} All folders</button><div class="grow"></div>
      <button class="btn btn-gold" id="upAgr">${icon('file')} Upload signed agreement</button><button class="btn btn-primary" id="up">${icon('plus')} Upload file</button></div>
    <div class="card" style="margin-bottom:16px"><div class="card-b pf-head">${avatarHtml(p, 'avatar')}<div><h2>${esc(p.full_name || p.email)}</h2><p>${esc(p.job_title || ROLE_LABEL[p.role] || '')} · ${esc(p.email || '')}</p></div></div></div>
    <div class="card" style="margin-bottom:16px"><div class="card-h"><h3>${icon('pen')} Agreements</h3><a class="btn btn-sm" href="#/staff-agreements">New agreement</a></div><div class="table-wrap">
      ${(agrs || []).length ? `<table class="t"><thead><tr><th>Agreement</th><th>Status</th><th>Pay terms</th><th></th></tr></thead><tbody>${agrs.map((a) => `<tr><td><b>${esc(a.number)}</b><br><small>${esc(a.role_title || '')}</small></td>
        <td>${a.status === 'signed' ? `<span class="badge b-GREEN">Signed</span> <small>${a.signed_on ? fmtDate(a.signed_on) : ''} · ${a.sign_method === 'electronic' ? 'e-signed' : a.sign_method === 'uploaded' ? 'uploaded copy' : 'paper'}</small>` : a.status === 'sent' ? '<span class="badge b-blue">Out for signature</span>' : a.status === 'superseded' ? '<span class="badge" title="Replaced by a newer version">Replaced</span>' : '<span class="badge">Void</span>'}</td>
        <td>${payText(a.pay)}</td><td style="text-align:right;white-space:nowrap">${a.file_path ? `<button class="btn btn-sm" data-open="${esc(a.file_path)}">${icon('external')} Signed copy</button> ` : ''}${a.sign_method !== 'uploaded' ? `<a class="btn btn-sm" href="#/staff-agreements/${a.id}">Open</a>` : ''}</td></tr>`).join('')}</tbody></table>`
        : `<div class="empty">${icon('pen')}<div>No agreement yet. Send one for e-signature, or upload one already signed.</div></div>`}</div></div>
    <div class="card"><div class="card-h"><h3>${icon('folder')} Files</h3></div><div class="table-wrap">
      ${(docs || []).length ? `<table class="t"><thead><tr><th>File</th><th>Type</th><th>Added</th><th></th></tr></thead><tbody>${docs.map((x) => `<tr><td><b>${esc(x.title)}</b><br><small>${esc(x.file_name || '')} ${size(x.size)}</small></td><td>${esc(KIND[x.kind] || x.kind)}</td><td>${fmtDate(x.created_at)}</td>
        <td style="text-align:right;white-space:nowrap"><button class="btn btn-sm" data-open="${esc(x.file_path)}">${icon('external')} Open</button> <button class="btn btn-sm btn-ghost" data-del="${x.id}" title="Delete">${icon('trash')}</button></td></tr>`).join('')}</tbody></table>`
        : `<div class="empty">${icon('folder')}<div>No files yet.</div></div>`}</div></div>`;
  const again = () => folder(host, p);
  host.querySelector('#back').onclick = () => render(host);
  host.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => openFile(b.dataset.open)));
  host.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    const x = docs.find((d) => d.id === b.dataset.del);
    if (!(await confirmBox('Delete file', `Delete “${x.title}”? This can't be undone.`, 'Delete', true))) return;
    if (x.agreement_id) return fail(new Error('This is the signed copy of an agreement. Void the agreement instead of deleting its copy.'));
    await db.storage.from(BUCKET).remove([x.file_path]);
    const { error: e } = await db.from('staff_documents').delete().eq('id', x.id); if (e) return fail(e);
    toast('File deleted'); again();
  }));
  host.querySelector('#up').onclick = () => modal({ title: `Upload to ${p.full_name || 'folder'}`,
    body: `<div class="field"><label>File (PDF, image or Word, up to 25 MB)</label><input class="input" type="file" id="f" accept=".pdf,image/*,.doc,.docx"></div>
      <div class="pf-g2"><div class="field"><label>Title</label><input class="input" id="t" placeholder="e.g. TD1 2026, Work permit"></div><div class="field"><label>Type</label><select class="input" id="k">${KINDS.filter(([k]) => k !== 'agreement').map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div></div>`,
    onOpen: (m) => { m.querySelector('#f').onchange = (e) => { const f = e.target.files[0]; if (f && !m.querySelector('#t').value) m.querySelector('#t').value = f.name.replace(/\.[^.]+$/, ''); }; },
    actions: [{ label: 'Cancel' }, { label: 'Upload', cls: 'btn-gold', onClick: async (m) => {
      const f = m.querySelector('#f').files[0]; if (!f) throw new Error('Choose a file.');
      if (f.size > 25 * 1048576) throw new Error('The file is larger than 25 MB.');
      const path = `${p.id}/${Date.now()}-${safe(f.name)}`;
      const { error: e } = await db.storage.from(BUCKET).upload(path, f, { contentType: f.type || undefined }); if (e) throw e;
      const { error: e2 } = await db.from('staff_documents').insert({ profile_id: p.id, kind: m.querySelector('#k').value, title: m.querySelector('#t').value.trim() || f.name, file_path: path, file_name: f.name, size: f.size });
      if (e2) throw e2; toast('Uploaded'); again();
    } }] });
  host.querySelector('#upAgr').onclick = () => uploadAgreement(p, again, (agrs || []).filter((a) => a.status === 'signed'));
}

export const payText = (pay) => {
  if (!pay?.type) return '<span class="dk-muted">—</span>';
  if (pay.type === 'contract') return `${esc(pay.currency || '')} ${esc(pay.amount ?? '—')} ${({ month: 'per month', two_weeks: 'every two weeks', week: 'per week', project: 'per project' })[pay.period] || ''}`;
  return `$${esc(pay.rate ?? '—')} ${pay.type === 'salary' ? 'a year' : 'an hour'} · ${esc(pay.frequency || '')}${pay.type === 'hourly' ? ` · ${esc(pay.vacation_pct ?? 4)}% vacation` : ''}`;
};

function uploadAgreement(p, after, current = []) {
  modal({ title: `Signed agreement: ${p.full_name || ''}`, wide: true,
    body: `<p class="dk-muted" style="margin-bottom:10px">For an agreement already signed on paper or elsewhere. Enter its pay terms exactly as written in it: payroll uses them.</p>
      <div class="field"><label>Signed agreement (PDF or photo)</label><input class="input" type="file" id="f" accept=".pdf,image/*,.doc,.docx"></div>
      ${current.length ? `<div class="field"><label>This new agreement replaces</label><select class="input" id="rep"><option value="">Nothing (an additional agreement)</option>${current.map((a) => `<option value="${a.id}" selected>${esc(a.number)}${a.role_title ? ' · ' + esc(a.role_title) : ''}${a.signed_on ? ' · signed ' + fmtDate(a.signed_on) : ''}</option>`).join('')}</select><small class="dk-muted">The replaced agreement is kept as the record; payroll switches to the new terms.</small></div>` : ''}
      <div class="pf-g3"><div class="field"><label>Role / job title</label><input class="input" id="role" value="${esc(p.job_title || '')}"></div>
        <div class="field"><label>Date signed</label><input class="input" type="date" id="sd" value="${new Date().toLocaleDateString('en-CA')}"></div>
        <div class="field"><label>Start date</label><input class="input" type="date" id="st"></div></div>
      <div class="pf-g3"><div class="field"><label>Pay</label><select class="input" id="pt"><option value="hourly">Hourly wage</option><option value="salary">Yearly salary</option><option value="contract">Contractor fee</option></select></div>
        <div class="field"><label id="amtL">Hourly wage</label><input class="input" type="number" min="0" step="0.01" id="amt"></div>
        <div class="field"><label>Currency</label><select class="input" id="cur"><option>CAD</option><option>USD</option><option>ETB</option></select></div></div>
      <div class="pf-g3"><div class="field" id="freqW"><label>Paid</label><select class="input" id="freq">${FREQ.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></div>
        <div class="field" id="perW" hidden><label>Fee is</label><select class="input" id="per"><option value="month">Per month</option><option value="two_weeks">Every two weeks</option><option value="week">Per week</option><option value="project">Per project</option></select></div>
        <div class="field" id="vacW"><label>Vacation pay (%)</label><input class="input" type="number" min="0" step="0.1" id="vac" value="4"></div>
        <div class="field"><label>End date (fixed term, optional)</label><input class="input" type="date" id="en"></div></div>`,
    onOpen: (m) => {
      const sync = () => { const t = m.querySelector('#pt').value; m.querySelector('#amtL').textContent = t === 'salary' ? 'Yearly salary' : t === 'contract' ? 'Fee amount' : 'Hourly wage';
        m.querySelector('#freqW').hidden = t === 'contract'; m.querySelector('#perW').hidden = t !== 'contract'; m.querySelector('#vacW').hidden = t !== 'hourly';
        if (t === 'contract' && m.querySelector('#cur').value === 'CAD' && p.role === 'marketing') m.querySelector('#cur').value = 'USD'; };
      m.querySelector('#pt').onchange = sync; if (p.role === 'marketing') m.querySelector('#pt').value = 'contract'; sync();
    },
    actions: [{ label: 'Cancel' }, { label: 'Save signed agreement', cls: 'btn-gold', onClick: async (m) => {
      const v = (s) => m.querySelector(s).value, f = m.querySelector('#f').files[0], t = v('#pt'), amt = Number(v('#amt'));
      if (!f) throw new Error('Choose the signed agreement file.');
      if (!(amt > 0)) throw new Error('Enter the pay amount from the agreement.');
      const pay = t === 'contract' ? { type: 'contract', amount: amt, currency: v('#cur'), period: v('#per'), start_date: v('#st') || null, end_date: v('#en') || null }
        : { type: t, rate: amt, currency: v('#cur'), frequency: v('#freq'), vacation_pct: t === 'hourly' ? Number(v('#vac') || 0) : 4, start_date: v('#st') || null, end_date: v('#en') || null };
      const path = `${p.id}/agreements/${Date.now()}-${safe(f.name)}`;
      const { error: e } = await db.storage.from(BUCKET).upload(path, f, { contentType: f.type || undefined }); if (e) throw e;
      const { data: a, error: e2 } = await db.from('staff_agreements').insert({ employee_name: p.full_name || p.email, employee_email: p.email, role_title: v('#role').trim(), profile_id: p.id,
        status: 'signed', sign_method: 'uploaded', signed_on: v('#sd') || null, file_path: path, file_name: f.name, pay, amends_id: m.querySelector('#rep')?.value || null,
        data: { employee_name: p.full_name, employee_email: p.email, role_title: v('#role').trim(), start_date: v('#st') || '', end_date: v('#en') || '', ...(t === 'contract' ? { kind: 'contractor' } : {}) } }).select('id').single();
      if (e2) throw e2;
      await db.from('staff_documents').insert({ profile_id: p.id, kind: 'agreement', title: `Signed agreement${v('#role') ? ': ' + v('#role') : ''}`, file_path: path, file_name: f.name, size: f.size, agreement_id: a.id });
      toast('Signed agreement saved. Payroll will use its pay terms.'); after();
    } }] });
}

const CSS = `<style>
.sf-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:14px}
.sf-folder{text-align:left;cursor:pointer;padding:0;transition:transform .15s,box-shadow .15s;font:inherit}.sf-folder:hover{transform:translateY(-2px);box-shadow:0 18px 40px rgba(0,0,0,.3)}
.sf-folder .card-b{display:grid;grid-template-columns:auto 1fr;gap:10px 12px;align-items:center;position:relative}
.sf-ic{position:absolute;right:14px;top:12px;color:#E2AE45}.sf-ic svg{width:26px;height:26px}
.sf-folder .avatar{width:44px;height:44px}.sf-t b{display:block;color:#0B2A5C}.sf-t small{color:#667085}
.sf-m{grid-column:1 / -1;display:flex;justify-content:space-between;align-items:center;font-size:12.5px;color:#475467;border-top:1px dashed #E4DAC6;padding-top:8px}
</style>`;
