// Program check on a case: choose the IRCC program, then go through eligibility, admissibility, documents, forms, information, ties to
// home, money and fees. The lists come from the program library (#/programs), which follows the official IRCC pages. Answers are kept
// per case; documents and forms are the case checklist itself (one list, with files, the client's link and the RCIC's final review).
import { db, state, can, esc, icon, fmtDate, staffName, rpc, toast, fail, modal, today } from './core.js';
import { APP_TYPES } from './crm.js';
import { suggest } from './program-match.js';

export const P_STATUS = { open: ['Open', 'ok'], paused: ['Paused', 'hi'], closed: ['Closed', 'hi'], check: ['Check intake', 'wait'], referral: ['By referral', 'wait'], seasonal: ['Seasonal', 'wait'] };
export const statusChip = (s) => { const [l, c] = P_STATUS[s] || [s, 'na']; return `<span class="cv-chip ${c}">${esc(l)}</span>`; };
const SENT = ['submitted', 'decision_pending', 'approved', 'refused'];
const cadn = (n) => `$${Number(n).toLocaleString('en-CA')}`;
const days = (d) => Math.floor((Date.now() - new Date(d)) / 864e5);
export const srcChanged = (s) => !!(s.changed_at && s.changed_at > s.reviewed_at);
export const need = (t, n) => (n <= t.a.length ? t.a[n - 1] : t.a[t.a.length - 1] + (n - t.a.length) * t.x);
/** The money check: { need, ok, msg } for a family size and an amount. */
export function moneyResult(t, size, amount) {
  const n = need(t, size);
  if (amount === '' || amount == null || isNaN(amount)) return { need: n, ok: null, msg: `Needed for ${size}: ${cadn(n)}` };
  if (amount >= n) return { need: n, ok: true, msg: `Meets the amount. Needed: ${cadn(n)}. Extra: ${cadn(amount - n)}.` };
  const p75 = Math.ceil(n * 0.75);
  return { need: n, ok: false, msg: `Short by ${cadn(n - amount)}. Needed: ${cadn(n)}.${t.pct ? (amount >= p75 ? ` The host is above 75% (${cadn(p75)}), so the visiting parent's income may cover the gap.` : ` The host is below 75% (${cadn(p75)}), so the parent's income cannot be added.`) : ''}` };
}

export const PC_CSS = `
.pc-top{display:flex;gap:14px;align-items:flex-start;flex-wrap:wrap}.pc-top h3{margin:0;font-size:18px;color:var(--navy)}.pc-top .r{margin-left:auto;display:flex;gap:8px;flex-wrap:wrap}
.pc-pills{display:flex;gap:6px;flex-wrap:wrap;margin:14px 0 0}.pc-pills button{border:1px solid var(--line,#E4E7EC);background:#fff;border-radius:10px;padding:8px 13px;font:inherit;font-size:13px;font-weight:600;cursor:pointer;color:#344054;display:flex;gap:7px;align-items:center}
.pc-pills button:hover{background:#F9FAFB}.pc-pills button.on{background:var(--navy);border-color:var(--navy);color:#fff}.pc-pills small{font-weight:700;font-size:11.5px;opacity:.75}.pc-pills i{width:8px;height:8px;border-radius:50%;background:#F04438;flex:none}
.pc-r{padding:12px 0;border-bottom:1px solid #F2F4F7;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px 16px;align-items:start}.pc-r:last-child{border:0}
.pc-r .t{font-size:14px;color:#101828;line-height:1.45}.pc-r .t b{color:var(--navy)}.pc-r .by{font-size:11.5px;color:#667085}
.pc-seg{display:inline-flex;border:1px solid #D0D5DD;border-radius:9px;overflow:hidden;background:#fff}.pc-seg button{border:0;border-left:1px solid #EAECF0;background:none;padding:6px 12px;font:inherit;font-size:12.5px;font-weight:600;color:#344054;cursor:pointer;white-space:nowrap}
.pc-seg button:first-child{border-left:0}.pc-seg button:hover{background:#F9FAFB}.pc-seg button.on{background:#067647;color:#fff}.pc-seg button.on.bad{background:#B42318}.pc-seg button.on.mid{background:#B54708}.pc-seg button.on.off{background:#667085}.pc-seg button:disabled{cursor:default;opacity:.7}
.pc-full{grid-column:1/-1}.pc-note{width:100%;border:0;border-bottom:1px dashed #D0D5DD;background:none;font:inherit;font-size:13px;padding:4px 2px;color:#344054}.pc-note:focus{outline:0;border-bottom:1px solid var(--gold)}
.pc-how summary{cursor:pointer;font-size:12.5px;font-weight:600;color:#1849A9}.pc-how>div{background:#F9FAFB;border-radius:10px;padding:10px 14px;margin-top:6px;font-size:13px}.pc-how ul{margin:2px 0 8px;padding-left:18px}.pc-how b{font-size:12.5px}.pc-how b.av{color:#B42318}
.pc-fix{background:#FEF3F2;border:1px solid #FECDCA;color:#7A271A;border-radius:10px;padding:8px 12px;font-size:13px}
.pc-says{display:flex;gap:7px;align-items:flex-start;font-size:12.5px;color:#194185;background:#EFF8FF;border-radius:8px;padding:6px 10px}.pc-says .svg{width:15px;height:15px;flex:none;margin-top:1px}
.pc-flag{display:flex;gap:10px;align-items:flex-start;padding:9px 0;border-bottom:1px solid #F2F4F7;font-size:13.5px}.pc-flag:last-child{border:0}.pc-flag .svg{width:18px;height:18px;flex:none;margin-top:1px}.pc-flag.red .svg{color:#D92D20}.pc-flag.amber .svg{color:#DC6803}.pc-flag button{margin-left:auto;flex:none}
.pc-files{display:flex;gap:6px;flex-wrap:wrap;align-items:center}.pc-files a{display:inline-flex;gap:5px;align-items:center;font-size:12.5px;background:#EFF8FF;color:#175CD3;border-radius:8px;padding:3px 9px;max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer}.pc-files a .svg{width:14px;height:14px}
.pc-sum{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}.pc-sum button{border:1px solid var(--line,#E4E7EC);background:#fff;border-radius:12px;padding:12px;text-align:left;font:inherit;cursor:pointer}.pc-sum button:hover{border-color:var(--gold);background:#FFFBF0}.pc-sum b{display:block;font-size:20px;color:var(--navy)}.pc-sum span{font-size:12.5px;font-weight:600;color:#475467}
.pc-money{display:grid;grid-template-columns:auto minmax(0,1fr);gap:28px}.pc-money table{border-collapse:collapse;font-size:13.5px;font-variant-numeric:tabular-nums}.pc-money td,.pc-money th{padding:6px 16px 6px 6px;border-bottom:1px solid #F2F4F7;text-align:left}.pc-money tr.hit td{background:#FFF6DB;font-weight:700}
.pc-src{font-size:12.5px;color:#475467;padding:6px 0;border-bottom:1px solid #F2F4F7;display:flex;gap:10px;align-items:center;flex-wrap:wrap}.pc-src:last-child{border:0}
.pc-pick{max-height:52vh;overflow:auto;border:1px solid var(--line,#E4E7EC);border-radius:12px;padding:6px}.pc-pick h4{margin:10px 8px 4px;font-size:12px;color:#667085;text-transform:uppercase;letter-spacing:.04em}.pc-pick label{display:flex;gap:9px;align-items:center;padding:8px;border-radius:8px;cursor:pointer;font-size:14px}.pc-pick label:hover{background:#F9FAFB}.pc-pick label:has(input:checked){background:#EFF4FF;font-weight:600}.pc-pick .cv-chip{margin-left:auto}
@media (max-width:800px){.pc-r{grid-template-columns:1fr}.pc-money{grid-template-columns:1fr}.pc-seg button{padding:8px 11px}}
`;

export const listPrograms = async () => { const { data, error } = await db.from('ircc_programs').select('id, grp, name, status, app_type, sort').eq('active', true).neq('id', '_shared').order('sort'); if (error) throw error; return data || []; };
/** <option>s for a program select; the ones for this case type come first. */
export const programOptions = (list, type, sel) => {
  const opt = (p) => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${esc(p.name)}${p.status === 'open' ? '' : ` (${P_STATUS[p.status][0].toLowerCase()})`}</option>`, mine = list.filter((p) => p.app_type === type), rest = list.filter((p) => p.app_type !== type || !type);
  return `<option value="">Not chosen yet</option>${mine.length ? `<optgroup label="For this application type">${mine.map(opt).join('')}</optgroup>` : ''}${[...new Set(rest.map((p) => p.grp))].map((g) => `<optgroup label="${esc(g)}">${rest.filter((p) => p.grp === g).map(opt).join('')}</optgroup>`).join('')}`;
};

/** Everything the check needs for one case. */
export async function loadCheck(c) {
  const get = async (q) => { const { data, error } = await q; if (error) throw error; return data || []; };
  const { data: row } = await db.from('cases').select('program').eq('id', c.id).single();
  const program = row?.program || null;
  const [progs, checks, lists, people, drafts, forms, pa] = await Promise.all([
    get(db.from('ircc_programs').select('*').in('id', ['_shared', program || '_shared'])),
    program ? get(db.from('case_checks').select('*').eq('case_id', c.id).eq('program', program)) : [],
    get(db.from('case_checklists').select('id, name, stage, case_checklist_items(*)').eq('case_id', c.id).order('created_at')),
    get(db.from('contacts').select('id, full_name, passport_expiry:profile->>passport_expiry, status_expiry:profile->>status_expiry').or(`id.eq.${c.contact_id},file_of.eq.${c.contact_id}`)),
    get(db.from('ircc_form_drafts').select('id, code, status, edition, case_id, updated_at').eq('contact_id', c.contact_id).neq('status', 'dismissed').order('updated_at', { ascending: false })),
    get(db.from('ircc_forms').select('code, title, edition, pdf_url, page_url')),
    import('./program-assess.js').then((m) => m.caseAssessment(c)),
  ]);
  const p = progs.find((x) => x.id === program && x.id !== '_shared') || null, shared = progs.find((x) => x.id === '_shared')?.content || {};
  const sources = p ? (await get(db.from('ircc_sources').select('key, title, url, as_of, checked_at, changed_at, change_note, error, reviewed_at, reviewed_by').in('key', p.sources))).sort((a, b) => p.sources.indexOf(a.key) - p.sources.indexOf(b.key)) : [];
  const items = lists.flatMap((l) => (l.case_checklist_items || []).map((i) => ({ ...i, list: l.id, locked: l.stage === 'approved' }))).sort((a, b) => a.sort - b.sort);
  const files = items.length && can('documents.view') ? await get(db.from('client_documents').select('id, name, checklist_item_id').eq('contact_id', c.contact_id).not('checklist_item_id', 'is', null)) : [];
  return { c, p, pa, shared, sources, lists, items, files, people, forms, drafts: drafts.filter((d) => !d.case_id || d.case_id === c.id), answers: Object.fromEntries(checks.map((x) => [x.item, x])), sent: SENT.includes(c.status) };
}
const codesIn = (t) => [...String(t).matchAll(/\((?:[^()]*?)(IMM|CIT) ?[^()]*\)/g)].flatMap((m) => [...m[0].matchAll(/\b(\d{4})\b/g)].map((x) => m[1] + x[1])).filter((x) => !/^...(19|20)\d\d$/.test(x));
const docOf = (x, i) => (i.program_key && x.p && i.program_key.startsWith(`${x.p.id}:`) ? x.p.content.docs.find((d) => `${x.p.id}:${d.id}` === i.program_key) : null);
const formsOf = (x, i) => docOf(x, i)?.f || codesIn(i.label);
const isForm = (x, i) => i.stage === 'forms' || formsOf(x, i).length > 0;
const missingDocs = (x) => (x.p ? x.p.content.docs.filter((d) => !x.items.some((i) => i.program_key === `${x.p.id}:${d.id}`)) : []);

/** What needs attention on this case, most urgent first: [{ level: 'red' | 'amber', text, go }]. No AI is used. */
export function checkFlags(x) {
  const out = [], red = (text, go) => out.push({ level: 'red', text, go }), amber = (text, go) => out.push({ level: 'amber', text, go }), { p, answers: a, sent } = x;
  const t = today(), soon = new Date(Date.now() + 183 * 864e5).toLocaleDateString('en-CA');
  if (!sent || x.c.status === 'submitted' || x.c.status === 'decision_pending') for (const who of x.people) {
    for (const [k, l] of [['passport_expiry', 'passport'], ['status_expiry', 'status in Canada']]) {
      const d = who[k]; if (!/^\d{4}-\d\d-\d\d$/.test(d || '')) continue;
      if (d < t) red(`${who.full_name}: ${l} expired on ${fmtDate(d)}.`, 'info'); else if (d < soon) amber(`${who.full_name}: ${l} expires on ${fmtDate(d)}.`, 'info');
    }
  }
  if (!p) return out;
  if (!sent && ['paused', 'closed'].includes(p.status)) red(`${p.name} is ${p.status}: IRCC takes no new applications.`, 'sum');
  if (!sent && p.status === 'check') amber(`Check that ${p.name} is taking applications now.`, 'sum');
  for (const s of x.sources) if (srcChanged(s)) red(`The IRCC page “${s.title}” changed on ${fmtDate(s.changed_at)}: ${s.change_note || 'compare it with this list.'}`, 'fees');
  const no = p.content.elig.filter((e) => a[e.id]?.value === 'n'), adm = (x.shared.adm || []).filter((e) => a[e.id]?.value === 'y'), uns = [...p.content.elig, ...(x.shared.adm || [])].filter((e) => a[e.id]?.value === 'u');
  no.forEach((e) => red(`Eligibility not met: ${e.t}`, 'elig')); adm.forEach((e) => red(`Admissibility concern: ${e.h}. ${e.fix}`, 'adm'));
  // the assessment and the answers here disagree
  const differ = [...p.content.elig, ...(x.shared.adm || [])].filter((e) => { const v = a[e.id]?.value, s = suggest(e, x.pa?.answers); return v && s && !s.soft && s.v !== 'u' && v !== 'u' && s.v !== v; });
  differ.forEach((e) => amber(`The assessment and the answer here disagree: ${e.h || e.t}`, e.h ? 'adm' : 'elig'));
  if (!sent && !x.pa && can('pathway.view')) amber('No assessment for this client yet. It shows which programs fit best.', 'assess');
  if (uns.length) amber(`${uns.length} eligibility or admissibility answer${uns.length > 1 ? 's are' : ' is'} “Not sure”.`, a[uns[0].id] && uns[0].h ? 'adm' : 'elig');
  if (!sent) {
    for (const d of x.drafts) { const f = x.forms.find((y) => y.code === d.code); if (f?.edition && d.edition && f.edition !== d.edition) red(`${d.code.replace(/^(IMM|CIT)/, '$1 ')} was prepared on edition ${d.edition}. IRCC now uses ${f.edition}: prepare it again.`, 'forms'); }
    const m = a.money?.data, tb = x.shared.money?.[p.content.money]; if (tb && m?.amount) { const r = moneyResult(tb, m.size, +m.amount); if (r.ok === false) red(`Money check: ${r.msg}`, 'money'); }
    const open = p.content.elig.filter((e) => !a[e.id]?.value).length + (x.shared.adm || []).filter((e) => !a[e.id]?.value).length; if (open) amber(`${open} eligibility and admissibility question${open > 1 ? 's' : ''} not answered yet.`, 'elig');
    const old = Object.values(a).filter((v) => v.value && days(v.updated_at) > 120).length; if (old) amber(`${old} answer${old > 1 ? 's are' : ' is'} more than 4 months old. Ask the client if anything changed.`, 'elig');
    const todo = x.items.filter((i) => i.stage !== 'review' && i.required && i.status === 'todo').length; if (todo) amber(`${todo} document${todo > 1 ? 's and forms' : ' or form'} still needed.`, 'docs');
    if (!x.items.length) amber('The document list is not made yet.', 'docs');
  }
  const stale = x.sources.filter((s) => s.error || !s.checked_at || days(s.checked_at) > 14); if (stale.length && x.sources.some((s) => s.checked_at)) amber(`${stale.length} IRCC page${stale.length > 1 ? 's' : ''} could not be read lately. Open ${stale.length > 1 ? 'them' : 'it'} and check.`, 'fees');
  return out.sort((m, n) => (m.level === 'red' ? 0 : 1) - (n.level === 'red' ? 0 : 1));
}

/** The program check tab. ctx comes from loadCheck; reload() draws the tab again from the database. */
export function checkPanel(box, x, { reload, section = 'sum', onFlags = () => {} }) {
  const { c, p, shared } = x, edit = can('checklists.work'), rcic = can('cases.approve'), up = can('documents.upload');
  if (!p) {
    box.innerHTML = `<style>${PC_CSS}</style><div class="card"><div class="card-b"><div class="pc-top"><div style="min-width:0;flex:1"><h3>Which program is best for this client?</h3>
      <small class="dk-muted">Do the assessment and see what fits, or choose the program if you already know it. Then you get its questions, documents, forms, money and fees.</small></div>
      <div class="r">${edit && can('crm.edit') ? '<button class="btn" id="pcPick">I know the program</button>' : '<small class="dk-muted">The case manager or RCIC chooses it.</small>'}</div></div></div></div><div id="pcBody" style="margin-top:18px"></div>`;
    import('./program-assess.js').then((m) => m.assessSection(box.querySelector('#pcBody'), x, { reload })).catch(fail);
    box.querySelector('#pcPick')?.addEventListener('click', () => pickProgram(c, null, reload).catch(fail));
    return { show() {} };
  }
  const val = (id) => x.answers[id]?.value || null, n = (l) => [l.filter((i) => val(i.id)).length, l.length];
  const mainSrc = x.sources[0];
  const docs = () => x.items.filter((i) => i.stage !== 'review' && !isForm(x, i)), forms = () => x.items.filter((i) => i.stage !== 'review' && isForm(x, i)), dn = (l) => [l.filter((i) => i.status !== 'todo').length, l.length];
  const miss = missingDocs(x), missD = miss.filter((d) => !d.f), missF = miss.filter((d) => d.f), money = shared.money?.[p.content.money];
  const SEC = () => [['sum', 'Overview', null], ['assess', 'Assessment', null], ['elig', 'Eligibility', n(p.content.elig)], ['adm', 'Admissibility', n(shared.adm || [])], ['docs', 'Documents', x.items.length ? dn(docs()) : [0, missD.length]], ['forms', 'Forms', x.items.length ? dn(forms()) : [0, missF.length]],
    ['info', 'Information', null], ...(p.content.home ? [['home', 'Ties to home', n(shared.home || [])]] : []), ...(money ? [['money', 'Money', null]] : []), ['fees', 'Fees & IRCC pages', null]];
  let cur = SEC().some(([k]) => k === section) ? section : 'sum';
  box.innerHTML = `<style>${PC_CSS}</style><div class="card"><div class="card-b"><div class="pc-top"><div style="min-width:0;flex:1"><h3>${esc(p.name)} ${statusChip(p.status)}</h3>
      <small class="dk-muted">${x.sent ? `Already filed${c.submitted_on ? ` on ${fmtDate(c.submitted_on)}` : ''}: use this to check what was filed.` : 'New application: answer, upload and prepare each part.'}${mainSrc?.checked_at ? ` · IRCC page read ${fmtDate(mainSrc.checked_at)}` : ''}</small></div>
      <div class="r">${mainSrc ? `<a class="btn btn-sm" href="${esc(mainSrc.url)}" target="_blank" rel="noopener">${icon('external')} Official IRCC page</a>` : ''}<button class="btn btn-sm" id="pcPrint">${icon('file')} Print</button>
        ${!x.sent && can('crm.edit') ? `<button class="btn btn-sm" id="pcSent">${icon('send')} Already submitted</button>` : ''}${edit && can('crm.edit') ? `<button class="btn btn-sm" id="pcPick">${icon('route')} Change program</button>` : ''}</div></div>
    <div class="pc-pills" role="tablist"></div></div></div><div id="pcBody" style="margin-top:18px"></div>`;
  const body = box.querySelector('#pcBody');
  const pills = () => { const fl = checkFlags(x); box.querySelector('.pc-pills').innerHTML = SEC().map(([k, l, m]) => `<button role="tab" data-k="${k}" class="${k === cur ? 'on' : ''}">${fl.some((f) => f.level === 'red' && f.go === k) ? '<i title="Needs attention"></i>' : ''}${l}${m ? ` <small>${m[0]}/${m[1]}</small>` : ''}</button>`).join('');
    box.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => show(b.dataset.k))); onFlags(fl); return fl; };

  // one save at a time for each item, so quick clicks end in the right answer
  const chain = {};
  const save = (id, patch) => (chain[id] = (chain[id] || Promise.resolve()).then(async () => {
    const before = x.answers[id], row = { case_id: c.id, program: p.id, item: id, value: before?.value ?? null, note: before?.note ?? null, data: before?.data ?? null, ...patch };
    x.answers[id] = { ...before, ...row, updated_at: new Date().toISOString(), updated_by: state.profile.id };
    const { error } = await db.from('case_checks').upsert(row);
    if (error) { if (before) x.answers[id] = before; else delete x.answers[id]; fail(error); return false; }
    return true;
  }));
  const how = (i) => { if (!i?.w && !i?.m) return ''; const s = x.sources.find((y) => y.key === i.k), ul = (l) => `<ul>${l.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
    return `<details class="pc-how pc-full"><summary>What to provide</summary><div>${i.w?.length ? ul(i.w) : ''}${i.m?.length ? `<b class="av">Avoid</b>${ul(i.m)}` : ''}${s ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)} (IRCC)</a>${i.v === 0 ? ' <span class="dk-muted">· practice guidance: the page may not list each item</span>' : ''}` : ''}</div></details>`; };
  const seg = (id, opts, v, off) => `<div class="pc-seg" data-seg="${id}" role="group">${opts.map(([k, l, cls]) => `<button data-v="${k}" class="${cls || ''} ${v === k ? 'on' : ''}" aria-pressed="${v === k}" ${off ? 'disabled' : ''}>${l}</button>`).join('')}</div>`;
  const by = (id) => (x.answers[id]?.value ? `${esc(staffName(x.answers[id].updated_by))}, ${fmtDate(x.answers[id].updated_at)}` : '');
  const YN = [['y', 'Yes'], ['n', 'No', 'bad'], ['u', 'Not sure', 'mid']], AY = [['n', 'No'], ['y', 'Yes', 'bad'], ['u', 'Not sure', 'mid']], HX = [['h', x.sent ? 'Filed' : 'Have it'], ['x', x.sent ? 'Not filed' : 'Need it', 'bad'], ['a', 'Not needed', 'off']];
  const qrow = (i, opts) => `<div class="pc-r" data-q="${i.id}"><div class="t">${i.h ? `<b>${esc(i.h)}</b><br>` : ''}${esc(i.t)}<div class="by">${by(i.id)}</div></div>${seg(i.id, opts, val(i.id), !edit)}
    ${i.fix ? `<div class="pc-fix pc-full" ${['y', 'u'].includes(val(i.id)) ? '' : 'hidden'}>${esc(i.fix)}</div>` : ''}${says(i)}${how(i)}<input class="pc-note pc-full" placeholder="Note" value="${esc(x.answers[i.id]?.note || '')}" maxlength="2000" ${edit ? '' : 'disabled'} aria-label="Note"></div>`;
  // what the client's assessment says about a requirement
  const sugs = (l) => l.map((i) => [i, suggest(i, x.pa?.answers)]).filter(([i, s]) => s && !s.soft && !val(i.id) && (s.v !== 'n' || !i.h));
  const says = (i) => { const s = suggest(i, x.pa?.answers), v = val(i.id); return s && v !== s.v && !(s.soft && v) ? `<div class="pc-says pc-full">${icon('clipboard')}<span>Assessment${v ? ' says otherwise' : ''}: <b>${{ y: 'Yes', n: 'No', u: 'Not sure' }[s.v]}</b>. ${esc(s.why)}</span></div>` : ''; };
  const fillBtn = (l) => { const n = sugs(l).length; return edit && n ? `<button class="btn btn-sm btn-gold" id="pcFill">${icon('clipboard')} Fill in ${n} from the assessment</button>` : ''; };
  const wireFill = (l, k) => body.querySelector('#pcFill')?.addEventListener('click', async (e) => { e.target.disabled = true; const s = sugs(l); let ok = 0;
    for (const [i, a] of s) if (await save(i.id, { value: a.v, note: x.answers[i.id]?.note || `${x.pa.number}: ${a.why}` })) ok++; else break;
    if (ok) toast(`${ok} answer${ok > 1 ? 's' : ''} filled in. Check each one.`); show(k); });
  const wireQ = () => body.querySelectorAll('[data-q]').forEach((r) => {
    const id = r.dataset.q;
    r.querySelectorAll('[data-v]').forEach((b) => (b.onclick = async () => {
      const v = b.classList.contains('on') ? null : b.dataset.v, paint = () => { const now = val(id); r.querySelectorAll('[data-v]').forEach((y) => { y.classList.toggle('on', y.dataset.v === now); y.setAttribute('aria-pressed', y.dataset.v === now); }); r.querySelector('.by').innerHTML = by(id); const f = r.querySelector('.pc-fix'); if (f) f.hidden = !['y', 'u'].includes(now); pills(); };
      r.querySelectorAll('[data-v]').forEach((y) => y.classList.toggle('on', y.dataset.v === v));
      await save(id, { value: v }); paint();
    }));
    r.querySelector('.pc-note').onchange = (e) => save(id, { note: e.target.value.trim() || null });
  });

  // documents and forms: the case checklist's own items
  const dval = { done: 'h', todo: 'x', na: 'a' };
  const drow = (i) => { const d = docOf(x, i), fs = x.files.filter((f) => f.checklist_item_id === i.id), off = !edit || i.locked;
    return `<div class="pc-r" data-d="${i.id}"><div class="t">${esc(i.label)}${i.required ? '' : ' <small class="dk-muted">(optional)</small>'}</div>${seg(i.id, HX, dval[i.status], off)}
      <div class="pc-files pc-full">${fs.map((f) => `<a data-open="${f.id}" title="Open">${icon('file')} ${esc(f.name)}</a>`).join('')}${up && !i.locked ? `<button class="btn btn-sm" data-up="${i.id}">${icon('upload')} Upload</button>` : ''}${formsOf(x, i).map(formBtns).join('')}</div>
      ${how(d)}<input class="pc-note pc-full" placeholder="Note" value="${esc(i.note || '')}" ${off ? 'disabled' : ''} aria-label="Note"></div>`; };
  const formBtns = (code) => { const f = x.forms.find((y) => y.code === code), d = x.drafts.find((y) => y.code === code), nm = code.replace(/^(IMM|CIT)/, '$1 '), old = d && f?.edition && d.edition && f.edition !== d.edition, auto = AUTO.has(code);
    return `${d ? `<span class="cv-chip ${old ? 'hi' : d.status === 'approved' ? 'ok' : 'wait'}">${nm}: ${old ? `old edition ${esc(d.edition)}` : d.status === 'approved' ? 'filled and saved' : 'waiting for your review'}</span>` : ''}
      ${auto && up ? (d && !old ? `<a class="btn btn-sm" href="#/ircc-fill/${d.id}" style="background:none;color:inherit;max-width:none">${icon('pen')} Open ${nm}</a>` : `<button class="btn btn-sm btn-gold" data-fill="${code}">${icon('sparkle')} Fill ${nm} here</button>`) : ''}
      ${!auto && f?.pdf_url ? `<button class="btn btn-sm" data-pdf="${esc(f.pdf_url)}">${icon('external')} ${nm}${f.edition ? ` (${esc(f.edition)})` : ''}</button>${up ? `<button class="btn btn-sm" data-blank="${code}">${icon('folder')} Save blank to file</button>` : ''}` : !auto && f?.page_url ? `<button class="btn btn-sm" data-pdf="${esc(f.page_url)}">${icon('external')} ${nm} on IRCC</button>` : ''}`; };
  const wireD = () => {
    body.querySelectorAll('[data-d]').forEach((r) => { const i = x.items.find((y) => y.id === r.dataset.d);
      const put = async (patch) => { const { data, error } = await db.from('case_checklist_items').update(patch).eq('id', i.id).select('id'); if (error || !data?.length) { fail(error || new Error('This list is approved, or you can’t change it.')); return false; } Object.assign(i, patch); return true; };
      r.querySelectorAll('[data-v]').forEach((b) => (b.onclick = async () => { await put({ status: { h: 'done', x: 'todo', a: 'na' }[b.dataset.v] }); r.querySelectorAll('[data-v]').forEach((y) => { y.classList.toggle('on', y.dataset.v === dval[i.status]); y.setAttribute('aria-pressed', y.dataset.v === dval[i.status]); }); pills(); }));
      r.querySelector('.pc-note').onchange = (e) => put({ note: e.target.value.trim() || null });
      r.querySelector('[data-up]')?.addEventListener('click', async () => (await import('./files.js')).uploadDialog({ contactId: c.contact_id, caseId: c.id, checklistItemId: i.id, docType: (i.label || '').split(/[(:;]/)[0].trim().slice(0, 120), category: i.stage === 'forms' ? 'forms' : 'documents' }, async () => { if (i.status === 'todo') await put({ status: 'done' }); reload(cur); }));
    });
    body.querySelectorAll('[data-open]').forEach((b) => (b.onclick = async () => (await import('./files.js')).openDoc(b.dataset.open)));
    body.querySelectorAll('[data-pdf]').forEach((b) => (b.onclick = () => window.open(b.dataset.pdf, '_blank', 'noopener')));
    body.querySelectorAll('[data-fill]').forEach((b) => (b.onclick = async () => (await import('./views/ircc-fill.js')).startForm(c.contact_id, c.id, b.dataset.fill)));
    body.querySelectorAll('[data-blank]').forEach((b) => (b.onclick = async () => { b.disabled = true; try { await (await import('./views/forms.js')).saveForm(b.dataset.blank, c.contact_id); } catch (e) { fail(e); } b.disabled = false; }));
    const make = async (items) => { const open = x.lists.find((l) => l.stage !== 'approved' && l.case_checklist_items?.some((i) => i.program_key)) || x.lists.find((l) => l.stage !== 'approved');
      await rpc('start_program_checklist', { p_case: c.id, p_list: open?.id || null, p_items: items }); window.dispatchEvent(new Event('refresh-counts')); toast(items ? 'Added to the list' : 'Document list ready'); reload(cur); };
    body.querySelectorAll('[data-make]').forEach((b) => (b.onclick = async () => { b.disabled = true; try { await make(b.dataset.make ? b.dataset.make.split(',') : null); } catch (e) { fail(e); b.disabled = false; } }));
  };
  const listPart = (rows, lacking, what) => `${rows.length ? rows.map(drow).join('') : lacking.length ? '' : `<div class="empty" style="padding:16px">No ${what} on the list.</div>`}
    ${lacking.length ? `<div class="alert info" style="margin:14px 0 0"><b>${x.items.length ? `${lacking.length} ${what} this program usually needs ${lacking.length > 1 ? 'are' : 'is'} not on the case list:` : `This program usually needs ${lacking.length} ${what}:`}</b>
      <div style="margin:8px 0">${lacking.map((d) => `<div class="row" style="justify-content:space-between;gap:10px;padding:4px 0"><span>${esc(d.t)}</span>${edit && x.items.length ? `<button class="btn btn-sm" data-make="${d.id}">${icon('plus')} Add</button>` : ''}</div>`).join('')}</div>
      ${edit ? `<button class="btn btn-gold btn-sm" data-make="${x.items.length ? lacking.map((d) => d.id).join(',') : ''}">${x.items.length ? 'Add all of these' : 'Make the document and form list'}</button>` : ''}</div>` : ''}`;
  const card = (title, sub, html, right = '') => `<div class="card"><div class="card-h"><h3>${title}</h3>${right || (sub ? `<small class="dk-muted">${sub}</small>` : '')}</div><div class="card-b" style="padding-top:2px">${html}</div></div>`;

  const DRAW = {
    sum: () => { const fl = checkFlags(x);
      body.innerHTML = `${card(`${icon('alert')} Needs attention`, fl.length ? `${fl.length} thing${fl.length > 1 ? 's' : ''}` : '', fl.length ? fl.map((f, i) => `<div class="pc-flag ${f.level}">${icon('alert')}<span>${esc(f.text)}</span>${f.go === 'sum' ? '' : `<button class="btn btn-sm" data-f="${i}">Open</button>`}</div>`).join('') : '<div class="empty" style="padding:16px">Nothing needs attention.</div>')}
        <div class="card" style="margin-top:18px"><div class="card-b"><div class="pc-sum">${SEC().filter(([, , m]) => m).map(([k, l, m]) => `<button data-go="${k}"><b>${m[0]} / ${m[1]}</b><span>${l}</span><div class="cv-bar" style="margin:8px 0 0"><i style="width:${m[1] ? Math.round((m[0] / m[1]) * 100) : 0}%"></i></div></button>`).join('')}</div></div></div>
        ${p.content.notes?.length ? `<div style="margin-top:18px">${card(`${icon('info')} Good to know`, '', `<ul style="margin:6px 0;padding-left:20px;line-height:1.6">${p.content.notes.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`)}</div>` : ''}`;
      body.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => show(fl[+b.dataset.f].go))); body.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => show(b.dataset.go))); },
    assess: async () => (await import('./program-assess.js')).assessSection(body, x, { reload, go: show }),
    elig: () => { body.innerHTML = card('Who can apply', 'The RCIC decides if the client is eligible', p.content.elig.map((i) => qrow(i, YN)).join(''), fillBtn(p.content.elig)); wireQ(); wireFill(p.content.elig, 'elig'); },
    adm: () => { body.innerHTML = card('Admissibility check', '“Yes” means there is a concern to deal with first', (shared.adm || []).map((i) => qrow(i, AY)).join(''), fillBtn(shared.adm || [])); wireQ(); wireFill(shared.adm || [], 'adm'); },
    home: () => { body.innerHTML = card('Proof they will go home', '', `<p class="dk-muted" style="margin:4px 0">Officers look at the length of stay, means of support, ties to the home country, purpose of the trip, credibility of the documents and past compliance. No single document is enough.</p>${(shared.home || []).map((i) => qrow(i, HX)).join('')}`); wireQ(); },
    docs: () => { const l = x.lists[0]; body.innerHTML = card('Documents', '', listPart(docs(), missD, `document${missD.length === 1 ? '' : 's'}`), l ? `<a class="btn btn-sm" href="#/checklists/${l.id}">${icon('checksq')} Checklist, client requests and RCIC review</a>` : ''); wireD(); },
    forms: () => { body.innerHTML = card('IRCC forms', 'Always IRCC’s current edition', listPart(forms(), missF, `form${missF.length === 1 ? '' : 's'}`)); wireD(); },
    info: async () => { body.innerHTML = `<div class="card" id="pcInfo" hidden></div><div id="pcInfo2" style="margin-top:18px">${card('Information to collect', 'Tick what you have. Answers go in the client’s profile', (shared.info || []).map((i) => qrow(i, HX)).join(''))}</div>`; wireQ(); await (await import('./app-info.js')).appInfoPanel(body.querySelector('#pcInfo'), c); },
    money: () => { const m = x.answers.money?.data || {}, src = x.sources.find((s) => s.key === money.k);
      body.innerHTML = card(esc(money.t), '', `<div class="pc-money"><table><thead><tr><th>Family size</th><th>CAD</th></tr></thead><tbody>${money.a.map((v, i) => `<tr><td>${i + 1}</td><td>${cadn(v)}</td></tr>`).join('')}<tr><td>${money.a.length + 1} or more</td><td>+ ${cadn(money.x)} each</td></tr></tbody></table>
        <div><div class="field"><label>Family size</label><input class="input" id="mS" type="number" min="1" max="20" value="${m.size || 1}" style="max-width:160px" ${edit ? '' : 'disabled'}></div><div class="field"><label>${esc(money.l)}</label><input class="input" id="mA" type="number" min="0" step="100" value="${m.amount ?? ''}" style="max-width:220px" ${edit ? '' : 'disabled'}></div><p id="mR" role="status" style="font-weight:600"></p></div></div>
        <p class="dk-muted" style="font-size:13px">${esc(money.n)}${src ? ` <a href="${esc(src.url)}" target="_blank" rel="noopener">${esc(src.title)} (IRCC)</a>` : ''}</p>`);
      const S = body.querySelector('#mS'), A = body.querySelector('#mA'), go = () => { const s = Math.max(1, Math.min(20, parseInt(S.value, 10) || 1)), r = moneyResult(money, s, A.value === '' ? '' : +A.value), o = body.querySelector('#mR'); o.textContent = r.msg; o.style.color = r.ok == null ? '#344054' : r.ok ? '#067647' : '#B42318'; body.querySelectorAll('.pc-money tbody tr').forEach((tr, i) => tr.classList.toggle('hit', i === Math.min(s, money.a.length + 1) - 1)); return s; };
      S.oninput = A.oninput = go; S.onchange = A.onchange = async () => { await save('money', { data: { size: go(), amount: A.value === '' ? null : +A.value } }); pills(); }; go(); },
    fees: () => { body.innerHTML = `${p.content.fees?.length ? card('Government fees', 'Paid to IRCC, not our fees', `<ul style="margin:6px 0;padding-left:20px;line-height:1.7">${p.content.fees.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`) : ''}
        <div style="margin-top:18px">${card('Official IRCC pages behind this list', '', sourceRows(x.sources, rcic) + (p.check_at ? `<p style="font-size:13px;margin:10px 0 0"><b>Last comparison (${fmtDate(p.check_at)}):</b> ${esc(p.check_note || '')}</p>` : ''), `<a class="btn btn-sm" href="#/programs/${p.id}">${icon('pen')} ${rcic ? 'Update this list' : 'See the whole list'}</a>`)}</div>`; wireSources(body, () => reload(cur)); },
  };
  const show = (k) => { cur = k; pills(); Promise.resolve(DRAW[k]()).catch(fail); };
  box.querySelector('#pcPick')?.addEventListener('click', () => pickProgram(c, p.id, reload).catch(fail));
  box.querySelector('#pcSent')?.addEventListener('click', () => import('./case-stage.js').then((m) => m.setStage(c, 'submitted')).catch(fail));
  box.querySelector('#pcPrint').onclick = () => printCheck(x, { docs: docs(), forms: forms(), money });
  show(cur);
  return { show };
}
const AUTO = new Set(['IMM5476', 'IMM5670', 'IMM5406', 'IMM5669', 'IMM5532', 'IMM1344']);   // same list as views/forms.js AUTO_FILL

/** The official pages: when each was read, what changed, and the RCIC's confirmation. */
export const sourceRows = (list, rcic) => list.map((s) => `<div class="pc-src"><a href="${esc(s.url)}" target="_blank" rel="noopener" style="font-weight:600">${esc(s.title)}</a>
  <span>${s.error ? '<span class="cv-chip hi">Could not be read</span>' : s.checked_at ? `read ${fmtDate(s.checked_at)}${s.as_of ? ` · IRCC updated it ${fmtDate(s.as_of)}` : ''}` : 'not read yet'}</span>
  ${srcChanged(s) ? `<span class="cv-chip hi">Changed ${fmtDate(s.changed_at)}</span><span style="flex-basis:100%">${esc(s.change_note || '')}</span>` : `<span class="dk-muted">compared ${fmtDate(s.reviewed_at)}${s.reviewed_by ? ` by ${esc(staffName(s.reviewed_by))}` : ''}</span>`}
  ${rcic ? `<button class="btn btn-sm" data-rev="${esc(s.key)}" style="margin-left:auto">${icon('check')} I checked this today</button>` : ''}</div>`).join('');
export const wireSources = (box, done) => box.querySelectorAll('[data-rev]').forEach((b) => (b.onclick = async () => { b.disabled = true; try { await rpc('ircc_source_reviewed', { p_keys: [b.dataset.rev] }); toast('Recorded'); done(); } catch (e) { fail(e); b.disabled = false; } }));

async function pickProgram(c, now, reload) {
  const list = await listPrograms();
  modal({ title: now ? 'Change the program' : 'Choose the program', icon: 'route', sub: 'The list of questions, documents and forms follows the program.', wide: true,
    body: `<div class="field"><input class="input" id="pq" type="search" placeholder="Search: super visa, study, citizenship…" aria-label="Search programs"></div><div class="pc-pick"></div>
      <label class="check" style="margin-top:10px"><input type="checkbox" id="pt" ${!c.application_type || c.application_type === 'Other' ? 'checked' : ''}><span>Also set the case's application type to match <b id="ptn"></b></span></label>${now ? '<p class="dk-muted" style="font-size:13px;margin:8px 0 0">Your answers for the current program are kept, in case you change back. Documents already on the case list stay.</p>' : ''}`,
    onOpen: (m) => { let sel = now; const box = m.querySelector('.pc-pick');
      const lab = () => { sel = m.querySelector('input[name=pp]:checked')?.value || sel; const t = list.find((p) => p.id === sel)?.app_type; m.querySelector('#pt').closest('label').hidden = !t || t === c.application_type; m.querySelector('#ptn').textContent = t ? `(${t})` : ''; m.dataset.sel = sel || ''; };
      const draw = () => { const q = m.querySelector('#pq').value.toLowerCase(), hit = list.filter((p) => `${p.name} ${p.grp} ${p.app_type || ''}`.toLowerCase().includes(q)), mine = hit.filter((p) => p.app_type && p.app_type === c.application_type), rest = hit.filter((p) => !mine.includes(p));
        const row = (p) => `<label><input type="radio" name="pp" value="${p.id}" ${p.id === sel ? 'checked' : ''}> ${esc(p.name)}${p.status === 'open' ? '' : statusChip(p.status)}</label>`;
        box.innerHTML = (mine.length ? `<h4>For ${esc(c.application_type)}</h4>${mine.map(row).join('')}` : '') + [...new Set(rest.map((p) => p.grp))].map((g) => `<h4>${esc(g)}</h4>${rest.filter((p) => p.grp === g).map(row).join('')}`).join('') || '<div class="empty">No program matches.</div>'; };
      m.querySelector('#pq').oninput = draw; box.onchange = lab; draw(); lab(); },
    actions: [{ label: 'Cancel' }, { label: 'Use this program', cls: 'btn-gold', onClick: async (m) => {
      const id = m.dataset.sel, p = list.find((y) => y.id === id); if (!p) throw new Error('Choose a program.');
      const type = m.querySelector('#pt').checked && !m.querySelector('#pt').closest('label').hidden && APP_TYPES.includes(p.app_type) ? { application_type: p.app_type } : {};
      const { data, error } = await db.from('cases').update({ program: id, ...type }).eq('id', c.id).select('id'); if (error) throw error; if (!data.length) throw new Error('You can’t change this case.');
      c.program = id; toast(`Program: ${p.name}`); if (type.application_type) { c.application_type = type.application_type; window.dispatchEvent(new Event('crm-changed')); } else reload('sum');
    } }] });
}

function printCheck(x, { docs, forms, money }) {
  const A = { y: 'Yes', n: 'No', u: 'Not sure', h: x.sent ? 'Filed' : 'Have it', x: x.sent ? 'Not filed' : 'Need it', a: 'Not needed' }, D = { done: 'h', todo: 'x', na: 'a' }, { p, shared, c } = x;
  const tb = (t, rows) => (rows.length ? `<h2>${t}</h2><table>${rows.map(([l, v, n]) => `<tr><td>${esc(l)}${n ? `<br><i>${esc(n)}</i>` : ''}</td><td>${esc(v || '')}</td></tr>`).join('')}</table>` : ''), q = (l) => l.map((i) => [`${i.h ? `${i.h}: ` : ''}${i.t}`, A[x.answers[i.id]?.value], x.answers[i.id]?.note]), dl = (l) => l.map((i) => [i.label, A[D[i.status]], i.note]);
  const m = x.answers.money?.data, w = window.open('', '_blank'); if (!w) return toast('Allow pop-ups for this site to print', true);
  w.document.write(`<!DOCTYPE html><meta charset="utf-8"><title>${esc(c.case_number)} program check</title><style>body{font:13px/1.45 system-ui,sans-serif;color:#1C2333;max-width:800px;margin:24px auto;padding:0 16px}h1{font-size:19px;color:#0B2A5C;margin:0 0 2px}h2{font-size:14px;color:#0B2A5C;margin:18px 0 4px}table{width:100%;border-collapse:collapse}td{border-bottom:1px solid #ddd;padding:5px 4px;vertical-align:top}td:last-child{width:90px;font-weight:600}tr{break-inside:avoid}</style>
    <h1>${esc(p.name)}</h1><div>${esc(c.case_number)} · ${esc(c.contacts?.full_name || '')} · ${fmtDate(today())} · GRACEFUL Immigration Consultant Inc.</div>
    ${tb('Eligibility', q(p.content.elig))}${tb('Admissibility (yes means a concern)', q(shared.adm || []))}${p.content.home ? tb('Proof they will go home', q(shared.home || [])) : ''}${money && m ? tb(money.t, [[moneyResult(money, m.size, m.amount ?? '').msg, `Family of ${m.size}`]]) : ''}${tb('Documents', dl(docs))}${tb('Forms', dl(forms))}${tb('Information to collect', q(shared.info || []))}${tb('Government fees', (p.content.fees || []).map((f) => [f, '']))}
    <p style="margin-top:18px;color:#667085">Internal working checklist. Rules, forms and fees change: confirm on the official IRCC page before filing.</p>`);
  w.document.close(); w.focus(); setTimeout(() => w.print(), 300);
}
