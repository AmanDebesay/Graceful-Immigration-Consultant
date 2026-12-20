// Pathway assessments: the RCIC's route assessment (Pathway map tool) for each client, saved to the client file.
import { db, state, can, esc, icon, fmtDate, timeAgo, staffName, modal, fail, rpc, toast, kpis, pctChange, pager as pagerOf } from '../core.js';
import { contactsList, contactOptions, clearFinCache } from '../fin.js';

export const PA_BADGE = (s) => s === 'final' ? '<span class="badge b-GREEN">Final</span>' : '<span class="badge b-gold">Draft</span>';

// Start a new assessment. It can also be the client's intake: choose "New client" and the contact is created here.
// After the Initial Consultation Agreement is signed, it links to that agreement.
export async function startPathway({ contactId, caseId, agreementId, newClient = false } = {}) {
  const contacts = await contactsList();
  modal({
    title: 'New pathway assessment',
    body: `<div class="field"><label>Client</label><select class="input" id="c">${contactOptions(contacts, newClient ? null : contactId)}<option value="__new" ${newClient ? 'selected' : ''}>＋ New client (take their intake now)</option></select></div>
      <div id="nc" hidden>
        <div class="row-2"><div class="field"><label>First name *</label><input class="input" id="nf"></div><div class="field"><label>Last name *</label><input class="input" id="nl"></div></div>
        <div class="row-2"><div class="field"><label>Email</label><input class="input" id="ne" type="email"></div><div class="field"><label>Phone</label><input class="input" id="np" type="tel"></div></div>
        <div class="row-2"><div class="field"><label>Date of birth</label><input class="input" id="nd" type="date"></div>
          <div class="field"><label>How they reached us</label><select class="input" id="ns"><option value="phone">Phone call</option><option value="walk-in">Walk-in</option><option value="referral">Referral</option><option value="whatsapp">WhatsApp</option><option value="social">Social media</option><option value="website">Website</option><option value="other">Other</option></select></div></div>
        <div class="alert info" style="margin:0 0 12px">You can take the intake now. Give advice only after the client signs the Initial Consultation Agreement.</div>
      </div>
      <div id="ex"><div class="row-2"><div class="field"><label>Case (optional)</label><select class="input" id="k"></select></div>
      <div class="field"><label>Agreement</label><select class="input" id="g"></select></div></div>
      <div id="warn"></div></div>`,
    onOpen: (m) => {
      const load = async () => {
        const cid = m.querySelector('#c').value, isNew = cid === '__new';
        m.querySelector('#nc').hidden = !isNew; m.querySelector('#ex').hidden = isNew;
        if (isNew) { m.querySelector('#nf').focus(); return; }
        const [{ data: cs }, { data: ags }] = await Promise.all([
          cid ? db.from('cases').select('id, case_number, title').eq('contact_id', cid) : { data: [] },
          cid ? db.from('agreements').select('id, number, type, status').eq('contact_id', cid).in('type', ['consultation', 'retainer']).neq('status', 'void').order('created_at', { ascending: false }) : { data: [] }]);
        m.querySelector('#k').innerHTML = '<option value="">None</option>' + (cs || []).map((x) => `<option value="${x.id}" ${x.id === caseId ? 'selected' : ''}>${esc(x.case_number)} · ${esc(x.title)}</option>`).join('');
        const signed = (ags || []).filter((a) => a.status === 'signed');
        const pick = agreementId || signed.find((a) => a.type === 'consultation')?.id || signed[0]?.id;
        m.querySelector('#g').innerHTML = (ags || []).map((a) => `<option value="${a.id}" ${a.id === pick ? 'selected' : ''}>${esc(a.number)} · ${a.type === 'consultation' ? 'Consultation' : 'Retainer'} · ${esc(a.status)}</option>`).join('') + `<option value="" ${pick ? '' : 'selected'}>Not linked</option>`;
        m.querySelector('#warn').innerHTML = cid && !signed.length
          ? '<div class="alert err" style="margin:0">No signed consultation or retainer agreement for this client yet. You can take the intake now, but the Code requires a written agreement before you give advice, so get the Initial Consultation Agreement signed first.</div>' : '';
      };
      m.querySelector('#c').onchange = load; load();
    },
    actions: [{ label: 'Cancel' }, { label: 'Start assessment', cls: 'btn-primary', onClick: async (m) => {
      const v = (q) => m.querySelector(q).value.trim();
      let contact_id = v('#c'), row = { case_id: v('#k') || null, agreement_id: v('#g') || null };
      if (contact_id === '__new') {
        if (!v('#nf') || !v('#nl')) throw new Error('Enter the client\'s first and last name.');
        const { data: c, error: ce } = await db.from('contacts').insert({ full_name: `${v('#nf')} ${v('#nl')}`, email: v('#ne').toLowerCase() || null, phone: v('#np') || null,
          date_of_birth: v('#nd') || null, source: v('#ns'), assigned_to: state.profile.id, created_by: state.profile.id }).select('id').single();
        if (ce) throw new Error(ce.code === '23505' ? 'A client with this email already exists. Choose them from the list instead.' : ce.message);
        clearFinCache();
        contact_id = c.id; row = { case_id: null, agreement_id: null };
      }
      if (!contact_id) throw new Error('Choose a client.');
      const { data, error } = await db.from('pathway_assessments').insert({ contact_id, ...row }).select('id').single();
      if (error) throw error;
      location.hash = `#/pathways/${data.id}`;
    } }],
  });
}

// A short, plain-language summary for the client, drafted from the results: the best option, why, and what happens next.
// The tool's notes are written for the RCIC, so only lines that suit a client are kept, and "the client" becomes "you".
const STAFF_ONLY = /retainer|your client|conflict|^(enter|add|record|confirm|check the noc|calculate)\b|before (advising|quoting)|give the client|in writing|declared and examined|secondary source|one source/i;
const toClient = (t) => String(t).replace(/\bThe client’s\b|\bThe client's\b/g, 'Your').replace(/\bthe client’s\b|\bthe client's\b/g, 'your')
  .replace(/\bThe client (holds|has|is|was|meets|appears)\b/g, (m, v) => `You ${({ holds: 'hold', has: 'have', is: 'are', was: 'were', meets: 'meet', appears: 'appear' })[v]}`)
  .replace(/\bthe client\b/g, 'you').replace(/\bThe client\b/g, 'You').replace(/\bThe couple live\b/g, 'You and your partner live').replace(/^Appears to\b/, 'You appear to');
const forClient = (a, n) => (a || []).filter((x) => x && !STAFF_ONLY.test(x)).slice(0, n).map((x) => `• ${toClient(x)}`);
const KEY_FACTS = [[/^Where is the client now/, ''], [/^Main goal/, 'Goal: '], [/^Relationship to a Canadian/, ''], [/^Sponsor/, 'Sponsor: '], [/^Current status|^Status in Canada|^Immigration status/i, 'Status: ']];
export function draftSummary(r, first = '', facts = []) {
  const ranked = r?.ranked || [];
  if (!ranked.length) return '';
  const top = ranked.find((x) => x.tier === 'rec') || ranked.find((x) => x.tier === 'poss');
  const others = ranked.filter((x) => x !== top && (x.tier === 'rec' || x.tier === 'poss')).slice(0, 3).map((x) => x.name);
  const urgent = (r?.flags || []).filter((f) => f.sev === 'urgent').map((f) => f.t || f.title);
  const out = [first ? `Dear ${first},` : 'Dear client,', ''];
  if (!top) {
    out.push('Thank you for meeting with us. Based on what you told us, we did not find an immigration option that is open to you right now.',
      'We will review your situation in more detail and contact you about what could change and when.');
  } else {
    out.push(`Thank you for meeting with us. Based on what you told us, the option that ${top.tier === 'rec' ? 'fits your situation best' : 'looks most promising'} is: ${top.name}.`);
    if (top.blurb) out.push('', toClient(top.blurb));
    const why = forClient(top.why, 3);
    if (!why.length) {
      const told = KEY_FACTS.map(([re, label]) => { const f = (facts || []).find(([q, v]) => re.test(q) && v); return f ? label + f[1] : ''; }).filter(Boolean);
      if (told.length) why.push(`• It matches what you told us: ${told.join(' · ')}.`);
    }
    out.push('', 'Why we recommend it:', ...why,
      `• It is the strongest match of the ${ranked.length} options we checked against your answers.`);
    const risks = forClient(top.risks, 2);
    if (risks.length) out.push('', 'What to keep in mind:', ...risks);
    const next = forClient(top.next, 2);
    out.push('', 'Next steps:', ...next, '• We will confirm the plan with you and send you a document checklist.');
    if (others.length) out.push('', `Other options we also looked at: ${others.join('; ')}.`);
  }
  if (urgent.length) out.push('', 'Time-sensitive:', ...urgent.slice(0, 3).map((x) => `• ${toClient(x)}`));
  out.push('', 'This summary is based on the information you gave us. If anything changes, please tell us, because the best option may change too.');
  return out.join('\n');
}

// Who may delete: drafts with pathway.edit, final assessments only with pathway.finalize (the RCIC).
export const canDeletePathway = (p) => (p.status === 'final' ? can('pathway.finalize') : can('pathway.edit'));
/** Asks for confirmation (and a reason for a final assessment), deletes it, and resolves true when deleted. */
export function deletePathway(p) {
  const final = p.status === 'final';
  return new Promise((resolve) => {
    modal({
      title: `Delete ${p.number}`,
      body: `<p style="margin-bottom:10px">Delete pathway assessment <b>${esc(p.number)}</b>${p.client ? ` for <b>${esc(p.client)}</b>` : ''}? Its answers and summary are removed and this can't be undone. The client's contact file stays.</p>
        ${final ? `<div class="alert warn" style="margin-bottom:10px">This assessment is <b>final</b> and part of the client file. The deletion and your reason are kept in the audit log.</div>` : ''}
        <div class="field"><label>Reason${final ? '' : ' (optional)'}</label><input class="input" id="pdr" placeholder="e.g. Duplicate, entered for the wrong client, test"></div>`,
      actions: [{ label: 'Cancel', onClick: () => resolve(false) }, { label: 'Delete', cls: 'btn-danger', onClick: async (m) => {
        const reason = m.querySelector('#pdr').value.trim();
        if (final && !reason) throw new Error('Give a reason for deleting a final assessment.');
        await rpc('delete_pathway_assessment', { p_id: p.id, p_reason: reason || null });
        toast(`${p.number} deleted`); resolve(true);
      } }],
    });
  });
}
/** Wires the delete buttons in a table made by pathwayRows. */
export function wirePathwayDelete(box, onDeleted) {
  box.querySelectorAll('[data-padel]').forEach((b) => (b.onclick = async (e) => {
    e.stopPropagation();
    if (await deletePathway({ id: b.dataset.padel, number: b.dataset.num, status: b.dataset.st, client: b.dataset.client })) (onDeleted ? onDeleted() : b.closest('tr').remove());
  }));
}

// Table rows shared with the contact page.
export const pathwayRows = (list, withClient = true) => `<table class="t"><thead><tr><th>Number</th>${withClient ? '<th>Client</th>' : ''}<th>Top route</th><th>Urgent</th><th>Status</th><th>Updated</th><th>By</th><th></th></tr></thead><tbody>
  ${list.map((p) => `<tr class="click" onclick="if(!event.target.closest('[data-padel]'))location.hash='#/pathways/${p.id}'"><td><b>${esc(p.number)}</b></td>
    ${withClient ? `<td>${esc(p.contacts?.full_name || '—')}</td>` : ''}<td style="max-width:300px">${esc(p.top_route || '—')}</td>
    <td>${p.urgent_flags ? `<span class="badge b-RED">${p.urgent_flags}</span>` : '—'}</td><td>${PA_BADGE(p.status)}</td>
    <td title="${fmtDate(p.updated_at)}">${timeAgo(p.updated_at)}</td><td>${esc(staffName(p.updated_by || p.created_by))}</td>
    <td style="text-align:right">${canDeletePathway(p) ? `<button class="btn btn-ghost btn-sm" data-padel="${p.id}" data-num="${esc(p.number)}" data-st="${p.status}" data-client="${esc(p.contacts?.full_name || '')}" title="Delete" aria-label="Delete ${esc(p.number)}">${icon('trash')}</button>` : ''}</td></tr>`).join('')}</tbody></table>`;

export async function render(el) {
  const PA_CSS = `<style id="paCss">
.pa-w{display:grid;grid-template-columns:minmax(0,1fr) 330px;gap:18px;align-items:start}@media (max-width:1250px){.pa-w{grid-template-columns:1fr}}
.pa-tb{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:14px}.pa-tb .grow{flex:1}
.pa-t{min-width:1020px}.pa-t td b{color:#0F1B33}.pa-t td:nth-child(2){white-space:nowrap}.pa-t td small{display:block;color:#5B6678;font-size:12.5px;margin-top:1px}
.pa-rt{display:flex;gap:10px;align-items:flex-start;min-width:230px;max-width:340px}.pa-rt svg{width:22px;height:22px;color:#1F56D0;flex:none;margin-top:1px}.pa-rt span{font-weight:700;color:#0F1B33}
.pa-by{display:flex;gap:8px;align-items:center;white-space:nowrap}.pa-by i{width:30px;height:30px;border-radius:50%;background:#E0EAFF;color:#1C46A8;display:grid;place-items:center;font-style:normal;font-size:11px;font-weight:800}
.pa-t th.srt{cursor:pointer;user-select:none;white-space:nowrap}.pa-t th.srt::after{content:' ⇅';color:#98A2B3}
.pa-side{display:flex;flex-direction:column;gap:16px}
.pa-p{background:#fff;border:1px solid #E1E6EF;border-radius:18px;padding:16px 18px;box-shadow:0 1px 2px rgba(17,26,44,.05),0 12px 28px -20px rgba(17,26,44,.35)}
.pa-p h3{margin:0 0 12px;font:800 16px var(--sans);color:#0F1B33;letter-spacing:0;text-transform:none;display:flex;gap:8px;align-items:center}.pa-p h3 svg{width:20px;height:20px;color:#E8912D}
.pa-hd{background:linear-gradient(135deg,#0E2A5E,#1C46A8);color:#fff;border-color:#1C46A8}.pa-hd h3{color:#fff}.pa-hd h3 svg{color:#F0C060}
.pa-li{display:flex;flex-direction:column;gap:8px;margin-bottom:12px}.pa-li button{display:flex;gap:10px;align-items:center;text-align:left;border:0;background:rgba(255,255,255,.1);color:#fff;border-radius:10px;padding:9px 10px;font:inherit;font-size:13px;cursor:pointer}.pa-li button:hover{background:rgba(255,255,255,.18)}.pa-li svg{width:17px;height:17px;color:#F0C060;flex:none}
.pa-dn{display:flex;flex-direction:column;gap:14px;align-items:center}.pa-dn .r{position:relative;width:128px;height:128px;flex:none}.pa-dn svg{width:100%;height:100%;transform:rotate(-90deg)}
.pa-dn .r div{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center}.pa-dn .r b{font-size:26px;font-weight:800;color:#0F1B33;line-height:1}.pa-dn .r small{font-size:11.5px;color:#5B6678;font-weight:600}
.pa-lg{width:100%;display:flex;flex-direction:column;gap:7px;min-width:0}.pa-lg div{display:grid;grid-template-columns:10px minmax(0,1fr) auto;gap:8px;align-items:center;font-size:12.5px;color:#1F2937}.pa-lg i{width:10px;height:10px;border-radius:50%}.pa-lg span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}.pa-lg em{font-style:normal;font-weight:700;white-space:nowrap}
.pa-menu{position:absolute;right:0;top:calc(100% + 6px);z-index:30;background:#fff;border:1px solid #E4E8EF;border-radius:12px;box-shadow:0 18px 40px -16px rgba(15,27,51,.4);padding:6px;min-width:200px;text-align:left}
.pa-menu a,.pa-menu button{display:flex;gap:8px;align-items:center;width:100%;border:0;background:none;padding:9px 10px;border-radius:8px;font:inherit;font-size:13.5px;color:#1F2937;cursor:pointer;text-decoration:none}.pa-menu a:hover,.pa-menu button:hover{background:#F2F6FF}.pa-menu svg{width:16px;height:16px;color:#475467}
</style>`;
  let tab = 'all', q = '', fRoute = '', fBy = '', fPer = 'all', sort = ['up', -1];
  const sel = new Set();
  el.innerHTML = `${PA_CSS}<div id="paK"></div><div class="pa-w"><div style="min-width:0">
      <div class="pa-tb"><div class="seg" id="seg"></div><div class="grow"></div>
        <a class="btn" href="/app/tools/pathway-map.html" target="_blank" rel="noopener">${icon('external')} Open tool on its own</a>
        ${can('pathway.edit') ? `<button class="btn btn-primary" id="new">${icon('plus')} New pathway assessment</button>` : ''}<button class="btn" id="paX">${icon('download')} Export</button></div>
      <div class="alert info">Use this as the client's intake too: choose <b>New client</b> and the client file is created for you. Give advice after the Initial Consultation Agreement is signed. Answers save to the client file as you go; the RCIC marks the assessment <b>final</b> once reviewed.</div>
      <div class="fl-row"><div class="fl-s">${icon('search')}<input class="input" id="paQ" placeholder="Search by name, number or pathway…" autocomplete="off"></div>
        <select class="input" id="paR"><option value="">All pathways</option></select><select class="input" id="paB"><option value="">All assessors</option></select>
        <select class="input" id="paD" title="By the date it was last updated"><option value="all">All time</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last 12 months</option></select></div>
      <div class="card"><div class="table-wrap" id="list"></div><div id="paPg"></div></div></div>
    <aside class="pa-side" id="paSide"></aside></div>`;
  el.querySelector('#new')?.addEventListener('click', () => startPathway().catch(fail));
  const [{ data, error }, { data: cs }] = await Promise.all([
    db.from('pathway_assessments').select('id, number, status, top_route, urgent_flags, case_id, contact_id, created_at, updated_at, updated_by, created_by, contacts(full_name, email)').order('updated_at', { ascending: false }).limit(2000),
    db.from('cases').select('contact_id').limit(5000)]);
  if (error) { el.querySelector('#list').innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
  const all = data || [], withCase = new Set((cs || []).map((c) => c.contact_id));
  const conv = (p) => !!p.case_id || withCase.has(p.contact_id);
  const RICON = [[/refug|protect|asylum|\birb\b|\brpd\b|\brad\b/i, 'shield', 'Refugee & protection'], [/h&c|humanit/i, 'heart', 'Humanitarian (H&C)'], [/citizen/i, 'flag', 'Citizenship'],
    [/visit|trv|super ?visa|\beta\b/i, 'send', 'Visitor visa (TRV)'], [/study|student/i, 'book', 'Study permit'], [/work|lmia|owp|pgwp|employ/i, 'briefcase', 'Work permit'],
    [/spous|partner|common.?law|parent|grandparent|child|famil|sponsor/i, 'users', 'Family sponsorship'], [/express|pnp|nomin|permanent|\bpr\b|skilled|economic/i, 'award', 'Permanent residence'],
    [/appeal|refus|judicial|reconsider/i, 'scale', 'Refusal / appeal']];
  const cat = (p) => RICON.find(([re]) => re.test(p.top_route || ''));
  const ric = (p) => (cat(p) || [0, 'route'])[1];
  const routeName = (p) => (cat(p) || [0, 0, ''])[2] || String(p.top_route || '').trim() || '—';
  const who = (p) => p.updated_by || p.created_by;
  const routes = [...new Set(all.map(routeName).filter((r) => r !== '—'))].sort(), bys = [...new Set(all.map(who).filter(Boolean))];
  el.querySelector('#paR').innerHTML += routes.map((r) => `<option>${esc(r)}</option>`).join('');
  el.querySelector('#paB').innerHTML += bys.map((b) => `<option value="${b}">${esc(staffName(b))}</option>`).join('');

  // figures
  const n = all.length, drafts = all.filter((p) => p.status === 'draft'), finals = all.filter((p) => p.status === 'final'), urgent = all.filter((p) => p.urgent_flags > 0), cv = all.filter(conv);
  const m0 = new Date(); m0.setDate(1); m0.setHours(0, 0, 0, 0); const m1 = new Date(m0); m1.setMonth(m1.getMonth() - 1);
  const tm = all.filter((p) => new Date(p.created_at) >= m0).length, lm = all.filter((p) => new Date(p.created_at) >= m1 && new Date(p.created_at) < m0).length, ch = pctChange(tm, lm);
  const pc = (x) => (n ? `${Math.round((x / n) * 100)}% of total` : '—');
  el.querySelector('#paK').innerHTML = kpis([
    { icon: 'layers', label: 'Total assessments', value: n, tone: 'blue', ...(ch == null ? { note: `${tm} new this month` } : { note: `${ch >= 0 ? '+' : ''}${ch}% from last month`, up: ch >= 0, down: ch < 0 }) },
    { icon: 'clock', label: 'Draft', value: drafts.length, tone: 'amber', note: pc(drafts.length), key: 'draft' },
    { icon: 'check', label: 'Final', value: finals.length, tone: 'green', note: pc(finals.length), key: 'final' },
    { icon: 'alert', label: 'Urgent flags', value: urgent.length, tone: 'red', note: urgent.length ? 'need a quick look' : 'none', warn: !!urgent.length, key: 'urgent' },
    { icon: 'users', label: 'Converted to case', value: cv.length, tone: 'purple', note: n ? `${Math.round((cv.length / n) * 100)}% conversion rate` : '—' }]);
  el.querySelectorAll('[data-kp]').forEach((t) => (t.onclick = () => { tab = tab === t.dataset.kp ? 'all' : t.dataset.kp; draw(); }));

  // side panels: what needs attention (from the records, no AI) and assessments by top pathway
  const finalNoCase = finals.filter((p) => !conv(p)), oldDraft = drafts.filter((p) => (Date.now() - new Date(p.updated_at)) / 864e5 > 14);
  const att = [[drafts.length, `${drafts.length} draft${drafts.length === 1 ? '' : 's'} to review and finalize`, 'draft'], [urgent.length, `${urgent.length} with urgent flags`, 'urgent'],
    [finalNoCase.length, `${finalNoCase.length} final, no case opened yet`, 'final'], [oldDraft.length, `${oldDraft.length} draft${oldDraft.length === 1 ? '' : 's'} not touched for 14+ days`, 'draft']].filter((x) => x[0]);
  const grp = {}; all.forEach((p) => { const r = routeName(p); grp[r] = (grp[r] || 0) + 1; });
  const top = Object.entries(grp).filter(([r]) => r !== '—').sort((a, b) => b[1] - a[1]), main = top.slice(0, 4), other = n - main.reduce((s, x) => s + x[1], 0);
  const segs = main.concat(other ? [['Other', other]] : []), COL = ['#1F6FEB', '#A259E6', '#F5B70A', '#22C55E', '#CBD2DC'], C = 2 * Math.PI * 40;
  let off = 0;
  const arcs = n ? segs.map(([, v], i) => { const len = (v / n) * C, a = `<circle cx="50" cy="50" r="40" fill="none" stroke="${COL[i]}" stroke-width="14" stroke-dasharray="${Math.max(0, len - 1).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}"/>`; off += len; return a; }).join('') : '<circle cx="50" cy="50" r="40" fill="none" stroke="#EEF1F5" stroke-width="14"/>';
  el.querySelector('#paSide').innerHTML = `<div class="pa-p pa-hd"><h3>${icon('sparkle')} Needs your attention</h3><div class="pa-li">${att.map(([, t, k]) => `<button data-go="${k}">${icon('checksq')}${esc(t)}</button>`).join('') || `<button disabled>${icon('check')} All caught up</button>`}</div>
      ${drafts.length && can('pathway.finalize') ? `<button class="btn" style="width:100%;justify-content:center" data-go="draft">Review drafts ${icon('arrowr')}</button>` : ''}</div>
    <div class="pa-p"><h3>${icon('route')} Assessments by top pathway</h3><div class="pa-dn"><div class="r"><svg viewBox="0 0 100 100" aria-hidden="true">${arcs}</svg><div><b>${n}</b><small>assessments</small></div></div>
      <div class="pa-lg">${segs.map(([r, v], i) => `<div><i style="background:${COL[i]}"></i><span title="${esc(r)}">${esc(r)}</span><em>${v} (${Math.round((v / n) * 100)}%)</em></div>`).join('') || '<div><span>No assessments yet</span></div>'}</div></div></div>`;
  el.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => { tab = b.dataset.go; draw(); }));

  const seg = el.querySelector('#seg');
  seg.onclick = (e) => { const k = e.target.closest('[data-k]')?.dataset.k; if (k) { tab = k; draw(); } };
  const on = (id, ev, fn) => { el.querySelector(id)[ev] = (e) => { fn(e.target.value); draw(); }; };
  on('#paQ', 'oninput', (v) => (q = v.trim().toLowerCase())); on('#paR', 'onchange', (v) => (fRoute = v)); on('#paB', 'onchange', (v) => (fBy = v)); on('#paD', 'onchange', (v) => (fPer = v));
  const rows = () => { const since = fPer === 'all' ? '' : new Date(Date.now() - +fPer * 864e5).toISOString();
    const r = all.filter((p) => (tab === 'all' || (tab === 'urgent' ? p.urgent_flags > 0 : p.status === tab)) && (!fRoute || routeName(p) === fRoute) && (!fBy || who(p) === fBy) && (!since || p.updated_at >= since)
      && (!q || `${p.number} ${p.contacts?.full_name} ${p.contacts?.email} ${p.top_route}`.toLowerCase().includes(q)));
    const key = { num: (p) => p.number, cl: (p) => String(p.contacts?.full_name || '').toLowerCase(), st: (p) => p.status, up: (p) => p.updated_at };
    return r.sort((a, b) => (key[sort[0]](a) > key[sort[0]](b) ? 1 : key[sort[0]](a) < key[sort[0]](b) ? -1 : 0) * sort[1]); };
  const fmtWhen = (d) => { const x = new Date(d); return `${fmtDate(x.toLocaleDateString('en-CA'))}<small>${x.toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' })}</small>`; };
  const ini = (id) => esc(staffName(id).split(' ').map((w) => w[0]).join('').slice(0, 2));
  function draw() {
    seg.innerHTML = [['all', 'All', n], ['draft', 'Drafts', drafts.length], ['final', 'Final', finals.length], ['urgent', 'Urgent', urgent.length]].map(([k, l, c]) => `<button data-k="${k}" class="${tab === k ? 'on' : ''}">${l} (${c})</button>`).join('');
    el.querySelectorAll('[data-kp]').forEach((t) => t.classList.toggle('on', t.dataset.kp === tab));
    const list = rows(), box = el.querySelector('#list');
    if (!list.length) { box.innerHTML = `<div class="empty">${icon('route')}<div>${n ? 'No assessments match these filters.' : 'No pathway assessments yet.'}</div></div>`; el.querySelector('#paPg').innerHTML = ''; return; }
    box.innerHTML = `<table class="t pa-t"><thead><tr><th style="width:40px"><input type="checkbox" id="paAll" aria-label="Select all"></th><th class="srt" data-s="num">Number</th><th class="srt" data-s="cl">Client</th><th>Top route / pathway</th><th>Urgent</th><th class="srt" data-s="st">Status</th><th class="srt" data-s="up">Updated</th><th>By</th><th style="text-align:right">Actions</th></tr></thead><tbody id="paTb"></tbody></table>`;
    box.querySelectorAll('[data-s]').forEach((h) => (h.onclick = () => { sort = [h.dataset.s, sort[0] === h.dataset.s ? -sort[1] : (h.dataset.s === 'up' ? -1 : 1)]; draw(); }));
    box.querySelector('#paAll').onchange = (e) => { list.forEach((p) => (e.target.checked ? sel.add(p.id) : sel.delete(p.id))); box.querySelectorAll('[data-ck]').forEach((c) => (c.checked = e.target.checked)); };
    pagerOf(el.querySelector('#paPg'), list, (page) => {
      box.querySelector('#paTb').innerHTML = page.map((p) => { const rest = cat(p) ? String(p.top_route || '') : '';
        return `<tr class="click" data-id="${p.id}"><td><input type="checkbox" data-ck="${p.id}" ${sel.has(p.id) ? 'checked' : ''} aria-label="Select"></td><td><b>${esc(p.number)}</b></td>
        <td><b>${esc(p.contacts?.full_name || '—')}</b>${p.contacts?.email ? `<small>${esc(p.contacts.email)}</small>` : ''}</td>
        <td><div class="pa-rt">${icon(ric(p))}<div><span>${esc(routeName(p))}</span>${rest ? `<small>(${esc(rest)})</small>` : ''}</div></div></td>
        <td>${p.urgent_flags ? `<span class="badge b-RED">${icon('alert')} Yes${p.urgent_flags > 1 ? ` (${p.urgent_flags})` : ''}</span>` : '—'}</td>
        <td>${p.status === 'final' ? '<span class="badge b-GREEN dot">Final</span>' : '<span class="badge b-gold dot">Draft</span>'}${conv(p) ? '<small>case opened</small>' : ''}</td>
        <td style="white-space:nowrap">${fmtWhen(p.updated_at)}</td><td><span class="pa-by"><i>${ini(who(p))}</i>${esc(staffName(who(p)))}</span></td>
        <td style="text-align:right;position:relative"><button class="act" data-act="${p.id}" aria-label="Actions">${icon('dots')}</button></td></tr>`; }).join('');
      box.querySelectorAll('[data-ck]').forEach((c) => { c.onclick = (e) => e.stopPropagation(); c.onchange = () => (c.checked ? sel.add(c.dataset.ck) : sel.delete(c.dataset.ck)); });
      box.querySelectorAll('[data-act]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); rowMenu(b, all.find((x) => x.id === b.dataset.act)); }));
      box.querySelectorAll('tr[data-id]').forEach((r) => (r.onclick = (e) => { if (!e.target.closest('.act,.pa-menu,input')) location.hash = `#/pathways/${r.dataset.id}`; }));
    }, { noun: 'assessments' });
  }
  function rowMenu(btn, p) {
    document.querySelector('.pa-menu')?.remove();
    const m = document.createElement('div'); m.className = 'pa-menu';
    m.innerHTML = `<a href="#/pathways/${p.id}">${icon('route')} Open assessment</a>${p.contact_id ? `<a href="#/contacts/${p.contact_id}">${icon('user')} Open client file</a>` : ''}${p.contacts?.email ? `<a href="mailto:${esc(p.contacts.email)}">${icon('mail')} Email the client</a>` : ''}
      ${canDeletePathway(p) ? `<button data-del>${icon('trash')} Delete</button>` : ''}`;
    btn.parentElement.appendChild(m);
    m.onclick = async (e) => { e.stopPropagation(); const d = e.target.closest('[data-del]'); m.remove(); if (d && await deletePathway({ id: p.id, number: p.number, status: p.status, client: p.contacts?.full_name })) render(el); else if (e.target.closest('a')) location.hash = e.target.closest('a').getAttribute('href'); };
    setTimeout(() => document.addEventListener('click', () => m.remove(), { once: true }));
  }
  el.querySelector('#paX').onclick = () => {
    const list = sel.size ? all.filter((p) => sel.has(p.id)) : rows(); if (!list.length) return toast('Nothing to export', true);
    const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [['Number', 'Client', 'Email', 'Top route', 'Urgent flags', 'Status', 'Case opened', 'Updated', 'By'].map(cell).join(',')]
      .concat(list.map((p) => [p.number, p.contacts?.full_name, p.contacts?.email, p.top_route, p.urgent_flags, p.status, conv(p) ? 'Yes' : 'No', String(p.updated_at).slice(0, 16).replace('T', ' '), staffName(who(p))].map(cell).join(',')));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + csv.join('\r\n')], { type: 'text/csv' })); a.download = 'pathway-assessments.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  draw();
}
