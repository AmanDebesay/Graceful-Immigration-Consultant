import { db, state, can, esc, icon, fmtDateTime, timeAgo, rpc, callFn, toast, fail, modal, confirmBox, staffName } from '../core.js';
import { render as renderDoc, requiredMissing, withSignatures, certificate, defaultTitles, LH_DEFAULTS } from '../agreement-templates.js';
import { agrBadge, AGR_TYPE, PRO_BONO_REASON, proBonoBadge, isLetter } from './agreements.js';
import { NE_REASON, CLOSE_KIND, hasPayer } from '../agreement-templates.js';
import { TAX_PLACES, taxPlaces, placeFromText } from '../tax.js';

// With { reuse: true } the signer's saved signature is offered first, and a new one can be saved for next time.
export async function signaturePad(container, { reuse = false } = {}) {
  const saved = reuse ? (await db.from('user_signatures').select('signature').eq('user_id', state.profile.id).maybeSingle()).data?.signature || '' : '';
  const show = (sg) => sg.startsWith('data:image') ? `<img src="${sg}" alt="Your saved signature" style="max-height:110px;max-width:100%">` : `<span style="font-family:'Brush Script MT',cursive;font-size:34px;color:#0B2A5C">${esc(sg)}</span>`;
  container.innerHTML = `<div class="seg" style="margin-bottom:8px">${saved ? '<button type="button" data-m="saved" class="on">My saved signature</button>' : ''}<button type="button" data-m="draw" ${saved ? '' : 'class="on"'}>Draw</button><button type="button" data-m="type">Type</button></div>
    ${saved ? `<div data-p="saved"><div style="border:1px solid #E3DCCD;border-radius:10px;background:#fff;padding:12px;min-height:90px;display:flex;align-items:center">${show(saved)}</div>
      <button type="button" class="btn btn-sm btn-ghost" data-forget style="margin-top:6px">Delete saved signature</button></div>` : ''}
    <div data-p="draw"><canvas width="520" height="150" style="width:100%;max-width:520px;height:150px;border:1px dashed #B9C2D3;border-radius:10px;background:#fff;touch-action:none"></canvas>
      <div><button type="button" class="btn btn-sm" data-clear>Clear</button></div></div>
    <div data-p="type" hidden><input class="input" placeholder="Type your full name" style="font-family:'Brush Script MT',cursive;font-size:28px"></div>
    ${reuse ? `<label class="row" data-keep style="gap:8px;margin-top:10px;font-size:13px" ${saved ? 'hidden' : ''}><input type="checkbox" checked> Save this signature so I can reuse it on future agreements (only you can see it)</label>` : ''}`;
  let mode = saved ? 'saved' : 'draw', drawn = false;
  if (saved) container.querySelector('[data-p="draw"]').hidden = true;
  const cv = container.querySelector('canvas'), ctx = cv.getContext('2d');
  ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.strokeStyle = '#0B2A5C';
  let down = false;
  const pos = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * (cv.width / r.width), (e.clientY - r.top) * (cv.height / r.height)]; };
  cv.onpointerdown = (e) => { down = true; drawn = true; cv.setPointerCapture(e.pointerId); ctx.beginPath(); ctx.moveTo(...pos(e)); };
  cv.onpointermove = (e) => { if (!down) return; ctx.lineTo(...pos(e)); ctx.stroke(); };
  cv.onpointerup = () => { down = false; };
  container.querySelector('[data-clear]').onclick = () => { ctx.clearRect(0, 0, cv.width, cv.height); drawn = false; };
  container.querySelectorAll('[data-m]').forEach((b) => (b.onclick = () => {
    mode = b.dataset.m; container.querySelectorAll('[data-m]').forEach((x) => x.classList.toggle('on', x === b));
    container.querySelector('[data-p="draw"]').hidden = mode !== 'draw'; container.querySelector('[data-p="type"]').hidden = mode !== 'type';
    const sp = container.querySelector('[data-p="saved"]'); if (sp) sp.hidden = mode !== 'saved';
    const keep = container.querySelector('[data-keep]'); if (keep) keep.hidden = mode === 'saved';
  }));
  container.querySelector('[data-forget]')?.addEventListener('click', async () => {
    const { error } = await db.from('user_signatures').delete().eq('user_id', state.profile.id);
    if (error) return fail(error);
    toast('Saved signature deleted'); signaturePad(container, { reuse }).then((g) => Object.assign(get, { inner: g }));
  });
  const own = () => mode === 'saved' ? saved : mode === 'draw' ? (drawn ? cv.toDataURL('image/png') : '') : container.querySelector('[data-p="type"] input').value.trim();
  const get = () => (get.inner ? get.inner() : own());
  // Call after a successful signature: stores a newly drawn/typed signature when "Save" is ticked.
  get.remember = async () => {
    if (get.inner) return get.inner.remember();
    const sig = own();
    if (!reuse || mode === 'saved' || !sig || !container.querySelector('[data-keep] input')?.checked) return;
    await db.from('user_signatures').upsert({ user_id: state.profile.id, signature: sig, updated_at: new Date().toISOString() });
  };
  return get;
}

// Joint agreement: every client gets their own private link.
function jointShare(token, a, co) {
  const kind = `Joint ${AGR_TYPE[a.type]}`;
  const people = [{ name: a.contacts?.full_name, email: a.contacts?.email, phone: a.contacts?.phone, token, signed_at: a.client_signed_at, contact: a.contacts }, ...co];
  const msg = (x) => `Hello ${String(x.name || '').split(' ')[0]}, please ${isLetter(a.type) ? 'read and acknowledge' : 'review and sign'} your ${kind} (${a.number}) from Graceful Immigration Consultant Inc. here: ${signLink(x.token)}  This link is private to you and valid for 30 days. Each person named in the agreement signs with their own link.`;
  const wa = (ph) => String(ph || '').replace(/\D/g, '').replace(/^(?=\d{10}$)/, '1');
  modal({
    title: 'Send to clients for signature', wide: true,
    body: `<p style="margin-bottom:12px">This is a joint agreement. Each client has their <b>own private link</b>; send each person only their link. The agreement is complete when everyone has signed.</p>
      ${people.map((x, i) => `<div class="card" style="padding:12px 14px;margin-bottom:10px"><div class="row" style="justify-content:space-between"><b>${esc(x.name || '')}</b>${x.signed_at ? '<span class="badge b-GREEN">Signed</span>' : '<span class="badge b-gold">Waiting</span>'}</div>
        <div class="row" style="flex-wrap:nowrap;margin-top:8px"><input class="input" value="${esc(signLink(x.token))}" readonly><button class="btn" data-cp="${i}">Copy</button></div>
        <div class="row" style="margin-top:8px">${x.email ? `<button class="btn btn-sm btn-primary" data-em="${i}">${icon('mail')} Email</button>` : ''}
          ${x.phone ? `<a class="btn btn-sm" target="_blank" rel="noopener" href="https://wa.me/${wa(x.phone)}?text=${encodeURIComponent(msg(x))}">WhatsApp</a>` : ''}</div></div>`).join('')}
      <div class="row"><button class="btn" id="rn">Issue new links for everyone</button></div>`,
    onOpen: (m) => {
      m.querySelectorAll('[data-cp]').forEach((b) => (b.onclick = async () => { await navigator.clipboard.writeText(signLink(people[b.dataset.cp].token)).catch(() => {}); toast('Link copied'); }));
      m.querySelectorAll('[data-em]').forEach((b) => (b.onclick = async () => {
        const x = people[b.dataset.em];
        (await import('../crm.js')).composeEmail({ contact: x.contact || { id: a.contact_id, full_name: x.name, email: x.email }, to: x.email, subject: `Please sign: ${kind} ${a.number}`,
          body: `Hello ${String(x.name || '').split(' ')[0]},\n\nPlease ${isLetter(a.type) ? 'read and acknowledge' : 'review and sign'} your ${kind} (${a.number}) from Graceful Immigration Consultant Inc. using this private link:\n\n${signLink(x.token)}\n\nThis link is private to you and valid for 30 days. Each person named in the agreement signs with their own link. If you have any questions before signing, reply to this email or call (403) 915-4230.` });
      }));
      m.querySelector('#rn').onclick = async () => { try { const r = await rpc('renew_agreement_link', { p_id: a.id }); toast('New links issued — the old links no longer work'); m.closest('.overlay').remove(); shareModal(r.token, a); } catch (e) { fail(e); } };
    },
  });
}

// Print one agreement on its own page (no dashboard around it); "Save as PDF" in the print window makes a PDF.
export function printDoc(html, title, banner = '') {
  const w = window.open('', '_blank');
  if (!w) { toast('Allow pop-ups for this site to print'); return; }
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
    <style>body{margin:24px;background:#fff}.pbanner{font:600 13px Arial,sans-serif;color:#9A3412;background:#FFF7ED;border:1px solid #FDBA74;border-radius:8px;padding:8px 12px;margin:0 auto 14px;max-width:820px}@media print{body{margin:0}.pbanner{margin-bottom:10px}}</style></head>
    <body>${banner ? `<div class="pbanner">${banner}</div>` : ''}${html}</body></html>`);
  w.document.close();
  const go = () => { w.focus(); w.print(); };
  const imgs = [...w.document.images].filter((i) => !i.complete);
  imgs.length ? Promise.all(imgs.map((i) => new Promise((r) => { i.onload = i.onerror = r; }))).then(go) : setTimeout(go, 150);
}

const signLink = (token) => `${location.origin}${location.pathname.replace(/app\/?.*$/, '')}public/sign.html?t=${token}`;

// Progress bar at the top of a sent or signed agreement: what has happened and the one thing to do next.
const TR_CSS = `<style>
.sx-panel{margin-bottom:14px}.sx-steps{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}
.sx-step{flex:1;min-width:120px;display:flex;flex-direction:column;gap:2px;padding:10px 12px;border-radius:12px;background:#F6F2E8;border:1px solid #EADFC8}
.sx-step i{width:22px;height:22px;border-radius:50%;border:2px solid #C9BFA8;display:grid;place-items:center;background:#fff}.sx-step i svg{width:13px;height:13px}
.sx-step.on{background:#ECFDF3;border-color:#ABEFC6}.sx-step.on i{background:#12B76A;border-color:#12B76A;color:#fff}
.sx-step.cur{background:#FFF8E8;border-color:#E8C77A}.sx-step.cur i{border-color:#C9A24A}
.sx-step b{font-size:13px;color:#0B2A5C}.sx-step small{font-size:11.5px;color:#667085}
.sx-next{display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:13.5px;color:#344054}.sx-next .grow{flex:1}
</style>`;
function tracker(a, people, manage) {
  if (!['sent', 'viewed', 'signed'].includes(a.status)) return '';
  const f = (t) => (t ? new Date(t).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
  const signed = a.status === 'signed', paper = a.sign_method === 'paper', joint = people.length > 1;
  const n = people.filter((x) => x.signed_at).length, last = people.map((x) => x.signed_at).filter(Boolean).sort().pop();
  const who = joint ? 'the clients' : esc(a.contacts?.full_name?.split(' ')[0] || 'the client');
  const steps = paper
    ? [[!!a.sent_at, 'Printed for signing', f(a.sent_at)], [signed, 'Signed & scan uploaded', signed ? f(a.client_signed_at) : '']]
    : [[!!a.sent_at, 'Signed by RCIC & sent', f(a.sent_at)], [!!a.viewed_at || signed, joint ? 'Opened by a client' : 'Opened by client', f(a.viewed_at)],
      [signed, joint ? `All clients signed (${n}/${people.length})` : 'Client signed', signed ? f(last || a.client_signed_at) : joint && n ? `${n} of ${people.length} signed` : '']];
  steps.push([!!a.copy_sent_at, 'Copy given to client', f(a.copy_sent_at)], [!!a.drive_item_id, 'Saved in client folder', a.drive_item_id ? 'OneDrive · 01 Agreements' : '']);
  const cur = steps.findIndex((s) => !s[0]);
  const bar = steps.map(([done, label, when], i) => `<div class="sx-step${done ? ' on' : i === cur ? ' cur' : ''}"><i>${done ? icon('check') : ''}</i><b>${label}</b><small>${when || (done ? '' : i === cur ? 'next step' : 'waiting')}</small></div>`).join('');
  const canCopyEmail = a.signing_token && a.contacts?.email && !joint;
  let next;
  if (!signed && paper) next = `${icon('clock')} <span><b>Waiting for paper signatures.</b> Print, sign, then upload the scan.</span>`;
  else if (!signed) next = `${icon('clock')} <span><b>${a.viewed_at ? `Opened ${esc(timeAgo(a.viewed_at))}` : 'Not opened yet'}</b> · sent ${esc(timeAgo(a.sent_at))}. Waiting for ${who} to sign.</span><span class="grow"></span>
      ${manage && a.signing_token ? `<button class="btn btn-sm" id="nxCopyLink">Copy link</button><button class="btn btn-sm btn-primary" id="nxShare">${icon('mail')} Email link again</button>` : ''}`;
  else if (!a.copy_sent_at) next = `${icon('mail')} <span><b>Next:</b> give ${who} a copy of the signed agreement (RA 5.5).</span><span class="grow"></span>
      ${manage ? `${canCopyEmail ? `<button class="btn btn-sm btn-gold" id="nxCopy">${icon('mail')} Email signed copy</button>` : joint ? '<span class="dk-muted">Use <b>Send copy</b> next to each client.</span>' : ''}<button class="btn btn-sm" id="nxMark">Already given</button>` : ''}`;
  else if (!a.drive_item_id) next = `${icon('folder')} <span><b>Next:</b> save the signed copy in the client folder.</span><span class="grow"></span>
      ${manage ? `<button class="btn btn-sm btn-gold" id="nxDrive">${icon('folder')} Save to client folder</button>` : ''}`;
  else next = `${icon('check')} <span><b>Complete.</b> Signed, copy given and filed. Nothing left to do.</span>`;
  return `${TR_CSS}<div class="card sx-panel no-print"><div class="card-b"><div class="sx-steps">${bar}</div><div class="sx-next">${next}</div></div></div>`;
}

export async function render(el, [id], { setTitle }) {
  const { data: a, error } = await db.from('agreements').select('*, contacts(id, full_name, email, phone), cases(case_number), agreement_signers(*)').eq('id', id).single();
  if (error) { el.innerHTML = '<div class="alert err">Agreement not found.</div>'; return; }
  setTitle(`${a.number} · ${AGR_TYPE[a.type]}`);
  const manage = can('agreements.manage');
  if (a.status === 'draft' && (manage || can('agreements.draft'))) return editor(el, a, setTitle);

  const people = [{ name: a.contacts?.full_name, email: a.contacts?.email, token: a.signing_token, signed_at: a.client_signed_at },
    ...[...(a.agreement_signers || [])].sort((x, y) => x.position - y.position)];
  const [{ data: events }, versions] = await Promise.all([db.from('agreement_events').select('*').eq('agreement_id', id).order('created_at'), loadVersions(id)]);
  const doc = withSignatures(a.body_html || '', a);
  const paperWaiting = a.sign_method === 'paper' && ['sent', 'viewed'].includes(a.status);
  el.innerHTML = `<div class="toolbar no-print"><a class="btn btn-sm" href="#/agreements">← Agreements</a>${agrBadge(a.status)}<div class="grow"></div>
      <a class="btn" href="#/contacts/${a.contact_id}">${icon('user')} ${esc(a.contacts?.full_name || '')}</a>
      ${a.status === 'signed' && ['consultation', 'retainer'].includes(a.type) && can('pathway.edit') ? `<button class="btn btn-gold" id="pathway">${icon('route')} Start pathway assessment</button>` : ''}
      ${a.status === 'signed' && a.paper_scan_path ? `<button class="btn" id="scan">${icon('file')} Signed paper copy</button>` : ''}
      <button class="btn" id="print">${icon('file')} ${paperWaiting ? 'Print for signing' : 'Print / PDF'}</button>
      ${manage && paperWaiting ? `<button class="btn btn-primary" id="upload">${icon('check')} Upload signed copy</button>` : ''}
      ${manage && ['sent', 'viewed'].includes(a.status) && a.signing_token ? `<button class="btn btn-primary" id="share">${icon('mail')} Share signing link</button>` : ''}
      ${manage ? `<button class="btn" id="reopen" title="Edit this same agreement (same number) and send it again. This version is kept on record.">${icon('edit')} Reopen to edit</button>` : ''}
      ${manage && a.status !== 'void' ? `<button class="btn btn-danger" id="void">Void</button>` : ''}</div>
    ${paperWaiting ? `<div class="alert info no-print"><b>Waiting for paper signatures.</b> This document is locked exactly as it will be printed. 1) Click <b>Print for signing</b>. 2) You and ${(a.agreement_signers || []).length || /JOINT/.test(a.body_html || '') ? 'every client' : 'the client'} sign and date the last page and initial each “Client initials” box. 3) Scan or photograph every page and click <b>Upload signed copy</b>.</div>` : ''}
    ${a.status === 'void' ? `<div class="alert err no-print">Voided ${fmtDateTime(a.voided_at)}: ${esc(a.void_reason || '')}</div>` : ''}
    ${tracker(a, people, manage)}
    <div class="grid g-main">
      <div class="card" style="padding:34px 30px"><div id="doc">${doc}</div>${a.status === 'signed' ? certificate(a, events || []) : ''}</div>
      <div class="grid no-print" style="align-content:start">
        <div class="card"><div class="card-h"><h3>Progress</h3></div><div class="card-b timeline">
          ${(events || []).map((v) => `<div class="tl"><div class="tl-dot">${icon(v.event === 'signed' ? 'check' : v.event === 'viewed' ? 'search' : v.event === 'voided' ? 'x' : v.event === 'reopened' ? 'edit' : 'file')}</div>
            <div class="tl-body"><div class="meta">${fmtDateTime(v.created_at)}${v.ip ? ' · IP ' + esc(v.ip) : ''}</div><b>${esc({ created: 'Draft created', copy_sent: 'Signed copy given to client', sent: 'Signed by RCIC and sent', viewed: 'Opened by client', signed: 'Signed by client', client_signed: 'Signed by one client', paper_prepared: 'Locked and printed for paper signing', paper_signed: 'Signed on paper (scan uploaded)', voided: 'Voided', link_renewed: 'Signing link renewed', review_requested: 'Sent to RCIC for review', review_returned: 'Returned for changes', reopened: `Reopened to edit (version ${v.details?.version || ''} kept)` }[v.event] || v.event)}</b>
            ${v.details?.signed_by ? ` · ${esc(v.details.signed_by)}` : ''}${v.details?.name ? ` · ${esc(v.details.name)}` : ''}${v.details?.by ? ` · ${esc(v.details.by)}` : ''}${v.details?.note ? `<div style="font-size:12.5px;color:var(--muted)">“${esc(v.details.note)}”</div>` : ''}</div></div>`).join('')}</div></div>
        ${versionsCard(versions)}
        ${(a.agreement_signers || []).length ? `<div class="card"><div class="card-h"><h3>Clients signing</h3></div><div class="card-b">
          ${people.map((x, i) =>
            `<div class="row" style="justify-content:space-between;margin-bottom:6px"><span>${esc(x.name || '')}</span><span>${x.signed_at ? `<span class="badge b-GREEN">Signed ${fmtDateTime(x.signed_at)}</span>` : '<span class="badge b-gold">Waiting</span>'}
              ${a.status === 'signed' && x.email ? `<button class="btn btn-sm" data-copy="${i}" title="RA 5.5: email this client their signed copy">${icon('mail')} Send copy</button>` : ''}</span></div>`).join('')}</div></div>` : ''}
        ${a.status === 'signed' ? `<div class="card"><div class="card-b" style="font-size:13px">${a.drive_item_id ? `${icon('folder')} Signed copy saved in the client's OneDrive folder (01 Agreements). <a href="#/contacts/${a.contact_id}">Client documents</a>`
          : manage ? `<div style="margin-bottom:8px">${icon('folder')} The signed copy is not in the client's OneDrive folder yet.</div><button class="btn btn-sm btn-primary" id="toDrive">Save signed copy to client folder</button>` : ''}</div></div>` : ''}
        ${a.body_sha256 ? `<div class="card"><div class="card-b" style="font-size:12px;word-break:break-all"><b>Document fingerprint (SHA-256)</b><br>${esc(a.body_sha256)}</div></div>` : ''}
        ${a.status === 'signed' ? `<div class="alert ok">Signed ${fmtDateTime(a.client_signed_at)}. RA 5.5: send the client a copy of the signed agreement by email and keep the confirmation on file.</div>
          ${a.contacts?.email && !(a.agreement_signers || []).length ? `<button class="btn btn-primary" id="sendCopy">${icon('mail')} Email signed copy to client</button>` : ''}` : ''}
      </div></div>`;
  el.querySelector('#share')?.addEventListener('click', () => shareModal(a.signing_token, a));
  el.querySelector('#pathway')?.addEventListener('click', async () => (await import('./pathways.js')).startPathway({ contactId: a.contact_id, caseId: a.case_id, agreementId: a.id }).catch(fail));
  el.querySelector('#print').onclick = () => printDoc(doc + (a.status === 'signed' ? certificate(a, events || []) : ''), `${a.number} ${a.title}`);
  el.querySelector('#toDrive')?.addEventListener('click', async (ev) => {
    ev.target.disabled = true;
    try { await callFn('files', { action: 'save_agreement', agreement_id: a.id }); toast('Saved to the client folder'); render(el, [id], { setTitle }); }
    catch (e) { fail(e); ev.target.disabled = false; }
  });
  el.querySelector('#scan')?.addEventListener('click', async () => {
    const { data, error: e } = await db.storage.from('agreements').createSignedUrl(a.paper_scan_path, 600);
    e ? fail(e) : window.open(data.signedUrl, '_blank', 'noopener');
  });
  el.querySelector('#upload')?.addEventListener('click', () => modal({
    title: 'Upload the signed paper copy',
    body: `<p style="margin-bottom:10px">Upload a scan or clear photos of <b>every page</b>, with all signatures and initials. One PDF is best (phone scanner apps such as Microsoft Lens make one).</p>
      <div class="field"><label>Signed copy (PDF or photos)</label><input class="input" type="file" id="sf" accept="application/pdf,image/jpeg,image/png,image/webp" multiple></div>
      <div class="field"><label>Date it was signed</label><input class="input" type="date" id="sd" value="${new Date().toLocaleDateString('en-CA')}"></div>`,
    actions: [{ label: 'Cancel' }, { label: 'Record as signed', cls: 'btn-gold', onClick: async (m) => {
      const files = [...m.querySelector('#sf').files];
      if (!files.length) throw new Error('Choose the scanned file.');
      if (files.length > 1 && files.some((f) => f.type === 'application/pdf')) throw new Error('Upload either one PDF or several photos, not both.');
      if (files.some((f) => f.size > 15 * 1024 * 1024)) throw new Error('Each file must be under 15 MB.');
      const paths = [];
      for (const [i, f] of files.entries()) {
        const ext = (f.name.split('.').pop() || 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '');
        const path = `${a.id}/${Date.now()}-${i + 1}.${ext}`;
        const { error: ue } = await db.storage.from('agreements').upload(path, f, { contentType: f.type });
        if (ue) throw ue;
        paths.push(path);
      }
      await rpc('record_paper_signature', { p_id: a.id, p_path: paths[0], p_signed_on: m.querySelector('#sd').value || null });
      // File the scan and the signed record in the client's OneDrive folder too (skipped quietly if storage isn't set up yet)
      const { uploadFile } = await import('../files.js');
      for (const f of files) await uploadFile(f, { contactId: a.contact_id, category: 'agreements', agreementId: a.id, caseId: a.case_id }).catch(() => {});
      await callFn('files', { action: 'save_agreement', agreement_id: a.id }).catch(() => {});
      toast('Recorded as signed'); render(el, [id], { setTitle });
    } }],
  }));
  // RA 5.5: email the signed copy as confirmation (sent from Outlook, kept in Sent Items and on the client file)
  const copied = (to, how = 'email') => rpc('agreement_copy_sent', { p_id: a.id, p_to: to || null, p_how: how }).then(() => render(el, [id], { setTitle })).catch(fail);
  el.querySelector('#nxShare')?.addEventListener('click', () => shareModal(a.signing_token, a));
  el.querySelector('#nxCopy')?.addEventListener('click', () => el.querySelector('#sendCopy')?.click());
  el.querySelector('#nxDrive')?.addEventListener('click', () => el.querySelector('#toDrive')?.click());
  el.querySelector('#nxCopyLink')?.addEventListener('click', async () => { await navigator.clipboard.writeText(signLink(a.signing_token)); toast('Signing link copied'); });
  el.querySelector('#nxMark')?.addEventListener('click', () => modal({
    title: 'Signed copy given to the client', body: `<p style="margin-bottom:10px">RA 5.5: the client must get a copy of the signed agreement. How did they get it?</p>
      <div class="field"><select class="input" id="how"><option value="email">Emailed from Outlook</option><option value="portal">In the client portal</option><option value="in_person">Given in person (printed)</option></select></div>`,
    actions: [{ label: 'Cancel' }, { label: 'Mark as given', cls: 'btn-gold', onClick: async (m) => copied(a.contacts?.full_name, m.querySelector('#how').value) }],
  }));
  el.querySelector('#sendCopy')?.addEventListener('click', async () => (await import('../crm.js')).composeEmail({
    onSent: () => copied(a.contacts?.email),
    contact: a.contacts, subject: `Your signed ${AGR_TYPE[a.type]} (${a.number})`,
    body: `Hello ${a.contacts.full_name.split(' ')[0]},\n\nThank you for signing. As confirmation, your signed copy of ${AGR_TYPE[a.type]} ${a.number} is available at this secure link (valid until ${new Date(a.token_expires_at).toLocaleDateString('en-CA')}):\n\n${signLink(a.signing_token)}\n\nYou can print it or save it as a PDF from that page. Please keep it for your records.` }));
  el.querySelectorAll('[data-copy]').forEach((b) => (b.onclick = async () => {
    const x = people[b.dataset.copy];
    (await import('../crm.js')).composeEmail({ onSent: () => copied(x.email), contact: { ...a.contacts, full_name: x.name }, to: x.email, subject: `Your signed ${AGR_TYPE[a.type]} (${a.number})`,
      body: `Hello ${String(x.name || '').split(' ')[0]},\n\nThank you for signing. Every client named in the agreement has now signed. As confirmation, your signed copy of ${AGR_TYPE[a.type]} ${a.number} is available at this secure link (valid until ${new Date(a.token_expires_at).toLocaleDateString('en-CA')}):\n\n${signLink(x.token)}\n\nYou can print it or save it as a PDF from that page. Please keep it for your records.` });
  }));
  wireVersions(el, versions, a);
  el.querySelector('#reopen')?.addEventListener('click', () => reopenModal(el, a, setTitle));
  el.querySelector('#void')?.addEventListener('click', () => modal({
    title: `Void ${a.number}`, body: `<p style="margin-bottom:10px">The signing link stops working and the agreement is kept for your records. To change it and send it again, use <b>Reopen to edit</b> instead (same agreement, same number).</p><div class="field"><label>Reason</label><input class="input" id="r"></div>`,
    actions: [{ label: 'Cancel' }, { label: 'Void agreement', cls: 'btn-danger', onClick: async (m) => { await rpc('void_agreement', { p_id: id, p_reason: m.querySelector('#r').value || null }); toast('Agreement voided'); render(el, [id], { setTitle }); } }],
  }));
}

// ── Reopen: the same agreement goes back to a draft; the version as it stood (text, fingerprint, signatures) is kept ──
const WAS = { sent: 'sent, not signed', viewed: 'opened, not signed', signed: 'signed', void: 'voided' };
async function loadVersions(id) {
  const { data } = await db.from('agreement_versions').select('*').eq('agreement_id', id).order('version_no', { ascending: false });
  return data || [];
}
function versionsCard(vs) {
  if (!vs.length) return '';
  return `<div class="card no-print"><div class="card-h"><h3>Earlier versions</h3></div><div class="card-b" style="font-size:13px">
    ${vs.map((v, i) => `<div style="${i ? 'border-top:1px solid var(--line);padding-top:8px;margin-top:8px' : ''}"><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><b>Version ${v.version_no}</b>
      ${v.snapshot?.body_html ? `<button class="btn btn-sm" data-ver="${i}">${icon('eye')} View</button>` : ''}</div>
      <div class="dk-muted" style="font-size:12px">${esc(WAS[v.status] || v.status)}${v.snapshot?.client_signed_at ? ` by ${esc(v.snapshot.client_name || '')} on ${fmtDateTime(v.snapshot.client_signed_at)}` : ''} · reopened ${fmtDateTime(v.reopened_at)} by ${esc(staffName(v.reopened_by))}</div>
      <div style="font-size:12.5px">“${esc(v.reason)}”</div></div>`).join('')}
    <div class="dk-muted" style="font-size:11.5px;margin-top:8px">Kept for your records with their signatures, dates, IP addresses and fingerprints. They can't be signed or changed.</div></div></div>`;
}
function wireVersions(el, vs, a) {
  el.querySelectorAll('[data-ver]').forEach((b) => (b.onclick = () => {
    const v = vs[+b.dataset.ver], s = v.snapshot || {};
    printDoc(withSignatures(s.body_html || '', { ...s, signers: v.signers || [] }), `${s.number || a.number} version ${v.version_no}`,
      `EARLIER VERSION ${v.version_no} (${WAS[v.status] || v.status}). Replaced ${new Date(v.reopened_at).toLocaleDateString('en-CA')}: ${v.reason}. Fingerprint ${s.body_sha256 || '—'}. Not valid for signing.`);
  }));
}
function reopenModal(el, a, setTitle) {
  const signed = a.status === 'signed', who = a.client_name || a.contacts?.full_name || 'the client';
  modal({
    title: `Reopen ${a.number} to edit`,
    body: `<p style="margin-top:0">${a.number} goes back to a <b>draft</b> with the same number and everything you filled in, so you can change it (for example who it is with) and then <b>Sign &amp; send</b> it again.</p>
      <ul style="margin:0 0 10px;padding-left:18px;font-size:13px">
        <li>This version (${esc(WAS[a.status] || a.status)}) is kept under <b>Earlier versions</b>, with ${signed ? `${esc(who)}’s signature, ` : ''}the dates, IP addresses and fingerprint. It can still be viewed and printed.</li>
        <li>${a.status === 'void' ? 'The old signing link already stopped working.' : 'The current signing link stops working now.'} Everyone gets a new link when you send it again, and you sign again as the RCIC.</li>
        ${signed ? '<li><b>Only reopen a signed agreement if that signature should not count</b> (for example the wrong person signed). If the client really signed and the terms change, use an Amendment instead.</li>' : ''}</ul>
      <div class="field"><label>Why is it being reopened?</label><input class="input" id="rr" value="${esc(a.status === 'void' ? a.void_reason || '' : '')}" placeholder="e.g. Signed by the wrong person; sending to the applicant"></div>`,
    actions: [{ label: 'Cancel' }, { label: 'Reopen to edit', cls: 'btn-primary', onClick: async (m) => {
      const r = m.querySelector('#rr').value.trim();
      if (!r) throw new Error('Say why it is being reopened.');
      const n = await rpc('reopen_agreement', { p_id: a.id, p_reason: r });
      toast(`Reopened. Version ${n} is kept on record.`);
      render(el, [a.id], { setTitle });
    } }],
  });
}

async function shareModal(token, a) {
  const { data: co } = await db.from('agreement_signers').select('position, name, email, phone, token, signed_at').eq('agreement_id', a.id).order('position');
  if ((co || []).length) return jointShare(token, a, co);
  const link = signLink(token);
  const pd = a.data || {}, viaPayer = pd.party === 'payer' && String(pd.client_name || '').trim();
  const who = viaPayer ? { full_name: pd.client_name, email: pd.client_email || '', phone: pd.client_phone || '' } : a.contacts || {};
  const first = (who.full_name || '').split(' ')[0];
  const msg = `Hello ${first}, please ${isLetter(a.type) ? 'read and acknowledge' : 'review and sign'} your ${AGR_TYPE[a.type]} (${a.number}) from Graceful Immigration Consultant Inc. here: ${link}  The link is private to you and valid for 30 days.`;
  modal({
    title: 'Send to client for signature',
    body: `<p style="margin-bottom:10px">Share this private link with <b>${esc(who.full_name || '')}</b>${viaPayer ? ` (the payer: this agreement is with them, for ${esc(pd.applicant_name || a.contacts?.full_name || '')})` : ''}. Anyone with the link can view and sign, so send it only to them.</p>
      <div class="row" style="flex-wrap:nowrap"><input class="input" id="lk" value="${esc(link)}" readonly><button class="btn" id="cp">Copy</button></div>
      <div class="row" style="margin-top:14px">
        ${who.email ? `<button class="btn btn-primary" id="em">${icon('mail')} Email link</button>` : ''}
        ${who.phone ? `<a class="btn" target="_blank" rel="noopener" href="https://wa.me/${String(who.phone).replace(/\D/g, '').replace(/^(?=\d{10}$)/, '1')}?text=${encodeURIComponent(msg)}">WhatsApp link</a>` : ''}
        <button class="btn" id="rn">Issue new link</button></div>
      <p style="font-size:12.5px;color:var(--muted);margin-top:12px">Email is sent from your Outlook mailbox, saved in Sent Items and logged on the client's file.</p>`,
    onOpen: (m) => {
      m.querySelector('#cp').onclick = async () => { await navigator.clipboard.writeText(link).catch(() => {}); toast('Link copied'); };
      m.querySelector('#em')?.addEventListener('click', async () => { m.closest('.overlay').remove(); (await import('../crm.js')).composeEmail({ contact: a.contacts, to: who.email || undefined, subject: `Please sign: ${AGR_TYPE[a.type]} ${a.number}`,
        body: `Hello ${first},\n\nPlease ${isLetter(a.type) ? 'read and acknowledge' : 'review and sign'} your ${AGR_TYPE[a.type]} (${a.number}) from Graceful Immigration Consultant Inc. using this private link:\n\n${link}\n\nThe link is private to you and valid for 30 days. If you have any questions before signing, reply to this email or call (403) 915-4230.` }); });
      m.querySelector('#rn').onclick = async () => { try { const r = await rpc('renew_agreement_link', { p_id: a.id }); toast('New link issued — the old link no longer works'); m.closest('.overlay').remove(); shareModal(r.token, a); } catch (e) { fail(e); } };
    },
  });
}

async function editor(el, a, setTitle) {
  const d = { ...a.data };
  const T = a.type, byP = d.party === 'payer';
  const EXTRA = ['limited_scope', 'doc_review', 'payer', 'conflict', 'monitoring', 'consent_share'];
  // Where each field shows up in the document: 'lh' letterhead, 'title', 'parties', 'glance' (key terms) or a section number.
  const LH = ['business_name', 'tagline', 'rcic_name', 'rcic_designation', 'rcic_id', 'business_address', 'business_phone', 'business_email', 'website'];
  const SEC = Object.assign(Object.fromEntries(LH.map((k) => [k, ['lh', 'parties']])), { doc_title: ['title'], doc_subtitle: ['title'], agreement_date: ['title'],
    client_name: ['parties'], client_dob: ['parties'], client_address: ['parties'], client_phone: ['parties'], client_email: ['parties'], co: ['parties', 'glance', T === 'consultation' ? '1' : '2'] },
    Object.fromEntries(['payer_other', 'payer_name', 'payer_relationship', 'payer_email', 'payer_phone', 'payer_address', 'payer_refund_to'].map((k) => [k, ['parties', 'glance', T === 'consultation' ? '4' : '9']])),
    T === 'consultation'
      ? { language: ['glance', '6'], gst_rate: ['glance', '4'], province: ['8'], fee_basis: ['glance', '4'], pro_bono_reason: ['4'], relationship: ['1'], pro_bono_note: ['4'], continuing_relationship: ['1'],
          purpose: ['glance', '1'], consult_date: ['glance', '1'], consult_length: ['glance', '1'], consult_method: ['glance', '1'], fee: ['glance', '4'], payment_method: ['4'] }
      : { language: ['glance', '2'], gst_rate: ['glance', '7'], province: ['7', '13', '16'], fee_basis: ['glance', '7'], pro_bono_reason: ['7'], relationship: ['2'], pro_bono_note: ['7'],
          joint_instructions: ['2'], continuing_relationship: ['2'], file_number: ['title'], preliminary_advice: ['1'], consultation_ref: ['1'], assistants: ['2'], other_licensees: ['2'],
          response_time: ['2'], update_time: ['2'], comm_methods: ['glance', '12'], program: ['glance', '4'], scope: ['4'], timeframes: ['4'], instructions: ['5'], designate: ['5'], excluded: ['6'],
          billing: ['glance', '7'], milestones: ['glance', '7'], hourly_rate: ['glance', '7'], est_hours: ['glance', '7'], daily_rate: ['glance', '7'], est_days: ['glance', '7'],
          hourly_schedule: ['7'], invoice_frequency: ['7'], retainer: ['glance', '7'], payment_days: ['7', '9'], retainer_replenish: ['7'], disbursements: ['8'], payment_methods: ['9'],
          interest: ['9'], admin_fee: ['9', '13'], cooling_off: ['10'], successor: ['14'], dispute_days: ['15'] });
  const TAG = { lh: 'Letterhead', title: 'Title', parties: 'Parties', glance: 'Key terms' };
  const tag = (k) => { const s = (SEC[k] || []).filter((x) => x !== 'glance'); return s.length ? `<span class="sec-tag" title="Shown in: ${(SEC[k] || []).map((x) => TAG[x] || '§' + x).join(', ')}">${s.map((x) => TAG[x] || '§' + x).join(' · ')}</span>` : ''; };
  const f = (k, label, type = 'text', extra = '') => `<div class="field"><label>${label} ${tag(k)}</label>${type === 'textarea'
    ? `<textarea class="input" data-k="${k}" ${extra}>${esc(d[k] ?? '')}</textarea>` : `<input class="input" type="${type}" data-k="${k}" value="${esc(d[k] ?? '')}" ${extra}>`}</div>`;
  const sec = (title, inner, open = false, id = '') => `<details class="agr-sec" ${id ? `id="${id}"` : ''} ${open ? 'open' : ''}><summary>${title}</summary><div class="agr-sec-b">${inner}</div></details>`;
  const free = () => d.fee_basis === 'pro_bono';
  const feeArr = sec('Fee arrangement (fees and billing section): paying or no fee', `<div class="row-2"><div class="field"><label>Does the client pay professional fees?</label><select class="input" data-k="fee_basis">
      <option value="paid" ${free() ? '' : 'selected'}>Yes: paying client, professional fees apply</option><option value="pro_bono" ${free() ? 'selected' : ''}>No fee: pro bono, nothing is charged</option></select></div>
    <div class="field pb-only" ${free() ? '' : 'hidden'}><label>Why pro bono</label><select class="input" data-k="pro_bono_reason">
      ${Object.entries(PRO_BONO_REASON).map(([k, l]) => `<option value="${k}" ${(d.pro_bono_reason || 'family') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
    <div class="pb-only" ${free() ? '' : 'hidden'}><div class="row-2">${f('relationship', 'Relationship to you (family/friend, e.g. “cousin”, “friend for 10 years”)')}${f('pro_bono_note', 'Reason in your words (used for “Other reason”)')}</div>
      <small style="color:var(--muted)">Family and friend files add a personal-relationship disclosure the client consents to. Government fees stay the client's responsibility.</small></div>
    <div class="paid-only" ${free() || byP ? 'hidden' : ''}>
      <label class="row" style="gap:8px;margin:12px 0 8px;align-items:flex-start"><input type="checkbox" data-k="payer_other" ${d.payer_other ? 'checked' : ''} style="margin-top:3px">
        <span><b>Someone else pays the fees</b> ${tag('payer_other')}<br><small style="color:var(--muted)">For example a spouse, parent or employer. The client stays the client (the consultation and the file are theirs); invoices and receipts are addressed to the payer.</small></span></label>
      <div id="payerBox" ${d.payer_other ? '' : 'hidden'} style="padding:12px;border:1px dashed var(--line);border-radius:10px;margin-bottom:6px">
        <div class="field"><select class="input" id="payerPick" style="max-width:340px"><option value="">Fill in from Contacts…</option></select></div>
        <div class="row-2">${f('payer_name', 'Payer full name')}${f('payer_relationship', 'Relationship to the client (e.g. spouse, father, employer)')}</div>
        <div class="row-2">${f('payer_email', 'Payer email (invoices and receipts go here)', 'email')}${f('payer_phone', 'Payer phone')}</div>
        ${f('payer_address', 'Payer address')}
        <div class="field"><label>Refunds of unearned fees go to</label><select class="input" data-k="payer_refund_to">
          <option value="payer" ${d.payer_refund_to !== 'client' ? 'selected' : ''}>The payer (who provided the money)</option><option value="client" ${d.payer_refund_to === 'client' ? 'selected' : ''}>The client</option></select></div>
        <input type="hidden" data-k="payer_contact_id" value="${esc(d.payer_contact_id || '')}">
        <small style="color:var(--muted)">The agreement adds a clause: the payer is not a client, gets billing information only, and the client stays responsible for unpaid fees.</small></div></div>`, true);
  const msRows = () => (d.milestones || []).map((m, i) => `<div class="ms-row" data-i="${i}"><input class="input" data-m="name" placeholder="Milestone" value="${esc(m.name)}">
    <input class="input" data-m="included" placeholder="What is included" value="${esc(m.included)}"><input class="input" data-m="fee" type="number" step="0.01" placeholder="Fee" value="${esc(m.fee)}" style="max-width:100px" title="Professional fee">
    <input class="input" data-m="disb" type="number" step="0.01" placeholder="Disb." value="${esc(m.disb ?? '')}" style="max-width:90px" title="Estimated disbursements for this milestone">
    <input class="input ms-due" data-m="due" type="date" value="${esc(m.due ?? '')}" style="max-width:150px" title="Due date (predetermined-date billing)" ${d.billing === 'flat_dates' ? '' : 'hidden'}>
    <button class="btn btn-ghost btn-sm" data-delm="${i}" aria-label="Remove">${icon('trash')}</button></div>`).join('');

  d.co_clients = d.co_clients || [];
  const PARTY_TYPES = ['retainer', 'consultation', 'limited_scope', 'doc_review', 'monitoring'];
  const coRows = () => d.co_clients.map((c, i) => `<div class="co-row" data-i="${i}" style="display:grid;grid-template-columns:1fr 1fr 34px;gap:8px;margin-bottom:8px;padding:10px;border:1px solid var(--line);border-radius:10px">
      <input class="input" data-c="name" placeholder="Full legal name" value="${esc(c.name || '')}"><input class="input" data-c="relationship" placeholder="Relationship (e.g. spouse)" value="${esc(c.relationship || '')}">
      <button class="btn btn-ghost btn-sm" type="button" data-delc="${i}" aria-label="Remove client" title="Remove">${icon('trash')}</button>
      <input class="input" data-c="email" type="email" placeholder="Email" value="${esc(c.email || '')}"><input class="input" data-c="phone" placeholder="Phone" value="${esc(c.phone || '')}"><span></span>
      <input class="input" data-c="dob" type="date" title="Date of birth" value="${esc(c.dob || '')}"><input class="input" data-c="address" placeholder="Address (if different)" value="${esc(c.address || '')}"><span></span>
      <input type="hidden" data-c="contact_id" value="${esc(c.contact_id || '')}"></div>`).join('');
  // The number's code follows the client list (SA/JA, CA/JC); the database applies the same rule on save.
  const number = () => !/^[A-Z]{2}-\d{8}-/.test(a.number || '') || !['retainer', 'consultation'].includes(T) ? a.number
    : (T === 'retainer' ? (d.co_clients.length ? 'JA' : 'SA') : (d.co_clients.length ? 'JC' : 'CA')) + a.number.slice(2);
  const [defTitle, defSub] = defaultTitles(T, d);
  const ph = (v) => `placeholder="${esc(v)}"`;
  const letter = sec('Letterhead & title', `<p style="font-size:12.5px;color:var(--muted);margin-bottom:8px">Changes apply to this agreement only. Leave a box empty to use the standard wording shown in grey. Your usual details are set in Business Settings.</p>
    ${f('doc_title', 'Document title', 'text', ph(defTitle))}${f('doc_subtitle', 'Subtitle under the title', 'text', ph(defSub))}
    ${f('business_name', 'Business name')}${f('tagline', 'Tagline', 'text', ph(LH_DEFAULTS.tagline))}
    <div class="row-2">${f('rcic_name', 'RCIC name')}${f('rcic_id', 'College ID')}</div>${f('rcic_designation', 'Your designation', 'text', ph(LH_DEFAULTS.rcic_designation))}
    ${f('business_address', 'Business address (street, city, postal code)')}
    <div class="row-2">${f('business_phone', 'Business phone')}${f('business_email', 'Business email')}</div>${f('website', 'Website', 'text', ph(LH_DEFAULTS.website))}`);
  const parties = letter + sec('Parties & date', `<div class="row-2">${f('agreement_date', 'Agreement date', 'date')}${f('language', 'Language of service (English or French)')}</div>
    ${PARTY_TYPES.includes(T) ? `<div class="field"><label>Who is this agreement with? <small class="dk-muted">(who signs it)</small></label>
      <div class="seg" id="partySeg"><button type="button" data-party="applicant" class="${byP ? '' : 'on'}">The applicant</button><button type="button" data-party="payer" class="${byP ? 'on' : ''}">The payer</button></div>
      <small class="dk-muted" style="display:block;margin-top:4px">${byP ? 'The payer is the Client: they sign and pay, and the signing link goes to them. The applicant is named as the person the services are for.' : 'The applicant is the Client and signs. To make the agreement with the person paying (a parent, spouse or sponsor), choose The payer.'}</small></div>` : ''}
    ${byP ? `<div class="row" style="gap:8px;margin-bottom:8px"><select class="input" id="partyPick" style="max-width:340px"><option value="">Fill in the payer from Contacts…</option></select></div>` : ''}
    <div class="row-2">${f('client_name', byP ? 'Payer full legal name (the Client)' : 'Client full legal name')}${f(byP ? 'client_relationship' : 'client_dob', byP ? 'Relationship to the applicant (e.g. father, spouse)' : 'Client date of birth', byP ? 'text' : 'date')}</div>
    ${f('client_address', byP ? 'Payer home address' : 'Client home address')}<div class="row-2">${f('client_phone', byP ? 'Payer phone' : 'Client phone')}${f('client_email', byP ? 'Payer email (the signing link goes here)' : 'Client email')}</div>
    ${byP ? `<div style="padding:12px;border:1px dashed var(--line);border-radius:10px;margin:6px 0 10px"><b style="font-size:13px;color:var(--navy)">Applicant: the person the services are for</b>
      <div class="row-2">${f('applicant_name', 'Applicant full legal name')}${f('applicant_dob', 'Applicant date of birth', 'date')}</div>
      ${f('applicant_address', 'Applicant address')}<div class="row-2">${f('applicant_phone', 'Applicant phone')}${f('applicant_email', 'Applicant email')}</div></div>` : ''}
    <div class="row-2"><div class="field"><label>GST / HST: where the fees are paid from ${tag('gst_rate')}</label>
        <select class="input" data-k="tax_mode" id="taxMode"><option value="auto" ${(d.tax_mode || 'auto') === 'auto' ? 'selected' : ''}>Automatic: from the payer's address (or the client's)</option>
          ${TAX_PLACES.map((p) => `<option value="${p.code}" ${d.tax_mode === p.code ? 'selected' : ''}>Set to: ${esc(p.name)}</option>`).join('')}
          <option value="custom" ${d.tax_mode === 'custom' ? 'selected' : ''}>Custom rate (type it)</option></select>
        <small id="taxHint" style="color:var(--muted)"></small></div>${f('province', 'Governing law (province)')}</div>
    <div class="row-2"><div class="field"><label>Tax rate % (0 = not applicable)</label><input class="input" type="number" step="0.01" min="0" max="30" data-k="gst_rate" id="taxRate" value="${esc(d.gst_rate ?? '')}"></div>
      <div class="field" id="taxLblF"><label>Shown on the agreement as</label><select class="input" data-k="tax_label" id="taxLbl"><option value="GST" ${d.tax_label !== 'HST' ? 'selected' : ''}>GST</option><option value="HST" ${d.tax_label === 'HST' ? 'selected' : ''}>HST</option></select></div></div>
    <div class="co-wrap"><label style="font-size:12.5px;font-weight:600;display:block;margin:14px 0 6px">${{ payer: 'The payer — signs this agreement with their own link (set “Relationship” to e.g. “Fee payer — father”)', conflict: 'Other people who consent (e.g. the sponsor) — each signs with their own link', consent_share: 'Other clients giving this consent (optional)' }[T] || `Additional clients — joint ${T === 'consultation' ? 'consultation' : 'retainer'} (e.g. spouse, dependent adult child)`} ${tag('co')}</label>
      <div id="co">${coRows()}</div>
      <div class="row" style="gap:8px;margin-bottom:12px"><select class="input" id="coPick" style="max-width:320px"><option value="">Add a client from Contacts…</option></select>
        <button class="btn btn-sm" type="button" id="coNew">${icon('plus')} Add a person not in Contacts</button></div>
      <div id="coInstr" ${(d.co_clients || []).length && !EXTRA.includes(T) ? '' : 'hidden'}>${T === 'retainer' ? f('joint_instructions', 'How instructions are given by the clients') : ''}
        ${f('continuing_relationship', 'Continuing relationship to disclose (RA 6.2) — only if you already act regularly for one of these clients, e.g. “The RCIC has represented the main client on other files since 2025.”')}
        <div class="alert info" style="font-size:12.5px">RA 6.3: avoid a joint agreement if a dispute between these clients is likely, or their interests may split as the file progresses (for example a separating couple).</div></div></div>`, true);
  const opts = (k, map, def) => `<div class="field"><label>${{ reason_kind: 'Why you are not taking the matter', close_kind: 'Type of letter' }[k]}</label><select class="input" data-k="${k}">
    ${Object.entries(map).map(([v, l]) => `<option value="${v}" ${(d[k] || def) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`;
  const chk = (k, label) => `<label class="row" style="gap:8px;margin-bottom:10px"><input type="checkbox" data-k="${k}" ${d[k] ? 'checked' : ''}> ${label}</label>`;
  const ref = `<div class="row-2">${f('parent_number', 'Agreement no. this relates to')}${f('parent_date', 'Date of that agreement', 'date')}</div>`;
  const tasks = (label) => `<label style="font-size:12.5px;font-weight:600">${label}: name, what is included, fee</label><div id="ms">${msRows()}</div><button class="btn btn-sm" id="addMs" type="button">${icon('plus')} Add line</button>
      <div class="row-2" style="margin-top:12px">${f('payment_days', 'Invoices payable within (days)', 'number')}${f('payment_methods', 'Payment methods')}</div>`;
  const LETTER = {
    limited_scope: () => feeArr + sec('Limited-scope services', `${f('program', 'Program or matter (optional)')}${tasks('Named services (only these are included)')}
      ${f('excluded', 'Excluded — one per line (everything not named is excluded anyway)', 'textarea', 'rows="3"')}
      <div class="row-2">${f('end_date', 'End date (optional)', 'date')}${f('end_trigger', 'Or ends when…')}</div>
      <div class="row-2">${f('forward_days', 'Client forwards all correspondence within (business days)', 'number')}${chk('needs_5476', 'A named service needs communication with IRCC (IMM 5476 in ink)')}</div>`, true),
    doc_review: () => feeArr + sec('Document review', `${f('prepared_by', 'Who prepared the documents (the Client, a family member, another adviser…)')}${f('program', 'Application or program')}
      ${f('documents_list', 'Documents reviewed — one per line', 'textarea', 'rows="5"')}${f('deliverable', 'What the client receives (leave empty for the standard wording)', 'textarea', 'rows="2"')}
      ${f('review_days', 'Review returned within (business days)', 'number')}${tasks('Fee')}`, true),
    payer: () => sec('Third-party payer', `${f('agreement_ref', 'Client agreement this relates to (number)')}<div class="row-2">${f('payer_amount', 'Amount the payer will pay (CAD, empty = the invoices issued)', 'number', 'step="0.01"')}${f('payment_days', 'Payable within (days)', 'number')}</div>
      ${f('payment_methods', 'Payment methods')}<div class="field"><label>Refunds of unearned money go to</label><select class="input" data-k="payer_refund_to"><option value="payer" ${d.payer_refund_to !== 'client' ? 'selected' : ''}>The payer</option><option value="client" ${d.payer_refund_to === 'client' ? 'selected' : ''}>The client</option></select></div>
      ${f('consent_more', 'Anything more the payer may receive, with the client’s consent (leave empty = billing and status only)', 'textarea', 'rows="2"')}
      <div class="alert info" style="font-size:12.5px">Add the payer under “Other signers” above. The payer is not a client, gets billing information only, and cannot give instructions.</div>`, true),
    conflict: () => sec('Conflict of interest', `<div class="field"><label>Type</label><select class="input" data-k="conflict_kind"><option value="general" ${d.conflict_kind !== 'separate' ? 'selected' : ''}>Conflict consent — a possible conflict exists but acting is reasonable</option><option value="separate" ${d.conflict_kind === 'separate' ? 'selected' : ''}>Separate retainers — sponsor and applicant, two files</option></select></div>
      ${f('conflict_desc', 'Plain description of the conflict', 'textarea', 'rows="3"')}${f('manage', 'Why you can still act / safeguards — one per line (conflict consent)', 'textarea', 'rows="3"')}
      ${f('shared_info', 'Information that IS shared between the parties — one per line (separate retainers)', 'textarea', 'rows="2"')}`, true),
    monitoring: () => feeArr + sec('Monitoring plan', `${f('start_date', 'Start date', 'date')}${f('monitored', 'Applications or files monitored — one per line, with numbers', 'textarea', 'rows="3"')}
      ${f('monitor_tasks', 'What you do each month — one per line', 'textarea', 'rows="3"')}<div class="row-2">${f('report_frequency', 'Report to the client')}${f('response_time', 'Respond to questions within')}</div>
      ${f('excluded', 'Not included — one per line', 'textarea', 'rows="3"')}<div class="row-2">${f('monthly_fee', 'Monthly fee before GST (CAD)', 'number', 'step="0.01"')}${f('cancel_days', 'Cancellation notice (days)', 'number')}</div>`, true),
    consent_share: () => sec('Consent to share information', `<div class="row-2">${f('share_name', 'Person who may receive information')}${f('share_relationship', 'Relationship (payer, sponsor, parent…)')}</div>${f('share_contact', 'Their email or phone')}
      ${f('share_what', 'Exactly what may be shared — one per line', 'textarea', 'rows="3"')}${f('share_not', 'Never shared — one per line (empty = standard list)', 'textarea', 'rows="2"')}
      <div class="row-2">${f('share_until', 'Valid until (empty = end of services)', 'date')}${f('share_how', 'How it is shared')}</div>`, true),
    amendment: () => sec('Amendment', `${ref}${f('reason', 'Reason for the amendment', 'textarea')}${f('changes', 'What changes — one per line (scope, services, timelines…)', 'textarea', 'rows="5"')}
      ${f('fee_change', 'Fee changes — one per line (leave empty if the fees stay the same)', 'textarea', 'rows="3"')}${f('effective_date', 'Effective date', 'date')}
      <div class="alert info" style="font-size:12.5px">Everyone who signed the original agreement signs the amendment. Changing fees or scope without a signed amendment is not allowed.</div>`, true),
    non_engagement: () => sec('Non-engagement letter', `<div class="row-2">${f('contact_date', 'Date they contacted you (or the consultation)', 'date')}${opts('reason_kind', NE_REASON, 'scope')}</div>
      ${f('reason_note', 'Reason in your words (used for “Other reason”)')}${f('matter', 'What they asked about (e.g. “a spousal sponsorship for your husband”)', 'textarea', 'rows="2"')}
      ${chk('advice_given', 'General preliminary information was shared (adds a “do not rely on it” statement)')}
      ${f('deadlines', 'Deadlines you know of — one per line (the letter warns the person about them)', 'textarea', 'rows="3"')}
      ${f('documents', 'Documents', 'textarea', 'rows="2"')}${f('fees_note', 'Fees (e.g. “The consultation fee of $150 was earned; nothing else is owing.”)', 'textarea', 'rows="2"')}
      <div class="alert info" style="font-size:12.5px">Send this whenever you decline a matter, including after a consultation, so the person knows in writing that you are not acting for them and that deadlines may apply.</div>`, true),
    termination: () => sec('Closing / termination letter', `${opts('close_kind', CLOSE_KIND, 'completed')}${ref}${f('effective_date', 'Effective date', 'date')}
      ${f('reason', 'Reason (required when you withdraw; the client’s instructions when they end the services)', 'textarea', 'rows="2"')}
      ${f('file_status', 'Status of the file — one per line (what was done, what was submitted, the application status)', 'textarea', 'rows="4"')}
      ${f('deadlines', 'Upcoming deadlines — one per line (write “None” if there are none)', 'textarea', 'rows="3"')}${f('next_steps', 'Next steps for the client — one per line', 'textarea', 'rows="3"')}
      ${f('documents', 'Original documents returned (what, how and when)', 'textarea', 'rows="2"')}${f('final_account', 'Final account — one per line (fees earned, final invoice no., unearned fees refunded)', 'textarea', 'rows="3"')}
      <div class="row-2">${f('trust_refund', 'Money held in trust to refund (CAD, 0 = none)', 'number', 'step="0.01"')}${f('refund_days', 'Refunded within (days)', 'number')}</div>
      ${chk('notify_ircc', 'Tell the client you will notify the authority that you no longer represent them (withdraw the Use of a Representative form)')}
      <div class="row-2">${f('authority', 'Authority to notify')}${f('retention_years', 'Years the file copy is kept', 'number')}</div>`, true),
  };
  const body = LETTER[T] ? parties + LETTER[T]() : T === 'consultation'
    ? parties + feeArr + sec('Consultation', `${f('purpose', 'Purpose of the consultation', 'textarea')}<div class="row-2">${f('consult_date', 'Consultation date', 'date')}${f('consult_length', 'Length')}</div>
      <div class="row-2">${f('consult_method', 'Method (phone, video, in person)')}${f('fee', 'Fee before tax (CAD)', 'number', 'step="0.01"')}</div>${f('payment_method', 'Payment method')}`, true)
    : parties + feeArr
      + sec('1–2. Preliminary advice & general provisions', `${f('file_number', 'File number')}${f('preliminary_advice', 'Summary of preliminary advice given to the client', 'textarea', 'rows="4"')}
        ${f('consultation_ref', 'Initial Consultation Agreement no. (if any)')}${f('assistants', 'People who will assist (names and their role)')}
        ${f('other_licensees', 'Other RCICs of the firm working on this file — name, College ID and what each will do (RA 6.5; leave blank if none)')}
        <div class="row-2">${f('response_time', 'Respond to client inquiries within')}${f('update_time', 'Share government updates within')}</div>${f('comm_methods', 'Preferred method of correspondence')}`)
      + sec('3–6. Services, instructions & exclusions', `${f('program', 'Immigration/citizenship category and program (be specific, e.g. “Permanent Residence — Family Class, spousal, outland”)')}
        ${f('scope', 'Scope of services & major steps (one per line)', 'textarea', 'rows="6"')}${f('timeframes', 'Estimated timeframes (one per line)', 'textarea', 'rows="3"')}
        ${f('instructions', 'Client instructions', 'textarea')}${f('designate', 'Designate who may receive updates (name and access)')}${f('excluded', 'Services NOT included (one per line)', 'textarea', 'rows="3"')}`)
      + sec('7. Fees & billing method', `<div class="field"><label>Billing method (choose one — cannot be switched later)</label><select class="input" data-k="billing">
          ${[['flat', 'Flat fee with payment by milestones'], ['flat_dates', 'Flat fee with payment on predetermined dates'], ['hourly', 'By the hour'], ['daily', 'By the day']].map(([k, l]) => `<option value="${k}" ${(d.billing || 'flat') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div id="flatBox" ${['hourly', 'daily'].includes(d.billing) ? 'hidden' : ''}><label style="font-size:12.5px;font-weight:600">Milestones in chronological order: fee, estimated disbursements${d.billing === 'flat_dates' ? ' and due date' : ''}</label><div id="ms">${msRows()}</div>
          <button class="btn btn-sm" id="addMs">${icon('plus')} Add milestone</button> ${tag('milestones')}</div>
        <div id="hourBox" ${d.billing === 'hourly' ? '' : 'hidden'}><div class="row-2">${f('hourly_rate', 'Hourly rate (CAD)', 'number', 'step="0.01"')}${f('est_hours', 'Anticipated hours', 'number', 'step="0.5"')}</div></div>
        <div id="dayBox" ${d.billing === 'daily' ? '' : 'hidden'}><div class="row-2">${f('daily_rate', 'Daily rate (CAD)', 'number', 'step="0.01"')}${f('est_days', 'Anticipated days', 'number', 'step="0.5"')}</div></div>
        <div id="schedBox" ${['hourly', 'daily'].includes(d.billing) ? '' : 'hidden'}><div class="row-2">${f('hourly_schedule', 'Schedule of payments')}${f('invoice_frequency', 'How often invoices are provided (e.g. monthly)')}</div></div>
        <div class="row-2" style="margin-top:12px">${f('retainer', 'Advance payment held in trust (CAD, 0 = none)', 'number', 'step="0.01"')}${f('payment_days', 'Invoices payable within (days)', 'number')}</div>
        ${f('retainer_replenish', 'When the retainer is replenished')}`, false, 'feeSec')
      + sec('8–10. Disbursements, payment terms & refunds', `${f('disbursements', 'Expected disbursements with estimates (one per line)', 'textarea', 'rows="3"')}${f('payment_methods', 'Payment methods')}
        <div class="row-2">${f('interest', 'Interest on overdue amounts (% per month, 0 = none)', 'number', 'step="0.1"')}${f('admin_fee', 'Admin fee for client-initiated discharge (CAD, 0 = none)', 'number', 'step="0.01"')}</div>
        <label class="row" style="gap:8px"><input type="checkbox" data-k="cooling_off" ${d.cooling_off ? 'checked' : ''}> Include 48-hour cooling-off period with full refund</label>`)
      + sec('15–16. Absence & disputes', `${f('successor', 'Arrangement if you become unavailable (e.g. designated successor RCIC)', 'textarea')}${f('dispute_days', 'Respond to written complaints within (business days)', 'number')}`);

  const manage = can('agreements.manage');
  const versions = await loadVersions(a.id), lastV = versions[0];
  const reopenBanner = lastV ? `<div class="alert info"><b>Reopened ${fmtDateTime(lastV.reopened_at)}</b> (version ${lastV.version_no} was ${esc(WAS[lastV.status] || lastV.status)}): “${esc(lastV.reason)}”.
      Make the changes, then <b>Sign &amp; send</b> again. Earlier versions are kept: ${versions.map((v, i) => `<a href="javascript:void 0" data-ver="${i}">version ${v.version_no}</a>`).join(', ')}.</div>` : '';
  const reviewBanner = a.review_requested_at
    ? `<div class="alert ${manage ? 'warn' : 'info'}"><b>${manage ? `${esc(staffName(a.review_requested_by))} prepared this draft for your review` : `Sent to ${esc(staffName(a.reviewer_id))} for review`}</b> · ${fmtDateTime(a.review_requested_at)}${a.review_note ? `<br>Note: “${esc(a.review_note)}”` : ''}
        ${manage ? '<br>Check every section in the live preview, make any changes, then <b>Sign &amp; send</b> (or <b>Sign on paper</b>). Use <b>Return for changes</b> to send it back.' : '<br>You can still make changes. The RCIC reviews, signs and sends it to the client.'}</div>`
    : a.review_note ? `<div class="alert warn"><b>Changes requested by the RCIC:</b> “${esc(a.review_note)}”<br>Make the changes, then click <b>Send to RCIC again</b>.</div>`
    : manage ? '' : '<div class="alert info">You are preparing a draft. When it is complete, click <b>Send to RCIC for review</b>. Only the RCIC signs and sends agreements to clients.</div>';
  el.innerHTML = `<div class="toolbar"><a class="btn btn-sm" href="#/agreements">← Agreements</a>${agrBadge('draft')}<span style="color:var(--muted)">${esc(AGR_TYPE[T])} · ${esc(a.contacts?.full_name || '')}</span><span id="pbb">${proBonoBadge(d.fee_basis)}</span>
      <div class="grow"></div>${lastV ? '' : `<button class="btn btn-danger" id="del">${icon('trash')}</button>`}<button class="btn" id="save">Save draft</button><button class="btn" id="printDraft" title="Print or save as PDF to review">${icon('file')} Print</button>
      ${manage && a.review_requested_at ? `<button class="btn" id="ret">Return for changes</button>` : ''}
      ${manage ? '' : `<button class="btn btn-gold" id="review">${icon('check')} ${a.review_requested_at ? 'Send to RCIC again' : 'Send to RCIC for review'}</button>`}
      <button class="btn" id="paper" title="Lock it, print it and sign by hand" ${manage ? '' : 'hidden'}>Sign on paper</button><button class="btn btn-gold" id="send" ${manage ? '' : 'hidden'}>${icon('check')} Sign & send</button></div>
    ${reopenBanner}${reviewBanner}
    <div id="missing"></div>
    <div class="agr-layout"><div class="card agr-form">${body}</div><div class="card agr-preview"><div class="card-h"><h3>Live preview</h3><small style="color:var(--muted)">Exactly what the client will sign</small></div><div class="card-b" id="pv"></div></div></div>`;

  const read = () => {
    el.querySelectorAll('[data-k]').forEach((i) => { d[i.dataset.k] = i.type === 'checkbox' ? i.checked : i.type === 'number' ? (i.value === '' ? '' : Number(i.value)) : i.value; });
    d.co_clients = [...el.querySelectorAll('.co-row')].map((r) => Object.fromEntries([...r.querySelectorAll('[data-c]')].map((i) => [i.dataset.c, i.value.trim()])));
    d.milestones = [...el.querySelectorAll('.ms-row')].map((r) => ({ disb: Number(r.querySelector('[data-m="disb"]')?.value || 0), due: r.querySelector('[data-m="due"]')?.value || '', name: r.querySelector('[data-m="name"]').value, included: r.querySelector('[data-m="included"]').value, fee: Number(r.querySelector('[data-m="fee"]').value || 0) }));
  };
  // "You are editing here": mark the parts of the preview that the focused field changes, and bring the first one into view.
  let active = null;
  const keyOf = (t) => t?.dataset?.k || (t?.closest?.('.ms-row') ? 'milestones' : t?.closest?.('.co-wrap') ? 'co' : null);
  const highlight = (scroll) => {
    const pv = el.querySelector('#pv');
    pv.querySelectorAll('.pv-hl').forEach((x) => x.classList.remove('pv-hl'));
    const marks = [];
    for (const s of SEC[active] || []) pv.querySelectorAll(`[data-sec="${s}"]`).forEach((h) => {
      h.classList.add('pv-hl'); marks.push(h);
      if (h.tagName === 'H2') for (let n = h.nextElementSibling; n && n.tagName !== 'H2' && !n.classList.contains('sigpage'); n = n.nextElementSibling) n.classList.add('pv-hl');
    });
    const first = marks.find((m) => !m.classList.contains('glance')) || marks[0];
    if (scroll && first && matchMedia('(min-width:1181px)').matches) {
      const r = first.getBoundingClientRect();
      if (r.top < 136 || r.top > innerHeight * 0.6) scrollTo({ top: scrollY + r.top - 156, behavior: 'smooth' });
    }
  };
  el.querySelector('.agr-form').addEventListener('focusin', (e) => { const k = keyOf(e.target); if (k && k !== active) { active = k; highlight(true); } });
  // GST/HST: automatic from the payer's address (or the client's), a province chosen by hand, or a custom rate
  let TP = TAX_PLACES;
  taxPlaces().then((x) => { TP = x; preview(); });
  const applyTax = () => {
    const mode = d.tax_mode || 'auto', reg = !!String(d.gst_number || '').trim();
    let code = null, src = '';
    if (mode === 'auto') {
      if (hasPayer(d) && String(d.payer_address || '').trim()) { src = "the payer's address"; code = placeFromText(d.payer_address); }
      else { src = byP ? "the payer's address" : "the client's address"; code = placeFromText(d.client_address); }
    } else if (mode !== 'custom') code = mode;
    const p = TP.find((x) => x.code === code);
    let hint = '';
    if (mode === 'custom') { d.tax_place = ''; d.tax_place_name = ''; hint = 'Type the rate and choose GST or HST.'; }
    else if (p) {
      d.tax_place = p.code; d.tax_place_name = p.name; d.gst_rate = reg ? Number(p.rate) : 0; d.tax_label = p.label;
      hint = `${mode === 'auto' ? `From ${src}: ` : 'Set by hand: '}<b>${esc(p.name)}</b> → ${p.code === 'OUT' ? 'zero-rated, no GST/HST' : `${esc(p.label)} ${p.rate}%`}`
        + (reg ? '' : '. No GST/HST number is set in Business details, so no tax is charged.');
    } else hint = `<span style="color:var(--red)">Could not tell the province from ${src}. Add the province to the address, or choose it here.</span>`;
    const r = el.querySelector('#taxRate'), lf = el.querySelector('#taxLblF');
    if (r) { r.disabled = mode !== 'custom' && !!p; if (r.disabled) r.value = d.gst_rate; }
    if (lf) lf.hidden = mode !== 'custom';
    const h = el.querySelector('#taxHint'); if (h) h.innerHTML = hint;
  };
  const preview = () => {
    read();
    applyTax();
    el.querySelector('#pv').innerHTML = renderDoc(T, { ...d, number: number() });
    if (active) highlight(false);
    const [dt, ds] = defaultTitles(T, d), ti = el.querySelector('[data-k="doc_title"]'), si = el.querySelector('[data-k="doc_subtitle"]');
    if (ti) ti.placeholder = dt; if (si) si.placeholder = ds;
    if (number() !== a.number) { a.number = number(); setTitle(`${a.number} · ${AGR_TYPE[T]}`); }
    const miss = requiredMissing(T, d);
    el.querySelector('#missing').innerHTML = miss.length ? `<div class="alert info">Still needed before sending: <b>${miss.map(esc).join(', ')}</b></div>` : '';
  };
  let t; el.querySelector('.agr-form').addEventListener('input', () => { clearTimeout(t); t = setTimeout(preview, 250); });
  const syncFree = () => {
    el.querySelectorAll('.pb-only').forEach((x) => (x.hidden = !free()));
    el.querySelectorAll('.paid-only').forEach((x) => (x.hidden = free()));
    const fs = el.querySelector('#feeSec'); if (fs) fs.hidden = free();
    el.querySelector('#pbb').innerHTML = proBonoBadge(d.fee_basis);
  };
  el.querySelector('.agr-form').addEventListener('change', (e) => {
    if (e.target.dataset.k === 'fee_basis') { read(); syncFree(); }
    if (e.target.dataset.k === 'payer_other') { const pb = el.querySelector('#payerBox'); if (pb) pb.hidden = !e.target.checked; }
    if (e.target.dataset.k === 'billing') {
      const b = e.target.value;
      el.querySelector('#flatBox').hidden = ['hourly', 'daily'].includes(b); el.querySelector('#hourBox').hidden = b !== 'hourly';
      el.querySelector('#dayBox').hidden = b !== 'daily'; el.querySelector('#schedBox').hidden = !['hourly', 'daily'].includes(b);
      el.querySelectorAll('.ms-due').forEach((i) => (i.hidden = b !== 'flat_dates'));
    }
    preview();
  });
  const wireMs = () => el.querySelectorAll('[data-delm]').forEach((b) => (b.onclick = () => { b.closest('.ms-row').remove(); preview(); }));
  el.querySelector('#addMs')?.addEventListener('click', () => { read(); d.milestones.push({ name: '', included: '', fee: 0, disb: 0, due: '' }); el.querySelector('#ms').innerHTML = msRows(); wireMs(); });
  const drawCo = () => {
    el.querySelector('#co').innerHTML = coRows();
    el.querySelectorAll('[data-delc]').forEach((b) => (b.onclick = () => { read(); d.co_clients.splice(Number(b.dataset.delc), 1); drawCo(); }));
    const ci = el.querySelector('#coInstr'); if (ci) ci.hidden = !d.co_clients.length || EXTRA.includes(T);
    preview();
  };
  el.querySelector('#coNew').onclick = () => { read(); d.co_clients.push({ name: '', relationship: '', dob: '', email: '', phone: '', address: '', contact_id: '' }); drawCo(); };
  import('../fin.js').then(({ contactsList }) => contactsList()).then((list) => {
    const pp = el.querySelector('#payerPick');
    if (pp) {
      pp.innerHTML += (list || []).filter((c) => c.id !== a.contact_id).map((c) => `<option value="${c.id}">${esc(c.full_name)}${c.email ? ' · ' + esc(c.email) : ''}</option>`).join('');
      pp.onchange = async () => {
        if (!pp.value) return;
        const { data: c } = await db.from('contacts').select('*').eq('id', pp.value).single();
        pp.value = ''; if (!c) return;
        const set = (k, v) => { const i = el.querySelector(`[data-k="${k}"]`); if (i) i.value = v || ''; };
        set('payer_name', c.full_name); set('payer_email', c.email); set('payer_phone', c.phone); set('payer_contact_id', c.id);
        set('payer_address', [c.address, c.city, c.province, c.postal_code, c.country].filter(Boolean).join(', '));
        preview();
      };
    }
    const pp2 = el.querySelector('#partyPick');
    if (pp2) {
      pp2.innerHTML += (list || []).filter((c) => c.id !== a.contact_id).map((c) => `<option value="${c.id}">${esc(c.full_name)}${c.email ? ' · ' + esc(c.email) : ''}</option>`).join('');
      pp2.onchange = async () => {
        if (!pp2.value) return;
        const { data: c } = await db.from('contacts').select('*').eq('id', pp2.value).single();
        pp2.value = ''; if (!c) return;
        const set = (k, v) => { const i = el.querySelector(`[data-k="${k}"]`); if (i) i.value = v || ''; };
        set('client_name', c.full_name); set('client_email', c.email); set('client_phone', c.phone);
        set('client_address', [c.address, c.city, c.province, c.postal_code, c.country].filter(Boolean).join(', ')); d.client_contact_id = c.id;
        preview();
      };
    }
    const pick = el.querySelector('#coPick');
    pick.innerHTML += (list || []).filter((c) => c.id !== a.contact_id).map((c) => `<option value="${c.id}">${esc(c.full_name)}${c.email ? ' · ' + esc(c.email) : ''}</option>`).join('');
    pick.onchange = async () => {
      if (!pick.value) return;
      const { data: c } = await db.from('contacts').select('*').eq('id', pick.value).single();
      pick.value = ''; if (!c) return;
      read();
      d.co_clients.push({ contact_id: c.id, name: c.full_name || '', relationship: '', dob: c.date_of_birth || '', email: c.email || '', phone: c.phone || '',
        address: [c.address, c.city, c.province, c.postal_code, c.country].filter(Boolean).join(', ') });
      drawCo();
    };
  }).catch(() => {});
  wireMs(); syncFree(); drawCo();
  el.querySelector('#partySeg')?.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-party]'); if (!b || (b.dataset.party === 'payer') === byP) return;
    try {
      read();
      const C = ['name', 'dob', 'address', 'phone', 'email'];
      if (b.dataset.party === 'payer') {
        C.forEach((k) => { d['applicant_' + k] = d['client_' + k] || ''; });
        let p = d.payer_other && String(d.payer_name || '').trim() ? { name: d.payer_name, email: d.payer_email, phone: d.payer_phone, address: d.payer_address, rel: d.payer_relationship, id: d.payer_contact_id } : null;
        if (!p) {
          const { data: f } = await db.from('client_files').select('payer_contact_id').eq('contact_id', a.contact_id).maybeSingle();
          const { data: c } = f?.payer_contact_id && f.payer_contact_id !== a.contact_id ? await db.from('contacts').select('*').eq('id', f.payer_contact_id).single() : { data: null };
          if (c) p = { name: c.full_name, email: c.email, phone: c.phone, address: [c.address, c.city, c.province, c.postal_code, c.country].filter(Boolean).join(', '), rel: '', id: c.id };
        }
        Object.assign(d, { party: 'payer', payer_other: false, client_name: p?.name || '', client_email: p?.email || '', client_phone: p?.phone || '', client_address: p?.address || '', client_dob: '',
          client_relationship: p?.rel || '', client_contact_id: p?.id || '' });
      } else {
        Object.assign(d, { party: 'applicant', payer_other: !!String(d.client_name || '').trim(), payer_name: d.client_name || '', payer_email: d.client_email || '', payer_phone: d.client_phone || '',
          payer_address: d.client_address || '', payer_relationship: d.client_relationship || '', payer_contact_id: d.client_contact_id || '' });
        C.forEach((k) => { d['client_' + k] = d['applicant_' + k] || ''; delete d['applicant_' + k]; });
        delete d.client_relationship; delete d.client_contact_id;
      }
      const { error } = await db.from('agreements').update({ data: d }).eq('id', a.id); if (error) throw error;
      toast(b.dataset.party === 'payer' ? 'The agreement is now with the payer' : 'The agreement is now with the applicant');
      render(el, [a.id], { setTitle });
    } catch (err) { fail(err); }
  });

  const save = async () => { read(); d.co_clients = d.co_clients.filter((c) => Object.entries(c).some(([k, v]) => k !== 'contact_id' && v)); const { error } = await db.from('agreements').update({ data: d }).eq('id', a.id); if (error) throw error; };
  el.querySelector('#save').onclick = async () => { try { await save(); toast('Draft saved'); } catch (e) { fail(e); } };
  wireVersions(el, versions, a);
  if (el.querySelector('#del')) el.querySelector('#del').onclick = async () => {
    if (!(await confirmBox('Delete draft', 'Delete this draft agreement?', 'Delete', true))) return;
    const { error } = await db.from('agreements').delete().eq('id', a.id); if (error) return fail(error);
    toast('Draft deleted'); location.hash = '#/agreements';
  };
  el.querySelector('#review')?.addEventListener('click', async () => {
    try { await save(); } catch (e) { return fail(e); }
    const miss = requiredMissing(T, d);
    const rcics = state.staff.filter((x) => x.active && ['owner', 'rcic'].includes(x.role));
    modal({
      title: 'Send to RCIC for review',
      body: `${miss.length ? `<div class="alert warn" style="margin-bottom:10px">Still missing: <b>${miss.map(esc).join(', ')}</b>. You can send it anyway and say why in the note.</div>` : '<div class="alert ok" style="margin-bottom:10px">All required details are filled in.</div>'}
        <div class="field"><label>Reviewer (RCIC)</label><select class="input" id="rv">${rcics.map((x) => `<option value="${x.id}" ${x.id === a.reviewer_id ? 'selected' : ''}>${esc(x.full_name || x.email)}</option>`).join('')}</select></div>
        <div class="field"><label>Note for the RCIC (optional)</label><textarea class="input" id="rn" rows="3" placeholder="e.g. Client asked about paying in two instalments; spouse's date of birth to confirm.">${esc(a.review_requested_at ? a.review_note || '' : '')}</textarea></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Send for review', cls: 'btn-gold', onClick: async (m) => {
        await rpc('request_agreement_review', { p_id: a.id, p_reviewer: m.querySelector('#rv').value, p_note: m.querySelector('#rn').value });
        toast('Sent to the RCIC for review'); render(el, [a.id], { setTitle });
      } }],
    });
  });
  el.querySelector('#ret')?.addEventListener('click', () => modal({
    title: 'Return for changes',
    body: `<p style="margin-bottom:10px">${esc(staffName(a.review_requested_by))} gets a task with your note.</p><div class="field"><label>What needs to change</label><textarea class="input" id="rn" rows="4"></textarea></div>`,
    actions: [{ label: 'Cancel' }, { label: 'Return draft', cls: 'btn-primary', onClick: async (m) => {
      await save();
      await rpc('return_agreement_draft', { p_id: a.id, p_note: m.querySelector('#rn').value });
      toast('Returned with your note'); render(el, [a.id], { setTitle });
    } }],
  }));
  el.querySelector('#printDraft').onclick = () => { read(); printDoc(renderDoc(T, { ...d, number: number() }), `${number()} draft`, 'DRAFT for review — not for signing. To sign on paper, use “Sign on paper” so the printed copy is the one kept on file.'); };
  el.querySelector('#paper').onclick = async () => {
    try { await save(); } catch (e) { return fail(e); }
    const miss = requiredMissing(T, d);
    if (miss.length) return fail(new Error('Complete these first: ' + miss.join(', ')));
    if (!(await confirmBox('Sign on paper', 'This locks the agreement exactly as shown (it can no longer be edited, only voided) and opens it for printing. Everyone signs the printout, then you upload the scan. Continue?', 'Lock and print'))) return;
    try {
      const html = renderDoc(T, { ...d, number: number() });
      await rpc('prepare_paper_agreement', { p_id: a.id, p_body_html: html });
      printDoc(html, `${number()} ${a.title}`);
      toast('Locked for paper signing'); render(el, [a.id], { setTitle });
    } catch (e) { fail(e); }
  };
  el.querySelector('#send').onclick = async () => {
    try { await save(); } catch (e) { return fail(e); }
    const miss = requiredMissing(T, d);
    if (miss.length) return fail(new Error('Complete these first: ' + miss.join(', ')));
    let getSig;
    modal({
      title: 'Sign & send', body: `<p style="margin-bottom:10px">By signing, you confirm the terms as the RCIC. The document is then <b>frozen</b> (fingerprinted with SHA-256) and a private signing link is created for the client. It can no longer be edited, only voided.</p>
        <div id="pad"></div>`,
      onOpen: async (m) => { getSig = await signaturePad(m.querySelector('#pad'), { reuse: true }); },
      actions: [{ label: 'Cancel' }, { label: 'Sign & create link', cls: 'btn-gold', onClick: async () => {
        const sig = getSig(); if (!sig) throw new Error('Add your signature.');
        const r = await rpc('send_agreement', { p_id: a.id, p_body_html: renderDoc(T, { ...d, number: number() }), p_rcic_signature: sig });
        await getSig.remember().catch(() => {});
        toast('Agreement signed and ready to send');
        const { data: fresh } = await db.from('agreements').select('*, contacts(id, full_name, email, phone)').eq('id', a.id).single();
        await render(el, [a.id], { setTitle });
        shareModal(r.token, fresh);
      } }],
    });
  };
}
