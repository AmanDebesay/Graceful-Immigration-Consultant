// Work Time tracker: counts only the seconds when the dashboard is actually being worked in —
// the tab is on screen and focused, and the person moved the mouse, clicked, scrolled or typed in the last 5 minutes.
// Minimized, another tab or app in front, or idle = not counted. Totals are sent about once a minute (work_ping).
// Activity log: pages opened, buttons/links clicked, time away and idle, with the exact time (track_events).
// Never what is typed: for a text box only its label is recorded ("Field: Email"), never the value.
import { db, state, modal, SUPABASE_URL, SUPABASE_KEY } from './core.js';

const IDLE_MS = 5 * 60 * 1000;
let started = false, visit = null, token = null;
const queue = [];

function device() {
  const ua = navigator.userAgent;
  const os = /Windows/.test(ua) ? 'Windows' : /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Other';
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  return `${os} · ${br}`;
}
const page = () => (document.title.split(' · ')[0] || 'Dashboard').slice(0, 60);
const squash = (s, n = 100) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Records one activity event (sent in batches). */
export function track(kind, label = '', target = '') {
  if (!started) return;
  queue.push({ at: new Date().toISOString(), kind, page: page(), label: squash(label, 120), target: squash(target, 160) });
  if (queue.length > 2000) queue.splice(0, queue.length - 2000);
  if (queue.length >= 60) flushActivity();
}

/** Sends waiting events. With `leaving`, uses a keep-alive request so it still arrives while the page closes. */
export async function flushActivity(leaving = false) {
  if (!queue.length || !visit) return;
  const batch = queue.splice(0, leaving ? 150 : 300);
  try {
    if (!leaving) { const { data } = await db.auth.getSession(); token = data.session?.access_token || token; }
    if (!token) throw new Error('no session');
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/track_events`, { method: 'POST', keepalive: leaving,
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` }, body: JSON.stringify({ p_session: visit, p_events: batch }) });
    if (!res.ok && res.status >= 500 && !leaving) queue.unshift(...batch);
  } catch { if (!leaving) queue.unshift(...batch); }
}

// What was clicked, in words: the button/link text or its label. Text boxes: only the field's label.
function describe(target) {
  const el = target.closest?.('[data-track],button,a,[role=button],[role=tab],[role=menuitem],summary,select,input,textarea,label,th,tr.pf-row,tr[data-id],.sb-link,.chip');
  if (!el) return null;
  const tag = el.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    const type = (el.type || tag).toLowerCase();
    const lab = squash(el.labels?.[0]?.textContent || el.getAttribute('aria-label') || el.placeholder || el.name || el.id, 60);
    if (type === 'checkbox' || type === 'radio') return [`${el.checked ? 'Ticked' : 'Unticked'}: ${lab || type}`, `${tag}:${type}`];
    if (['button', 'submit'].includes(type)) return [squash(el.value || lab), `${tag}:${type}`];
    return [`Field: ${lab || type}`, `${tag}:${type}`]; // never the value
  }
  const text = el.dataset.track || el.getAttribute('aria-label') || el.getAttribute('title') || el.innerText || el.textContent || '';
  const href = tag === 'a' ? (el.getAttribute('href') || '') : '';
  const where = el.closest('.modal') ? ` in “${squash(el.closest('.modal').querySelector('.modal-h h3')?.textContent, 40)}”` : '';
  return [squash(text, 100) + where, `${tag}${el.id ? '#' + el.id : ''}${href && !/^(mailto|tel):/.test(href) ? ' ' + href.slice(0, 80) : ''}`];
}

export function startWorkTimer() {
  if (started) return;
  started = true;
  const id = visit = crypto.randomUUID(), pages = {};
  let active = 0, sent = -1, lastInput = Date.now(), busy = false, idle = false;
  const touch = () => { lastInput = Date.now(); if (idle) { idle = false; track('active'); } };
  for (const ev of ['mousemove', 'mousedown', 'keydown', 'wheel', 'scroll', 'touchstart', 'pointerdown']) window.addEventListener(ev, touch, { passive: true, capture: true });
  window.addEventListener('focus', touch);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { touch(); track('back'); }
    else { track('away'); ping(); flushActivity(true); }
  });
  document.addEventListener('click', (e) => { const d = describe(e.target); if (d && d[0]) track('click', d[0], d[1]); }, { capture: true, passive: true });
  let lastPage = '';
  const pageView = () => setTimeout(() => { const p = page(), h = location.hash.split('?')[0] || '#/'; if (p + h !== lastPage) { lastPage = p + h; track('page', p, h); } }, 350);
  window.addEventListener('hashchange', pageView);

  setInterval(() => {
    if (!idle && Date.now() - lastInput > IDLE_MS) { idle = true; track('idle'); }
    if (document.visibilityState !== 'visible' || !document.hasFocus() || Date.now() - lastInput > IDLE_MS) return;
    active += 1;
    const p = page(); pages[p] = (pages[p] || 0) + 1;
  }, 1000);

  async function ping() {
    if (busy || active === sent) return;
    busy = true;
    const now = active;
    try {
      const { error } = await db.rpc('work_ping', { p_id: id, p_active: now, p_pages: pages, p_device: device() });
      if (!error) sent = now;
    } catch { /* offline: the next ping sends the running total */ }
    busy = false;
  }
  sent = -1;
  ping().then(() => { track('open', `Opened the dashboard (${device()})`); pageView(); flushActivity(); }); // creates the visit right away (records the sign-in)
  setInterval(ping, 60 * 1000);
  setInterval(() => flushActivity(), 15 * 1000);
  window.addEventListener('pagehide', () => { ping(); flushActivity(true); });
  activityNotice();
}

// Staff are told once what the dashboard records about their work (Alberta PIPA: notice to employees).
function activityNotice() {
  if (!state.profile || state.profile.activity_notice_at) return;
  modal({
    title: 'Work activity notice',
    body: `<p>To support payroll, performance reviews, training and the security of client files, this dashboard records your work in it:</p>
      <ul style="margin:0 0 10px 18px;line-height:1.7"><li>when you sign in and out, and the device and browser used;</li><li>your <b>active time</b> (only while the dashboard is on screen and you are using it);</li>
      <li>the <b>pages you open</b> and the <b>buttons and links you click</b>, with the date and time.</li></ul>
      <p><b>It never records what you type</b>, your passwords, or anything you do outside this dashboard.</p>
      <p>You can see your own record any time in <b>Work Time</b> and <b>Activity Log</b>. The owner can see everyone’s. Records are kept for 13 months, then deleted.</p>
      <p style="color:#667085;font-size:13px">Questions? Ask the owner.</p>`,
    actions: [{ label: 'I understand', cls: 'btn-gold', onClick: async () => {
      await db.rpc('ack_activity_notice'); state.profile.activity_notice_at = new Date().toISOString();
    } }],
  });
}
