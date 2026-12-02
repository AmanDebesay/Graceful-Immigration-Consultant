// Install as an app (phone or computer) and push notifications on this device.
import { db, state, toast, fail } from './core.js';

const VAPID = 'BKTgXpG0GjmyzRUTCNSPRDx-QdxnOlNGv8zIiqeEyanr3WkbGzYjTrx_JANXpIuXz9HFz9H5xkAxJtLlBONfaKo';
let installEvt = null, reg = null;

export function initPwa() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/app/sw.js', { scope: '/app/' }).then((r) => (reg = r)).catch((e) => console.warn('sw', e));
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; });
}

export const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const canInstall = () => !!installEvt;
export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);

export async function install() {
  if (installEvt) { installEvt.prompt(); const r = await installEvt.userChoice; installEvt = null; if (r.outcome === 'accepted') toast('Installed. Open “Practice Hub” from your home screen or apps.'); return; }
  toast(isIos() ? 'On iPhone: open this page in Safari, tap Share, then “Add to Home Screen”.' : 'Use the browser menu (⋮) → “Install Practice Hub” or “Add to Home screen”.');
}

const b64 = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4), r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };

export async function pushOn() {
  try { const r = reg || (await navigator.serviceWorker.getRegistration('/app/')); return !!(r && (await r.pushManager.getSubscription())) && Notification.permission === 'granted'; } catch { return false; }
}

export async function togglePush() {
  try {
    if (!('PushManager' in window)) throw new Error(isIos() && !installed() ? 'On iPhone, first add the dashboard to your Home Screen (Share → Add to Home Screen), open it from there, then turn notifications on.' : 'This browser does not support notifications.');
    const r = reg || (await navigator.serviceWorker.ready);
    const cur = await r.pushManager.getSubscription();
    if (cur) {
      await db.from('push_subscriptions').delete().eq('endpoint', cur.endpoint);
      await cur.unsubscribe(); toast('Notifications turned off on this device'); return false;
    }
    if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked. Allow them for this site in the browser settings.');
    const sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(VAPID) });
    const j = sub.toJSON();
    const { error } = await db.from('push_subscriptions').upsert({ user_id: state.profile.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth,
      device: `${isIos() ? 'iPhone/iPad' : /android/i.test(navigator.userAgent) ? 'Android' : 'Computer'} · ${navigator.userAgent.match(/(Edg|Chrome|Firefox|Safari)\/[\d.]+/)?.[0] || ''}` }, { onConflict: 'endpoint' });
    if (error) throw error;
    toast('Notifications on: missed calls, signed agreements, IRCC emails and more will pop up on this device.');
    return true;
  } catch (e) { fail(e); return null; }
}
