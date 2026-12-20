// Deadline flag on the client page header, and a reminder that pops up on any page every 10 hours while a deadline is
// 7 days away or less (or overdue). The deadlines are the file's ordinary deadlines (Deadlines tab, alerts by email).
import { db, state, can, esc, icon, fmtDate } from './core.js';
import { DL_KIND, daysTo, dueText } from './practice.js';

const CSS = `
.cxh-dl{position:relative;z-index:1;display:flex;flex-wrap:wrap;gap:8px;align-items:center;max-width:520px}
.dlf{display:flex;align-items:center;gap:10px;border-radius:14px;padding:9px 14px;border:2px solid;cursor:pointer;text-align:left;font:inherit;max-width:100%}
.dlf .fl{width:30px;height:30px;border-radius:9px;display:grid;place-items:center;flex:none}
.dlf .fl svg{width:16px;height:16px}
.dlf b{display:block;font-size:13.5px;line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:300px}
.dlf small{display:block;font-size:12px;opacity:.9}
.dlf.red{background:#FEE4E2;border-color:#F04438;color:#7A271A}.dlf.red .fl{background:#F04438;color:#fff}
.dlf.red{animation:dlfP 1.6s ease-in-out infinite}
@keyframes dlfP{0%,100%{box-shadow:0 0 0 0 rgba(240,68,56,.55)}50%{box-shadow:0 0 0 7px rgba(240,68,56,0)}}
.dlf.amber{background:#FEF0C7;border-color:#F79009;color:#7A2E0E}.dlf.amber .fl{background:#F79009;color:#fff}
.dlf.calm{background:rgba(255,255,255,.1);border-color:rgba(242,196,98,.6);color:#fff}.dlf.calm .fl{background:#F2C462;color:#17386b}
.dlf-add{border:1.5px dashed rgba(242,196,98,.8);background:rgba(255,255,255,.06);color:#F2C462;border-radius:12px;padding:8px 12px;font:inherit;font-size:13px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:6px}
.dlf-add:hover{background:rgba(242,196,98,.15)}.dlf-add svg{width:14px;height:14px}
.dlf-more{color:#F2C462;font-size:12.5px;font-weight:600;background:none;border:0;cursor:pointer;padding:2px 4px}
@media (prefers-reduced-motion:reduce){.dlf.red{animation:none}}
.dlr{position:fixed;right:18px;bottom:18px;z-index:1200;width:min(400px,calc(100vw - 36px));background:#fff;border-radius:18px;border:2px solid #F04438;
  box-shadow:0 20px 50px -12px rgba(16,24,40,.45);overflow:hidden;animation:dlrIn .35s ease-out}
@keyframes dlrIn{from{transform:translateY(20px);opacity:0}to{transform:none;opacity:1}}
.dlr-h{display:flex;align-items:center;gap:10px;padding:12px 14px;background:#F04438;color:#fff}
.dlr-h svg{width:18px;height:18px}.dlr-h b{flex:1;font-size:15px}
.dlr-h button{border:0;background:none;color:#fff;cursor:pointer;font-size:20px;line-height:1;padding:0 4px}
.dlr-l{max-height:300px;overflow:auto;padding:6px 0}
.dlr-i{display:flex;gap:10px;align-items:center;padding:8px 14px;text-decoration:none;color:#1d2939;border-bottom:1px solid #f2f4f7}
.dlr-i:hover{background:#f9fafb}.dlr-i div{flex:1;min-width:0}.dlr-i b{display:block;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dlr-i small{color:#667085;font-size:12px}
.dlr-d{font-size:12px;font-weight:700;border-radius:999px;padding:3px 9px;white-space:nowrap}
.dlr-d.red{background:#FEE4E2;color:#B42318}.dlr-d.amber{background:#FEF0C7;color:#B54708}
.dlr-f{display:flex;gap:8px;justify-content:flex-end;padding:10px 14px;background:#f9fafb}
`;
const css = () => { if (!document.getElementById('dlfCss')) document.head.insertAdjacentHTML('beforeend', `<style id="dlfCss">${CSS}</style>`); };
const tone = (d) => { const n = daysTo(d.due_on); return n <= 2 ? 'red' : n <= 7 ? 'amber' : 'calm'; };
const isIrcc = (d) => d.owner === 'ircc' || /ircc|imm\s?\d/i.test(`${d.kind} ${d.title} ${d.source || ''}`) || ['ircc_letter', 'medical', 'biometrics', 'court', 'status_check'].includes(d.kind);

// The people on one file: the client, anyone joined into their file, and the main file if this person is part of one.
async function fileIds(c) {
  const ids = new Set([c.id]);
  if (c.file_of) ids.add(c.file_of);
  const { data } = await db.from('contacts').select('id').eq('file_of', c.file_of || c.id);
  (data || []).forEach((x) => ids.add(x.id));
  return [...ids];
}

// The flag in the client page header: the nearest open deadline (red when 2 days or less, amber within 7), and a button
// to add one. Clicking the flag opens the Deadlines tab.
export async function heroFlag(box, c, { edit, openTab }) {
  if (!box) return;
  css();
  const draw = async () => {
    const { data } = await db.from('deadlines').select('id, title, kind, due_on, owner, source, contact_id').in('contact_id', await fileIds(c)).eq('done', false).order('due_on').limit(50);
    const dls = data || [];
    const first = dls[0];
    const add = edit ? `<button class="dlf-add" data-dladd title="Add an IRCC deadline (or any other deadline) to this file">${icon('plus')} ${first ? 'Add' : 'Add IRCC deadline'}</button>` : '';
    if (!first) { box.innerHTML = add; wire(); return; }
    const t = tone(first), n = daysTo(first.due_on);
    box.innerHTML = `<button class="dlf ${t}" data-dlopen title="${esc(dls.map((d) => `${d.due_on}  ${d.title}`).join('\n'))}">
        <span class="fl">${icon('flag')}</span><span style="min-width:0"><small>${isIrcc(first) ? 'IRCC deadline' : esc(DL_KIND[first.kind] || 'Deadline')} Â· ${n < 0 ? 'was due' : 'due'} ${esc(fmtDate(first.due_on))}</small>
        <b>${esc(first.title)}</b><small><b style="display:inline">${esc(dueText(first.due_on))}</b>${n <= 7 ? (n < 0 ? ' Â· act now' : ' left') : ''}</small></span></button>
      ${dls.length > 1 ? `<button class="dlf-more" data-dlopen>+${dls.length - 1} more</button>` : ''}${add}`;
    wire();
  };
  const wire = () => {
    box.querySelectorAll('[data-dlopen]').forEach((b) => (b.onclick = () => openTab?.()));
    const a = box.querySelector('[data-dladd]');
    if (a) a.onclick = async () => {
      const f = await import('./views/file.js');
      const { data: ks } = await db.from('cases').select('id, case_number, title').eq('contact_id', c.id);
      f.deadlineModal({ contactId: c.id, cases: ks || [], kind: 'ircc_letter', done: () => openTab?.(true) });
    };
  };
  const onChange = () => (box.isConnected ? draw() : window.removeEventListener('deadlines-changed', onChange));
  window.addEventListener('deadlines-changed', onChange);
  await draw();
}

// Reminder on whatever page is open: every 10 hours, while any open deadline is 7 days away or less (or overdue).
// The owner sees every file's deadlines; other staff see the ones assigned to them.
const EVERY = 10 * 3600 * 1000;
export function startDeadlineReminder() {
  if (!can('crm.view')) return;
  const key = `gi-dl-remind-${state.profile.id}`;
  const check = async () => {
    if (document.querySelector('.dlr') || Date.now() - Number(localStorage.getItem(key) || 0) < EVERY) return;
    const soon = new Date(Date.now() + 7 * 86400000).toLocaleDateString('en-CA');
    let q = db.from('deadlines').select('id, title, kind, due_on, owner, source, contact_id, contacts(full_name)').eq('done', false).lte('due_on', soon).order('due_on').limit(30);
    if (state.profile.role !== 'owner') q = q.eq('assigned_to', state.profile.id);
    const { data, error } = await q;
    if (error || !data?.length) return;
    localStorage.setItem(key, String(Date.now()));
    css();
    const over = data.filter((d) => daysTo(d.due_on) < 0).length;
    const el = document.createElement('div');
    el.className = 'dlr'; el.setAttribute('role', 'alert');
    el.innerHTML = `<div class="dlr-h">${icon('flag')}<b>${data.length} deadline${data.length > 1 ? 's' : ''} ${over ? `(${over} overdue)` : 'in the next 7 days'}</b><button data-x aria-label="Close">Ã—</button></div>
      <div class="dlr-l">${data.map((d) => `<a class="dlr-i" href="#/contacts/${d.contact_id}"><div><b>${esc(d.title)}</b><small>${esc(d.contacts?.full_name || '')} Â· ${isIrcc(d) ? 'IRCC' : esc(DL_KIND[d.kind] || '')} Â· ${esc(fmtDate(d.due_on))}</small></div>
        <span class="dlr-d ${daysTo(d.due_on) <= 2 ? 'red' : 'amber'}">${esc(dueText(d.due_on))}</span></a>`).join('')}</div>
      <div class="dlr-f"><a class="btn btn-sm" href="#/deadlines">All deadlines</a><button class="btn btn-sm btn-primary" data-x>Remind me in 10 hours</button></div>`;
    el.addEventListener('click', (e) => { if (e.target.closest('[data-x]') || e.target.closest('a')) el.remove(); });
    document.body.appendChild(el);
  };
  setTimeout(check, 4000);
  setInterval(check, 10 * 60 * 1000);
}
