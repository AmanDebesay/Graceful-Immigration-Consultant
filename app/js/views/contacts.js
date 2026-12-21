import { db, state, can, esc, icon, placeMenu, STAGES, stageBadge, staffName, staffOptions, timeAgo, modal, toast, clientAvatar, confirmBox, fmtDate } from '../core.js';
import { clearFinCache, downloadCsv } from '../fin.js';
import { PLANS } from '../journey.js';
import { searchContacts } from '../contact-search.js';

// Clients & Cases: the client list. Figures at the top, sections (Active, Service completed…), filters, and a table with
// each client's program, stage, priority, owner, next deadline and last update. Rows can be selected for bulk actions.
const CSS = `<style id="ctCss">
.ct-head{display:flex;align-items:flex-end;gap:16px;flex-wrap:wrap;margin-bottom:18px}
.ct-head .tt{flex:1 1 320px;min-width:0}.ct-head h2{margin:0;font-size:24px;font-weight:800;color:var(--ink);display:flex;align-items:center;gap:10px}
.ct-head h2 .ic{width:38px;height:38px;border-radius:11px;display:grid;place-items:center;background:var(--brand-l,#EEF4FF);color:var(--brand,#1D4ED8)}.ct-head h2 .ic svg{width:20px;height:20px}
.ct-head p{margin:4px 0 0;color:var(--muted);font-size:13.5px}
.ct-kpis{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:14px;margin-bottom:18px}
.ct-k{display:flex;align-items:center;gap:14px;background:#fff;border:1px solid var(--line);border-radius:14px;padding:16px 18px;box-shadow:0 1px 2px rgba(16,24,40,.05);cursor:pointer;text-align:left;font:inherit;transition:border-color .15s,box-shadow .15s}
.ct-k:hover{border-color:#C7D7FE;box-shadow:0 4px 14px -6px rgba(16,24,40,.15)}
.ct-k .ki{width:46px;height:46px;border-radius:50%;display:grid;place-items:center;flex:none}.ct-k .ki svg{width:22px;height:22px}
.ct-k b{display:block;font-size:26px;font-weight:800;color:var(--ink);line-height:1.05;font-variant-numeric:tabular-nums}
.ct-k span{display:block;font-size:13px;color:#475467;font-weight:600}.ct-k small{display:block;font-size:11.5px;color:var(--muted);font-weight:500}
.ct-k.k1 .ki{background:#EEF4FF;color:#3538CD}.ct-k.k2 .ki{background:#ECFDF3;color:#079455}.ct-k.k3 .ki{background:#FFFAEB;color:#DC6803}
.ct-k.k4 .ki{background:#F4F3FF;color:#6938EF}.ct-k.k5 .ki{background:#EFF8FF;color:#1570EF}
.ct-k.k3.hot{border-color:#FEC84B}
.ct-bar{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:12px}
.ct-tabs{display:inline-flex;gap:2px;background:#fff;border:1px solid var(--line);border-radius:12px;padding:4px;box-shadow:0 1px 2px rgba(16,24,40,.05);flex-wrap:wrap}
.ct-tabs button{border:0;background:none;border-radius:9px;padding:7px 12px;font:inherit;font-size:13px;font-weight:600;color:#475467;cursor:pointer;display:flex;align-items:center;gap:7px}
.ct-tabs button i{font-style:normal;font-size:11.5px;font-weight:700;background:#F2F4F7;color:#475467;border-radius:999px;padding:1px 8px}
.ct-tabs button.on{background:var(--navy,#0E2A55);color:#fff}.ct-tabs button.on i{background:rgba(255,255,255,.18);color:#fff}
.ct-bar .grow{flex:1}
.ct-f{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px;align-items:center}
.ct-f .s{position:relative;flex:1 1 260px;max-width:340px}.ct-f .s svg{position:absolute;left:12px;top:50%;transform:translateY(-50%);width:17px;height:17px;color:#98A2B3}
.ct-f .s input{padding-left:38px;height:40px}
.ct-f select{max-width:200px;height:40px}
.ct-f .dens{margin-left:auto;display:inline-flex;border:1px solid var(--line);border-radius:9px;overflow:hidden;background:#fff}
.ct-f .dens button{border:0;background:none;padding:8px 10px;cursor:pointer;color:#98A2B3;display:grid;place-items:center}.ct-f .dens button svg{width:17px;height:17px}
.ct-f .dens button.on{background:var(--navy,#0E2A55);color:#fff}
.ct-bulk{display:flex;align-items:center;gap:10px;padding:9px 14px;background:#EEF4FF;border:1px solid #C7D7FE;border-radius:10px;margin-bottom:10px;font-size:13px;color:#1849A9;font-weight:600}
.ct-tbl{border-radius:14px;overflow:hidden}
.ct-tbl table{width:100%;border-collapse:collapse}
.ct-tbl th{text-align:left;font-size:12px;font-weight:600;color:#475467;background:#F9FAFB;padding:11px 12px;border-bottom:1px solid var(--line);white-space:nowrap}
.ct-tbl th .th{display:inline-flex;align-items:center;gap:6px}.ct-tbl th svg{width:14px;height:14px;color:#98A2B3}
.ct-tbl th[data-sort]{cursor:pointer;user-select:none}.ct-tbl th[data-sort]:hover{color:var(--ink)}
.ct-tbl th .ar{font-size:10px;color:#98A2B3}.ct-tbl th.sorted .ar{color:var(--brand,#1D4ED8)}
.ct-tbl td{padding:12px 12px;border-bottom:1px solid #EEF0F4;font-size:13.5px;color:#344054;vertical-align:middle}
.ct-tbl tr:last-child td{border-bottom:0}
.ct-tbl tbody tr{cursor:pointer;transition:background .1s}.ct-tbl tbody tr:hover{background:#F8FAFF}.ct-tbl tbody tr.sel{background:#F5F8FF}
.ct-tbl.compact td{padding:7px 14px}.ct-tbl.compact .avatar{width:30px;height:30px;font-size:11px}
.ct-tbl input[type=checkbox]{width:16px;height:16px;accent-color:var(--navy,#0E2A55);cursor:pointer}
.ct-nm{display:flex;align-items:center;gap:11px;min-width:0}.ct-nm .avatar{width:38px;height:38px;font-size:13px}
.ct-nm b{display:block;font-weight:700;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:210px}
.ct-nm span{display:block;font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:210px}.ct-nm .ct-fno{display:inline;font-weight:700;color:#0B2A5C;letter-spacing:.02em}
.ct-join{display:inline-flex!important;gap:4px;align-items:center;margin-top:3px;font-size:11px!important;color:#5925DC!important;background:#F4F3FF;border-radius:999px;padding:1px 8px;width:max-content}.ct-join svg{width:11px;height:11px}
.ct-pg{display:inline-flex;align-items:center;gap:8px;white-space:nowrap}.ct-pg svg{width:17px;height:17px;color:#6172F3}
.ct-pr{display:inline-flex;align-items:center;gap:5px;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:600;white-space:nowrap}
.ct-pr.RED{background:#FEF3F2;color:#B42318}.ct-pr.AMBER{background:#FFFAEB;color:#B54708}.ct-pr.GREEN,.ct-pr.none{background:#F2F4F7;color:#475467}
.ct-pr svg{width:12px;height:12px}
.ct-ow{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}.ct-ow svg{width:15px;height:15px;color:#98A2B3}
.ct-dl{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;font-variant-numeric:tabular-nums}.ct-dl svg{width:15px;height:15px;color:#98A2B3}
.ct-dl.soon{color:#DC6803;font-weight:600}.ct-dl.soon svg{color:#DC6803}.ct-dl.over{color:#D92D20;font-weight:700}.ct-dl.over svg{color:#D92D20}
.ct-up{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;color:#475467}.ct-up svg{width:15px;height:15px;color:#98A2B3}
.ct-more{border:1px solid var(--line);background:#fff;border-radius:8px;width:32px;height:28px;cursor:pointer;color:#475467;font-size:16px;line-height:1}
.ct-more:hover{background:#F2F4F7}
.ct-empty{padding:48px 20px;text-align:center;color:var(--muted)}.ct-empty svg{width:36px;height:36px;color:#D0D5DD;margin-bottom:8px}
.ct-foot{display:flex;justify-content:space-between;align-items:center;padding:10px 14px;font-size:12.5px;color:var(--muted);border-top:1px solid #EEF0F4;background:#fff}
@media (max-width:1300px){.ct-kpis{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (max-width:1500px){.ct-tbl .hx{display:none}}@media (max-width:1100px){.ct-tbl .hm{display:none}}
@media (max-width:720px){.ct-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.ct-tbl .hs{display:none}}
</style>`;

const PRIO = { RED: ['High', 'flag'], AMBER: ['Medium', 'alert'], GREEN: ['Normal', null] };
// A short program name and an icon, from the latest case (application type) or the client journey's service type.
const PROG = [[/spous|partner|common.?law/i, 'Spousal sponsorship', 'heart'], [/parent|grandparent|super ?visa/i, 'Parents & grandparents', 'users'],
  [/refugee|g5|group of five|blended|psr|asylum|claim|\brad\b|\brpd\b/i, 'Refugee', 'shield'], [/famil|sponsor|child|dependent/i, 'Family sponsorship', 'users'],
  [/study|student|school/i, 'Study permit', 'book'], [/work|lmia|pgwp|owp|employ/i, 'Work permit', 'briefcase'], [/visit|trv|tourist|\beta\b/i, 'Visitor visa', 'globe'],
  [/citizen/i, 'Citizenship', 'maple'], [/express|pnp|nomin|permanent|\bpr\b|economic|skilled/i, 'Permanent residence', 'award'],
  [/h&c|humanitarian/i, 'H&C', 'heart'], [/refus|reconsider|judicial|appeal/i, 'Refusal / appeal', 'scale'], [/gcms|atip|status check/i, 'GCMS / status check', 'file'],
  [/review/i, 'Document review', 'file'], [/consult/i, 'Consultation', 'chat']];
export function program(c, kase) {
  const txt = kase ? `${kase.application_type || ''} ${kase.title || ''}` : '';
  const plan = c.journey_plan?.type && PLANS[c.journey_plan.type]?.label;
  const svc = Array.isArray(c.services) ? c.services.join(' ') : String(c.services || '');
  for (const src of [txt, plan, svc]) {
    if (!src || !String(src).trim()) continue;
    const hit = PROG.find(([re]) => re.test(src));
    if (hit) return [hit[1], hit[2]];
    return [String(kase?.application_type || plan || src).slice(0, 40), 'folder'];
  }
  return c.stage === 'consultation_booked' ? ['Consultation', 'chat'] : ['—', null];
}

export async function render(el) {
  const DONE_CASE = '(approved,refused,withdrawn,closed)';
  let q = '', section = 'active', stage = 'all', prio = 'all', prog = 'all', sortBy = 'created', dir = -1, joined = [];
  const sel = new Set();
  let dense = localStorage.getItem('gi-ct-dense') === '1';
  const edit = can('crm.edit');
  el.innerHTML = `${CSS}<div class="ct-head"><div class="tt"><h2><span class="ic">${icon('users')}</span>Clients &amp; Cases</h2><p>Manage clients, track applications, documents and deadlines in one place.</p></div>
      ${edit ? `<button class="btn btn-primary" id="add">${icon('plus')} New client</button>` : ''}</div>
    <div class="ct-kpis" id="kpis"></div>
    <div class="ct-bar"><div class="ct-tabs" id="sec"></div><div class="grow"></div>
      <button class="btn" id="csv">${icon('upload')} Export</button>${edit ? `<button class="btn" id="imp">${icon('file')} Import</button>` : ''}</div>
    <div class="ct-f"><div class="s">${icon('search')}<input class="input" id="q" placeholder="Search name, file no., email or phone…" autocomplete="off"></div>
      <select class="input" id="fProg"><option value="all">All programs</option></select>
      <select class="input" id="stage"><option value="all">All stages</option>${STAGES.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select>
      <select class="input" id="fPrio"><option value="all">All priority</option><option value="RED">High</option><option value="AMBER">Medium</option><option value="GREEN">Normal</option><option value="none">Not set</option></select>
      <div class="dens"><button data-d="0" class="${dense ? '' : 'on'}" title="Comfortable rows">${icon('menu')}</button><button data-d="1" class="${dense ? 'on' : ''}" title="Compact rows">${icon('bars')}</button></div></div>
    <div id="bulk"></div><div class="card ct-tbl${dense ? ' compact' : ''}" id="tblBox"><div class="table-wrap" id="list"></div></div>`;

  // figures at the top
  (async () => {
    const today = new Date().toLocaleDateString('en-CA'), wk = new Date(Date.now() + 7 * 864e5).toLocaleDateString('en-CA');
    const cnt = async (p) => { try { return (await p).count ?? 0; } catch { return 0; } };
    const head = { count: 'exact', head: true };
    const [all, active, overDl, overTk, soon, done] = await Promise.all([
      cnt(db.from('contacts').select('id', head).is('file_of', null).in('stage', ['retained', 'completed'])),
      cnt(db.from('cases').select('id', head).not('status', 'in', DONE_CASE)),
      cnt(db.from('deadlines').select('id', head).eq('done', false).lt('due_on', today)),
      cnt(db.from('tasks').select('id', head).eq('done', false).lt('due_date', today)),
      cnt(db.from('deadlines').select('id', head).eq('done', false).gte('due_on', today).lte('due_on', wk)),
      cnt(db.from('contacts').select('id', head).is('file_of', null).eq('stage', 'completed')),
    ]);
    const k = (cls, ic, n, l, s, go) => `<button class="ct-k ${cls}" data-go="${go}"><span class="ki">${icon(ic)}</span><span><b>${n}</b><span>${l}</span>${s ? `<small>${s}</small>` : ''}</span></button>`;
    const box = el.querySelector('#kpis'); if (!box) return;
    box.innerHTML = k('k1', 'users', all, 'Total clients', 'retained or completed', 'sec:all')
      + k('k2', 'folder', active, 'Active cases', 'not decided or closed', '#/cases')
      + k(`k3${overDl + overTk ? ' hot' : ''}`, 'clock', overDl + overTk, 'Action required', `${overDl} overdue deadline${overDl === 1 ? '' : 's'} · ${overTk} task${overTk === 1 ? '' : 's'}`, overDl ? '#/deadlines' : '#/tasks')
      + k('k4', 'calendar', soon, 'Upcoming deadlines', 'next 7 days', '#/deadlines')
      + k('k5', 'checksq', done, 'Completed', 'service completed', 'sec:completed');
    box.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => { const g = b.dataset.go; if (g.startsWith('sec:')) { section = g.slice(4); stage = 'all'; el.querySelector('#stage').value = 'all'; load(); } else location.hash = g; }));
  })();

  let rows = [];
  async function load() {
    let query = db.from('contacts').select('*').is('file_of', null).order('created_at', { ascending: false }).limit(1000);
    if (prio === 'none') query = query.is('priority', null); else if (prio !== 'all') query = query.eq('priority', prio);
    if (!joined.length) joined = (await db.from('contacts').select('id, full_name, file_of, file_role').not('file_of', 'is', null)).data || [];
    if (stage !== 'all') query = query.eq('stage', stage);
    else if (section === 'active') query = query.not('stage', 'in', '(completed,abandoned,closed_lost)');
    else if (section !== 'all') query = query.eq('stage', section);
    drawSections();
    if (q) query = searchContacts(query, q);
    const box = el.querySelector('#list');
    const { data, error } = await query;
    if (error) { box.innerHTML = `<div class="alert err" style="margin:14px">${esc(error.message)}</div>`; return; }
    rows = data || [];
    // latest case and next open deadline for each client (including the people joined into their file)
    const ids = rows.map((r) => r.id), mainOf = Object.fromEntries(joined.map((j) => [j.id, j.file_of]));
    const idSet = new Set(ids), all = [...ids, ...joined.filter((j) => idSet.has(j.file_of)).map((j) => j.id)];
    const extra = {};
    for (let i = 0; i < all.length; i += 250) {
      const part = all.slice(i, i + 250);
      const [{ data: ks }, { data: ds }] = await Promise.all([
        db.from('cases').select('contact_id, application_type, title, status, created_at').in('contact_id', part).order('created_at', { ascending: false }),
        db.from('deadlines').select('contact_id, due_on, title').in('contact_id', part).eq('done', false).order('due_on'),
      ]);
      for (const kk of ks || []) { const id = mainOf[kk.contact_id] || kk.contact_id; extra[id] ||= {}; if (!extra[id].kase) extra[id].kase = kk; }
      for (const d of ds || []) { const id = mainOf[d.contact_id] || d.contact_id; extra[id] ||= {}; if (!extra[id].dl || d.due_on < extra[id].dl.due_on) extra[id].dl = d; }
    }
    rows.forEach((r) => { r._prog = program(r, extra[r.id]?.kase); r._dl = extra[r.id]?.dl || null; r._upd = r.last_activity_at && r.last_activity_at > (r.updated_at || '') ? r.last_activity_at : r.updated_at || r.created_at; });
    const progs = [...new Set(rows.map((r) => r._prog[0]).filter((x) => x !== '—'))].sort();
    if (prog !== 'all' && !progs.includes(prog)) prog = 'all';
    el.querySelector('#fProg').innerHTML = `<option value="all">All programs</option>${progs.map((p) => `<option ${p === prog ? 'selected' : ''}>${esc(p)}</option>`).join('')}`;
    draw();
  }

  function draw() {
    const box = el.querySelector('#list');
    const today = new Date().toLocaleDateString('en-CA'), wk = new Date(Date.now() + 7 * 864e5).toLocaleDateString('en-CA');
    let list = prog === 'all' ? rows : rows.filter((r) => r._prog[0] === prog);
    const key = { name: (r) => r.full_name.toLowerCase(), stage: (r) => STAGES.findIndex(([kk]) => kk === r.stage), prio: (r) => ({ RED: 0, AMBER: 1, GREEN: 2 }[r.priority] ?? 3),
      deadline: (r) => r._dl?.due_on || '9999', updated: (r) => r._upd || '', created: (r) => r.created_at, program: (r) => r._prog[0] }[sortBy];
    list = [...list].sort((a, b) => { const x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : 0) * dir; });
    if (!list.length) { box.innerHTML = `<div class="ct-empty">${icon('users')}<div>No clients match these filters.</div></div>`; drawBulk(); return; }
    const th = (kk, ic, l, cls = '') => `<th class="${cls}${kk && sortBy === kk ? ' sorted' : ''}" ${kk ? `data-sort="${kk}"` : ''}><span class="th">${ic ? icon(ic) : ''}${l}${kk ? `<span class="ar">${sortBy === kk ? (dir > 0 ? '▲' : '▼') : '↕'}</span>` : ''}</span></th>`;
    const allOn = list.every((r) => sel.has(r.id));
    box.innerHTML = `<table><thead><tr><th class="ct-rn" aria-label="Row">#</th><th style="width:38px"><input type="checkbox" id="selAll" ${allOn ? 'checked' : ''} aria-label="Select all"></th>${th('name', '', 'Client name')}${th('', 'phone', 'Contact', 'hs hx')}${th('program', 'layers', 'Program / service', 'hm')}${th('stage', 'flag', 'Case stage')}
      ${th('prio', 'alert', 'Priority', 'hs')}${th('', 'user', 'Case owner', 'hm')}${th('deadline', 'calendar', 'Next deadline')}${th('updated', 'clock', 'Last update', 'hs')}<th style="width:46px"></th></tr></thead><tbody>
      ${list.map((c, i) => { const d = c._dl, cls = !d ? '' : d.due_on < today ? 'over' : d.due_on <= wk ? 'soon' : '';
        return `<tr data-id="${c.id}" class="${sel.has(c.id) ? 'sel' : ''}"><td class="ct-rn">${i + 1}</td><td><input type="checkbox" data-sel="${c.id}" ${sel.has(c.id) ? 'checked' : ''} aria-label="Select"></td>
        <td><div class="ct-nm">${clientAvatar(c, 'avatar')}<div style="min-width:0"><b>${esc(c.full_name)}</b><span><span class="ct-fno">${esc(c.file_no || '')}</span>${c.email ? ` · ${esc(c.email)}` : ''}</span>${joined.filter((j) => j.file_of === c.id).map((j) => `<span class="ct-join">${icon('users')} ${esc(j.full_name)}${j.file_role ? ` · ${esc(j.file_role)}` : ''}</span>`).join('')}</div></div></td>
        <td class="hs hx" style="white-space:nowrap">${esc(c.phone || '—')}</td>
        <td class="hm"><span class="ct-pg">${c._prog[1] ? icon(c._prog[1]) : ''}${esc(c._prog[0])}</span></td>
        <td>${stageBadge(c.stage)}</td>
        <td class="hs">${c.priority && PRIO[c.priority] ? `<span class="ct-pr ${c.priority}">${PRIO[c.priority][1] ? icon(PRIO[c.priority][1]) : ''}${PRIO[c.priority][0]}</span>` : '<span class="ct-pr none">Not set</span>'}</td>
        <td class="hm"><span class="ct-ow">${icon('user')}${c.assigned_to ? esc(staffName(c.assigned_to)) : 'Unassigned'}</span></td>
        <td>${d ? `<span class="ct-dl ${cls}" title="${esc(d.title)}">${icon('calendar')}${esc(fmtDate(d.due_on))}</span>` : '<span class="ct-dl" style="color:#98A2B3">—</span>'}</td>
        <td class="hs"><span class="ct-up">${icon('clock')}${esc(timeAgo(c._upd))}</span></td>
        <td><button class="ct-more" data-more="${c.id}" aria-label="More">⋯</button></td></tr>`; }).join('')}</tbody></table>
      <div class="ct-foot"><span>${list.length} client${list.length === 1 ? '' : 's'}${rows.length >= 1000 ? ' (first 1,000)' : ''}</span><span>Click a column name to sort</span></div>`;
    box.querySelectorAll('th[data-sort]').forEach((h) => (h.onclick = () => { const kk = h.dataset.sort; if (sortBy === kk) dir = -dir; else { sortBy = kk; dir = ['updated', 'created'].includes(kk) ? -1 : 1; } draw(); }));
    box.querySelector('#selAll').onclick = (e) => { list.forEach((r) => (e.target.checked ? sel.add(r.id) : sel.delete(r.id))); draw(); };
    box.querySelectorAll('[data-sel]').forEach((cb) => (cb.onclick = (e) => { e.stopPropagation(); if (cb.checked) sel.add(cb.dataset.sel); else sel.delete(cb.dataset.sel); cb.closest('tr').classList.toggle('sel', cb.checked); drawBulk(); }));
    box.querySelectorAll('tr[data-id]').forEach((tr) => (tr.onclick = (e) => { if (e.target.closest('input,button,a')) return; location.hash = `#/contacts/${tr.dataset.id}`; }));
    box.onscroll = () => document.querySelector('.dropdown')?.remove();
    box.querySelectorAll('[data-more]').forEach((b) => (b.onclick = (e) => {
      e.stopPropagation(); document.querySelector('.dropdown')?.remove();
      const c = rows.find((x) => x.id === b.dataset.more), d = document.createElement('div'); d.className = 'dropdown';
      d.innerHTML = `<button data-a="open">${icon('user')} Open client</button>${c.email ? `<button data-a="mail">${icon('mail')} Email</button>` : ''}${c.phone ? `<button data-a="call">${icon('phone')} Call</button>` : ''}`;
      placeMenu(d, b);
      d.onclick = (ev) => { const a = ev.target.closest('[data-a]')?.dataset.a; d.remove();
        if (a === 'open') location.hash = `#/contacts/${c.id}`; if (a === 'mail') import('../crm.js').then((x) => x.composeEmail({ contact: c })); if (a === 'call') location.href = `tel:${c.phone}`; };
      setTimeout(() => document.addEventListener('click', () => d.remove(), { once: true }));
    }));
    drawBulk();
  }

  // bulk actions on the selected rows
  function drawBulk() {
    const b = el.querySelector('#bulk'), n = [...sel].filter((id) => rows.some((r) => r.id === id)).length;
    if (!n) { b.innerHTML = ''; return; }
    b.innerHTML = `<div class="ct-bulk">${n} selected<span style="flex:1"></span>${edit ? `<button class="btn btn-sm" id="bAs">${icon('user')} Assign owner</button>` : ''}<button class="btn btn-sm" id="bEx">${icon('upload')} Export selected</button><button class="btn btn-sm btn-ghost" id="bClr">Clear</button></div>`;
    b.querySelector('#bClr').onclick = () => { sel.clear(); draw(); };
    b.querySelector('#bEx').onclick = () => exportRows(rows.filter((r) => sel.has(r.id)));
    b.querySelector('#bAs')?.addEventListener('click', () => modal({ title: `Assign ${n} client${n > 1 ? 's' : ''}`, body: `<div class="field"><label>Case owner</label><select class="input" id="bo">${staffOptions(state.profile.id)}</select></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Assign', cls: 'btn-primary', onClick: async (m) => {
        const to = m.querySelector('#bo').value || null;
        if (!(await confirmBox('Change the case owner?', `${n} client${n > 1 ? 's' : ''} will be assigned to ${to ? staffName(to) : 'no one'}.`, 'Assign'))) return false;
        const { error } = await db.from('contacts').update({ assigned_to: to }).in('id', [...sel]);
        if (error) throw error; toast('Case owner saved'); sel.clear(); load();
      } }] }));
  }

  function exportRows(list) {
    const H = ['File no.', 'Name', 'Email', 'Phone', 'Program / service', 'Stage', 'Priority', 'Case owner', 'Next deadline', 'Citizenship', 'Language', 'Source', 'Created'];
    downloadCsv('clients.csv', [H, ...list.map((r) => [r.file_no || '', r.full_name, r.email || '', r.phone || '', r._prog?.[0] || '', (STAGES.find(([kk]) => kk === r.stage) || [, r.stage])[1], PRIO[r.priority]?.[0] || '',
      r.assigned_to ? staffName(r.assigned_to) : '', r._dl ? `${r._dl.due_on} ${r._dl.title}` : '', r.citizenship || '', r.language || '', r.source || '', String(r.created_at).slice(0, 10)])]);
  }

  // counts for the section tabs
  async function drawSections() {
    const n = async (f) => (await f(db.from('contacts').select('id', { count: 'exact', head: true }).is('file_of', null))).count ?? 0;
    const [act, done, ab, lost] = await Promise.all([n((x) => x.not('stage', 'in', '(completed,abandoned,closed_lost)')), n((x) => x.eq('stage', 'completed')), n((x) => x.eq('stage', 'abandoned')), n((x) => x.eq('stage', 'closed_lost'))]);
    const S = [['all', 'All clients', act + done + ab + lost], ['active', 'Active', act], ['completed', 'Service completed', done], ['abandoned', 'Abandoned', ab], ['closed_lost', 'Lost', lost]];
    el.querySelector('#sec').innerHTML = S.map(([kk, l, c]) => `<button data-sec="${kk}" class="${section === kk && stage === 'all' ? 'on' : ''}">${l}<i>${c}</i></button>`).join('');
  }
  el.querySelector('#sec').onclick = (e) => { const b = e.target.closest('[data-sec]'); if (!b) return; section = b.dataset.sec; stage = 'all'; el.querySelector('#stage').value = 'all'; sel.clear(); load(); };
  el.querySelector('#fProg').onchange = (e) => { prog = e.target.value; draw(); };
  el.querySelector('#fPrio').onchange = (e) => { prio = e.target.value; load(); };
  el.querySelectorAll('.dens button').forEach((b) => (b.onclick = () => { dense = b.dataset.d === '1'; localStorage.setItem('gi-ct-dense', dense ? '1' : '0');
    el.querySelectorAll('.dens button').forEach((x) => x.classList.toggle('on', x === b)); el.querySelector('#tblBox').classList.toggle('compact', dense); }));

  let t;
  el.querySelector('#q').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { q = e.target.value.trim(); load(); }, 250); };
  el.querySelector('#stage').onchange = (e) => { stage = e.target.value; load(); };
  el.querySelector('#csv').onclick = () => exportRows(prog === 'all' ? rows : rows.filter((r) => r._prog[0] === prog));
  el.querySelector('#add')?.addEventListener('click', () => openAdd());
  el.querySelector('#imp')?.addEventListener('click', () => {
    const input = document.createElement('input'); input.type = 'file'; input.accept = '.csv,text/csv';
    input.onchange = async () => {
      const text = await input.files[0].text();
      const parse = (line) => { const out = []; let cur = '', q = false; for (let i = 0; i < line.length; i++) { const ch = line[i];
        if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
        else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out.map((x) => x.trim()); };
      const lines = text.split(/\r?\n/).filter((l) => l.trim());
      const head = parse(lines[0]).map((h) => h.toLowerCase());
      const col = (...names) => head.findIndex((h) => names.some((n) => h.includes(n)));
      const iName = col('full name', 'name'), iFirst = col('first'), iLast = col('last'), iEmail = col('email'), iPhone = col('phone', 'mobile'), iCit = col('citizenship', 'country'), iLang = col('language');
      const rows2 = lines.slice(1).map(parse).map((r) => ({
        full_name: iName >= 0 && !head[iName].includes('first') && !head[iName].includes('last') ? r[iName] : [r[iFirst], r[iLast]].filter(Boolean).join(' '),
        email: iEmail >= 0 ? (r[iEmail] || '').toLowerCase() || null : null, phone: iPhone >= 0 ? r[iPhone] || null : null,
        citizenship: iCit >= 0 ? r[iCit] || null : null, language: iLang >= 0 ? r[iLang] || null : null, source: 'import', created_by: state.profile.id,
      })).filter((r) => r.full_name);
      if (!rows2.length) return toast('No rows found. The file needs a "Name" (or First/Last name) column.', true);
      modal({ title: 'Import contacts', body: `<p>Found <b>${rows2.length}</b> contacts. Contacts whose email already exists will be skipped.</p>
        <div class="table-wrap" style="max-height:260px;margin-top:10px"><table class="t"><tbody>${rows2.slice(0, 8).map((r) => `<tr><td>${esc(r.full_name)}</td><td>${esc(r.email || '')}</td><td>${esc(r.phone || '')}</td></tr>`).join('')}</tbody></table></div>`,
        actions: [{ label: 'Cancel' }, { label: `Import ${rows2.length}`, cls: 'btn-primary', onClick: async () => {
          let ok = 0, skipped = 0;
          for (let i = 0; i < rows2.length; i += 200) {
            const chunk = rows2.slice(i, i + 200);
            const { data, error } = await db.from('contacts').upsert(chunk, { onConflict: 'email', ignoreDuplicates: true }).select('id');
            if (error) { for (const r of chunk) { const { error: e } = await db.from('contacts').insert(r); e ? skipped++ : ok++; } } else { ok += data.length; skipped += chunk.length - data.length; }
          }
          clearFinCache(); toast(`Imported ${ok} contacts${skipped ? `, skipped ${skipped}` : ''}`); load();
        } }] });
    };
    input.click();
  });
  if (location.hash.includes('new=1') && can('crm.edit')) openAdd();
  load();

  function openAdd() {
    modal({
      title: 'New client',
      body: `<div class="field"><label>Full name *</label><input class="input" id="n"></div><div id="cc"></div>
        <div class="row-2"><div class="field"><label>Email</label><input class="input" id="e" type="email"></div>
        <div class="field"><label>Phone</label><input class="input" id="p" type="tel"></div></div>
        <div class="row-2"><div class="field"><label>Stage</label><select class="input" id="s">${STAGES.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
        <div class="field"><label>Assigned to</label><select class="input" id="a">${staffOptions(state.profile.id)}</select></div></div>
        <div class="field"><label>Source</label><select class="input" id="src"><option value="phone">Phone call</option><option value="walk-in">Walk-in</option><option value="referral">Referral</option><option value="whatsapp">WhatsApp</option><option value="social">Social media</option><option value="website">Website</option><option value="other">Other</option></select></div>`,
      onOpen: (m) => {
        // Conflict check (CICC Code): is this person, their email or phone already in the dashboard, as a client, payer, co-signer or flagged person?
        let t;
        const check = () => { clearTimeout(t); t = setTimeout(async () => {
          const name = m.querySelector('#n').value.trim(), email = m.querySelector('#e').value.trim(), phone = m.querySelector('#p').value.replace(/\D/g, '').slice(-9);
          const parts = name.split(/\s+/).filter((x) => x.length > 2), ors = [...parts.map((x) => `full_name.ilike.%${x.replace(/[%_,()]/g, '')}%`), ...(email ? [`email.ilike.${email.replace(/[%_,()]/g, '')}`] : []), ...(phone.length >= 7 ? [`phone_key.like.%${phone}%`] : [])];
          if (!ors.length) { m.querySelector('#cc').innerHTML = ''; m.dataset.cc = ''; return; }
          const [{ data: cs }, { data: signers }, fl] = await Promise.all([db.from('contacts').select('id, file_no, full_name, email, phone, phone_key, stage').or(ors.join(',')).limit(8),
            name.length > 3 ? db.from('agreement_signers').select('name, agreements(number, contact_id)').ilike('name', `%${parts[parts.length - 1] || name}%`).limit(5) : { data: [] },
            import('../flags.js').then(async (f) => f.matchFlags(await f.loadFlags(), { name, phone, email })).catch(() => [])]);
          const last = (parts[parts.length - 1] || '').toLowerCase(), same = (c) => phone.length >= 7 && c.phone_key && c.phone_key.endsWith(phone.slice(-7)) && last && c.full_name.toLowerCase().includes(last);
          const hits = [...(cs || []).sort((a, b) => same(b) - same(a)).map((c) => `${same(c) ? '<b style="color:#B42318">Same phone and last name:</b> ' : ''}<a href="#/contacts/${c.id}" target="_blank">${esc(c.full_name)}</a> <small>(${esc(c.file_no || 'client')} · ${esc(c.email || c.phone || c.stage)})</small>`),
            ...(signers || []).map((x) => `${esc(x.name)} <small>(co-signer on ${esc(x.agreements?.number || 'an agreement')})</small>`), ...(fl || []).map((f) => `<b style="color:#B42318">⚑ ${esc(f.name)}</b> <small>(flagged)</small>`)];
          m.dataset.cc = hits.length ? hits.map((h) => h.replace(/<[^>]+>/g, '')).join('; ') : 'none';
          m.querySelector('#cc').innerHTML = hits.length ? `<div class="alert info" style="margin:-4px 0 10px"><b>Conflict check:</b> already in the dashboard: ${hits.join(' · ')}. Make sure acting for this person is not a conflict of interest.</div>`
            : `<div class="dk-muted" style="font-size:12px;margin:-6px 0 10px">✓ Conflict check: no one with this name, email or phone in the dashboard.</div>`;
        }, 350); };
        ['#n', '#e', '#p'].forEach((s) => m.querySelector(s).addEventListener('input', check));
      },
      actions: [{ label: 'Cancel' }, { label: 'Add client', cls: 'btn-primary', onClick: async (m) => {
        const full_name = m.querySelector('#n').value.trim();
        if (!full_name) throw new Error('Enter a name.');
        const email = m.querySelector('#e').value.trim().toLowerCase() || null;
        const { data, error } = await db.from('contacts').insert({
          full_name, email, phone: m.querySelector('#p').value.trim() || null, stage: m.querySelector('#s').value,
          assigned_to: m.querySelector('#a').value || null, source: m.querySelector('#src').value, created_by: state.profile.id,
        }).select('id').single();
        if (error) throw new Error(error.code === '23505' ? 'A contact with this email already exists.' : error.message);
        await db.from('activities').insert({ type: 'note', contact_id: data.id, author_id: state.profile.id, body: `Conflict check when the file was opened: ${m.dataset.cc && m.dataset.cc !== 'none' ? 'possible matches reviewed: ' + m.dataset.cc : 'no matches in the dashboard'}.` });
        toast('Contact added');
        location.hash = `#/contacts/${data.id}`;
      } }],
    });
  }
}
