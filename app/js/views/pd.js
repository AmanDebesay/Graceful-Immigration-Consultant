// My Development (PD plan): each team member sets their own personal development goals (a skill, course,
// certificate, language…), breaks each into a few steps and ticks them off. Progress = steps done.
// The owner (staff.manage) sees everyone's plan, the overview and can leave a note; the person is notified.
import { db, state, can, esc, icon, fmtDate, modal, confirmBox, toast, fail, timeAgo, avatarHtml } from '../core.js';

const AREAS = { skill: ['Skill', '🎯', '#0B2A5C'], course: ['Course / training', '📚', '#1570EF'], certificate: ['Certificate', '🏅', '#B54708'],
  language: ['Language', '🗣️', '#7A5AF8'], leadership: ['Leadership', '🌟', '#C11574'], tools: ['Tools & software', '🛠️', '#0E9384'], other: ['Other', '✨', '#475467'] };
const IDEAS = {
  marketing: [['Advanced video editing (CapCut / Premiere Pro)', 'tools'], ['Meta Blueprint certification', 'certificate'], ['Confident speaking on camera', 'skill'], ['Canva design course', 'course'], ['Social media analytics', 'skill']],
  assistant: [['Customer service excellence course', 'course'], ['Microsoft 365 (Outlook, Excel, Teams) skills', 'tools'], ['IRCC forms and portal basics', 'skill'], ['Professional phone and email writing', 'skill']],
  case_manager: [['Immigration programs update training', 'course'], ['IRCC portal and document review', 'skill'], ['Client file management', 'skill'], ['Professional writing for submissions', 'skill']],
  bookkeeper: [['QuickBooks / accounting certification', 'certificate'], ['Canadian payroll basics (CPP, EI, tax)', 'course'], ['Trust accounting rules (CICC)', 'course'], ['Advanced Excel', 'tools']],
  rcic: [['CICC continuing professional development hours', 'certificate'], ['A new immigration program specialty', 'course'], ['Tribunal / IRB advocacy skills', 'skill']],
  owner: [['Business leadership course', 'leadership'], ['Team management and coaching', 'leadership'], ['CICC continuing professional development hours', 'certificate']],
};
const COMMON = [['Time management and planning', 'skill'], ['English business writing', 'language'], ['French for beginners', 'language']];
const D = (s) => new Date(s + 'T12:00:00');
const daysTo = (s) => Math.round((D(s) - D(new Date().toLocaleDateString('en-CA'))) / 864e5);
const nameOf = (id) => state.staff.find((x) => x.id === id)?.full_name || 'Team member';

function due(g) {
  if (g.status === 'done') return `<span class="pd-due ok">✓ Done ${g.completed_at ? fmtDate(g.completed_at) : ''}</span>`;
  if (g.status === 'paused') return '<span class="pd-due">Paused</span>';
  if (!g.target_date) return '<span class="pd-due">No target date</span>';
  const n = daysTo(g.target_date);
  return n < 0 ? `<span class="pd-due late">${-n} day${n === -1 ? '' : 's'} late · ${fmtDate(g.target_date)}</span>`
    : `<span class="pd-due${n <= 14 ? ' soon' : ''}">${n === 0 ? 'Due today' : `${n} day${n === 1 ? '' : 's'} left`} · ${fmtDate(g.target_date)}</span>`;
}
const health = (g) => {
  if (g.status !== 'active' || !g.target_date) return null;
  const start = D(g.created_at.slice(0, 10)), end = D(g.target_date), now = new Date();
  const expected = end <= start ? 100 : Math.max(0, Math.min(100, ((now - start) / (end - start)) * 100));
  return { expected, behind: g.progress + 15 < expected };
};

export async function render(el) {
  const me = state.profile, boss = can('staff.manage');
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  let who = qs.get('u') || (boss ? 'all' : me.id), filter = 'active', openG = qs.get('g');
  const people = state.staff.filter((s) => s.active && s.role !== 'client');

  async function draw() {
    let q = db.from('pd_goals').select('*').order('status').order('target_date', { ascending: true, nullsFirst: false });
    if (who !== 'all') q = q.eq('user_id', who);
    const { data, error } = await q;
    if (error) { el.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
    const all = data || [];
    if (openG && !all.some((g) => g.id === openG)) { const g = (await db.from('pd_goals').select('user_id').eq('id', openG).maybeSingle()).data; if (g && g.user_id !== who) { who = g.user_id; return draw(); } }
    const list = all.filter((g) => filter === 'all' || g.status === filter || (filter === 'active' && g.status === 'paused'));
    const active = all.filter((g) => g.status === 'active'), year = new Date().getFullYear();
    const avg = active.length ? Math.round(active.reduce((n, g) => n + g.progress, 0) / active.length) : null;
    const doneYr = all.filter((g) => g.status === 'done' && g.completed_at && new Date(g.completed_at).getFullYear() === year).length;
    const soon = active.filter((g) => g.target_date && daysTo(g.target_date) <= 30).length, late = active.filter((g) => g.target_date && daysTo(g.target_date) < 0).length;
    const mine = who === me.id;

    el.innerHTML = `${CSS}
      <div class="pd-hero"><div><div class="pd-k">PERSONAL DEVELOPMENT PLAN</div><h2>${who === 'all' ? 'Team development' : mine ? 'My development' : esc(nameOf(who))}</h2>
        <p>${mine ? 'Choose what you want to get better at, break it into small steps, and tick them off. Simple and visible: the office sees your progress and can support you.' : who === 'all' ? 'Everyone’s development goals and progress, live.' : 'Their development goals and progress. Leave a note to encourage or guide them.'}</p></div>
        <div class="pd-hero-a">${who === 'all' ? '' : `<button class="btn btn-gold" id="new">${icon('plus')} New development goal</button>`}<button class="btn" id="pdf">${icon('file')} PDF</button><button class="btn" id="xl">${icon('file')} Excel</button></div></div>
      ${boss ? `<div class="pd-people"><button data-u="all" class="${who === 'all' ? 'on' : ''}">${icon('users')} Everyone</button>${people.map((p) => `<button data-u="${p.id}" class="${who === p.id ? 'on' : ''}">${avatarHtml(p, 'avatar xs')}${esc((p.full_name || p.email).split(' ')[0])}${p.id === me.id ? ' (me)' : ''}</button>`).join('')}</div>` : ''}
      <div class="pd-kpis">
        <div><span>Active goals</span><b>${active.length}</b></div>
        <div><span>Average progress</span><b>${avg == null ? '—' : avg + '%'}</b></div>
        <div><span>Completed in ${year}</span><b>${doneYr}</b></div>
        <div class="${late ? 'warn' : ''}"><span>${late ? 'Past target date' : 'Due in 30 days'}</span><b>${late || soon}</b></div></div>
      ${who === 'all' ? overview(all, people) : ''}
      <div class="toolbar" style="margin:6px 0 12px"><div class="seg" id="f">${[['active', 'In progress'], ['done', 'Completed'], ['all', 'All']].map(([k, l]) => `<button data-k="${k}" class="${filter === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <div class="pd-grid">${list.map(card).join('') || `<div class="card pd-empty"><div class="empty">${icon('trend')}<div><b>${filter === 'done' ? 'Nothing completed yet' : 'No development goals yet'}</b><br>${mine ? 'Click “New development goal” to add your first one. Pick an idea or write your own.' : ''}</div></div></div>`}</div>`;

    el.querySelectorAll('[data-u]').forEach((b) => (b.onclick = () => { who = b.dataset.u; draw(); }));
    el.querySelector('#f').onclick = (e) => { const k = e.target.closest('[data-k]')?.dataset.k; if (k) { filter = k; draw(); } };
    el.querySelector('#new')?.addEventListener('click', () => edit({ user_id: who }, draw));
    el.querySelector('#xl').onclick = (e) => exportXlsx(e.currentTarget, all);
    el.querySelector('#pdf').onclick = (e) => exportPdf(e.currentTarget, all);
    el.querySelectorAll('.pd-card').forEach((c) => {
      const g = all.find((x) => x.id === c.dataset.id), canEdit = g.user_id === me.id || boss;
      c.querySelectorAll('[data-step]').forEach((cb) => (cb.onchange = async () => {
        if (!canEdit) { cb.checked = !cb.checked; return; }
        const steps = g.steps.map((s, i) => (i === +cb.dataset.step ? { ...s, done: cb.checked, done_at: cb.checked ? new Date().toISOString() : null } : s));
        const { error: e } = await db.from('pd_goals').update({ steps }).eq('id', g.id); if (e) return fail(e);
        if (steps.length && steps.every((s) => s.done) && g.status === 'active') {
          if (await confirmBox('All steps done 🎉', `You finished every step of “${g.title}”. Mark this goal as completed?`, 'Mark completed')) return finish(g, draw);
        }
        draw();
      }));
      c.querySelector('[data-edit]')?.addEventListener('click', () => edit(g, draw));
      c.querySelector('[data-done]')?.addEventListener('click', () => finish(g, draw));
      c.querySelector('[data-pause]')?.addEventListener('click', async () => { const { error: e } = await db.from('pd_goals').update({ status: g.status === 'paused' ? 'active' : 'paused' }).eq('id', g.id); if (e) return fail(e); draw(); });
      c.querySelector('[data-reopen]')?.addEventListener('click', async () => { const { error: e } = await db.from('pd_goals').update({ status: 'active' }).eq('id', g.id); if (e) return fail(e); draw(); });
      c.querySelector('[data-del]')?.addEventListener('click', async () => { if (!(await confirmBox('Delete goal', `Delete “${g.title}”?`, 'Delete', true))) return; const { error: e } = await db.from('pd_goals').delete().eq('id', g.id); if (e) return fail(e); toast('Deleted'); draw(); });
      c.querySelector('[data-note]')?.addEventListener('click', () => note(g, draw));
    });
    if (openG) { const c = el.querySelector(`.pd-card[data-id="${openG}"]`); openG = null; if (c) { c.scrollIntoView({ behavior: 'smooth', block: 'center' }); c.classList.add('flash'); } }
  }

  function overview(all, ppl) {
    const rows = ppl.map((p) => { const l = all.filter((g) => g.user_id === p.id), a = l.filter((g) => g.status === 'active');
      return { p, n: a.length, avg: a.length ? Math.round(a.reduce((s, g) => s + g.progress, 0) / a.length) : null, done: l.filter((g) => g.status === 'done').length,
        late: a.filter((g) => g.target_date && daysTo(g.target_date) < 0).length, last: l.reduce((m, g) => (g.updated_at > m ? g.updated_at : m), '') }; });
    return `<div class="card" style="margin-bottom:14px"><div class="card-h"><h3>${icon('users')} Team overview</h3><small class="dk-muted">Click a name to open their plan</small></div><div class="table-wrap"><table class="t"><thead><tr><th>Person</th><th>In progress</th><th>Average progress</th><th>Completed</th><th>Late</th><th>Last update</th></tr></thead><tbody>
      ${rows.map((r) => `<tr class="pd-row" data-u="${r.p.id}" style="cursor:pointer"><td><b>${esc(r.p.full_name || r.p.email)}</b><br><small class="dk-muted">${esc(r.p.job_title || '')}</small></td><td>${r.n || '<span class="dk-muted">none yet</span>'}</td>
        <td style="min-width:160px">${r.avg == null ? '—' : `<div class="pd-bar"><i style="width:${r.avg}%"></i></div><small>${r.avg}%</small>`}</td><td>${r.done}</td><td>${r.late ? `<span class="badge b-red">${r.late}</span>` : '—'}</td><td>${r.last ? timeAgo(r.last) : '—'}</td></tr>`).join('')}</tbody></table></div></div>`;
  }

  function card(g) {
    const [al, ae, ac] = AREAS[g.area] || AREAS.other, h = health(g), canEdit = g.user_id === me.id || boss;
    const steps = Array.isArray(g.steps) ? g.steps : [];
    return `<div class="card pd-card ${g.status}" data-id="${g.id}" style="--ac:${ac}">
      <div class="pd-top"><span class="pd-area">${ae} ${al}</span>${who === 'all' ? `<span class="pd-who">${esc(nameOf(g.user_id))}</span>` : ''}${due(g)}</div>
      <h3 class="pd-t">${esc(g.title)}</h3>
      ${g.why ? `<p class="pd-why">${esc(g.why)}</p>` : ''}
      <div class="pd-prog"><div class="pd-bar big"><i style="width:${g.progress}%"></i>${h ? `<em style="left:${h.expected}%" title="Where it should be today"></em>` : ''}</div><b>${g.progress}%</b></div>
      ${h?.behind ? '<div class="pd-warn">A little behind the target date. Need help? Add it under “Support I need”.</div>' : ''}
      ${steps.length ? `<ul class="pd-steps">${steps.map((s, i) => `<li class="${s.done ? 'd' : ''}"><label><input type="checkbox" data-step="${i}" ${s.done ? 'checked' : ''} ${canEdit && g.status !== 'done' ? '' : 'disabled'}><span>${esc(s.t)}</span></label>${s.done && s.done_at ? `<small>${fmtDate(s.done_at, { month: 'short', day: 'numeric' })}</small>` : ''}</li>`).join('')}</ul>` : ''}
      ${g.support ? `<div class="pd-sup"><b>Support I need</b>${esc(g.support)}</div>` : ''}
      ${g.evidence_url ? `<div class="pd-sup ok"><b>Proof / certificate</b><a href="${esc(g.evidence_url)}" target="_blank" rel="noopener">${esc(g.evidence_url.replace(/^https?:\/\//, '').slice(0, 60))}</a></div>` : ''}
      ${g.manager_note ? `<div class="pd-note"><b>${icon('chat')} Note from the office</b>${esc(g.manager_note)}<small>${g.manager_note_at ? timeAgo(g.manager_note_at) : ''}</small></div>` : ''}
      <div class="pd-act">${canEdit ? `${g.status === 'done' ? '<button class="btn btn-sm" data-reopen>Reopen</button>' : `<button class="btn btn-sm btn-gold" data-done>${icon('check')} Completed</button><button class="btn btn-sm" data-pause>${g.status === 'paused' ? 'Resume' : 'Pause'}</button>`}<button class="btn btn-sm" data-edit>${icon('edit')} Edit</button>` : ''}
        ${boss ? `<button class="btn btn-sm" data-note>${icon('chat')} ${g.manager_note ? 'Edit note' : 'Add a note'}</button>` : ''}<span class="grow"></span>${canEdit ? `<button class="btn btn-sm btn-ghost" data-del title="Delete">${icon('trash')}</button>` : ''}</div></div>`;
  }

  function edit(g0, after) {
    const isNew = !g0.id, g = { area: 'skill', steps: [], ...g0 }, owner = state.staff.find((s) => s.id === (g.user_id || me.id)) || me;
    let steps = (g.steps || []).map((s) => ({ ...s }));
    if (!steps.length) steps = [{ t: '', done: false }, { t: '', done: false }, { t: '', done: false }];
    const ideas = [...(IDEAS[owner.role] || []), ...COMMON];
    modal({
      title: isNew ? 'New development goal' : 'Edit development goal',
      body: `${isNew ? `<div class="pd-ideas"><small>Ideas for ${esc(owner.role === 'marketing' ? 'marketing' : (owner.job_title || 'your role'))}: click one or write your own</small><div>${ideas.map(([t, a]) => `<button type="button" data-idea="${esc(t)}" data-a="${a}">${AREAS[a][1]} ${esc(t)}</button>`).join('')}</div></div>` : ''}
        <div class="field"><label>What do you want to develop?</label><input class="input" id="t" maxlength="200" value="${esc(g.title || '')}" placeholder="e.g. Advanced video editing"></div>
        <div class="field"><label>Type</label><div class="pd-chips" id="ar">${Object.entries(AREAS).map(([k, [l, e]]) => `<button type="button" data-k="${k}" class="${g.area === k ? 'on' : ''}">${e} ${l}</button>`).join('')}</div></div>
        <div class="field"><label>Why it matters <small class="dk-muted">(optional) how it helps you and the team</small></label><textarea class="input" id="w" rows="2">${esc(g.why || '')}</textarea></div>
        <div class="field"><label>Steps <small class="dk-muted">small actions you can tick off: progress follows them</small></label><div id="st"></div><button type="button" class="btn btn-sm" id="addS">${icon('plus')} Add step</button></div>
        <div class="row-2"><div class="field"><label>Target date</label><input class="input" type="date" id="d" value="${esc(g.target_date || '')}"></div>
          <div class="field"><label>Proof / certificate link <small class="dk-muted">(when done)</small></label><input class="input" id="ev" value="${esc(g.evidence_url || '')}" placeholder="https://"></div></div>
        <div class="field"><label>Support I need <small class="dk-muted">(optional) time, a course fee, training, a mentor…</small></label><input class="input" id="sp" value="${esc(g.support || '')}"></div>`,
      onOpen: (m) => {
        const drawS = () => { m.querySelector('#st').innerHTML = steps.map((s, i) => `<div class="pd-srow"><span>${i + 1}</span><input class="input" data-i="${i}" value="${esc(s.t || '')}" maxlength="200" placeholder="${['e.g. Watch the beginner course', 'e.g. Practise on 3 videos', 'e.g. Show the result to the team'][i] || 'Next step'}"><button type="button" class="btn btn-sm btn-ghost" data-rm="${i}">${icon('x')}</button></div>`).join(''); };
        drawS();
        m.querySelector('#st').addEventListener('input', (e) => { if (e.target.dataset.i != null) steps[+e.target.dataset.i].t = e.target.value; });
        m.querySelector('#st').addEventListener('click', (e) => { const b = e.target.closest('[data-rm]'); if (b) { steps.splice(+b.dataset.rm, 1); drawS(); } });
        m.querySelector('#addS').onclick = () => { steps.push({ t: '', done: false }); drawS(); m.querySelector('#st .pd-srow:last-child input').focus(); };
        m.querySelector('#ar').onclick = (e) => { const b = e.target.closest('[data-k]'); if (!b) return; g.area = b.dataset.k; m.querySelectorAll('#ar button').forEach((x) => x.classList.toggle('on', x === b)); };
        m.querySelectorAll('[data-idea]').forEach((b) => (b.onclick = () => { m.querySelector('#t').value = b.dataset.idea; g.area = b.dataset.a; m.querySelectorAll('#ar button').forEach((x) => x.classList.toggle('on', x.dataset.k === g.area)); }));
      },
      actions: [{ label: 'Cancel' }, { label: isNew ? 'Add goal' : 'Save', cls: 'btn-gold', onClick: async (m) => {
        const title = m.querySelector('#t').value.trim(); if (title.length < 2) throw new Error('Write what you want to develop.');
        const ev = m.querySelector('#ev').value.trim(); if (ev && !/^https?:\/\//i.test(ev)) throw new Error('The proof link must start with https://');
        const row = { title, area: g.area, why: m.querySelector('#w').value.trim() || null, steps: steps.filter((s) => String(s.t || '').trim()).map((s) => ({ t: s.t.trim(), done: !!s.done, done_at: s.done_at || null })),
          target_date: m.querySelector('#d').value || null, evidence_url: ev || null, support: m.querySelector('#sp').value.trim() || null };
        const { error } = isNew ? await db.from('pd_goals').insert({ ...row, user_id: g.user_id && g.user_id !== 'all' ? g.user_id : me.id }) : await db.from('pd_goals').update(row).eq('id', g.id);
        if (error) throw error;
        toast(isNew ? 'Development goal added' : 'Saved'); after();
      } }],
    });
  }

  function finish(g, after) {
    modal({ title: `Completed: ${g.title} 🎉`, body: `<p>Well done! Add a link to your certificate or proof if you have one (optional).</p><div class="field"><label>Proof / certificate link</label><input class="input" id="ev" value="${esc(g.evidence_url || '')}" placeholder="https://"></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Mark completed', cls: 'btn-gold', onClick: async (m) => {
        const ev = m.querySelector('#ev').value.trim(); if (ev && !/^https?:\/\//i.test(ev)) throw new Error('The link must start with https://');
        const { error } = await db.from('pd_goals').update({ status: 'done', evidence_url: ev || null, steps: (g.steps || []).map((s) => ({ ...s, done: true, done_at: s.done_at || new Date().toISOString() })) }).eq('id', g.id);
        if (error) throw error; toast('Completed. Great work!'); after();
      } }] });
  }

  function note(g, after) {
    modal({ title: `Note for ${nameOf(g.user_id)}`, body: `<p class="dk-muted">On “${esc(g.title)}”. They get a notification.</p><textarea class="input" id="n" rows="4" placeholder="e.g. Great progress! The office will pay for the course.">${esc(g.manager_note || '')}</textarea>`,
      actions: [{ label: 'Cancel' }, { label: 'Save note', cls: 'btn-gold', onClick: async (m) => {
        const { error } = await db.from('pd_goals').update({ manager_note: m.querySelector('#n').value.trim() || null }).eq('id', g.id); if (error) throw error; toast('Note saved'); after();
      } }] });
  }

  const label = () => (who === 'all' ? 'Team' : nameOf(who));
  async function exportXlsx(btn, all) {
    btn.disabled = true;
    try {
      const { downloadXlsx } = await import('../fin.js');
      await downloadXlsx(`Development plan - ${label()} - ${new Date().toLocaleDateString('en-CA')}.xlsx`, [
        ['Goals', [['Person', 'Goal', 'Type', 'Status', 'Progress %', 'Steps done', 'Steps', 'Target date', 'Completed', 'Why', 'Support needed', 'Proof', 'Office note', 'Last update'],
          ...all.map((g) => [nameOf(g.user_id), g.title, AREAS[g.area]?.[0] || g.area, { active: 'In progress', paused: 'Paused', done: 'Completed' }[g.status], g.progress, (g.steps || []).filter((s) => s.done).length, (g.steps || []).length,
            g.target_date || '', g.completed_at ? g.completed_at.slice(0, 10) : '', g.why || '', g.support || '', g.evidence_url || '', g.manager_note || '', g.updated_at.slice(0, 10)])], [22, 34, 16, 12, 10, 10, 8, 12, 12, 34, 26, 30, 30, 12]],
        ['Steps', [['Person', 'Goal', 'Step', 'Done', 'Done on'], ...all.flatMap((g) => (g.steps || []).map((s) => [nameOf(g.user_id), g.title, s.t, s.done ? 'Yes' : 'No', s.done_at ? s.done_at.slice(0, 10) : '']))], [22, 34, 44, 8, 12]],
      ]);
    } catch (e) { fail(e); }
    btn.disabled = false;
  }
  async function exportPdf(btn, all) {
    const old = btn.innerHTML; btn.disabled = true; btn.innerHTML = 'Preparing…';
    try {
      const { pdfReport } = await import('../report-pdf.js');
      const a = all.filter((g) => g.status === 'active'), by = {};
      for (const g of all) (by[g.user_id] = by[g.user_id] || []).push(g);
      const blocks = [{ type: 'kpis', items: [['Active goals', String(a.length)], ['Average progress', a.length ? Math.round(a.reduce((n, g) => n + g.progress, 0) / a.length) + '%' : '—'],
        ['Completed', String(all.filter((g) => g.status === 'done').length)], ['Past target date', String(a.filter((g) => g.target_date && daysTo(g.target_date) < 0).length)]] }];
      for (const [u, l] of Object.entries(by)) {
        blocks.push({ type: 'heading', text: nameOf(u), sub: `${l.length} development goal${l.length > 1 ? 's' : ''}` });
        blocks.push({ type: 'progress', items: l.map((g) => ({ label: `${AREAS[g.area]?.[0] || ''}: ${g.title}`, pct: g.progress / 100, expected: health(g) ? health(g).expected / 100 : null,
          value: `${g.progress}% · ${(g.steps || []).filter((s) => s.done).length}/${(g.steps || []).length} steps`, status: g.status === 'done' ? 'Completed' : g.status === 'paused' ? 'Paused' : g.target_date ? `Target ${g.target_date}` : 'In progress',
          color: g.status === 'done' ? '#12B76A' : health(g)?.behind ? '#F79009' : '#0B2A5C' })) });
      }
      blocks.push({ type: 'table', head: ['Person', 'Goal', 'Step', 'Done'], fontSize: 7.6, body: all.flatMap((g) => (g.steps || []).map((s) => [nameOf(g.user_id), g.title, s.t, s.done ? `Yes${s.done_at ? ' · ' + s.done_at.slice(0, 10) : ''}` : 'No'])) });
      await pdfReport({ title: 'Personal Development Plan', subtitle: `${label()} · ${new Date().toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' })}`, file: `Development plan - ${label()}.pdf`, by: me.full_name || me.email, blocks });
    } catch (e) { fail(e); }
    btn.disabled = false; btn.innerHTML = old;
  }

  draw();
}

const CSS = `<style>
.pd-hero{display:flex;gap:16px;align-items:flex-end;flex-wrap:wrap;background:linear-gradient(135deg,#0B2A5C,#163C7A);color:#fff;border-radius:18px;padding:20px 22px;margin-bottom:14px;border-bottom:4px solid #D6A23A}
.pd-hero>div:first-child{flex:1;min-width:260px}.pd-hero h2{margin:2px 0 4px;font-family:Georgia,serif;font-size:26px;color:#fff}.pd-hero p{margin:0;color:#D5DEEE;font-size:13.5px;max-width:640px}
.pd-k{font-size:11px;letter-spacing:.2em;font-weight:700;color:#F2C462}.pd-hero-a{display:flex;gap:8px;flex-wrap:wrap}
.pd-people{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}.pd-people button{display:flex;gap:6px;align-items:center;border:1px solid #E3DCCD;background:#fff;border-radius:999px;padding:5px 12px;font-size:13px;cursor:pointer;color:#344054}
.pd-people button.on{background:#0B2A5C;color:#fff;border-color:#0B2A5C}.pd-people svg{width:15px;height:15px}.pd-people .avatar.xs{width:20px;height:20px;font-size:9px;min-width:20px}.pd-people .avatar.xs img{width:20px;height:20px}
.pd-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:14px}.pd-kpis div{background:#fff;border:1px solid #ECE4D2;border-radius:14px;padding:12px 14px}
.pd-kpis span{display:block;font-size:11.5px;color:#667085;font-weight:600}.pd-kpis b{font-size:24px;color:#0B2A5C;font-family:Georgia,serif}.pd-kpis .warn b{color:#B42318}
@media(max-width:760px){.pd-kpis{grid-template-columns:1fr 1fr}}
.pd-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:14px}.pd-empty{grid-column:1/-1}
.pd-card{padding:16px 18px;border-top:4px solid var(--ac);display:flex;flex-direction:column;gap:8px;transition:box-shadow .3s}.pd-card.flash{box-shadow:0 0 0 3px #F2C462}
.pd-card.paused{opacity:.75}.pd-card.done{background:linear-gradient(180deg,#F4FBF6,#fff)}
.pd-top{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.pd-area{font-size:11.5px;font-weight:700;color:var(--ac);background:#F6F7FB;border-radius:999px;padding:3px 10px}
.pd-who{font-size:11.5px;font-weight:700;color:#344054;background:#FFF4DA;border-radius:999px;padding:3px 10px}
.pd-due{margin-left:auto;font-size:11.5px;color:#667085;font-weight:600}.pd-due.soon{color:#B54708}.pd-due.late{color:#B42318}.pd-due.ok{color:#067647}
.pd-t{margin:0;font-size:17px;color:#0B2A5C;line-height:1.3}.pd-why{margin:0;color:#475467;font-size:13px}
.pd-prog{display:flex;gap:10px;align-items:center}.pd-prog b{font-size:15px;color:#0B2A5C;min-width:42px;text-align:right}
.pd-bar{position:relative;flex:1;height:8px;border-radius:99px;background:#EEF1F6;overflow:visible}.pd-bar.big{height:11px}
.pd-bar i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#D6A23A,#F2C462)}.pd-card.done .pd-bar i{background:linear-gradient(90deg,#12B76A,#6CE9A6)}
.pd-bar em{position:absolute;top:-3px;bottom:-3px;width:2px;background:#0B2A5C;opacity:.55;border-radius:2px}
.pd-warn{font-size:12px;color:#B54708;background:#FFF6E5;border-radius:8px;padding:6px 10px}
.pd-steps{list-style:none;margin:2px 0 0;padding:0;display:flex;flex-direction:column;gap:4px}.pd-steps li{display:flex;align-items:center;gap:8px;padding:5px 8px;border-radius:8px;background:#FAFAF7}
.pd-steps label{display:flex;gap:8px;align-items:center;flex:1;cursor:pointer;font-size:13.5px}.pd-steps input{width:17px;height:17px;accent-color:#0B2A5C}
.pd-steps li.d span{text-decoration:line-through;color:#98A2B3}.pd-steps small{color:#98A2B3;font-size:11px}
.pd-sup,.pd-note{font-size:12.5px;border-radius:10px;padding:8px 11px;background:#F6F8FC;display:flex;flex-direction:column;gap:2px;color:#344054}.pd-sup b,.pd-note b{font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:#0B2A5C;display:flex;gap:5px;align-items:center}
.pd-sup.ok{background:#ECFDF3}.pd-note{background:#FFF8E8;border:1px solid #F3DFAE}.pd-note svg{width:13px;height:13px}.pd-note small{color:#98A2B3;font-size:11px}
.pd-act{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:4px;border-top:1px solid #F0EADC;padding-top:10px}.pd-act .grow{flex:1}
.pd-ideas{background:#FFFBEF;border:1px dashed #E2C374;border-radius:12px;padding:10px 12px;margin-bottom:12px}.pd-ideas small{color:#7A5B12;font-weight:600}
.pd-ideas div{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}.pd-ideas button,.pd-chips button{border:1px solid #E3DCCD;background:#fff;border-radius:999px;padding:5px 11px;font-size:12.5px;cursor:pointer;color:#344054}
.pd-ideas button:hover{background:#FFF1CC}.pd-chips{display:flex;flex-wrap:wrap;gap:6px}.pd-chips button.on{background:#0B2A5C;color:#fff;border-color:#0B2A5C}
.pd-srow{display:flex;gap:8px;align-items:center;margin-bottom:6px}.pd-srow span{width:22px;height:22px;border-radius:11px;background:#0B2A5C;color:#fff;font-size:12px;display:grid;place-items:center;flex:none}
</style>`;
