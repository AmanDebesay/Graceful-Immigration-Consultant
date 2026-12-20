// Command centre (the home page): the three things that matter most today ("Focus now"), the practice's headline numbers
// with their trend, where every client is (lead → decision), today's schedule, the files most at risk, and shortcuts.
// Everything is read live from the same tables as the rest of the dashboard; what a person may not see is left out.
import { db, state, can, esc, icon, fmtDate, toast, fail } from '../core.js';

const CSS = `<style id="ccCss">
.cc{display:flex;flex-direction:column;gap:20px;color:#1C2333}.cc-mv{display:flex;flex-direction:column;gap:20px}#ccMvBar{margin:-12px 0 -12px}
.cc-top{display:flex;flex-wrap:wrap;align-items:center;gap:14px}
.cc-top .hi{flex:1 1 320px;display:flex;flex-direction:column;gap:2px}
.cc-top .hi span{font-size:13px;color:#F2C462;font-weight:600}
.cc-top .hi h1{margin:0;font-family:var(--serif);font-size:32px;color:#fff}
.cc-search{flex:1 1 320px;max-width:460px;display:flex;align-items:center;gap:10px;background:#fff;border:1px solid #E4D7BC;border-radius:14px;padding:0 14px;min-height:48px;cursor:text;color:#667085;font-size:14px;box-shadow:0 6px 18px -10px rgba(10,31,68,.35)}
.cc-search svg{width:18px;height:18px;color:#8A6D2F}.cc-search kbd{margin-left:auto;font:11px var(--sans);border:1px solid #E4D7BC;border-radius:6px;padding:2px 6px}
.cc-new.xl{background:#fff;border:1px solid #E4D7BC}.cc-new:disabled{opacity:.7;cursor:wait}
.cc-new{min-height:48px;padding:0 20px;border-radius:14px;border:0;background:#D6A23A;color:#0A1F44;font-weight:700;font-size:14px;cursor:pointer;display:inline-flex;align-items:center;gap:8px}.cc-new svg{width:16px;height:16px}
.cc-focus{background:linear-gradient(135deg,#0A1F44 0%,#16336B 100%);border:1px solid rgba(242,196,98,.45);border-radius:24px;padding:22px;display:flex;flex-direction:column;gap:16px;box-shadow:0 20px 40px -22px rgba(10,31,68,.7)}
.cc-focus .h{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap}.cc-focus h2{margin:0;color:#fff;font-family:var(--serif);font-size:22px}.cc-focus .h span{color:#C9D3E6;font-size:13.5px}
.cc-fg{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:14px}
.cc-f{background:#fff;border-radius:18px;padding:18px;display:flex;flex-direction:column;gap:9px;border-top:5px solid #2E6FD8;animation:ccIn .35s ease both}
.cc-f.r{border-top-color:#D92D20}.cc-f.g{border-top-color:#D6A23A}.cc-f.ok{border-top-color:#12B76A}
.cc-tag{align-self:flex-start;font-size:11.5px;font-weight:800;border-radius:8px;padding:3px 9px;background:#E0EAFF;color:#1849A9;letter-spacing:.02em}
.cc-f.r .cc-tag{background:#FEE4E2;color:#B42318}.cc-f.g .cc-tag{background:#FEF0C7;color:#93370D}.cc-f.ok .cc-tag{background:#ECFDF3;color:#067647}
.cc-f b{font-size:16px;color:#0A1F44;line-height:1.3}.cc-f p{margin:0;font-size:13.5px;color:#475467;line-height:1.45}
.cc-f .a{display:flex;flex-wrap:wrap;gap:8px;margin-top:auto;padding-top:4px}
.cc-btn{display:inline-flex;align-items:center;min-height:40px;padding:0 14px;border-radius:10px;font-weight:700;font-size:13px;background:#0A1F44;color:#fff !important;text-decoration:none}
.cc-btn.l{background:#fff;color:#0A1F44 !important;border:1px solid #E4D7BC;font-weight:600}
.cc-k{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px}
.cc-kp{background:#fff;border:1px solid #EADFC8;border-radius:18px;padding:16px 18px;display:flex;flex-direction:column;gap:6px;text-decoration:none;color:inherit;transition:transform .15s,box-shadow .15s}
.cc-kp:hover{transform:translateY(-2px);box-shadow:0 12px 24px -14px rgba(10,31,68,.45)}
.cc-kp small{font-size:12.5px;color:#667085;font-weight:600}.cc-kp .v{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}.cc-kp .v b{font-size:28px;color:#0A1F44}.cc-kp .v em{font-style:normal;font-size:12.5px;font-weight:700;color:#067647}
.cc-kp .v b.r,.cc-kp .v em.r{color:#B42318}.cc-kp svg{width:100%;height:36px}
.cc-bar{height:8px;border-radius:99px;background:#F2E9D6;overflow:hidden;margin-top:14px}.cc-bar i{display:block;height:100%;border-radius:99px}
.cc-2{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:16px}.cc-2>.wide{grid-column:span 2}
@media (max-width:900px){.cc-2>.wide{grid-column:auto}}
.cc-card{background:#fff;border:1px solid #EADFC8;border-radius:20px;padding:18px 20px;display:flex;flex-direction:column;gap:12px;min-width:0}
.cc-card .h{display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap}.cc-card h2{margin:0;font-family:var(--serif);font-size:20px;color:#0A1F44}.cc-card .h a,.cc-card .h span{font-size:13px;font-weight:600}.cc-card .h span{color:#667085;font-weight:500}
.cc-pipe{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px}
.cc-st{background:#F8F4EA;border-radius:14px;padding:12px;display:flex;flex-direction:column;gap:6px;text-decoration:none;color:inherit}.cc-st:hover{background:#F2EBDB}
.cc-st small{font-size:11.5px;font-weight:700;color:#667085;letter-spacing:.04em}.cc-st b{font-size:26px;color:#0A1F44}.cc-st span{font-size:12px;color:#475467}
.cc-st.ok{background:#ECFDF3}.cc-st.ok small,.cc-st.ok b,.cc-st.ok span{color:#067647}
.cc-strip{height:10px;border-radius:99px;overflow:hidden;display:flex;background:#F2E9D6}
.cc-ev{display:flex;gap:12px;align-items:flex-start;text-decoration:none;color:inherit}.cc-ev b{font-size:13px;color:#8A6D2F;width:62px;flex:none}.cc-ev div{display:flex;flex-direction:column;min-width:0}.cc-ev div span{font-size:14px;font-weight:600}.cc-ev div small{font-size:12.5px;color:#667085}
.cc-t{width:100%;border-collapse:collapse;font-size:14px;min-width:720px}
.cc-t th{text-align:left;color:#8A6D2F;font-size:11px;letter-spacing:.08em;padding:9px 8px;font-weight:700;text-transform:uppercase}
.cc-t td{padding:11px 8px;border-top:1px solid #F0E8D8;vertical-align:middle}.cc-t tr.click{cursor:pointer}.cc-t tr.click:hover td{background:#FFFBF2}
.cc-due{font-weight:700;font-size:12px;border-radius:8px;padding:3px 8px;white-space:nowrap}.cc-due.r{background:#FEE4E2;color:#B42318}.cc-due.y{background:#FEF0C7;color:#93370D}.cc-due.g{background:#ECFDF3;color:#067647}.cc-due.n{background:#F2F4F7;color:#475467}
.cc-ai{background:#FFFBF1;border:1px solid #E9D8AE;border-radius:20px;padding:16px 20px;display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.cc-ai b{font-family:var(--serif);font-size:18px;color:#0A1F44;margin-right:6px}
.cc-chip{min-height:40px;display:inline-flex;align-items:center;gap:6px;border:1px solid #E4D7BC;background:#fff;border-radius:99px;padding:0 14px;font-size:13px;color:#0A1F44;text-decoration:none}.cc-chip:hover{background:#FFF3D6}.cc-chip svg{width:15px;height:15px;color:#B8861F}
.cc-empty{color:#667085;font-size:13.5px}
@keyframes ccIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.cc-f{animation:none}.cc-kp{transition:none}}
</style>`;

const TZ = 'America/Edmonton';
const day = (n = 0) => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone: TZ });
const days = (d) => Math.round((new Date(String(d).slice(0, 10) + 'T12:00:00') - new Date(day() + 'T12:00:00')) / 864e5);
const money = (n) => Number(n || 0).toLocaleString('en-CA', { style: 'currency', currency: 'CAD', maximumFractionDigits: 0 });
const q = (on, p) => (on ? Promise.resolve(p).then((r) => r?.data ?? r ?? []).catch(() => []) : Promise.resolve([]));
const dueChip = (d) => { if (!d) return '<span class="cc-due n">No date</span>'; const n = days(d); return `<span class="cc-due ${n < 0 ? 'r' : n <= 3 ? 'y' : 'g'}">${n < 0 ? `${-n} day${n === -1 ? '' : 's'} late` : n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n <= 14 ? `In ${n} days` : fmtDate(d)}</span>`; };
const spark = (vals, color) => { const max = Math.max(1, ...vals), w = 160, h = 34, st = w / Math.max(1, vals.length - 1);
  return `<svg viewBox="0 0 ${w} 36" preserveAspectRatio="none" aria-hidden="true"><polyline points="${vals.map((v, i) => `${(i * st).toFixed(1)},${(h - (v / max) * (h - 4) + 1).toFixed(1)}`).join(' ')}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`; };
const monthsBack = (n) => [...Array(n)].map((_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - (n - 1 - i)); return d.toLocaleDateString('en-CA').slice(0, 7); });
const ACTIVE = ['open', 'in_progress', 'submitted', 'decision_pending'];
const READY = { open: 15, in_progress: 45, submitted: 75, decision_pending: 85 };

// A small waving Canadian flag next to the greeting: the flag is cut into thin strips that move one after another.
const FLAG_SVG = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 9600 4800'><path fill='%23D52B1E' d='M0 0h2400v4800H0zM7200 0h2400v4800H7200z'/><path fill='%23fff' d='M2400 0h4800v4800H2400z'/><path fill='%23D52B1E' d='m4890 4430-45-863a95 95 0 0 1 111-98l859 151-116-320a65 65 0 0 1 20-73l941-762-212-99a65 65 0 0 1-34-79l186-572-542 115a65 65 0 0 1-73-38l-105-247-423 454a65 65 0 0 1-111-57l204-1052-327 189a65 65 0 0 1-91-27l-332-652-332 652a65 65 0 0 1-91 27l-327-189 204 1052a65 65 0 0 1-111 57l-423-454-105 247a65 65 0 0 1-73 38l-542-115 186 572a65 65 0 0 1-34 79l-212 99 941 762a65 65 0 0 1 20 73l-116 320 859-151a95 95 0 0 1 111 98l-45 863z'/></svg>`;
const FLAG = `<span class="cc-flag" role="img" aria-label="Canada" style="--flag:url(&quot;data:image/svg+xml,${FLAG_SVG.replace(/"/g, "'")}&quot;)">${Array.from({ length: 12 }, (_, i) => `<i style="background-position:${-i * 5}px 0;animation-delay:${(i * 0.12).toFixed(2)}s"></i>`).join('')}</span>`;

export async function render(el, _p, ctx) {
  const p = state.profile, owner = p.role === 'owner', crm = can('crm.view'), fin = can('finance.view');
  ctx?.setTitle?.('Command centre');
  const hour = +new Date().toLocaleString('en-CA', { timeZone: TZ, hour: 'numeric', hour12: false });
  el.innerHTML = `${document.getElementById('ccCss') ? '' : CSS}<div class="cc">
    <div class="cc-top"><div class="hi"><span>${new Date().toLocaleDateString('en-CA', { timeZone: TZ, weekday: 'long', month: 'long', day: 'numeric' })}</span>
      <h1>Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, ${esc((p.full_name || '').split(' ')[0] || 'there')}${FLAG}</h1></div>
      <button type="button" class="cc-search" id="ccFind">${icon('search')} Search a client, file or UCI…<kbd>Ctrl K</kbd></button>
      ${owner ? `<button type="button" class="cc-new xl" id="ccXl" title="Download every client, file, billing line, trust line, key date, document and activity as the Client Tracker workbook">${icon('file')} Export to Excel</button>` : ''}
      <button type="button" class="cc-new" id="ccNew">${icon('plus')} New</button></div>
    <div id="ccMvBar"></div><div class="cc-mv" id="ccMv"><div data-card="focus"><section class="cc-focus" aria-label="Focus now"><div class="h"><h2>Focus now</h2><span>The things that matter most today. Everything else can wait.</span></div>
      <div class="cc-fg" id="ccFocus"><div class="cc-f"><p>Looking at your day…</p></div></div></section></div>
    <div data-card="kpi"><section class="cc-k" id="ccKpi" aria-label="Practice numbers"></section></div>
    ${fin ? '<div data-card="money"><section class="cc-card" id="ccMoney" aria-label="Money in by day"></section></div>' : ''}
    <div data-card="pipe"><div class="cc-2"><section class="cc-card wide" id="ccPipe" aria-label="Where every client is"></section><section class="cc-card" id="ccToday" aria-label="Today"></section></div></div>
    ${crm ? '<div data-card="risk"><section class="cc-card" id="ccRisk" aria-label="Files needing attention"></section></div>' : ''}
    <div data-card="shortcuts"><section class="cc-ai" aria-label="Shortcuts"><b>Shortcuts</b>
      <a class="cc-chip" href="#/today">${icon('sun')} Everything due today</a>
      ${owner ? `<a class="cc-chip" href="#/intake">${icon('sparkle')} Read a new IRCC letter or email with AI</a><a class="cc-chip" href="#/assistant?q=${encodeURIComponent('What changed recently in IRCC processing that could affect my clients?')}">${icon('sparkle')} Ask the assistant</a>` : ''}
      ${fin ? `<a class="cc-chip" href="#/trust">${icon('lock')} Trust transfers</a>` : ''}
      <a class="cc-chip" href="#/overview">${icon('bars')} Practice overview and charts</a></section></div></div>
  </div>`;
  import('../sortable-cards.js').then((m) => m.sortableCards(el.querySelector('#ccMv'), 'command', { bar: el.querySelector('#ccMvBar') })).catch(() => {});
  el.querySelector('#ccFind').onclick = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
  const xl = el.querySelector('#ccXl');
  if (xl) xl.onclick = async () => {
    const label = xl.innerHTML; xl.disabled = true;
    try {
      const r = await (await import('../tracker-export.js')).exportTracker((t) => { xl.innerHTML = `${icon('clock')} ${esc(t)}`; });
      toast(`Downloaded ${r.name}: ${r.counts.clients} clients, ${r.counts.files} files, ${r.counts.billing} billing lines.${r.warn.length ? ' ' + r.warn.join(' ') : ''}`);
    } catch (e) { fail(e); } finally { xl.disabled = false; xl.innerHTML = label; }
  };
  if (fin) import('../money-chart.js').then((m) => m.moneyByDay(el.querySelector('#ccMoney'))).catch((e) => console.error(e));
  el.querySelector('#ccNew').onclick = () => { const b = document.getElementById('plusNew'); if (b) b.click(); else location.hash = '#/contacts'; };

  const ms = monthsBack(9), yr = day().slice(0, 4), mStart = day().slice(0, 8) + '01';
  const [cases, contacts, dls, pays, invs, agrs, appts, calls, tt, sigs, bills] = await Promise.all([
    q(crm, db.from('cases').select('id, contact_id, case_number, title, application_type, status, opened_on, decision_on, created_at, contacts(full_name)').order('created_at', { ascending: false }).limit(3000)),
    q(crm, db.from('contacts').select('id, stage, created_at, source').neq('stage', 'closed_lost').limit(5000)),
    q(crm, db.from('deadlines').select('id, contact_id, title, due_on, contacts(full_name)').eq('done', false).lte('due_on', day(30)).order('due_on').limit(200)),
    q(fin, db.from('payments').select('payment_date, amount, method, voided').eq('voided', false).gte('payment_date', ms[0] + '-01').limit(5000)),
    q(fin, db.from('invoices').select('id, number, balance, due_date, status, contact_id, contacts(full_name)').in('status', ['open', 'partial']).order('due_date').limit(500)),
    q(crm || can('agreements.manage'), db.from('agreements').select('id, number, status, sent_at, contact_id, contacts(full_name)').in('status', ['sent', 'viewed']).order('sent_at').limit(50)),
    q(crm, db.from('appointments').select('id, title, kind, starts_at, location, meeting_link, contact_id, contacts(full_name)').gte('starts_at', new Date(day() + 'T00:00:00').toISOString()).lt('starts_at', new Date(day(1) + 'T00:00:00').toISOString()).order('starts_at')),
    q(crm, db.from('calls').select('id, from_number, caller_name, status, direction, called_back_at, category, occurred_at').eq('direction', 'inbound').in('status', ['missed', 'voicemail']).is('called_back_at', null).gte('occurred_at', new Date(Date.now() - 3 * 864e5).toISOString()).limit(20)),
    fin ? db.rpc('trust_transfers_due').then((r) => r.data).catch(() => null) : null,
    q(can('esign.view') || can('esign.send'), db.from('sign_envelopes').select('id, title, status, sent_at, updated_at, contacts(full_name)').in('status', ['sent', 'declined', 'expired']).gte('updated_at', new Date(Date.now() - 30 * 864e5).toISOString()).order('sent_at').limit(50)),
    q(can('billing.prepare') || can('finance.manage'), db.from('billing_charges').select('id, status, amount, assigned_to, contacts(full_name)').in('status', ['todo', 'ready']).limit(300)),
  ]);
  if (!el.isConnected) return;
  const late = dls.filter((d) => days(d.due_on) < 0), soon = dls.filter((d) => days(d.due_on) >= 0 && days(d.due_on) <= 3);
  const overdueInv = invs.filter((i) => i.due_date && days(i.due_date) < 0), owing = invs.reduce((s, i) => s + +i.balance, 0);
  const toBank = tt?.to_bank || [], bankTotal = toBank.reduce((s, r) => s + +r.amount, 0), earned = tt?.earned || [];
  const viewed = agrs.filter((a) => a.status === 'viewed'), unsigned = agrs;
  const missed = calls.filter((c) => !['spam', 'wrong_number', 'personal'].includes(c.category));

  // ── Focus now: the most urgent first, at most three ──
  const F = [];
  late.slice(0, 2).forEach((d) => F.push([100 - days(d.due_on) * -1 + 50, 'r', `OVERDUE ${-days(d.due_on)} DAY${days(d.due_on) === -1 ? '' : 'S'}`, esc(d.title), esc(d.contacts?.full_name || ''),
    `<a class="cc-btn" href="#/contacts/${d.contact_id}">Open the file</a><a class="cc-btn l" href="#/deadlines">All deadlines</a>`]));
  if (bankTotal > 0) F.push([90, 'g', 'MONEY · TODAY', `Move ${money(bankTotal)} from trust to operating`, `${toBank.length} payment${toBank.length > 1 ? 's' : ''} taken from trust in the books, not yet moved at the bank`,
    '<a class="cc-btn" href="#/trust">Mark as moved</a>']);
  if (missed.length) F.push([85, 'r', 'CALL BACK', `${missed.length} missed call${missed.length > 1 ? 's' : ''} to return`, esc(missed.slice(0, 3).map((c) => c.caller_name || c.from_number || 'Unknown').join(' · ')),
    '<a class="cc-btn" href="#/today">Call back</a>']);
  soon.slice(0, 2).forEach((d) => F.push([70 - days(d.due_on) * 5, 'g', days(d.due_on) === 0 ? 'DUE TODAY' : `DUE IN ${days(d.due_on)} DAY${days(d.due_on) > 1 ? 'S' : ''}`, esc(d.title), esc(d.contacts?.full_name || ''),
    `<a class="cc-btn" href="#/contacts/${d.contact_id}">Open the file</a>`]));
  if (unsigned.length) F.push([60 + viewed.length * 3, 'b', 'CLIENT WAITING', `${unsigned.length} agreement${unsigned.length > 1 ? 's' : ''} sent, not signed`,
    esc(unsigned.slice(0, 3).map((a) => `${a.contacts?.full_name || a.number} (${Math.max(0, -days(String(a.sent_at || '').slice(0, 10)))} days)`).join(' · ')), '<a class="cc-btn" href="#/agreements">See agreements</a>']);
  const sigBad = sigs.filter((s) => s.status !== 'sent'), sigWait = sigs.filter((s) => s.status === 'sent');
  if (sigBad.length) F.push([75, 'r', 'SIGNING STOPPED', `${sigBad.length} document${sigBad.length > 1 ? 's' : ''} declined or expired`, esc(sigBad.slice(0, 3).map((s) => `${s.title}${s.contacts ? ` (${s.contacts.full_name})` : ''}`).join(' · ')),
    `<a class="cc-btn" href="#/esign/${sigBad[0].id}">Open</a><a class="cc-btn l" href="#/esign?tab=stopped">Graceful Sign</a>`]);
  if (sigWait.length) F.push([52 + Math.min(10, sigWait.length), 'b', 'WAITING FOR SIGNATURE', `${sigWait.length} document${sigWait.length > 1 ? 's' : ''} out for signature`,
    esc(sigWait.slice(0, 3).map((s) => `${s.contacts?.full_name || s.title} (${Math.max(0, -days(String(s.sent_at || '').slice(0, 10)))} days)`).join(' · ')), '<a class="cc-btn" href="#/esign?tab=sent">See who hasn\'t signed</a>']);
  if (overdueInv.length) F.push([55, 'g', 'MONEY OWED', `${overdueInv.length} invoice${overdueInv.length > 1 ? 's' : ''} overdue · ${money(overdueInv.reduce((s, i) => s + +i.balance, 0))}`,
    esc(overdueInv.slice(0, 3).map((i) => i.contacts?.full_name || i.number).join(' · ')), '<a class="cc-btn" href="#/invoices">Open invoices</a>']);
  if (earned.length) F.push([50, 'g', 'EARNED FEES', `${earned.length} client${earned.length > 1 ? 's' : ''} with earned fees in trust`, 'Invoice the work, then transfer from trust', '<a class="cc-btn" href="#/trust">Open Trust</a>']);
  // Work to bill: charges waiting for the owner's approval; work assigned to me to prepare
  const billReady = bills.filter((b) => b.status === 'ready'), billMine = bills.filter((b) => b.status === 'todo' && b.assigned_to === state.profile.id);
  if (state.profile.role === 'owner' && billReady.length) F.push([80, 'g', 'BILLING · APPROVE', `${billReady.length} charge${billReady.length > 1 ? 's' : ''} waiting for your approval · ${money(billReady.reduce((s, b) => s + +b.amount, 0))}`,
    esc(billReady.slice(0, 3).map((b) => b.contacts?.full_name || '').join(' · ')), '<a class="cc-btn" href="#/billing?tab=ready">Review and approve</a>']);
  if (billMine.length) F.push([58, 'b', 'WORK TO BILL', `${billMine.length} charge${billMine.length > 1 ? 's' : ''} for you to prepare`,
    esc(billMine.slice(0, 3).map((b) => b.contacts?.full_name || '').join(' · ')), '<a class="cc-btn" href="#/billing?tab=todo">Prepare</a>']);
  const top = F.sort((a, b) => b[0] - a[0]).slice(0, 3);
  el.querySelector('#ccFocus').innerHTML = top.length ? top.map(([, k, tag, t, sub, act], i) => `<div class="cc-f ${k}" style="animation-delay:${i * 70}ms"><span class="cc-tag">${tag}</span><b>${t}</b><p>${sub}</p><div class="a">${act}</div></div>`).join('')
    : `<div class="cc-f ok"><span class="cc-tag">ALL CLEAR</span><b>Nothing urgent today</b><p>No overdue deadlines, money to move or clients waiting. A good day to move files forward.</p><div class="a"><a class="cc-btn l" href="#/today">See today</a></div></div>`;

  // ── Headline numbers ──
  const active = cases.filter((c) => ACTIVE.includes(c.status));
  const newPerMonth = ms.map((m) => cases.filter((c) => String(c.opened_on || c.created_at).slice(0, 7) === m).length);
  const recv = (m) => pays.filter((x) => x.method !== 'trust' && String(x.payment_date).slice(0, 7) === m).reduce((s, x) => s + +x.amount, 0);
  const recvM = ms.map(recv), thisM = recvM[recvM.length - 1], lastM = recvM[recvM.length - 2];
  const dec = cases.filter((c) => String(c.decision_on || '').slice(0, 4) === yr), appr = dec.filter((c) => c.status === 'approved').length, refu = dec.filter((c) => c.status === 'refused').length;
  const rate = appr + refu ? Math.round((appr / (appr + refu)) * 100) : null;
  const k = [];
  if (crm) k.push(`<a class="cc-kp" href="#/cases"><small>Active files</small><div class="v"><b>${active.length}</b><em>${newPerMonth[8]} new this month</em></div>${spark(newPerMonth, '#0A1F44')}</a>`);
  if (fin) k.push(`<a class="cc-kp" href="#/accounting"><small>Received this month</small><div class="v"><b>${money(thisM)}</b>${lastM ? `<em class="${thisM < lastM ? 'r' : ''}">${thisM >= lastM ? '+' : ''}${Math.round(((thisM - lastM) / lastM) * 100)}% vs last month</em>` : ''}</div>${spark(recvM, '#B8861F')}</a>`);
  if (fin) k.push(`<a class="cc-kp" href="#/invoices"><small>Owing to you</small><div class="v"><b class="${owing ? 'r' : ''}">${money(owing)}</b>${overdueInv.length ? `<em class="r">${overdueInv.length} overdue</em>` : '<em>none overdue</em>'}</div><div class="cc-bar"><i style="width:${owing ? Math.min(100, Math.round((overdueInv.reduce((s, i) => s + +i.balance, 0) / owing) * 100)) : 0}%;background:#D92D20"></i></div></a>`);
  if (crm) k.push(`<a class="cc-kp" href="#/cases"><small>Decisions this year</small><div class="v"><b>${appr}</b><em>${rate === null ? 'approved' : `approved · ${rate}% success`}</em></div><div class="cc-bar"><i style="width:${rate ?? 0}%;background:#12B76A"></i></div></a>`);
  el.querySelector('#ccKpi').innerHTML = k.join('');

  // ── Where every client is ──
  if (crm) {
    const st = (s) => contacts.filter((c) => s.includes(c.stage)).length;
    const leadsToday = contacts.filter((c) => ['new', 'contacted'].includes(c.stage) && String(c.created_at).slice(0, 10) === day()).length;
    const prep = cases.filter((c) => ['open', 'in_progress'].includes(c.status)), sub = cases.filter((c) => ['submitted', 'decision_pending'].includes(c.status));
    const decM = cases.filter((c) => ['approved', 'refused'].includes(c.status) && String(c.decision_on || '').slice(0, 7) === day().slice(0, 7));
    const subDays = sub.map((c) => -days(c.opened_on || c.created_at)).filter((n) => n > 0), avg = subDays.length ? Math.round(subDays.reduce((s, n) => s + n, 0) / subDays.length) : null;
    const nextAppt = appts.find((a) => new Date(a.starts_at) > new Date());
    const cols = [['NEW LEAD', st(['new', 'contacted']), leadsToday ? `${leadsToday} new today` : 'from website and calls', '#/pipeline', '#C9D3E6'],
      ['CONSULTATION', st(['consultation_booked', 'assessed']), nextAppt ? `Next: ${new Date(nextAppt.starts_at).toLocaleTimeString('en-CA', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })}` : 'booked or assessed', '#/pipeline', '#8FA6CF'],
      ['PREPARING', prep.length, 'files being prepared', '#/cases', '#D6A23A'],
      ['AT IRCC', sub.length, avg ? `open ${avg} days on average` : 'submitted, waiting', '#/cases', '#0A1F44'],
      ['DECIDED', decM.length, `this month${decM.length ? ` · ${decM.filter((c) => c.status === 'approved').length} approved` : ''}`, '#/cases', '#12B76A']];
    const tot = cols.reduce((s, c) => s + c[1], 0) || 1;
    el.querySelector('#ccPipe').innerHTML = `<div class="h"><h2>Where every client is</h2><a href="#/pipeline">Open the board</a></div>
      <div class="cc-pipe">${cols.map(([l, n, s, h], i) => `<a class="cc-st${i === 4 ? ' ok' : ''}" href="${h}"><small>${l}</small><b>${n}</b><span>${esc(s)}</span></a>`).join('')}</div>
      <div class="cc-strip" aria-hidden="true">${cols.map((c) => `<i style="flex:${c[1]};background:${c[4]}"></i>`).join('')}</div>`;
    if (tot === 1 && !cols.some((c) => c[1])) el.querySelector('.cc-strip').remove();
  } else el.querySelector('#ccPipe').remove();

  // ── Today's schedule ──
  el.querySelector('#ccToday').innerHTML = `<div class="h"><h2>Today</h2><a href="#/calendar">Calendar</a></div>${appts.length ? appts.map((a) => `<a class="cc-ev" href="${a.contact_id ? `#/contacts/${a.contact_id}` : '#/calendar'}"><b>${new Date(a.starts_at).toLocaleTimeString('en-CA', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })}</b><div><span>${esc(a.title || a.contacts?.full_name || 'Appointment')}</span><small>${esc([a.contacts?.full_name && a.title ? a.contacts.full_name : '', a.meeting_link ? 'Online' : a.location || ''].filter(Boolean).join(' · '))}</small></div></a>`).join('')
    : '<div class="cc-empty">No appointments today.</div>'}`;

  // ── Files needing attention: active files by their next deadline (late first), then files with no next step ──
  if (crm) {
    const next = new Map(); dls.forEach((d) => { if (!next.has(d.contact_id)) next.set(d.contact_id, d); });
    const rows = active.map((c) => ({ c, d: next.get(c.contact_id) })).sort((a, b) => (a.d ? days(a.d.due_on) : 999) - (b.d ? days(b.d.due_on) : 999)).slice(0, 8);
    el.querySelector('#ccRisk').innerHTML = `<div class="h"><h2>Files needing attention</h2><span>Active files, the most at risk first</span></div>
      ${rows.length ? `<div style="overflow-x:auto"><table class="cc-t"><thead><tr><th>Client</th><th>Application</th><th>Stage</th><th>Next step</th><th>Due</th></tr></thead><tbody>
      ${rows.map(({ c, d }) => `<tr class="click" data-href="#/contacts/${c.contact_id}"><td><b>${esc(c.contacts?.full_name || '')}</b></td><td style="color:#475467">${esc(c.application_type || c.title || '')}</td>
        <td style="width:150px"><div class="cc-bar" style="margin:0"><i style="width:${READY[c.status] || 10}%;background:${c.status === 'submitted' || c.status === 'decision_pending' ? '#0A1F44' : '#D6A23A'}"></i></div><small style="color:#667085">${esc(String(c.status).replace(/_/g, ' '))}</small></td>
        <td>${d ? esc(d.title) : '<span style="color:#B54708">No next step set</span>'}</td><td>${d ? dueChip(d.due_on) : '<span class="cc-due n">—</span>'}</td></tr>`).join('')}</tbody></table></div>`
      : '<div class="cc-empty">No active files.</div>'}`;
    el.querySelector('#ccRisk').onclick = (e) => { const r = e.target.closest('tr[data-href]'); if (r) location.hash = r.dataset.href; };
  }
}
