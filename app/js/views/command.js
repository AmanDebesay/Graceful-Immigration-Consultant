// Command centre (the home page): the three things that matter most today ("Focus now"), the practice's headline numbers
// with their trend, where every client is (lead → decision), today's schedule, the files most at risk, and shortcuts.
// Everything is read live from the same tables as the rest of the dashboard; what a person may not see is left out.
import { db, state, can, isStaff, esc, icon, fmtDate, toast, fail } from '../core.js';

const CSS = `<style id="ccCss2">
.cc{display:flex;flex-direction:column;gap:18px;color:#1C2333}.cc-mv{display:flex;flex-direction:column;gap:18px}#ccMvBar{margin:-10px 0 -10px}
.hm-top{display:flex;flex-wrap:wrap;align-items:center;gap:16px}
.hm-hi{flex:1 1 340px;min-width:0}.hm-hi>span{font-size:14px;font-weight:700;color:#1F56D0}
.hm-hi h1{margin:2px 0 4px;font-family:var(--sans);font-size:34px;font-weight:800;color:#0F1B33;letter-spacing:-.02em;line-height:1.15}
.hm-hi p{margin:0;color:#475467;font-size:14.5px}
.hm-qa{display:flex;gap:10px;flex-wrap:wrap}
.hm-q{width:116px;min-height:86px;background:#fff;border:1px solid #E1E6EF;border-radius:16px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;font:inherit;font-size:13px;font-weight:700;color:#0F1B33!important;cursor:pointer;box-shadow:0 1px 2px rgba(17,26,44,.05),0 10px 22px -16px rgba(17,26,44,.35);text-decoration:none;transition:transform .15s,border-color .15s;padding:10px 8px;text-align:center;line-height:1.2}
.hm-q svg{width:27px;height:27px;color:var(--tc,#1F56D0)}.hm-q:hover{transform:translateY(-2px);border-color:#BFD2FF}.hm-q:disabled{opacity:.7;cursor:wait}
.hm-card{background:#fff;border:1px solid #E1E6EF;border-radius:18px;padding:18px 20px;display:flex;flex-direction:column;gap:12px;min-width:0;box-shadow:0 1px 2px rgba(17,26,44,.05),0 12px 28px -20px rgba(17,26,44,.35)}
.hm-h{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.hm-h>svg{width:28px;height:28px;color:#E8912D;flex:none}
.hm-h h2{margin:0;font-family:var(--sans);font-size:19px;font-weight:800;color:#0F1B33;letter-spacing:-.01em}.hm-h .s{font-size:13px;color:#5B6678}
.hm-h a.go{margin-left:auto;font-size:13.5px;font-weight:700;color:#1F56D0;text-decoration:none;display:inline-flex;gap:6px;align-items:center}.hm-h a.go svg{width:16px;height:16px}
.hm-fr{display:grid;grid-template-columns:42px minmax(0,1fr) auto auto;gap:14px;align-items:center;padding:11px 4px;border-top:1px solid #EEF1F5;animation:ccIn .35s ease both}.hm-fr:first-child{border-top:0}
.hm-fi{width:42px;height:42px;border-radius:12px;display:grid;place-items:center;background:var(--tb);color:var(--tc)}.hm-fi svg{width:21px;height:21px}
.hm-fr b{display:block;font-size:14.5px;color:#0F1B33;line-height:1.3}.hm-fr p{margin:2px 0 0;font-size:13px;color:#5B6678;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hm-tag{font-size:12px;font-weight:700;border-radius:999px;padding:5px 12px;white-space:nowrap;background:var(--tb);color:var(--tc)}
.hm-fa{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}.hm-fa .cc-btn{min-height:34px;font-size:12.5px;padding:0 12px}
.cc-btn{display:inline-flex;align-items:center;min-height:40px;padding:0 14px;border-radius:10px;font-weight:700;font-size:13px;background:#1F56D0;color:#fff!important;text-decoration:none}
.cc-btn.l{background:#fff;color:#1C3F8F!important;border:1px solid #BACBEF}
@media (max-width:800px){.hm-fr{grid-template-columns:42px minmax(0,1fr)}.hm-tag,.hm-fa{grid-column:2;justify-self:start}}
.hm-k{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px}
.cc-2{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:16px}.cc-2>.wide{grid-column:span 2}@media (max-width:900px){.cc-2>.wide{grid-column:auto}}
.hm-pipe{display:flex;gap:26px;align-items:center;flex-wrap:wrap}
.hm-dn{position:relative;width:190px;height:190px;flex:none}.hm-dn svg{width:100%;height:100%;transform:rotate(-90deg)}
.hm-dn div{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}.hm-dn b{font-size:34px;font-weight:800;color:#0F1B33;line-height:1}.hm-dn small{font-size:12.5px;color:#475467;font-weight:600;margin-top:4px}
.hm-lg{flex:1 1 240px;display:flex;flex-direction:column;gap:4px;min-width:0}
.hm-lg a{display:grid;grid-template-columns:12px minmax(0,1fr) auto;gap:10px;align-items:center;padding:7px 8px;border-radius:10px;text-decoration:none;color:inherit}.hm-lg a:hover{background:#F4F7FF}
.hm-lg i{width:12px;height:12px;border-radius:4px}.hm-lg span{font-size:14px;font-weight:700;color:#1F2937}.hm-lg span small{display:block;font-size:12px;font-weight:500;color:#5B6678}
.hm-lg em{font-style:normal;font-size:14px;font-weight:800;color:#0F1B33;white-space:nowrap}.hm-lg em small{font-weight:600;color:#5B6678;margin-left:4px}
.cc-ev{display:flex;gap:12px;align-items:center;text-decoration:none;color:inherit;padding:8px 4px;border-top:1px solid #EEF1F5}.cc-ev:first-of-type{border-top:0}
.cc-ev b{font-size:12.5px;color:#1F56D0;background:#EAF1FF;border-radius:10px;padding:6px 8px;min-width:70px;text-align:center;flex:none}.cc-ev div{display:flex;flex-direction:column;min-width:0}.cc-ev div span{font-size:14px;font-weight:700;color:#0F1B33}.cc-ev div small{font-size:12.5px;color:#5B6678}
.cc-bar{height:8px;border-radius:99px;background:#EEF1F5;overflow:hidden}.cc-bar i{display:block;height:100%;border-radius:99px}
.hm-t{min-width:720px}.hm-t tr.click{cursor:pointer}
.cc-due{font-weight:700;font-size:12px;border-radius:999px;padding:4px 11px;white-space:nowrap}.cc-due.r{background:#FEE4E2;color:#B42318}.cc-due.y{background:#FEF0C7;color:#93370D}.cc-due.g{background:#E0EAFF;color:#1849A9}.cc-due.n{background:#F2F4F7;color:#475467}
.hm-sc{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.cc-chip{min-height:40px;display:inline-flex;align-items:center;gap:8px;border:1px solid #CFDCF5;background:#F5F8FF;border-radius:12px;padding:0 14px;font-size:13.5px;font-weight:600;color:#0F1B33;text-decoration:none}.cc-chip:hover{background:#EAF1FF;border-color:#9DB8F0}.cc-chip svg{width:16px;height:16px;color:#1F56D0}
.cc-empty{color:#5B6678;font-size:13.5px}
@keyframes ccIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.hm-fr{animation:none}.hm-q{transition:none}}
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
const head = (ic, title, sub, href, link) => `<div class="hm-h">${icon(ic)}<h2>${title}</h2>${sub ? `<span class="s">${sub}</span>` : ''}${href ? `<a class="go" href="${href}">${link} ${icon('arrowr')}</a>` : ''}</div>`;
const tile = (href, tone, ic, label, value, note, cls = '') => `<a class="kp t-${tone}" href="${href}"><span class="kp-i">${icon(ic)}</span><div class="kp-b"><small>${label}</small><b>${value}</b>${note ? `<em class="${cls}">${cls === 'up' ? '↑ ' : cls === 'down' ? '↓ ' : cls === 'warn' ? icon('alert') : ''}${note}</em>` : ''}</div></a>`;
const FTONE = { r: 'red', g: 'amber', b: 'blue', ok: 'green' };
const ficon = (tag) => /OVERDUE|STOPPED/.test(tag) ? 'alert' : /CALL/.test(tag) ? 'phone' : /TRUST|EARNED/.test(tag) ? 'lock' : /MONEY|OWED/.test(tag) ? 'dollar' : /BILL/.test(tag) ? 'wallet' : /SIGN|WAITING/.test(tag) ? 'pen' : /DUE/.test(tag) ? 'calendar' : 'checksq';

// A small waving Canadian flag next to the greeting: the flag is cut into thin strips that move one after another.
const FLAG_SVG = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 9600 4800'><path fill='%23D52B1E' d='M0 0h2400v4800H0zM7200 0h2400v4800H7200z'/><path fill='%23fff' d='M2400 0h4800v4800H2400z'/><path fill='%23D52B1E' d='m4890 4430-45-863a95 95 0 0 1 111-98l859 151-116-320a65 65 0 0 1 20-73l941-762-212-99a65 65 0 0 1-34-79l186-572-542 115a65 65 0 0 1-73-38l-105-247-423 454a65 65 0 0 1-111-57l204-1052-327 189a65 65 0 0 1-91-27l-332-652-332 652a65 65 0 0 1-91 27l-327-189 204 1052a65 65 0 0 1-111 57l-423-454-105 247a65 65 0 0 1-73 38l-542-115 186 572a65 65 0 0 1-34 79l-212 99 941 762a65 65 0 0 1 20 73l-116 320 859-151a95 95 0 0 1 111 98l-45 863z'/></svg>`;
const FLAG = `<span class="cc-flag" role="img" aria-label="Canada" style="--flag:url(&quot;data:image/svg+xml,${FLAG_SVG.replace(/"/g, "'")}&quot;)">${Array.from({ length: 12 }, (_, i) => `<i style="background-position:${-i * 5}px 0;animation-delay:${(i * 0.12).toFixed(2)}s"></i>`).join('')}</span>`;

export async function render(el, _p, ctx) {
  const p = state.profile, owner = p.role === 'owner', crm = can('crm.view'), fin = can('finance.view');
  ctx?.setTitle?.('Command centre');
  const hour = +new Date().toLocaleString('en-CA', { timeZone: TZ, hour: 'numeric', hour12: false });
  const ce = can('crm.edit'), fm = can('finance.manage');
  const QA = [[ce, 'qNc', 'userplus', 'New client', 'blue'], [ce, 'qCase', 'folder', 'New case', 'blue'], [ce, 'qApt', 'calendar', 'Book consultation', 'purple'],
    [can('documents.view'), 'qDoc', 'upload', 'Upload document', 'purple'], [fm, 'qInv', 'file', 'Create invoice', 'green'], [isStaff(), 'qMail', 'mail', 'Send email', 'blue']].filter((x) => x[0]);
  el.innerHTML = `${CSS}<div class="cc">
    <div class="hm-top"><div class="hm-hi"><span>${new Date().toLocaleDateString('en-CA', { timeZone: TZ, weekday: 'long', month: 'long', day: 'numeric' })}</span>
      <h1>Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, ${esc((p.full_name || '').split(' ')[0] || 'there')}!${FLAG}</h1><p>Here's what's happening in your immigration practice today.</p></div>
      <div class="hm-qa">${QA.map(([, id, ic, l, tone]) => `<button type="button" class="hm-q t-${tone}" id="${id}">${icon(ic)}${l}</button>`).join('')}
      ${owner ? `<button type="button" class="hm-q t-green" id="ccXl" title="Download every client, file, billing line, trust line, key date, document and activity as the Client Tracker workbook">${icon('download')}Export to Excel</button>` : ''}
      <button type="button" class="hm-q t-amber" id="ccNew" title="Everything you can create">${icon('plus')}More…</button></div></div>
    <div id="ccMvBar"></div><div class="cc-mv" id="ccMv"><div data-card="focus"><section class="hm-card" aria-label="Focus now">${head('pulse', 'Focus now', 'The things that matter most today. Everything else can wait.', '#/today', 'View all for today')}
      <div class="hm-fl" id="ccFocus"><div class="cc-empty">Looking at your day…</div></div></section></div>
    <div data-card="kpi"><section class="hm-k" id="ccKpi" aria-label="Practice numbers"></section></div>
    ${fin ? '<div data-card="money"><section class="hm-card" id="ccMoney" aria-label="Money in by day"></section></div>' : ''}
    <div data-card="pipe"><div class="cc-2"><section class="hm-card wide" id="ccPipe" aria-label="Where every client is"></section><section class="hm-card" id="ccToday" aria-label="Today"></section></div></div>
    ${crm ? '<div data-card="risk"><section class="hm-card" id="ccRisk" aria-label="Files needing attention"></section></div>' : ''}
    <div data-card="shortcuts"><section class="hm-card" aria-label="Shortcuts">${head('bolt', 'Shortcuts', 'One click to the things you do most.')}<div class="hm-sc">
      <a class="cc-chip" href="#/today">${icon('sun')} Everything due today</a>
      ${owner ? `<a class="cc-chip" href="#/intake">${icon('sparkle')} Read a new IRCC letter or email with AI</a><a class="cc-chip" href="#/assistant?q=${encodeURIComponent('What changed recently in IRCC processing that could affect my clients?')}">${icon('sparkle')} Ask the assistant</a>` : ''}
      ${fin ? `<a class="cc-chip" href="#/trust">${icon('lock')} Trust transfers</a>` : ''}
      <a class="cc-chip" href="#/overview">${icon('bars')} Practice overview and charts</a></div></section></div></div>
  </div>`;
  const qa = { qNc: () => (location.hash = '#/contacts?new=1'), qCase: async () => (await import('../crm.js')).editCase(), qApt: async () => (await import('../crm.js')).editAppointment(),
    qDoc: () => (location.hash = '#/documents'), qInv: async () => (await import('../fin.js')).newInvoice(), qMail: () => (location.hash = '#/email') };
  QA.forEach(([, id]) => { el.querySelector('#' + id).onclick = () => Promise.resolve(qa[id]()).catch(fail); });
  import('../sortable-cards.js').then((m) => m.sortableCards(el.querySelector('#ccMv'), 'command', { bar: el.querySelector('#ccMvBar') })).catch(() => {});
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
  const top = F.sort((a, b) => b[0] - a[0]).slice(0, 4);
  const cap = (t) => t.charAt(0) + t.slice(1).toLowerCase();
  el.querySelector('#ccFocus').innerHTML = top.length ? top.map(([, k, tag, t, sub, act], i) => `<div class="hm-fr t-${FTONE[k] || 'blue'}" style="animation-delay:${i * 60}ms"><span class="hm-fi">${icon(ficon(tag))}</span>
      <div style="min-width:0"><b>${t}</b><p>${sub}</p></div><span class="hm-tag">${cap(tag)}</span><div class="hm-fa">${act}</div></div>`).join('')
    : `<div class="hm-fr t-green"><span class="hm-fi">${icon('check')}</span><div><b>Nothing urgent today</b><p>No overdue deadlines, money to move or clients waiting. A good day to move files forward.</p></div><span class="hm-tag">All clear</span><div class="hm-fa"><a class="cc-btn l" href="#/today">See today</a></div></div>`;

  // ── Headline numbers ──
  const active = cases.filter((c) => ACTIVE.includes(c.status));
  const newPerMonth = ms.map((m) => cases.filter((c) => String(c.opened_on || c.created_at).slice(0, 7) === m).length);
  const recv = (m) => pays.filter((x) => x.method !== 'trust' && String(x.payment_date).slice(0, 7) === m).reduce((s, x) => s + +x.amount, 0);
  const recvM = ms.map(recv), thisM = recvM[recvM.length - 1], lastM = recvM[recvM.length - 2];
  const dec = cases.filter((c) => String(c.decision_on || '').slice(0, 4) === yr), appr = dec.filter((c) => c.status === 'approved').length, refu = dec.filter((c) => c.status === 'refused').length;
  const rate = appr + refu ? Math.round((appr / (appr + refu)) * 100) : null;
  const k = [], overdueSum = overdueInv.reduce((s, i) => s + +i.balance, 0), wk = dls.filter((d) => days(d.due_on) >= 0 && days(d.due_on) <= 7);
  const pct = lastM ? Math.round(((thisM - lastM) / lastM) * 100) : null;
  if (crm) k.push(tile('#/cases', 'blue', 'folder', 'Active files', active.length, `${newPerMonth[8]} new this month`, newPerMonth[8] ? 'up' : ''));
  if (fin) k.push(tile('#/accounting', 'green', 'dollar', 'Received this month', money(thisM), pct === null ? '' : `${pct >= 0 ? '+' : ''}${pct}% vs last month`, pct === null ? '' : pct >= 0 ? 'up' : 'down'));
  if (fin) k.push(tile('#/invoices', overdueInv.length ? 'red' : 'amber', 'wallet', 'Owing to you', money(owing), overdueInv.length ? `${overdueInv.length} overdue · ${money(overdueSum)}` : 'none overdue', overdueInv.length ? 'warn' : ''));
  if (crm) k.push(tile('#/deadlines', 'purple', 'calendar', 'Upcoming deadlines', wk.length, late.length ? `${late.length} overdue · next 7 days` : 'Next 7 days', late.length ? 'warn' : ''));
  if (crm) k.push(tile('#/cases', 'teal', 'check', 'Decisions this year', appr, rate === null ? 'approved' : `approved · ${rate}% success`, rate !== null ? 'up' : ''));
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
    const PC = ['#94A3B8', '#A259E6', '#F5B70A', '#1F6FEB', '#22C55E'], C = 2 * Math.PI * 42, sum = cols.reduce((s, c) => s + c[1], 0);
    let off = 0;
    const arcs = sum ? cols.map((c, i) => { const len = (c[1] / sum) * C; const a = len > 0 ? `<circle cx="50" cy="50" r="42" fill="none" stroke="${PC[i]}" stroke-width="15" stroke-dasharray="${Math.max(0, len - (len > 3 ? 1.2 : 0)).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}"/>` : ''; off += len; return a; }).join('') : `<circle cx="50" cy="50" r="42" fill="none" stroke="#EEF1F5" stroke-width="15"/>`;
    const title = (l) => ({ 'NEW LEAD': 'New lead', CONSULTATION: 'Consultation', PREPARING: 'Preparing', 'AT IRCC': 'At IRCC', DECIDED: 'Decided' }[l] || l);
    el.querySelector('#ccPipe').innerHTML = `${head('layers', 'Where every client is', '', '#/pipeline', 'Open the board')}
      <div class="hm-pipe"><div class="hm-dn"><svg viewBox="0 0 100 100" aria-hidden="true">${arcs}</svg><div><b>${sum}</b><small>clients &amp; files</small></div></div>
      <div class="hm-lg">${cols.map(([l, n, sb, h], i) => `<a href="${h}"><i style="background:${PC[i]}"></i><span>${title(l)}<small>${esc(sb)}</small></span><em>${n}<small>(${sum ? Math.round((n / sum) * 100) : 0}%)</small></em></a>`).join('')}</div></div>`;
    void tot;
  } else el.querySelector('#ccPipe').remove();

  // ── Today's schedule ──
  el.querySelector('#ccToday').innerHTML = `${head('clock', 'Today', '', '#/calendar', 'View calendar')}${appts.length ? appts.map((a) => `<a class="cc-ev" href="${a.contact_id ? `#/contacts/${a.contact_id}` : '#/calendar'}"><b>${new Date(a.starts_at).toLocaleTimeString('en-CA', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })}</b><div><span>${esc(a.title || a.contacts?.full_name || 'Appointment')}</span><small>${esc([a.contacts?.full_name && a.title ? a.contacts.full_name : '', a.meeting_link ? 'Online' : a.location || ''].filter(Boolean).join(' · '))}</small></div></a>`).join('')
    : '<div class="cc-empty">No appointments today.</div>'}`;

  // ── Files needing attention: active files by their next deadline (late first), then files with no next step ──
  if (crm) {
    const next = new Map(); dls.forEach((d) => { if (!next.has(d.contact_id)) next.set(d.contact_id, d); });
    const rows = active.map((c) => ({ c, d: next.get(c.contact_id) })).sort((a, b) => (a.d ? days(a.d.due_on) : 999) - (b.d ? days(b.d.due_on) : 999)).slice(0, 8);
    el.querySelector('#ccRisk').innerHTML = `${head('alert', 'Files needing attention', 'Active files, the most at risk first', '#/deadlines', 'All deadlines')}
      ${rows.length ? `<div style="overflow-x:auto"><table class="t hm-t"><thead><tr><th>Client</th><th>Application</th><th>Stage</th><th>Next step</th><th>Due</th></tr></thead><tbody>
      ${rows.map(({ c, d }) => `<tr class="click" data-href="#/contacts/${c.contact_id}"><td><b>${esc(c.contacts?.full_name || '')}</b></td><td style="color:#5B6678">${esc(c.application_type || c.title || '')}</td>
        <td style="width:150px"><div class="cc-bar" style="margin:0"><i style="width:${READY[c.status] || 10}%;background:${c.status === 'submitted' || c.status === 'decision_pending' ? '#1F6FEB' : '#F5B70A'}"></i></div><small style="color:#667085">${esc(String(c.status).replace(/_/g, ' '))}</small></td>
        <td>${d ? esc(d.title) : '<span style="color:#B54708">No next step set</span>'}</td><td>${d ? dueChip(d.due_on) : '<span class="cc-due n">—</span>'}</td></tr>`).join('')}</tbody></table></div>`
      : '<div class="cc-empty">No active files.</div>'}`;
    el.querySelector('#ccRisk').onclick = (e) => { const r = e.target.closest('tr[data-href]'); if (r) location.hash = r.dataset.href; };
  }
}
