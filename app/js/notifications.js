// Personal notifications: new goals, video scripts and replies for you. A "Hey <name>, check what is assigned to you"
// pop-up when you sign in, entries in the bell, a live pop-up while you are online, and an email when the owner assigns
// something (goal or script) to a team member.
import { db, state, esc, icon, modal, toast, timeAgo, callFn } from './core.js';

const ICON = { goal: 'award', script: 'pen', reply: 'chat', comment: 'chat', pd: 'trend', invoice: 'dollar', approval: 'video', update: 'sparkle', form: 'file', call: 'phone', signed: 'pen', brief: 'sun', security: 'shield' };
export async function unreadNotes() {
  const { data } = await db.from('user_notifications').select('*').eq('user_id', state.profile.id).is('read_at', null).order('created_at', { ascending: false }).limit(30);
  return data || [];
}
export const markRead = (ids) => (ids.length ? db.from('user_notifications').update({ read_at: new Date().toISOString() }).in('id', ids).then(() => window.dispatchEvent(new Event('refresh-counts'))) : Promise.resolve());

/** The bell's Clear buttons: mine only. "Clear all" also clears older ones not shown, but nothing newer than the newest one listed. */
async function clear(filter) {
  const { error } = await filter(db.from('user_notifications').update({ read_at: new Date().toISOString() }).eq('user_id', state.profile.id).is('read_at', null));
  if (error) throw error;
  window.dispatchEvent(new Event('refresh-counts'));
}
export const clearOne = (id) => clear((q) => q.eq('id', id));
export const clearAll = (upTo) => clear((q) => q.lte('created_at', upTo));

/** On sign-in: "Hey Diyna 👋 — check what has been assigned to you". Once per session. */
export async function welcome() {
  try { if (sessionStorage.getItem('gi_notes_shown')) return; } catch { /* private window */ }
  const notes = await unreadNotes(); if (!notes.length) return;
  try { sessionStorage.setItem('gi_notes_shown', '1'); } catch { /* ignore */ }
  const first = (state.profile.full_name || '').split(' ')[0] || 'there';
  const nGoal = notes.filter((n) => n.kind === 'goal').length, nScript = notes.filter((n) => n.kind === 'script').length, nMsg = notes.length - nGoal - nScript;
  const summary = [nGoal && `${nGoal} new goal${nGoal > 1 ? 's' : ''}`, nScript && `${nScript} new video script${nScript > 1 ? 's' : ''}`, nMsg && `${nMsg} new message${nMsg > 1 ? 's' : ''}`].filter(Boolean).join(', ');
  modal({
    title: `Hey ${first} 👋`,
    body: `<div class="nt-hero"><b>Check what has been assigned to you</b><span>${esc(summary)} since your last visit.</span><a href="#/guide" class="nt-guide">New here? How your dashboard works →</a></div>
      <div class="nt-list">${notes.slice(0, 10).map((n) => `<a class="nt-i" href="${esc(n.link || '#/')}" data-id="${n.id}"><span class="nt-ic ${n.kind}">${icon(ICON[n.kind] || 'bell')}</span>
        <span class="nt-t"><b>${esc(n.title)}</b>${n.body ? `<small>${esc(n.body)}</small>` : ''}<em>${timeAgo(n.created_at)}</em></span><span class="nt-go">Open ${icon('arrowr')}</span></a>`).join('')}</div>${CSS}`,
    onOpen: (m) => m.querySelectorAll('.nt-i, .nt-guide').forEach((a) => a.addEventListener('click', () => { if (a.dataset.id) markRead([a.dataset.id]); m.closest('.overlay')?.remove(); })),
    actions: [{ label: 'Later' }, { label: 'Mark all as read', cls: 'btn-gold', onClick: () => markRead(notes.map((n) => n.id)) }],
  });
}

/** Live: a pop-up when something new arrives for me. */
let live = null;
export function listen() {
  if (live) db.removeChannel(live);
  live = db.channel('my-notes').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'user_notifications', filter: `user_id=eq.${state.profile.id}` }, ({ new: n }) => {
    toast(`🔔 ${n.title}`); window.dispatchEvent(new Event('refresh-counts'));
  }).subscribe();
}

/** Email to a team member when the owner assigns them something (from the office mailbox). Never blocks the action. */
export async function emailAssignee(userId, subject, lines, link) {
  const p = state.staff.find((s) => s.id === userId);
  if (!p?.email || p.id === state.profile.id) return;
  const first = (p.full_name || '').split(' ')[0] || 'there';
  const url = `https://gracefulimmigration.ca/app/${link || '#/'}`;
  const text = `Hey ${first},\n\nPlease check what has been assigned to you in the Practice Hub:\n\n${lines.map((l) => `• ${l}`).join('\n')}\n\nOpen it here: ${url}\n\nIf you have a question, post it in the Comments & questions section, and I will be notified.\n\nThank you!`;
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;color:#1C2333">
    <div style="background:#0B2A5C;padding:20px 24px;border-radius:14px 14px 0 0;border-bottom:3px solid #D6A23A"><div style="color:#D6A23A;font-size:12px;font-weight:700;letter-spacing:.08em">GRACEFUL IMMIGRATION CONSULTANT INC.</div>
    <div style="color:#fff;font-size:20px;font-weight:700;margin-top:4px">Hey ${esc(first)} 👋 something new for you</div></div>
    <div style="border:1px solid #ECE6DA;border-top:0;border-radius:0 0 14px 14px;padding:22px 24px"><p>Please check what has been assigned to you:</p>
    <ul style="padding-left:20px">${lines.map((l) => `<li style="margin:0 0 6px"><b>${esc(l)}</b></li>`).join('')}</ul>
    <p style="text-align:center;margin:24px 0"><a href="${esc(url)}" style="background:linear-gradient(180deg,#F7D47F,#E2AE45);color:#2A1C04;font-weight:700;text-decoration:none;padding:12px 26px;border-radius:12px;display:inline-block">Open in the Practice Hub</a></p>
    <p style="font-size:13px;color:#667085">Questions? Post them in the Comments &amp; questions section on the goal or script, and the owner is notified.</p></div></div>`;
  try { await callFn('comms', { action: 'send', from: 'shared', to: p.email, subject, body: text, html }); } catch (e) { console.warn('assignment email', e); }
}

const CSS = `<style>
.nt-hero{background:linear-gradient(135deg,#0B2A5C,#123571);color:#fff;border-radius:14px;padding:14px 16px;margin-bottom:12px;border-bottom:3px solid #D6A23A;display:flex;flex-direction:column;gap:2px}
.nt-hero b{font-size:16px}.nt-guide{color:#F2C462;font-size:12.5px;font-weight:700;margin-top:4px}.nt-hero span{color:#E9D8AE;font-size:13px}
.nt-list{display:flex;flex-direction:column;gap:8px;max-height:50vh;overflow:auto}
.nt-i{display:flex;gap:12px;align-items:center;border:1px solid #EFE6D3;border-radius:12px;padding:10px 12px;background:#fff;color:inherit;transition:background .15s}
.nt-i:hover{background:#FFF8E8}
.nt-ic{width:36px;height:36px;border-radius:10px;display:grid;place-items:center;flex:none;background:#EEF2F8;color:#0B2A5C}.nt-ic svg{width:18px;height:18px}
.nt-ic.goal{background:#FFF1D6;color:#B54708}.nt-ic.script{background:#FCE7F6;color:#C11574}
.nt-t{flex:1;min-width:0;display:flex;flex-direction:column}.nt-t b{color:#0B2A5C;font-size:13.5px}.nt-t small{color:#475467;font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.nt-t em{font-style:normal;color:#98A2B3;font-size:11.5px}
.nt-go{font-size:12.5px;font-weight:700;color:#B8861F;display:flex;gap:4px;align-items:center;white-space:nowrap}.nt-go svg{width:14px;height:14px}
</style>`;
