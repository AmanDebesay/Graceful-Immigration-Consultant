// Lead pipeline: every person from first contact to retained client, as cards in columns by stage. Drag a card to move it.
// Figures at the top (leads, consultations, prospects, converted, conversion rate), filters, export, and the closed columns on request.
import { db, can, esc, icon, STAGES, staffName, timeAgo, toast, fail, clientAvatar, fmtDate, kpis, pctChange } from '../core.js';
import { program } from './contacts.js';

// stage key, title, note, icon, colour
const COLS = [['new', 'New', 'New leads to follow up.', 'userplus', '#2E64D6'], ['contacted', 'Contacted', 'First contact made.', 'phone', '#1E88C9'],
  ['consultation_booked', 'Consultation booked', 'Consultation scheduled.', 'calendar', '#7C5CE0'], ['assessed', 'Assessed', 'Eligibility or pathway assessed.', 'clipboard', '#D99A1E'],
  ['retained', 'Active client (retained)', 'Converted to a client.', 'users', '#16A34A'], ['completed', 'Service completed', 'Service delivered and closed.', 'check', '#0E8C93']];
const CLOSED = [['abandoned', 'Abandoned by client', 'Stopped replying or chose not to go ahead.', 'x', '#98A2B3'], ['closed_lost', 'Lost', 'Never became a client.', 'x', '#667085']];
const PROSPECT = ['new', 'contacted', 'consultation_booked', 'assessed'], WON = ['retained', 'completed'];
const SHOW = 4;
const CSS = `<style id="lpCss">
.lp-f{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:14px}.lp-f select{max-width:200px;height:42px}.lp-f .grow{flex:1}
.lp-v{display:inline-flex;border:1px solid var(--line,#D0D5DD);border-radius:10px;overflow:hidden;background:#fff}
.lp-v a,.lp-v button{border:0;background:none;padding:10px 14px;font:inherit;font-size:13px;font-weight:700;color:#344054;cursor:pointer;display:flex;gap:6px;align-items:center;text-decoration:none}.lp-v svg{width:16px;height:16px}
.lp-v .on{background:linear-gradient(180deg,#2E64D6,#1C46A8);color:#fff}
.lp{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(212px,1fr);gap:14px;overflow-x:auto;padding-bottom:10px;align-items:start}
.lp-col{--c:#2E64D6;border-radius:18px;background:color-mix(in srgb,var(--c) 6%,#fff);border:1px solid color-mix(in srgb,var(--c) 20%,#fff);display:flex;flex-direction:column;min-height:440px;overflow:hidden;transition:background .15s,border-color .15s}
.lp-col.over{background:color-mix(in srgb,var(--c) 15%,#fff);border-color:var(--c)}
.lp-ch{padding:14px 14px 12px;background:color-mix(in srgb,var(--c) 12%,#fff);border-bottom:1px solid color-mix(in srgb,var(--c) 16%,#fff);text-align:center}
.lp-ch h3{display:flex;align-items:center;gap:8px;margin:0;font:800 14.5px var(--sans);color:#111A2C;text-transform:none;letter-spacing:0;text-align:left}
.lp-ch h3 svg{width:19px;height:19px;color:var(--c);flex:none}.lp-ch h3 i{margin-left:auto;font-style:normal;font-size:13px;font-weight:700;color:#344054}
.lp-ch p{margin:6px 0 0;font-size:12px;color:#475467}
.lp-list{display:flex;flex-direction:column;gap:10px;padding:12px;flex:1}
.lp-card{position:relative;background:#fff;border-radius:14px;padding:12px;border:1px solid #E4E8EF;box-shadow:0 1px 3px rgba(17,26,44,.07);cursor:grab;color:#1C2333;transition:transform .12s,box-shadow .12s}
.lp-card:hover{transform:translateY(-2px);box-shadow:0 10px 22px -10px rgba(17,26,44,.35)}.lp-card.drag{opacity:.4}
.lp-top{display:flex;gap:10px;align-items:flex-start;padding-right:22px}.lp-top .avatar{width:34px;height:34px;font-size:12px;flex:none;border-radius:50%;display:grid;place-items:center;color:#fff;font-weight:800}
.lp-top b{display:block;font-size:14px;font-weight:800;color:#111A2C;line-height:1.25}.lp-top small{display:block;font-size:12px;color:#5B6678;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:170px}
.lp-more{position:absolute;right:6px;top:8px;border:0;background:none;color:#667085;cursor:pointer;padding:4px;border-radius:8px}.lp-more:hover{background:#F2F4F7}.lp-more svg{width:18px;height:18px}
.lp-pill{display:inline-flex;gap:6px;align-items:center;margin-top:10px;font-size:12px;font-weight:700;border-radius:999px;padding:4px 11px;background:color-mix(in srgb,var(--pc,#7C5CE0) 12%,#fff);color:var(--pc,#7C5CE0)}.lp-pill svg{width:14px;height:14px}
.lp-ln{display:flex;gap:7px;align-items:center;font-size:12.5px;color:#344054;margin-top:8px}.lp-ln svg{width:15px;height:15px;color:#667085;flex:none}
.lp-act{display:flex;gap:12px;align-items:center;margin-top:10px;padding-top:9px;border-top:1px solid #F0F2F5;font-size:12px;color:#5B6678}
.lp-act a{color:#475467;display:inline-flex}.lp-act a:hover{color:#1F56D0}.lp-act svg{width:16px;height:16px}.lp-act span{margin-left:auto;display:inline-flex;gap:5px;align-items:center}
.lp-x{border:0;background:none;color:#344054;font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;padding:6px;border-radius:8px}.lp-x:hover{background:rgba(255,255,255,.7)}
.lp-add{margin:0 12px 12px;border:1px solid color-mix(in srgb,var(--c) 28%,#fff);background:#fff;border-radius:12px;padding:10px;font:inherit;font-size:13px;font-weight:700;color:#1C3F8F;cursor:pointer;display:flex;gap:6px;justify-content:center;align-items:center}
.lp-add:hover{border-color:var(--c);color:var(--c)}.lp-add svg{width:15px;height:15px}
.lp-empty{font-size:12.5px;color:#7A8599;text-align:center;padding:18px 6px}
.lp-menu{position:absolute;right:6px;top:34px;z-index:30;background:#fff;border:1px solid #E4E8EF;border-radius:12px;box-shadow:0 18px 40px -16px rgba(15,27,51,.4);padding:6px;min-width:210px}
.lp-menu a,.lp-menu button{display:flex;gap:8px;align-items:center;width:100%;border:0;background:none;padding:8px 10px;border-radius:8px;font:inherit;font-size:13px;color:#1F2937;cursor:pointer;text-decoration:none;text-align:left}
.lp-menu a:hover,.lp-menu button:hover{background:#F2F6FF}.lp-menu svg{width:15px;height:15px;color:#475467}.lp-menu small{display:block;padding:6px 10px 2px;font-size:11px;font-weight:700;color:#667085;text-transform:uppercase;letter-spacing:.06em}
.lp-hint{color:#4C586C;font-size:12.5px;margin-top:8px}
</style>`;
const PCOL = { heart: '#D92D20', users: '#7C5CE0', shield: '#0E8C93', book: '#7C5CE0', briefcase: '#C9781A', globe: '#1E88C9', maple: '#D92D20', award: '#1F56D0', scale: '#475467', file: '#475467', chat: '#1F56D0', folder: '#475467' };

export async function render(el) {
  const editable = can('crm.edit');
  let fProg = '', fSrc = '', fOwn = '', fPer = localStorage.getItem('gi-lp-per') || 'all', showClosed = false;
  const open = new Set();
  const [{ data, error }, { data: cases }, { data: appts }] = await Promise.all([
    db.from('contacts').select('id, full_name, email, phone, stage, priority, assigned_to, services, journey_plan, source, created_at, updated_at').is('file_of', null).order('updated_at', { ascending: false }).limit(2000),
    db.from('cases').select('contact_id, application_type, title, status, created_at').order('created_at', { ascending: false }).limit(3000),
    db.from('appointments').select('contact_id, starts_at').gte('starts_at', new Date().toISOString()).order('starts_at').limit(500)]);
  if (error) { el.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
  const all = data || [];
  const kase = new Map(); (cases || []).forEach((k) => { if (!kase.has(k.contact_id)) kase.set(k.contact_id, k); });
  const nextAppt = new Map(); (appts || []).forEach((a) => { if (a.contact_id && !nextAppt.has(a.contact_id)) nextAppt.set(a.contact_id, a.starts_at); });
  all.forEach((c) => { c._p = program(c, kase.get(c.id)); });
  const progs = [...new Set(all.map((c) => c._p[0]).filter((x) => x && x !== '—'))].sort();
  const srcs = [...new Set(all.map((c) => c.source).filter(Boolean))].sort();
  const owners = [...new Set(all.map((c) => c.assigned_to).filter(Boolean))];
  const label = (s) => String(s).replace(/_/g, ' ').replace(/^\w/, (x) => x.toUpperCase());

  el.innerHTML = `${CSS}<div id="lpK"></div>
    <div class="lp-f"><select class="input" id="lpP"><option value="">All programs</option>${progs.map((p) => `<option>${esc(p)}</option>`).join('')}</select>
      <select class="input" id="lpS"><option value="">All sources</option>${srcs.map((s) => `<option value="${esc(s)}">${esc(label(s))}</option>`).join('')}</select>
      <select class="input" id="lpO"><option value="">All owners</option><option value="none">Unassigned</option>${owners.map((o) => `<option value="${o}">${esc(staffName(o))}</option>`).join('')}</select>
      <select class="input" id="lpD" title="By the date the person was added"><option value="all">All time</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last 12 months</option></select>
      <div class="grow"></div>
      <button class="btn" id="lpC">${icon('eye')} Show closed</button>
      <div class="lp-v"><a href="#/contacts">${icon('menu')} List view</a><button class="on">${icon('kanban')} Board view</button></div>
      <button class="btn" id="lpX">${icon('download')} Export</button></div>
    <div class="lp" id="lpB"></div>
    <p class="lp-hint">${editable ? 'Drag a card to another column to move the person to that stage. ' : ''}Click a card to open the client file.</p>`;
  el.querySelector('#lpD').value = fPer;

  const filtered = () => { const since = fPer === 'all' ? '' : new Date(Date.now() - +fPer * 864e5).toISOString();
    return all.filter((c) => (!fProg || c._p[0] === fProg) && (!fSrc || c.source === fSrc) && (!fOwn || (fOwn === 'none' ? !c.assigned_to : c.assigned_to === fOwn)) && (!since || c.created_at >= since)); };

  const figures = (list) => {
    const m0 = new Date(); m0.setDate(1); m0.setHours(0, 0, 0, 0); const m1 = new Date(m0); m1.setMonth(m1.getMonth() - 1);
    const inM = (c, a, b) => new Date(c.created_at) >= a && (!b || new Date(c.created_at) < b);
    const thisM = list.filter((c) => inM(c, m0)).length, lastM = list.filter((c) => inM(c, m1, m0)).length, ch = pctChange(thisM, lastM);
    const won = list.filter((c) => WON.includes(c.stage)), wonM = won.filter((c) => inM(c, m0)).length, wonL = won.filter((c) => inM(c, m1, m0)).length, wch = pctChange(wonM, wonL);
    const lost = list.filter((c) => ['abandoned', 'closed_lost'].includes(c.stage)).length, decided = won.length + lost + list.filter((c) => PROSPECT.includes(c.stage)).length;
    const rate = decided ? Math.round((won.length / decided) * 100) : 0;
    const trend = (c, n) => (c == null ? { note: `${n} new this month` } : { note: `${c >= 0 ? '+' : ''}${c}% from last month`, up: c >= 0, down: c < 0 });
    el.querySelector('#lpK').innerHTML = kpis([
      { icon: 'users', label: 'Total leads', value: list.length, tone: 'blue', ...trend(ch, thisM) },
      { icon: 'calendar', label: 'Consultations booked', value: list.filter((c) => c.stage === 'consultation_booked').length, tone: 'green', note: `${list.filter((c) => c.stage === 'consultation_booked' && nextAppt.has(c.id)).length} with a date set` },
      { icon: 'handshake', label: 'Active prospects', value: list.filter((c) => PROSPECT.includes(c.stage)).length, tone: 'amber', note: 'new to assessed' },
      { icon: 'check', label: 'Converted to clients', value: won.length, tone: 'teal', ...(wch == null ? { note: `${wonM} this month` } : { note: `${wch >= 0 ? '+' : ''}${wch}% from last month`, up: wch >= 0, down: wch < 0 }) },
      { icon: 'bars', label: 'Conversion rate', value: `${rate}%`, tone: 'purple', note: `(${won.length} of ${decided})` }]);
  };

  const card = (c) => {
    const [pn, pi] = c._p, k = kase.get(c.id), when = nextAppt.get(c.id);
    let mid = pn && pn !== '—' ? `<span class="lp-pill" style="--pc:${PCOL[pi] || '#7C5CE0'}">${pi ? icon(pi) : ''}${esc(pn)}</span>` : '';
    let foot = `${c.phone ? `<a href="tel:${esc(c.phone)}" title="Call ${esc(c.phone)}">${icon('phone')}</a>` : ''}${c.email ? `<a href="mailto:${esc(c.email)}" title="Email">${icon('mail')}</a>` : ''}<span>${icon('clock')}${esc(timeAgo(c.updated_at))}</span>`;
    if (c.priority === 'RED') mid = `<span class="lp-pill" style="--pc:#D92D20">${icon('flag')}High priority</span>` + (mid ? `<div class="lp-ln">${icon(pi || 'folder')}${esc(pn)}</div>` : '');
    if (c.stage === 'consultation_booked' && when) mid += `<div class="lp-ln">${icon('calendar')}${esc(fmtDate(when.slice(0, 10)))} · ${new Date(when).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' })}</div>`;
    if (c.stage === 'retained') { mid = `<span class="lp-pill" style="--pc:#16A34A">${icon('folder')}${k && !['approved', 'refused', 'withdrawn', 'closed'].includes(k.status) ? 'Active case' : 'Client'}${pn && pn !== '—' ? ` (${esc(pn)})` : ''}</span>`; }
    if (c.stage === 'completed') mid = `<span class="lp-pill" style="--pc:#16A34A">${icon('check')}Completed</span>`;
    return `<div class="lp-card" ${editable ? 'draggable="true"' : ''} data-id="${c.id}"><div class="lp-top">${clientAvatar(c)}<div style="min-width:0"><b>${esc(c.full_name)}</b><small>${esc(c.email || c.phone || '')}</small></div></div>
      <button class="lp-more" data-more="${c.id}" aria-label="More">${icon('dots')}</button>${mid}<div class="lp-act">${foot}</div></div>`;
  };

  const draw = () => {
    const list = filtered(); figures(list);
    const cols = showClosed ? COLS.concat(CLOSED) : COLS;
    el.querySelector('#lpB').innerHTML = cols.map(([k, l, note, ic, color]) => {
      const here = list.filter((c) => c.stage === k), more = open.has(k) ? 0 : Math.max(0, here.length - SHOW);
      return `<div class="lp-col" data-stage="${k}" style="--c:${color}"><div class="lp-ch"><h3>${icon(ic)}${l}<i>(${here.length})</i></h3><p>${note}</p></div>
        <div class="lp-list">${(open.has(k) ? here : here.slice(0, SHOW)).map(card).join('') || '<div class="lp-empty">No one here.</div>'}
        ${more ? `<button class="lp-x" data-open="${k}">⌄ ${more} more</button>` : open.has(k) && here.length > SHOW ? `<button class="lp-x" data-close="${k}">⌃ Show fewer</button>` : ''}</div>
        ${editable && PROSPECT.includes(k) ? `<button class="lp-add" data-add="${k}">${icon('plus')} Add lead</button>` : ''}</div>`;
    }).join('');
  };
  draw();

  const set = (id, fn) => { el.querySelector(id).onchange = (e) => { fn(e.target.value); draw(); }; };
  set('#lpP', (v) => (fProg = v)); set('#lpS', (v) => (fSrc = v)); set('#lpO', (v) => (fOwn = v)); set('#lpD', (v) => { fPer = v; localStorage.setItem('gi-lp-per', v); });
  el.querySelector('#lpC').onclick = (e) => { showClosed = !showClosed; e.currentTarget.innerHTML = `${icon('eye')} ${showClosed ? 'Hide closed' : 'Show closed'}`; draw(); };
  el.querySelector('#lpX').onclick = async () => {
    const list = filtered(); if (!list.length) return toast('Nothing to export', true);
    const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`, SL = Object.fromEntries(STAGES);
    const csv = [['Name', 'Email', 'Phone', 'Stage', 'Program', 'Source', 'Owner', 'Added', 'Last update'].map(cell).join(',')]
      .concat(list.map((c) => [c.full_name, c.email, c.phone, SL[c.stage] || c.stage, c._p[0], c.source ? label(c.source) : '', c.assigned_to ? staffName(c.assigned_to) : '', String(c.created_at).slice(0, 10), String(c.updated_at).slice(0, 10)].map(cell).join(',')));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + csv.join('\r\n')], { type: 'text/csv' })); a.download = 'lead-pipeline.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const board = el.querySelector('#lpB');
  board.addEventListener('click', (e) => {
    const o = e.target.closest('[data-open]'), cl = e.target.closest('[data-close]'), add = e.target.closest('[data-add]'), more = e.target.closest('[data-more]');
    if (o) { open.add(o.dataset.open); return draw(); }
    if (cl) { open.delete(cl.dataset.close); return draw(); }
    if (add) { location.hash = '#/contacts?new=1'; return; }
    if (more) { e.stopPropagation(); return menu(more); }
    if (e.target.closest('a,.lp-menu')) return;
    const c = e.target.closest('.lp-card'); if (c && !c.classList.contains('drag')) location.hash = `#/contacts/${c.dataset.id}`;
  });
  function menu(btn) {
    document.querySelector('.lp-menu')?.remove();
    const c = all.find((x) => x.id === btn.dataset.more), m = document.createElement('div'); m.className = 'lp-menu';
    m.innerHTML = `<a href="#/contacts/${c.id}">${icon('user')} Open client file</a>${c.email ? `<a href="mailto:${esc(c.email)}">${icon('mail')} Email</a>` : ''}${c.phone ? `<a href="tel:${esc(c.phone)}">${icon('phone')} Call</a>` : ''}
      ${editable ? `<small>Move to</small>${COLS.concat(CLOSED).filter(([k]) => k !== c.stage).map(([k, l]) => `<button data-mv="${k}">${icon('arrowr')} ${l}</button>`).join('')}` : ''}`;
    btn.parentElement.appendChild(m);
    m.onclick = (e) => { e.stopPropagation(); const b = e.target.closest('[data-mv]'); if (b) { m.remove(); move(c, b.dataset.mv); } else if (e.target.closest('a')) m.remove(); };
    setTimeout(() => document.addEventListener('click', () => m.remove(), { once: true }));
  }
  async function move(c, stage) {
    if (!stage || stage === c.stage) return;
    const { error: er } = await db.from('contacts').update({ stage }).eq('id', c.id);
    if (er) return fail(er);
    c.stage = stage; c.updated_at = new Date().toISOString(); draw();
    toast(`${c.full_name} moved to ${Object.fromEntries(STAGES)[stage] || stage}`);
    window.dispatchEvent(new Event('refresh-counts'));
  }
  if (editable) {
    let dragId = null;
    board.addEventListener('dragstart', (e) => { const c = e.target.closest('.lp-card'); if (!c) return; dragId = c.dataset.id; c.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; });
    board.addEventListener('dragend', (e) => { e.target.closest('.lp-card')?.classList.remove('drag'); board.querySelectorAll('.over').forEach((x) => x.classList.remove('over')); });
    board.addEventListener('dragover', (e) => { const col = e.target.closest('.lp-col'); if (!col || !dragId) return; e.preventDefault(); board.querySelectorAll('.over').forEach((x) => x !== col && x.classList.remove('over')); col.classList.add('over'); });
    board.addEventListener('drop', (e) => { const col = e.target.closest('.lp-col'); if (!col || !dragId) return; e.preventDefault(); col.classList.remove('over'); const c = all.find((x) => x.id === dragId); dragId = null; if (c) move(c, col.dataset.stage); });
  }
}
