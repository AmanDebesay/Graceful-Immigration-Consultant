// Goals & KPIs: targets per employee (e.g. TikTok 10,000 followers this month), progress against the clock,
// a weighted score per person, and Excel / PDF scorecards. The owner (staff.manage) sets goals for everyone;
// each person sees their own and records progress. Some goals count themselves from data already in the hub.
import { db, state, can, esc, icon, modal, toast, fail, fmtDate, confirmBox, avatarHtml, rpc, ROLE_LABEL, timeAgo } from '../core.js';
import { abDate } from '../calls-common.js';
import { counts as dcCounts, badge as dcBadge, openThread } from '../discussion.js';

export const CHANNELS = [['TikTok', '#111111'], ['YouTube', '#E62117'], ['Instagram', '#C13584'], ['Facebook', '#1877F2'], ['LinkedIn', '#0A66C2'],
  ['WhatsApp', '#1FA855'], ['Telegram', '#229ED9'], ['X', '#111111'], ['Website', '#0B2A5C'], ['Google', '#4285F4']];
const CH = Object.fromEntries(CHANNELS);
const GRAD = { TikTok: ['#25F4EE', '#FE2C55'], YouTube: ['#FF5A4F', '#C4120A'], Instagram: ['#F58529', '#DD2A7B'], Facebook: ['#5AA2FF', '#1877F2'],
  LinkedIn: ['#3D8FD6', '#0A66C2'], WhatsApp: ['#5BE38A', '#1FA855'], Telegram: ['#5BC2F0', '#229ED9'] };
const CATS = [['growth', 'Audience growth'], ['content', 'Content'], ['leads', 'Leads & calls'], ['sales', 'Sales'], ['clients', 'Client service'],
  ['quality', 'Quality'], ['learning', 'Learning'], ['admin', 'Admin & time'], ['other', 'Other']];
const CAT = Object.fromEntries(CATS);
const SRC = [['manual', 'The employee updates the number'],
  ['client_calls', 'Counts itself: calls to clients logged on their file (Log activity → Call)'], ['emails_sent', 'Counts itself: emails to clients logged on their file'],
  ['tasks_done', 'Counts itself: tasks they completed'], ['tasks_assigned', 'Counts itself: tasks they assigned to someone else'],
  ['checklists_done', 'Counts itself: document checklists they finished (approved)'], ['deadlines_met', 'Counts itself: deadlines done on or before the due date'],
  ['cases_submitted', 'Counts itself: applications assigned to them marked Submitted'], ['cases_opened', 'Counts itself: new client files opened'],
  ['invoices_sent', 'Counts itself: invoices they sent'], ['payments_recorded', 'Counts itself: payments they recorded'], ['expenses_recorded', 'Counts itself: expenses they recorded'],
  ['calls_logged', 'Counts itself: calls they logged in the Call Log'], ['active_hours', 'Counts itself: their active hours in the dashboard'],
  ['posts_published', 'Counts itself: posts marked Posted in the Marketing plan'], ['new_followers', 'Counts itself: new followers added up from posts in the Marketing plan'],
  ['social_calls', 'Counts itself: calls from social media in the Call Log'], ['consults_paid', 'Counts itself: paid consultations booked online (whole business)']];
const SRC_SHORT = { manual: 'Updated by hand', client_calls: 'Client calls logged', emails_sent: 'Client emails logged', tasks_done: 'Tasks completed', tasks_assigned: 'Tasks assigned to others',
  checklists_done: 'Checklists approved', deadlines_met: 'Deadlines met on time', cases_submitted: 'Applications submitted', cases_opened: 'Files opened', invoices_sent: 'Invoices sent',
  payments_recorded: 'Payments recorded', expenses_recorded: 'Expenses recorded', calls_logged: 'Call Log: calls logged', active_hours: 'Work Time: active hours',
  posts_published: 'Marketing plan: posts', new_followers: 'Marketing plan: followers', social_calls: 'Call Log: social media calls', consults_paid: 'Online bookings: paid' };
const MEASURE = [['total', 'Reach a total of'], ['gain', 'Grow by'], ['max', 'Stay at or below']];
export const ST_LABEL = { achieved: 'Achieved', on_track: 'On track', behind: 'Behind', at_risk: 'At risk', missed: 'Missed', cancelled: 'Cancelled', upcoming: 'Starts soon' };
const ST_COLOR = { achieved: '#12B76A', on_track: '#2F64C4', behind: '#F79009', at_risk: '#F04438', missed: '#F04438', cancelled: '#98A2B3', upcoming: '#98A2B3' };
// Suggested goals for each role: what that person is responsible for. ico = icon, d = what the employee is asked to do.
const G = (title, unit, target, source, category, ico, d, extra = {}) => ({ title, unit, target, source, category, ico, d, ...extra });
const ROLE_GOALS = {
  assistant: ['Office assistant', [
    G('Call clients for missing documents', 'calls', 60, 'client_calls', 'clients', 'phone', 'Call clients whose files are missing documents. Log every call on the client’s file (Log activity → Call) so it counts.'),
    G('Follow-up emails to clients', 'emails', 40, 'emails_sent', 'clients', 'mail', 'Send reminders and updates from the client’s file so they are logged.'),
    G('Assign tasks to the team', 'tasks', 20, 'tasks_assigned', 'admin', 'users', 'Turn calls, emails and requests into tasks for the right person, with a due date.'),
    G('Complete my tasks', 'tasks', 40, 'tasks_done', 'admin', 'checksq', 'Finish the tasks assigned to you and tick them done.'),
    G('Answer and log incoming calls', 'calls', 100, 'calls_logged', 'leads', 'phone', 'Log every incoming call in the Call Log with who called and why.'),
    G('Document checklists completed', 'checklists', 8, 'checklists_done', 'clients', 'clipboard', 'Collect and check the documents on the checklists assigned to you.'),
    G('New client files opened', 'files', 5, 'cases_opened', 'clients', 'folder', 'Open the client file and case as soon as a client signs.'),
  ]],
  case_manager: ['Case manager', [
    G('Applications submitted', 'applications', 6, 'cases_submitted', 'clients', 'briefcase', 'Submit complete applications and mark the case Submitted.'),
    G('Document checklists completed', 'checklists', 10, 'checklists_done', 'clients', 'clipboard', 'Finish the document checklists assigned to you.'),
    G('Deadlines met on time', 'deadlines', 15, 'deadlines_met', 'quality', 'clock', 'Complete each deadline on or before its due date.'),
    G('Client update calls', 'calls', 40, 'client_calls', 'clients', 'phone', 'Call clients with updates. Log each call on the client’s file.'),
    G('Complete my tasks', 'tasks', 40, 'tasks_done', 'admin', 'checksq', 'Finish the tasks assigned to you and tick them done.'),
  ]],
  bookkeeper: ['Bookkeeper', [
    G('Invoices sent', 'invoices', 30, 'invoices_sent', 'sales', 'file', 'Invoice every completed service within 2 days.'),
    G('Payments recorded', 'payments', 30, 'payments_recorded', 'sales', 'dollar', 'Record every payment received the same day.'),
    G('Expenses recorded', 'expenses', 50, 'expenses_recorded', 'admin', 'briefcase', 'Record expenses with their receipts.'),
    G('Follow up unpaid invoices', 'calls', 20, 'client_calls', 'sales', 'phone', 'Call clients with overdue invoices. Log each call on the client’s file.'),
    G('Month-end reconciliation done', 'months', 1, 'manual', 'quality', 'checksq', 'Reconcile the bank and trust accounts and sign off the month in Weekly Report.'),
  ]],
  marketing: ['Marketing & social media', [
    G('Grow TikTok followers', 'followers', 10000, 'manual', 'growth', 'trend', 'Update the follower count every Monday.', { channel: 'TikTok' }),
    G('Grow YouTube subscribers', 'subscribers', 5000, 'manual', 'growth', 'trend', 'Update the subscriber count every Monday.', { channel: 'YouTube' }),
    G('Grow Instagram followers', 'followers', 5000, 'manual', 'growth', 'trend', 'Update the follower count every Monday.', { channel: 'Instagram' }),
    G('Grow Facebook followers', 'followers', 5000, 'manual', 'growth', 'trend', 'Update the follower count every Monday.', { channel: 'Facebook' }),
    G('Publish edited videos', 'videos', 12, 'posts_published', 'content', 'video', 'Mark each video Posted in the Marketing content plan (after RCIC approval).'),
    G('Calls from social media', 'calls', 150, 'social_calls', 'leads', 'phone', 'Counted from the Call Log where the caller found us on social media.'),
    G('Total video views', 'views', 100000, 'manual', 'growth', 'bars', 'Add up the views from all platforms every Monday.'),
  ]],
  rcic: ['RCIC', [
    G('Paid consultations', 'consultations', 20, 'consults_paid', 'sales', 'calendar', 'Paid consultations booked online.'),
    G('Applications submitted', 'applications', 8, 'cases_submitted', 'clients', 'briefcase', 'Applications reviewed, signed and submitted.'),
    G('New retained files', 'files', 6, 'cases_opened', 'sales', 'folder', 'New client files opened after a signed retainer.'),
    G('Deadlines met on time', 'deadlines', 15, 'deadlines_met', 'quality', 'clock', 'Every deadline done on or before its due date.'),
  ]],
};
ROLE_GOALS.owner = ['Owner', [...ROLE_GOALS.rcic[1], G('Calls from social media', 'calls', 150, 'social_calls', 'leads', 'phone', 'Leads from social media in the Call Log.')]];
const ANY_GOALS = [G('Complete my tasks', 'tasks', 40, 'tasks_done', 'admin', 'checksq', 'Finish the tasks assigned to you and tick them done.'),
  G('Active hours in the dashboard', 'hours', 120, 'active_hours', 'admin', 'clock', 'Active working time in the dashboard.')];
const roleGoals = (p) => ROLE_GOALS[p?.role] || ['Team member', ANY_GOALS];

// ── dates (Alberta) ──
const D = (s) => new Date(s + 'T12:00:00');
const ymd = (d) => d.toLocaleDateString('en-CA');
export const addDays = (s, n) => { const d = D(s); d.setDate(d.getDate() + n); return ymd(d); };
const monthStart = (s) => s.slice(0, 8) + '01';
const monthEnd = (s) => { const d = D(monthStart(s)); d.setMonth(d.getMonth() + 1); d.setDate(0); return ymd(d); };
const days = (a, b) => Math.round((D(b) - D(a)) / 864e5);
export function periods() {
  const t = abDate(), lm = addDays(monthStart(t), -1), nm = addDays(monthEnd(t), 1);
  const q = Math.floor((+t.slice(5, 7) - 1) / 3) * 3 + 1, qs = `${t.slice(0, 4)}-${String(q).padStart(2, '0')}-01`;
  return { month: ['This month', monthStart(t), monthEnd(t)], next: ['Next month', nm, monthEnd(nm)], last: ['Last month', monthStart(lm), lm],
    quarter: ['This quarter', qs, monthEnd(addDays(qs, 70))], year: ['This year', t.slice(0, 4) + '-01-01', t.slice(0, 4) + '-12-31'], all: ['All goals', '2000-01-01', '2100-12-31'] };
}
const range = (a, b) => (a.slice(0, 7) === b.slice(0, 7) && a.endsWith('-01') && b === monthEnd(a)
  ? D(a).toLocaleDateString('en-CA', { month: 'long', year: 'numeric' })
  : `${fmtDate(a, { month: 'short', day: 'numeric' })} – ${fmtDate(b, { month: 'short', day: 'numeric', year: 'numeric' })}`);
export const num = (v) => (v == null || Number.isNaN(+v) ? '—' : Number(v).toLocaleString('en-CA', { maximumFractionDigits: 1 }));

/** Progress of one goal against the clock. */
export function calc(g, auto = {}) {
  const autoOn = g.source !== 'manual';
  const base = autoOn ? 0 : Number(g.baseline || 0);
  const val = autoOn ? Number(auto[g.id] ?? 0) : Number(g.current ?? g.baseline ?? 0);
  const tgt = Number(g.target || 0), goalTotal = g.measure === 'gain' ? base + tgt : tgt;
  let pct;
  if (g.measure === 'max') pct = val <= tgt ? 1 : (val ? tgt / val : 0);
  else { const span = goalTotal - base; pct = span > 0 ? (val - base) / span : (val >= goalTotal ? 1 : 0); }
  pct = Math.max(0, pct);
  const t = abDate(), total = days(g.period_start, g.period_end) + 1, gone = Math.min(total, Math.max(0, days(g.period_start, t) + 1));
  const expected = g.measure === 'max' ? null : gone / total, left = Math.max(0, days(t, g.period_end));
  let st;
  if (g.status === 'cancelled') st = 'cancelled';
  else if (g.status === 'achieved' || (g.measure !== 'max' && pct >= 1)) st = 'achieved';
  else if (t < g.period_start) st = 'upcoming';
  else if (g.measure === 'max') st = t > g.period_end ? (val <= tgt ? 'achieved' : 'missed') : (val <= tgt ? 'on_track' : 'at_risk');
  else if (g.status === 'missed' || t > g.period_end) st = 'missed';
  else if (expected < 0.08) st = 'on_track';
  else { const r = pct / expected; st = r >= 0.95 ? 'on_track' : r >= 0.7 ? 'behind' : 'at_risk'; }
  const projected = g.measure !== 'max' && gone >= 3 && gone < total && st !== 'achieved' ? base + ((val - base) * total) / gone : null;
  const perDay = g.measure !== 'max' && !['achieved', 'missed', 'cancelled'].includes(st) && t >= g.period_start ? Math.max(0, goalTotal - val) / (left + 1) : null;
  return { val, base, goalTotal, pct, expected, st, projected, perDay, left, total, gone };
}
/** Weighted score 0–100 of the goals that have started (each goal counts up to 100%). */
export function score(list) {
  const on = list.filter(([g, c]) => g.status !== 'cancelled' && c.st !== 'upcoming');
  const w = on.reduce((n, [g]) => n + (g.weight || 1), 0);
  return w ? Math.round((on.reduce((n, [g, c]) => n + Math.min(1, c.pct) * (g.weight || 1), 0) / w) * 100) : null;
}
export const ring = (p, size = 64, color) => `<span class="pf-ring" style="--p:${p ?? 0};--s:${size}px;--c:${color || (p == null ? '#C9D2E0' : p >= 90 ? '#12B76A' : p >= 70 ? '#E2AE45' : p >= 45 ? '#F79009' : '#F04438')}"><b>${p == null ? '—' : p}<small>${p == null ? '' : '%'}</small></b></span>`;
const grad = (g) => GRAD[g.channel] || (CH[g.channel] ? [CH[g.channel], '#0B2A5C'] : ['#2F64C4', '#0B2A5C']);
export const bar = (g, c, big) => `<div class="pf-bar${big ? ' big' : ''}"><i style="width:${Math.min(100, c.pct * 100)}%;--c1:${grad(g)[0]};--c2:${grad(g)[1]}"></i>${c.expected != null && !['achieved', 'upcoming', 'cancelled'].includes(c.st) ? `<em style="left:${Math.min(100, c.expected * 100)}%" title="Where it should be today"></em>` : ''}</div>`;
function spark(ups) {
  if (!ups || ups.length < 2) return '';
  const v = ups.map((u) => Number(u.value)), lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  const pts = v.map((x, i) => `${((i / (v.length - 1)) * 100).toFixed(1)},${(34 - ((x - lo) / span) * 30).toFixed(1)}`).join(' ');
  return `<svg class="pf-spark" viewBox="0 0 100 38" preserveAspectRatio="none" aria-label="Progress over time"><polyline points="0,38 ${pts} 100,38" fill="rgba(226,174,69,.18)" stroke="none"/><polyline points="${pts}" fill="none" stroke="#B8861F" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
}
// ── Line chart of the numbers recorded over time (followers, views …): one series, the target as a dashed line,
// the latest value labelled, and a tooltip on each record. Redrawn whenever a new number is recorded (live).
const short = (n) => { const a = Math.abs(n); return a >= 1e6 ? `${+(n / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M` : a >= 1e4 ? `${Math.round(n / 1e3)}k` : a >= 1e3 ? `${+(n / 1e3).toFixed(1)}k` : `${Math.round(n)}`; };
const dShort = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-CA', { month: 'short', day: 'numeric' });
function lineChart(pts, { target = null, unit = '', h = 150 } = {}) {
  // one point per day: the last number recorded that day (a typo corrected the same day must not show as a spike)
  pts = Object.values(Object.fromEntries(pts.filter((p) => p.d && Number.isFinite(+p.v)).map((p) => [p.d, p]))).sort((a, b) => a.d.localeCompare(b.d));
  if (!pts.length) return '';
  const W = 340, L = 40, R = 46, T = 14, B = 22, iw = W - L - R, ih = h - T - B;
  const t = (d) => new Date(d + 'T12:00:00').getTime();
  const x0 = t(pts[0].d), x1 = t(pts[pts.length - 1].d), xs = (d) => (x1 === x0 ? L + iw / 2 : L + ((t(d) - x0) / (x1 - x0)) * iw);
  const vals = pts.map((p) => +p.v), vmax = Math.max(...vals), vmin = Math.min(...vals);
  const showT = target != null && target > 0 && target <= Math.max(vmax, 1) * 1.6;
  let lo = Math.min(vmin, showT ? target : vmin), hi = Math.max(vmax, showT ? target : vmax);
  const pad = (hi - lo) * 0.08 || Math.max(1, hi * 0.1); lo = Math.max(0, lo - pad); hi += pad;
  // round axis numbers (e.g. 0, 2k, 4k)
  const raw = (hi - lo) / 3, mag = 10 ** Math.floor(Math.log10(raw || 1)), step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw) || raw;
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
  const ticks = []; for (let v = lo; v <= hi + step / 2; v += step) ticks.push(v);
  const ys = (v) => T + ih - ((v - lo) / (hi - lo)) * ih;
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${xs(p.d).toFixed(1)},${ys(+p.v).toFixed(1)}`).join('');
  const area = pts.length > 1 ? `${path}L${xs(pts[pts.length - 1].d).toFixed(1)},${T + ih}L${xs(pts[0].d).toFixed(1)},${T + ih}Z` : '';
  const last = pts[pts.length - 1], u = unit ? ' ' + unit : '';
  const tip = (p, i) => { const prev = i ? +pts[i - 1].v : null, ch = prev == null ? '' : ` (${+p.v - prev >= 0 ? '+' : ''}${num(+p.v - prev)} since ${dShort(pts[i - 1].d)})`;
    return esc(`${dShort(p.d)} · ${num(+p.v)}${u}${ch}${p.note ? ` — ${p.note}` : ''}`); };
  return `<div class="pf-chart"><svg viewBox="0 0 ${W} ${h}" role="img" aria-label="${esc(`${pts.length} record${pts.length > 1 ? 's' : ''}, latest ${num(+last.v)}${u} on ${dShort(last.d)}`)}">
    ${ticks.map((v) => `<line x1="${L}" x2="${L + iw}" y1="${ys(v).toFixed(1)}" y2="${ys(v).toFixed(1)}" stroke="#EAECF0" stroke-width="1"/><text x="${L - 6}" y="${(ys(v) + 3.5).toFixed(1)}" text-anchor="end" class="pf-ax">${short(v)}</text>`).join('')}
    ${showT ? `<line x1="${L}" x2="${L + iw}" y1="${ys(target).toFixed(1)}" y2="${ys(target).toFixed(1)}" stroke="#98A2B3" stroke-width="1.2" stroke-dasharray="4 4"/><text x="${L + 4}" y="${(ys(target) - 4).toFixed(1)}" class="pf-ax">Target ${short(target)}</text>` : ''}
    ${area ? `<path d="${area}" fill="rgba(184,134,31,.10)"/>` : ''}<path d="${path}" fill="none" stroke="#0B2A5C" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    ${pts.map((p, i) => `<circle cx="${xs(p.d).toFixed(1)}" cy="${ys(+p.v).toFixed(1)}" r="4" fill="#0B2A5C" stroke="#fff" stroke-width="2"/>`).join('')}
    <text x="${Math.min(xs(last.d) + 7, W - 2).toFixed(1)}" y="${(ys(+last.v) + 4).toFixed(1)}" class="pf-lv" ${xs(last.d) + 7 > L + iw + 4 ? '' : ''}>${short(+last.v)}</text>
    <text x="${L}" y="${h - 6}" class="pf-ax">${dShort(pts[0].d)}</text>${pts.length > 1 ? `<text x="${L + iw}" y="${h - 6}" text-anchor="end" class="pf-ax">${dShort(last.d)}</text>` : ''}
    ${pts.map((p, i) => `<circle class="pf-hit" cx="${xs(p.d).toFixed(1)}" cy="${ys(+p.v).toFixed(1)}" r="12" fill="transparent" data-tip="${tip(p, i)}"><title>${tip(p, i)}</title></circle>`).join('')}
  </svg>${!showT && target ? `<small class="pf-tnote">Target ${num(target)}${u} is above this range</small>` : ''}</div>`;
}
const goalChart = (g, ups) => {
  if (!ups?.length) return '';
  const pts = ups.map((x) => ({ d: x.recorded_on, v: +x.value, note: x.note }));
  if (g.baseline != null && g.baseline !== '' && g.period_start && !pts.some((p) => p.d <= g.period_start)) pts.unshift({ d: g.period_start, v: +g.baseline, note: 'Starting number' });
  return lineChart(pts, { target: g.measure === 'max' ? null : +g.target || null, unit: g.unit || '' });
};
// Followers and views across every period, one chart per platform (the numbers recorded are totals, so they join up)
async function growthSection(box, userId) {
  const { data: gs } = await db.from('staff_goals').select('id, title, unit, channel, target, status, period_start, period_end').eq('user_id', userId).in('unit', ['followers', 'views']).limit(500);
  if (!gs?.length) { box.innerHTML = ''; return; }
  const { data: us } = await db.from('goal_updates').select('goal_id, value, recorded_on, note').in('goal_id', gs.map((g) => g.id)).order('recorded_on').order('created_at');
  const byG = Object.fromEntries(gs.map((g) => [g.id, g])), grp = {};
  for (const x of us || []) { const g = byG[x.goal_id]; const k = `${g.channel || ''}|${g.unit}`; (grp[k] ||= { ch: g.channel || '', unit: g.unit, pts: [], target: null }).pts.push({ d: x.recorded_on, v: +x.value, note: x.note }); }
  for (const g of gs) { const k = `${g.channel || ''}|${g.unit}`; if (grp[k] && g.status !== 'cancelled' && (!grp[k].end || g.period_end > grp[k].end)) { grp[k].end = g.period_end; grp[k].target = +g.target || null; } }
  // one point per day (the last number recorded that day)
  for (const k in grp) grp[k].pts = Object.values(Object.fromEntries(grp[k].pts.map((p) => [p.d, p])));
  const list = Object.values(grp).sort((a, b) => (a.unit === b.unit ? a.ch.localeCompare(b.ch) : a.unit === 'followers' ? -1 : 1));
  if (!list.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="pf-sec">${icon('trend')}<h3>Followers &amp; views over time</h3><small>every number recorded, all periods · updates by itself when a new number is added</small></div>
    <div class="pf-growth">${list.map((r) => { const p = r.pts, last = p[p.length - 1], prev = p[p.length - 2], dv = prev ? last.v - prev.v : null;
      return `<div class="card"><div class="card-b"><div class="pf-gh2"><span class="pf-ch" style="--cc:${CH[r.ch] || '#0B2A5C'}">${esc(r.ch || 'All platforms')}</span><b>${r.unit === 'followers' ? 'Followers' : 'Views'}</b></div>
        <div class="pf-gnum"><b>${num(last.v)}</b>${dv != null ? `<span class="${dv >= 0 ? 'up' : 'down'}">${dv >= 0 ? '▲ +' : '▼ '}${num(dv)}</span><small>since ${dShort(prev.d)}</small>` : '<small>first record</small>'}</div>
        ${lineChart(p, { target: r.target, unit: r.unit })}</div></div>`; }).join('')}</div>`;
}
const std = (list) => list.filter(([g]) => g.kind !== 'personal');
const own = (list) => list.filter(([g]) => g.kind === 'personal');
const staffList = () => state.staff.filter((s) => s.active && /@gracefulimmigration\.ca$/i.test(s.email || ''));
const personOf = (id) => state.staff.find((s) => s.id === id) || {};
const nameOf = (id) => personOf(id).full_name || personOf(id).email || '—';

async function loadGoals({ from, to, user }) {
  let q = db.from('staff_goals').select('*').lte('period_start', to).gte('period_end', from).order('period_start', { ascending: false }).order('created_at').limit(1000);
  if (user) q = q.eq('user_id', user);
  const { data: goals, error } = await q;
  if (error) throw error;
  const ids = goals.map((g) => g.id), autoIds = goals.filter((g) => g.source !== 'manual').map((g) => g.id);
  const [u, a] = await Promise.all([ids.length ? db.from('goal_updates').select('*').in('goal_id', ids).order('recorded_on').order('created_at') : { data: [] },
    autoIds.length ? rpc('goal_auto_values', { p_ids: autoIds }) : {}]);
  const ups = {};
  for (const x of u.data || []) (ups[x.goal_id] = ups[x.goal_id] || []).push(x);
  return goals.map((g) => [g, calc(g, a || {}), ups[g.id] || []]);
}

export async function render(el) {
  const me = state.profile, boss = can('staff.manage'), P = periods();
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  let openC = qs.get('c');
  let per = sessionStorage.getItem('gi_goal_per') || 'month', who = boss ? (qs.get('u') || 'all') : me.id, rows = [];
  if (!P[per]) per = 'month';
  el.innerHTML = `<div class="toolbar">
      <div class="seg" id="per">${Object.entries(P).map(([k, [l]]) => `<button data-k="${k}">${l}</button>`).join('')}</div>
      ${boss ? `<select class="input" id="who" style="max-width:250px"><option value="all">Everyone (team scorecard)</option>${staffList().map((s) => `<option value="${s.id}">${esc(s.full_name || s.email)}${s.id === me.id ? ' (me)' : ''}</option>`).join('')}</select>` : ''}
      <div class="grow"></div>
      <button class="btn" id="xl">${icon('file')} Excel</button><button class="btn" id="pdf">${icon('file')} PDF</button>
      <span id="live" class="pf-kind open" title="Changes made by anyone appear here within a second">● Live</span>
      <button class="btn btn-gold" id="new">${icon('plus')} ${boss ? 'New goal' : 'Add my own goal'}</button></div>
    <div id="inbox"></div>
    <div id="body"><div class="loading"><div class="spin"></div></div></div>`;
  const $ = (s) => el.querySelector(s);
  // New comments & questions on goals that you haven't opened yet (this is the red number on the menu)
  let unread = [];
  async function paintInbox() {
    let data = []; try { ({ data } = await db.rpc('discussion_unread')); } catch { /* keep the page working */ }
    unread = (data || []).filter((x) => x.entity === 'goal');
    const box = $('#inbox'); if (!box) return;
    box.innerHTML = !unread.length ? '' : `<div class="card pf-inbox"><div class="card-b">
      <div class="pf-ib-h">${icon('chat')}<b>${unread.length === 1 ? '1 new comment or question for you' : `${unread.length} new comments or questions for you`}</b><small>This is the red number on the menu. Open it to read and reply; the number then goes away.</small></div>
      ${unread.map((x) => { const a = personOf(x.author_id), forWho = x.goal_user && x.goal_user !== x.author_id ? ` (${esc(nameOf(x.goal_user))}'s goal)` : '';
        return `<div class="pf-ib-r">${avatarHtml(a, 'avatar')}<div class="pf-ib-t"><div><b>${esc(a.full_name || a.email || 'Someone')}</b> ${x.kind === 'question' ? '<span class="pf-ib-q">asked a question</span>' : 'commented'} on <b>“${esc(x.title || 'a goal')}”</b>${forWho} · <small>${esc(timeAgo(x.created_at))}</small></div>
          <div class="pf-ib-b">“${esc(x.body)}${x.body?.length >= 140 ? '…' : ''}”</div></div><button class="btn btn-sm btn-gold" data-ib="${x.entity_id}" data-t="${esc(x.title || '')}">${icon('chat')} Open &amp; reply</button></div>`; }).join('')}</div></div>`;
    box.querySelectorAll('[data-ib]').forEach((b) => (b.onclick = () => openThread('goal', b.dataset.ib, b.dataset.t, () => { paintInbox(); load(true); })));
    // a note on each person's scorecard
    el.querySelectorAll('.pf-person').forEach((c) => { c.querySelector('.pf-new')?.remove(); const n = unread.filter((x) => x.goal_user === c.dataset.u).length;
      if (n) c.querySelector('.pf-ph > div')?.insertAdjacentHTML('beforeend', `<span class="pf-new">${icon('chat')} ${n} new comment${n > 1 ? 's' : ''}</span>`); });
  }
  if (!document.getElementById('pf-ib-css')) document.head.insertAdjacentHTML('beforeend', `<style id="pf-ib-css">
    .pf-inbox{border:1px solid #F2C462!important;background:#FFFBF0!important;margin-bottom:16px}.pf-inbox .card-b{display:flex;flex-direction:column;gap:10px}
    .pf-ib-h{display:flex;align-items:center;gap:10px;flex-wrap:wrap;color:#0B2A5C}.pf-ib-h b{font-size:15.5px}.pf-ib-h small{color:#667085;flex-basis:100%;margin-left:28px}
    .pf-ib-r{display:flex;gap:12px;align-items:center;padding:10px 12px;background:#fff;border:1px solid #EAD9B0;border-radius:12px}.pf-ib-t{flex:1;min-width:0;font-size:13.5px;color:#344054}
    .pf-ib-b{margin-top:3px;color:#475467;font-style:italic}.pf-ib-q{color:#B42318;font-weight:700}
    .pf-new{display:inline-flex;align-items:center;gap:4px;margin-top:4px;font-size:11.5px;font-weight:700;color:#B42318;background:#FEF3F2;border-radius:99px;padding:2px 8px;width:fit-content}
    @media (max-width:640px){.pf-ib-r{flex-wrap:wrap}}</style>`);
  const sync = () => { el.querySelectorAll('#per button').forEach((b) => b.classList.toggle('on', b.dataset.k === per)); if (boss) $('#who').value = who; };
  $('#per').onclick = (e) => { const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return; per = k; sessionStorage.setItem('gi_goal_per', k); sync(); load(); };
  if (boss) $('#who').onchange = (e) => { who = e.target.value; load(); };
  $('#new').addEventListener('click', () => editGoal(boss ? { user_id: who !== 'all' ? who : null, kind: 'standard' } : { user_id: me.id, kind: 'personal' }, load));
  $('#xl').onclick = (e) => exportXlsx(e.currentTarget);
  $('#pdf').onclick = (e) => exportPdf(e.currentTarget);

  let seq = 0;
  async function load(silent) {
    const my = ++seq;
    if (!silent) $('#body').innerHTML = '<div class="loading" style="min-height:160px"><div class="spin"></div></div>';
    try {
      const [, from, to] = P[per];
      rows = await loadGoals({ from, to, user: who === 'all' ? null : who });
      if (my === seq) { draw(); paintInbox(); $('#live').title = `Live · updated ${new Date().toLocaleTimeString('en-CA')}`; }
    } catch (err) { $('#body').innerHTML = `<div class="alert err">${esc(err.message)}</div>`; }
  }

  function tiles(list, label) {
    const cnt = (s) => list.filter(([, c]) => c.st === s).length, sc = score(list);
    return `<div class="pf-strip">
      <div class="pf-tile">${ring(sc, 56)}<div><small>${label}</small><b>${sc == null ? '—' : sc + ' / 100'}</b><span class="pf-sub">weighted by importance</span></div></div>
      <div class="pf-tile">${icon('award')}<div><small>Goals</small><b>${list.filter(([g]) => g.status !== 'cancelled').length}</b><span class="pf-sub">${P[per][0].toLowerCase()}</span></div></div>
      <div class="pf-tile">${icon('check')}<div><small>Achieved</small><b>${cnt('achieved')}</b></div></div>
      <div class="pf-tile">${icon('trend')}<div><small>On track</small><b>${cnt('on_track')}</b></div></div>
      <div class="pf-tile">${icon('alert')}<div><small>Behind / at risk</small><b>${cnt('behind') + cnt('at_risk') + cnt('missed')}</b></div></div></div>`;
  }

  function goalCard([g, c, ups]) {
    const mine = g.user_id === me.id, manual = g.source === 'manual', u = g.unit ? ' ' + esc(g.unit) : '', canEdit = boss || (mine && g.kind === 'personal');
    const facts = [
      `<span>${icon('calendar')} ${range(g.period_start, g.period_end)}</span>`,
      c.st !== 'upcoming' && c.left && !['achieved', 'missed', 'cancelled'].includes(c.st) ? `<span><b>${c.left}</b> day${c.left === 1 ? '' : 's'} left</span>` : '',
      c.perDay != null && c.perDay > 0 ? `<span>Needs <b>${num(Math.ceil(c.perDay * 10) / 10)}</b>${u} a day</span>` : '',
      c.projected != null ? `<span>At this pace: <b>${num(Math.round(c.projected))}</b></span>` : '',
      manual && g.baseline ? `<span>Started at <b>${num(g.baseline)}</b></span>` : '',
      (g.weight || 1) > 1 ? `<span>Importance <b>×${g.weight}</b></span>` : '',
    ].filter(Boolean).join('');
    return `<div class="card pf-goal" data-id="${g.id}"><div class="card-b">
      <div class="pf-gh">${g.channel ? `<span class="pf-ch" style="--cc:${CH[g.channel] || '#0B2A5C'}">${esc(g.channel)}</span>` : `<span class="pf-ch" style="--cc:#B8861F">${esc(CAT[g.category] || 'Goal')}</span>`}
        <h4>${esc(g.title)}${g.kind === 'personal' ? ' <span class="pf-st upcoming" title="Set by the employee">Personal</span>' : ''}</h4><span class="pf-st ${c.st}">${ST_LABEL[c.st]}</span></div>
      ${who === 'all' ? `<div class="cell-name" style="font-size:12.5px;color:#667085">${avatarHtml(personOf(g.user_id), 'avatar')}<span>${esc(nameOf(g.user_id))}</span></div>` : ''}
      <div class="pf-num"><b>${num(c.val)}</b><span>/ ${g.measure === 'max' ? 'at most ' : ''}${num(c.goalTotal)}${u}</span><span style="margin-left:auto;font-weight:700;color:#0B2A5C;font-size:15px">${Math.round(c.pct * 100)}%</span></div>
      ${bar(g, c, true)}
      <div class="pf-facts">${facts}</div>
      ${goalChart(g, ups)}
      ${g.description ? `<div style="font-size:12.5px;color:#475467;white-space:pre-wrap">${esc(g.description)}</div>` : ''}
      <div class="pf-gf"><span class="pf-gfl"><button class="btn btn-sm dc-btn" data-dc title="Comments & questions">${icon('chat')}</button>
        ${canEdit ? `<button class="btn btn-sm" data-edit title="Edit">${icon('edit')}</button><button class="btn btn-sm btn-danger" data-del title="Delete">${icon('trash')}</button>` : ''}</span>
        ${manual ? '' : `<span class="pf-auto">${icon('sparkle')} Counts itself · ${esc(SRC_SHORT[g.source])}</span>`}
        <span class="pf-gfr">${manual && (mine || boss) && g.status !== 'cancelled' ? `<button class="btn btn-sm btn-gold" data-up>${icon('trend')} Update progress</button>` : ''}
        ${manual ? `<button class="btn btn-sm" data-hist title="Every number recorded">${icon('history')} History${ups.length ? ` (${ups.length})` : ''}</button>` : ''}</span></div>
    </div></div>`;
  }

  function draw() {
    const body = $('#body');
    if (who === 'all') {
      const team = staffList(), by = {};
      for (const r of rows) (by[r[0].user_id] = by[r[0].user_id] || []).push(r);
      body.innerHTML = tiles(std(rows), 'Team score') + `<div class="pf-sec">${icon('users')}<h3>Scorecards</h3><small>${esc(P[per][0])} · click a person to see their goals</small></div>
        <div class="pf-people">${team.map((s) => {
          const all = by[s.id] || [], list = std(all).concat(own(all)), sc = score(std(all)), np = own(all).length, bad = list.filter(([, c]) => ['behind', 'at_risk', 'missed'].includes(c.st)).length;
          return `<div class="card pf-person" data-u="${s.id}"><div class="card-b"><div class="pf-ph">${avatarHtml(s, 'avatar')}<div><b>${esc(s.full_name || s.email)}</b><small>${esc(s.job_title || ROLE_LABEL[s.role] || '')}</small></div>${ring(sc, 58)}</div>
            ${list.length ? `<div class="pf-mini">${list.slice(0, 4).map(([g, c]) => `<div><span title="${esc(g.title)}">${g.channel ? `<b style="color:${CH[g.channel] || '#0B2A5C'}">${esc(g.channel)}</b> · ` : ''}${esc(g.title)}</span><b style="text-align:right;color:${ST_COLOR[c.st]}">${Math.round(c.pct * 100)}%</b>${bar(g, c)}</div>`).join('')}</div>
              <div style="font-size:12.5px;color:#667085">${list.length} goal${list.length > 1 ? 's' : ''} · ${list.filter(([, c]) => c.st === 'achieved').length} achieved${np ? ` · ${np} personal` : ''}${bad ? ` · <b style="color:#B42318">${bad} need attention</b>` : ''}</div>`
              : `<div style="font-size:13px;color:#667085">No goals for this period yet.</div><button class="btn btn-sm btn-gold" data-set="${s.id}" style="align-self:flex-start">${icon('plus')} Set goals</button>`}
          </div></div>`; }).join('')}</div>`;
      body.querySelectorAll('[data-u]').forEach((c) => c.onclick = (e) => {
        if (e.target.closest('[data-set]')) return editGoal({ user_id: e.target.closest('[data-set]').dataset.set, kind: 'standard' }, load);
        who = c.dataset.u; sync(); load();
      });
      return;
    }
    const p = personOf(who).id ? personOf(who) : me, S = std(rows), O = own(rows), sc = score(S), self = who === me.id;
    body.innerHTML = `<div class="card" style="margin-bottom:16px"><div class="card-b pf-head">${avatarHtml(p, 'avatar')}<div style="flex:1;min-width:200px"><h2>${esc(p.full_name || p.email)}</h2>
        <p>${esc(p.job_title || ROLE_LABEL[p.role] || '')} · ${esc(P[per][0])}${per !== 'all' ? ` (${range(P[per][1], P[per][2])})` : ''}</p></div>
        ${boss && rows.length ? `<button class="btn btn-sm" id="copy">${icon('history')} Copy to next period</button>` : ''}${ring(sc, 78)}</div></div>
      ${tiles(S, self ? 'My score' : 'Score')}
      <div id="growth"></div>
      <div class="pf-sec">${icon('award')}<h3>Standard goals</h3><small>what ${self ? 'is expected of you' : 'you expect'}, set by the owner · this is the score</small></div>
      ${S.length ? `<div class="pf-goals">${S.map(goalCard).join('')}</div>`
        : `<div class="card"><div class="empty">${icon('award')}<div>${boss ? 'No standard goals for this period yet. Set the first one: for example “TikTok: 10,000 followers this month”.' : 'No standard goals have been set for you in this period yet.'}</div>${boss ? `<button class="btn btn-gold" id="first">${icon('plus')} New goal</button>` : ''}</div></div>`}
      <div class="pf-sec">${icon('sparkle')}<h3>Personal goals</h3><small>set by ${self ? 'you' : esc((p.full_name || '').split(' ')[0] || 'them')}${O.length ? ` · ${score(O) ?? 0}% overall` : ''}</small>${self ? `<div class="grow" style="flex:1"></div><button class="btn btn-sm btn-gold" id="addOwn">${icon('plus')} Add my own goal</button>` : ''}</div>
      ${O.length ? `<div class="pf-goals">${O.map(goalCard).join('')}</div>`
        : `<div class="card"><div class="empty">${icon('sparkle')}<div>${self ? 'Set your own goals too: for example “Learn CapCut transitions” or “Post 2 extra shorts a week”. You update them yourself, and the owner can see them.' : 'No personal goals yet.'}</div></div></div>`}`;
    growthSection(body.querySelector('#growth'), p.id).catch((e) => console.warn('growth', e));
    body.querySelector('#first')?.addEventListener('click', () => editGoal({ user_id: who, kind: 'standard' }, load));
    body.querySelector('#addOwn')?.addEventListener('click', () => editGoal({ user_id: me.id, kind: 'personal' }, load));
    body.querySelector('#copy')?.addEventListener('click', () => copyNext(rows.filter(([g]) => g.status !== 'cancelled').map(([g, c]) => [g, c]), load));
    const dcPaint = async () => { const cs = await dcCounts('goal', rows.map(([g]) => g.id)).catch(() => ({}));
      body.querySelectorAll('.pf-goal').forEach((card) => { const b = card.querySelector('[data-dc]'); if (b) b.innerHTML = dcBadge(cs[card.dataset.id]); }); };
    dcPaint();
    body.querySelectorAll('.pf-goal').forEach((card) => { const r = rows.find(([g]) => g.id === card.dataset.id); card.querySelector('[data-dc]')?.addEventListener('click', () => openThread('goal', r[0].id, r[0].title, dcPaint)); });
    if (openC) { const r = rows.find(([g]) => g.id === openC); openC = null; if (r) openThread('goal', r[0].id, r[0].title, dcPaint); }
    body.querySelectorAll('.pf-goal').forEach((card) => {
      const r = rows.find(([g]) => g.id === card.dataset.id); if (!r) return;
      card.querySelector('[data-up]')?.addEventListener('click', () => updateProgress(r, load));
      card.querySelector('[data-hist]')?.addEventListener('click', () => history(r, load));
      card.querySelector('[data-edit]')?.addEventListener('click', () => editGoal(r[0], load));
      card.querySelector('[data-del]')?.addEventListener('click', async () => {
        if (!(await confirmBox('Delete goal', `Delete “${r[0].title}” and its progress history? To keep the record, edit it and set the status to Cancelled instead.`, 'Delete', true))) return;
        const { error } = await db.from('staff_goals').delete().eq('id', r[0].id); if (error) return fail(error);
        toast('Goal deleted'); load();
      });
    });
  }

  // ── exports ──
  const label = () => (who === 'all' ? 'Team' : nameOf(who));
  const fileBase = () => `goals-${label().toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${P[per][1] === '2000-01-01' ? 'all' : P[per][1]}`;
  const goalRow = ([g, c]) => [nameOf(g.user_id), g.title, g.channel || '', CAT[g.category] || g.category, (MEASURE.find((m) => m[0] === g.measure) || [, ''])[1],
    g.source === 'manual' ? Number(g.baseline || 0) : 0, Number(g.target), c.val, g.unit || '', Math.round(c.pct * 100), c.expected == null ? '' : Math.round(c.expected * 100),
    ST_LABEL[c.st], g.period_start, g.period_end, c.left, c.perDay == null ? '' : Math.ceil(c.perDay * 10) / 10, c.projected == null ? '' : Math.round(c.projected), SRC_SHORT[g.source], g.weight || 1, g.kind === 'personal' ? 'Personal' : 'Standard'];
  const byPerson = () => { const m = {}; for (const r of rows) (m[r[0].user_id] = m[r[0].user_id] || []).push(r); return Object.entries(m); };
  async function exportXlsx(btn) {
    btn.disabled = true;
    try {
      const { downloadXlsx } = await import('../fin.js');
      await downloadXlsx(`${fileBase()}.xlsx`, [
        ['Scorecard', [['Graceful Immigration Consultant Inc. — Goals & KPI scorecard'], [`${P[per][0]}${per !== 'all' ? `: ${P[per][1]} to ${P[per][2]}` : ''}`], [`Downloaded ${new Date().toLocaleString('en-CA')} by ${me.full_name || me.email}`], [],
          ['Person', 'Score (0-100)', 'Goals', 'Achieved', 'On track', 'Behind', 'At risk / missed'],
          ...byPerson().map(([u, l]) => [nameOf(u), score(l) ?? '', l.length, ...['achieved', 'on_track', 'behind'].map((s) => l.filter(([, c]) => c.st === s).length), l.filter(([, c]) => ['at_risk', 'missed'].includes(c.st)).length])], [26, 14, 8, 10, 10, 9, 15]],
        ['Goals', [['Person', 'Goal', 'Channel', 'Category', 'Measure', 'Start value', 'Target', 'Current', 'Unit', 'Progress %', 'Expected by today %', 'Status', 'Period start', 'Period end', 'Days left', 'Needed per day', 'Projection at this pace', 'How measured', 'Importance', 'Type'],
          ...rows.map(goalRow)], [22, 30, 11, 15, 15, 11, 10, 10, 12, 10, 12, 11, 12, 12, 9, 12, 14, 26, 10]],
        ['Progress history', [['Person', 'Goal', 'Date', 'Value', 'Note', 'Recorded by'],
          ...rows.flatMap(([g, , ups]) => ups.map((u) => [nameOf(g.user_id), g.title, u.recorded_on, Number(u.value), u.note || '', nameOf(u.created_by)]))], [22, 30, 12, 12, 40, 20]],
      ]);
    } catch (err) { fail(err); }
    btn.disabled = false;
  }
  async function exportPdf(btn) {
    const old = btn.innerHTML; btn.disabled = true; btn.innerHTML = 'Preparing…';
    try {
      const { pdfReport } = await import('../report-pdf.js');
      const cnt = (s) => rows.filter(([, c]) => c.st === s).length, sc = score(rows);
      const blocks = [{ type: 'kpis', items: [[who === 'all' ? 'Team score' : 'Score', sc == null ? '—' : `${sc} / 100`, 'weighted by importance'], ['Goals', String(rows.length)], ['Achieved', String(cnt('achieved'))],
        ['On track', String(cnt('on_track'))], ['Behind', String(cnt('behind'))], ['At risk / missed', String(cnt('at_risk') + cnt('missed'))]] }];
      for (const [u, l] of byPerson()) {
        const s2 = score(l);
        blocks.push({ type: 'heading', text: nameOf(u), sub: `Score ${s2 == null ? '—' : s2 + ' / 100'} · ${l.length} goal${l.length > 1 ? 's' : ''}` });
        blocks.push({ type: 'progress', items: l.map(([g, c]) => ({ label: `${g.channel ? g.channel + ': ' : ''}${g.title}`, pct: c.pct, expected: ['achieved', 'upcoming', 'cancelled'].includes(c.st) ? null : c.expected,
          value: `${num(c.val)} / ${num(c.goalTotal)}${g.unit ? ' ' + g.unit : ''} (${Math.round(c.pct * 100)}%)`, status: ST_LABEL[c.st], color: ST_COLOR[c.st] })) });
      }
      blocks.push({ type: 'heading', text: 'Goal details' });
      blocks.push({ type: 'table', head: ['Person', 'Goal', 'Period', 'Start', 'Target', 'Now', '%', 'Status', 'Pace'], fontSize: 7.6,
        body: rows.map(([g, c]) => [nameOf(g.user_id), `${g.channel ? g.channel + ': ' : ''}${g.title}${g.source !== 'manual' ? ' (counts itself)' : ''}`, `${g.period_start} to ${g.period_end}`,
          g.source === 'manual' ? num(g.baseline) : '0', `${g.measure === 'max' ? 'max ' : g.measure === 'gain' ? '+' : ''}${num(g.target)} ${g.unit || ''}`, num(c.val), `${Math.round(c.pct * 100)}%`, ST_LABEL[c.st],
          c.projected != null ? `-> ${num(Math.round(c.projected))}` : c.perDay ? `${num(Math.ceil(c.perDay * 10) / 10)}/day` : '']),
        rowStyle: (i) => ({ textColor: { achieved: [6, 118, 71], at_risk: [180, 35, 24], missed: [180, 35, 24], behind: [147, 55, 13] }[rows[i][1].st] }) });
      blocks.push({ type: 'text', text: 'Progress % compares the current value with the target. The thin line on each bar is where the goal should be today if progress were even across the period. "Pace" is where the goal ends up if the current speed continues. Goals marked "counts itself" are measured automatically from the dashboard records.' });
      await pdfReport({ title: 'Goals & KPI Scorecard', subtitle: `${label()} · ${P[per][0]}${per !== 'all' ? ` (${range(P[per][1], P[per][2])})` : ''}`, file: `${fileBase()}.pdf`, by: me.full_name || me.email, blocks });
    } catch (err) { fail(err); }
    btn.disabled = false; btn.innerHTML = old;
  }

  // Live: any change to goals or progress (that this person may see) refreshes the page within a second.
  let t = null;
  const soon = () => { clearTimeout(t); t = setTimeout(() => { if (el.isConnected) load(true); }, 700); };
  const ch = db.channel(`goals-live-${Math.random().toString(36).slice(2)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'staff_goals' }, soon)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'goal_updates' }, ({ new: u }) => {
      if (u.created_by && u.created_by !== me.id) { const g = rows.find(([x]) => x.id === u.goal_id)?.[0]; toast(`${nameOf(u.created_by)} updated ${g ? `“${g.title}”` : 'a goal'}: ${num(u.value)}`); }
      soon();
    }).subscribe();
  const poll = setInterval(() => { if (!el.isConnected) return stop(); if (document.visibilityState === 'visible') load(true); }, 60000); // self-counting goals
  const stop = () => { clearInterval(poll); db.removeChannel(ch); window.removeEventListener('hashchange', onHash); };
  const onHash = () => setTimeout(() => { if (!el.isConnected) stop(); }, 0);
  window.addEventListener('hashchange', onHash);

  // Chart tooltips: hover (or tap) a point
  const tipEl = document.createElement('div'); tipEl.className = 'pf-tip'; tipEl.hidden = true; el.appendChild(tipEl);
  const showTip = (e) => { const c = e.target.closest?.('.pf-hit'); if (!c) { tipEl.hidden = true; return; }
    tipEl.textContent = c.dataset.tip; tipEl.hidden = false; const r = c.getBoundingClientRect();
    tipEl.style.left = `${Math.min(innerWidth - tipEl.offsetWidth - 8, Math.max(8, r.left + r.width / 2 - tipEl.offsetWidth / 2))}px`; tipEl.style.top = `${r.top - tipEl.offsetHeight - 6}px`; };
  el.addEventListener('mouseover', showTip); el.addEventListener('click', showTip); el.addEventListener('mouseleave', () => (tipEl.hidden = true));
  sync(); load();
}

// ── New / edit goal: simple, based on the person's role ──
export function editGoal(g0 = {}, after) {
  const P = periods(), isNew = !g0.id, boss = can('staff.manage');
  const g = { kind: boss ? 'standard' : 'personal', category: 'other', measure: 'total', source: 'manual', baseline: 0, weight: 1, status: 'active', period_start: P.month[1], period_end: P.month[2], ...g0 };
  const team = boss ? staffList() : [state.profile];
  if (!g.user_id) g.user_id = (team.find((s) => s.role === 'marketing') || team.find((s) => s.id !== state.profile.id) || team[0])?.id;
  const opt = (list, v) => list.map(([k, l]) => `<option value="${esc(k)}" ${k === v ? 'selected' : ''}>${esc(l)}</option>`).join('');
  let tpls = [];
  modal({
    title: isNew ? (boss ? 'New goal' : 'Add my own goal') : 'Edit goal', wide: true,
    body: `<div class="gf">
      ${boss ? `<div class="gf-who"><label>For</label><select class="input" id="g_u">${opt(team.map((s) => [s.id, `${s.full_name || s.email}${s.job_title ? ' · ' + s.job_title : ''}`]), g.user_id)}</select><span class="gf-role" id="g_role"></span></div>`
        : `<input type="hidden" id="g_u" value="${state.profile.id}">`}
      ${isNew ? `<div class="gf-step">1 · Pick a goal for this role <small>or write your own below</small></div><div class="gf-tpls" id="tpl"></div>` : ''}
      <div class="gf-step">${isNew ? '2 · ' : ''}The goal</div>
      <div class="gf-main">
        <div class="field gf-title"><label>Goal</label><input class="input" id="g_t" value="${esc(g.title || '')}" placeholder="e.g. Call clients for missing documents" maxlength="200"></div>
        <div class="field gf-target"><label>Target</label><div class="gf-num"><input class="input" id="g_tg" type="number" step="any" min="0" value="${g.target ?? ''}" placeholder="60"><input class="input" id="g_un" value="${esc(g.unit || '')}" placeholder="calls" maxlength="40" title="Unit"></div></div>
      </div>
      <div class="field"><label>Period</label><div class="seg" id="g_ps">${['month', 'next', 'quarter'].map((k) => `<button type="button" data-k="${k}">${P[k][0]}</button>`).join('')}<button type="button" data-k="custom">Custom dates</button></div>
        <div id="g_dates" style="display:flex;gap:8px;align-items:center;margin-top:8px"><input class="input" type="date" id="g_from" value="${g.period_start}"> to <input class="input" type="date" id="g_to" value="${g.period_end}"></div></div>
      <div class="gf-how" id="g_how"></div>
      <div class="field" id="g_bw"><label>Number today (starting point)</label><input class="input" id="g_b" type="number" step="any" min="0" value="${g.baseline ?? 0}" style="max-width:220px"></div>
      <div class="field"><label>What to do, and how it is counted</label><textarea class="input" id="g_d" rows="2" placeholder="e.g. Call every client with missing documents. Log each call on the client’s file.">${esc(g.description || '')}</textarea></div>
      <details class="gf-more"${isNew ? '' : ''}><summary>${icon('settings')} More options</summary><div class="gf-more-b">
        <div class="pf-g3"><div class="field"><label>Counted by</label><select class="input" id="g_s">${opt(SRC, g.source)}</select></div>
          <div class="field"><label>Target type</label><select class="input" id="g_m">${opt(MEASURE, g.measure)}</select></div>
          <div class="field"><label>Importance</label><select class="input" id="g_w">${[1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${n === (g.weight || 1) ? 'selected' : ''}>${['', 'Normal', 'Important', 'High', 'Very high', 'Top priority'][n]} (×${n})</option>`).join('')}</select></div></div>
        <div class="pf-g3"><div class="field"><label>Category</label><select class="input" id="g_c">${opt(CATS, g.category)}</select></div>
          <div class="field"><label>Channel (social media)</label><select class="input" id="g_ch"><option value="">None</option>${opt(CHANNELS.map(([k]) => [k, k]), g.channel)}</select></div>
          ${boss ? `<div class="field"><label>Goal type</label><select class="input" id="g_k">${opt([['standard', 'Standard: what I expect (in the score)'], ['personal', 'Personal (their own)']], g.kind)}</select></div>` : '<div></div>'}</div>
        ${isNew ? '' : `<div class="field" style="max-width:320px"><label>Status</label><select class="input" id="g_st">${opt([['active', 'Active (follows the numbers)'], ['achieved', 'Mark as achieved'], ['missed', 'Mark as missed'], ['cancelled', 'Cancelled (not in the score)']], g.status)}</select></div>`}
      </div></details>
      <div class="pf-push" id="g_prev"></div></div>`,
    onOpen: (m) => {
      const $ = (s) => m.querySelector(s);
      const person = () => team.find((s) => s.id === $('#g_u').value) || state.profile;
      const drawTpls = () => {
        if (!$('#tpl')) return;
        const [label, list] = roleGoals(person());
        tpls = [...list, G('Custom goal', '', null, 'manual', 'other', 'edit', '')];
        if ($('#g_role')) $('#g_role').textContent = `${label} goals`;
        $('#tpl').innerHTML = tpls.map((t, i) => `<button type="button" class="gf-tpl" data-i="${i}"><span class="gf-ti">${icon(t.ico)}</span><span><b>${esc(t.title)}</b>
          <small>${t.target ? `${num(t.target)} ${esc(t.unit)} / month` : 'Write your own'}${t.source !== 'manual' ? ' · <em>counts itself</em>' : ''}</small></span></button>`).join('');
      };
      const syncPer = () => { const f = $('#g_from').value, t = $('#g_to').value, k = ['month', 'next', 'quarter'].find((x) => P[x][1] === f && P[x][2] === t) || 'custom';
        m.querySelectorAll('#g_ps button').forEach((b) => b.classList.toggle('on', b.dataset.k === k)); $('#g_dates').style.display = k === 'custom' ? 'flex' : 'none'; };
      const preview = () => {
        const src = $('#g_s').value, auto = src !== 'manual', ms = $('#g_m').value, tg = $('#g_tg').value, un = $('#g_un').value.trim(), b = Number($('#g_b').value || 0);
        $('#g_bw').style.display = auto || ms === 'max' ? 'none' : '';
        $('#g_how').innerHTML = auto ? `<span class="pf-auto">${icon('sparkle')} Counts itself</span> ${esc((SRC.find((x) => x[0] === src) || [, ''])[1].replace(/^Counts itself: /, ''))}. Nobody has to type the number.`
          : `${icon('edit')} ${boss && person().id !== state.profile.id ? esc(first(person())) + ' updates' : 'You update'} the number with “Update progress”.`;
        const per = range($('#g_from').value || P.month[1], $('#g_to').value || P.month[2]);
        $('#g_prev').innerHTML = `<b>${esc(person().full_name || 'Employee')}</b> will see: <b>${esc($('#g_t').value || 'Goal')}</b> · ${ms === 'max' ? 'at most ' : ms === 'gain' ? 'grow by ' : ''}<b>${num(tg || 0)}${un ? ' ' + esc(un) : ''}</b> · ${esc(per)}${!auto && b && ms !== 'max' ? ` (starting at ${num(b)})` : ''}`;
        syncPer();
      };
      const first = (p) => (p.full_name || '').split(' ')[0] || 'They';
      m.querySelectorAll('input,select,textarea').forEach((x) => x.addEventListener('input', preview));
      $('#g_u').addEventListener?.('change', () => { drawTpls(); preview(); });
      $('#g_ps').onclick = (e) => { const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return; if (k === 'custom') { $('#g_dates').style.display = 'flex'; m.querySelectorAll('#g_ps button').forEach((b) => b.classList.toggle('on', b.dataset.k === k)); return; }
        $('#g_from').value = P[k][1]; $('#g_to').value = P[k][2]; preview(); };
      $('#tpl')?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-i]'); if (!b) return; const t = tpls[+b.dataset.i];
        m.querySelectorAll('.gf-tpl').forEach((x) => x.classList.toggle('on', x === b));
        $('#g_t').value = t.title === 'Custom goal' ? '' : t.title; $('#g_tg').value = t.target ?? ''; $('#g_un').value = t.unit || ''; $('#g_d').value = t.d || '';
        $('#g_s').value = t.source || 'manual'; $('#g_c').value = t.category || 'other'; $('#g_ch').value = t.channel || ''; $('#g_m').value = 'total'; $('#g_b').value = 0;
        preview(); (t.title === 'Custom goal' ? $('#g_t') : $('#g_tg')).focus();
      });
      drawTpls(); preview();
    },
    actions: [{ label: 'Cancel' }, { label: isNew ? 'Create goal' : 'Save', cls: 'btn-gold', onClick: async (m) => {
      const v = (s) => m.querySelector(s)?.value ?? '';
      const row = { user_id: boss ? v('#g_u') : state.profile.id, title: v('#g_t').trim(), category: v('#g_c'), channel: v('#g_ch') || null, unit: v('#g_un').trim() || null, source: v('#g_s'), measure: v('#g_m'),
        target: Number(v('#g_tg')), baseline: v('#g_s') === 'manual' ? Number(v('#g_b') || 0) : 0, period_start: v('#g_from'), period_end: v('#g_to'), weight: Number(v('#g_w')) || 1,
        description: v('#g_d').trim() || null, kind: boss ? (v('#g_k') || 'standard') : 'personal' };
      if (!row.user_id) throw new Error('Choose the person.');
      if (!row.title) throw new Error('Pick a goal or write one.');
      if (!v('#g_tg') || !(row.target >= 0)) throw new Error('Enter the target number.');
      if (!row.period_start || !row.period_end || row.period_end < row.period_start) throw new Error('Check the period dates.');
      if (!isNew) row.status = v('#g_st') || 'active';
      if (isNew && row.source === 'manual') row.current = row.baseline;
      const { error } = isNew ? await db.from('staff_goals').insert(row) : await db.from('staff_goals').update(row).eq('id', g.id);
      if (error) throw error;
      if (isNew && boss && row.kind === 'standard' && row.user_id !== state.profile.id) import('../notifications.js').then((n) => n.emailAssignee(row.user_id, `New goal for you: ${row.title}`,
        [`${row.title}: ${row.measure === 'max' ? 'at most ' : row.measure === 'gain' ? 'grow by ' : ''}${num(row.target)}${row.unit ? ' ' + row.unit : ''} (${range(row.period_start, row.period_end)})`, ...(row.description ? [row.description] : [])], '#/goals'));
      toast(isNew ? (row.user_id === state.profile.id ? 'Your goal is added.' : 'Goal created. They see it on their dashboard.') : 'Goal saved');
      after?.();
    } }],
  });
}

function updateProgress([g, c], after) {
  modal({
    title: `Update: ${g.title}`,
    body: `<div class="pf-push" style="margin-bottom:12px">Target: <b>${g.measure === 'max' ? 'at most ' : ''}${num(c.goalTotal)}${g.unit ? ' ' + esc(g.unit) : ''}</b> by ${fmtDate(g.period_end)} · now <b>${num(c.val)}</b> (${Math.round(c.pct * 100)}%)</div>
      <div class="pf-g2"><div class="field"><label>New total ${g.unit ? `(${esc(g.unit)})` : ''}</label><input class="input" id="u_v" type="number" step="any" min="0" value="${c.val}"></div>
        <div class="field"><label>Date</label><input class="input" id="u_d" type="date" value="${abDate()}" max="${abDate()}"></div></div>
      <div class="field"><label>Note (optional)</label><input class="input" id="u_n" maxlength="1000" placeholder="e.g. Video on study permits went viral (85k views)"></div>
      <div class="pf-hint">Enter the full number as it is now (e.g. total followers), not just what was added.</div>`,
    actions: [{ label: 'Cancel' }, { label: 'Save progress', cls: 'btn-gold', onClick: async (m) => {
      const value = Number(m.querySelector('#u_v').value);
      if (m.querySelector('#u_v').value === '' || !(value >= 0)) throw new Error('Enter the number.');
      const { error } = await db.from('goal_updates').insert({ goal_id: g.id, value, recorded_on: m.querySelector('#u_d').value || abDate(), note: m.querySelector('#u_n').value.trim() || null, created_by: state.profile.id });
      if (error) throw error;
      const nc = calc({ ...g, current: value });
      toast(nc.pct >= 1 && c.pct < 1 ? '🎉 Goal achieved! Great work.' : 'Progress saved');
      after?.();
    } }],
  });
}

function history([g, , ups], after) {
  const boss = can('staff.manage');
  modal({
    title: `History: ${g.title}`,
    body: ups.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Date</th><th>Value</th><th>Change</th><th>Note</th><th>By</th><th></th></tr></thead><tbody>
      ${ups.slice().reverse().map((u, i, a) => { const prev = a[i + 1], d = prev ? Number(u.value) - Number(prev.value) : null;
        return `<tr><td>${fmtDate(u.recorded_on)}</td><td><b>${num(u.value)}</b></td><td style="color:${d > 0 ? '#067647' : d < 0 ? '#B42318' : '#667085'}">${d == null ? '' : (d > 0 ? '+' : '') + num(d)}</td><td>${esc(u.note || '')}</td><td>${esc(nameOf(u.created_by))}</td>
          <td>${boss || u.created_by === state.profile.id ? `<button class="btn btn-sm btn-ghost" data-del="${u.id}" title="Delete">${icon('trash')}</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div>`
      : '<div class="empty">No updates yet.</div>',
    onOpen: (m) => m.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
      const { error } = await db.from('goal_updates').delete().eq('id', b.dataset.del); if (error) return fail(error);
      b.closest('tr').remove(); toast('Update deleted'); after?.();
    }),
  });
}

async function copyNext(list, after) {
  if (!list.length) return;
  const nxt = ([g]) => { const s = addDays(g.period_end, 1), full = g.period_start.endsWith('-01') && g.period_end === monthEnd(g.period_start);
    return [s, full ? monthEnd(addDays(s, (days(g.period_start, g.period_end) > 40 ? 70 : 0))) : addDays(s, days(g.period_start, g.period_end))]; };
  const [s, e] = nxt(list[0]);
  if (!(await confirmBox('Copy goals to the next period', `Copy ${list.length} goal${list.length > 1 ? 's' : ''} to ${range(s, e)}? Manual goals start from their current number. You can change the targets afterwards.`, 'Copy goals'))) return;
  const rows = list.map(([g, c]) => { const [ps, pe] = nxt([g]); const b = g.source === 'manual' ? c.val : 0;
    return { user_id: g.user_id, kind: g.kind || 'standard', title: g.title, description: g.description, category: g.category, channel: g.channel, unit: g.unit, measure: g.measure, source: g.source,
      baseline: b, current: g.source === 'manual' ? b : null, target: g.target, weight: g.weight, period_start: ps, period_end: pe }; });
  const { error } = await db.from('staff_goals').insert(rows); if (error) return fail(error);
  toast(`${rows.length} goal${rows.length > 1 ? 's' : ''} copied. Open the next period to adjust the targets.`); after?.();
}

/** Compact “My goals” + “Next meeting” cards for the home dashboard and the Marketing page. */
export async function perfStrip(host) {
  if (!host) return;
  try {
    const me = state.profile, P = periods(), t = abDate();
    const [rows, mt] = await Promise.all([loadGoals({ from: t, to: t, user: me.id }),
      db.from('meeting_attendees').select('read_at, meetings!inner(id, title, starts_at, status, join_url)').eq('user_id', me.id).eq('meetings.status', 'published').gte('meetings.starts_at', new Date(Date.now() - 3600e3).toISOString()).limit(20)]);
    const next = (mt.data || []).map((r) => ({ ...r.meetings, read_at: r.read_at })).sort((a, b) => (a.starts_at < b.starts_at ? -1 : 1))[0];
    if (!rows.length && !next) { host.innerHTML = ''; return; }
    const sc = score(rows);
    host.innerHTML = `<div class="pf-2col" style="margin-bottom:18px">
      <div class="card"><div class="card-h"><h3>${icon('award')} My goals · ${esc(P.month[0].toLowerCase())}</h3><a href="#/goals" class="btn btn-sm">Open ${icon('arrowr')}</a></div><div class="card-b" style="display:flex;gap:18px;align-items:center">
        ${rows.length ? `${ring(sc, 74)}<div class="pf-mini" style="flex:1;min-width:0">${rows.slice(0, 5).map(([g, c]) => `<div><span>${g.channel ? `<b style="color:${CH[g.channel] || '#0B2A5C'}">${esc(g.channel)}</b> · ` : ''}${esc(g.title)} <small style="color:#667085">${num(c.val)} / ${num(c.goalTotal)}</small></span><b style="text-align:right;color:${ST_COLOR[c.st]}">${Math.round(c.pct * 100)}%</b>${bar(g, c)}</div>`).join('')}</div>`
          : '<div style="color:#667085">No goals set for this month yet.</div>'}</div></div>
      <div class="card"><div class="card-h"><h3>${icon('calendar')} Next meeting</h3><a href="#/meetings" class="btn btn-sm">Meetings ${icon('arrowr')}</a></div><div class="card-b">
        ${next ? `<a href="#/meetings/${next.id}" style="display:flex;gap:14px;align-items:center;color:inherit"><span class="pf-date"><small>${new Date(next.starts_at).toLocaleDateString('en-CA', { month: 'short', timeZone: 'America/Edmonton' }).toUpperCase()}</small><b>${new Date(next.starts_at).toLocaleDateString('en-CA', { day: 'numeric', timeZone: 'America/Edmonton' })}</b></span>
          <span style="min-width:0"><b style="color:#0B2A5C;display:block">${esc(next.title)}</b><small style="color:#667085">${new Date(next.starts_at).toLocaleString('en-CA', { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/Edmonton' })} Alberta time</small>
          ${next.read_at ? '<br><small style="color:#067647">✓ Agenda read</small>' : '<br><span class="pf-st behind">New agenda: please read</span>'}</span></a>` : '<div style="color:#667085">No upcoming meetings.</div>'}</div></div></div>`;
  } catch { host.innerHTML = ''; }
}
