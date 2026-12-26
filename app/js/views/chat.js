// Team Chat: channels and direct messages between staff, live via Supabase Realtime.
// Messages can be linked to a client file. Only staff (company emails) can see the chat.
// Teams-style extras: online status (presence.js), "Seen" receipts, "typing…", call / video / chat in
// Microsoft Teams, edit and delete your own messages, search in a conversation.
import { db, state, can, esc, icon, avatarHtml, fmtDate, timeAgo, toast, fail, rpc, modal, confirmBox } from '../core.js';
import { STATUSES, statusOf, dot, onPresence, onSignal, signal, setMyStatus, myChoice } from '../presence.js';

let sub = null, offP = null, offS = null;
const linkify = (s) => esc(s).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>').replace(/\n/g, '<br>');
const timeOf = (d) => new Date(d).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' });
const dayOf = (d) => { const x = new Date(d).toLocaleDateString('en-CA'), t = new Date().toLocaleDateString('en-CA'); return x === t ? 'Today' : fmtDate(d, { weekday: 'long', month: 'short', day: 'numeric' }); };
const whenOf = (d) => (dayOf(d) === 'Today' ? timeOf(d) : `${fmtDate(d, { month: 'short', day: 'numeric' })}, ${timeOf(d)}`);
const teams = (kind, emails) => `https://teams.microsoft.com/l/${kind === 'chat' ? 'chat' : 'call'}/0/0?users=${emails.map(encodeURIComponent).join(',')}${kind === 'video' ? '&withVideo=true' : ''}`;

const CSS = `<style>
.pres-dot{display:inline-block;border-radius:50%;border:2px solid #fff;flex:none;box-sizing:content-box}
.pres-av{position:relative;display:inline-flex;flex:none}.pres-av .pres-dot{position:absolute;right:-2px;bottom:-2px}
.chat-item .dm-t{display:flex;flex-direction:column;min-width:0;flex:1}.chat-item .dm-t span{flex:none}
.chat-item .dm-t small{font-size:11.5px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.chat-item.on .dm-t small{color:#C9D3E6}
.chat-me{display:flex;align-items:center;gap:8px;margin:4px 8px 10px;padding:8px 10px;border:1px solid #EADFC8;border-radius:10px;background:#FFFDF8}
.chat-me select{border:0;background:none;font:600 13px var(--sans);color:#0B2A5C;flex:1;cursor:pointer}
.chat-head .grow{flex:1}.chat-head .acts{display:flex;gap:6px;flex-wrap:wrap}
.chat-head .st{display:inline-flex;align-items:center;gap:5px}
.chat-msg{position:relative}.chat-msg .m-act{position:absolute;right:0;top:0;display:none;gap:2px;background:#fff;border:1px solid #EADFC8;border-radius:8px;padding:2px}
.chat-msg:hover .m-act{display:flex}.m-act button{border:0;background:none;padding:4px;cursor:pointer;color:#667085;border-radius:6px}.m-act button:hover{background:#F6F1E6}.m-act svg{width:14px;height:14px}
.chat-edited{font-size:11px;color:var(--muted);margin-left:4px}
.chat-seen{text-align:right;font-size:11.5px;color:var(--muted);margin:2px 4px 6px}
.chat-typing{min-height:18px;font-size:12px;color:var(--muted);font-style:italic;padding:0 2px}
.chat-find{display:none;padding:8px 20px;border-bottom:1px solid #F1ECE2}.chat-find.on{display:block}
.chat-msg.hit .chat-text{background:#FFF3C4;border-radius:6px}
</style>`;

export async function render(el) {
  if (sub) { db.removeChannel(sub); sub = null; }
  offP?.(); offS?.();
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const presetContact = params.get('contact');
  const me = state.profile.id;
  const people = state.staff.filter((s) => s.active && s.id !== me && /@gracefulimmigration\.ca$/i.test(s.email));

  const [{ data: channels }, unreadRows, contactRow] = await Promise.all([
    db.from('chat_channels').select('id, name, kind, dm_key').order('created_at'),
    rpc('chat_unread').catch(() => []),
    presetContact && can('crm.view') ? db.from('contacts').select('id, full_name').eq('id', presetContact).maybeSingle() : { data: null },
  ]);
  const unread = Object.fromEntries((unreadRows || []).map((r) => [r.channel_id, Number(r.unread)]));
  const dmWith = (c) => c.kind === 'dm' ? c.dm_key.split(':').find((x) => x !== me) : null;
  const person = (id) => state.staff.find((s) => s.id === id);
  // Last message of each direct message, for the "who replied when" line in the list.
  const lastOf = {};
  const dmIds = channels.filter((c) => c.kind === 'dm').map((c) => c.id);
  if (dmIds.length) {
    const { data: lm } = await db.from('chat_messages').select('channel_id, author_id, body, created_at').in('channel_id', dmIds).order('created_at', { ascending: false }).limit(300);
    for (const m of lm || []) if (!lastOf[m.channel_id]) lastOf[m.channel_id] = m;
  }
  let linked = contactRow?.data || null;
  let current = params.get('c') || (linked ? channels.find((c) => c.name === 'cases')?.id : null) || channels.find((c) => c.name === 'general')?.id || channels[0]?.id;

  el.innerHTML = `${CSS}<div class="chat-wrap dk-card">
    <aside class="chat-side">
      <label class="chat-me" title="Your status, as the team sees it">${dot(me, 10)}<select id="myStatus" aria-label="Your status">
        <option value="auto">Available (Away when idle)</option>${['busy', 'dnd', 'brb', 'away'].map((k) => `<option value="${k}">${STATUSES[k][0]}</option>`).join('')}</select></label>
      <a class="chat-item" href="#/teams" style="margin:0 0 6px;color:#4B53BC;font-weight:600">${icon('users')}<span>Microsoft Teams chats</span></a>
      <div class="chat-sec"><span>Channels</span><button class="dk-link" id="newCh" title="New channel">${icon('plus')}</button></div>
      <div id="chList"></div>
      <div class="chat-sec"><span>Direct messages</span></div>
      <div id="dmList"></div>
    </aside>
    <section class="chat-main">
      <header class="chat-head" id="head"></header>
      <div class="chat-find" id="find"><input class="input" id="q" placeholder="Search this conversation…"></div>
      <div class="chat-log" id="log"></div>
      <form class="chat-form" id="f">
        <div class="chat-typing" id="typing"></div>
        <div class="chat-link" id="linkBox"></div>
        <div class="chat-input"><textarea class="input" id="msg" rows="1" placeholder="Write a message…" maxlength="4000"></textarea>
          ${can('crm.view') ? `<button class="btn btn-sm" type="button" id="linkBtn" title="Link a client file">${icon('user')}</button>` : ''}
          <button class="btn btn-gold" type="submit" id="send" title="Send">${icon('send')}</button></div>
        <small class="dk-muted">Enter to send · Shift+Enter for a new line · Visible only to staff</small>
      </form>
    </section></div>`;

  const log = el.querySelector('#log'), msg = el.querySelector('#msg');
  const myStatus = el.querySelector('#myStatus');
  myStatus.value = myChoice();
  myStatus.onchange = () => { setMyStatus(myStatus.value); toast(`Your status: ${statusOf(me).label}`); };
  const av = (p) => `<span class="pres-av">${avatarHtml(p, 'avatar sm')}${dot(p.id, 8)}</span>`;

  const drawLists = () => {
    el.querySelector('.chat-me .pres-dot').outerHTML = dot(me, 10);
    el.querySelector('#chList').innerHTML = channels.filter((c) => c.kind === 'channel').map((c) => `<button class="chat-item ${c.id === current ? 'on' : ''}" data-c="${c.id}">${icon('hash')}<span>${esc(c.name)}</span>${unread[c.id] && c.id !== current ? `<em>${unread[c.id]}</em>` : ''}</button>`).join('');
    // People: online first, then by most recent message.
    const ch = (p) => channels.find((c) => c.kind === 'dm' && dmWith(c) === p.id);
    const sorted = [...people].sort((a, b) => (statusOf(b.id).online - statusOf(a.id).online) || String(lastOf[ch(b)?.id]?.created_at || '').localeCompare(String(lastOf[ch(a)?.id]?.created_at || '')));
    el.querySelector('#dmList').innerHTML = sorted.map((p) => {
      const c = ch(p), l = c && lastOf[c.id], s = statusOf(p.id);
      const sub = l ? `${l.author_id === me ? 'You' : esc((p.full_name || '').split(' ')[0])}: ${esc(l.body.slice(0, 40))} · ${esc(timeAgo(l.created_at))}` : esc(s.label);
      return `<button class="chat-item ${c && c.id === current ? 'on' : ''}" data-p="${p.id}" title="${esc(s.label)}">${av(p)}<span class="dm-t"><span>${esc(p.full_name || p.email)}</span><small>${sub}</small></span>${c && unread[c.id] && c.id !== current ? `<em>${unread[c.id]}</em>` : ''}</button>`;
    }).join('') || '<p class="dk-muted" style="padding:6px 12px">Invite staff in Team &amp; Access to message them here.</p>';
  };
  const drawLink = () => {
    el.querySelector('#linkBox').innerHTML = linked ? `<span class="chip">${icon('user')} About: <b>${esc(linked.full_name)}</b><button type="button" id="unlink" aria-label="Remove">×</button></span>` : '';
    el.querySelector('#unlink')?.addEventListener('click', () => { linked = null; drawLink(); });
  };
  const drawHead = () => {
    const c = channels.find((x) => x.id === current);
    const p = c?.kind === 'dm' ? person(dmWith(c)) : null;
    const tools = `<button class="btn btn-sm" id="findBtn" title="Search this conversation">${icon('search')}</button>`;
    if (p) {
      const s = statusOf(p.id);
      el.querySelector('#head').innerHTML = `${av(p)}<div><b>${esc(p.full_name || p.email)}</b><small class="st"><span style="color:${s.color};font-weight:600">${esc(s.label)}</span>${p.job_title ? ` · ${esc(p.job_title)}` : ''}</small></div><span class="grow"></span>
        <div class="acts">${tools}<a class="btn btn-sm" target="_blank" rel="noopener" href="${teams('call', [p.email])}" title="Audio call in Microsoft Teams">${icon('phone')} Call</a>
        <a class="btn btn-sm" target="_blank" rel="noopener" href="${teams('video', [p.email])}" title="Video call in Microsoft Teams">${icon('video')} Video</a>
        <a class="btn btn-sm" target="_blank" rel="noopener" href="${teams('chat', [p.email])}" title="Open this chat in Microsoft Teams">${icon('chat')} Teams</a></div>`;
    } else {
      const emails = people.map((x) => x.email);
      const on = people.filter((x) => statusOf(x.id).online);
      el.querySelector('#head').innerHTML = `<span class="chat-hash">${icon('hash')}</span><div><b>${esc(c?.name || '')}</b><small>${c?.name === 'cases' ? 'Discuss client files with the team' : c?.name === 'general' ? 'Everyone on the team' : 'Team channel'} · ${on.length + 1} online</small></div><span class="grow"></span>
        <div class="acts">${tools}${emails.length ? `<a class="btn btn-sm" target="_blank" rel="noopener" href="${teams('call', emails)}" title="Group call with the whole team in Microsoft Teams">${icon('phone')} Call team</a>
        <a class="btn btn-sm" target="_blank" rel="noopener" href="${teams('video', emails)}" title="Group video call in Microsoft Teams">${icon('video')} Video</a>` : ''}</div>`;
    }
    el.querySelector('#findBtn').onclick = () => { const f = el.querySelector('#find'); f.classList.toggle('on'); if (f.classList.contains('on')) el.querySelector('#q').focus(); else { el.querySelector('#q').value = ''; find(''); } };
  };

  const msgHtml = (m, prev) => {
    const a = person(m.author_id) || { full_name: 'Former staff' };
    const grouped = prev && prev.author_id === m.author_id && new Date(m.created_at) - new Date(prev.created_at) < 5 * 60000 && dayOf(prev.created_at) === dayOf(m.created_at);
    const day = !prev || dayOf(prev.created_at) !== dayOf(m.created_at) ? `<div class="chat-day"><span>${dayOf(m.created_at)}</span></div>` : '';
    const acts = m.author_id === me ? `<div class="m-act"><button type="button" data-ed="${m.id}" title="Edit">${icon('edit')}</button><button type="button" data-del="${m.id}" title="Delete">${icon('trash')}</button></div>`
      : state.profile.role === 'owner' ? `<div class="m-act"><button type="button" data-del="${m.id}" title="Delete">${icon('trash')}</button></div>` : '';
    return `${day}<div class="chat-msg ${grouped ? 'grouped' : ''}" data-id="${m.id}">${grouped ? '<span class="chat-gap"></span>' : avatarHtml(a, 'avatar sm')}
      <div class="chat-body">${grouped ? '' : `<div class="chat-meta"><b>${esc(a.full_name || a.email)}</b><span>${timeOf(m.created_at)}</span></div>`}
        <div class="chat-text">${linkify(m.body)}${m.edited_at ? '<span class="chat-edited">(edited)</span>' : ''}</div>${m.contacts ? `<a class="chip" href="#/contacts/${m.contact_id}">${icon('user')} ${esc(m.contacts.full_name)}</a>` : ''}</div>${acts}</div>`;
  };
  let msgs = [], reads = {};   // reads: user_id -> last_read_at for the open conversation
  const drawLog = () => {
    const c = channels.find((x) => x.id === current), p = c?.kind === 'dm' ? person(dmWith(c)) : null;
    log.innerHTML = msgs.length ? msgs.map((m, i) => msgHtml(m, msgs[i - 1])).join('') + `<div id="seen"></div>`
      : `<div class="ai-empty">${icon('chat')}<h3>Start the conversation</h3><p>Messages here are visible to ${p ? esc(p.full_name || 'them') + ' and you' : 'the whole team'}.</p></div>`;
    drawSeen();
  };
  // "Seen": under your last message, who has read it (and when, in a direct message).
  const drawSeen = () => {
    const box = log.querySelector('#seen'); if (!box) return;
    const lastMine = [...msgs].reverse().find((m) => m.author_id === me);
    if (!lastMine || msgs[msgs.length - 1] !== lastMine) { box.innerHTML = ''; return; }
    const c = channels.find((x) => x.id === current);
    const by = Object.entries(reads).filter(([u, t]) => u !== me && t && new Date(t) >= new Date(lastMine.created_at));
    if (c?.kind === 'dm') {
      const r = by.find(([u]) => u === dmWith(c));
      box.innerHTML = `<div class="chat-seen">${r ? `${icon('check')} Seen ${esc(whenOf(r[1]))}` : 'Sent · not seen yet'}</div>`;
    } else {
      box.innerHTML = by.length ? `<div class="chat-seen">Seen by ${by.map(([u]) => esc((person(u)?.full_name || '').split(' ')[0])).filter(Boolean).join(', ')}</div>` : '';
    }
  };
  const find = (q) => {
    q = q.trim().toLowerCase(); let first = null;
    log.querySelectorAll('.chat-msg').forEach((n) => { const hit = !!q && n.querySelector('.chat-text').textContent.toLowerCase().includes(q); n.classList.toggle('hit', hit); if (hit && !first) first = n; });
    first?.scrollIntoView({ block: 'center' });
  };
  el.querySelector('#q').oninput = (e) => find(e.target.value);

  async function open(cid) {
    current = cid; unread[cid] = 0; drawLists(); drawHead();
    el.querySelector('#typing').textContent = '';
    log.innerHTML = '<div class="loading" style="min-height:120px"><div class="spin"></div></div>';
    const [{ data }, { data: mem }] = await Promise.all([
      db.from('chat_messages').select('id, author_id, body, contact_id, created_at, edited_at, contacts(full_name)').eq('channel_id', cid).order('created_at', { ascending: false }).limit(150),
      db.from('chat_members').select('user_id, last_read_at').eq('channel_id', cid),
    ]);
    if (current !== cid) return;
    msgs = (data || []).reverse();
    reads = Object.fromEntries((mem || []).map((r) => [r.user_id, r.last_read_at]));
    drawLog();
    log.scrollTop = log.scrollHeight;
    markRead();
    msg.focus();
  }
  const markRead = () => rpc('chat_mark_read', { p_channel: current }).then(() => { signal('read', { channel: current, at: new Date().toISOString() }); window.dispatchEvent(new Event('refresh-counts')); }).catch(() => {});

  el.querySelector('#chList').onclick = (e) => { const b = e.target.closest('[data-c]'); if (b) open(b.dataset.c); };
  el.querySelector('#dmList').onclick = async (e) => {
    const b = e.target.closest('[data-p]'); if (!b) return;
    try {
      const id = await rpc('open_dm', { p_other: b.dataset.p });
      if (!channels.find((c) => c.id === id)) { const { data } = await db.from('chat_channels').select('id, name, kind, dm_key').eq('id', id).single(); channels.push(data); }
      open(id);
    } catch (err) { fail(err); }
  };
  el.querySelector('#newCh').onclick = () => modal({
    title: 'New channel', body: '<div class="field"><label>Channel name</label><input class="input" id="cn" placeholder="e.g. refugee-files" maxlength="40"></div>',
    actions: [{ label: 'Cancel' }, { label: 'Create', cls: 'btn-primary', onClick: async (m) => {
      const name = m.querySelector('#cn').value.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '');
      if (!name) throw new Error('Enter a name.');
      const { data, error } = await db.from('chat_channels').insert({ name }).select('id, name, kind, dm_key').single();
      if (error) throw new Error(error.code === '23505' ? 'A channel with that name already exists.' : error.message);
      channels.push(data); open(data.id);
    } }],
  });
  el.querySelector('#linkBtn')?.addEventListener('click', async () => {
    const { contactsList, contactOptions } = await import('../fin.js');
    const list = await contactsList();
    modal({ title: 'Link a client file', body: `<div class="field"><label>Client</label><select class="input" id="lc">${contactOptions(list, linked?.id)}</select></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Link', cls: 'btn-primary', onClick: (m) => {
        const c = list.find((x) => x.id === m.querySelector('#lc').value); linked = c ? { id: c.id, full_name: c.full_name } : null; drawLink();
      } }] });
  });

  // Edit / delete your own messages (the owner can delete any message).
  log.onclick = async (e) => {
    const ed = e.target.closest('[data-ed]'), del = e.target.closest('[data-del]');
    if (ed) {
      const m = msgs.find((x) => String(x.id) === ed.dataset.ed); if (!m) return;
      modal({ title: 'Edit message', body: `<textarea class="input" id="eb" rows="4" maxlength="4000">${esc(m.body)}</textarea>`,
        actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async (md) => {
          const body = md.querySelector('#eb').value.trim(); if (!body) throw new Error('The message is empty. Delete it instead.');
          const { error } = await db.from('chat_messages').update({ body, edited_at: new Date().toISOString() }).eq('id', m.id);
          if (error) throw error; Object.assign(m, { body, edited_at: new Date().toISOString() }); drawLog();
        } }] });
    } else if (del) {
      if (!(await confirmBox('Delete this message?', 'It is removed for everyone in this conversation.', 'Delete'))) return;
      const { error } = await db.from('chat_messages').delete().eq('id', del.dataset.del);
      if (error) return fail(error);
      msgs = msgs.filter((x) => String(x.id) !== del.dataset.del); drawLog();
    }
  };

  const send = async () => {
    const body = msg.value.trim();
    if (!body || !current) return;
    msg.value = ''; msg.style.height = '';
    const { error } = await db.from('chat_messages').insert({ channel_id: current, body, contact_id: linked?.id || null });
    if (error) { msg.value = body; return fail(error); }
    linked = null; drawLink();
    const c = channels.find((x) => x.id === current), p = c?.kind === 'dm' ? person(dmWith(c)) : null;
    if (p && ['dnd', 'busy'].includes(statusOf(p.id).key)) toast(`${p.full_name?.split(' ')[0] || 'They'} ${statusOf(p.id).key === 'dnd' ? 'is on Do not disturb' : 'is busy'}: they will see it later.`);
  };
  el.querySelector('#f').onsubmit = (e) => { e.preventDefault(); send(); };
  msg.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } };
  let lastTyping = 0;
  msg.oninput = () => {
    msg.style.height = ''; msg.style.height = Math.min(msg.scrollHeight, 160) + 'px';
    if (msg.value && Date.now() - lastTyping > 2500) { lastTyping = Date.now(); signal('typing', { channel: current }); }
  };

  // Presence and chat signals (typing, read) from the shared staff channel.
  offP = onPresence(() => { if (!el.isConnected) return offP?.(); drawLists(); drawHead(); });
  const typingNow = {};
  offS = onSignal((s) => {
    if (!el.isConnected) return offS?.();
    if (s.channel !== current) return;
    if (s.type === 'read') { reads[s.user] = s.at; drawSeen(); }
    if (s.type === 'typing') {
      typingNow[s.user] = Date.now();
      const show = () => {
        const who = Object.entries(typingNow).filter(([, t]) => Date.now() - t < 4000).map(([u]) => (person(u)?.full_name || 'Someone').split(' ')[0]);
        el.querySelector('#typing').textContent = who.length ? `${who.join(', ')} ${who.length > 1 ? 'are' : 'is'} typing…` : '';
      };
      show(); setTimeout(show, 4100);
    }
  });

  // Live updates
  sub = db.channel('team-chat-view').on('postgres_changes', { event: '*', schema: 'public', table: 'chat_messages' }, async ({ eventType, new: m, old }) => {
    if (!el.isConnected) { db.removeChannel(sub); sub = null; return; }
    if (eventType === 'UPDATE') { const x = msgs.find((y) => y.id === m.id); if (x) { Object.assign(x, { body: m.body, edited_at: m.edited_at }); drawLog(); } return; }
    if (eventType === 'DELETE') { if (msgs.some((y) => y.id === old.id)) { msgs = msgs.filter((y) => y.id !== old.id); drawLog(); } return; }
    if (m.channel_id in lastOf || channels.find((c) => c.id === m.channel_id)?.kind === 'dm') lastOf[m.channel_id] = m;
    if (m.channel_id === current) {
      if (m.contact_id) m.contacts = (await db.from('contacts').select('full_name').eq('id', m.contact_id).maybeSingle()).data;
      delete typingNow[m.author_id]; el.querySelector('#typing').textContent = '';
      msgs.push(m); drawLog();
      log.scrollTop = log.scrollHeight;
      if (m.author_id !== me) markRead();
      drawLists();
    } else if (m.author_id !== me) {
      if (!channels.find((c) => c.id === m.channel_id)) {
        const { data } = await db.from('chat_channels').select('id, name, kind, dm_key').eq('id', m.channel_id).maybeSingle();
        if (data) channels.push(data);
      }
      unread[m.channel_id] = (unread[m.channel_id] || 0) + 1; drawLists();
    }
  }).subscribe();

  drawLists(); drawLink();
  if (current) open(current);
  if (linked) toast(`New messages will be linked to ${linked.full_name}`);
}
