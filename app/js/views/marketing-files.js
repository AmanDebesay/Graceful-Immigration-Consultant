// Marketing Files: the marketing team's own folders and the video scripts' files, like File Explorer. No client folders.
import { esc, icon } from '../core.js';

export async function render(el) {
  el.innerHTML = `<div style="color:#fff;margin-bottom:12px"><h2 style="font-family:var(--serif);font-size:26px;margin:0">${icon('folder')} Marketing files</h2>
    <p style="margin:4px 0 0;color:#E9D8AE">Make folders for logos, templates, photos and campaigns, and find every video script file by person and month.</p></div><div class="card"><div class="card-b" id="mx"></div></div>`;
  const { marketingExplorer } = await import('../doc-explorer.js');
  await marketingExplorer(el.querySelector('#mx'));
}
