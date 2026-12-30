// A File Explorer for the dashboard: used for a client's documents (doc-explorer.js) and the staff's SharePoint files
// (views/shared-files.js). Click selects, double-click opens; Ctrl / Shift + click, Ctrl+A and the arrow keys select
// several; right-click menu; cut, copy, paste, rename (F2), delete (Del), drag and drop, upload of files and folders.
//
// The store S says what is there and how to change it:
//   key, rootName, folders [{ id, parent, name, fixed? }], files [{ id, parent, name, size, mime, date, type? }] (parent null = the main folder)
//   can: { add, del }, rootFiles (files may sit in the main folder), maxDepth, note, before (html before the path), start (folder to open)
//   mkdir(parent, name) → folder · rename(node, name) · move(node, parent) · remove(node) · copy(file, parent) → file
//   open(file) · link(file) → download address · upload(files, to, { dirs, dirFor }) · details(file) → [[label, value]] · extra(file) → [[icon, label, run]]
//   deleteNote (what the delete question adds) · refresh() · at(id) is told which folder is open
import { esc, icon, fmtDate, fmtDateTime, toast, fail, confirmBox, modal } from './core.js';

export const size = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`);
export const KIND = (d) => {
  const n = (d.name || '').toLowerCase(), m = d.mime || '';
  if (/\.pdf$/.test(n) || m.includes('pdf')) return ['PDF', '#D92D20'];
  if (/\.(docx?|rtf|odt)$/.test(n) || m.includes('word')) return ['DOC', '#175CD3'];
  if (/\.(xlsx?|csv|ods)$/.test(n) || m.includes('sheet')) return ['XLS', '#067647'];
  if (/\.(pptx?|odp)$/.test(n) || m.includes('presentation')) return ['PPT', '#C4320A'];
  if (/\.(jpe?g|png|gif|webp|heic|bmp|tiff?)$/.test(n) || m.startsWith('image/')) return ['IMG', '#7A5AF8'];
  if (/\.html?$/.test(n) || m.includes('html')) return ['SIGNED', '#B8861F'];
  if (/\.(mp4|mov|avi)$/.test(n) || m.startsWith('video/')) return ['VID', '#DD2590'];
  return [(n.split('.').pop() || 'FILE').slice(0, 4).toUpperCase(), '#475467'];
};
export const fileIcon = (d, big) => { const [t, c] = KIND(d); return `<span class="fx-file${big ? ' big' : ''}" style="--c:${c}"><i></i><b>${esc(t)}</b></span>`; };
export const folderIcon = (empty, big) => `<span class="fx-folder${empty ? ' fx-e' : ''}${big ? ' big' : ''}"><i></i></span>`;

export const CSS = `<style>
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
.fx-area{outline:none;min-height:260px}.fx-cut{opacity:.45}.fx-status{font-size:12.5px;padding:0 14px 8px;color:#667085;min-height:8px}
.fx-menu{position:fixed;z-index:3000;background:#fff;border:1px solid #E4DCCB;border-radius:12px;box-shadow:0 16px 40px rgba(16,24,40,.22);padding:6px;min-width:210px;color:#1C2333;font-size:13.5px}
.fx-menu button{display:flex;gap:10px;align-items:center;width:100%;border:0;background:none;padding:7px 10px;border-radius:8px;font:inherit;color:inherit;cursor:pointer;text-align:left}.fx-menu button:hover,.fx-menu button:focus{background:#F2F6FD}
.fx-menu svg{width:16px;height:16px;color:#667085}.fx-menu small{margin-left:auto;color:#98A2B3}.fx-menu hr{border:0;border-top:1px solid #EDE5D3;margin:5px 0}.fx-menu .red,.fx-menu .red svg{color:#B42318}
</style>`;

const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
const splitExt = (n) => { const e = (/\.[A-Za-z0-9]{1,8}$/.exec(n) || [''])[0]; return [n.slice(0, n.length - e.length), e]; };
const cleanFolder = (s) => s.replace(/["*:<>?/\\|#%~&{}]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').replace(/^[. ]+/, '').slice(0, 80).trim();   // as the server does
const HIDDEN = /^(\.|~\$|thumbs\.db$|desktop\.ini$)/i;   // hidden system files

// Files and folders dropped from the computer → { files, dirs: file → "Folder/Sub", all: every folder path }
async function readDrop(entries) {
  const files = [], dirs = new Map(), all = [];
  const walk = async (en, dir) => {
    if (en.isFile) {
      if (HIDDEN.test(en.name)) return;
      const f = await new Promise((ok, no) => en.file(ok, no)); files.push(f); if (dir) dirs.set(f, dir); return;
    }
    const at = dir ? `${dir}/${en.name}` : en.name, rd = en.createReader(); all.push(at);
    for (;;) { const part = await new Promise((ok, no) => rd.readEntries(ok, no)); if (!part.length) break; for (const x of part) await walk(x, at); }
  };
  for (const en of entries) await walk(en, '');
  return { files, dirs, all };
}

let clip = null;   // { key: the store, cut, keys } — cut or copied, until pasted
let closeMenu = () => {};

export function browse(el, S) {
  let at = S.folders.some((f) => f.id === S.start) ? S.start : null, q = '', anchor = null, cur = null, drag = null, busy = false, sort = ['name', 1], order = [];
  let view = (() => { try { return localStorage.getItem('gi_fx_view') || 'icons'; } catch { return 'icons'; } })();
  const picks = new Set();   // 'd:<folder id>' and 'f:<file id>'
  const touch = matchMedia('(pointer: coarse)').matches;
  const fold = (id) => S.folders.find((f) => f.id === id), node = (k) => (k[0] === 'd' ? S.folders : S.files).find((x) => x.id === k.slice(2));
  const kids = (p) => S.folders.filter((f) => f.parent === p).sort((a, b) => (b.fixed ? 1 : 0) - (a.fixed ? 1 : 0) || byName(a, b));
  const filesIn = (p) => S.files.filter((f) => f.parent === p);
  const deepF = (p) => [...filesIn(p), ...kids(p).flatMap((k) => deepF(k.id))], deepD = (p) => kids(p).flatMap((k) => [k, ...deepD(k.id)]);
  const trail = (p) => { const f = p && fold(p); return f ? [...trail(f.parent), f] : []; };
  const height = (p) => 1 + Math.max(0, ...kids(p).map((k) => height(k.id)));
  const name = (p) => (p ? fold(p)?.name : S.rootName);
  const many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const count = (p) => { const n = deepF(p).length, k = kids(p).length; return n ? many(n, 'item') : k ? many(k, 'folder') : 'Empty'; };
  const own = (k) => !!node(k) && !node(k).fixed;
  const levels = (p) => trail(p).filter((f) => !f.fixed).length;

  // ── Drawing ──
  const draw = () => {
    const had = el.contains(document.activeElement) && document.activeElement.id !== 'fxq', dg = S.can.add ? 'draggable="true"' : '';
    const hit = (t) => t.toLowerCase().includes(q), [k, dir] = sort;
    const val = { name: () => 0, type: (x) => x.type || KIND(x)[0], size: (x) => x.size || 0, date: (x) => x.date || '' }[k];
    const subs = q ? deepD(at).filter((f) => hit(f.name)) : kids(at); if (k === 'name' && dir < 0) subs.reverse();
    const files = (q ? deepF(at).filter((f) => hit(`${f.name} ${f.type || ''}`)) : filesIn(at)).sort((a, b) => { const x = val(a), y = val(b); return dir * ((x < y ? -1 : x > y ? 1 : 0) || byName(a, b)); });
    order = [...subs.map((f) => `d:${f.id}`), ...files.map((f) => `f:${f.id}`)];
    for (const p of [...picks]) if (!order.includes(p)) picks.delete(p);
    const path = trail(at), inPath = new Set(path.map((f) => f.id)), where = (x) => (q ? trail(x.parent).map((f) => f.name).join(' › ') || S.rootName : '');
    const branch = (f, lvl) => { const n = deepF(f.id).length; return `<button class="sub ${at === f.id ? 'on' : ''}" ${f.fixed ? '' : dg} style="padding-left:${16 + lvl * 12}px" data-go="${esc(f.id)}">${folderIcon(!n && !kids(f.id).length)}<span>${esc(f.name)}</span><small>${n || ''}</small></button>${inPath.has(f.id) ? kids(f.id).map((c) => branch(c, lvl + 1)).join('') : ''}`; };
    const th = (id, l) => `<th data-sort="${id}" style="cursor:pointer">${l}${k === id ? (dir > 0 ? ' ▲' : ' ▼') : ''}</th>`;
    el.innerHTML = `${CSS}<div class="fx">
      <nav class="fx-tree"><button data-go="" class="${at ? '' : 'on'}">${folderIcon(false)}<span>${esc(S.rootName)}</span></button>${kids(null).map((f) => branch(f, 0)).join('')}</nav>
      <section class="fx-main"><div class="fx-bar">
        <div class="fx-path">${icon('folder')}${S.before || ''}<a href="#" data-go="">${esc(S.rootName)}</a>${path.map((f, i) => `<span>›</span>${i === path.length - 1 ? `<b>${esc(f.name)}</b>` : `<a href="#" data-go="${esc(f.id)}">${esc(f.name)}</a>`}`).join('')}</div>
        <input class="input" id="fxq" placeholder="Search in ${esc(at ? 'this folder' : 'all folders')}" value="${esc(q)}">
        <div class="seg"><button data-v="icons" class="${view === 'icons' ? 'on' : ''}" title="Large icons">▦</button><button data-v="details" class="${view === 'details' ? 'on' : ''}" title="Details">☰</button></div>
        <button class="btn btn-sm" data-act="paste" ${clip?.key === S.key && S.can.add ? '' : 'hidden'}>${icon('clipboard')} Paste</button>
        ${S.can.add ? `<button class="btn btn-sm" data-act="new">${icon('plus')} New folder</button><button class="btn btn-sm btn-gold" data-act="up">${icon('upload')} Upload</button>` : ''}
        <button class="btn btn-sm" data-act="menu" title="All actions" aria-label="All actions">⋯</button></div>
        <div class="fx-area" id="fxa" tabindex="0" aria-label="Files and folders">${!order.length ? `<div class="fx-empty">${q ? 'No matches' : 'This folder is empty.'}${S.can.add && !q ? '<br>Drag files or folders here, or press Upload.' : ''}</div>`
          : view === 'icons' ? subs.map((f) => `<button class="fx-item" tabindex="-1" ${f.fixed ? '' : dg} data-k="d:${esc(f.id)}" title="${esc(f.name)}">${folderIcon(!deepF(f.id).length && !kids(f.id).length, true)}<span class="nm">${esc(f.name)}</span><small>${esc(q ? where(f) : count(f.id))}</small></button>`).join('')
            + files.map((f) => `<button class="fx-item" tabindex="-1" ${dg} data-k="f:${esc(f.id)}" title="${esc(f.name)}">${fileIcon(f)}<span class="nm">${esc(f.name)}</span><small>${esc(q ? where(f) : size(f.size))}</small></button>`).join('')
          : `<table class="fx-list"><thead><tr>${th('name', 'Name')}${th('type', 'Type')}${th('size', 'Size')}${th('date', S.dateLabel || 'Added')}</tr></thead><tbody>${subs.map((f) => { const last = deepF(f.id).map((d) => d.date || '').sort().pop(); return `<tr ${f.fixed ? '' : dg} data-k="d:${esc(f.id)}"><td>${folderIcon(!deepF(f.id).length && !kids(f.id).length)} ${esc(f.name)}${q ? `<br><small class="dk-muted">${esc(where(f))}</small>` : ''}</td><td>Folder</td><td>${count(f.id)}</td><td>${last ? fmtDate(last) : ''}</td></tr>`; }).join('')}
            ${files.map((f) => `<tr ${dg} data-k="f:${esc(f.id)}"><td>${fileIcon(f)} ${esc(f.name)}${q ? `<br><small class="dk-muted">${esc(where(f))}</small>` : ''}</td><td>${esc(f.type || KIND(f)[0])}</td><td>${size(f.size)}</td><td>${f.date ? fmtDateTime(f.date) : ''}</td></tr>`).join('')}</tbody></table>`}</div>
        <div id="fxs" class="fx-status" role="status"></div></section>
      <aside class="fx-det"></aside></div>
      <input type="file" id="fxf" multiple hidden><input type="file" id="fxd" webkitdirectory hidden>`;
    paint(); if (had) el.querySelector('#fxa').focus({ preventScroll: true });
  };
  const btn = (act, l, cls = '') => `<button class="btn btn-sm ${cls}" data-act="${act}">${l}</button>`;
  // Selection only: the list is not drawn again, so a double-click and the scroll position are kept
  const paint = () => {
    el.querySelectorAll('.fx-area [data-k]').forEach((n) => { n.classList.toggle('sel', picks.has(n.dataset.k)); n.classList.toggle('fx-cut', !!(clip?.cut && clip.key === S.key && clip.keys.includes(n.dataset.k))); });
    const ks = [...picks], one = ks.length === 1 ? node(ks[0]) : null, isF = ks[0]?.[0] === 'f', dt = el.querySelector('.fx-det'), del = S.can.del && (ks.length ? ks.every(own) : false);
    const trash = del ? `<button class="btn btn-sm btn-ghost" data-act="del" title="Delete">${icon('trash')}</button>` : '', change = S.can.add && ks.length && ks.every(own);
    dt.innerHTML = ks.length > 1 ? `<div class="pv">${folderIcon(false, true)}</div><h4>${ks.length} selected</h4><p class="dk-muted" style="margin:0">Drag them onto a folder, or use the buttons.</p><div class="acts">${btn('dl', 'Download')}${change ? btn('mv', 'Move to…') + btn('copy', 'Copy') + btn('cut', 'Cut') : ''}${trash}${btn('none', 'Clear')}</div>`
      : one && isF ? `<div class="pv">${fileIcon(one, true)}</div><h4>${esc(one.name)}</h4><dl>${[['Type', one.type || KIND(one)[0]], ['Size', size(one.size)], ...S.details(one)].filter((x) => x[1]).map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>
          <div class="acts">${btn('open', 'Open', 'btn-gold')}${btn('dl', 'Download')}${change ? btn('ren', 'Rename') + btn('mv', 'Move to…') + btn('copy', 'Copy') : ''}${S.extra(one).map(([, l], i) => btn(`x${i}`, esc(l))).join('')}${trash}</div>`
      : one ? `<div class="pv">${folderIcon(!deepF(one.id).length, true)}</div><h4>${esc(one.name)}</h4><p class="dk-muted" style="margin:0">${esc(count(one.id))}${one.fixed ? '. A standard folder: it stays in place and keeps its name.' : ''}</p><div class="acts">${btn('open', 'Open', 'btn-gold')}${change ? btn('ren', 'Rename') + btn('mv', 'Move to…') + btn('copy', 'Copy') : ''}${trash}</div>`
      : `<div class="pv">${folderIcon(false, true)}</div><h4>${esc(name(at))}</h4><p class="dk-muted" style="margin:0">${esc(count(at))}. ${touch ? 'Tap a file to select it; ⋯ shows what you can do.' : 'Click selects, double-click opens. Right-click for everything you can do.'}</p><small class="dk-muted">${S.note || ''}</small>`;
  };
  const say = (t) => { const s = el.querySelector('#fxs'); if (s) s.textContent = t; };
  const go = (p) => { at = p || null; q = ''; picks.clear(); anchor = cur = null; S.at?.(at); draw(); };
  // One change at a time; the list is drawn again whatever happens, because some of it may be done
  const work = async (fn) => { if (busy) return toast('Still working on the last change…'); busy = true; try { await fn(); } catch (e) { fail(e); } finally { busy = false; draw(); } };

  // ── Changes ──
  const top = (keys) => keys.filter((k) => node(k) && !keys.some((o) => o !== k && o[0] === 'd' && trail(node(k).parent).some((f) => f.id === o.slice(2))));   // not what is inside another selected folder
  const canGo = (k, to) => { const n = node(k); return !!n && !n.fixed && n.parent !== to && (k[0] === 'd' ? !trail(to).some((f) => f.id === n.id) : to !== null || !!S.rootFiles); };
  const deepOk = (keys, to) => { if (S.maxDepth) for (const k of keys) if (k[0] === 'd' && levels(to) + height(k.slice(2)) > S.maxDepth) throw new Error(`Folders can go ${S.maxDepth} levels deep.`); };
  const move = (keys, to) => work(async () => {
    const list = top(keys).filter((k) => canGo(k, to)); if (!list.length) return; deepOk(list, to);
    for (const [i, k] of list.entries()) { if (list.length > 1) say(`Moving ${i + 1} of ${list.length}…`); Object.assign(node(k), await S.move(node(k), to)); }
    if (clip?.cut) clip = null;
    toast(`${list.length > 1 ? `${list.length} items moved` : 'Moved'} to ${name(to)}`);
  });
  const freeName = (n, to) => { const used = new Set(kids(to).map((f) => f.name.toLowerCase())); if (!used.has(n.toLowerCase())) return n; for (let i = 1; ; i++) { const t = `${n.slice(0, 68)} - Copy${i > 1 ? ` ${i}` : ''}`; if (!used.has(t.toLowerCase())) return t; } };
  const copyTo = (keys, to) => work(async () => {
    const list = top(keys); if (!list.length) return;
    if (to === null && !S.rootFiles && list.some((k) => k[0] === 'f')) throw new Error('Open a folder first: files can’t be in the main folder.');
    deepOk(list, to);
    const plan = (id) => ({ n: fold(id).name, files: filesIn(id), subs: kids(id).map((f) => plan(f.id)) }), plans = list.map((k) => (k[0] === 'd' ? plan(k.slice(2)) : null));   // fixed before anything is added, so a folder can be copied into itself
    const total = list.reduce((n, k) => n + (k[0] === 'd' ? deepF(k.slice(2)).length : 1), 0); if (total > 300) throw new Error(`That is ${total} files. Copy up to 300 at a time.`);
    let done = 0; const one = async (f, p) => { say(`Copying ${++done} of ${total}…`); S.files.push(await S.copy(f, p)); };
    const put = async (pl, p) => { const f = await S.mkdir(p, freeName(pl.n, p)); S.folders.push(f); for (const x of pl.files) await one(x, f.id); for (const s of pl.subs) await put(s, f.id); };
    for (const [i, k] of list.entries()) { if (plans[i]) await put(plans[i], to); else await one(node(k), to); }
    toast('Copied');
  });
  const paste = () => { if (clip?.key !== S.key || !S.can.add) return; const { cut, keys } = clip; return cut ? move(keys, at) : copyTo(keys, at); };
  const take = (cut) => { const keys = top([...picks]).filter((k) => !cut || own(k)); if (!keys.length || !S.can.add) return false; clip = { key: S.key, cut, keys }; el.querySelector('[data-act=paste]').hidden = false; paint(); toast(`${many(keys.length, 'item')} ${cut ? 'cut' : 'copied'}. Open a folder and press Paste.`); return true; };
  const del = async () => {
    const keys = top([...picks]).filter(own); if (!keys.length || !S.can.del) return;
    const inside = keys.filter((k) => k[0] === 'd').reduce((n, k) => n + deepF(k.slice(2)).length, 0), one = node(keys[0]);
    const what = keys.length > 1 ? `these ${keys.length} items` : `“${one.name}”`;
    if (!(await confirmBox(keys.length > 1 ? 'Delete items' : keys[0][0] === 'd' ? 'Delete folder' : 'Delete file', `Delete ${what}${inside ? `, including ${many(inside, 'file')} inside` : ''}? ${S.deleteNote || ''}`, 'Delete', true))) return;
    work(async () => {
      for (const [i, k] of keys.entries()) {
        if (keys.length > 1) say(`Deleting ${i + 1} of ${keys.length}…`);
        const n = node(k); await S.remove(n);
        if (k[0] === 'd') { const ds = new Set([n.id, ...deepD(n.id).map((f) => f.id)]); S.files = S.files.filter((f) => !ds.has(f.parent)); S.folders = S.folders.filter((f) => !ds.has(f.id)); if (ds.has(at)) at = n.parent; } else S.files = S.files.filter((f) => f !== n);
        picks.delete(k);
      }
      toast(keys.length > 1 ? `${keys.length} items deleted` : 'Deleted');
    });
  };
  const nameBox = (title, value, ext, label, save, hint = '') => modal({ title, icon: 'folder', body: `<div class="field"><label>Name</label><div class="row" style="gap:6px;flex-wrap:nowrap"><input class="input" id="nf" maxlength="${ext ? 110 : 80}" value="${esc(value)}" placeholder="e.g. Bank statements 2026">${ext ? `<span class="dk-muted">${esc(ext)}</span>` : ''}</div></div>${hint ? `<small class="dk-muted">${esc(hint)}</small>` : ''}`,
    onOpen: (m) => { const i = m.querySelector('#nf'); i.focus(); i.select(); i.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); [...m.querySelectorAll('.modal-f .btn')].pop().click(); } }; },
    actions: [{ label: 'Cancel' }, { label, cls: 'btn-gold', onClick: async (m) => { const n = m.querySelector('#nf').value.trim(); if (!n) throw new Error('Type a name.'); await save(n); draw(); } }] });
  const newFolder = () => nameBox('New folder', '', '', 'Create', async (n) => { const f = await S.mkdir(at, n); S.folders.push(f); q = ''; draw(); picks.clear(); picks.add(`d:${f.id}`); anchor = cur = `d:${f.id}`; toast('Folder created'); }, `Inside ${name(at)}`);
  const rename = () => { const k = [...picks][0], n = k && node(k); if (picks.size !== 1 || !own(k) || !S.can.add) return; const [b, e] = k[0] === 'f' ? splitExt(n.name) : [n.name, ''];
    nameBox('Rename', b, e, 'Save', async (v) => { if (v + e !== n.name) { Object.assign(n, await S.rename(n, v + e)); toast('Renamed'); } }); };
  const moveBox = () => {
    const keys = top([...picks]).filter(own); if (!keys.length) return;
    const from = node(keys[0]).parent, root = S.rootFiles || keys.every((k) => k[0] === 'd');
    const opts = (f, lvl) => (keys.includes(`d:${f.id}`) ? '' : `<option value="${esc(f.id)}" ${f.id === from ? 'selected' : ''}>${'\u00a0'.repeat(lvl * 4)}${esc(f.name)}</option>${kids(f.id).map((c) => opts(c, lvl + 1)).join('')}`);
    modal({ title: 'Move to folder', icon: 'folder', body: `<p class="dk-muted" style="margin-top:0">${keys.length > 1 ? `${keys.length} items` : esc(node(keys[0]).name)}</p><div class="field"><label>Folder</label><select class="input" id="mv">${root ? `<option value="" ${from ? '' : 'selected'}>${esc(S.rootName)} (main folder)</option>` : ''}${kids(null).map((f) => opts(f, 1)).join('')}</select></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Move', cls: 'btn-gold', onClick: (m) => { move(keys, m.querySelector('#mv').value || null); } }] });
  };
  const open = (k) => { const n = node(k); if (n) return k[0] === 'd' ? go(n.id) : S.open(n); };
  const download = () => work(async () => {
    const list = [...new Set([...picks].flatMap((k) => (k[0] === 'd' ? deepF(k.slice(2)) : [node(k)])))]; if (!list.length) return toast('Nothing to download');
    if (list.length > 30) throw new Error(`That is ${list.length} files. Download up to 30 at a time.`);
    for (const [i, f] of list.entries()) {
      if (list.length > 1) say(`Downloading ${i + 1} of ${list.length}…`);
      const fr = document.createElement('iframe'); fr.hidden = true; fr.src = await S.link(f); document.body.append(fr); setTimeout(() => fr.remove(), 120000);
      if (i < list.length - 1) await new Promise((r) => setTimeout(r, 700));
    }
  });

  // ── Upload ──
  // The folder for "Folder/Sub" under a place: the one already there, or a new one
  const dirFor = async (path, to) => {
    let p = to;
    for (const part of path.split('/')) {
      const n = cleanFolder(part) || 'Folder', there = kids(p).find((f) => f.name.toLowerCase() === n.toLowerCase());
      if (there) { p = there.id; continue; }
      const f = await S.mkdir(p, n); S.folders.push(f); p = f.id;
    }
    return p;
  };
  const bring = async ({ files, dirs, all }, to) => {
    if (to === null && !S.rootFiles && files.some((f) => !dirs.has(f))) throw new Error('Open a folder first, then add the files in it. A whole folder can be dropped here.');
    if (S.maxDepth && levels(to) + Math.max(0, ...all.map((d) => d.split('/').length)) > S.maxDepth) throw new Error(`That folder has too many levels. Folders can go ${S.maxDepth} levels deep.`);
    if (files.length > 300) throw new Error(`That is ${files.length} files. Add up to 300 at a time.`);
    if (!files.length) { if (all.length) await work(async () => { for (const d of all) await dirFor(d, to); toast('Folder created'); }); return; }
    await S.upload(files, to, all.length ? { dirs, dirFor: (d) => dirFor(d, to), folder: all[0].split('/')[0] } : {}, { say, draw, path: trail(to) });
  };
  const plain = (files) => ({ files: [...files], dirs: new Map(), all: [] });

  // ── Right-click menu ──
  const menu = (x, y) => {
    closeMenu();
    const ks = [...picks], one = ks.length === 1 ? node(ks[0]) : null, file = one && ks[0][0] === 'f', mine = ks.length > 0 && ks.every(own), a = S.can.add;
    const items = ks.length ? [
      ks.length === 1 && ['folder', 'Open', 'Enter', () => open(ks[0])], ['download', 'Download', '', download], '-',
      a && mine && ['scissors', 'Cut', 'Ctrl+X', () => take(true)], a && ['copy', 'Copy', 'Ctrl+C', () => take(false)], a && clip?.key === S.key && ['clipboard', 'Paste here', 'Ctrl+V', paste], '-',
      a && one && mine && ['edit', 'Rename', 'F2', rename], a && mine && ['folder', 'Move to…', '', moveBox], ...(file ? S.extra(one).map(([i, l, run]) => [i, l, '', () => run(draw)]) : []), '-',
      S.can.del && mine && ['trash', 'Delete', 'Del', del, 'red']]
      : [a && ['plus', 'New folder', '', newFolder], a && ['upload', 'Upload files', '', () => el.querySelector('#fxf').click()], a && ['folder', 'Upload a folder', '', () => el.querySelector('#fxd').click()], a && clip?.key === S.key && ['clipboard', 'Paste', 'Ctrl+V', paste], '-',
        order.length && ['checksq', 'Select all', 'Ctrl+A', () => { order.forEach((k) => picks.add(k)); paint(); }], at && ['folder', 'Up one folder', 'Backspace', () => go(fold(at)?.parent)], ['history', 'Refresh', '', () => S.refresh()]];
    const list = items.filter(Boolean).filter((it, i, l) => it !== '-' || (i && l[i - 1] !== '-' && i < l.length - 1)), m = document.createElement('div');
    m.className = 'fx-menu'; m.setAttribute('role', 'menu');
    m.innerHTML = list.map((it, i) => (it === '-' ? '<hr>' : `<button role="menuitem" data-i="${i}" class="${it[4] || ''}">${icon(it[0]) || ''}<span>${esc(it[1])}</span><small>${it[2]}</small></button>`)).join('');
    document.body.append(m);
    m.style.left = `${Math.max(4, Math.min(x, innerWidth - m.offsetWidth - 6))}px`; m.style.top = `${Math.max(4, Math.min(y, innerHeight - m.offsetHeight - 6))}px`;
    const away = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !m.contains(e.target)) closeMenu(); };
    closeMenu = () => { m.remove(); ['mousedown', 'scroll', 'keydown'].forEach((t) => document.removeEventListener(t, away, true)); closeMenu = () => {}; };
    ['mousedown', 'scroll', 'keydown'].forEach((t) => document.addEventListener(t, away, true));
    m.onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) { closeMenu(); list[+b.dataset.i][3](); } };
  };

  const ACT = { new: newFolder, up: () => el.querySelector('#fxf').click(), paste, open: () => open([...picks][0]), dl: download, ren: rename, mv: moveBox, copy: () => take(false), cut: () => take(true), del, none: () => { picks.clear(); paint(); } };
  const pick = (k, e = {}) => {
    if (e.shiftKey && anchor && order.includes(anchor)) { const [a, b] = [order.indexOf(anchor), order.indexOf(k)].sort((x, y) => x - y); if (!e.ctrlKey) picks.clear(); order.slice(a, b + 1).forEach((x) => picks.add(x)); }
    else if (e.ctrlKey || e.metaKey) { picks.has(k) ? picks.delete(k) : picks.add(k); anchor = k; }
    else { picks.clear(); picks.add(k); anchor = k; }
    cur = k; paint();
  };
  el.onclick = (e) => {
    const g = e.target.closest('[data-go]'), it = e.target.closest('.fx-area [data-k]'), v = e.target.closest('[data-v]'), act = e.target.closest('[data-act]'), so = e.target.closest('[data-sort]');
    if (e.target.closest('[data-before]')) { e.preventDefault(); return S.onBefore(); }
    if (g) { e.preventDefault(); return go(g.dataset.go); }
    if (it) return touch && it.dataset.k[0] === 'd' && !e.ctrlKey ? open(it.dataset.k) : pick(it.dataset.k, e);
    if (v) { view = v.dataset.v; try { localStorage.setItem('gi_fx_view', view); } catch { /* storage off */ } return draw(); }
    if (so) { sort = [so.dataset.sort, sort[0] === so.dataset.sort ? -sort[1] : 1]; return draw(); }
    if (act?.dataset.act === 'menu') { const r = act.getBoundingClientRect(); return menu(r.right - 210, r.bottom + 4); }
    if (act) return /^x\d+$/.test(act.dataset.act) ? S.extra(node([...picks][0]))[+act.dataset.act.slice(1)][2](draw) : ACT[act.dataset.act]();
    if (e.target.closest('.fx-area') && picks.size) { picks.clear(); paint(); }
  };
  el.ondblclick = (e) => { const it = e.target.closest('.fx-area [data-k]'); if (it && !e.ctrlKey && !e.shiftKey) open(it.dataset.k); };
  el.oncontextmenu = (e) => {
    const it = e.target.closest('.fx-area [data-k]'); if (!it && !e.target.closest('.fx-area')) return;
    e.preventDefault(); if (it) { if (!picks.has(it.dataset.k)) pick(it.dataset.k); } else { picks.clear(); paint(); }
    menu(e.clientX, e.clientY);
  };
  const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
  el.onkeydown = (e) => {
    if (typing(e) || !e.target.closest('.fx-area')) return;
    const ctrl = e.ctrlKey || e.metaKey, stop = () => e.preventDefault();
    if (ctrl && e.key.toLowerCase() === 'a') { stop(); order.forEach((k) => picks.add(k)); return paint(); }
    if (ctrl || e.altKey) return;
    if (e.key === 'Enter') { stop(); if (picks.size === 1) open([...picks][0]); }
    else if (e.key === 'F2') { stop(); rename(); }
    else if (e.key === 'Delete') { stop(); del(); }
    else if (e.key === 'Backspace') { stop(); if (at) go(fold(at)?.parent); }
    else if (e.key === 'Escape') { picks.clear(); if (clip?.cut) clip = null; draw(); }
    else if (/^(Arrow|Home$|End$)/.test(e.key) && order.length) {
      stop(); const ns = [...el.querySelectorAll('.fx-area [data-k]')], cols = view === 'icons' ? Math.max(1, ns.filter((n) => n.offsetTop === ns[0].offsetTop).length) : 1, i = order.indexOf(cur);
      const to = i < 0 || e.key === 'Home' ? 0 : e.key === 'End' ? order.length - 1 : i + { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[e.key];
      if (to >= 0 && to < order.length) { pick(order[to], { shiftKey: e.shiftKey }); ns[to].scrollIntoView({ block: 'nearest' }); }
    }
  };
  const inArea = (e) => !typing(e) && e.target.closest?.('.fx-area') && !String(getSelection());
  el.oncopy = (e) => { if (inArea(e) && take(false)) { e.preventDefault(); e.clipboardData.setData('text/plain', clip.keys.map((k) => node(k).name).join('\n')); } };
  el.oncut = (e) => { if (inArea(e) && take(true)) { e.preventDefault(); e.clipboardData.setData('text/plain', clip.keys.map((k) => node(k).name).join('\n')); } };
  el.onpaste = (e) => { if (typing(e) || !S.can.add) return; const fs = [...(e.clipboardData?.files || [])]; e.preventDefault(); if (fs.length) bring(plain(fs), at).catch(fail); else paste(); };
  el.oninput = (e) => { if (e.target.id === 'fxq') { q = e.target.value.trim().toLowerCase(); const pos = e.target.selectionStart, raw = e.target.value; draw(); const i = el.querySelector('#fxq'); i.value = raw; i.focus(); i.setSelectionRange(pos, pos); } };
  el.onchange = (e) => {
    if (e.target.id !== 'fxf' && e.target.id !== 'fxd') return;
    const fs = [...e.target.files].filter((f) => !HIDDEN.test(f.name)), d = plain(fs); e.target.value = '';
    for (const f of fs) { const p = f.webkitRelativePath?.split('/').slice(0, -1).join('/'); if (p) { d.dirs.set(f, p); if (!d.all.includes(p)) d.all.push(p); } }
    if (fs.length) bring(d, at).catch(fail);
  };

  // ── Drag: onto a folder (icons, left list or path) to move, with Ctrl to copy; from the computer to upload ──
  let over = null;
  const mark = (n) => { if (over !== n) { over?.classList.remove('fx-drop'); over = n; n?.classList.add('fx-drop'); } };
  const spot = (e) => {
    const g = e.target.closest?.('[data-go]'), d = e.target.closest?.('.fx-area [data-k^="d:"]');
    return g ? { n: g, to: g.dataset.go || null } : d ? { n: d, to: d.dataset.k.slice(2) } : e.target.closest?.('.fx-main') ? { n: el.querySelector('#fxa'), to: at } : null;
  };
  el.ondragstart = (e) => {
    const n = e.target.closest?.('[draggable="true"]'); if (!n) return e.preventDefault();
    const k = n.dataset.k || `d:${n.dataset.go}`;
    drag = picks.has(k) ? [...picks].filter(own) : [k];
    e.dataTransfer.effectAllowed = 'copyMove'; e.dataTransfer.setData('text/plain', '');
  };
  el.ondragend = () => { drag = null; mark(null); };
  el.ondragleave = (e) => { if (!el.contains(e.relatedTarget)) mark(null); };
  el.ondragover = (e) => {
    if (!S.can.add || (!drag && ![...e.dataTransfer.types].includes('Files'))) return;
    e.preventDefault();
    const s = spot(e), ok = s && (!drag || drag.some((k) => canGo(k, s.to)));
    e.dataTransfer.dropEffect = !ok ? 'none' : drag && !e.ctrlKey ? 'move' : 'copy'; mark(ok ? s.n : null);
  };
  el.ondrop = (e) => {
    if (!S.can.add) return;
    e.preventDefault(); const s = spot(e), keys = drag; drag = null; mark(null); if (!s) return;
    if (keys) return keys.some((k) => canGo(k, s.to)) ? (e.ctrlKey ? copyTo(keys, s.to) : move(keys, s.to)) : undefined;
    const en = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean), fs = [...e.dataTransfer.files];
    (en.length ? readDrop(en) : Promise.resolve(plain(fs))).then((d) => bring(d, s.to)).catch(fail);
  };
  draw();
}
