// Client documents like File Explorer (the explorer itself is in file-browser.js). Plus "Requested": the documents asked for in the case checklists, as cards
// with their status (waiting for the client, to review, accepted) and a reminder email.
import { db, state, can, esc, icon, fmtDate, fmtDateTime, staffName, toast, fail, confirmBox, callFn, modal } from './core.js';
import { browse, CSS, fileIcon, folderIcon, size } from './file-browser.js';
import { DOC_CAT, canUploadDocs, canDeleteDocs, openDoc, uploadDialog, editDoc } from './files.js';

const NO = { agreements: '01', documents: '02', forms: '03', correspondence: '04', decisions: '05', representative: '06' };
const FOLDERS = Object.keys(NO);
// After an upload the page draws the explorer again: it opens at the folder the person was in.
let keep = null;

/** Explorer for one client's documents. ctx: { contact: {id, full_name, drive_folder_name}, docs, caseId?, onRoot? (link "All clients"), reload, changed? }
 * The six standard folders have their key as id; the folders staff made come from client_folders. */
export async function explorer(el, ctx) {
  const cid = ctx.contact.id, name = ctx.contact.drive_folder_name || ctx.contact.full_name || 'Client';
  const { data: made, error } = await db.from('client_folders').select('id, parent_id, category, name').eq('contact_id', cid).order('name').limit(2000);
  if (error) fail(error);
  const own = new Set((made || []).map((f) => f.id));
  const dir = (f) => { own.add(f.id); return { id: f.id, parent: f.parent_id || f.category || null, name: f.name }; };
  const doc = (d) => ({ id: d.id, parent: own.has(d.folder_id) ? d.folder_id : d.category, name: d.name, size: d.size, mime: d.mime, date: d.created_at, type: d.doc_type || DOC_CAT[d.category], raw: d });
  const into = (p) => (NO[p] ? { category: p } : { folder_id: p }), under = (p) => (NO[p] ? { category: p } : { parent_id: p });
  const call = (action, body) => callFn('files', { action, contact_id: cid, ...body });
  let at = keep?.contact === cid ? keep.at : null; keep = null;
  const refresh = () => { keep = { contact: cid, at }; return ctx.reload(); };
  const update = (n, r) => doc(Object.assign(n.raw, r));
  const S = {
    key: `client:${cid}`, rootName: name, start: at, at: (p) => { at = p; }, maxDepth: 6, can: { add: canUploadDocs(), del: canDeleteDocs() },
    before: ctx.onRoot ? '<a href="#" data-before>All clients</a><span>›</span>' : '', onBefore: ctx.onRoot, refresh,
    note: 'Stored in OneDrive. Opening a file is recorded in the audit log.', deleteNote: 'It goes to the OneDrive recycle bin and is removed from this list.',
    folders: [...FOLDERS.map((k) => ({ id: k, parent: null, name: `${NO[k]} ${DOC_CAT[k]}`, fixed: true })), ...(made || []).map(dir)],
    files: ctx.docs.map(doc),
    mkdir: async (p, n) => dir(await call('folder_create', { name: n, ...(p ? under(p) : {}) })),
    rename: async (n, v) => (n.raw ? update(n, await call('update', { id: n.id, name: v })) : dir(await call('folder_rename', { id: n.id, name: v }))),
    move: async (n, p) => (n.raw ? update(n, await call('move', { id: n.id, ...into(p) })) : dir(await call('folder_move', { id: n.id, ...(p ? under(p) : {}) }))),
    copy: async (n, p) => { const d = await call('copy', { id: n.id, ...into(p) }), r = { ...d, contacts: n.raw.contacts, cases: n.raw.cases }; ctx.changed?.({ add: r }); return doc(r); },
    remove: async (n) => {
      if (n.raw) { await call('delete', { id: n.id }); return ctx.changed?.({ remove: [n.id] }); }
      const r = await call('folder_delete', { id: n.id, with_contents: true }); ctx.changed?.({ remove: r.documents || [] });
    },
    open: (n) => openDoc(n.id), link: async (n) => (await call('open', { id: n.id })).url,
    details: ({ raw: d }) => [['Added', fmtDateTime(d.created_at)], ['By', d.uploaded_by ? staffName(d.uploaded_by) : 'Client (portal)'], ['Case', d.cases?.case_number]],
    extra: (n) => (canUploadDocs() ? [['edit', 'Type / new version', (draw) => editDoc(n.raw, (r) => { Object.assign(n, update(n, r)); draw(); })]] : []),
    upload: (files, to, { dirs, dirFor, folder }, { path }) => uploadDialog({ contactId: cid, caseId: ctx.caseId, folderName: ctx.contact.drive_folder_name, category: path[0]?.fixed ? path[0].id : dirs ? 'documents' : undefined,
      folderId: to && !NO[to] ? to : null, intoName: to && !NO[to] ? path.map((f) => f.name).join(' › ') : '', files, ...(dirs ? { dirs, dirFor, docType: folder.slice(0, 120) } : {}) }, refresh),
  };
  browse(el, S);
}

/** Requested documents (from the case checklists) as status cards, with "Remind client". */
export async function requests(el, contact) {
  const { data: lists } = await db.from('case_checklists').select('id, name, created_at, cases!inner(contact_id, case_number)').eq('cases.contact_id', contact.id);
  const ids = (lists || []).map((l) => l.id);
  const [{ data: items }, { data: files }] = await Promise.all([
    ids.length ? db.from('case_checklist_items').select('id, checklist_id, label, section, status, required, note, done_at, stage').in('checklist_id', ids).eq('stage', 'documents').order('sort') : { data: [] },
    db.from('client_documents').select('id, name, size, created_at, uploaded_by, checklist_item_id').eq('contact_id', contact.id).not('checklist_item_id', 'is', null)]);
  const fOf = (it) => (files || []).filter((f) => f.checklist_item_id === it.id);
  const st = (it) => (it.status === 'done' ? 'ok' : it.status === 'na' ? 'na' : fOf(it).length ? 'review' : 'wait');
  const LBL = { wait: ['Waiting for client', '#E2AE45'], review: ['To review', '#D92D20'], ok: ['Accepted', '#12B76A'], na: ['Not needed', '#98A2B3'] };
  let tab = 'all';
  const age = (it) => { const l = (lists || []).find((x) => x.id === it.checklist_id); return l ? Math.round((Date.now() - new Date(l.created_at)) / 864e5) : 0; };
  const draw = () => {
    const all = items || [], n = (k) => all.filter((it) => st(it) === k).length, shown = all.filter((it) => tab === 'all' || st(it) === tab);
    el.innerHTML = `${CSS}<div class="row" style="justify-content:space-between;align-items:flex-end;gap:10px;flex-wrap:wrap">
        <div class="rq-tabs">${[['all', 'All docs', all.length], ['wait', 'Waiting for client', n('wait')], ['review', 'To review', n('review')], ['ok', 'Accepted', n('ok')]].map(([k, l, c]) => `<button data-t="${k}" class="${tab === k ? 'on' : ''}">${l}<b>${c}</b></button>`).join('')}</div>
        ${n('wait') && contact.email && can('crm.edit') ? `<button class="btn btn-sm btn-gold" id="rem">${icon('mail')} Remind client (${n('wait')})</button>` : ''}</div>
      ${!all.length ? `<div class="empty" style="padding:22px">${icon('checksq')}<div>No documents requested yet. Start a checklist on the client's case and the documents to collect appear here as cards. The client uploads them in the portal.</div></div>`
      : `<div class="rq">${shown.map((it) => { const s = st(it), [l, c] = LBL[s], fs = fOf(it), pct = s === 'ok' ? 100 : s === 'review' ? 66 : s === 'na' ? 100 : 15;
        return `<button class="rq-c" data-it="${it.id}">${s === 'review' ? '<span class="dot" title="New upload to review"></span>' : ''}<span class="rq-ic">${icon(s === 'ok' ? 'check' : 'plus')}</span><b>${esc(it.label)}</b>
          <div class="rq-pills"><span class="rq-p" style="--c:${c}"><i></i>${l}</span>${s === 'wait' ? `<span class="rq-p">${icon('clock')} ${age(it)} day${age(it) === 1 ? '' : 's'}</span>` : ''}${fs.length ? `<span class="rq-p">${fs.length} file${fs.length > 1 ? 's' : ''}</span>` : ''}${it.required ? '' : '<span class="rq-p">Optional</span>'}</div>
          <div class="rq-bar" style="--c:${c}"><i style="width:${pct}%"></i></div></button>`; }).join('')}</div>`}`;
  };
  draw();
  el.onclick = async (e) => {
    const t = e.target.closest('[data-t]'), c = e.target.closest('[data-it]');
    if (t) { tab = t.dataset.t; return draw(); }
    if (e.target.closest('#rem')) {
      const wait = (items || []).filter((it) => st(it) === 'wait');
      const { composeEmail } = await import('./crm.js');
      return composeEmail({ contact, subject: 'Documents we still need for your application',
        body: `Dear ${contact.full_name.split(' ')[0]},\n\nTo keep your application moving, we still need the following:\n\n${wait.map((it) => `• ${it.label}`).join('\n')}\n\nYou can upload them securely in your client portal, or reply to this email with them attached. If anything is hard to get, let us know and we will help.\n\nThank you,\nGraceful Immigration Consultant Inc.` });
    }
    if (c) {
      const it = items.find((x) => x.id === c.dataset.it), fs = fOf(it);
      modal({ title: it.label, body: `<p class="dk-muted" style="margin-top:0">${esc(it.section || '')}${it.note ? ` · ${esc(it.note)}` : ''}</p>
        <h4 style="margin:6px 0">Uploaded documents</h4>${fs.length ? fs.map((f) => `<div class="check"><div style="flex:1">${fileIcon(f)} <b>${esc(f.name)}</b><br><small class="dk-muted">${size(f.size)} · ${fmtDateTime(f.created_at)} · ${f.uploaded_by ? esc(staffName(f.uploaded_by)) : 'from the client portal'}</small></div><button class="btn btn-sm" data-o="${f.id}">Open</button></div>`).join('') : '<p class="dk-muted">Nothing uploaded yet.</p>'}`,
        onOpen: (m) => m.querySelectorAll('[data-o]').forEach((b) => (b.onclick = () => openDoc(b.dataset.o))),
        actions: can('crm.edit') ? [{ label: 'Not needed', onClick: () => setSt(it, 'na') }, { label: it.status === 'done' ? 'Mark as not accepted' : 'Ask again', onClick: () => setSt(it, 'todo') }, { label: 'Accept', cls: 'btn-gold', onClick: () => setSt(it, 'done') }] : [{ label: 'Close' }] });
    }
  };
  async function setSt(it, status) {
    const { error } = await db.from('case_checklist_items').update({ status, done_by: status === 'done' ? state.profile.id : null, done_at: status === 'done' ? new Date().toISOString() : null }).eq('id', it.id);
    if (error) throw error;
    it.status = status; draw(); toast(status === 'done' ? 'Accepted' : status === 'na' ? 'Marked not needed' : 'Back on the list');
  }
}

/** Marketing files: the team's own folders (New folder, Upload) and the video scripts' files arranged by person then month
 * (or month then person). No client information. onRoot: back to "All clients" (left out on the marketing person's page). */
export async function marketingExplorer(el, { onRoot = null } = {}) {
  const canEdit = can('marketing.edit') || can('marketing.approve');
  const [{ data: m1, error }, { data: f1 }, { data: l1 }] = await Promise.all([
    db.from('video_script_media').select('id, name, mime, size, drive_item_id, web_url, uploaded_by, created_at, section, script_id, video_scripts(title)').order('created_at', { ascending: false }).limit(3000),
    db.from('marketing_folders').select('path, created_by, created_at').order('path'),
    db.from('marketing_library').select('id, folder_path, name, mime, size, uploaded_by, created_at').order('created_at', { ascending: false }).limit(5000)]);
  if (error) { el.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
  const media = m1 || [], SEC = { brief: 'From the office', work: 'Raw footage & drafts', final: 'Final video' };
  let folders = f1 || [], lib = l1 || [];
  const VS = 'Video script files';
  const month = (m) => new Date(m.created_at).toLocaleDateString('en-CA', { month: 'long', year: 'numeric', timeZone: 'America/Edmonton' });
  const monthKey = (m) => new Date(m.created_at).toLocaleDateString('en-CA', { timeZone: 'America/Edmonton' }).slice(0, 7);
  const who = (m) => (m.uploaded_by ? staffName(m.uploaded_by) : 'Unknown');
  let by = (() => { try { return localStorage.getItem('gi_mkt_by') || 'person'; } catch { return 'person'; } })(), path = [], sel = null;
  const keyA = (m) => (by === 'person' ? who(m) : month(m)), keyB = (m) => (by === 'person' ? month(m) : who(m));
  const sortKeys = (list, isMonth) => { const keys = [...new Set(list.map(isMonth ? month : who))];
    return isMonth ? keys.sort((a, b) => monthKey(list.find((m) => month(m) === b)).localeCompare(monthKey(list.find((m) => month(m) === a)))) : keys.sort((a, b) => a.localeCompare(b)); };
  const isVs = () => path[0] === VS, libPath = () => path.join('/');
  const kids = (p) => folders.filter((f) => f.path.startsWith(p ? p + '/' : '') && f.path.split('/').length === (p ? p.split('/').length + 1 : 1));
  const countIn = (p) => lib.filter((x) => x.folder_path === p || x.folder_path.startsWith(p + '/')).length;
  const draw = () => {
    const s = isVs() ? media.find((m) => m.id === sel) : lib.find((x) => x.id === sel);
    const tile = (k, n, attr) => `<button class="fx-item" ${attr}>${folderIcon(!n, true)}<span class="nm">${esc(k)}</span><small>${n} file${n === 1 ? '' : 's'}</small></button>`;
    let area = '';
    if (!path.length) area = tile(VS, media.length, `data-a="${esc(VS)}"`) + kids('').map((f) => tile(f.path, countIn(f.path), `data-lp="${esc(f.path)}"`)).join('');
    else if (isVs()) {
      const inA = path[1] ? media.filter((m) => keyA(m) === path[1]) : [];
      area = !path[1] ? sortKeys(media, by !== 'person').map((k) => tile(k, media.filter((m) => keyA(m) === k).length, `data-a2="${esc(k)}"`)).join('') || '<div class="fx-empty">No video script files yet.</div>'
        : !path[2] ? sortKeys(inA, by === 'person').map((k) => tile(k, inA.filter((m) => keyB(m) === k).length, `data-b="${esc(k)}"`)).join('')
        : inA.filter((m) => keyB(m) === path[2]).map((m) => `<button class="fx-item ${m.id === sel ? 'sel' : ''}" data-m="${m.id}" title="${esc(m.name)}">${fileIcon(m)}<span class="nm">${esc(m.name)}</span><small>${esc(SEC[m.section] || '')}</small></button>`).join('');
    } else {
      const here = libPath(), sub = kids(here), files = lib.filter((x) => x.folder_path === here);
      area = sub.map((f) => tile(f.path.split('/').pop(), countIn(f.path), `data-lp="${esc(f.path)}"`)).join('')
        + files.map((x) => `<button class="fx-item ${x.id === sel ? 'sel' : ''}" data-l="${x.id}" title="${esc(x.name)}">${fileIcon(x)}<span class="nm">${esc(x.name)}</span><small>${size(x.size)}</small></button>`).join('')
        || `<div class="fx-empty">This folder is empty.${canEdit ? '<br>Drag files here, press Upload, or make a folder inside it.' : ''}</div>`;
    }
    const lvl1 = [VS, ...kids('').map((f) => f.path)];
    el.innerHTML = `${CSS}<div class="fx"><nav class="fx-tree"><button data-p="" class="${path.length ? '' : 'on'}">${folderIcon(false)}<span>Marketing files</span></button>
        ${lvl1.map((k) => `<button class="sub ${path[0] === k || (k !== VS && libPath().startsWith(k)) ? 'on' : ''}" ${k === VS ? `data-a="${esc(k)}"` : `data-lp="${esc(k)}"`}>${folderIcon(false)}<span>${esc(k)}</span><small>${k === VS ? media.length : countIn(k)}</small></button>`).join('')}</nav>
      <section class="fx-main"><div class="fx-bar"><div class="fx-path">${icon('folder')}${onRoot ? '<a href="#" data-go="all">All clients</a><span>›</span>' : ''}<a href="#" data-p="">Marketing files</a>${path.map((p, i) => `<span>›</span>${i === path.length - 1 ? `<b>${esc(p)}</b>` : `<a href="#" data-crumb="${i}">${esc(p)}</a>`}`).join('')}</div>
        ${isVs() ? `<div class="seg"><button data-by="person" class="${by === 'person' ? 'on' : ''}">By person</button><button data-by="month" class="${by === 'month' ? 'on' : ''}">By month</button></div>` : ''}
        ${canEdit && !isVs() ? `<button class="btn btn-sm" id="mkNew">${icon('plus')} New folder</button>${path.length ? `<label class="btn btn-sm btn-gold">${icon('upload')} Upload<input type="file" id="mkUp" multiple hidden></label>` : ''}` : ''}</div>
        <div class="fx-area">${area}</div><div id="mkProg" style="font-size:12.5px;padding:0 14px 10px;color:#667085"></div></section>
      <aside class="fx-det">${s ? `<div class="pv">${fileIcon(s, true)}</div><h4>${esc(s.name)}</h4><dl>${isVs() ? `<dt>Script</dt><dd>${esc(s.video_scripts?.title || '')}</dd><dt>Section</dt><dd>${esc(SEC[s.section] || s.section)}</dd>` : `<dt>Folder</dt><dd>${esc(s.folder_path)}</dd>`}<dt>Size</dt><dd>${size(s.size)}</dd><dt>Added</dt><dd>${fmtDateTime(s.created_at)}</dd><dt>By</dt><dd>${esc(who(s))}</dd></dl>
          <div class="acts"><button class="btn btn-sm btn-gold" data-act="open">Open</button>${isVs() ? `<a class="btn btn-sm" href="#/scripts/${s.script_id}">Open the script</a>` : (can('marketing.approve') || s.uploaded_by === state.profile.id) ? `<button class="btn btn-sm btn-ghost" data-act="del" title="Delete">${icon('trash')}</button>` : ''}</div>`
        : `<div class="pv">${folderIcon(false, true)}</div><h4>${esc(path[path.length - 1] || 'Marketing files')}</h4><p class="dk-muted" style="margin:0">${isVs() ? `Files from the video scripts, ${by === 'person' ? 'by who added them, then by month' : 'by month, then by who added them'}.` : 'Your marketing folders: logos, templates, photos, campaigns. Make folders as you need them.'} Double-click a file to open it.</p>`}</aside></div>`;
  };
  draw();
  const openM = async (m) => { if (m) (await import('./views/scripts.js')).openFiles([m], 0); };
  const openL = async (x) => { try { const r = await callFn('marketing-files', { action: 'lib_open', id: x.id }); window.open(r.web_url || r.url, '_blank', 'noopener'); } catch (e) { fail(e); } };
  const reloadLib = async () => { const [{ data: f }, { data: l }] = await Promise.all([db.from('marketing_folders').select('path, created_by, created_at').order('path'), db.from('marketing_library').select('id, folder_path, name, mime, size, uploaded_by, created_at').order('created_at', { ascending: false }).limit(5000)]); folders = f || []; lib = l || []; draw(); };
  const upload = async (list) => {
    const here = libPath(), prog = el.querySelector('#mkProg'), { putChunks } = await import('./files.js');
    for (const [i, f] of [...list].entries()) {
      try {
        prog.textContent = `Uploading ${i + 1} of ${list.length}: ${f.name}…`;
        const { upload_url } = await callFn('marketing-files', { action: 'lib_upload_session', path: here, file_name: f.name, size: f.size });
        const item = await putChunks(upload_url, f, (p) => { prog.textContent = `Uploading ${i + 1} of ${list.length}: ${f.name} · ${Math.round(p * 100)}%`; });
        await callFn('marketing-files', { action: 'lib_register', path: here, item_id: item.id });
      } catch (e) { fail(e); }
    }
    prog.textContent = ''; toast('Uploaded'); reloadLib();
  };
  el.onclick = (e) => {
    const t = e.target.closest('[data-p],[data-a],[data-a2],[data-b],[data-m],[data-lp],[data-l],[data-by],[data-act],[data-go],[data-crumb],#mkNew'); if (!t) return;
    if (t.tagName === 'A' && !t.getAttribute('href').startsWith('#/')) e.preventDefault();
    if (t.dataset.go) return onRoot?.();
    if (t.id === 'mkNew') {
      return modal({ title: 'New folder', body: `<div class="field"><label>Folder name</label><input class="input" id="nf" placeholder="e.g. Logos, Instagram templates, December campaign"></div>${path.length && !isVs() ? `<small class="dk-muted">Inside ${esc(libPath())}</small>` : ''}`,
        actions: [{ label: 'Cancel' }, { label: 'Create', cls: 'btn-gold', onClick: async (m) => {
          const n = m.querySelector('#nf').value.trim(); if (!n) throw new Error('Name the folder.');
          const r = await callFn('marketing-files', { action: 'lib_folder', path: (path.length && !isVs() ? libPath() + '/' : '') + n.replace(/\//g, '-') });
          path = r.path.split('/'); sel = null; toast('Folder created'); await reloadLib();
        } }] });
    }
    if (t.dataset.by) { by = t.dataset.by; path = [VS]; sel = null; try { localStorage.setItem('gi_mkt_by', by); } catch { /* storage off */ } return draw(); }
    if (t.dataset.p !== undefined) { path = []; sel = null; return draw(); }
    if (t.dataset.crumb !== undefined) { path = path.slice(0, +t.dataset.crumb + 1); sel = null; return draw(); }
    if (t.dataset.a) { path = [VS]; sel = null; return draw(); }
    if (t.dataset.a2) { path = [VS, t.dataset.a2]; return draw(); }
    if (t.dataset.b) { path = [VS, path[1], t.dataset.b]; return draw(); }
    if (t.dataset.lp) { path = t.dataset.lp.split('/'); sel = null; return draw(); }
    if (t.dataset.m || t.dataset.l) { sel = t.dataset.m || t.dataset.l; return draw(); }
    if (t.dataset.act === 'open') return isVs() ? openM(media.find((m) => m.id === sel)) : openL(lib.find((x) => x.id === sel));
    if (t.dataset.act === 'del') return (async () => {
      const x = lib.find((y) => y.id === sel); if (!x || !(await confirmBox('Delete file', `Move “${x.name}” to the OneDrive recycle bin?`, 'Delete', true))) return;
      try { await callFn('marketing-files', { action: 'lib_delete', id: x.id }); sel = null; toast('Deleted'); reloadLib(); } catch (err) { fail(err); }
    })();
  };
  el.onchange = (e) => { if (e.target.id === 'mkUp') { upload(e.target.files); e.target.value = ''; } };
  el.ondblclick = (e) => { const f = e.target.closest('[data-m]'), l = e.target.closest('[data-l]'); if (f) openM(media.find((m) => m.id === f.dataset.m)); if (l) openL(lib.find((x) => x.id === l.dataset.l)); };
  el.ondragover = (e) => { if (canEdit && path.length && !isVs()) e.preventDefault(); };
  el.ondrop = (e) => { if (!canEdit || !path.length || isVs()) return; e.preventDefault(); upload(e.dataTransfer.files); };
}
