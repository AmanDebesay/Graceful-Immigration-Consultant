// Case board: every active case as a card in columns by stage. Drag a card to move the case (the same as "Update case":
// client update drafts, trust reminders and confetti follow). Red when a case has not moved for 30 days; expected decision
// dates come from the processing times the owner keeps here.
import { db, state, can, esc, icon, fmtDate, timeAgo, toast, fail, modal, staffName, clientAvatar } from '../core.js';
import { CASE_STATUS } from '../crm.js';

const COLS = [['open', 'Open'], ['in_progress', 'Preparing'], ['submitted', 'Submitted to IRCC'], ['decision_pending', 'Awaiting decision'], ['done', 'Decided (last 60 days)']];
const DONE = ['approved', 'refused', 'withdrawn', 'closed'];
const CSS = `<style>
.bd-top{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px;color:#fff}.bd-top h2{font-family:var(--serif);font-size:26px;margin:0}.bd-top .grow{flex:1}
.bd-top input,.bd-top select{max-width:220px}
.bd{display:grid;grid-template-columns:repeat(5,minmax(240px,1fr));gap:12px;overflow-x:auto;padding-bottom:10px}
.bd-col{background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14);border-radius:16px;padding:10px;min-height:300px;display:flex;flex-direction:column;gap:8px;transition:background .15s}
.bd-col.over{background:rgba(242,196,98,.18);border-color:#F2C462}
.bd-col h3{display:flex;justify-content:space-between;align-items:center;margin:2px 4px 4px;color:#fff;font:700 13px var(--sans);letter-spacing:.04em;text-transform:uppercase}.bd-col h3 span{background:rgba(255,255,255,.18);border-radius:999px;padding:1px 8px;font-size:12px}
.bd-card{background:#FFFEFB;border-radius:12px;padding:10px 12px;box-shadow:0 6px 16px rgba(0,0,0,.18);cursor:grab;color:#1C2333;border-left:4px solid #D6A23A;transition:transform .12s,box-shadow .12s}
.bd-card:hover{transform:translateY(-1px);box-shadow:0 10px 24px rgba(0,0,0,.25)}.bd-card.drag{opacity:.4}
.bd-card.stale{border-left-color:#D92D20}.bd-card.ok{border-left-color:#12B76A}.bd-card.bad{border-left-color:#98A2B3}
.bd-card b{display:block;font-size:13.5px;color:#0B2A5C}.bd-card small{color:#667085;font-size:12px;display:block}
.bd-meta{display:flex;gap:6px;align-items:center;margin-top:6px;flex-wrap:wrap}.bd-pill{font-size:11px;font-weight:700;border-radius:6px;padding:1px 6px;background:#F2F4F7;color:#475467}
.bd-pill.r{background:#FEE4E2;color:#B42318}.bd-pill.g{background:#ECFDF3;color:#067647}.bd-pill.y{background:#FEF0C7;color:#B54708}
.bd-av{width:22px;height:22px;border-radius:50%;font-size:10px;margin-left:auto}
</style>`;

export async function render(el) {
  const edit = can('crm.edit'), owner = state.profile.role === 'owner';
  let who = '', q = '';
  const [{ data: cases, error }, { data: times }] = await Promise.all([
    db.from('cases').select('id, case_number, title, application_type, status, priority, assigned_to, submitted_on, decision_on, updated_at, contact_id, contacts(full_name, avatar_url)')
      .or(`status.in.(open,in_progress,submitted,decision_pending),updated_at.gte.${new Date(Date.now() - 60 * 864e5).toISOString()}`).order('updated_at', { ascending: false }).limit(1000),
    db.from('processing_times').select('*')]);
  if (error) { el.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
  const T = Object.fromEntries((times || []).map((t) => [t.application_type, t]));
  const expected = (k) => { const t = T[k.application_type]; if (!t || !k.submitted_on) return null; const d = new Date(k.submitted_on + 'T12:00:00'); d.setDate(d.getDate() + Math.round(t.months * 30.4)); return d; };
  el.innerHTML = `${CSS}<div class="bd-top"><h2>${icon('layers')} Case board</h2><div class="grow"></div>
    <input class="input" id="bq" placeholder="Find a client or case">
    <select class="input" id="bw"><option value="">Everyone's cases</option><option value="${state.profile.id}">My cases</option>${state.staff.filter((s) => s.id !== state.profile.id).map((s) => `<option value="${s.id}">${esc(s.full_name)}</option>`).join('')}</select>
    ${owner ? `<button class="btn" id="pt">${icon('clock')} Processing times</button>` : ''}</div><div class="bd" id="bd"></div>
    <p style="color:#C9D3E6;font-size:12px;margin-top:6px">${edit ? 'Drag a card to another column to move the case. ' : ''}Red edge: no change for 30+ days. "Expected" uses the processing times you keep (check canada.ca).</p>`;
  const draw = () => {
    const list = (cases || []).filter((k) => (!who || k.assigned_to === who) && (!q || `${k.case_number} ${k.title} ${k.contacts?.full_name}`.toLowerCase().includes(q)));
    el.querySelector('#bd').innerHTML = COLS.map(([col, label]) => {
      const here = list.filter((k) => (col === 'done' ? DONE.includes(k.status) : k.status === col));
      return `<div class="bd-col" data-col="${col}"><h3>${label}<span>${here.length}</span></h3>${here.map((k) => {
        const stale = !DONE.includes(k.status) && (Date.now() - new Date(k.updated_at)) / 864e5 > 30, exp = expected(k);
        const cls = k.status === 'approved' ? 'ok' : DONE.includes(k.status) ? 'bad' : stale ? 'stale' : '';
        return `<div class="bd-card ${cls}" ${edit ? 'draggable="true"' : ''} data-id="${k.id}"><b>${esc(k.contacts?.full_name || '')}</b><small>${esc(k.case_number)} · ${esc(k.title || k.application_type || '')}</small>
          <div class="bd-meta">${DONE.includes(k.status) ? `<span class="bd-pill ${k.status === 'approved' ? 'g' : 'r'}">${esc(Object.fromEntries(CASE_STATUS)[k.status])}</span>` : ''}
            ${k.priority === 'urgent' || k.priority === 'high' ? `<span class="bd-pill r">${k.priority}</span>` : ''}${stale ? `<span class="bd-pill r">${Math.round((Date.now() - new Date(k.updated_at)) / 864e5)}d no change</span>` : `<span class="bd-pill">${timeAgo(k.updated_at)}</span>`}
            ${exp && ['submitted', 'decision_pending'].includes(k.status) ? `<span class="bd-pill ${exp < new Date() ? 'y' : 'g'}" title="Submitted ${fmtDate(k.submitted_on)}">Expected ${exp.toLocaleDateString('en-CA', { month: 'short', year: 'numeric' })}</span>` : ''}
            ${k.assigned_to ? `<span class="bd-av" title="${esc(staffName(k.assigned_to))}" style="display:grid;place-items:center;background:#0B2A5C;color:#fff">${esc(staffName(k.assigned_to).split(' ').map((x) => x[0]).join('').slice(0, 2))}</span>` : ''}</div></div>`;
      }).join('')}</div>`;
    }).join('');
  };
  draw();
  el.querySelector('#bq').oninput = (e) => { q = e.target.value.trim().toLowerCase(); draw(); };
  el.querySelector('#bw').onchange = (e) => { who = e.target.value; draw(); };
  const bd = el.querySelector('#bd');
  bd.onclick = (e) => { const c = e.target.closest('.bd-card'); if (c && !c.classList.contains('drag')) location.hash = `#/cases/${c.dataset.id}`; };
  if (edit) {
    let dragId = null;
    bd.addEventListener('dragstart', (e) => { const c = e.target.closest('.bd-card'); if (!c) return; dragId = c.dataset.id; c.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; });
    bd.addEventListener('dragend', (e) => { e.target.closest('.bd-card')?.classList.remove('drag'); bd.querySelectorAll('.over').forEach((x) => x.classList.remove('over')); });
    bd.addEventListener('dragover', (e) => { const col = e.target.closest('.bd-col'); if (!col) return; e.preventDefault(); bd.querySelectorAll('.over').forEach((x) => x !== col && x.classList.remove('over')); col.classList.add('over'); });
    bd.addEventListener('drop', async (e) => {
      const col = e.target.closest('.bd-col'); if (!col || !dragId) return; e.preventDefault(); col.classList.remove('over');
      const k = cases.find((x) => x.id === dragId); dragId = null; if (!k) return;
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
  el.querySelector('#pt')?.addEventListener('click', () => editTimes(cases, T, () => render(el)));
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
