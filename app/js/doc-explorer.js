// Client documents like File Explorer: folders on the left, big folder and file icons, a path bar, details on the right
// (single click selects, double click opens). Plus "Requested": the documents asked for in the case checklists, as cards
// with their status (waiting for the client, to review, accepted) and a reminder email.
import { db, state, can, esc, icon, fmtDate, fmtDateTime, staffName, toast, fail, confirmBox, callFn, modal } from './core.js';
import { DOC_CAT, canUploadDocs, canDeleteDocs, openDoc, uploadDialog, editDoc } from './files.js';

const NO = { agreements: '01', documents: '02', forms: '03', correspondence: '04', decisions: '05', representative: '06' };
const FOLDERS = Object.keys(NO);
const size = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`);
const KIND = (d) => {
  const n = (d.name || '').toLowerCase(), m = d.mime || '';
  if (/\.pdf$/.test(n) || m.includes('pdf')) return ['PDF', '#D92D20'];
  if (/\.(docx?|rtf|odt)$/.test(n) || m.includes('word')) return ['DOC', '#175CD3'];
  if (/\.(xlsx?|csv|ods)$/.test(n) || m.includes('sheet')) return ['XLS', '#067647'];
  if (/\.(jpe?g|png|gif|webp|heic|bmp|tiff?)$/.test(n) || m.startsWith('image/')) return ['IMG', '#7A5AF8'];
  if (/\.html?$/.test(n) || m.includes('html')) return ['SIGNED', '#B8861F'];
  if (/\.(mp4|mov|avi)$/.test(n) || m.startsWith('video/')) return ['VID', '#DD2590'];
  return [(n.split('.').pop() || 'FILE').slice(0, 4).toUpperCase(), '#475467'];
};
const fileIcon = (d, big) => { const [t, c] = KIND(d); return `<span class="fx-file${big ? ' big' : ''}" style="--c:${c}"><i></i><b>${esc(t)}</b></span>`; };
const folderIcon = (empty, big) => `<span class="fx-folder${empty ? ' fx-e' : ''}${big ? ' big' : ''}"><i></i></span>`;

const CSS = `<style>
.fx{display:grid;grid-template-columns:210px minmax(0,1fr) 250px;border:1px solid #E4DCCB;border-radius:14px;overflow:hidden;background:#fff;min-height:420px;color:#1C2333}
.fx-tree{background:#F8F5EF;border-right:1px solid #EDE5D3;padding:10px 6px;font-size:13px}.fx-tree button{display:flex;gap:8px;align-items:center;width:100%;border:0;background:none;padding:6px 8px;border-radius:8px;cursor:pointer;font:inherit;color:inherit;text-align:left}
.fx-tree button:hover{background:#EFE7D6}.fx-tree button.on{background:#E3ECFB;color:#0B2A5C;font-weight:600}.fx-tree button small{margin-left:auto;color:#98A2B3}.fx-tree .sub{padding-left:16px}
.fx-tree .fx-folder{transform:scale(.55);margin:-6px -8px}
.fx-main{display:flex;flex-direction:column;min-width:0}
.fx-bar{display:flex;gap:8px;align-items:center;padding:8px 10px;border-bottom:1px solid #EDE5D3;flex-wrap:wrap}
.fx-path{flex:1;display:flex;gap:4px;align-items:center;background:#F8F5EF;border:1px solid #EDE5D3;border-radius:8px;padding:5px 10px;font-size:13px;min-width:180px;flex-wrap:wrap}
.fx-path a{color:#0B2A5C}.fx-path span{color:#98A2B3}.fx-bar input{max-width:170px;padding:6px 10px}
.fx-area{flex:1;padding:14px;display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:6px;align-content:start;user-select:none}
.fx-item{display:flex;flex-direction:column;align-items:center;gap:6px;padding:10px 6px;border-radius:10px;border:1px solid transparent;cursor:default;text-align:center;font-size:12.5px;line-height:1.25;background:none;font-family:inherit;color:inherit}
.fx-item:hover{background:#F2F6FD;border-color:#DCE7FA}.fx-item.sel{background:#E3ECFB;border-color:#9DBAF0}
.fx-drop,.fx-list tr.fx-drop td{background:#FFF3D6!important;box-shadow:inset 0 0 0 2px #E2AE45;border-radius:8px}.fx-area.fx-drop{border-radius:0}
.fx-item .nm{overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;word-break:break-word;max-width:100%}.fx-item small{color:#98A2B3;font-size:11px}
.fx-folder{position:relative;width:54px;height:42px;display:inline-block;flex:none}.fx-folder i{position:absolute;inset:6px 0 0;border-radius:4px 6px 6px 6px;background:linear-gradient(180deg,#FCD27B,#F5B83D);box-shadow:inset 0 -2px 0 rgba(0,0,0,.08)}
.fx-folder::before{content:'';position:absolute;left:0;top:0;width:22px;height:10px;border-radius:4px 4px 0 0;background:#E9A92E}.fx-folder.fx-e i{background:linear-gradient(180deg,#F3E3BC,#E9D29C)}.fx-folder.fx-e::before{background:#DDC48A}.fx-path svg{width:16px;height:16px;flex:none;color:#B8861F}
.fx-folder.big{transform:scale(1.25);margin:6px 0}
.fx-file{position:relative;width:40px;height:50px;display:inline-block;flex:none}.fx-file i{position:absolute;inset:0;background:#fff;border:1.5px solid #D0D5DD;border-radius:4px 12px 4px 4px;box-shadow:0 2px 4px rgba(16,24,40,.08)}
.fx-file b{position:absolute;left:-6px;bottom:7px;background:var(--c);color:#fff;font:800 9px var(--sans);padding:2px 4px;border-radius:3px;letter-spacing:.03em}.fx-file.big{transform:scale(1.5);margin:14px 0}
.fx-det{border-left:1px solid #EDE5D3;padding:16px;font-size:13px;background:#FCFBF8;display:flex;flex-direction:column;gap:10px}.fx-det .pv{display:grid;place-items:center;padding:10px 0}
.fx-det h4{margin:0;word-break:break-word;color:#0B2A5C}.fx-det dl{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;margin:0}.fx-det dt{color:#98A2B3}.fx-det dd{margin:0}.fx-det .acts{display:flex;gap:6px;flex-wrap:wrap}
.fx-empty{grid-column:1/-1;text-align:center;color:#98A2B3;padding:40px 0}
.fx-list{width:100%;border-collapse:collapse;font-size:13px;grid-column:1/-1}.fx-list td,.fx-list th{padding:6px 8px;border-bottom:1px solid #F2EBDD;text-align:left}.fx-list tr:hover td{background:#F2F6FD}.fx-list tr.sel td{background:#E3ECFB}
.fx-list .fx-file{transform:scale(.55);margin:-12px -8px -12px -6px}.fx-list .fx-folder{transform:scale(.5);margin:-10px -12px}
@media (max-width:980px){.fx{grid-template-columns:minmax(0,1fr)}.fx-tree,.fx-det{display:none}}
.rq-tabs{display:flex;gap:18px;border-bottom:1px solid #EDE5D3;margin-bottom:14px;font-size:14px}.rq-tabs button{border:0;background:none;padding:8px 0;cursor:pointer;color:#667085;font:inherit;border-bottom:2px solid transparent}.rq-tabs button.on{color:#0B2A5C;font-weight:700;border-color:#0B2A5C}.rq-tabs b{font-size:12px;background:#F2F4F7;border-radius:999px;padding:1px 7px;margin-left:4px}
.rq{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px}
.rq-c{position:relative;background:#fff;border:1px solid #EDE5D3;border-radius:16px;padding:14px;box-shadow:0 4px 14px rgba(16,24,40,.06);cursor:pointer;display:flex;flex-direction:column;gap:8px;text-align:left;font:inherit;color:inherit}
.rq-c:hover{box-shadow:0 10px 24px rgba(16,24,40,.12)}.rq-c b{font-size:14px}.rq-c .dot{position:absolute;top:10px;right:10px;width:9px;height:9px;border-radius:50%;background:#D92D20}
.rq-ic{width:34px;height:34px;border-radius:10px;border:1.5px dashed #9DBAF0;display:grid;place-items:center;color:#2F6FDE}.rq-ic svg{width:16px;height:16px}
.rq-pills{display:flex;gap:6px;flex-wrap:wrap}.rq-p{font-size:11.5px;border:1px solid #EDE5D3;border-radius:8px;padding:2px 8px;display:inline-flex;gap:5px;align-items:center}.rq-p i{width:7px;height:7px;border-radius:50%;background:var(--c)}
.rq-bar{height:5px;border-radius:4px;background:#EEF0F5;overflow:hidden}.rq-bar i{display:block;height:100%;background:var(--c);border-radius:4px}
</style>`;

// Files and folders dropped from the computer → { files, dirs: file → "Folder/Sub", all: every folder path }
async function readDrop(entries) {
  const files = [], dirs = new Map(), all = [];
  const walk = async (en, dir) => {
    if (en.isFile) {
      if (/^(\.|~\$|thumbs\.db$|desktop\.ini$)/i.test(en.name)) return;   // hidden system files
      const f = await new Promise((ok, no) => en.file(ok, no)); files.push(f); if (dir) dirs.set(f, dir); return;
    }
    const at = dir ? `${dir}/${en.name}` : en.name, rd = en.createReader(); all.push(at);
    for (;;) { const part = await new Promise((ok, no) => rd.readEntries(ok, no)); if (!part.length) break; for (const x of part) await walk(x, at); }
  };
  for (const en of entries) await walk(en, '');
  return { files, dirs, all };
}
const cleanFolder = (s) => s.replace(/["*:<>?/\\|#%~&{}]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').replace(/^[. ]+/, '').slice(0, 80).trim();   // as the server does

// After an upload the page draws the explorer again: it opens at the folder the person was in.
let keep = null;

/** Explorer for one client's documents. ctx: { contact: {id, full_name, drive_folder_name}, docs, caseId?, onRoot? (link "All clients"), reload }
 * A place is null (the client's folder), a standard folder's key, or the id of a folder staff made (client_folders). */
export async function explorer(el, ctx) {
  let at = null, sel = null, went = 0, view = (() => { try { return localStorage.getItem('gi_fx_view') || 'icons'; } catch { return 'icons'; } })(), q = '';
  const { data: made, error } = await db.from('client_folders').select('id, parent_id, category, name, created_by, created_at').eq('contact_id', ctx.contact.id).order('name').limit(2000);
  if (error) fail(error);
  let own = made || [];
  if (keep?.contact === ctx.contact.id && (NO[keep.at] || own.some((f) => f.id === keep.at))) at = keep.at;
  keep = null;
  const reload = () => { keep = { contact: ctx.contact.id, at }; return ctx.reload(); };
  const docs = () => ctx.docs, row = (id) => own.find((f) => f.id === id);
  const name = ctx.contact?.drive_folder_name || ctx.contact?.full_name || 'Client';
  const label = (p) => (NO[p] ? `${NO[p]} ${DOC_CAT[p]}` : row(p)?.name || name);
  const up = (p) => { const f = row(p); return f ? f.parent_id || f.category || null : null; };
  const kids = (p) => own.filter((f) => (f.parent_id || f.category || null) === p).map((f) => f.id);
  const filesIn = (p) => docs().filter((d) => (row(d.folder_id) ? d.folder_id === p : d.category === p));
  const deep = (p) => [...filesIn(p), ...kids(p).flatMap(deep)];
  const trail = (p) => (p ? [...trail(up(p)), p] : []);
  const tops = () => [...FOLDERS, ...kids(null)];
  const count = (p) => { const n = deep(p).length, k = kids(p).length; return n ? `${n} item${n > 1 ? 's' : ''}` : k ? `${k} folder${k > 1 ? 's' : ''}` : 'Empty'; };
  // Ctrl + click selects several: 'f:<file id>' and 'd:<folder id>'. drag: what is being dragged inside the page.
  const picks = new Set(); let drag = null;
  const within = (p, id) => trail(p).includes(id);
  const place = (k) => (k[0] === 'd' ? up(k.slice(2)) : ((d) => (row(d?.folder_id) ? d.folder_id : d?.category))(docs().find((x) => x.id === k.slice(2))));
  const canGo = (k, to) => place(k) !== to && (k[0] === 'd' ? !within(to, k.slice(2)) : !!to);
  const moveAll = async (keys, to) => {
    let n = 0;
    try {
      for (const k of keys.filter((x) => canGo(x, to))) {
        const id = k.slice(2), dest = NO[to] ? { category: to } : k[0] === 'd' ? { parent_id: to } : { folder_id: to };
        if (k[0] === 'd') Object.assign(row(id), await callFn('files', { action: 'folder_move', contact_id: ctx.contact.id, id, ...dest }));
        else Object.assign(docs().find((d) => d.id === id), await callFn('files', { action: 'move', id, ...dest }));
        n++;
      }
      if (n) toast(`${n > 1 ? `${n} items moved` : 'Moved'} to ${label(to)}`);
    } catch (e) { fail(e); }
    picks.clear(); sel = null; sorted(); draw();
  };
  const moveBox = (keys) => {
    const from = place(keys[0]), folders = keys.some((k) => k[0] === 'd'), files = keys.some((k) => k[0] === 'f');
    const opts = (k, lvl) => (keys.some((x) => x === `d:${k}`) ? '' : `<option value="${k}" ${k === from ? 'selected' : ''}>${'\u00a0'.repeat(lvl * 4)}${esc(label(k))}</option>${kids(k).map((c) => opts(c, lvl + 1)).join('')}`);
    modal({ title: 'Move to folder', icon: 'folder', body: `<p class="dk-muted" style="margin-top:0">${keys.length > 1 ? `${keys.length} items` : esc(keys[0][0] === 'd' ? label(keys[0].slice(2)) : docs().find((d) => d.id === keys[0].slice(2)).name)}</p><div class="field"><label>Folder</label><select class="input" id="mv">${folders && !files ? `<option value="" ${from ? '' : 'selected'}>${esc(name)} (main folder)</option>` : ''}${tops().map((k) => opts(k, 0)).join('')}</select></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Move', cls: 'btn-gold', onClick: async (m) => moveAll(keys, m.querySelector('#mv').value || null) }] });
  };
  const draw = () => {
    const path = trail(at), dg = canUploadDocs() ? 'draggable="true"' : '', on = (k) => (picks.has(k) ? 'sel' : ''), hit = (t) => !q || t.toLowerCase().includes(q);
    const subs = at ? kids(at).filter((k) => hit(label(k))) : tops();
    const shown = (at ? filesIn(at) : []).filter((d) => hit(`${d.name} ${d.doc_type || ''}`)).sort((a, b) => a.name.localeCompare(b.name));
    const s = docs().find((d) => d.id === sel), mine = row(at);
    const branch = (k, lvl) => { const n = deep(k).length; return `<button class="sub ${at === k ? 'on' : ''}" ${row(k) ? dg : ''} style="padding-left:${16 + lvl * 12}px" data-go="${k}">${folderIcon(!n && !kids(k).length)}<span>${esc(label(k))}</span><small>${n || ''}</small></button>${path.includes(k) ? kids(k).map((c) => branch(c, lvl + 1)).join('') : ''}`; };
    el.innerHTML = `${CSS}<div class="fx">
      <nav class="fx-tree"><button data-go="root" class="${at ? '' : 'on'}">${folderIcon(false)}<span>${esc(name)}</span></button>${tops().map((k) => branch(k, 0)).join('')}</nav>
      <section class="fx-main"><div class="fx-bar">
        <div class="fx-path">${icon('folder')}${ctx.onRoot ? '<a href="#" data-go="all">All clients</a><span>›</span>' : ''}<a href="#" data-go="root">${esc(name)}</a>${path.map((p, i) => `<span>›</span>${i === path.length - 1 ? `<b>${esc(label(p))}</b>` : `<a href="#" data-go="${p}">${esc(label(p))}</a>`}`).join('')}</div>
        <input class="input" id="fxq" placeholder="Search" value="${esc(q)}" ${at ? '' : 'hidden'}>
        <div class="seg"><button data-v="icons" class="${view === 'icons' ? 'on' : ''}" title="Large icons">▦</button><button data-v="details" class="${view === 'details' ? 'on' : ''}" title="Details">☰</button></div>
        ${canUploadDocs() ? `<button class="btn btn-sm" id="fxnew">${icon('plus')} New folder</button><button class="btn btn-sm btn-gold" id="fxup">${icon('upload')} Upload</button>` : ''}</div>
        <div class="fx-area" id="fxa">${!subs.length && !shown.length ? `<div class="fx-empty">${q ? 'No matches' : 'This folder is empty.'}${canUploadDocs() && !q ? '<br>Drag files here, press Upload, or make a folder inside it.' : ''}</div>`
          : view === 'icons' ? subs.map((k) => `<button class="fx-item ${on(`d:${k}`)}" ${row(k) ? dg : ''} data-go="${k}" title="${esc(label(k))}">${folderIcon(!deep(k).length && !kids(k).length, true)}<span class="nm">${esc(label(k))}</span><small>${count(k)}</small></button>`).join('')
            + shown.map((d) => `<button class="fx-item ${d.id === sel ? 'sel' : on(`f:${d.id}`)}" ${dg} data-f="${d.id}" title="${esc(d.name)}">${fileIcon(d)}<span class="nm">${esc(d.name)}</span><small>${size(d.size)}</small></button>`).join('')
          : `<table class="fx-list"><thead><tr><th>Name</th><th>Type</th><th>Size</th><th>Added</th></tr></thead><tbody>${subs.map((k) => { const f = deep(k); return `<tr class="${on(`d:${k}`)}" ${row(k) ? dg : ''} data-go="${k}" style="cursor:pointer"><td>${folderIcon(!f.length && !kids(k).length)} ${esc(label(k))}</td><td>Folder</td><td>${count(k)}</td><td>${f.length ? fmtDate(f.map((d) => d.created_at).sort().pop()) : ''}</td></tr>`; }).join('')}
            ${shown.map((d) => `<tr class="${d.id === sel ? 'sel' : on(`f:${d.id}`)}" ${dg} data-f="${d.id}"><td>${fileIcon(d)} ${esc(d.name)}</td><td>${esc(d.doc_type || KIND(d)[0])}</td><td>${size(d.size)}</td><td>${fmtDateTime(d.created_at)}</td></tr>`).join('')}</tbody></table>`}</div></section>
      <aside class="fx-det">${picks.size > 1 ? `<div class="pv">${folderIcon(false, true)}</div><h4>${picks.size} selected</h4><p class="dk-muted" style="margin:0">Drag them onto a folder, or use the button.</p><div class="acts"><button class="btn btn-sm btn-gold" data-act="pmove">Move to…</button><button class="btn btn-sm" data-act="pclear">Clear</button></div>`
        : s ? `<div class="pv">${fileIcon(s, true)}</div><h4>${esc(s.name)}</h4><dl><dt>Type</dt><dd>${esc(s.doc_type || DOC_CAT[s.category])}</dd><dt>Size</dt><dd>${size(s.size)}</dd><dt>Added</dt><dd>${fmtDateTime(s.created_at)}</dd>
          ${s.uploaded_by ? `<dt>By</dt><dd>${esc(staffName(s.uploaded_by))}</dd>` : '<dt>By</dt><dd>Client (portal)</dd>'}${s.cases?.case_number ? `<dt>Case</dt><dd>${esc(s.cases.case_number)}</dd>` : ''}</dl>
          <div class="acts"><button class="btn btn-sm btn-gold" data-act="open">Open</button>${canUploadDocs() ? '<button class="btn btn-sm" data-act="edit">Rename / replace</button><button class="btn btn-sm" data-act="move">Move to…</button>' : ''}${canDeleteDocs() ? `<button class="btn btn-sm btn-ghost" data-act="del" title="Delete">${icon('trash')}</button>` : ''}</div>`
        : `<div class="pv">${folderIcon(false, true)}</div><h4>${esc(label(at))}</h4><p class="dk-muted" style="margin:0">${at ? count(at) : `${docs().length} files in ${tops().filter((k) => deep(k).length).length} folders`}. Click a file to see its details; double-click to open it.${canUploadDocs() ? ' Drag files and folders onto a folder to move them; Ctrl + click selects several.' : ''}</p>
          ${mine ? `<div class="acts">${canUploadDocs() ? '<button class="btn btn-sm" data-act="fren">Rename folder</button><button class="btn btn-sm" data-act="fmove">Move to…</button>' : ''}${canDeleteDocs() && !kids(at).length && !filesIn(at).length ? `<button class="btn btn-sm btn-ghost" data-act="fdel" title="Delete this empty folder">${icon('trash')}</button>` : ''}</div>` : ''}<small class="dk-muted">Stored in OneDrive. Opening a file is recorded in the audit log.</small>`}</aside></div>`;
  };
  const folderBox = (title, value, btn, save) => modal({ title, icon: 'folder', body: `<div class="field"><label>Folder name</label><input class="input" id="nf" maxlength="80" value="${esc(value)}" placeholder="e.g. Bank statements 2026"></div>${btn === 'Create' ? `<small class="dk-muted">Inside ${esc(label(at))}</small>` : ''}`,
    onOpen: (m) => { const i = m.querySelector('#nf'); i.focus(); i.select(); i.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); [...m.querySelectorAll('.modal-f .btn')].pop().click(); } }; },
    actions: [{ label: 'Cancel' }, { label: btn, cls: 'btn-gold', onClick: async (m) => { const n = m.querySelector('#nf').value.trim(); if (!n) throw new Error('Type a folder name.'); await save(n); } }] });
  const sorted = () => own.sort((a, b) => a.name.localeCompare(b.name));
  // to: the folder it goes in (the open one unless files are dropped on another)
  const upload = (files, to = at, extra = {}) => uploadDialog({ contactId: ctx.contact.id, caseId: ctx.caseId, folderName: ctx.contact.drive_folder_name, category: NO[trail(to)[0]] ? trail(to)[0] : undefined,
    folderId: row(to) ? to : null, intoName: row(to) ? trail(to).map(label).join(' › ') : '', files, ...extra }, reload);
  // The folder for "Folder/Sub" under a place: the one already there, or a new one
  const dirFor = async (path, to) => {
    let p = to;
    for (const part of path.split('/')) {
      const n = cleanFolder(part) || 'Folder', there = (p ? kids(p) : tops()).find((k) => label(k).toLowerCase() === n.toLowerCase());
      if (there) { p = there; continue; }
      const f = await callFn('files', { action: 'folder_create', contact_id: ctx.contact.id, name: n, ...(row(p) ? { parent_id: p } : { category: p }) });
      own.push(f); sorted(); p = f.id;
    }
    return p;
  };
  const dropIn = async (entries, plain, to) => {
    try {
      const { files, dirs, all } = entries.length ? await readDrop(entries) : { files: plain, dirs: new Map(), all: [] };
      if (!to && files.some((f) => !dirs.has(f))) throw new Error('Open a folder first, then drop the files in it. A whole folder can be dropped here.');
      if (trail(to).filter(row).length + Math.max(0, ...all.map((d) => d.split('/').length)) > 6) throw new Error('That folder has too many levels. Folders can go 6 levels deep.');
      if (files.length > 300) throw new Error(`That is ${files.length} files. Drop up to 300 at a time.`);
      if (!files.length) {
        if (!all.length) return;
        for (const d of all) await dirFor(d, to);
        toast('Folder created'); return draw();
      }
      upload(files, to, all.length ? { dirs, dirFor: (d) => dirFor(d, to), category: NO[trail(to)[0]] ? trail(to)[0] : 'documents', docType: all[0].split('/')[0].slice(0, 120) } : {});
    } catch (e) { fail(e); }
  };
  draw();
  el.onclick = (e) => {
    const go = e.target.closest('[data-go]'), f = e.target.closest('[data-f]'), v = e.target.closest('[data-v]'), act = e.target.closest('[data-act]');
    if (e.detail > 1 && Date.now() - went < 700) return;   // the second click of a double-click on a folder
    const key = f ? `f:${f.dataset.f}` : go && row(go.dataset.go) && go.closest('.fx-area') ? `d:${go.dataset.go}` : null;
    if ((e.ctrlKey || e.metaKey) && key) { if (sel && !picks.size) picks.add(`f:${sel}`); sel = null; picks.has(key) ? picks.delete(key) : picks.add(key); return draw(); }
    if (act?.dataset.act === 'pmove') return moveBox([...picks]);
    if (picks.size && !v) { picks.clear(); if (!go && !f) draw(); }
    if (act?.dataset.act === 'pclear') return;
    if (act?.dataset.act === 'fmove') return moveBox([`d:${at}`]);
    if (go) { e.preventDefault(); went = Date.now(); if (go.dataset.go === 'all') return ctx.onRoot(); at = go.dataset.go === 'root' ? null : go.dataset.go; sel = null; q = ''; return draw(); }
    if (f) { sel = f.dataset.f; return draw(); }
    if (v) { view = v.dataset.v; try { localStorage.setItem('gi_fx_view', view); } catch { /* storage off */ } return draw(); }
    if (e.target.closest('#fxup')) return upload();
    if (e.target.closest('#fxnew')) return folderBox('New folder', '', 'Create', async (n) => {
      const f2 = await callFn('files', { action: 'folder_create', contact_id: ctx.contact.id, name: n, ...(row(at) ? { parent_id: at } : { category: at }) });
      own.push(f2); sorted(); at = f2.id; sel = null; q = ''; toast('Folder created'); draw();
    });
    if (act?.dataset.act === 'fren') { const f2 = row(at); return folderBox('Rename folder', f2.name, 'Save', async (n) => {
      Object.assign(f2, await callFn('files', { action: 'folder_rename', contact_id: ctx.contact.id, id: f2.id, name: n })); sorted(); toast('Folder renamed'); draw(); }); }
    if (act?.dataset.act === 'fdel') return (async () => {
      const f2 = row(at); if (!(await confirmBox('Delete folder', `Delete the empty folder “${f2.name}”? It is removed from OneDrive too.`, 'Delete', true))) return;
      try { await callFn('files', { action: 'folder_delete', contact_id: ctx.contact.id, id: f2.id }); at = up(f2.id); own = own.filter((x) => x.id !== f2.id); toast('Folder deleted'); draw(); } catch (err) { fail(err); }
    })();
    if (act) {
      const d = docs().find((x) => x.id === sel); if (!d) return;
      if (act.dataset.act === 'open') return openDoc(d.id);
      if (act.dataset.act === 'edit') return editDoc(d, (r) => { Object.assign(d, r); draw(); });
      if (act.dataset.act === 'move') return moveBox([`f:${d.id}`]);
      if (act.dataset.act === 'del') return (async () => {
        if (!(await confirmBox('Delete document', `Move “${d.name}” to the OneDrive recycle bin and remove it from this list?`, 'Delete', true))) return;
        try { await callFn('files', { action: 'delete', id: d.id }); ctx.docs = ctx.docs.filter((x) => x.id !== d.id); sel = null; toast('Document deleted'); draw(); } catch (err) { fail(err); }
      })();
    }
  };
  el.ondblclick = (e) => { const f = e.target.closest('[data-f]'); if (f && Date.now() - went > 700) openDoc(f.dataset.f); };
  el.oninput = (e) => { if (e.target.id === 'fxq') { q = e.target.value.trim().toLowerCase(); const pos = e.target.selectionStart; draw(); const i = el.querySelector('#fxq'); i.focus(); i.setSelectionRange(pos, pos); } };
  // Drag: files and folders onto a folder (icons, left list or path) to move them; files or a folder from the computer to upload.
  let over = null;
  const mark = (n) => { if (over !== n) { over?.classList.remove('fx-drop'); over = n; n?.classList.add('fx-drop'); } };
  const spot = (e) => { const g = e.target.closest?.('[data-go]'); if (g?.dataset.go === 'all') return null;
    return g ? { n: g, to: g.dataset.go === 'root' ? null : g.dataset.go } : e.target.closest?.('.fx-main') ? { n: el.querySelector('#fxa'), to: at } : null; };
  el.ondragstart = (e) => {
    const n = e.target.closest?.('[draggable="true"]'); if (!n) return e.preventDefault();
    const k = n.dataset.f ? `f:${n.dataset.f}` : `d:${n.dataset.go}`;
    drag = picks.has(k) ? [...picks] : [k];
    e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', '');
  };
  el.ondragend = () => { drag = null; mark(null); };
  el.ondragleave = (e) => { if (!el.contains(e.relatedTarget)) mark(null); };
  el.ondragover = (e) => {
    if (!canUploadDocs() || (!drag && ![...e.dataTransfer.types].includes('Files'))) return;
    e.preventDefault();
    const s = spot(e), ok = s && (!drag || drag.some((k) => canGo(k, s.to)));
    e.dataTransfer.dropEffect = !ok ? 'none' : drag ? 'move' : 'copy'; mark(ok ? s.n : null);
  };
  el.ondrop = (e) => {
    if (!canUploadDocs()) return;
    e.preventDefault(); const s = spot(e), keys = drag; drag = null; mark(null); if (!s) return;
    if (keys) return moveAll(keys, s.to);
    dropIn([...e.dataTransfer.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean), [...e.dataTransfer.files], s.to);
  };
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
