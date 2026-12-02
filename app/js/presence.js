// Staff presence (like Teams): who has the dashboard open right now and their status (Available, Busy,
// Do not disturb, Be right back, Away). Available turns into Away after 5 minutes without mouse or keyboard.
// Uses Supabase Realtime presence + broadcast only: nothing is stored. The same channel carries
// "typing…" and "read" signals for Team Chat.
import { db, state } from './core.js';

export const STATUSES = {
  available: ['Available', '#12B76A'], busy: ['Busy', '#E5484D'], dnd: ['Do not disturb', '#B42318'],
  brb: ['Be right back', '#F5A524'], away: ['Away', '#F5A524'], offline: ['Offline', '#98A2B3'],
};
const KEY = 'gi-status';
const IDLE_MS = 5 * 60_000;
let ch = null, online = {}, lastInput = Date.now(), idle = false, timer = null;
const subs = new Set(), sigs = new Set();

const chosen = () => { try { return localStorage.getItem(KEY) || 'auto'; } catch { return 'auto'; } };
export const myChoice = chosen;
const mine = () => { const c = chosen(); return c === 'auto' ? (idle ? 'away' : 'available') : c; };
const notify = () => subs.forEach((f) => { try { f(); } catch { /* ignore */ } });

/** Status of a staff member: { key, label, color, online }. */
export function statusOf(id) {
  if (id === state.profile?.id) { const k = mine(); return { key: k, label: STATUSES[k][0], color: STATUSES[k][1], online: true }; }
  const k = online[id] || 'offline';
  return { key: k, label: STATUSES[k]?.[0] || k, color: STATUSES[k]?.[1] || '#98A2B3', online: k !== 'offline' };
}
export const dot = (id, size = 10) => { const s = statusOf(id); return `<i class="pres-dot" title="${s.label}" style="width:${size}px;height:${size}px;background:${s.color}"></i>`; };
export const onPresence = (f) => { subs.add(f); return () => subs.delete(f); };
/** Chat signals from others: { type: 'typing' | 'read', channel, user, at }. */
export const onSignal = (f) => { sigs.add(f); return () => sigs.delete(f); };
export const signal = (type, payload) => ch?.send({ type: 'broadcast', event: 'sig', payload: { type, user: state.profile.id, ...payload } });

export function setMyStatus(k) { try { k === 'auto' ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, k); } catch { /* ignore */ } track(); }
const track = () => { ch?.track({ id: state.profile.id, status: mine(), page: location.hash.split('?')[0] }); notify(); };
let pages = {};
/** Other staff who have this page open right now (e.g. the same client file). */
export const viewersOf = (page) => Object.entries(pages).filter(([id, ps]) => id !== state.profile?.id && ps.includes(page)).map(([id]) => id);

export function startPresence() {
  if (ch || !state.profile?.id) return;
  ch = db.channel('staff-presence', { config: { presence: { key: state.profile.id }, broadcast: { self: false } } });
  ch.on('presence', { event: 'sync' }, () => {
    const st = ch.presenceState(), next = {};
    for (const [id, metas] of Object.entries(st)) {
      // The same person in several tabs: the "most present" status wins.
      const order = ['dnd', 'busy', 'available', 'brb', 'away'];
      next[id] = metas.map((m) => m.status).sort((a, b) => order.indexOf(a) - order.indexOf(b))[0] || 'available';
    }
    pages = Object.fromEntries(Object.entries(st).map(([id, metas]) => [id, metas.map((m) => m.page).filter(Boolean)]));
    online = next; notify();
  }).on('broadcast', { event: 'sig' }, ({ payload }) => sigs.forEach((f) => { try { f(payload); } catch { /* ignore */ } }))
    .subscribe((s) => { if (s === 'SUBSCRIBED') track(); });
  window.addEventListener('hashchange', () => track());
  const act = () => { lastInput = Date.now(); if (idle) { idle = false; track(); } };
  ['mousemove', 'keydown', 'pointerdown', 'scroll', 'focus'].forEach((e) => window.addEventListener(e, act, { passive: true }));
  timer = setInterval(() => { if (!idle && Date.now() - lastInput > IDLE_MS) { idle = true; track(); } }, 30_000);
}
export function stopPresence() { if (ch) { db.removeChannel(ch); ch = null; } clearInterval(timer); online = {}; }
