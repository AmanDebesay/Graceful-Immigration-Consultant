// Comments & questions thread on a goal or a video script. Live (new posts appear at once), replies, questions can be
// marked answered. Opening a thread marks it read for you (clears your red counts).
import { db, state, esc, icon, modal, toast, fail, rpc, avatarHtml, timeAgo, confirmBox } from './core.js';

const who = (id) => state.staff.find((s) => s.id === id) || {};
const boss = () => state.perms.has('staff.manage') || state.profile?.role === 'owner' || state.perms.has('marketing.approve');
const text = (t) => esc(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>').replace(/\n/g, '<br>');

/** Comment counts for a set of goals/scripts: { id: { total, open, unread } }. */
export async function counts(entity, ids) {
  if (!ids.length) return {};
  const [{ data: rows }, { data: reads }] = await Promise.all([
    db.from('discussion_comments').select('entity_id, kind, resolved_at, author_id, created_at, parent_id').eq('entity', entity).in('entity_id', ids),
    db.from('discussion_reads').select('entity_id, last_read_at').eq('entity', entity).in('entity_id', ids)]);
  const last = Object.fromEntries((reads || []).map((r) => [r.entity_id, r.last_read_at])), out = {};
  for (const c of rows || []) {
    const o = out[c.entity_id] = out[c.entity_id] || { total: 0, open: 0, unread: 0 };
    o.total++; if (c.kind === 'question' && !c.resolved_at && !c.parent_id) o.open++;
    if (c.author_id !== state.profile.id && (!last[c.entity_id] || c.created_at > last[c.entity_id])) o.unread++;
  }
  return out;
}
/** Small button for a card: "💬 3" with a red dot for unread and the number of open questions. */
export const badge = (c = {}) => `${icon('chat')} ${c.total || ''}${c.open ? ` <span class="dc-q">${c.open} open ?</span>` : ''}${c.unread ? '<span class="dc-dot"></span>' : ''}`;

/** The thread, rendered into host. */
export async function thread(host, entity, id, { onChange } = {}) {
  host.innerHTML = `${CSS}<div class="dc"><div class="dc-list"><div class="loading" style="min-height:60px"><div class="spin"></div></div></div>
    <div class="dc-new"><div class="seg dc-kind"><button type="button" data-k="comment" class="on">${icon('chat')} Comment</button><button type="button" data-k="question">❓ Question</button></div>
      <textarea class="input" rows="3" maxlength="4000" placeholder="Write a comment, or ask a question…"></textarea>
      <div class="dc-row"><small class="dk-muted">${boss() ? 'Everyone who can see this sees your reply.' : 'The owner is notified right away.'} Ctrl+Enter to post.</small><button type="button" class="btn btn-gold btn-sm dc-post">${icon('mail')} Post</button></div></div></div>`;
  const list = host.querySelector('.dc-list'), ta = host.querySelector('.dc-new textarea');
  let kind = 'comment', replyTo = null, rows = [];
  host.querySelector('.dc-kind').onclick = (e) => { const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return; kind = k; host.querySelectorAll('.dc-kind button').forEach((b) => b.classList.toggle('on', b.dataset.k === k)); ta.placeholder = k === 'question' ? 'What would you like to ask?' : 'Write a comment…'; };
  const item = (c, child) => { const p = who(c.author_id), mine = c.author_id === state.profile.id;
    return `<div class="dc-i${child ? ' child' : ''}${c.kind === 'question' && !child ? (c.resolved_at ? ' done' : ' q') : ''}" data-id="${c.id}">${avatarHtml(p, 'avatar')}
      <div class="dc-b"><div class="dc-h"><b>${esc(p.full_name || p.email || 'Former staff')}</b><small>${timeAgo(c.created_at)}${c.edited_at ? ' · edited' : ''}</small>
        ${c.kind === 'question' && !child ? (c.resolved_at ? `<span class="dc-tag ok">✓ Answered</span>` : '<span class="dc-tag">❓ Question</span>') : ''}</div>
        <div class="dc-t">${text(c.body)}</div>
        <div class="dc-a">${!child ? `<button type="button" data-reply>${icon('chat')} Reply</button>` : ''}
          ${c.kind === 'question' && !child && (mine || boss()) ? `<button type="button" data-res="${c.resolved_at ? 0 : 1}">${c.resolved_at ? 'Reopen' : '✓ Mark answered'}</button>` : ''}
          ${mine || state.perms.has('staff.manage') || state.profile?.role === 'owner' ? `<button type="button" data-del>${icon('trash')}</button>` : ''}</div></div></div>`; };
  async function load() {
    const { data, error } = await db.from('discussion_comments').select('*').eq('entity', entity).eq('entity_id', id).order('created_at');
    if (error) { list.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
    rows = data || [];
    const top = rows.filter((c) => !c.parent_id);
    list.innerHTML = top.length ? top.map((c) => item(c) + rows.filter((r) => r.parent_id === c.id).map((r) => item(r, true)).join('')).join('')
      : `<div class="dc-empty">${icon('chat')} No comments yet. Ask a question or leave a comment.</div>`;
    list.scrollTop = list.scrollHeight;
    rpc('discussion_mark_read', { p_entity: entity, p_id: id }).then(() => window.dispatchEvent(new Event('refresh-counts'))).catch(() => {});
  }
  list.onclick = async (e) => {
    const i = e.target.closest('.dc-i'); if (!i) return; const c = rows.find((r) => r.id === i.dataset.id);
    if (e.target.closest('[data-reply]')) { replyTo = c.id; kind = 'comment'; host.querySelectorAll('.dc-kind button').forEach((b) => b.classList.toggle('on', b.dataset.k === 'comment')); ta.placeholder = `Reply to ${who(c.author_id).full_name || 'this'}…`; ta.focus(); }
    const res = e.target.closest('[data-res]'); if (res) { try { await rpc('discussion_resolve', { p_id: c.id, p_resolved: res.dataset.res === '1' }); load(); onChange?.(); } catch (err) { fail(err); } }
    if (e.target.closest('[data-del]')) { if (!(await confirmBox('Delete', 'Delete this comment?', 'Delete', true))) return; const { error } = await db.from('discussion_comments').delete().eq('id', c.id); if (error) return fail(error); load(); onChange?.(); }
  };
  const post = async () => {
    const body = ta.value.trim(); if (!body) return ta.focus();
    const btn = host.querySelector('.dc-post'); btn.disabled = true;
    const { error } = await db.from('discussion_comments').insert({ entity, entity_id: id, kind: replyTo ? 'comment' : kind, body, parent_id: replyTo, author_id: state.profile.id });
    btn.disabled = false;
    if (error) return fail(error);
    ta.value = ''; replyTo = null; ta.placeholder = 'Write a comment, or ask a question…';
    toast(boss() ? 'Posted' : 'Posted. The owner has been notified.'); load(); onChange?.();
  };
  host.querySelector('.dc-post').onclick = post;
  ta.onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); post(); } };
  // Live: new posts on this thread appear at once.
  const ch = db.channel(`dc-${entity}-${id}-${Math.random().toString(36).slice(2)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'discussion_comments', filter: `entity_id=eq.${id}` }, () => { if (host.isConnected) load(); else db.removeChannel(ch); }).subscribe();
  const stop = new MutationObserver(() => { if (!host.isConnected) { db.removeChannel(ch); stop.disconnect(); } });
  stop.observe(document.body, { childList: true, subtree: true });
  await load();
}

/** The thread in a pop-up window. */
export function openThread(entity, id, title, onChange) {
  modal({ title: `Comments & questions · ${title}`, wide: true, body: '<div id="dcHost"></div>', onOpen: (m) => thread(m.querySelector('#dcHost'), entity, id, { onChange }) });
}

const CSS = `<style>
.dc{display:flex;flex-direction:column;gap:12px}
.dc-list{display:flex;flex-direction:column;gap:10px;max-height:52vh;overflow:auto;padding:2px}
.dc-i{display:flex;gap:10px;align-items:flex-start}.dc-i .avatar{width:34px;height:34px;font-size:12px;flex:none}
.dc-i.child{margin-left:44px}.dc-i.child .avatar{width:28px;height:28px;font-size:10px}
.dc-b{flex:1;min-width:0;background:#fff;border:1px solid #EFE6D3;border-radius:4px 14px 14px 14px;padding:9px 12px}
.dc-i.q .dc-b{border-color:#F0C46B;background:#FFFBEF}.dc-i.done .dc-b{border-color:#ABEFC6;background:#F6FEF9}
.dc-h{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.dc-h b{color:#0B2A5C;font-size:13.5px}.dc-h small{color:#667085;font-size:11.5px}
.dc-tag{font-size:11px;font-weight:700;padding:2px 8px;border-radius:99px;background:#FEF0C7;color:#93370D}.dc-tag.ok{background:#DCFAE6;color:#067647}
.dc-t{font-size:14px;color:#1C2333;margin-top:3px;overflow-wrap:anywhere}
.dc-a{display:flex;gap:4px;margin-top:6px}.dc-a button{border:0;background:none;color:#475467;font-size:12px;font-weight:600;cursor:pointer;padding:2px 6px;border-radius:6px;display:inline-flex;gap:4px;align-items:center}
.dc-a button:hover{background:#F2F4F7;color:#0B2A5C}.dc-a svg{width:13px;height:13px}
.dc-empty{text-align:center;color:#667085;padding:18px;display:flex;gap:8px;justify-content:center;align-items:center}.dc-empty svg{width:18px;height:18px}
.dc-new{background:#FBF6EC;border:1px solid #EADFC8;border-radius:14px;padding:10px}
.dc-new textarea{margin:8px 0;background:#fff}.dc-row{display:flex;justify-content:space-between;align-items:center;gap:8px}
.dc-kind button svg{width:14px;height:14px;vertical-align:-2px}
.dc-q{font-size:10.5px;font-weight:700;background:#FEF0C7;color:#93370D;border-radius:99px;padding:1px 6px;margin-left:2px}
.dc-dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:#F04438;margin-left:4px;box-shadow:0 0 0 2px #fff}
</style>`;
