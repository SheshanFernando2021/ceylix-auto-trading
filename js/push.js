// Trade notifications (standard Web Push / VAPID). Permission is requested only from a user tap (enable()).
// The subscription is stored in Supabase table push_subs (viewer login); the box-side push_notifier.py sends the pushes.
import CFG from './config.js';
import {sbClient} from './data.js';

export const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && !!CFG.vapid;
const b64 = s => { const p = '='.repeat((4 - s.length % 4) % 4), r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, c => c.charCodeAt(0)); };
async function save(sub, test) {
  const j = sub.toJSON();
  const {error} = await sbClient().from('push_subs').upsert({endpoint: j.endpoint, sub: j, ua: navigator.userAgent.slice(0, 160), test: !!test}, {onConflict: 'endpoint'});
  if (error) throw new Error(error.message);
}
export async function state() {
  if (!supported()) return {s: 'unsupported'};
  if (Notification.permission === 'denied') return {s: 'denied'};
  const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? {s: 'on', sub} : {s: 'off'};
}
export async function enable(test = false) {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return {s: perm === 'denied' ? 'denied' : 'off'};
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: b64(CFG.vapid)});
  await save(sub, test);
  return {s: 'on', sub};
}
export async function refresh() {            // keep the stored subscription current each time the app opens
  try { const st = await state(); if (st.s === 'on') await save(st.sub, false); } catch (e) {}
}
export async function disable() {
  const st = await state(); if (st.s !== 'on') return;
  const ep = st.sub.endpoint; await st.sub.unsubscribe();
  await sbClient().from('push_subs').delete().eq('endpoint', ep);
}
