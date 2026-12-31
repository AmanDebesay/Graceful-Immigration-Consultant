// The guided assessment on a case: the client's pathway assessment, the programs that fit best, and a walk through every requirement
// of a program, one question at a time, ending in a result. Matching is in program-match.js (fixed rules, no AI).
import { db, state, can, esc, icon, fmtDate, fmtDateTime, toast, fail } from './core.js';
import { APP_TYPES } from './crm.js';
import { rankPrograms, review, suggest, FIT } from './program-match.js';

export const PA_CSS = `
.as-steps{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.as-steps>div{border:1px solid var(--line,#E4E7EC);border-radius:12px;padding:14px}.as-steps b{display:flex;gap:8px;align-items:center;color:var(--navy);font-size:14px;margin-bottom:5px}.as-steps b i{font-style:normal;width:24px;height:24px;border-radius:50%;background:var(--navy);color:#fff;display:grid;place-items:center;font-size:12px;flex:none}.as-steps b i.ok{background:#067647}.as-steps p{margin:0 0 10px;font-size:13px;color:#475467;line-height:1.45}
.as-fit{border-bottom:1px solid #F2F4F7;padding:14px 0}.as-fit:last-child{border:0}.as-fit .h{display:flex;gap:9px;align-items:center;flex-wrap:wrap}.as-fit .h b{font-size:15px;color:var(--navy)}.as-fit .h .r{margin-left:auto;display:flex;gap:8px;flex-wrap:wrap}
.as-n{display:flex;gap:16px;flex-wrap:wrap;font-size:13px;color:#475467;margin:6px 0 0}.as-n span{display:inline-flex;gap:5px;align-items:center}.as-n .svg{width:15px;height:15px}.as-y .svg,.as-y{color:#067647}.as-x .svg,.as-x{color:#B42318}.as-q .svg,.as-q{color:#B54708}
.as-fit .bar{display:flex;height:7px;border-radius:99px;overflow:hidden;background:#EAECF0;margin-top:9px;max-width:420px}.as-fit .bar i{display:block;height:100%}
.as-fit details{margin-top:8px;font-size:13px}.as-fit summary{cursor:pointer;color:#1849A9;font-weight:600}.as-req{display:flex;gap:8px;padding:5px 0;line-height:1.45}.as-req .svg{width:16px;height:16px;flex:none;margin-top:1px}.as-req small{display:block;color:#667085}
.as-walk{max-width:760px;margin:0 auto}.as-walk .q{font-size:20px;line-height:1.4;color:var(--navy);font-weight:600;margin:6px 0 16px}.as-walk .big{display:flex;gap:10px;flex-wrap:wrap}.as-walk .big button{flex:1;min-width:130px;border:1.5px solid #D0D5DD;border-radius:12px;background:#fff;font:inherit;font-size:15px;font-weight:600;padding:14px;cursor:pointer;color:#344054}.as-walk .big button:hover{border-color:var(--gold);background:#FFFBF0}
.as-walk .big button.on{background:#067647;border-color:#067647;color:#fff}.as-walk .big button.on.bad{background:#B42318;border-color:#B42318}.as-walk .big button.on.mid{background:#B54708;border-color:#B54708}.as-walk .big button.on.off{background:#667085;border-color:#667085}
.as-sug{display:flex;gap:10px;align-items:center;background:#EFF8FF;border:1px solid #B2DDFF;color:#194185;border-radius:10px;padding:9px 13px;font-size:13.5px;margin:0 0 14px}.as-sug button{margin-left:auto;flex:none}.as-foot{display:flex;gap:10px;margin-top:20px;align-items:center}
.as-res{display:flex;gap:14px;align-items:flex-start;border-radius:12px;padding:16px;margin-bottom:16px}.as-res .svg{width:26px;height:26px;flex:none}.as-res b{font-size:17px;display:block;margin-bottom:3px}.as-res.ok{background:#ECFDF3;color:#054F31}.as-res.no{background:#FEF3F2;color:#7A271A}.as-res.mid{background:#FFFAEB;color:#7A2E0E}
@media (max-width:800px){.as-steps{grid-template-columns:1fr}.as-walk .q{font-size:17px}.as-fit .h .r{margin-left:0}}
`;
const VL = { y: 'Yes', n: 'No', u: 'Not sure' };
const rowsOf = async (q) => { const { data, error } = await q; if (error) throw error; return data || []; };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** The assessment that speaks for this case: linked to it first, else the client's newest one that isn't about another case. */
export async function caseAssessment(c) {
  if (!can('pathway.view')) return null;
  const l = await rowsOf(db.from('pathway_assessments').select('id, number, status, case_id, answers, result, updated_at').eq('contact_id', c.contact_id).order('updated_at', { ascending: false }).limit(20));
  return l.find((a) => a.case_id === c.id) || l.find((a) => !a.case_id) || null;
}
export const allPrograms = () => rowsOf(db.from('ircc_programs').select('*').eq('active', true).neq('id', '_shared').order('sort'));
const answersByProgram = (l) => l.reduce((m, a) => { (m[a.program] ??= {})[a.item] = a; return m; }, {});

const reqList = (f) => f.rows.map((x) => { const [cls, ic] = x.v === 'y' ? ['as-y', 'check'] : x.v === 'n' ? ['as-x', 'x'] : ['as-q', 'alert']; return `<div class="as-req"><span class="${cls}">${icon(ic)}</span><span>${esc(x.i.t)}<small>${x.own ? `Answered on this case: ${VL[x.own] || ''}` : x.s ? `Assessment: ${esc(x.s.why)}` : 'Not asked yet'}</small></span></div>`; }).join('');
export function fitRow(f, buttons = '') {
  const t = f.rows.length || 1, [l, c] = FIT[f.fit], why = f.shut ? `IRCC is not taking new applications (${f.p.status}).` : f.r?.block || (f.no.length ? '' : f.r?.why?.[0] || '');
  return `<div class="as-fit" data-p="${f.p.id}"><div class="h"><b>${esc(f.p.name)}</b><span class="cv-chip ${c}">${l}</span><div class="r">${buttons}</div></div>
    <div class="bar" aria-hidden="true"><i style="width:${(f.met.length / t) * 100}%;background:#16A34A"></i><i style="width:${(f.no.length / t) * 100}%;background:#D92D20"></i></div>
    <div class="as-n"><span class="as-y">${icon('check')} ${f.met.length} met</span>${f.no.length ? `<span class="as-x">${icon('x')} ${f.no.length} not met</span>` : ''}${f.ask.length ? `<span class="as-q">${icon('alert')} ${f.ask.length} to confirm</span>` : ''}</div>
    ${why ? `<div style="font-size:13px;margin-top:5px">${esc(why)}</div>` : ''}${f.no.map((x) => `<div class="as-x" style="font-size:13px;margin-top:5px">Not met: ${esc(x.i.t)}${!x.own && x.s ? ` <span class="dk-muted">(${esc(x.s.why)})</span>` : ''}</div>`).join('')}
    <details><summary>See every requirement</summary>${reqList(f)}${f.r?.risks?.length ? `<p style="margin:8px 0 2px"><b>Risks</b></p>${f.r.risks.map((t) => `<div class="as-req"><span class="as-q">${icon('alert')}</span><span>${esc(t)}</span></div>`).join('')}` : ''}${f.r?.next?.length ? `<p style="margin:8px 0 2px"><b>Next steps</b></p>${f.r.next.map((t) => `<div class="as-req"><span>${icon('route')}</span><span>${esc(t)}</span></div>`).join('')}` : ''}</details></div>`;
}

/** Makes a program the case's program. The case type follows when it isn't set yet. */
export async function useProgram(c, p) {
  const type = (!c.application_type || c.application_type === 'Other') && APP_TYPES.includes(p.app_type) ? { application_type: p.app_type } : {};
  const { data, error } = await db.from('cases').update({ program: p.id, ...type }).eq('id', c.id).select('id'); if (error) throw error; if (!data.length) throw new Error('You can’t change this case.');
  c.program = p.id; toast(`Program: ${p.name}`);
  if (type.application_type) { c.application_type = type.application_type; window.dispatchEvent(new Event('crm-changed')); return true; }
  return false;
}

/** The Assessment part of the program check. x comes from loadCheck. */
export async function assessSection(box, x, { reload, go }) {
  const { c, shared } = x, edit = can('checklists.work'), setP = edit && can('crm.edit'), pa = x.pa;
  box.innerHTML = '<div class="card"><div class="card-b"><div class="empty">Loading…</div></div></div>';
  const [progs, checks] = await Promise.all([allPrograms(), rowsOf(db.from('case_checks').select('program, item, value, note, updated_at').eq('case_id', c.id))]);
  if (!box.isConnected) return;
  const own = answersByProgram(checks), started = !!Object.keys(pa?.answers || {}).filter((k) => k !== 'notes').length;
  const draw = () => {
    const R = rankPrograms(progs, pa, own), cur = R.fits.find((f) => f.p.id === x.p?.id), yes = R.fits.filter((f) => f.fit !== 'no'), no = R.fits.filter((f) => f.fit === 'no' && !(f.r?.tier === 'weak' && !f.r.block && !f.shut && !f.met.length && !Object.keys(own[f.p.id] || {}).length)), old = pa && Date.now() - new Date(pa.updated_at) > 60 * 864e5, better = cur && yes[0] && yes[0].p.id !== cur.p.id && (cur.fit === 'no' || (yes[0].fit === 'best' && cur.fit === 'weak')) ? yes[0] : null;
    const btns = (p) => `${edit ? `<button class="btn btn-sm" data-walk="${p.id}">${icon('checksq')} Go through it</button>` : ''}${p.id === x.p?.id ? '<span class="cv-chip blue">This case</span>' : setP && !x.sent && !['paused', 'closed'].includes(p.status) ? `<button class="btn btn-sm btn-gold" data-use="${p.id}">Use this program</button>` : ''}`;
    const link = pa ? `<a class="btn btn-sm ${started ? '' : 'btn-gold'}" href="#/pathways/${pa.id}">${icon('clipboard')} ${pa.status === 'final' ? 'Open' : started ? 'Open or change answers' : 'Continue'}</a>` : can('pathway.edit') ? `<button class="btn btn-sm btn-gold" id="asNew">${icon('plus')} Start the assessment</button>` : '<span class="dk-muted" style="font-size:13px">The RCIC starts it.</span>';
    box.innerHTML = `<style>${PA_CSS}</style><div class="card"><div class="card-b"><div class="as-steps">
        <div><b><i class="${started ? 'ok' : ''}">1</i> Ask about the person</b><p>${pa ? `${esc(pa.number)} · ${pa.status === 'final' ? 'final' : 'draft'} · ${fmtDate(pa.updated_at)}${old ? '. <span class="as-q">More than 2 months old: ask if anything changed.</span>' : ''}` : 'Status, family, work, language, protection and history: one assessment form.'}</p>${link}</div>
        <div><b><i class="${yes.length ? 'ok' : ''}">2</i> See what fits best</b><p>${yes.length ? `<b style="display:inline">${esc(yes[0].p.name)}</b> comes first${yes.length > 1 ? `, and ${plural(yes.length - 1, 'other option')}` : ''}.` : started ? 'No open program fits these answers yet.' : 'Programs are compared with the answers, requirement by requirement.'}</p></div>
        <div><b><i>3</i> Go through every requirement</b><p>One question at a time, with what to provide and a result at the end.</p>${edit && (x.p || yes[0]) ? `<button class="btn btn-sm" data-walk="${(x.p || yes[0].p).id}">${icon('checksq')} ${x.p ? 'Go through this program' : 'Start with the best fit'}</button>` : ''}</div></div>
        ${better ? `<div class="alert info" style="margin:14px 0 0"><b>${esc(better.p.name)}</b> may suit this client better than ${esc(cur.p.name)}. Compare them below.</div>` : ''}
        ${R.flags.length ? `<div class="alert err" style="margin:14px 0 0"><b>Urgent matters and deadlines in the assessment</b> (counted on ${fmtDate(pa.updated_at)})${R.flags.map((f) => `<br>${esc(f.title || f.t)}: ${esc(f.why)}`).join('')}</div>` : ''}</div></div>
      ${R.fits.length || started ? `<div class="card" style="margin-top:18px"><div class="card-h"><h3>${icon('award')} What fits this person</h3><small class="dk-muted">A suggestion. The RCIC decides</small></div><div class="card-b" style="padding-top:2px">
        ${yes.map((f) => fitRow(f, btns(f.p))).join('') || '<div class="empty" style="padding:16px">No open program fits yet. Answer more of the assessment, or see below what is missing.</div>'}</div></div>` : ''}
      ${no.length ? `<div class="card" style="margin-top:18px"><div class="card-h"><h3>${icon('x')} Does not fit now</h3><small class="dk-muted">What would have to change</small></div><div class="card-b" style="padding-top:2px">${no.map((f) => fitRow(f, btns(f.p))).join('')}</div></div>` : ''}
      ${R.actions.length ? `<div class="card" style="margin-top:18px"><div class="card-h"><h3>${icon('scale')} Other steps to consider</h3></div><div class="card-b" style="padding-top:2px">${R.actions.map((r) => `<div class="as-fit"><div class="h"><b>${esc(r.name)}</b><span class="cv-chip ${r.tier === 'rec' ? 'ok' : r.tier === 'poss' ? 'blue' : 'na'}">${{ rec: 'Recommended', poss: 'Possible' }[r.tier] || 'Less likely'}</span></div><div style="font-size:13px;margin-top:4px">${esc(r.why?.[0] || r.blurb || '')}</div>${(r.risks || []).slice(0, 2).map((t) => `<div class="as-q" style="font-size:13px;margin-top:3px">${esc(t)}</div>`).join('')}</div>`).join('')}</div></div>` : ''}
      ${R.more.length && edit ? `<div class="card" style="margin-top:18px"><div class="card-h"><h3>${icon('info')} Also worth asking about</h3><small class="dk-muted">The assessment does not ask enough to rank these</small></div><div class="card-b"><div class="row" style="gap:8px;flex-wrap:wrap">${R.more.map((p) => `<button class="btn btn-sm" data-walk="${p.id}">${esc(p.name)}</button>`).join('')}</div></div></div>` : ''}
      ${edit ? `<div class="card" style="margin-top:18px"><div class="card-b row" style="gap:10px;flex-wrap:wrap"><label for="asAny" style="font-weight:600;font-size:14px">Go through any other program</label><select class="input" id="asAny" style="max-width:420px"><option value="">Choose…</option>${[...new Set(progs.map((p) => p.grp))].map((g) => `<optgroup label="${esc(g)}">${progs.filter((p) => p.grp === g).map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</optgroup>`).join('')}</select></div></div>` : ''}`;
    box.querySelector('#asNew')?.addEventListener('click', () => import('./views/pathways.js').then((m) => m.startPathway({ contactId: c.contact_id, caseId: c.id })).catch(fail));
    box.querySelectorAll('[data-walk]').forEach((b) => (b.onclick = () => walk(progs.find((p) => p.id === b.dataset.walk))));
    box.querySelector('#asAny')?.addEventListener('change', (e) => { const p = progs.find((y) => y.id === e.target.value); if (p) walk(p); });
    box.querySelectorAll('[data-use]').forEach((b) => (b.onclick = async () => { b.disabled = true; try { if (!(await useProgram(c, progs.find((p) => p.id === b.dataset.use)))) reload('elig'); } catch (e) { fail(e); b.disabled = false; } }));
  };

  // ── one question at a time ──
  function walk(p) {
    const mine = (own[p.id] ??= {}), A = pa?.answers, srcs = new Map(x.sources.map((s) => [s.key, s]));
    const YN = [['y', 'Yes'], ['n', 'No', 'bad'], ['u', 'Not sure', 'mid']], AY = [['n', 'No'], ['y', 'Yes', 'bad'], ['u', 'Not sure', 'mid']], HX = [['h', 'Have it'], ['x', 'Need it', 'bad'], ['a', 'Not needed', 'off']];
    const steps = [...p.content.elig.map((i) => ({ i, part: 'Who can apply', o: YN })), ...(shared.adm || []).map((i) => ({ i, part: 'Admissibility', o: AY })), ...(p.content.home ? (shared.home || []).map((i) => ({ i, part: 'Proof they will go home', o: HX })) : [])];
    let at = Math.max(0, steps.findIndex((s) => !mine[s.i.id]?.value)), busy = Promise.resolve();
    if (steps.every((s) => mine[s.i.id]?.value)) at = steps.length;
    const save = (id, patch) => (busy = busy.then(async () => {
      const b = mine[id], row = { case_id: c.id, program: p.id, item: id, value: b?.value ?? null, note: b?.note ?? null, ...patch };
      const { error } = await db.from('case_checks').upsert(row); if (error) { fail(error); return false; }
      mine[id] = { ...b, ...row, updated_at: new Date().toISOString(), updated_by: state.profile.id };
      if (x.p?.id === p.id) x.answers[id] = { ...x.answers[id], ...mine[id] };
      return true;
    }));
    const leave = () => { if (x.p?.id === p.id) reload('assess'); else draw(); };
    const ul = (l) => `<ul style="margin:2px 0 8px;padding-left:18px">${l.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
    const step = () => {
      if (at >= steps.length) return result();
      const { i, part, o } = steps[at], a = mine[i.id], s = suggest(i, A), src = srcs.get(i.k), show = s && a?.value !== s.v;
      box.innerHTML = `<style>${PA_CSS}</style><div class="card"><div class="card-b"><div class="as-walk"><div class="row" style="justify-content:space-between;gap:10px"><small class="dk-muted">${esc(p.name)}</small><button class="btn btn-sm" id="wX">Save and close</button></div>
        <div class="cv-bar" style="margin:12px 0 14px" role="progressbar" aria-valuemin="0" aria-valuemax="${steps.length}" aria-valuenow="${at}" aria-label="Progress"><i style="width:${(at / steps.length) * 100}%"></i></div>
        <small class="dk-muted">Question ${at + 1} of ${steps.length} · ${part}${i.h ? ` · ${esc(i.h)}` : ''}</small><div class="q" tabindex="-1">${esc(i.t)}</div>
        ${show ? `<div class="as-sug">${icon('clipboard')}<span><b>The assessment ${a?.value ? 'says otherwise' : 'says'}: ${o === AY && s.v === 'y' ? 'Yes, a concern' : VL[s.v]}.</b> ${esc(s.why)}</span><button class="btn btn-sm" id="wS">Use this</button></div>` : ''}
        <div class="big" role="group">${o.map(([k, l, cls]) => `<button data-v="${k}" class="${cls || ''} ${a?.value === k ? 'on' : ''}" aria-pressed="${a?.value === k}">${l}</button>`).join('')}</div>
        ${i.fix ? `<div class="pc-fix" style="margin-top:12px" ${['y', 'u'].includes(a?.value) ? '' : 'hidden'}>${esc(i.fix)}</div>` : ''}
        ${i.w?.length || i.m?.length ? `<div style="background:#F9FAFB;border-radius:10px;padding:10px 14px;margin-top:12px;font-size:13px">${i.w?.length ? `<b>What to provide</b>${ul(i.w)}` : ''}${i.m?.length ? `<b class="as-x">Avoid</b>${ul(i.m)}` : ''}${src ? `<a href="${esc(src.url)}" target="_blank" rel="noopener">${esc(src.title)} (IRCC)</a>` : ''}</div>` : ''}
        <div class="field" style="margin-top:14px"><label for="wN">Note</label><textarea class="input" id="wN" rows="2" maxlength="2000">${esc(a?.note || '')}</textarea></div>
        <div class="as-foot">${at ? `<button class="btn" id="wB">Back</button>` : ''}<button class="btn" id="wE">See the result so far</button><div style="flex:1"></div><button class="btn btn-gold" id="wG">${a?.value ? 'Next' : 'Skip for now'}</button></div></div></div></div>`;
      const q = (k) => box.querySelector(k), note = () => { const t = q('#wN')?.value.trim() || null; return t !== (mine[i.id]?.note || null) ? save(i.id, { note: t }) : busy.then(() => true); };
      const pick = async (v) => { const old = mine[i.id]?.value; const val = old === v ? null : v; const t = q('#wN').value.trim() || null; if (await save(i.id, { value: val, note: t })) { if (steps[at]?.i === i && box.querySelector('.as-walk')) step(); } };
      box.querySelectorAll('[data-v]').forEach((b) => (b.onclick = () => pick(b.dataset.v)));
      q('#wS')?.addEventListener('click', () => pick(s.v));
      const move = async (f) => { if ((await note()) === false) return; f(); };
      q('#wG').onclick = () => move(() => { at++; step(); }); q('#wB')?.addEventListener('click', () => move(() => { at--; step(); })); q('#wE').onclick = () => move(result); q('#wX').onclick = () => move(leave);
    };
    const result = () => {
      const f = review(p, A, mine), no = f.filter((r) => r.own === 'n'), adm = (shared.adm || []).filter((i) => mine[i.id]?.value === 'y'), open = steps.filter((s) => !mine[s.i.id]?.value || mine[s.i.id].value === 'u'), needs = p.content.home ? (shared.home || []).filter((i) => mine[i.id]?.value === 'x') : [];
      const shut = ['paused', 'closed'].includes(p.status), others = rankPrograms(progs, pa, own).fits.filter((y) => y.fit !== 'no' && y.p.id !== p.id).slice(0, 3), here = x.p?.id === p.id;
      const [cls, ic, head, text] = shut ? ['no', 'x', `IRCC is not taking new applications (${p.status})`, 'Use this only to check an application that was already filed.'] : no.length ? ['no', 'x', 'Does not qualify for this program now', `${plural(no.length, 'requirement')} not met.`] : adm.length ? ['mid', 'alert', 'Deal with admissibility first', `The person may meet the program, but ${plural(adm.length, 'concern')} could lead to a refusal.`]
        : open.length ? ['mid', 'alert', 'Not complete yet', `Nothing against it so far. ${plural(open.length, 'question')} left to answer or confirm.`] : ['ok', 'check', 'Meets every requirement on the list', 'Next: the documents and forms.'];
      const goTo = (s) => `<button class="btn btn-sm" data-at="${steps.indexOf(s)}" style="margin-left:auto;flex:none">Open</button>`, line = (i, ic2, cl, extra) => `<div class="as-req" style="align-items:center"><span class="${cl}">${icon(ic2)}</span><span>${i.h ? `<b>${esc(i.h)}.</b> ` : ''}${esc(extra || i.t)}${mine[i.id]?.note ? `<small>${esc(mine[i.id].note)}</small>` : ''}</span>${goTo(steps.find((s) => s.i === i))}</div>`;
      const part = (t, h) => (h ? `<h4 style="margin:18px 0 4px;color:var(--navy)">${t}</h4>${h}` : '');
      box.innerHTML = `<style>${PA_CSS}</style><div class="card"><div class="card-b"><div class="as-walk"><small class="dk-muted">Result · ${esc(p.name)}</small><div class="as-res ${cls}" role="status" style="margin-top:8px">${icon(ic)}<div><b>${head}</b>${text}</div></div>
        ${part('Not met', no.map((r) => line(r.i, 'x', 'as-x')).join(''))}${others.length && (no.length || shut) ? part('What may fit better', others.map((o) => fitRow(o, `<button class="btn btn-sm" data-o="${o.p.id}">${icon('checksq')} Go through it</button>`)).join('')) : ''}
        ${part('Admissibility concerns', adm.map((i) => line(i, 'alert', 'as-x', i.fix)).join(''))}${part('Proof still needed', needs.map((i) => line(i, 'file', 'as-q')).join(''))}${no.length && open.length > 4 ? `<details style="margin-top:18px"><summary style="cursor:pointer;font-weight:600;color:var(--navy)">${open.length} more to answer or confirm</summary>${open.map((s) => line(s.i, 'alert', 'as-q')).join('')}</details>` : part('To answer or confirm', open.map((s) => line(s.i, 'alert', 'as-q')).join(''))}
        <p class="dk-muted" style="font-size:12.5px;margin:18px 0 0">Based on the answers and our program list. The RCIC confirms it on the official page before advising the client.</p>
        <div class="as-foot" style="flex-wrap:wrap"><button class="btn" id="rL">All options</button><div style="flex:1"></div>${here ? `<button class="btn btn-gold" id="rD">${icon('file')} Go to documents</button>` : setP && !x.sent && !shut && !no.length ? `<button class="btn btn-gold" id="rU">Use this program</button>` : ''}</div></div></div></div>`;
      box.querySelectorAll('[data-at]').forEach((b) => (b.onclick = () => { at = +b.dataset.at; step(); })); box.querySelectorAll('[data-o]').forEach((b) => (b.onclick = () => walk(progs.find((y) => y.id === b.dataset.o))));
      box.querySelector('#rL').onclick = leave; box.querySelector('#rD')?.addEventListener('click', () => (go ? go('docs') : reload('docs')));
      box.querySelector('#rU')?.addEventListener('click', async (e) => { e.target.disabled = true; try { if (!(await useProgram(c, p))) reload('docs'); } catch (er) { fail(er); e.target.disabled = false; } });
    };
    step(); box.scrollIntoView({ block: 'nearest' });
  }
  draw();
}

/** On the assessment itself: the programs that fit, kept up to date as the questions are answered. */
export function assessmentFits(box, a) {
  let progs = null, seq = 0;
  return async (answers, ranked, flags) => {
    const my = ++seq; progs ??= await allPrograms(); if (my !== seq || !box.isConnected) return;
    const R = rankPrograms(progs, { answers, result: { ranked, flags } }), yes = R.fits.filter((f) => f.fit !== 'no'), no = R.fits.filter((f) => f.fit === 'no'), wasOpen = box.querySelector('details.as-all')?.open;
    const top = ranked.find((y) => y.tier === 'rec') || ranked.find((y) => y.tier === 'poss'), odd = top && yes[0] && yes[0].r?.id !== top.id ? yes[0].p : null;
    const b = (f) => (a.cases || !can('crm.edit') || f.fit === 'no' ? '' : `<button class="btn btn-sm btn-gold" data-open="${f.p.id}">${icon('folder')} Open a case with this program</button>`);
    box.innerHTML = `<style>${PA_CSS}.cv-chip{display:inline-block;font-size:12px;font-weight:600;border-radius:99px;padding:2px 10px;background:#F2F4F7;color:#667085}.cv-chip.ok{background:#ECFDF3;color:#067647}.cv-chip.hi{background:#FEF3F2;color:#B42318}.cv-chip.blue{background:#EFF8FF;color:#175CD3}.as-all>summary{cursor:pointer;font-weight:600;color:var(--navy)}</style><div class="card-b" style="padding:14px 18px"><details class="as-all" ${wasOpen ? 'open' : ''}><summary>${icon('route')} Programs that fit${R.fits.length ? `: ${yes.length} open, ${no.length} not now` : ''}</summary>
      ${yes.map((f) => fitRow(f, b(f))).join('')}${no.map((f) => fitRow(f)).join('') || ''}${R.fits.length ? '' : '<p class="dk-muted" style="margin:8px 0 0">Answer the questions below and the programs appear here.</p>'}</details>
      ${odd ? `<div class="alert info" id="fitOdd" style="margin:10px 0 0">The summary above names <b>${esc(top.name)}</b>, but <b>${esc(odd.name)}</b> comes first among the programs. Compare them, and correct the client summary before you send it.</div>` : ''}
      ${a.cases ? `<p style="margin:10px 0 0;font-size:13.5px"><a href="#/cases/${a.cases.id}" data-case>Go through the requirements on case ${esc(a.cases.case_number)}</a></p>` : ''}</div>`;
    box.querySelector('[data-case]')?.addEventListener('click', () => { try { sessionStorage.setItem(`gi_case_tab_${a.cases.id}`, 'check'); } catch { /* storage off */ } });
    box.querySelectorAll('[data-open]').forEach((y) => (y.onclick = () => { const p = progs.find((z) => z.id === y.dataset.open); import('./crm.js').then((m) => m.editCase({ program: p.id, application_type: APP_TYPES.includes(p.app_type) ? p.app_type : undefined }, { contactId: a.contact_id })).catch(fail); }));
  };
}
