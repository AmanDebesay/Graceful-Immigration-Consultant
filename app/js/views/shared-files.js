// Shared Files: the team's SharePoint folder, used by all staff from the dashboard (function "shared-files").
import { state, esc, icon, callFn, toast, fail, modal, fmtDateTime, staffName } from '../core.js';
import { browse } from '../file-browser.js';
import { putChunks } from '../files.js';

const call = (action, body = {}) => callFn('shared-files', { action, ...body });
let start = null;   // the open folder, kept when the list is loaded again

function connectBox(done) {
  modal({
    title: 'Connect SharePoint', icon: 'folder', wide: true,
    body: `<ol style="margin:0 0 14px;padding-left:20px;line-height:1.7"><li>Open <b>Microsoft Teams</b> and go to your team’s <b>General</b> channel.</li><li>Open its <b>Files</b> (or <b>Shared</b>) tab.</li><li>Click <b>⋯</b>, then <b>Open in SharePoint</b>.</li><li>Open the folder you want all staff to use, copy the address at the top of the browser and paste it here.</li></ol>
      <div class="field"><label for="spl">SharePoint link</label><input class="input" id="spl" placeholder="https://….sharepoint.com/sites/…"></div>
      <div class="alert info">All staff, including marketing, will see everything in this folder and can add, rename and move files. Choose one with <b>no client or private files</b> in it.</div>`,
    onOpen: (m) => m.querySelector('#spl').focus(),
    actions: [{ label: 'Cancel' }, { label: 'Connect', cls: 'btn-gold', onClick: async (m) => {
      const link = m.querySelector('#spl').value.trim(); if (!link) throw new Error('Paste the SharePoint link.');
      const r = await call('connect', { link }); start = null; toast(`Connected to ${r.name}`); done();
    } }],
  });
}

export async function render(el) {
  const owner = state.profile?.role === 'owner', load = () => render(el);
  if (!el.querySelector('#sfb')) el.innerHTML = '<div class="card"><div class="loading">Loading the shared files…</div></div>';
  let r; try { r = await call('list'); } catch (e) { el.innerHTML = `<div class="alert err">${esc(e.message)}</div>${owner ? '<button class="btn" id="sfc">Connect another folder</button>' : ''}`; el.querySelector('#sfc')?.addEventListener('click', () => connectBox(load)); return; }
  if (!r.connected) {
    el.innerHTML = `<div class="card"><div class="empty" style="padding:40px 20px">${icon('folder')}<div><b>SharePoint isn’t connected yet.</b><br>${owner ? 'Choose the SharePoint folder that all staff will share.' : 'The owner connects it here once. After that the team’s files are on this page.'}</div>${owner ? '<button class="btn btn-gold" id="sfc" style="margin-top:14px">Connect SharePoint</button>' : ''}</div></div>`;
    el.querySelector('#sfc')?.addEventListener('click', () => connectBox(load)); return;
  }
  const web = /^https:\/\//.test(r.url || '') ? r.url : null;
  el.innerHTML = `<div class="alert info" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span style="flex:1;min-width:240px">Everyone on staff can see these files. Keep client files in the client’s <b>Documents</b>, not here.</span>
      ${web ? `<a class="btn btn-sm" href="${esc(web)}" target="_blank" rel="noopener">Open in SharePoint</a>` : ''}${owner ? '<button class="btn btn-sm" id="sfc">Change folder</button>' : ''}</div>
    ${r.partial ? '<div class="alert err">This library is very large, so not every file is listed. Open it in SharePoint to see the rest, or connect a smaller library.</div>' : ''}<div id="sfb"></div>`;
  el.querySelector('#sfc')?.addEventListener('click', () => connectBox(load));
  const S = {
    key: 'shared', rootName: r.name || 'Shared files', start, at: (p) => { start = p; }, rootFiles: true, can: { add: true, del: r.can_delete }, folders: r.folders, files: r.files, refresh: load, dateLabel: 'Changed',
    note: 'Stored in SharePoint. Open a Word, Excel or PowerPoint file to work on it together.', deleteNote: 'It goes to the SharePoint recycle bin, where it can be restored.',
    mkdir: (parent, name) => call('folder', { parent, name }), rename: (n, name) => call('rename', { id: n.id, name }), move: (n, parent) => call('move', { id: n.id, parent }),
    copy: (n, parent) => call('copy', { id: n.id, parent }), remove: (n) => call('delete', { id: n.id }),
    open: (n) => (/^https:\/\//.test(n.url || '') ? window.open(n.url, '_blank', 'noopener') : fail(new Error('This file has no link.'))), link: async (n) => (await call('open', { id: n.id })).url,
    details: (n) => [['Changed', n.date ? fmtDateTime(n.date) : ''], ['Added by', n.by_id ? staffName(n.by_id) : n.by]], extra: () => [],
    upload: async (files, to, { dirs, dirFor }, ui) => {
      let ok = 0, row = 0; const bad = [];
      for (const [i, f] of files.entries()) {
        const at = `Uploading ${i + 1} of ${files.length}: ${f.name}`; ui.say(at);
        try {
          if (!f.size) throw new Error('the file is empty');
          const parent = dirs?.get(f) ? await dirFor(dirs.get(f)) : to;
          const { upload_url } = await call('upload_session', { parent, file_name: f.name, size: f.size });
          const item = await putChunks(upload_url, f, (p) => ui.say(`${at} · ${Math.round(p * 100)}%`));
          S.files.push(await call('uploaded', { id: item.id })); ok++; row = 0;
        } catch (e) { bad.push(`${f.name}: ${e.message}`); if (++row === 3) break; }   // three in a row: stop, something is wrong
      }
      ui.draw(); if (ok) toast(ok > 1 ? `${ok} files uploaded` : 'File uploaded');
      if (bad.length) modal({ title: `${files.length - ok} of ${files.length} files not uploaded`, body: `<ul>${bad.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>`, actions: [{ label: 'Close' }] });
    },
  };
  browse(el.querySelector('#sfb'), S);
}
