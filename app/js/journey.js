// Client journey: the steps of a client's file in order, worked out from the records (intake or booking → consultation
// agreement → advice → retainer → payment → case → forms & documents → submission letter → submitted → decision).
// A step that doesn't apply can be skipped with a reason (kept on the contact, and noted in the activity history).
// Services: each signed retainer-type agreement is one service. It ends when its end date passes, a closing letter is sent,
// a newer retainer replaces it, or staff mark it done; the journey then starts again for the next service (only records
// from that service's time count), and earlier services can still be viewed.
import { db, state, can, canDraftAgreements, esc, icon, fmtDate, staffName, modal, confirmBox, toast, fail } from './core.js';

const RETAINERS = ['retainer', 'limited_scope', 'doc_review', 'monitoring'];
const SENT = ['submitted', 'decision_pending', 'approved', 'refused'];
const ENDED = ['approved', 'refused', 'withdrawn', 'closed'];
const signed = (g) => g.status === 'signed' || !!g.client_signed_at;
const first = (list, f = () => true) => (list || []).filter(f).sort((a, b) => String(a.at).localeCompare(String(b.at)))[0];

// Each step: what counts as done (or waiting), where to look, what to do next, and common reasons to skip it.
const STEPS = [
  { k: 'intake', label: 'Intake & booking', tab: 'assessments',
    state: (d) => {
      const a = first(d.appts.map((x) => ({ ...x, at: x.created_at })), (x) => x.kind === 'consultation');
      const s = first(d.intake.map((x) => ({ ...x, at: x.created_at })));
      if (a) return { done: true, text: `${a.created_by ? `Booked by ${staffName(a.created_by)}` : 'Booked online by the client'} · ${fmtDate(a.starts_at)}` };
      if (s) return { done: true, text: `Intake ${s.source === 'staff' ? 'by staff' : 'on the website'} · ${fmtDate(s.created_at)}` };
    },
    act: can('crm.edit') && ['Book consultation', async (c) => (await import('./staff-booking.js')).bookConsultation({ contact: c })],
    reasons: ['Returning client', 'Referred directly to the RCIC', 'Phone or walk-in consultation', 'Not needed for this service'] },
  { k: 'consult', label: 'Consultation agreement', tab: 'agreements',
    state: (d) => {
      const g = d.agr.filter((x) => x.type === 'consultation');
      const s = g.find(signed);
      if (s) return { done: true, text: `Signed ${fmtDate(s.client_signed_at || s.created_at)}` };
      if (g.some((x) => ['sent', 'viewed'].includes(x.status))) return { wait: true, text: 'Sent, waiting for the client to sign' };
      if (g.length) return { wait: true, text: 'Draft ready to send' };
    },
    act: canDraftAgreements() && ['Generate agreement', async (c) => (await import('./views/agreements.js')).newAgreement({ contactId: c.id })],
    reasons: ['Free consultation, no advice given', 'Covered by an existing retainer', 'Went straight to the retainer', 'Status check only'] },
  { k: 'advice', label: 'Consultation & advice', tab: 'assessments', show: () => can('pathway.view'),
    state: (d) => {
      const f = d.pa.find((x) => x.status === 'final');
      if (f) return { done: true, text: `Pathway assessment final · ${fmtDate(f.finalized_at || f.updated_at)}` };
      if (d.pa.length) return { wait: true, text: 'Pathway assessment in progress' };
    },
    act: can('pathway.edit') && ['Start pathway assessment', async (c) => (await import('./views/pathways.js')).startPathway({ contactId: c.id })],
    reasons: ['Advice given without the pathway tool', 'Status check or limited request', 'Client declined the assessment'] },
  { k: 'retainer', label: 'Retainer', tab: 'agreements',
    state: (d, c) => {
      const g = d.agr.filter((x) => RETAINERS.includes(x.type));
      const s = g.find(signed);
      if (s) return { done: true, text: `Signed ${fmtDate(s.client_signed_at || s.created_at)}` };
      if (g.some((x) => ['sent', 'viewed'].includes(x.status))) return { wait: true, text: 'Sent, waiting for the client to sign' };
      if (c.stage === 'retained' && !d.svcCount) return { done: true, text: 'Marked retained' };
      if (g.length) return { wait: true, text: 'Draft ready to send' };
    },
    act: canDraftAgreements() && ['Generate agreement', async (c) => (await import('./views/agreements.js')).newAgreement({ contactId: c.id })],
    reasons: ['Client did not retain', 'Limited help under the consultation agreement', 'Pro bono', 'Covered by an existing retainer'] },
  { k: 'payment', label: 'Payment', tab: 'billing', show: () => can('finance.view'),
    state: (d, c) => {
      const free = (c.journey_skips || {}).payment, pb = d.agr.find((x) => x.fee === 'pro_bono');
      if (free?.free) return { done: true, text: `Free · ${free.reason}` };
      if (pb) return { done: true, text: `Pro bono (${pb.type === 'consultation' ? 'consultation' : 'retainer'} agreement)` };
      const t = first(d.trust.map((x) => ({ ...x, at: x.txn_date })), (x) => x.type === 'deposit');
      const paid = first(d.inv.map((x) => ({ ...x, at: x.issue_date })), (x) => x.status === 'paid');
      if (t) return { done: true, text: `Retainer into trust · ${fmtDate(t.txn_date)}` };
      if (paid) return { done: true, text: `Invoice paid · ${fmtDate(paid.issue_date)}` };
      const open = d.inv.find((x) => ['open', 'partial'].includes(x.status));
      if (open) return { wait: true, text: `Invoice ${open.status === 'partial' ? 'partly paid' : 'waiting for payment'}` };
    },
    act: can('finance.manage') && ['New invoice', async (c) => (await import('./fin.js')).newInvoice(c.id)],
    reasons: ['Pro bono / no fee', 'Fee waived', 'Third party will pay later', 'Paid and recorded outside the hub'] },
  { k: 'case', label: 'Case opened', tab: 'cases',
    state: (d) => { const k = first(d.cases.map((x) => ({ ...x, at: x.created_at }))); if (k) return { done: true, text: `${k.case_number} · ${fmtDate(k.created_at)}` }; },
    act: can('crm.edit') && ['Open case', async (c) => (await import('./crm.js')).editCase({}, { contactId: c.id })],
    reasons: ['Advice only, no application', 'Client did not proceed'] },
  { k: 'docs', label: 'Forms & documents', tab: 'documents', show: () => can('documents.view'),
    state: (d) => { if (d.docs.n) return { done: true, text: `${d.docs.n} file${d.docs.n === 1 ? '' : 's'} · latest ${fmtDate(d.docs.at)}` }; },
    reasons: ['Client prepares their own forms', 'No forms or documents needed'] },
  { k: 'letter', label: 'Submission letter', tab: 'letters', show: () => can('letters.view'),
    state: (d) => {
      const l = d.letters[0];
      if (d.letters.some((x) => ['final', 'approved', 'sent'].includes(x.status))) return { done: true, text: `Ready · ${fmtDate(l.updated_at)}` };
      if (l) return { wait: true, text: 'Draft in progress' };
    },
    act: can('letters.edit') && ['New submission letter', async (c) => (await import('./views/letters.js')).newLetter({ contactId: c.id })],
    reasons: ['Not needed for this application', 'Written outside the hub'] },
  { k: 'request', label: 'Request sent to IRCC', tab: 'deadlines', manual: true,
    reasons: ['Not needed for this request', 'Client sent it themselves'] },
  { k: 'delivered', label: 'Result sent to client', tab: 'activity', manual: true,
    reasons: ['Given in person', 'Client cancelled the request'] },
  { k: 'closing', label: 'Closing', tab: 'agreements',
    state: (d) => { const g = d.agr.find((x) => x.type === 'termination' && ['sent', 'viewed', 'signed'].includes(x.status)); if (g) return { done: true, text: `Closing letter ${g.number || ''}`.trim() };
      if (d.agr.some((x) => x.type === 'termination')) return { wait: true, text: 'Closing letter drafted' }; },
    act: canDraftAgreements() && ['Write closing letter', async (c) => (await import('./views/agreements.js')).newAgreement({ contactId: c.id, type: 'termination' })],
    reasons: ['Consultation only: no closing letter needed', 'Closed by email', 'Client ended the service'] },
  { k: 'submitted', label: 'Submitted to IRCC', tab: 'cases',
    state: (d) => { const k = d.cases.find((x) => SENT.includes(x.status)); if (k) return { done: true, text: `${k.case_number} submitted` }; },
    reasons: ['Client submitted it themselves', 'Client withdrew before submitting', 'Not an IRCC application'] },
  { k: 'decision', label: 'Decision & closing', tab: 'cases',
    state: (d) => {
      const k = d.cases.find((x) => ENDED.includes(x.status));
      if (k) return { done: true, text: `${k.case_number} · ${k.status === 'approved' ? 'Approved' : k.status === 'refused' ? 'Refused' : k.status === 'withdrawn' ? 'Withdrawn' : 'Closed'}` };
      if (d.cases.some((x) => x.status === 'decision_pending')) return { wait: true, text: 'Awaiting decision' };
    },
    reasons: ['File transferred to another representative', 'Client ended the service'] },
];

// Service types: which steps a client's journey shows. Consultation agreement and advice are always required.
export const PLANS = {
  consult: { label: 'Consultation only', steps: ['intake', 'consult', 'advice', 'payment', 'closing'] },
  status: { label: 'Status check / GCMS notes', steps: ['consult', 'advice', 'retainer', 'payment', 'request', 'delivered', 'closing'], names: { retainer: 'Limited-scope agreement' } },
  full: { label: 'Full application', steps: ['intake', 'consult', 'advice', 'retainer', 'payment', 'case', 'docs', 'letter', 'submitted', 'decision'] },
  refusal: { label: 'Refusal / reconsideration', steps: ['consult', 'advice', 'retainer', 'payment', 'docs', 'letter', 'submitted', 'decision'] },
  review: { label: 'Document review', steps: ['consult', 'advice', 'retainer', 'payment', 'delivered', 'closing'], names: { retainer: 'Review agreement' } },
};
const REQUIRED = ['consult', 'advice'];
// Tabs each step works in (the client page shows these; the rest go under More)
const STEP_TABS = { intake: ['assessments'], advice: ['assessments'], consult: ['agreements'], retainer: ['agreements'], closing: ['agreements'], payment: ['billing'],
  case: ['cases', 'file', 'deadlines'], docs: ['documents', 'forms'], letter: ['letters'], submitted: ['cases', 'deadlines'], decision: ['cases', 'deadlines'], request: ['deadlines'], delivered: [] };

/** The client's service type, chosen or guessed from the records. */
function planOf(c, d) {
  const chosen = c.journey_plan?.type && PLANS[c.journey_plan.type];
  let type = chosen ? c.journey_plan.type : null;
  if (!type) {
    const t = new Set(d.agr.map((x) => x.type));
    type = t.has('limited_scope') ? 'status' : t.has('doc_review') ? 'review' : d.cases.length || t.has('retainer') ? 'full' : 'consult';
  }
  const add = chosen ? c.journey_plan.add || [] : [], remove = chosen ? c.journey_plan.remove || [] : [];
  const on = new Set([...PLANS[type].steps, ...add, ...REQUIRED].filter((k) => !remove.includes(k) || REQUIRED.includes(k)));
  return { type, guessed: !chosen, on, names: PLANS[type].names || {} };
}

const q = (p) => p.then((r) => r.data || []).catch(() => []);

async function load(id) {
  const [intake, appts, agr, pa, inv, trust, cases, docs, letters, ends] = await Promise.all([
    can('intake.view') ? q(db.from('intake_submissions').select('created_at, source').eq('contact_id', id)) : [],
    q(db.from('appointments').select('kind, starts_at, created_by, created_at').eq('contact_id', id)),
    q(db.from('agreements').select('id, number, type, status, client_signed_at, created_at, sent_at, fee:data->>fee_basis, end_date:data->>end_date').eq('contact_id', id).neq('status', 'void')),
    can('pathway.view') ? q(db.from('pathway_assessments').select('status, finalized_at, updated_at').eq('contact_id', id)) : [],
    can('finance.view') ? q(db.from('invoices').select('status, issue_date').eq('contact_id', id)) : [],
    can('finance.view') ? q(db.from('trust_transactions').select('type, txn_date').eq('contact_id', id)) : [],
    q(db.from('cases').select('case_number, status, created_at').eq('contact_id', id).order('created_at')),
    can('documents.view') ? q(db.from('client_documents').select('created_at').eq('contact_id', id).order('created_at', { ascending: false }).limit(2000)) : [],
    can('letters.view') ? q(db.from('submission_letters').select('status, created_at, updated_at').eq('contact_id', id).order('updated_at', { ascending: false })) : [],
    q(db.from('service_ends').select('*').eq('contact_id', id)),
  ]);
  return { intake, appts, agr, pa, inv, trust, cases, docs, letters, ends };
}

export { load as loadJourney };
const T = (x) => (x ? new Date(x).getTime() : NaN);
const sAt = (g) => g.client_signed_at || g.created_at;
const dayAfter = (ymd) => T(ymd) + 864e5;
export const SVC_TYPE = { retainer: 'Retainer', limited_scope: 'Limited scope', doc_review: 'Document review', monitoring: 'Monitoring plan' };
export const END_REASONS = ['Service completed', 'Agreement end date passed', 'Client ended the service', 'Client withdrew', 'File transferred to another representative'];

/** The client's services in order: the agreement, when it started, and when and why it ended (null while it runs). */
export function servicesOf(d) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Edmonton' });
  const list = d.agr.filter((g) => RETAINERS.includes(g.type) && signed(g)).sort((a, b) => T(sAt(a)) - T(sAt(b)));
  return list.map((g, i) => {
    const next = list[i + 1], rec = d.ends.find((e) => e.agreement_id === g.id);
    const close = d.agr.find((x) => x.type === 'termination' && ['sent', 'viewed', 'signed'].includes(x.status) && T(x.sent_at || x.created_at) >= T(sAt(g)) && (!next || T(x.sent_at || x.created_at) < T(sAt(next))));
    let end = null;
    if (rec) end = { at: dayAfter(rec.ended_on), on: rec.ended_on, reason: rec.reason, rec };
    else if (close) end = { at: T(close.sent_at || close.created_at), on: String(close.sent_at || close.created_at).slice(0, 10), reason: `Closing letter ${close.number}` };
    else if (next) end = { at: T(sAt(next)), on: String(sAt(next)).slice(0, 10), reason: `Replaced by ${next.number}` };
    else if (g.end_date && g.end_date < today) end = { at: dayAfter(g.end_date), on: g.end_date, reason: 'Agreement end date passed' };
    return { n: i + 1, g, start: sAt(g), end };
  });
}

/** Only the records of one service's time window [from, to); open cases carry over into the running service. */
function windowOf(d, from, to, current) {
  const inW = (x) => { const v = T(x); return v >= from && v < to; };
  const docs = d.docs.filter((x) => inW(x.created_at));
  return { ...d, intake: d.intake.filter((x) => inW(x.created_at)), appts: d.appts.filter((x) => inW(x.created_at)),
    agr: d.agr.filter((x) => inW(sAt(x)) || inW(x.created_at)), pa: d.pa.filter((x) => inW(x.updated_at)), inv: d.inv.filter((x) => inW(x.issue_date)),
    trust: d.trust.filter((x) => inW(x.txn_date)), cases: d.cases.filter((x) => inW(x.created_at) || (current && !ENDED.includes(x.status))),
    docs: { n: docs.length, at: docs[0]?.created_at }, letters: d.letters.filter((x) => inW(x.created_at)) };
}

/** Draws the journey for a client into box. openTab(k) switches the client page to that tab. view: which service to show. */
export async function journeyBar(box, c, { openTab, onTabs, view = null, data = null }) {
  const all = data || await load(c.id);
  if (!box.isConnected) return;
  const svcs = servicesOf(all), last = svcs[svcs.length - 1];
  // the running service, or (after the last one ended) the next one, which starts when a new agreement is signed
  const fresh = !!last?.end, cur = view == null ? (fresh ? 'next' : svcs.length - 1) : view;
  const sv = cur === 'next' ? null : svcs[cur];
  const from = cur === 'next' ? last.end.at : cur > 0 ? svcs[cur - 1].end.at : -Infinity;
  const to = cur === 'next' || !sv?.end ? Infinity : sv.end.at;
  const live = to === Infinity;
  const d = { ...windowOf(all, from, to, live), svcCount: svcs.length };
  const skips = Object.fromEntries(Object.entries(c.journey_skips || {}).filter(([, v]) => { const t = T(v.at); return isNaN(t) || (t >= from && t < to); }));
  const cw = { ...c, journey_skips: skips };
  const plan = planOf(c, all);
  box.dispatchEvent(new CustomEvent('journey-plan', { detail: { type: plan.type, label: PLANS[plan.type].label, guessed: plan.guessed } }));
  const steps = STEPS.filter((s) => (!s.show || s.show()) && plan.on.has(s.k)).map((s) => {
    const st = s.state?.(d, cw) || {}, sk = skips[s.k];
    if (!st.done && sk?.done) return { ...s, label: plan.names[s.k] || s.label, st: 'done', text: `Done${sk.on ? ' ' + fmtDate(sk.on) : ''}${sk.note ? ' · ' + sk.note : ''}` };
    return { ...s, label: plan.names[s.k] || s.label, st: st.done ? 'done' : sk ? 'skip' : st.wait ? 'wait' : 'todo', text: st.text || (sk ? `Skipped: ${sk.reason}` : 'Not started') };
  });
  // tabs this client needs: the steps' tabs, plus any tab that already has records
  onTabs?.(new Set([...[...plan.on].flatMap((k) => STEP_TABS[k] || []), ...(all.cases.length ? ['cases', 'deadlines'] : []), ...(all.letters.length ? ['letters'] : []), ...(all.intake.length || all.pa.length ? ['assessments'] : [])]));
  const next = steps.find((s) => s.st === 'todo' || s.st === 'wait');
  if (next && next.st === 'todo') next.st = 'next';
  const done = steps.filter((s) => s.st === 'done' || s.st === 'skip').length;
  const edit = can('crm.edit');
  const soon = sv && !sv.end && sv.g.end_date ? Math.round((T(sv.g.end_date) - Date.now()) / 864e5) : null;
  const chips = svcs.length ? `<div class="jr-svc">${svcs.map((x, i) => `<button class="jr-chip ${i === cur ? 'on' : ''} ${x.end ? 'ended' : 'live'}" data-view="${i}" title="${esc(x.g.number)}${x.end ? ` · ended ${fmtDate(x.end.on)}: ${esc(x.end.reason)}` : ' · running'}">
      Service ${x.n} · ${esc(SVC_TYPE[x.g.type] || x.g.type)} <small>${fmtDate(x.start)} – ${x.end ? fmtDate(x.end.on) : x.g.end_date ? 'ends ' + fmtDate(x.g.end_date) : 'running'}</small></button>`).join('')}
      ${fresh ? `<button class="jr-chip new ${cur === 'next' ? 'on' : ''}" data-view="next">${icon('plus')} Next service</button>` : ''}
      ${sv && !sv.end && edit ? `<button class="btn btn-sm btn-ghost" data-end title="The work is done or the agreement has ended">End this service…</button>` : ''}
      ${sv?.end?.rec && edit ? `<button class="btn btn-sm btn-ghost" data-reopen title="Undo: the service is still running">Reopen service</button>` : ''}</div>` : '';
  const banner = cur === 'next' ? `<div class="jr-ban">${icon('check')} <span><b>Service ${last.n} ended ${fmtDate(last.end.on)}</b> (${esc(last.end.reason)}). The steps below are for the client's next service: it opens when a new consultation or retainer agreement is signed.</span></div>`
    : sv?.end ? `<div class="jr-ban past">${icon('history')} <span>You are viewing <b>Service ${sv.n}</b> (${esc(sv.g.number)}), ended ${fmtDate(sv.end.on)}: ${esc(sv.end.reason)}. Only its own records are counted.</span></div>`
    : soon != null && soon <= 14 ? `<div class="jr-ban warn">${icon('clock')} <span>Service ${sv.n} (${esc(sv.g.number)}) ${soon < 0 ? 'has passed its end date' : `ends in ${soon} day${soon === 1 ? '' : 's'} (${fmtDate(sv.g.end_date)})`}. Finish the work, extend it with an amendment, or end the service and send the closing letter.</span></div>` : '';
  box.innerHTML = `${CSS}<div class="jr">${chips}${banner}<div class="jr-h"><b>${icon('route')} Client journey</b><span class="jr-n">${done} of ${steps.length} steps</span>
      <button class="jr-plan" data-plan title="Choose the type of service and which steps this client needs">${esc(PLANS[plan.type].label)}${plan.guessed ? ' <small>(guessed)</small>' : ''} ${icon('down')}</button><div class="grow"></div>
      ${next && next.manual && edit && !(sv?.end && cur !== 'next') ? `<button class="btn btn-sm btn-gold" data-done="${next.k}">${icon('check')} Mark “${esc(next.label)}” done</button>` : ''}
      ${sv?.end && cur !== 'next' ? '<span class="jr-next">This service has ended</span>' : next ? `<span class="jr-next">Next: <b>${esc(next.label)}</b></span>${next.act && next.st === 'next' ? `<button class="btn btn-sm btn-gold" data-act="${next.k}">${esc(next.act[0])}</button>` : `<button class="btn btn-sm" data-open="${next.k}">Open</button>`}
        ${next.k === 'payment' && edit ? '<button class="btn btn-sm" data-free>Free / pro bono</button>' : ''}
` : `<span class="jr-next ok">${icon('check')} Every step is done</span>${live && edit && !['completed', 'abandoned', 'closed_lost'].includes(c.stage) ? `<button class="btn btn-sm btn-gold" data-complete title="Set the client's status to Service completed">${icon('check')} Mark service completed</button>` : c.stage === 'completed' ? '<span class="jr-next ok">· Service completed</span>' : ''}`}
      ${edit && !(sv?.end && cur !== 'next') && steps.some((s) => s.st !== 'done' && s.st !== 'skip') ? `<button class="btn btn-sm btn-ghost" data-skip="${next && next.st === 'next' ? next.k : ''}" title="Mark a step as not needed for this client, with a reason">Skip a step…</button>` : ''}</div>
    <ol class="jr-steps">${steps.map((s, i) => `<li class="jr-s ${s.st}" data-open="${s.k}" tabindex="0" title="${esc(s.text)}${s.st === 'skip' && skips[s.k].note ? ' · ' + esc(skips[s.k].note) : ''}">
      <span class="jr-dot">${s.st === 'done' ? icon('check') : s.st === 'skip' ? '–' : i + 1}</span><b>${esc(s.label)}</b><small>${esc(s.text)}</small></li>`).join('')}</ol></div>`;
  const step = (k) => steps.find((s) => s.k === k), again = () => journeyBar(box, c, { openTab, view });
  box.onclick = async (e) => {
    const v = e.target.closest('[data-view]');
    if (v) return journeyBar(box, c, { openTab, data: all, view: v.dataset.view === 'next' ? 'next' : +v.dataset.view });
    if (e.target.closest('[data-plan]')) return edit ? choosePlan(c, plan) : null;
    if (e.target.closest('[data-complete]')) {
      // the client page's Status field does the saving (and the money-in-trust reminder); elsewhere save here
      const sel = document.querySelector('#stage');
      if (sel) { sel.value = 'completed'; sel.dispatchEvent(new Event('change')); }
      else { const { error } = await db.from('contacts').update({ stage: 'completed' }).eq('id', c.id); if (error) return toast(error.message, true); toast('Status: Service completed'); }
      c.stage = 'completed';
      return again();
    }
    const dn = e.target.closest('[data-done]');
    if (dn) return markDone(step(dn.dataset.done), c, again);
    if (e.target.closest('[data-end]')) return endService(c, sv, () => journeyBar(box, c, { openTab }));
    if (e.target.closest('[data-reopen]')) return reopenService(c, sv, () => journeyBar(box, c, { openTab }));
    if (e.target.closest('[data-free]')) return markFree(c, again);
    const a = e.target.closest('[data-act]'), sk = e.target.closest('[data-skip]'), o = e.target.closest('[data-open]');
    try {
      if (a) return await step(a.dataset.act).act[1](c);
      if (sk) return skipStep(steps.filter((x) => x.st !== 'done' && x.st !== 'skip'), sk.dataset.skip, c, again);
      if (o) { const s = step(o.dataset.open); if (s.st === 'skip' || (c.journey_skips || {})[s.k]?.free || (c.journey_skips || {})[s.k]?.done) return showSkip(s, c, again); openTab(s.tab); }
    } catch (err) { fail(err); }
  };
  box.onkeydown = (e) => { if (e.key === 'Enter' && e.target.matches('[data-open]')) e.target.click(); };
}

/** Ends a running service: why and when; optionally the closing letter next (CICC: confirm the end of services in writing). */
function endService(c, sv, done) {
  const passed = sv.g.end_date && sv.g.end_date < new Date().toLocaleDateString('en-CA');
  modal({ title: `End service ${sv.n}: ${SVC_TYPE[sv.g.type] || ''} (${sv.g.number})`,
    body: `<p class="dk-muted" style="margin-top:0">The journey then starts again for this client's next service, which opens when a new agreement is signed. Records stay on the file, and you can still view this service.</p>
      <div class="field"><label>Why it ends</label><select class="input" id="er">${END_REASONS.map((r) => `<option ${passed && r === 'Agreement end date passed' ? 'selected' : ''}>${r}</option>`).join('')}</select></div>
      <div class="field"><label>Ended on</label><input class="input" type="date" id="ed" value="${passed ? sv.g.end_date : new Date().toLocaleDateString('en-CA')}"></div>
      <div class="field"><label>Note <span class="dk-muted">(optional)</span></label><textarea class="input" id="en" rows="3" placeholder="e.g. Status check done and reported to the client on Dec 20."></textarea></div>
      ${canDraftAgreements() ? '<label class="check"><input type="checkbox" id="ecl" checked><span>Write the closing letter next (confirms the end of services in writing)</span></label>' : ''}`,
    actions: [{ label: 'Cancel' }, { label: 'End service', cls: 'btn-primary', onClick: async (m) => {
      const reason = m.querySelector('#er').value, on = m.querySelector('#ed').value, note = m.querySelector('#en').value.trim();
      if (!on) throw new Error('Choose the date.');
      const { error } = await db.from('service_ends').insert({ contact_id: c.id, agreement_id: sv.g.id, ended_on: on, reason, note: note || null });
      if (error) throw error;
      await db.from('activities').insert({ type: 'note', contact_id: c.id, author_id: state.profile.id, body: `Service ${sv.n} (${sv.g.number}) ended ${on}: ${reason}${note ? `. ${note}` : ''}` });
      toast(`Service ${sv.n} ended`); done();
      if (m.querySelector('#ecl')?.checked) (await import('./views/agreements.js')).newAgreement({ contactId: c.id, type: 'termination' }).catch(fail);
    } }] });
}
async function reopenService(c, sv, done) {
  if (!(await confirmBox(`Reopen service ${sv.n} (${sv.g.number})? It counts as running again.`))) return;
  const { error } = await db.from('service_ends').delete().eq('id', sv.end.rec.id);
  if (error) return fail(error);
  await db.from('activities').insert({ type: 'note', contact_id: c.id, author_id: state.profile.id, body: `Service ${sv.n} (${sv.g.number}) reopened (it had been ended ${sv.end.on}: ${sv.end.reason}).` });
  toast(`Service ${sv.n} reopened`); done();
}

/** Service type and steps for this client. Consultation agreement and advice can't be removed. */
function choosePlan(c, plan) {
  const all = STEPS.filter((s) => !s.show || s.show());
  modal({ title: 'Service type and steps',
    body: `<p class="dk-muted" style="margin-top:0">Choose the type of service: the journey then shows only its steps. Tick or untick steps for this client. <b>Consultation agreement</b> and <b>Consultation &amp; advice</b> are always required.</p>
      <div class="field"><label>Type of service</label><div id="pt">${Object.entries(PLANS).map(([k, p]) => `<label class="check"><input type="radio" name="pt" value="${k}" ${k === plan.type ? 'checked' : ''}><span><b>${esc(p.label)}</b> <small class="dk-muted">${p.steps.length} steps</small></span></label>`).join('')}</div></div>
      <div class="field"><label>Steps for this client</label><div id="ps"></div></div>`,
    onOpen: (m) => {
      const draw = (on) => { m.querySelector('#ps').innerHTML = all.map((s) => `<label class="check"><input type="checkbox" value="${s.k}" ${on.has(s.k) || REQUIRED.includes(s.k) ? 'checked' : ''} ${REQUIRED.includes(s.k) ? 'disabled' : ''}><span>${esc(PLANS[m.querySelector('[name=pt]:checked').value].names?.[s.k] || s.label)}${REQUIRED.includes(s.k) ? ' <small class="dk-muted">(required)</small>' : ''}</span></label>`).join(''); };
      draw(plan.on);
      m.querySelector('#pt').onchange = () => draw(new Set(PLANS[m.querySelector('[name=pt]:checked').value].steps));
    },
    actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async (m) => {
      const type = m.querySelector('[name=pt]:checked').value, base = new Set(PLANS[type].steps);
      const on = new Set([...m.querySelectorAll('#ps input:checked')].map((x) => x.value));
      const val = { type, add: [...on].filter((k) => !base.has(k)), remove: [...base].filter((k) => !on.has(k) && !REQUIRED.includes(k)) };
      const { error } = await db.from('contacts').update({ journey_plan: val }).eq('id', c.id);
      if (error) throw error;
      c.journey_plan = val; toast(`Service type: ${PLANS[type].label}`);
      window.dispatchEvent(new Event('crm-changed'));
    } }] });
}

/** A step with no record of its own (request sent, result sent): mark it done with the date and a note. */
function markDone(s, c, done) {
  modal({ title: `Mark “${s.label}” done`,
    body: `<div class="field"><label>Done on</label><input class="input" type="date" id="dd" value="${new Date().toLocaleDateString('en-CA')}"></div>
      <div class="field"><label>Note <span class="dk-muted">(optional)</span></label><textarea class="input" id="dn" rows="3" placeholder="e.g. Webform sent to IRCC, confirmation no. …"></textarea></div>`,
    actions: [{ label: 'Cancel' }, { label: 'Mark done', cls: 'btn-primary', onClick: async (m) => {
      const on = m.querySelector('#dd').value, note = m.querySelector('#dn').value.trim();
      await saveSkip(s, c, { done: true, reason: 'Done', on, note, by: state.profile.id, at: new Date().toISOString() }, `Client journey: “${s.label}” done${on ? ' ' + on : ''}${note ? `. ${note}` : ''}`, done);
    } }] });
}

async function saveSkip(s, c, val, note, done) {
  const skips = { ...(c.journey_skips || {}) };
  if (val) skips[s.k] = val; else delete skips[s.k];
  const { error } = await db.from('contacts').update({ journey_skips: skips }).eq('id', c.id);
  if (error) throw error;
  c.journey_skips = skips;
  await db.from('activities').insert({ type: 'note', contact_id: c.id, author_id: state.profile.id, body: note });
  toast(val ? (val.free ? 'Marked as no fee' : val.done ? `“${s.label}” done` : `“${s.label}” skipped`) : `“${s.label}” is back on the list`); done();
}

/** A skipped step: why, by whom, and undo. */
function showSkip(s, c, done) {
  const cur = c.journey_skips[s.k];
  modal({ title: `${cur.free ? 'No fee' : cur.done ? 'Done' : 'Skipped'}: ${s.label}`, body: `<p><b>Reason:</b> ${esc(cur.reason)}</p>${cur.note ? `<p><b>Note:</b> ${esc(cur.note)}</p>` : ''}<p class="dk-muted">By ${esc(staffName(cur.by))} on ${fmtDate(cur.at)}.</p>`,
    actions: [{ label: 'Close' }, ...(can('crm.edit') ? [{ label: 'Undo skip', cls: 'btn-primary', onClick: () => saveSkip(s, c, null, `Client journey: “${s.label}” is no longer skipped.`, done) }] : [])] });
}

/** No fee for this client (pro bono, free consultation, fee waived): closes the Payment step. */
export function markFree(c, done) {
  const s = STEPS.find((x) => x.k === 'payment');
  modal({ title: 'No fee for this client',
    body: `<p class="dk-muted" style="margin-top:0">Closes the Payment step. The reason is kept on the file and in the activity history; you can undo it by clicking the Payment step.</p>
      <div class="field"><label>Why</label><select class="input" id="fr">${['Pro bono', 'Free consultation', 'Fee waived', 'Family member, no fee'].map((r) => `<option>${r}</option>`).join('')}</select></div>
      <div class="field"><label>Note <span class="dk-muted">(optional)</span></label><textarea class="input" id="fn" rows="3" placeholder="e.g. Pro bono for a family member; consultation only."></textarea></div>`,
    actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async (m) => {
      const r = m.querySelector('#fr').value, note = m.querySelector('#fn').value.trim();
      await saveSkip(s, c, { reason: r, note, free: true, by: state.profile.id, at: new Date().toISOString() }, `Client journey: no fee for this client (${r})${note ? `. ${note}` : ''}`, done);
    } }] });
}

/** Skip a step that doesn't apply to this client, with a reason from the list or typed. */
function skipStep(open, k, c, done) {
  const opts = (s) => `${s.reasons.map((r) => `<option>${esc(r)}</option>`).join('')}<option value="">Other (type it below)</option>`;
  const at = open.find((s) => s.k === k) || open[0];
  modal({ title: 'Skip a step',
    body: `<p class="dk-muted" style="margin-top:0">Mark a step as not needed for this client. The reason is kept on the file and in the activity history, and you can undo it by clicking the step.</p>
      <div class="field"><label>Step</label><select class="input" id="js">${open.map((s) => `<option value="${s.k}" ${s === at ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}</select></div>
      <div class="field"><label>Reason</label><select class="input" id="jr">${opts(at)}</select></div>
      <div class="field"><label>Note <span class="dk-muted">(optional; needed for “Other”)</span></label><textarea class="input" id="jn" rows="3" placeholder="e.g. Client only wanted to know the status of their PR application."></textarea></div>`,
    onOpen: (m) => { m.querySelector('#js').onchange = (e) => { m.querySelector('#jr').innerHTML = opts(open.find((s) => s.k === e.target.value)); }; },
    actions: [{ label: 'Cancel' }, { label: 'Skip this step', cls: 'btn-primary', onClick: async (m) => {
      const s = open.find((x) => x.k === m.querySelector('#js').value);
      const reason = m.querySelector('#jr').value, note = m.querySelector('#jn').value.trim();
      if (!reason && !note) throw new Error('Type the reason in the note.');
      const r = reason || note.slice(0, 120);
      await saveSkip(s, c, { reason: r, note: reason ? note : '', by: state.profile.id, at: new Date().toISOString() },
        `Client journey: skipped “${s.label}”. Reason: ${r}${reason && note ? `. ${note}` : ''}`, done);
    } }] });
}

const CSS = `<style>
.jr{padding:14px 16px 6px;border-bottom:1px solid #E6DCC8}
.jr-h{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px}.jr-h>b{display:inline-flex;gap:6px;align-items:center;font-family:var(--serif);font-size:17px;color:var(--navy)}.jr-h>b svg{width:18px;height:18px;color:#B8861F}
.jr-h .grow{flex:1}.jr-n{font-size:12px;font-weight:700;color:#667085;background:#F2F4F7;border-radius:999px;padding:3px 9px}
.jr-next{font-size:13.5px;color:#344054}.jr-next.ok{display:inline-flex;gap:5px;align-items:center;color:#067647;font-weight:700}.jr-next.ok svg{width:16px;height:16px}
.jr-steps{list-style:none;margin:0;padding:0 0 8px;display:grid;grid-template-columns:repeat(auto-fit,minmax(96px,1fr));gap:4px;counter-reset:s}
.jr-s{position:relative;display:flex;flex-direction:column;align-items:center;text-align:center;gap:3px;padding:6px 4px 8px;border-radius:12px;cursor:pointer;min-width:0}
.jr-s:hover,.jr-s:focus-visible{background:#F6F0E2;outline:none}
.jr-s::before{content:'';position:absolute;top:21px;left:-50%;right:50%;height:3px;background:#E4E7EC;z-index:0}.jr-s:first-child::before{display:none}
.jr-s.done::before,.jr-s.skip::before{background:#12B76A}
.jr-dot{position:relative;z-index:1;width:30px;height:30px;border-radius:50%;display:grid;place-items:center;font-weight:800;font-size:13px;background:#fff;border:2px solid #D0D5DD;color:#667085}.jr-dot svg{width:16px;height:16px}
.jr-s b{font-size:12.5px;line-height:1.2;color:#1C2333}.jr-s small{font-size:11px;line-height:1.25;color:#667085;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.jr-s.done .jr-dot{background:#12B76A;border-color:#12B76A;color:#fff}.jr-s.done small{color:#067647}
.jr-s.skip .jr-dot{background:#F2F4F7;border-color:#98A2B3;border-style:dashed;color:#475467}.jr-s.skip b{color:#667085}.jr-s.skip small{font-style:italic}
.jr-s.wait .jr-dot{background:#FFF4D6;border-color:#E2AE45;color:#8A5A00}.jr-s.wait small{color:#B54708}
.jr-s.next .jr-dot{background:linear-gradient(135deg,#F7D47F,#E2AE45);border-color:#B8861F;color:#3A2A05;box-shadow:0 0 0 4px rgba(226,174,69,.25)}.jr-s.next b{color:#0B2A5C}
.jr-plan{border:1px solid #E4DAC6;background:#FFFCF4;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:700;color:#0B2A5C;cursor:pointer;display:inline-flex;gap:4px;align-items:center}.jr-plan svg{width:12px;height:12px}.jr-plan small{font-weight:500;color:#98A2B3}
.jr-svc{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:10px}
.jr-chip{border:1px solid #E4DAC6;background:#fff;border-radius:999px;padding:5px 12px;font-size:12.5px;font-weight:700;color:#344054;cursor:pointer;display:inline-flex;gap:6px;align-items:center}
.jr-chip small{font-weight:500;color:#667085}.jr-chip.live{border-color:#12B76A}.jr-chip.ended{color:#667085}.jr-chip.new{border-style:dashed;color:#0B2A5C}.jr-chip svg{width:13px;height:13px}
.jr-chip.on{background:#0B2A5C;border-color:#0B2A5C;color:#fff}.jr-chip.on small{color:#D9E2F2}
.jr-ban{display:flex;gap:8px;align-items:flex-start;background:#ECFDF3;border:1px solid #ABEFC6;color:#05603A;border-radius:10px;padding:8px 12px;font-size:13px;margin-bottom:10px}.jr-ban svg{width:16px;height:16px;flex:0 0 16px;margin-top:2px}
.jr-ban.past{background:#F2F4F7;border-color:#D0D5DD;color:#344054}.jr-ban.warn{background:#FFFAEB;border-color:#FEDF89;color:#93370D}
.cx-tabs .cx-sep{flex:0 0 1px;min-width:1px;align-self:stretch;margin:10px 4px 14px;background:#E6DCC8;padding:0}
</style>`;
