// Case board: every active case as a card in columns by stage. Drag a card to move the case (the same as "Update case":
// client update drafts, trust reminders and confetti follow). Red note when a case has not moved for 30 days; expected
// decision dates come from the processing times the owner keeps here. Figures at the top, filters, and a list view.
import { db, state, can, esc, icon, fmtDate, timeAgo, toast, fail, modal, staffName } from '../core.js';
import { CASE_STATUS } from '../crm.js';

// column key, title, note, icon, colour
const COLS = [['open', 'Open', 'New cases: intake and first review.', 'folder', '#2E64D6'],
  ['in_progress', 'Preparing', 'Documents, forms and the submission.', 'file', '#D99A1E'],
  ['submitted', 'Submitted to IRCC', 'Sent to IRCC, waiting for the AOR.', 'send', '#1E88C9'],
  ['decision_pending', 'Awaiting decision', 'IRCC review or background checks.', 'clock', '#7C5CE0'],
  ['done', 'Decided (60 days)', 'Approved, refused, withdrawn or closed.', 'check', '#16A34A']];
const DONE = ['approved', 'refused', 'withdrawn', 'closed'];
const CSS = `<style id="bdCss">
.bk{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:12px;margin-bottom:16px}
.bk-t{display:flex;gap:12px;align-items:center;padding:14px 16px;border-radius:16px;border:1px solid;background:#fff;cursor:default;min-width:0}
.bk-t .i{width:44px;height:44px;border-radius:12px;display:grid;place-items:center;flex:none;background:#fff;box-shadow:0 4px 12px -4px rgba(17,26,44,.2)}.bk-t .i svg{width:22px;height:22px}
.bk-t small{display:block;font-size:12.5px;font-weight:700;color:#344054}.bk-t b{display:block;font-size:26px;font-weight:800;color:#111A2C;line-height:1.1;font-variant-numeric:tabular-nums}
.bk-t em{display:block;font-style:normal;font-size:11.5px;font-weight:700;margin-top:2px}
.bk-f{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:14px}
.bk-f .s{position:relative;flex:1 1 220px;max-width:300px}.bk-f .s svg{position:absolute;left:12px;top:50%;transform:translateY(-50%);width:17px;height:17px;color:#7A8599}.bk-f .s input{padding-left:38px;height:40px}
.bk-f select{max-width:210px;height:40px}.bk-f .grow{flex:1}
.bk-v{display:inline-flex;border:1px solid var(--line,#D0D5DD);border-radius:10px;overflow:hidden;background:#fff}
.bk-v button{border:0;background:none;padding:9px 14px;font:inherit;font-size:13px;font-weight:700;color:#344054;cursor:pointer;display:flex;gap:6px;align-items:center}.bk-v button svg{width:16px;height:16px}
.bk-v button.on{background:linear-gradient(180deg,#2E64D6,#1C46A8);color:#fff}
.bd{display:grid;grid-template-columns:repeat(5,minmax(250px,1fr));gap:14px;overflow-x:auto;padding-bottom:10px;align-items:start}
.bd-col{--c:#2E64D6;border-radius:18px;background:color-mix(in srgb,var(--c) 7%,#fff);border:1px solid color-mix(in srgb,var(--c) 22%,#fff);display:flex;flex-direction:column;min-height:420px;transition:background .15s,border-color .15s;overflow:hidden}
.bd-col.over{background:color-mix(in srgb,var(--c) 16%,#fff);border-color:var(--c)}
.bd-ch{padding:14px 14px 12px;background:color-mix(in srgb,var(--c) 13%,#fff);border-bottom:1px solid color-mix(in srgb,var(--c) 18%,#fff)}
.bd-ch h3{display:flex;align-items:center;gap:8px;margin:0;font:800 15px var(--sans);color:#111A2C;letter-spacing:0;text-transform:none}
.bd-ch h3 svg{width:19px;height:19px;color:var(--c)}.bd-ch h3 i{margin-left:auto;font-style:normal;min-width:24px;height:24px;border-radius:999px;display:grid;place-items:center;background:var(--c);color:#fff;font-size:12px;font-weight:800;padding:0 7px}
.bd-ch p{margin:6px 0 0;font-size:12px;color:#475467}
.bd-list{display:flex;flex-direction:column;gap:10px;padding:12px;flex:1}
.bd-card{position:relative;background:#fff;border-radius:12px;padding:12px 12px 12px 14px;border:1px solid #E4E8EF;border-left:4px solid var(--c);box-shadow:0 1px 3px rgba(17,26,44,.08);cursor:grab;color:#1C2333;transition:transform .12s,box-shadow .12s}
.bd-card:hover{transform:translateY(-2px);box-shadow:0 10px 22px -10px rgba(17,26,44,.35)}.bd-card.drag{opacity:.4}
.bd-card>b{display:block;font-size:14px;font-weight:800;color:#111A2C;margin-bottom:6px;padding-right:30px}
.bd-ln{display:flex;gap:7px;align-items:center;font-size:12.5px;color:#475467;margin-top:3px;min-width:0}.bd-ln svg{width:14px;height:14px;color:#7A8599;flex:none}.bd-ln span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bd-meta{display:flex;gap:6px;align-items:center;margin-top:10px;flex-wrap:wrap}
.bd-pill{display:inline-flex;gap:4px;align-items:center;font-size:11.5px;font-weight:700;border-radius:999px;padding:3px 10px;background:#F2F4F7;color:#344054}.bd-pill svg{width:12px;height:12px}
.bd-pill.r{background:#FEE4E2;color:#B42318}.bd-pill.g{background:#DCFAE6;color:#067647}.bd-pill.y{background:#FEF0C7;color:#B54708}.bd-pill.b{background:#E0EAFF;color:#1C46A8}
.bd-av{position:absolute;right:10px;bottom:10px;width:26px;height:26px;border-radius:50%;display:grid;place-items:center;background:#111A2C;color:#fff;font-size:10.5px;font-weight:800}
.bd-add{margin:0 12px 12px;border:1.5px dashed color-mix(in srgb,var(--c) 35%,#fff);background:#fff;border-radius:12px;padding:10px;font:inherit;font-size:13px;font-weight:700;color:#344054;cursor:pointer;display:flex;gap:6px;justify-content:center;align-items:center}
.bd-add:hover{border-color:var(--c);color:var(--c)}.bd-add svg{width:15px;height:15px}
.bd-empty{font-size:12.5px;color:#7A8599;text-align:center;padding:18px 6px}
.bd-hint{color:#4C586C;font-size:12.5px;margin-top:8px}
.bl td .dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;vertical-align:0}
@media (max-width:1300px){.bk{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (max-width:700px){.bk{grid-template-columns:repeat(2,minmax(0,1fr))}}
</style>`;
const TILE = [['#EEF3FD', '#C9D7F5', '#2E64D6'], ['#FFF7E6', '#F6DFA9', '#D99A1E'], ['#E8F8EE', '#BFE8CF', '#16A34A'], ['#FFF4E2', '#F5D7A6', '#D97706'], ['#F2EEFD', '#D8CCF7', '#7C5CE0'], ['#FDECEC', '#F5C2C0', '#D92D20']];
const PR = { urgent: ['Urgent', 'r'], high: ['High', 'r'], normal: ['Normal', ''], low: ['Low', ''] };

export async function render(el) {
  const edit = can('crm.edit'), owner = state.profile.role === 'owner';
  let who = '', q = '', prog = '', prio = '', view = localStorage.getItem('gi-board-view') || 'kanban';
  const today = new Date().toLocaleDateString('en-CA'), wk = new Date(Date.now() + 7 * 864e5).toLocaleDateString('en-CA');
  const [{ data: cases, error }, { data: times }, { count: soon }, { count: late }] = await Promise.all([
    db.from('cases').select('id, case_number, title, application_type, status, priority, assigned_to, submitted_on, decision_on, created_at, updated_at, contact_id, contacts(full_name)')
      .or(`status.in.(open,in_progress,submitted,decision_pending),updated_at.gte.${new Date(Date.now() - 60 * 864e5).toISOString()}`).order('updated_at', { ascending: false }).limit(1000),
    db.from('processing_times').select('*'),
    db.from('deadlines').select('id', { count: 'exact', head: true }).eq('done', false).gte('due_on', today).lte('due_on', wk),
    db.from('deadlines').select('id', { count: 'exact', head: true }).eq('done', false).lt('due_on', today)]);
  if (error) { el.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
  const T = Object.fromEntries((times || []).map((t) => [t.application_type, t]));
  const expected = (k) => { const t = T[k.application_type]; if (!t || !k.submitted_on) return null; const d = new Date(k.submitted_on + 'T12:00:00'); d.setDate(d.getDate() + Math.round(t.months * 30.4)); return d; };
  const progs = [...new Set((cases || []).map((k) => k.application_type).filter(Boolean))].sort();
  const owners = [...new Set((cases || []).map((k) => k.assigned_to).filter(Boolean))];

  // figures
  const all = cases || [], n = (s) => all.filter((k) => k.status === s).length;
  const active = all.filter((k) => !DONE.includes(k.status));
  const mStart = new Date(); mStart.setDate(1); const lStart = new Date(mStart); lStart.setMonth(lStart.getMonth() - 1);
  const thisM = all.filter((k) => new Date(k.created_at) >= mStart).length, lastM = all.filter((k) => new Date(k.created_at) >= lStart && new Date(k.created_at) < mStart).length;
  const delta = lastM ? Math.round(((thisM - lastM) / lastM) * 100) : null;
  const tile = (i, ic, label, val, note, noteCls = '') => `<div class="bk-t" style="background:${TILE[i][0]};border-color:${TILE[i][1]}"><span class="i" style="color:${TILE[i][2]}">${icon(ic)}</span><div style="min-width:0"><small>${label}</small><b>${val}</b>${note ? `<em style="color:${noteCls || TILE[i][2]}">${note}</em>` : ''}</div></div>`;
  const figs = tile(0, 'folder', 'Active cases', active.length, delta == null ? `${thisM} new this month` : `${delta >= 0 ? '↑' : '↓'} ${Math.abs(delta)}% new vs last month`, delta != null && delta < 0 ? '#B42318' : '#067647')
    + tile(1, 'pen', 'Preparing', n('in_progress'), '') + tile(2, 'send', 'Submitted to IRCC', n('submitted'), '')
    + tile(3, 'clock', 'Awaiting decision', n('decision_pending'), '') + tile(4, 'check', 'Decided (60 days)', all.filter((k) => DONE.includes(k.status)).length, `${n('approved')} approved`)
    + tile(5, 'calendar', 'Upcoming deadlines', soon ?? 0, late ? `⚠ ${late} overdue` : 'Next 7 days', '#B42318');

  el.innerHTML = `${CSS}<div class="bk">${figs}</div>
    <div class="bk-f"><div class="s">${icon('search')}<input class="input" id="bq" placeholder="Find a client or case…" autocomplete="off"></div>
      <select class="input" id="bp"><option value="">All programs</option>${progs.map((p) => `<option>${esc(p)}</option>`).join('')}</select>
      <select class="input" id="bw"><option value="">All case owners</option><option value="${state.profile.id}">My cases</option>${owners.filter((s) => s !== state.profile.id).map((s) => `<option value="${s}">${esc(staffName(s))}</option>`).join('')}</select>
      <select class="input" id="bpr"><option value="">All priorities</option><option value="urgent">Urgent</option><option value="high">High</option><option value="normal">Normal</option><option value="low">Low</option></select>
      <div class="grow"></div>
      <div class="bk-v"><button data-v="kanban" class="${view === 'kanban' ? 'on' : ''}">${icon('kanban')} Kanban</button><button data-v="list" class="${view === 'list' ? 'on' : ''}">${icon('menu')} List</button></div>
      ${owner ? `<button class="btn" id="pt" title="Processing times used for the expected decision month">${icon('settings')}</button>` : ''}</div>
    <div id="bd"></div>
    <p class="bd-hint">${edit ? 'Drag a card to another column to move the case. ' : ''}A red note means no change for 30+ days. "Expected" uses the processing times you keep (check canada.ca).</p>`;

  const keyDate = (k) => (DONE.includes(k.status) ? k.decision_on : ['submitted', 'decision_pending'].includes(k.status) ? k.submitted_on : null) || String(k.created_at).slice(0, 10);
  const filtered = () => all.filter((k) => (!who || k.assigned_to === who) && (!prog || k.application_type === prog) && (!prio || (k.priority || 'normal') === prio)
    && (!q || `${k.case_number} ${k.title} ${k.application_type} ${k.contacts?.full_name}`.toLowerCase().includes(q)));
  const initials = (id) => esc(staffName(id).split(' ').map((x) => x[0]).join('').slice(0, 2));
  const card = (k) => {
    const stale = !DONE.includes(k.status) && (Date.now() - new Date(k.updated_at)) / 864e5 > 30, exp = expected(k), p = PR[k.priority || 'normal'] || PR.normal;
    const outcome = DONE.includes(k.status) ? `<span class="bd-pill ${k.status === 'approved' ? 'g' : k.status === 'refused' ? 'r' : ''}">${icon(k.status === 'approved' ? 'check' : k.status === 'refused' ? 'x' : 'clock')}${esc(Object.fromEntries(CASE_STATUS)[k.status])}</span>` : '';
    return `<div class="bd-card" ${edit ? 'draggable="true"' : ''} data-id="${k.id}"><b>${esc(k.contacts?.full_name || '')}</b>
      <div class="bd-ln">${icon('user')}<span>${esc(k.title || k.application_type || '')}</span></div>
      <div class="bd-ln">${icon('hash')}<span>${esc(k.case_number)}</span></div>
      <div class="bd-ln">${icon('calendar')}<span>${esc(fmtDate(keyDate(k)))}</span></div>
      <div class="bd-meta">${outcome || `<span class="bd-pill ${p[1]}">${p[0]}</span>`}${stale ? `<span class="bd-pill r">${Math.round((Date.now() - new Date(k.updated_at)) / 864e5)}d no change</span>` : ''}
        ${exp && ['submitted', 'decision_pending'].includes(k.status) ? `<span class="bd-pill ${exp < new Date() ? 'y' : 'b'}" title="Submitted ${fmtDate(k.submitted_on)}">Expected ${exp.toLocaleDateString('en-CA', { month: 'short', year: 'numeric' })}</span>` : ''}</div>
      ${k.assigned_to ? `<span class="bd-av" title="${esc(staffName(k.assigned_to))}">${initials(k.assigned_to)}</span>` : ''}</div>`;
  };
  const draw = () => {
    const list = filtered(), box = el.querySelector('#bd');
    if (view === 'list') {
      const colOf = (k) => COLS.find(([c]) => (c === 'done' ? DONE.includes(k.status) : k.status === c)) || COLS[0];
      box.innerHTML = `<div class="card bl"><div class="table-wrap"><table class="t"><thead><tr><th>Client</th><th>Case</th><th>Program</th><th>Stage</th><th>Priority</th><th>Date</th><th>Owner</th><th>Last change</th></tr></thead><tbody>
        ${list.map((k) => { const c = colOf(k), p = PR[k.priority || 'normal'] || PR.normal; return `<tr class="click" data-id="${k.id}"><td><b>${esc(k.contacts?.full_name || '')}</b></td><td>${esc(k.case_number)}</td><td>${esc(k.title || k.application_type || '')}</td>
          <td><span class="dot" style="background:${c[4]}"></span>${DONE.includes(k.status) ? esc(Object.fromEntries(CASE_STATUS)[k.status]) : c[1]}</td><td><span class="bd-pill ${p[1]}">${p[0]}</span></td><td>${esc(fmtDate(keyDate(k)))}</td>
          <td>${k.assigned_to ? esc(staffName(k.assigned_to)) : '—'}</td><td>${esc(timeAgo(k.updated_at))}</td></tr>`; }).join('') || '<tr><td colspan="8" class="bd-empty">No cases match these filters.</td></tr>'}</tbody></table></div></div>`;
      box.querySelectorAll('tr[data-id]').forEach((r) => (r.onclick = () => (location.hash = `#/cases/${r.dataset.id}`)));
      return;
    }
    box.className = 'bd';
    box.innerHTML = COLS.map(([col, label, note, ic, color]) => {
      const here = list.filter((k) => (col === 'done' ? DONE.includes(k.status) : k.status === col));
      return `<div class="bd-col" data-col="${col}" style="--c:${color}"><div class="bd-ch"><h3>${icon(ic)}${label}<i>${here.length}</i></h3><p>${note}</p></div>
        <div class="bd-list">${here.map(card).join('') || '<div class="bd-empty">No cases here.</div>'}</div>
        ${edit && col !== 'done' ? `<button class="bd-add" data-add="${col}">${icon('plus')} Add case</button>` : ''}</div>`;
    }).join('');
  };
  const setView = () => { const box = el.querySelector('#bd'); box.className = view === 'kanban' ? 'bd' : ''; draw(); };
  setView();
  el.querySelector('#bq').oninput = (e) => { q = e.target.value.trim().toLowerCase(); draw(); };
  el.querySelector('#bw').onchange = (e) => { who = e.target.value; draw(); };
  el.querySelector('#bp').onchange = (e) => { prog = e.target.value; draw(); };
  el.querySelector('#bpr').onchange = (e) => { prio = e.target.value; draw(); };
  el.querySelectorAll('.bk-v button').forEach((b) => (b.onclick = () => { view = b.dataset.v; localStorage.setItem('gi-board-view', view); el.querySelectorAll('.bk-v button').forEach((x) => x.classList.toggle('on', x === b)); setView(); }));
  const bd = el.querySelector('#bd');
  bd.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-add]');
    if (a) { (await import('../crm.js')).editCase({ status: a.dataset.add }); return; }
    const c = e.target.closest('.bd-card'); if (c && !c.classList.contains('drag')) location.hash = `#/cases/${c.dataset.id}`;
  });
  if (edit) {
    let dragId = null;
    bd.addEventListener('dragstart', (e) => { const c = e.target.closest('.bd-card'); if (!c) return; dragId = c.dataset.id; c.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; });
    bd.addEventListener('dragend', (e) => { e.target.closest('.bd-card')?.classList.remove('drag'); bd.querySelectorAll('.over').forEach((x) => x.classList.remove('over')); });
    bd.addEventListener('dragover', (e) => { const col = e.target.closest('.bd-col'); if (!col || !dragId) return; e.preventDefault(); bd.querySelectorAll('.over').forEach((x) => x !== col && x.classList.remove('over')); col.classList.add('over'); });
    bd.addEventListener('drop', async (e) => {
      const col = e.target.closest('.bd-col'); if (!col || !dragId) return; e.preventDefault(); col.classList.remove('over');
      const k = all.find((x) => x.id === dragId); dragId = null; if (!k) return;
      let to = col.dataset.col;
      if (to === 'done') to = await pickOutcome(); if (!to || to === k.status) return;
      const patch = { status: to, ...(to === 'submitted' && !k.submitted_on ? { submitted_on: new Date().toLocaleDateString('en-CA') } : {}), ...(DONE.includes(to) && !k.decision_on ? { decision_on: new Date().toLocaleDateString('en-CA') } : {}) };
      const { error: er } = await db.from('cases').update(patch).eq('id', k.id);
      if (er) return fail(er);
      Object.assign(k, patch, { updated_at: new Date().toISOString() }); draw();
      toast(`${k.case_number} moved to ${Object.fromEntries(CASE_STATUS)[to]}${['in_progress', 'submitted', 'decision_pending', 'approved', 'refused'].includes(to) ? ' · a client update is waiting on Today' : ''}`);
      if (to === 'approved') import('../fx.js').then((f) => f.confetti({ message: `${k.contacts?.full_name?.split(' ')[0] || 'Client'} approved! 🎉` }));
    });
  }
  el.querySelector('#pt')?.addEventListener('click', () => editTimes(all, T, () => render(el)));
}

function pickOutcome() {
  return new Promise((resolve) => modal({ title: 'Decision', body: '<p style="margin-top:0">What was the outcome?</p>',
    actions: [{ label: 'Approved', cls: 'btn-gold', onClick: () => resolve('approved') }, { label: 'Refused', onClick: () => resolve('refused') }, { label: 'Withdrawn', onClick: () => resolve('withdrawn') }, { label: 'Closed', onClick: () => resolve('closed') }, { label: 'Cancel', onClick: () => resolve(null) }] }));
}

function editTimes(cases, T, done) {
  const types = [...new Set([...(cases || []).map((k) => k.application_type).filter(Boolean), ...Object.keys(T)])].sort();
  modal({ title: 'Processing times', wide: true,
    body: `<p class="dk-muted" style="margin-top:0">Typical IRCC processing time for each application type, in months, from <a href="https://www.canada.ca/en/immigration-refugees-citizenship/services/application/check-processing-times.html" target="_blank" rel="noopener">canada.ca processing times</a>. Each submitted case then shows an expected decision month. Update them when IRCC changes its times.</p>
      <table class="t"><thead><tr><th>Application type</th><th>Months</th><th>Note</th></tr></thead><tbody>${types.map((t, i) => `<tr><td>${esc(t)}</td><td><input class="input" type="number" step="0.5" min="0" data-m="${i}" value="${T[t]?.months ?? ''}" style="width:90px"></td><td><input class="input" data-n="${i}" value="${esc(T[t]?.note || '')}" placeholder="e.g. outside Canada, checked Dec 2026"></td></tr>`).join('') || '<tr><td colspan="3">Add application types on your cases first.</td></tr>'}</tbody></table>`,
    actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-gold', onClick: async (m) => {
      const rows = types.map((t, i) => ({ application_type: t, months: +m.querySelector(`[data-m="${i}"]`).value, note: m.querySelector(`[data-n="${i}"]`).value.trim() || null })).filter((r) => r.months > 0);
      const gone = types.filter((t, i) => !(+m.querySelector(`[data-m="${i}"]`).value > 0) && T[t]);
      if (rows.length) { const { error } = await db.from('processing_times').upsert(rows.map((r) => ({ ...r, updated_at: new Date().toISOString() }))); if (error) throw error; }
      if (gone.length) await db.from('processing_times').delete().in('application_type', gone);
      toast('Processing times saved'); done();
    } }] });
}
