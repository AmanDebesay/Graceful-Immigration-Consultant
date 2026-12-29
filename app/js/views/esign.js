// Graceful Sign: our own e-signature for any PDF. Upload a PDF, add the people who sign, place their boxes on the
// pages, send. Each person gets a private link and a 6-digit email code; when everyone has signed, the signatures are
// written into the PDF with a certificate of completion, and the copy is filed in the client's documents.
import { db, state, can, esc, icon, fmtDate, fmtDateTime, timeAgo, modal, confirmBox, toast, fail, callFn } from '../core.js';

const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
const COLORS = ['#2563EB', '#D97706', '#059669', '#DB2777', '#7C3AED', '#0891B2'];
const KINDS = [['signature', 'Signature', 'pen', 0.22, 0.045], ['initials', 'Initials', 'edit', 0.07, 0.04], ['date', 'Date signed', 'calendar', 0.14, 0.028],
  ['name', 'Full name', 'user', 0.22, 0.028], ['text', 'Text box', 'note', 0.22, 0.028], ['checkbox', 'Checkbox', 'checksq', 0.022, 0]];
const KIND = Object.fromEntries(KINDS.map((k) => [k[0], k]));
const IRCC = [['na', 'Not an IRCC form'], ['yes', 'IRCC form: e-signature accepted'], ['check', 'IRCC form: not sure yet'], ['no', 'IRCC form: must be signed by hand']];
const STATUS = { draft: ['Draft', 'n'], sent: ['Waiting', 'y'], completed: ['Completed', 'g'], declined: ['Declined', 'r'], voided: ['Void', 'n'], expired: ['Expired', 'r'] };
const SSTATUS = { waiting: ['Not yet sent', 'n'], sent: ['Emailed', 'y'], viewed: ['Opened', 'y'], signed: ['Signed', 'g'], declined: ['Declined', 'r'] };
const EV = { sent: 'Sent for signature', emailed: 'Signing link emailed', reminded: 'Reminder emailed', opened: 'Opened the link', code_sent: 'Email code sent', code_verified: 'Email code confirmed',
  code_wrong: 'Wrong code entered', signed: 'Signed', declined: 'Declined', voided: 'Voided or cancelled', extended: 'Expiry extended', expired: 'Link expired', completed: 'Completed: signed PDF made', remade: 'Signed PDF made again (the earlier file is kept)', copy_sent: 'Signed copy emailed (sent by you)' };

const CSS = `<style id="esCss">
.es{display:flex;flex-direction:column;gap:16px}
.es-top{display:flex;flex-wrap:wrap;gap:12px;align-items:center;background:linear-gradient(135deg,#0A1F44 0%,#16336B 100%);border:1px solid rgba(226,174,69,.6);border-radius:22px;padding:20px 24px}
.es-top h1{margin:0;font-family:var(--serif);color:#fff;font-size:26px}.es-top p{margin:2px 0 0;color:#C9D3E6;font-size:13.5px}.es-top .grow{flex:1}
.es-card{background:#fff;border:1px solid #EADFC8;border-radius:18px;padding:16px 18px;color:#1C2333;min-width:0}
.es-card h2{margin:0 0 10px;font-family:var(--serif);font-size:19px;color:#0A1F44}
.es-tabs{display:flex;gap:8px;flex-wrap:wrap}.es-tabs button{border:1px solid #E4D7BC;background:#fff;color:#0A1F44;border-radius:99px;padding:8px 16px;font-weight:600;cursor:pointer;font-size:13.5px}
.es-tabs button.on{background:#0A1F44;color:#F2C462;border-color:#0A1F44}.es-tabs b{margin-left:6px;background:#F2C462;color:#0A1F44;border-radius:99px;padding:0 7px;font-size:12px}
.es-t{width:100%;border-collapse:collapse;font-size:14px}.es-t th{text-align:left;color:#8A6D2F;font-size:11px;letter-spacing:.08em;padding:9px 8px;text-transform:uppercase}
.es-t td{padding:11px 8px;border-top:1px solid #F0E8D8;vertical-align:middle}.es-t tr.click{cursor:pointer}.es-t tr.click:hover td{background:#FFFBF2}
.es-chip{font-weight:700;font-size:12px;border-radius:8px;padding:3px 9px;white-space:nowrap;display:inline-block}.es-chip.g{background:#ECFDF3;color:#067647}.es-chip.y{background:#FEF0C7;color:#93370D}.es-chip.r{background:#FEE4E2;color:#B42318}.es-chip.n{background:#F2F4F7;color:#475467}
.es-prog{display:flex;gap:3px}.es-prog i{width:18px;height:6px;border-radius:99px;background:#E4E7EC}.es-prog i.on{background:#12B76A}
.es-b{display:grid;grid-template-columns:330px 1fr;gap:16px;align-items:start}
@media (max-width:1000px){.es-b{grid-template-columns:1fr}}
.es-side{position:sticky;top:12px;display:flex;flex-direction:column;gap:12px;max-height:calc(100vh - 24px);overflow:auto}
.es-sg{display:flex;gap:8px;align-items:center;border:2px solid transparent;border-radius:12px;padding:8px;cursor:pointer;background:#FAF7F0}
.es-sg.on{border-color:var(--c);background:#fff;box-shadow:0 4px 12px -6px rgba(0,0,0,.3)}.es-sg .dot{width:12px;height:12px;border-radius:50%;background:var(--c);flex:none}
.es-sg .who{flex:1;min-width:0}.es-sg .who b{display:block;font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.es-sg .who small{color:#667085;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:block}
.es-sg button{border:0;background:none;cursor:pointer;color:#667085;padding:4px}.es-sg button svg{width:15px;height:15px}
.es-pal{display:grid;grid-template-columns:1fr 1fr;gap:6px}.es-pal button{display:flex;gap:6px;align-items:center;border:1.5px solid #E4D7BC;background:#fff;border-radius:10px;padding:9px 10px;font-size:13px;font-weight:600;cursor:pointer;color:#0A1F44}
.es-pal button svg{width:15px;height:15px}.es-pal button.on{border-color:var(--c);background:color-mix(in srgb,var(--c) 10%,#fff);box-shadow:0 0 0 2px var(--c)}
.es-pages{display:flex;flex-direction:column;gap:14px;align-items:center;min-width:0}
.es-pg{position:relative;background:#fff;box-shadow:0 6px 22px rgba(0,0,0,.35);width:100%;max-width:880px;user-select:none}
.es-pg canvas{display:block;width:100%;height:auto}.es-pg.arm{cursor:crosshair}
.es-pg .pn{position:absolute;left:-2px;top:-22px;font-size:11.5px;color:#C9D3E6}
.es-f{position:absolute;border:2px solid var(--c);background:color-mix(in srgb,var(--c) 14%,transparent);border-radius:4px;font-size:11px;font-weight:700;color:var(--c);display:flex;align-items:center;justify-content:center;cursor:move;overflow:visible;touch-action:none}
.es-f span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;padding:0 3px;pointer-events:none;background:rgba(255,255,255,.75);border-radius:3px}
.es-f .rz{position:absolute;right:-6px;bottom:-6px;width:12px;height:12px;background:var(--c);border-radius:3px;cursor:nwse-resize}
.es-f .rm{position:absolute;right:-9px;top:-9px;width:18px;height:18px;border-radius:50%;background:#B42318;color:#fff;border:0;font-size:12px;line-height:18px;text-align:center;cursor:pointer;display:none;padding:0}
.es-f:hover .rm,.es-f.sel .rm{display:block}.es-f.sel{box-shadow:0 0 0 3px rgba(242,196,98,.9)}.es-f.opt{border-style:dashed}
.es-f.ro{cursor:default}.es-f.ro.val{background:rgba(18,183,106,.08)}
.es-kv{display:grid;grid-template-columns:140px 1fr;gap:6px 12px;font-size:13.5px}.es-kv span{color:#667085}.es-kv b{font-weight:500;word-break:break-word}
.es-ev{display:flex;gap:10px;font-size:13px;padding:6px 0;border-top:1px solid #F0E8D8}.es-ev time{color:#8A6D2F;width:150px;flex:none}
.es-warn{background:#FFFAEB;border:1px solid #FEDF89;color:#93370D;border-radius:12px;padding:10px 12px;font-size:13px}
.es-err{background:#FEF3F2;border:1px solid #FECDCA;color:#B42318;border-radius:12px;padding:10px 12px;font-size:13px}
.es-help{font-size:12.5px;color:#667085}
.es-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.es-empty{color:#667085;padding:18px 4px;text-align:center}
</style>`;

const lib = () => window.pdfjsLib ? Promise.resolve(window.pdfjsLib) : new Promise((ok, no) => {
  const s = document.createElement('script'); s.src = PDFJS;
  s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER; ok(window.pdfjsLib); };
  s.onerror = () => no(new Error('The PDF viewer could not load. Check the internet connection.')); document.head.appendChild(s);
});
const chip = ([l, k]) => `<span class="es-chip ${k}">${esc(l)}</span>`;
const hex = async (buf) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buf))).map((b) => b.toString(16).padStart(2, '0')).join('');
const query = () => new URLSearchParams(location.hash.split('?')[1] || '');
const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || '').trim());

export async function render(el, [id], ctx) {
  if (!can('esign.view') && !can('esign.send')) { el.innerHTML = '<div class="alert err">You do not have access to Graceful Sign.</div>'; return; }
  ctx?.setTitle?.('Graceful Sign');
  if (!document.getElementById('esCss')) document.head.insertAdjacentHTML('beforeend', CSS);
  if (id) return envelope(el, id);
  return list(el);
}

// ───────────────────────── List ─────────────────────────
async function list(el) {
  const send = can('esign.send'), qs = query();
  let tab = qs.get('tab') || sessionStorage.getItem('gi_es_tab') || 'sent';
  const onlyContact = qs.get('contact');
  el.innerHTML = `<div class="es">
    <div class="es-top"><div><h1>Graceful Sign</h1><p>Send any PDF for e-signature: IRCC forms that accept it, declarations, consents, letters. Each signer confirms a code sent to their email.</p></div><div class="grow"></div>
      ${send ? `<button class="btn btn-gold" id="esNew">${icon('plus')} Send a document</button>` : ''}</div>
    <div class="es-tabs" id="esTabs"></div>
    <div class="es-card" id="esList"><div class="es-empty">Loading…</div></div></div>`;
  if (send) el.querySelector('#esNew').onclick = () => newEnvelope({ contactId: onlyContact });
  if (send && qs.get('new')) newEnvelope({ contactId: onlyContact });

  let qy = db.from('sign_envelopes').select('id, title, status, contact_id, sent_at, completed_at, expires_at, created_at, ircc_esign, contacts(full_name), sign_signers(id, name, status)').order('created_at', { ascending: false }).limit(500);
  if (onlyContact) qy = qy.eq('contact_id', onlyContact);
  const [{ data: envs, error }, { data: tpls }] = await Promise.all([qy, db.from('sign_templates').select('id, title, page_count, roles, fields, ircc_esign, created_at').order('title')]);
  if (error) { el.querySelector('#esList').innerHTML = `<div class="es-err">${esc(error.message)}</div>`; return; }
  const groups = { sent: (envs || []).filter((x) => x.status === 'sent'), completed: (envs || []).filter((x) => x.status === 'completed'), draft: (envs || []).filter((x) => x.status === 'draft'),
    stopped: (envs || []).filter((x) => ['declined', 'voided', 'expired'].includes(x.status)), templates: tpls || [] };
  const TABS = [['sent', 'Waiting'], ['completed', 'Completed'], ['draft', 'Drafts'], ['stopped', 'Declined, cancelled or expired'], ['templates', 'Templates']];
  const draw = () => {
    sessionStorage.setItem('gi_es_tab', tab);
    el.querySelector('#esTabs').innerHTML = TABS.map(([k, l]) => `<button data-t="${k}" class="${k === tab ? 'on' : ''}">${l}${groups[k].length ? `<b>${groups[k].length}</b>` : ''}</button>`).join('')
      + (onlyContact ? `<a class="btn btn-sm" href="#/esign" style="margin-left:auto">Show every client</a>` : '');
    const box = el.querySelector('#esList');
    if (tab === 'templates') {
      box.innerHTML = `<h2>Templates</h2><p class="es-help" style="margin:-4px 0 10px">Set up a form once (its boxes and who signs) and reuse it. To make one, prepare a document, then press <b>Save as template</b>.</p>
        ${groups.templates.length ? `<div class="table-wrap"><table class="es-t"><thead><tr><th>Template</th><th>Signers</th><th>Boxes</th><th>Pages</th><th></th></tr></thead><tbody>
        ${groups.templates.map((t) => `<tr><td><b>${esc(t.title)}</b>${t.ircc_esign !== 'na' ? `<br><small class="es-help">${esc(IRCC.find((x) => x[0] === t.ircc_esign)?.[1] || '')}</small>` : ''}</td><td>${esc((t.roles || []).map((r) => r.label).join(', '))}</td><td>${(t.fields || []).length}</td><td>${t.page_count || ''}</td>
          <td style="text-align:right;white-space:nowrap">${send ? `<button class="btn btn-sm btn-gold" data-use="${t.id}">Use</button> <button class="btn btn-sm" data-ren="${t.id}">Rename</button> <button class="btn btn-sm" data-del="${t.id}" aria-label="Delete">${icon('trash')}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`
        : '<div class="es-empty">No templates yet.</div>'}`;
      return;
    }
    const rows = groups[tab];
    box.innerHTML = rows.length ? `<div class="table-wrap"><table class="es-t"><thead><tr><th>Document</th><th>Client</th><th>Signers</th><th>${tab === 'completed' ? 'Completed' : tab === 'draft' ? 'Created' : 'Sent'}</th><th>Status</th></tr></thead><tbody>
      ${rows.map((x) => { const s = x.sign_signers || [], n = s.filter((y) => y.status === 'signed').length, exp = x.status === 'sent' && x.expires_at ? Math.ceil((new Date(x.expires_at) - Date.now()) / 864e5) : null;
        return `<tr class="click" data-id="${x.id}"><td><b>${esc(x.title)}</b></td><td>${esc(x.contacts?.full_name || '')}</td>
          <td><div class="es-row"><span class="es-prog">${s.map((y) => `<i class="${y.status === 'signed' ? 'on' : ''}" title="${esc(y.name)}"></i>`).join('')}</span><small>${n} of ${s.length}</small></div><small class="es-help">${esc(s.filter((y) => y.status !== 'signed').map((y) => y.name).join(', '))}</small></td>
          <td>${fmtDate(tab === 'completed' ? x.completed_at : tab === 'draft' ? x.created_at : x.sent_at)}</td>
          <td>${chip(STATUS[x.status])}${exp !== null ? `<br><small class="es-help">${exp <= 0 ? 'expires today' : `expires in ${exp} day${exp > 1 ? 's' : ''}`}</small>` : ''}</td></tr>`; }).join('')}</tbody></table></div>`
      : `<div class="es-empty">${{ sent: 'Nothing is waiting for signatures.', completed: 'No completed documents yet.', draft: 'No drafts.', stopped: 'Nothing here.' }[tab]}</div>`;
  };
  draw();
  el.querySelector('#esTabs').onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) { tab = b.dataset.t; draw(); } };
  el.querySelector('#esList').onclick = async (e) => {
    const r = e.target.closest('tr[data-id]'); if (r) { location.hash = `#/esign/${r.dataset.id}`; return; }
    const u = e.target.closest('[data-use]'), rn = e.target.closest('[data-ren]'), d = e.target.closest('[data-del]');
    if (u) return newEnvelope({ contactId: onlyContact, templateId: u.dataset.use });
    if (rn) { const t = groups.templates.find((x) => x.id === rn.dataset.ren); const v = prompt('Template name', t.title); if (v && v.trim()) { const { error: er } = await db.from('sign_templates').update({ title: v.trim(), updated_at: new Date().toISOString() }).eq('id', t.id); if (er) return fail(er); t.title = v.trim(); draw(); } }
    if (d) { const t = groups.templates.find((x) => x.id === d.dataset.del); if (!(await confirmBox('Delete template', `Delete the template “${t.title}”? Documents already sent are not affected.`, 'Delete', true))) return;
      const { data: full } = await db.from('sign_templates').select('file_path').eq('id', t.id).single();
      const { error: er } = await db.from('sign_templates').delete().eq('id', t.id); if (er) return fail(er);
      if (full?.file_path) db.storage.from('esign').remove([full.file_path]).catch(() => {});
      groups.templates = groups.templates.filter((x) => x !== t); toast('Template deleted'); draw(); }
  };
}

// ───────────────────────── New document ─────────────────────────
async function contactsList() {
  const { data } = await db.from('contacts').select('id, full_name, email').order('full_name').limit(5000);
  return data || [];
}
export async function newEnvelope({ contactId = null, templateId = null } = {}) {
  const [people, { data: tpls }] = await Promise.all([contactsList(), db.from('sign_templates').select('id, title, ircc_esign, roles').order('title')]);
  const tplOpts = (tpls || []).map((t) => `<option value="${t.id}" ${t.id === templateId ? 'selected' : ''}>${esc(t.title)}</option>`).join('');
  modal({ title: 'Send a document for signature', wide: true,
    body: `${tpls?.length ? `<div class="field"><label>Start from</label><select class="input" id="nTpl"><option value="">A new PDF</option>${tplOpts}</select></div>` : ''}
      <div id="nFileBox" class="field"><label>PDF to sign</label><input class="input" type="file" id="nFile" accept="application/pdf,.pdf">
        <small class="es-help">Up to 25 MB. IRCC fillable forms: fill them in first, then print to PDF (“Microsoft Print to PDF” or “Save as PDF”) and upload that copy.</small></div>
      <div class="field"><label>Document name</label><input class="input" id="nTitle" placeholder="e.g. Use of a Representative (IMM 5476)"></div>
      <div class="row-2"><div class="field"><label>Client file <span class="es-help">(optional: the signed copy is filed there)</span></label><select class="input" id="nContact"><option value="">No client file</option>${people.map((p) => `<option value="${p.id}" ${p.id === contactId ? 'selected' : ''}>${esc(p.full_name)}${p.email ? ` (${esc(p.email)})` : ''}</option>`).join('')}</select></div>
        <div class="field"><label>Is this an IRCC form?</label><select class="input" id="nIrcc">${IRCC.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div></div>
      <div id="nIrccNote"></div>`,
    onOpen: (m) => {
      const tplSel = m.querySelector('#nTpl'), fileBox = m.querySelector('#nFileBox'), ircc = m.querySelector('#nIrcc'), note = m.querySelector('#nIrccNote');
      const syncTpl = () => { const t = (tpls || []).find((x) => x.id === tplSel?.value); fileBox.hidden = !!t; if (t) { m.querySelector('#nTitle').value = t.title; ircc.value = t.ircc_esign; syncIrcc(); } };
      const syncIrcc = () => { note.innerHTML = ircc.value === 'no' ? '<div class="es-err">IRCC needs a handwritten signature on this form, so it can’t be sent for e-signature. Print it for the client to sign by hand.</div>'
        : ircc.value === 'check' ? '<div class="es-warn">Check the form’s instructions or the IRCC website before sending: some IRCC forms must be signed by hand or inside the IRCC portal. You can send it now and change this setting later.</div>'
        : ircc.value === 'yes' ? '<div class="es-warn">Keep a note of where IRCC says an electronic signature is accepted for this form (e.g. the form’s instructions), in case it is questioned.</div>' : ''; };
      if (tplSel) tplSel.onchange = syncTpl; ircc.onchange = syncIrcc; syncTpl();
      m.querySelector('#nFile').onchange = (e) => { const f = e.target.files[0]; const t = m.querySelector('#nTitle'); if (f && !t.value.trim()) t.value = f.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' '); };
    },
    actions: [{ label: 'Cancel' }, { label: 'Next: who signs and where', cls: 'btn-primary', onClick: async (m) => {
      const tpl = (tpls || []).find((x) => x.id === m.querySelector('#nTpl')?.value);
      const file = m.querySelector('#nFile').files[0], title = m.querySelector('#nTitle').value.trim(), contact = m.querySelector('#nContact').value || null, ircc = m.querySelector('#nIrcc').value;
      if (!tpl && !file) throw new Error('Choose the PDF to sign.');
      if (!title) throw new Error('Give the document a name.');
      if (ircc === 'no') throw new Error('This form must be signed by hand, so it can’t be sent for e-signature.');
      const id = await createEnvelope({ title, contact, ircc, file, tpl, people });
      location.hash = `#/esign/${id}`;
    } }] });
}

// Reads the PDF in the browser first: page count, fingerprint, and refuses IRCC fillable (XFA) forms that can't be signed as they are.
async function inspect(buf) {
  const pdfjs = await lib();
  const pdf = await pdfjs.getDocument({ data: buf.slice(0) }).promise;
  const meta = await pdf.getMetadata().catch(() => ({}));
  if (meta?.info?.IsXFAPresent) throw new Error('This is an IRCC fillable (XFA) form, which can’t be signed as it is. Fill it in, then print it to PDF (“Microsoft Print to PDF” or “Save as PDF”) and upload that copy.');
  let rotated = 0;
  for (let i = 1; i <= pdf.numPages; i++) if (((await pdf.getPage(i)).rotate || 0) % 360) rotated++;
  return { pages: pdf.numPages, rotated };
}

async function createEnvelope({ title, contact, ircc, file, tpl, people }) {
  let buf, name;
  if (tpl) {
    const { data: t } = await db.from('sign_templates').select('*').eq('id', tpl.id).single();
    const { data: blob, error } = await db.storage.from('esign').download(t.file_path);
    if (error) throw error;
    buf = await blob.arrayBuffer(); name = t.file_name || `${t.title}.pdf`; tpl = t;
  } else {
    if (file.size > 25 * 1024 * 1024) throw new Error('The PDF is larger than 25 MB.');
    if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) throw new Error('Choose a PDF file.');
    buf = await file.arrayBuffer(); name = file.name;
  }
  const info = await inspect(buf);
  if (info.rotated && !(await confirmBox('Sideways pages', `${info.rotated} page${info.rotated > 1 ? 's are' : ' is'} turned sideways in this PDF. Signatures on those pages may land in the wrong place. Save the PDF with upright pages first, or continue anyway.`, 'Continue anyway'))) throw new Error('Upload stopped.');
  const sha = await hex(buf);
  const { data: env, error } = await db.from('sign_envelopes').insert({ title, contact_id: contact, ircc_esign: ircc, original_name: name, original_sha256: sha, page_count: info.pages,
    template_id: tpl?.id || null, message: tpl?.message || null, in_order: !!tpl?.in_order }).select().single();
  if (error) throw error;
  const path = `${env.id}/original.pdf`;
  const { error: ue } = await db.storage.from('esign').upload(path, new Blob([buf], { type: 'application/pdf' }), { contentType: 'application/pdf' });
  if (ue) { await db.from('sign_envelopes').delete().eq('id', env.id); throw ue; }
  await db.from('sign_envelopes').update({ original_path: path }).eq('id', env.id);
  // People: from the template's roles, or the client when a client file is chosen
  const c = contact ? people.find((p) => p.id === contact) : null;
  if (tpl) {
    const roles = tpl.roles || [];
    const sorted = [];
    for (const [i, r] of roles.entries()) {
      const { data: s, error: se } = await db.from('sign_signers').insert({ envelope_id: env.id, name: i === 0 && c ? c.full_name : '', email: i === 0 && c?.email ? c.email : '', role_label: r.label, sign_order: r.order || i + 1, color: r.color || COLORS[i % COLORS.length] }).select().single();
      if (se) throw se;
      sorted.push(s);
    }
    const fields = (tpl.fields || []).filter((f) => f.page <= info.pages && sorted[f.role]).map((f) => ({ envelope_id: env.id, signer_id: sorted[f.role].id, page: f.page, x: f.x, y: f.y, w: f.w, h: f.h, kind: f.kind, label: f.label || null, required: f.required !== false }));
    if (fields.length) { const { error: fe } = await db.from('sign_fields').insert(fields); if (fe) throw fe; }
  } else if (c) {
    await db.from('sign_signers').insert({ envelope_id: env.id, name: c.full_name, email: c.email || '', role_label: 'Client', sign_order: 1, color: COLORS[0] });
  }
  return env.id;
}

// ───────────────────────── One document ─────────────────────────
async function envelope(el, id) {
  const [{ data: env, error }, { data: signers }, { data: fields }, { data: events }] = await Promise.all([
    db.from('sign_envelopes').select('*, contacts(id, full_name, email)').eq('id', id).single(),
    db.from('sign_signers').select('*').eq('envelope_id', id).order('sign_order').order('created_at'),
    db.from('sign_fields').select('*').eq('envelope_id', id),
    db.from('sign_events').select('*').eq('envelope_id', id).order('created_at'),
  ]);
  if (error || !env) { el.innerHTML = '<div class="alert err">Document not found.</div>'; return; }
  if (env.status === 'draft' && can('esign.send')) return builder(el, env, signers || [], fields || []);
  return detail(el, env, signers || [], fields || [], events || []);
}

function detail(el, env, signers, fields, events) {
  const send = can('esign.send'), allSigned = signers.length && signers.every((s) => s.status === 'signed');
  const irccL = IRCC.find((x) => x[0] === env.ircc_esign)?.[1];
  const exp = env.status === 'sent' && env.expires_at ? Math.ceil((new Date(env.expires_at) - Date.now()) / 864e5) : null;
  el.innerHTML = `<div class="es">
    <div class="es-top"><div><a href="#/esign" style="color:#F2C462;font-size:13px;font-weight:600">${icon('arrowL')} Graceful Sign</a><h1>${esc(env.title)}</h1>
      <p>${chip(STATUS[env.status])} ${env.contacts ? `· <a href="#/contacts/${env.contacts.id}" style="color:#F2C462">${esc(env.contacts.full_name)}</a>` : ''} ${env.sent_at ? `· sent ${fmtDateTime(env.sent_at)}` : ''}${exp !== null ? ` · ${exp <= 0 ? 'expires today' : `expires in ${exp} day${exp > 1 ? 's' : ''}`}` : ''}</p></div><div class="grow"></div>
      <div class="es-row">
        ${env.status === 'completed' ? `<button class="btn btn-gold" id="dlSigned">${icon('file')} Download signed PDF</button><button class="btn" id="dlCert">${icon('shield')} Certificate</button>${send ? `<button class="btn" id="sendCopy">${icon('send')} Send signed copy</button>` : ''}` : ''}
        <button class="btn" id="dlOrig">${icon('eye')} Original</button>
        ${send && env.status === 'sent' ? `<button class="btn" id="remind">${icon('bell')} Remind now</button><button class="btn" id="extend">${icon('clock')} Extend</button><button class="btn" id="void">${icon('x')} Cancel</button>` : ''}
        ${send && env.status === 'expired' ? `<button class="btn" id="extend">${icon('clock')} Extend and continue</button>` : ''}
        ${send && env.status === 'sent' && allSigned ? `<button class="btn btn-gold" id="fin">Make the signed PDF</button>` : ''}
        ${send && env.status === 'completed' && env.contact_id && !env.drive_item_id ? `<button class="btn" id="file">${icon('folder')} Save to client documents</button>` : ''}
        ${send ? `<button class="btn" id="again">${icon('plus')} Copy as new</button><button class="btn" id="tpl">${icon('layers')} Save as template</button>` : ''}
        ${send && env.status === 'completed' ? `<button class="btn" id="voidSigned">${icon('x')} Void</button>` : ''}
        ${state.profile.role === 'owner' && env.status === 'completed' ? `<button class="btn" id="remake" title="Use this if the signed PDF will not open">${icon('pen')} Make the signed PDF again</button>` : ''}
        ${state.profile.role === 'owner' ? `<button class="btn" id="delEnv" title="Delete this document completely">${icon('trash')} Delete</button>` : ''}
      </div></div>
    ${env.status === 'declined' ? `<div class="es-err"><b>Declined.</b> ${esc(signers.filter((s) => s.status === 'declined').map((s) => `${s.name}: ${s.decline_reason || ''}`).join(' · '))}</div>` : ''}
    ${env.status === 'voided' ? `<div class="es-warn"><b>${env.completed_at ? 'Void: this signed document is no longer valid.' : 'Cancelled.'}</b> ${esc(env.voided_reason || '')}</div>` : ''}
    ${env.ircc_esign === 'check' ? '<div class="es-warn">Marked “IRCC form: not sure yet”. Confirm IRCC accepts an electronic signature on this form before you submit it.</div>' : ''}
    <div class="es-b" style="grid-template-columns:1.1fr 1fr">
      <div class="es-card"><h2>Signers</h2>
        ${signers.map((s) => `<div class="es-sg" style="--c:${s.color};cursor:default;margin-bottom:8px"><span class="dot"></span><div class="who"><b>${esc(s.name)}${s.role_label ? ` · ${esc(s.role_label)}` : ''}${env.in_order ? ` <small style="display:inline;color:#8A6D2F">step ${s.sign_order}</small>` : ''}</b>
          <small>${esc(s.email)}</small><small>${[s.sent_at && `emailed ${timeAgo(s.sent_at)}`, s.viewed_at && `opened ${timeAgo(s.viewed_at)}`, s.verified_at && 'email code confirmed', s.signed_at && `signed ${fmtDateTime(s.signed_at)}`].filter(Boolean).join(' · ')}</small></div>
          ${chip(SSTATUS[s.status])}${send && env.status === 'sent' && s.status !== 'signed' ? `<button data-rem="${s.id}" title="Email a reminder to ${esc(s.name)}">${icon('bell')}</button>` : ''}</div>`).join('')}
      </div>
      <div class="es-card"><h2>Details</h2><div class="es-kv">
        <span>Original file</span><b>${esc(env.original_name || '')} · ${env.page_count || '?'} pages</b>
        <span>Signing order</span><b>${env.in_order ? 'In order' : 'Any order'}</b>
        ${irccL && env.ircc_esign !== 'na' ? `<span>IRCC</span><b>${esc(irccL)}</b>` : ''}
        <span>Reminders</span><b>${env.remind_days ? `every ${env.remind_days} days` : 'off'}</b>
        ${env.completed_at ? `<span>Completed</span><b>${fmtDateTime(env.completed_at)}</b>` : ''}
        <span>Original fingerprint</span><b style="font-family:monospace;font-size:11.5px">${esc(env.original_sha256 || '')}</b>
        ${env.final_sha256 ? `<span>Signed fingerprint</span><b style="font-family:monospace;font-size:11.5px">${esc(env.final_sha256)}</b>` : ''}
        ${env.drive_item_id ? `<span>Filed</span><b>In the client’s documents (OneDrive)</b>` : ''}
        ${env.message ? `<span>Message</span><b style="white-space:pre-wrap">${esc(env.message)}</b>` : ''}</div></div>
    </div>
    <div class="es-card"><h2>Audit trail</h2>${events.map((v) => `<div class="es-ev"><time>${fmtDateTime(v.created_at)}</time><span>${esc(EV[v.kind] || v.kind)}${v.signer_id ? ` · ${esc(signers.find((s) => s.id === v.signer_id)?.name || '')}` : ''}${v.detail?.reason ? ` · ${esc(v.detail.reason)}` : ''}${v.detail?.to ? ` · ${esc(v.detail.to)}` : ''}${v.ip ? ` <small class="es-help">IP ${esc(v.ip)}</small>` : ''}</span></div>`).join('') || '<div class="es-empty">No events yet.</div>'}</div>
    <div class="es-card"><h2>Preview</h2><p class="es-help" style="margin:-4px 0 10px">${env.status === 'completed' ? 'The signed PDF. The certificate of completion is kept separately (Certificate button above) and is not part of the document.' : 'The original with each signer’s boxes. Green boxes are done.'}</p><div class="es-pages" id="pv"><button class="btn" id="pvBtn">Show the pages</button></div></div>
  </div>`;
  const open = async (path) => { const { data, error } = await db.storage.from('esign').createSignedUrl(path, 600); if (error) return fail(error); window.open(data.signedUrl, '_blank', 'noopener'); };
  const reload = () => envelope(el, env.id);
  // Saved as a file: a page opened on the link stops working after 10 minutes, and some browsers' own PDF viewer is picky.
  el.querySelector('#dlSigned')?.addEventListener('click', async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try {
      const { data: u, error } = await db.storage.from('esign').createSignedUrl(env.final_path, 60); if (error) throw error;
      const res = await fetch(u.signedUrl, { cache: 'no-store' });   // never an earlier copy kept by the browser
      if (!res.ok) throw new Error('The signed PDF could not be downloaded. Please try again.');
      const data = await res.blob();
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'application/pdf' }));
      a.download = `${String(env.title).replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 100) || 'Document'} - signed.pdf`;
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); toast('Signed PDF saved to your Downloads folder');
    } catch (x) { fail(x); }
    b.disabled = false;
  });
  el.querySelector('#remake')?.addEventListener('click', async (e) => {
    const b = e.currentTarget;
    if (!(await confirmBox('Make the signed PDF again', 'Use this if the signed PDF will not open. It is built again from the same original and the same signatures. The earlier file is kept, and the audit trail and the certificate show the new fingerprint.', 'Make it again'))) return;
    b.disabled = true;
    try { await callFn('esign', { action: 'remake', id: env.id }); toast('Signed PDF made again. You can download it now.'); reload(); } catch (x) { fail(x); b.disabled = false; }
  });
  // The certificate of completion is the record kept in the dashboard; made again if it is missing (documents signed before it existed).
  el.querySelector('#dlCert')?.addEventListener('click', async (e) => {
    const path = `${env.id}/certificate.pdf`;
    let { data, error } = await db.storage.from('esign').createSignedUrl(path, 600);
    if (error && can('esign.send')) { e.target.disabled = true; try { await callFn('esign', { action: 'certificate', id: env.id }); ({ data, error } = await db.storage.from('esign').createSignedUrl(path, 600)); } catch (x) { error = x; } e.target.disabled = false; }
    if (error) return fail(error.message ? error : new Error('The certificate is not available.'));
    window.open(data.signedUrl, '_blank', 'noopener');
  });
  // Nothing is sent automatically: the owner chooses who gets the signed copy.
  el.querySelector('#sendCopy')?.addEventListener('click', () => {
    const opts = [...signers.map((s) => [s.email, `${s.name}${s.role_label ? ` (${s.role_label})` : ''}`]), ...(env.contacts?.email && !signers.some((s) => s.email.toLowerCase() === env.contacts.email.toLowerCase()) ? [[env.contacts.email, `${env.contacts.full_name} (client)`]] : [])];
    modal({ title: 'Send the signed copy', body: `<p class="es-help" style="margin-top:0">The signed PDF is attached to an email from the office mailbox. Only the people you tick get it.</p>
      <div class="field"><label>Send to</label>${opts.map(([m, l], i) => `<label class="check" style="display:flex;gap:8px;align-items:center;margin:6px 0;font-weight:400"><input type="checkbox" data-to="${esc(m)}"> ${esc(l)} <span class="es-help">${esc(m)}</span></label>`).join('')}
        <input class="input" id="scX" placeholder="Another email address (optional)" style="margin-top:6px"></div>
      <label class="check" style="display:flex;gap:8px;align-items:center;font-weight:400"><input type="checkbox" id="scC"> Also attach the certificate of completion</label>
      <div class="field" style="margin-top:10px"><label>Message <span class="es-help">(optional)</span></label><textarea class="input" id="scM" rows="3"></textarea></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Send', cls: 'btn-primary', onClick: async (m) => {
        const to = [...m.querySelectorAll('[data-to]:checked')].map((x) => x.dataset.to), extra = m.querySelector('#scX').value.trim();
        if (extra) { if (!isEmail(extra)) throw new Error('The extra email address is not valid.'); to.push(extra); }
        if (!to.length) throw new Error('Tick at least one person.');
        const r = await callFn('esign', { action: 'send_copy', id: env.id, to, certificate: m.querySelector('#scC').checked, message: m.querySelector('#scM').value });
        toast(`Signed copy sent to ${r.count} ${r.count > 1 ? 'people' : 'person'}`); reload();
      } }] });
  });
  el.querySelector('#dlOrig').onclick = () => open(env.original_path);
  el.querySelector('#remind')?.addEventListener('click', async (e) => { e.target.disabled = true; try { const r = await callFn('esign', { action: 'remind', id: env.id }); toast(`Reminder emailed to ${r.count} ${r.count > 1 ? 'people' : 'person'}`); reload(); } catch (x) { fail(x); e.target.disabled = false; } });
  el.querySelectorAll('[data-rem]').forEach((b) => (b.onclick = async () => { b.disabled = true; try { await callFn('esign', { action: 'remind', id: env.id, signer_id: b.dataset.rem }); toast('Reminder emailed'); reload(); } catch (x) { fail(x); b.disabled = false; } }));
  el.querySelector('#extend')?.addEventListener('click', () => modal({ title: 'Give more time', body: '<div class="field"><label>Link works for another</label><select class="input" id="xd"><option value="7">7 days</option><option value="14" selected>14 days</option><option value="30">30 days</option></select></div>',
    actions: [{ label: 'Cancel' }, { label: 'Extend', cls: 'btn-primary', onClick: async (m) => { const { error } = await db.rpc('esign_extend', { p_id: env.id, p_days: +m.querySelector('#xd').value }); if (error) throw error; toast('Expiry extended'); reload(); } }] }));
  el.querySelector('#void')?.addEventListener('click', () => modal({ title: 'Cancel this document', body: '<p class="es-help" style="margin-top:0">The signing links stop working. Signatures already given are kept in the audit trail. This can’t be undone (you can copy it as new).</p><div class="field"><label>Reason</label><input class="input" id="vr" placeholder="e.g. Sent the wrong version"></div>',
    actions: [{ label: 'Go back' }, { label: 'Cancel the document', cls: 'btn-danger', onClick: async (m) => { const { error } = await db.rpc('esign_void', { p_id: env.id, p_reason: m.querySelector('#vr').value }); if (error) throw error; toast('Document cancelled'); reload(); } }] }));
  el.querySelector('#voidSigned')?.addEventListener('click', () => modal({ title: 'Void this signed document', body: '<p class="es-help" style="margin-top:0">The document stays on record with its audit trail and certificate, marked <b>Void</b> (no longer valid). Use this when it was replaced or should not be used. To remove a test completely, use Delete.</p><div class="field"><label>Reason</label><input class="input" id="vr2" placeholder="e.g. Replaced by a corrected version"></div>',
    actions: [{ label: 'Go back' }, { label: 'Void the document', cls: 'btn-danger', onClick: async (m) => { const { error } = await db.rpc('esign_void', { p_id: env.id, p_reason: m.querySelector('#vr2').value }); if (error) throw error; toast('Document voided'); reload(); } }] }));
  el.querySelector('#delEnv')?.addEventListener('click', () => modal({ title: 'Delete this document completely', body: `<p class="es-help" style="margin-top:0">This removes <b>${esc(env.title)}</b>, its signatures, audit trail, certificate and files from Graceful Sign. It can’t be undone. A note of the deletion (who, when, why, who had signed) is kept in the Audit Log.${env.drive_item_id ? ' The copy already filed in the client’s documents (OneDrive) is not touched: delete it there if needed.' : ''}</p>
      <div class="field"><label>Reason</label><input class="input" id="dr" placeholder="e.g. Test document"></div><label class="check" style="display:flex;gap:8px;align-items:center;font-weight:400"><input type="checkbox" id="dsure"> I understand this can’t be undone</label>`,
    actions: [{ label: 'Go back' }, { label: 'Delete', cls: 'btn-danger', onClick: async (m) => {
      if (!m.querySelector('#dsure').checked) throw new Error('Tick the box to confirm.');
      const { data: paths, error } = await db.rpc('esign_delete', { p_id: env.id, p_reason: m.querySelector('#dr').value }); if (error) throw error;
      if (paths?.length) await db.storage.from('esign').remove([...paths, `${env.id}/signed-previous.pdf`]).catch(() => {});
      toast('Document deleted'); location.hash = '#/esign';
    } }] }));
  el.querySelector('#fin')?.addEventListener('click', async (e) => { e.target.disabled = true; try { await callFn('esign', { action: 'finalize', id: env.id }); toast('Signed PDF made'); reload(); } catch (x) { fail(x); e.target.disabled = false; } });
  el.querySelector('#file')?.addEventListener('click', async (e) => { e.target.disabled = true; try { await callFn('esign', { action: 'file', id: env.id }); toast('Saved to the client’s documents'); reload(); } catch (x) { fail(x); e.target.disabled = false; } });
  el.querySelector('#again')?.addEventListener('click', () => copyAsNew(env, signers, fields).catch(fail));
  el.querySelector('#tpl')?.addEventListener('click', () => saveTemplate(env, signers, fields).catch(fail));
  el.querySelector('#pvBtn').onclick = async () => {
    const path = env.status === 'completed' ? env.final_path : env.original_path;
    const { data, error } = await db.storage.from('esign').createSignedUrl(path, 600); if (error) return fail(error);
    const showFields = env.status === 'completed' ? [] : fields;
    await pages(el.querySelector('#pv'), data.signedUrl, (n, f) => { const s = signers.find((x) => x.id === f.signer_id); n.style.setProperty('--c', s?.color || '#2563EB'); n.classList.add('ro'); if (f.value) n.classList.add('val'); n.innerHTML = `<span>${esc(KIND[f.kind]?.[1] || f.kind)} · ${esc((s?.name || '').split(' ')[0])}</span>`; }, showFields);
  };
}

async function copyAsNew(env, signers, fields) {
  const { data: blob, error } = await db.storage.from('esign').download(env.original_path); if (error) throw error;
  const { data: n, error: e1 } = await db.from('sign_envelopes').insert({ title: env.title, message: env.message, contact_id: env.contact_id, case_id: env.case_id, ircc_esign: env.ircc_esign, in_order: env.in_order,
    original_name: env.original_name, original_sha256: env.original_sha256, page_count: env.page_count, expires_days: env.expires_days, remind_days: env.remind_days, template_id: env.template_id }).select().single();
  if (e1) throw e1;
  const path = `${n.id}/original.pdf`;
  const { error: ue } = await db.storage.from('esign').upload(path, blob, { contentType: 'application/pdf' }); if (ue) throw ue;
  await db.from('sign_envelopes').update({ original_path: path }).eq('id', n.id);
  const map = {};
  for (const s of signers) { const { data: ns, error: se } = await db.from('sign_signers').insert({ envelope_id: n.id, name: s.name, email: s.email, role_label: s.role_label, sign_order: s.sign_order, color: s.color }).select().single(); if (se) throw se; map[s.id] = ns.id; }
  const fs = fields.filter((f) => map[f.signer_id]).map((f) => ({ envelope_id: n.id, signer_id: map[f.signer_id], page: f.page, x: f.x, y: f.y, w: f.w, h: f.h, kind: f.kind, label: f.label, required: f.required }));
  if (fs.length) { const { error: fe } = await db.from('sign_fields').insert(fs); if (fe) throw fe; }
  toast('Copied as a new draft'); location.hash = `#/esign/${n.id}`;
}

async function saveTemplate(env, signers, fields) {
  const title = prompt('Template name', env.title); if (!title || !title.trim()) return;
  const { data: blob, error } = await db.storage.from('esign').download(env.original_path); if (error) throw error;
  const tid = crypto.randomUUID(), path = `templates/${tid}.pdf`;
  const { error: ue } = await db.storage.from('esign').upload(path, blob, { contentType: 'application/pdf' }); if (ue) throw ue;
  const roles = signers.map((s, i) => ({ label: s.role_label || `Signer ${i + 1}`, order: s.sign_order, color: s.color }));
  const fs = fields.map((f) => ({ role: signers.findIndex((s) => s.id === f.signer_id), page: f.page, x: +f.x, y: +f.y, w: +f.w, h: +f.h, kind: f.kind, label: f.label, required: f.required })).filter((f) => f.role >= 0);
  const { error: te } = await db.from('sign_templates').insert({ id: tid, title: title.trim(), message: env.message, file_path: path, file_name: env.original_name, page_count: env.page_count, ircc_esign: env.ircc_esign, in_order: env.in_order, roles, fields: fs });
  if (te) { db.storage.from('esign').remove([path]).catch(() => {}); throw te; }
  toast('Template saved. Find it under Graceful Sign → Templates.');
}

// Draws the PDF pages and lays the boxes over them. decorate(node, field) fills each box.
async function pages(host, url, decorate, fields, onPage) {
  host.innerHTML = '<div class="es-empty">Loading the pages…</div>';
  const pdfjs = await lib();
  const pdf = await pdfjs.getDocument({ url }).promise;
  host.innerHTML = '';
  const out = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i), v1 = page.getViewport({ scale: 1 });
    const width = Math.min(host.clientWidth || 860, 880), vp = page.getViewport({ scale: (width / v1.width) * Math.min(2, window.devicePixelRatio || 1) });
    const wrap = document.createElement('div'); wrap.className = 'es-pg'; wrap.dataset.page = i; wrap.style.maxWidth = width + 'px';
    wrap.innerHTML = `<span class="pn">Page ${i} of ${pdf.numPages}</span>`;
    const cv = document.createElement('canvas'); cv.width = vp.width; cv.height = vp.height; wrap.appendChild(cv); host.appendChild(wrap);
    await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
    wrap.dataset.ratio = v1.width / v1.height;
    (fields || []).filter((f) => f.page === i).forEach((f) => wrap.appendChild(box(f, decorate)));
    onPage?.(wrap, i); out.push(wrap);
  }
  return out;
}
function box(f, decorate) {
  const n = document.createElement('div'); n.className = 'es-f' + (f.required === false ? ' opt' : ''); n.dataset.id = f.id;
  Object.assign(n.style, { left: f.x * 100 + '%', top: f.y * 100 + '%', width: f.w * 100 + '%', height: f.h * 100 + '%' });
  decorate?.(n, f); return n;
}

// ───────────────────────── Builder (draft) ─────────────────────────
async function builder(el, env, signers, fields) {
  const me = state.profile;
  let active = signers[0]?.id || null, arm = null, sel = null;
  const { data: c } = env.contact_id ? await db.from('contacts').select('id, full_name, email').eq('id', env.contact_id).single() : { data: null };
  el.innerHTML = `<div class="es">
    <div class="es-top"><div><a href="#/esign" style="color:#F2C462;font-size:13px;font-weight:600">${icon('arrowL')} Graceful Sign</a><h1>${esc(env.title)}</h1><p>Draft · add who signs, then place their boxes on the pages${c ? ` · client: <a href="#/contacts/${c.id}" style="color:#F2C462">${esc(c.full_name)}</a>` : ''}</p></div><div class="grow"></div>
      <div class="es-row"><button class="btn" id="bTpl">${icon('layers')} Save as template</button><button class="btn" id="bDel">${icon('trash')} Delete draft</button><button class="btn btn-gold" id="bSend">${icon('send')} Send for signature</button></div></div>
    <div class="es-b">
      <div class="es-side">
        <div class="es-card"><h2>1. Who signs</h2><div id="sgList"></div>
          <div class="es-row" style="margin-top:8px"><button class="btn btn-sm" id="addSg">${icon('plus')} Add a person</button>${c?.email && !signers.some((s) => s.email.toLowerCase() === c.email.toLowerCase()) ? `<button class="btn btn-sm" id="addClient">${icon('user')} The client</button>` : ''}${!signers.some((s) => s.email.toLowerCase() === (me.email || '').toLowerCase()) ? `<button class="btn btn-sm" id="addMe">${icon('pen')} Me</button>` : ''}</div>
          <label class="check" style="display:flex;gap:8px;align-items:center;margin-top:10px;font-size:13.5px"><input type="checkbox" id="inOrder" ${env.in_order ? 'checked' : ''}> Sign in order (each person after the one before)</label></div>
        <div class="es-card"><h2>2. Place boxes</h2><p class="es-help" style="margin:-4px 0 8px">Choose the person above, pick a box, then click on the page. Drag to move, pull the corner to resize, double-click for options.</p><div class="es-pal" id="pal"></div><div id="cnt" class="es-help" style="margin-top:8px"></div></div>
        <div class="es-card"><h2>3. Message and timing</h2>
          <div class="field"><label>Message in the email <span class="es-help">(optional)</span></label><textarea class="input" id="msg" rows="3" placeholder="e.g. Please sign where marked. Call us with any questions.">${esc(env.message || '')}</textarea></div>
          <div class="row-2"><div class="field"><label>Link works for</label><select class="input" id="expd">${[7, 14, 30, 60, 90].map((d) => `<option value="${d}" ${d === env.expires_days ? 'selected' : ''}>${d} days</option>`).join('')}</select></div>
            <div class="field"><label>Remind every</label><select class="input" id="remd">${[[0, 'No reminders'], [2, '2 days'], [3, '3 days'], [5, '5 days'], [7, '7 days']].map(([d, l]) => `<option value="${d}" ${d === env.remind_days ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
          <div class="field"><label>IRCC form?</label><select class="input" id="irc">${IRCC.map(([k, l]) => `<option value="${k}" ${k === env.ircc_esign ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
      </div>
      <div class="es-pages" id="pgs"></div>
    </div></div>`;
  const sgList = el.querySelector('#sgList'), pal = el.querySelector('#pal');
  const color = (sid) => signers.find((s) => s.id === sid)?.color || '#2563EB';
  const drawSigners = () => {
    sgList.innerHTML = signers.length ? signers.map((s) => `<div class="es-sg ${s.id === active ? 'on' : ''}" data-sg="${s.id}" style="--c:${s.color};margin-bottom:6px"><span class="dot"></span>
      <div class="who"><b>${esc(s.name || 'Name needed')}${s.role_label ? ` · ${esc(s.role_label)}` : ''}</b><small>${esc(s.email || 'Email needed')}${el.querySelector('#inOrder')?.checked ? ` · step ${s.sign_order}` : ''} · ${fields.filter((f) => f.signer_id === s.id).length} boxes</small></div>
      <button data-edit="${s.id}" title="Edit">${icon('edit')}</button><button data-rmsg="${s.id}" title="Remove">${icon('trash')}</button></div>`).join('') : '<div class="es-help">Add the people who sign.</div>';
    pal.style.setProperty('--c', color(active));
    pal.innerHTML = KINDS.map(([k, l, ic]) => `<button data-k="${k}" class="${arm === k ? 'on' : ''}" ${active ? '' : 'disabled'}>${icon(ic)} ${l}</button>`).join('');
    el.querySelector('#cnt').textContent = `${fields.length} box${fields.length === 1 ? '' : 'es'} placed`;
    el.querySelectorAll('.es-pg').forEach((p) => p.classList.toggle('arm', !!arm));
  };
  const saveEnv = async (patch) => { const { error } = await db.from('sign_envelopes').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', env.id); if (error) fail(error); else Object.assign(env, patch); };
  el.querySelector('#msg').onchange = (e) => saveEnv({ message: e.target.value.trim() || null });
  el.querySelector('#expd').onchange = (e) => saveEnv({ expires_days: +e.target.value });
  el.querySelector('#remd').onchange = (e) => saveEnv({ remind_days: +e.target.value });
  el.querySelector('#irc').onchange = (e) => { if (e.target.value === 'no') toast('This form must be signed by hand, so it can’t be sent for e-signature.', true); saveEnv({ ircc_esign: e.target.value }); };
  el.querySelector('#inOrder').onchange = (e) => { saveEnv({ in_order: e.target.checked }); drawSigners(); };

  const editSigner = (s) => modal({ title: s ? 'Edit signer' : 'Add a person to sign',
    body: `<div class="row-2"><div class="field"><label>Full name</label><input class="input" id="sn" value="${esc(s?.name || '')}"></div><div class="field"><label>Email</label><input class="input" id="se" type="email" value="${esc(s?.email || '')}"></div></div>
      <div class="row-2"><div class="field"><label>Signs as <span class="es-help">(e.g. Applicant, Sponsor, Consultant)</span></label><input class="input" id="sr" value="${esc(s?.role_label || '')}" list="esRoles"><datalist id="esRoles">${['Applicant', 'Principal applicant', 'Spouse', 'Sponsor', 'Co-signer', 'Dependent child', 'Employer', 'Consultant', 'Witness'].map((r) => `<option>${r}</option>`).join('')}</datalist></div>
        <div class="field"><label>Step <span class="es-help">(when signing in order)</span></label><input class="input" id="so" type="number" min="1" max="20" value="${s?.sign_order || (Math.max(0, ...signers.map((x) => x.sign_order)) + 1)}"></div></div>`,
    actions: [{ label: 'Cancel' }, { label: s ? 'Save' : 'Add', cls: 'btn-primary', onClick: async (m) => {
      const v = { name: m.querySelector('#sn').value.trim(), email: m.querySelector('#se').value.trim().toLowerCase(), role_label: m.querySelector('#sr').value.trim() || null, sign_order: Math.max(1, +m.querySelector('#so').value || 1) };
      if (v.name.length < 2) throw new Error('Type the person’s full name.');
      if (!isEmail(v.email)) throw new Error('Type a valid email address: the signing link and code go there.');
      if (signers.some((x) => x.id !== s?.id && x.email.toLowerCase() === v.email)) throw new Error('This email is already a signer on this document.');
      if (s) { const { error } = await db.from('sign_signers').update(v).eq('id', s.id); if (error) throw error; Object.assign(s, v); }
      else { const { data, error } = await db.from('sign_signers').insert({ ...v, envelope_id: env.id, color: COLORS[signers.length % COLORS.length] }).select().single(); if (error) throw error; signers.push(data); active = data.id; }
      signers.sort((a, b) => a.sign_order - b.sign_order); drawSigners(); repaintColors();
    } }] });
  const quickAdd = async (name, email, role) => {
    const { data, error } = await db.from('sign_signers').insert({ envelope_id: env.id, name, email: email.toLowerCase(), role_label: role, sign_order: Math.max(0, ...signers.map((x) => x.sign_order)) + 1, color: COLORS[signers.length % COLORS.length] }).select().single();
    if (error) return fail(error);
    signers.push(data); active = data.id; drawSigners();
  };
  el.querySelector('#addSg').onclick = () => editSigner(null);
  el.querySelector('#addClient')?.addEventListener('click', (e) => { e.target.closest('button').remove(); quickAdd(c.full_name, c.email, 'Client'); });
  el.querySelector('#addMe')?.addEventListener('click', (e) => { e.target.closest('button').remove(); quickAdd(me.full_name || me.email, me.email, 'Consultant'); });
  sgList.onclick = async (e) => {
    const ed = e.target.closest('[data-edit]'), rm = e.target.closest('[data-rmsg]'), row = e.target.closest('[data-sg]');
    if (ed) return editSigner(signers.find((s) => s.id === ed.dataset.edit));
    if (rm) { const s = signers.find((x) => x.id === rm.dataset.rmsg); const n = fields.filter((f) => f.signer_id === s.id).length;
      if (!(await confirmBox('Remove signer', `Remove ${s.name || 'this person'}${n ? ` and their ${n} box${n > 1 ? 'es' : ''}` : ''}?`, 'Remove', true))) return;
      const { error } = await db.from('sign_signers').delete().eq('id', s.id); if (error) return fail(error);
      signers.splice(signers.indexOf(s), 1); fields = fields.filter((f) => f.signer_id !== s.id); el.querySelectorAll('.es-f').forEach((n2) => { if (!fields.some((f) => f.id === n2.dataset.id)) n2.remove(); });
      if (active === s.id) active = signers[0]?.id || null; drawSigners(); return; }
    if (row) { active = row.dataset.sg; drawSigners(); }
  };
  pal.onclick = (e) => { const b = e.target.closest('[data-k]'); if (!b || !active) return; arm = arm === b.dataset.k ? null : b.dataset.k; drawSigners(); };

  // Boxes
  const label = (f) => `${KIND[f.kind][1]}${f.label ? `: ${f.label}` : ''} · ${(signers.find((s) => s.id === f.signer_id)?.name || '').split(' ')[0]}`;
  const decorate = (n, f) => { n.style.setProperty('--c', color(f.signer_id)); n.innerHTML = `<span>${esc(label(f))}</span><i class="rz"></i><button class="rm" title="Remove">×</button>`; };
  const repaintColors = () => el.querySelectorAll('.es-f').forEach((n) => { const f = fields.find((x) => x.id === n.dataset.id); if (f) decorate(n, f); });
  const saveField = async (f) => { const { error } = await db.from('sign_fields').update({ x: f.x, y: f.y, w: f.w, h: f.h, label: f.label, required: f.required }).eq('id', f.id); if (error) fail(error); };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const host = el.querySelector('#pgs');
  const { data: url } = await db.storage.from('esign').createSignedUrl(env.original_path, 3600);
  await pages(host, url?.signedUrl, decorate, fields, (wrap, page) => {
    wrap.addEventListener('click', async (e) => {
      if (!arm || e.target.closest('.es-f')) return;
      const r = wrap.getBoundingClientRect(), k = KIND[arm], ratio = +wrap.dataset.ratio;
      const w = k[3], h = k[4] || k[3] * ratio;
      const f = { envelope_id: env.id, signer_id: active, page, kind: arm, required: true, label: null,
        x: +clamp((e.clientX - r.left) / r.width - w / 2, 0, 1 - w).toFixed(4), y: +clamp((e.clientY - r.top) / r.height - h / 2, 0, 1 - h).toFixed(4), w: +w.toFixed(4), h: +h.toFixed(4) };
      const { data, error } = await db.from('sign_fields').insert(f).select().single(); if (error) return fail(error);
      fields.push(data); wrap.appendChild(box(data, decorate)); drawSigners();
    });
  });
  drawSigners();
  // Drag, resize, remove, options
  host.addEventListener('pointerdown', (e) => {
    const n = e.target.closest('.es-f'); if (!n || e.target.closest('.rm')) return;
    const f = fields.find((x) => x.id === n.dataset.id), wrap = n.parentElement, r = wrap.getBoundingClientRect();
    el.querySelectorAll('.es-f.sel').forEach((x) => x.classList.remove('sel')); n.classList.add('sel'); sel = f.id;
    const resize = !!e.target.closest('.rz'), sx = e.clientX, sy = e.clientY, o = { ...f };
    n.setPointerCapture(e.pointerId); e.preventDefault();
    const move = (ev) => {
      const dx = (ev.clientX - sx) / r.width, dy = (ev.clientY - sy) / r.height;
      if (resize) { f.w = +clamp(o.w + dx, 0.015, 1 - f.x).toFixed(4); f.h = +clamp(o.h + dy, 0.01, 1 - f.y).toFixed(4); }
      else { f.x = +clamp(o.x + dx, 0, 1 - f.w).toFixed(4); f.y = +clamp(o.y + dy, 0, 1 - f.h).toFixed(4); }
      Object.assign(n.style, { left: f.x * 100 + '%', top: f.y * 100 + '%', width: f.w * 100 + '%', height: f.h * 100 + '%' });
    };
    const up = () => { n.removeEventListener('pointermove', move); n.removeEventListener('pointerup', up); if (f.x !== o.x || f.y !== o.y || f.w !== o.w || f.h !== o.h) saveField(f); };
    n.addEventListener('pointermove', move); n.addEventListener('pointerup', up);
  });
  host.addEventListener('click', async (e) => {
    const rm = e.target.closest('.rm'); if (!rm) return;
    const n = rm.closest('.es-f'), id = n.dataset.id;
    const { error } = await db.from('sign_fields').delete().eq('id', id); if (error) return fail(error);
    fields = fields.filter((f) => f.id !== id); n.remove(); drawSigners();
  });
  host.addEventListener('dblclick', (e) => {
    const n = e.target.closest('.es-f'); if (!n) return;
    const f = fields.find((x) => x.id === n.dataset.id);
    modal({ title: `${KIND[f.kind][1]} box`, body: `<div class="field"><label>Signer</label><select class="input" id="fs">${signers.map((s) => `<option value="${s.id}" ${s.id === f.signer_id ? 'selected' : ''}>${esc(s.name || s.email)}</option>`).join('')}</select></div>
      <div class="field"><label>Label or hint <span class="es-help">(shown to the signer)</span></label><input class="input" id="fl" value="${esc(f.label || '')}" placeholder="${f.kind === 'text' ? 'e.g. UCI number' : 'optional'}"></div>
      ${['signature', 'date', 'name'].includes(f.kind) ? '' : `<label class="check" style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="fr" ${f.required ? 'checked' : ''}> Required</label>`}`,
      actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async (m) => {
        const patch = { label: m.querySelector('#fl').value.trim() || null, required: m.querySelector('#fr') ? m.querySelector('#fr').checked : true, signer_id: m.querySelector('#fs').value };
        const { error } = await db.from('sign_fields').update(patch).eq('id', f.id); if (error) throw error;
        Object.assign(f, patch); n.classList.toggle('opt', !f.required); decorate(n, f); drawSigners();
      } }] });
  });
  document.addEventListener('keydown', function onKey(e) {
    if (!el.isConnected) return document.removeEventListener('keydown', onKey);
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel && !/input|textarea|select/i.test(document.activeElement?.tagName)) { el.querySelector(`.es-f[data-id="${sel}"] .rm`)?.click(); sel = null; }
    if (e.key === 'Escape' && arm) { arm = null; drawSigners(); }
  });

  el.querySelector('#bDel').onclick = async () => {
    if (!(await confirmBox('Delete draft', `Delete the draft “${env.title}”?`, 'Delete', true))) return;
    const { error } = await db.from('sign_envelopes').delete().eq('id', env.id); if (error) return fail(error);
    db.storage.from('esign').remove([env.original_path]).catch(() => {}); toast('Draft deleted'); location.hash = '#/esign';
  };
  el.querySelector('#bTpl').onclick = () => saveTemplate(env, signers, fields).catch(fail);
  el.querySelector('#bSend').onclick = async (e) => {
    const problems = [];
    if (!signers.length) problems.push('Add at least one person to sign.');
    signers.forEach((s) => { if (!s.name || !isEmail(s.email)) problems.push(`Add the name and email for ${s.role_label || 'each signer'}.`); else if (!fields.some((f) => f.signer_id === s.id)) problems.push(`Place at least one box for ${s.name}.`);
      else if (!fields.some((f) => f.signer_id === s.id && ['signature', 'initials'].includes(f.kind))) problems.push(`${s.name} has no signature or initials box.`); });
    if (env.ircc_esign === 'no') problems.push('You marked this as an IRCC form that must be signed by hand.');
    if (problems.length) return fail(new Error(problems[0]));
    const order = el.querySelector('#inOrder').checked;
    const first = Math.min(...signers.map((x) => x.sign_order));
    const who = order ? `${signers.filter((s) => s.sign_order === first).map((s) => s.name).join(', ')} now (the others when it is their turn)` : signers.map((s) => s.name).join(', ');
    if (!(await confirmBox('Send for signature', `Email ${who} a private link to sign “${env.title}”? After sending, the document and boxes can’t be changed.`, 'Send'))) return;
    const b = e.target.closest('button'); b.disabled = true;
    try { await callFn('esign', { action: 'send', id: env.id }); toast('Sent for signature'); window.dispatchEvent(new Event('refresh-counts')); envelope(el, env.id); }
    catch (x) { fail(x); b.disabled = false; }
  };
}
