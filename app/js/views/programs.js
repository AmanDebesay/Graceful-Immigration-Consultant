// Program library: every IRCC program with its eligibility questions, documents, notes and fees, used by the Program check on a case.
// Each program follows its official IRCC pages: they are read every night, a change is shown here, on the cases and to the owner.
// The RCIC can edit any list; the owner can have the agent compare a list with the pages and approve each correction.
import { db, state, can, esc, icon, fmtDate, toast, fail, modal, callFn } from '../core.js';
import { CSS } from '../case-ui.js';
import { P_STATUS, PC_CSS, sourceRows, srcChanged, statusChip, wireSources } from '../program-check.js';

const get = async (q) => { const { data, error } = await q; if (error) throw error; return data; };
export async function render(el, [id], { setTitle }) { return id ? one(el, id, setTitle) : list(el); }

async function list(el) {
  const owner = state.profile.role === 'owner';
  const [ps, src, use] = await Promise.all([get(db.from('ircc_programs').select('id, grp, name, status, sources, check_at, sort').eq('active', true).neq('id', '_shared').order('sort')),
    get(db.from('ircc_sources').select('key, title, checked_at, changed_at, reviewed_at, error')), can('crm.view') ? get(db.from('cases').select('program').not('program', 'is', null)) : []]);
  const by = Object.fromEntries(src.map((s) => [s.key, s])), ch = src.filter(srcChanged), bad = src.filter((s) => s.error), last = src.map((s) => s.checked_at).filter(Boolean).sort().pop();
  el.innerHTML = `<style>${CSS}${PC_CSS}</style><div class="cv"><div class="toolbar"><input class="input" id="q" type="search" placeholder="Search programs" style="max-width:320px" aria-label="Search programs"><div class="grow"></div>
      ${can('cases.approve') ? `<button class="btn" id="mt">${icon('dollar')} Money tables</button>` : ''}${owner ? `<button class="btn btn-gold" id="rd">${icon('globe')} Read the IRCC pages now</button>` : ''}</div>
    <div class="card" style="margin-bottom:18px"><div class="card-b"><b>${src.length} official IRCC pages are read every night.</b> <span class="dk-muted">${last ? `Last read ${fmtDate(last)}.` : 'First reading tonight.'} ${ch.length ? `${ch.length} changed and wait${ch.length > 1 ? '' : 's'} for the RCIC to compare.` : 'No changes waiting.'}${bad.length ? ` ${bad.length} could not be read.` : ''}</span></div></div>
    <div id="ls"></div></div>`;
  const draw = () => { const q = el.querySelector('#q').value.toLowerCase(), hit = ps.filter((p) => `${p.name} ${p.grp} ${P_STATUS[p.status][0]}`.toLowerCase().includes(q));
    el.querySelector('#ls').innerHTML = [...new Set(hit.map((p) => p.grp))].map((g) => `<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>${esc(g)}</h3></div><div class="table-wrap"><table class="t"><tbody>${hit.filter((p) => p.grp === g).map((p) => { const s = p.sources.map((k) => by[k]).filter(Boolean), c = s.filter(srcChanged).length, n = use.filter((u) => u.program === p.id).length;
      return `<tr class="click" data-id="${p.id}"><td><b>${esc(p.name)}</b></td><td>${statusChip(p.status)}</td><td>${c ? `<span class="cv-chip hi">${c} IRCC page${c > 1 ? 's' : ''} changed</span>` : s.some((y) => y.error) ? '<span class="cv-chip wait">A page could not be read</span>' : '<span class="cv-chip ok">No change waiting</span>'}</td><td>${n ? `${n} case${n > 1 ? 's' : ''}` : ''}</td></tr>`; }).join('')}</tbody></table></div></div>`).join('') || '<div class="empty">No program matches.</div>';
    el.querySelectorAll('tr[data-id]').forEach((t) => (t.onclick = () => (location.hash = `#/programs/${t.dataset.id}`))); };
  el.querySelector('#q').oninput = draw; draw();
  el.querySelector('#mt')?.addEventListener('click', () => moneyTables(() => list(el).catch(fail)).catch(fail));
  el.querySelector('#rd')?.addEventListener('click', async (e) => { const b = e.currentTarget, t0 = new Date().toISOString(); b.disabled = true; b.textContent = 'Reading the pages…';
    try { await callFn('agent', { action: 'sources' }); await wait(el, async () => (await get(db.from('ircc_sources').select('key').gt('checked_at', t0).limit(1))).length, 120); toast('Pages read'); } catch (er) { fail(er); }
    if (el.isConnected && el.contains(b)) list(el).catch(fail); });
}
/** Asks every 4 seconds until ready() is true, the page is left, or the time is up. */
async function wait(el, ready, max) { const mark = el.firstElementChild; for (let s = 0; s < max; s += 4) { await new Promise((r) => setTimeout(r, 4000)); if (!mark.isConnected) return; if (await ready()) return; } throw new Error('This is taking longer than usual. Look again in a few minutes.'); }

async function one(el, id, setTitle) {
  const p = await get(db.from('ircc_programs').select('*').eq('id', id).neq('id', '_shared').maybeSingle());
  if (!p) { el.innerHTML = '<div class="alert err">Program not found.</div>'; return; }
  setTitle?.(p.name);
  const src = (await get(db.from('ircc_sources').select('key, title, url, as_of, checked_at, changed_at, change_note, error, reviewed_at, reviewed_by').in('key', p.sources))).sort((a, b) => p.sources.indexOf(a.key) - p.sources.indexOf(b.key));
  const rcic = can('cases.approve'), owner = state.profile.role === 'owner', c = p.content, ul = (l) => `<ul style="margin:6px 0;padding-left:20px;line-height:1.65">${l.map((t) => `<li>${esc(typeof t === 'string' ? t : t.t)}${t.f?.some((f) => !t.t.includes(f.replace(/^(IMM|CIT)/, '$1 '))) ? ` <small class="dk-muted">${t.f.map((f) => f.replace(/^(IMM|CIT)/, '$1 ')).join(', ')}</small>` : ''}</li>`).join('')}</ul>`;
  const wt = owner ? (await db.from('agent_proposals').select('id', { count: 'exact', head: true }).eq('status', 'pending').eq('kind', 'program_update').eq('payload->>program', id)).count || 0 : 0;
  const card = (t, h, r = '') => `<div class="card" style="margin-bottom:18px"><div class="card-h"><h3>${t}</h3>${r}</div><div class="card-b" style="padding-top:2px">${h}</div></div>`;
  el.innerHTML = `<style>${CSS}${PC_CSS}</style><div class="cv"><div class="toolbar"><a class="btn btn-sm" href="#/programs">${icon('arrowL')} All programs</a><div class="grow"></div>
      ${owner ? `<button class="btn" id="cmp" title="The agent compares this list with IRCC's own pages. No client information is used.">${icon('sparkle')} Compare with IRCC now</button>` : ''}${rcic ? `<button class="btn btn-gold" id="ed">${icon('pen')} Edit this list</button>` : ''}</div>
    ${wt ? `<div class="alert info">${wt} correction${wt > 1 ? 's' : ''} to this list wait${wt > 1 ? '' : 's'} for your approval. <a href="#/agent"><b>Open AI Agent</b></a></div>` : ''}
    <div class="card" style="margin-bottom:18px"><div class="card-b"><div class="pc-top"><h3>${esc(p.name)} ${statusChip(p.status)}</h3></div>${p.check_at ? `<p style="margin:8px 0 0;font-size:13.5px"><b>Last comparison with IRCC (${fmtDate(p.check_at)}):</b> ${esc(p.check_note || '')}</p>` : ''}</div></div>
    <div class="cv-grid" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,430px),1fr))"><div>${card('Who can apply', ul(c.elig))}${c.notes?.length ? card('Good to know', ul(c.notes)) : ''}${c.fees?.length ? card('Government fees', ul(c.fees)) : ''}</div>
      <div>${card('Documents and forms', ul(c.docs))}${card('Official IRCC pages', sourceRows(src, rcic))}</div></div></div>`;
  wireSources(el, () => one(el, id, setTitle).catch(fail));
  el.querySelector('#ed')?.addEventListener('click', () => editProgram(p, () => one(el, id, setTitle).catch(fail)));
  el.querySelector('#cmp')?.addEventListener('click', async (e) => { const b = e.currentTarget, was = p.check_at || ''; b.disabled = true; b.textContent = 'Comparing with IRCC… about 2 minutes';
    try { await callFn('agent', { action: 'check_program', program: id }); await wait(el, async () => ((await get(db.from('ircc_programs').select('check_at').eq('id', id).single())).check_at || '') > was, 300); toast('Compared'); } catch (er) { fail(er); }
    if (el.contains(b)) one(el, id, setTitle).catch(fail); });
}

const lines = (s) => s.split('\n').map((x) => x.trim()).filter(Boolean);
function editProgram(p, done) {
  const c = structuredClone(p.content), PART = [['elig', 'Who can apply'], ['docs', 'Documents and forms'], ['notes', 'Good to know'], ['fees', 'Government fees']], flat = (k) => k === 'notes' || k === 'fees';
  const row = (k, i) => { const o = flat(k) ? { t: i } : i; return `<div class="pe-r" data-id="${esc(o.id || '')}" style="margin-bottom:8px"><div class="row" style="flex-wrap:nowrap;gap:6px"><input class="input pe-t" value="${esc(o.t || '')}" maxlength="500" aria-label="Item"><button type="button" class="btn btn-ghost btn-sm" data-del aria-label="Remove">${icon('trash')}</button></div>
    ${flat(k) ? '' : `<details class="pc-how"><summary>What to provide, what to avoid${k === 'docs' ? ', form' : ''}</summary><div><label>What to provide (one per line)</label><textarea class="input pe-w" rows="4">${esc((o.w || []).join('\n'))}</textarea><label>Avoid (one per line)</label><textarea class="input pe-m" rows="2">${esc((o.m || []).join('\n'))}</textarea>
      ${k === 'docs' ? `<label>IRCC forms (codes, e.g. IMM5257)</label><input class="input pe-f" value="${esc((o.f || []).join(', '))}">` : ''}</div></details>`}</div>`; };
  modal({ title: `Edit: ${p.name}`, icon: 'pen', wide: true, sub: 'Changes apply to the Program check of every case. Document lists already made on a case stay as they are.',
    body: `<style>${PC_CSS}</style><div class="row-2"><div class="field"><label>Name</label><input class="input" id="pn" value="${esc(p.name)}" maxlength="200"></div><div class="field"><label>Status</label><select class="input" id="ps">${Object.entries(P_STATUS).map(([k, [l]]) => `<option value="${k}" ${k === p.status ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
      ${PART.map(([k, l]) => `<div class="field"><label>${l}</label><div data-part="${k}">${(c[k] || []).map((i) => row(k, i)).join('')}</div><button type="button" class="btn btn-sm" data-add="${k}">${icon('plus')} Add</button></div>`).join('')}`,
    onOpen: (m) => m.addEventListener('click', (e) => { const d = e.target.closest('[data-del]'), a = e.target.closest('[data-add]'); if (d) d.closest('.pe-r').remove(); if (a) { const h = m.querySelector(`[data-part="${a.dataset.add}"]`); h.insertAdjacentHTML('beforeend', row(a.dataset.add, flat(a.dataset.add) ? '' : {})); h.lastElementChild.querySelector('.pe-t').focus(); } }),
    actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async (m) => {
      for (const [k] of PART) c[k] = [...m.querySelectorAll(`[data-part="${k}"] .pe-r`)].map((r) => { const t = r.querySelector('.pe-t').value.trim(); if (!t) return null; if (flat(k)) return t;
        const o = { ...(c[k].find((x) => x.id === r.dataset.id) || { id: `x${crypto.randomUUID().slice(0, 8)}` }), t }, w = lines(r.querySelector('.pe-w').value), av = lines(r.querySelector('.pe-m').value); if (w.length) o.w = w; else delete o.w; if (av.length) o.m = av; else delete o.m;
        if (k === 'docs') { const f = (r.querySelector('.pe-f').value.toUpperCase().match(/(IMM|CIT)\s?\d{4}[A-Z]*/g) || []).map((y) => y.replace(/\s/g, '')); if (f.length) { if (!o.f) o.s = 'forms'; o.f = f; } else { delete o.f; delete o.s; } } return o; }).filter(Boolean);
      if (!c.elig.length || !c.docs.length) throw new Error('Keep at least one eligibility question and one document.');
      const { data, error } = await db.from('ircc_programs').update({ name: m.querySelector('#pn').value.trim() || p.name, status: m.querySelector('#ps').value, content: c }).eq('id', p.id).eq('updated_at', p.updated_at).select('id');
      if (error) throw error; if (!data.length) throw new Error('Someone else changed this list a moment ago. Close this and open it again.'); toast('List saved'); done();
    } }] });
}

// The amounts IRCC changes every year: super visa income, settlement funds, study living costs
async function moneyTables(done) {
  const p = await get(db.from('ircc_programs').select('content, updated_at').eq('id', '_shared').single()), c = structuredClone(p.content);
  modal({ title: 'Money tables', icon: 'dollar', wide: true, sub: 'Family size 1 to 7, then the amount for each extra person. Copy them from the official page.',
    body: Object.entries(c.money).map(([k, t]) => `<div class="field"><label>${esc(t.t)}</label><div class="row" style="gap:6px;flex-wrap:wrap">${[...t.a, t.x].map((v, i) => `<label style="font-weight:500;font-size:12px">${i < t.a.length ? `${i + 1}` : 'each extra'}<input class="input" type="number" min="0" data-mt="${k}" value="${v}" style="width:104px"></label>`).join('')}</div><textarea class="input" data-mn="${k}" rows="2" style="margin-top:6px" aria-label="Note">${esc(t.n)}</textarea></div>`).join(''),
    actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async (m) => {
      for (const [k, t] of Object.entries(c.money)) { const v = [...m.querySelectorAll(`[data-mt="${k}"]`)].map((i) => Number(i.value)); if (v.some((n) => !(n > 0)) || v.slice(0, -1).some((n, i, a) => i && n <= a[i - 1])) throw new Error(`Check the amounts in “${t.t}”: each must be higher than the one before.`); t.x = v.pop(); t.a = v; t.n = m.querySelector(`[data-mn="${k}"]`).value.trim(); }
      const { data, error } = await db.from('ircc_programs').update({ content: c }).eq('id', '_shared').eq('updated_at', p.updated_at).select('id'); if (error) throw error; if (!data.length) throw new Error('Someone else changed this a moment ago. Open it again.'); toast('Money tables saved'); done();
    } }] });
}
