// Microsoft Teams chats inside the Hub: your own Teams chats (one-to-one and group), read and reply as you.
// Each staff member connects their own Microsoft account once. Messages stay in Microsoft 365; the Hub stores none.
// New messages appear within a few seconds while the page is open.
import { state, esc, icon, toast, fail, callFn, fmtDate, timeAgo } from '../core.js';

let timer = null;
const timeOf = (d) => new Date(d).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' });
const dayOf = (d) => { const x = new Date(d).toLocaleDateString('en-CA'), t = new Date().toLocaleDateString('en-CA'); return x === t ? 'Today' : fmtDate(d, { weekday: 'long', month: 'short', day: 'numeric' }); };
const linkify = (s) => esc(s).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>').replace(/\n/g, '<br>');
const initials = (n) => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

export async function render(el) {
  clearInterval(timer); timer = null;
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  if (params.get('connected')) toast('Microsoft Teams is connected');
  if (params.get('error')) fail(new Error(params.get('error')));
  if (params.get('connected') || params.get('error')) history.replaceState(null, '', '#/teams');

  let st;
  try { st = await callFn('teams', { action: 'status' }); } catch (e) { fail(e); return; }
  if (!st.connected) {
    el.innerHTML = `${CSS}<div class="card tm-connect"><div class="tm-logo">${icon('chat')}</div><h2>Your Microsoft Teams chats, here in the Hub</h2>
      <p>Read and answer your Teams chats without leaving the Hub. Connect your Microsoft account once: you sign in on Microsoft's own page with <b>${esc(state.profile.email)}</b>, and the Hub never sees your password.</p>
      <ul><li>You see only <b>your own</b> chats; others see only theirs.</li><li>Messages stay in Microsoft 365. The Hub does not keep a copy.</li><li>You can disconnect at any time.</li></ul>
      <button class="btn btn-gold" id="tmGo" ${st.configured ? '' : 'disabled'}>${icon('chat')} Connect Microsoft Teams</button>
      ${st.configured ? '' : '<p class="tm-warn">Microsoft 365 is not connected to the Hub yet.</p>'}
      <p class="dk-muted tm-small">If Microsoft says the app needs approval, the administrator must first grant the "Chat.ReadWrite" permission (see How it works).</p>
      <p class="dk-muted tm-small"><a href="#/chat">Go to the Hub's own Team Chat</a></p></div>`;
    el.querySelector('#tmGo').onclick = async (e) => {
      e.currentTarget.disabled = true;
      try { location.href = (await callFn('teams', { action: 'connect' })).url; } catch (er) { fail(er); e.currentTarget.disabled = false; }
    };
    return;
  }

  let chats = [], current = params.get('c') || null, msgs = [], q = '';
  el.innerHTML = `${CSS}<div class="chat-wrap dk-card">
    <aside class="chat-side"><div class="tm-me">${icon('chat')}<span>Teams · ${esc(st.email || '')}</span><button class="dk-link" id="tmOff" title="Disconnect">${icon('x')}</button></div>
      <div style="padding:0 8px 8px"><input class="input" id="tmQ" placeholder="Find a chat…"></div><div id="tmList"><p class="dk-muted" style="padding:8px 12px">Loading your chats…</p></div></aside>
    <section class="chat-main"><header class="chat-head" id="tmHead"></header><div class="chat-log" id="tmLog"></div>
      <form class="chat-form" id="tmF"><div class="chat-input"><textarea class="input" id="tmMsg" rows="1" placeholder="Write a message…" maxlength="4000" disabled></textarea>
        <button class="btn btn-gold" type="submit" id="tmSend" title="Send" disabled>${icon('send')}</button></div>
        <small class="dk-muted">Enter to send · Shift+Enter for a new line · Sent in Microsoft Teams as you</small></form></section></div>`;
  const $ = (s) => el.querySelector(s);
  const nameOf = (c) => c.topic || c.members.map((m) => m.name).filter(Boolean).join(', ') || 'Chat';

  const drawList = () => {
    const list = chats.filter((c) => !q || nameOf(c).toLowerCase().includes(q));
    $('#tmList').innerHTML = list.map((c) => `<button class="chat-item ${c.id === current ? 'on' : ''}" data-c="${esc(c.id)}"><span class="tm-av">${c.type === 'oneOnOne' ? esc(initials(nameOf(c))) : icon('users')}</span>
      <span class="dm-t"><span>${esc(nameOf(c))}</span><small>${c.last ? `${c.last.mine ? 'You' : esc(String(c.last.from).split(' ')[0])}: ${esc(c.last.text)} · ${esc(timeAgo(c.last.at))}` : ''}</small></span></button>`).join('')
      || '<p class="dk-muted" style="padding:8px 12px">No chats.</p>';
    el.querySelectorAll('[data-c]').forEach((b) => (b.onclick = () => { current = b.dataset.c; history.replaceState(null, '', `#/teams?c=${encodeURIComponent(current)}`); msgs = []; drawList(); openChat(); }));
  };
  const drawHead = () => {
    const c = chats.find((x) => x.id === current);
    $('#tmHead').innerHTML = c ? `<div class="grow"><b>${esc(nameOf(c))}</b><small class="dk-muted" style="display:block">${c.type === 'oneOnOne' ? 'Chat' : `${c.members.length + 1} people`}</small></div>
      ${c.web ? `<a class="btn btn-sm" target="_blank" rel="noopener" href="${esc(c.web)}">${icon('chat')} Open in Teams</a>` : ''}` : '<div class="grow dk-muted">Choose a chat</div>';
  };
  const drawLog = (stick) => {
    const log = $('#tmLog'), atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    log.innerHTML = msgs.map((m, i) => {
      const p = msgs[i - 1], day = !p || dayOf(p.at) !== dayOf(m.at) ? `<div class="chat-day"><span>${dayOf(m.at)}</span></div>` : '';
      const grouped = p && p.from === m.from && new Date(m.at) - new Date(p.at) < 5 * 60000 && !day;
      return `${day}<div class="chat-msg ${grouped ? 'grouped' : ''}">${grouped ? '<span class="chat-gap"></span>' : `<span class="tm-av ${m.mine ? 'me' : ''}">${esc(initials(m.mine ? 'You' : m.from))}</span>`}
        <div class="chat-body">${grouped ? '' : `<div class="chat-meta"><b>${m.mine ? 'You' : esc(m.from)}</b><span>${timeOf(m.at)}</span></div>`}
          <div class="chat-text">${linkify(m.text)}${m.edited ? '<span class="chat-edited">(edited)</span>' : ''}</div>
          ${m.files.map((f) => `<a class="chip" target="_blank" rel="noopener" href="${esc(f.url)}">${icon('file')} ${esc(f.name)}</a>`).join('')}</div></div>`;
    }).join('') || (current ? `<div class="ai-empty">${icon('chat')}<h3>No messages yet</h3></div>` : `<div class="ai-empty">${icon('chat')}<h3>Your Teams chats</h3><p>Choose a chat on the left.</p></div>`);
    if (stick || atEnd) log.scrollTop = log.scrollHeight;
  };
  const loadChats = async () => {
    try { chats = (await callFn('teams', { action: 'chats' })).chats || []; drawList(); drawHead(); }
    catch (e) { if (/not connected/i.test(e.message)) return render(el); fail(e); }
  };
  const loadMsgs = async (first) => {
    if (!current) return;
    const id = current;
    try {
      const r = await callFn('teams', { action: 'messages', chat_id: id });
      if (id !== current) return;
      const changed = JSON.stringify(r.messages.map((m) => [m.id, m.text])) !== JSON.stringify(msgs.map((m) => [m.id, m.text]));
      msgs = r.messages; if (changed || first) drawLog(first);
    } catch (e) { if (first) fail(e); }
  };
  const openChat = async () => {
    drawHead(); drawLog(true);
    $('#tmMsg').disabled = $('#tmSend').disabled = !current;
    await loadMsgs(true);
    $('#tmMsg').focus();
  };

  $('#tmQ').oninput = (e) => { q = e.target.value.trim().toLowerCase(); drawList(); };
  $('#tmOff').onclick = async () => { if (!confirm('Disconnect Microsoft Teams from the Hub? Your chats stay in Teams.')) return; await callFn('teams', { action: 'disconnect' }).catch(fail); render(el); };
  const msgBox = $('#tmMsg');
  msgBox.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#tmF').requestSubmit(); } };
  msgBox.oninput = () => { msgBox.style.height = 'auto'; msgBox.style.height = Math.min(160, msgBox.scrollHeight) + 'px'; };
  $('#tmF').onsubmit = async (e) => {
    e.preventDefault();
    const text = msgBox.value.trim(); if (!text || !current) return;
    $('#tmSend').disabled = true;
    try { await callFn('teams', { action: 'send', chat_id: current, text }); msgBox.value = ''; msgBox.style.height = 'auto'; await loadMsgs(true); loadChats(); }
    catch (er) { fail(er); } finally { $('#tmSend').disabled = false; msgBox.focus(); }
  };

  await loadChats();
  if (current) openChat(); else drawLog();
  // New messages: the open chat every 5 seconds, the chat list every 30 (only while this page is open and visible)
  let n = 0;
  timer = setInterval(() => {
    if (!document.body.contains(el) || !location.hash.startsWith('#/teams')) { clearInterval(timer); timer = null; return; }
    if (document.hidden) return;
    loadMsgs(false);
    if (++n % 6 === 0) loadChats();
  }, 5000);
}

const CSS = `<style>
.tm-connect{max-width:640px;margin:20px auto;padding:28px 32px}.tm-connect h2{margin:10px 0 8px}.tm-connect ul{margin:10px 0 18px;padding-left:20px}
.tm-logo{width:52px;height:52px;border-radius:14px;background:#EEF0FF;color:#4B53BC;display:grid;place-items:center}.tm-logo svg{width:26px;height:26px}
.tm-warn{color:#b45309}.tm-small{font-size:.85rem;margin:10px 0 0}
.tm-me{display:flex;align-items:center;gap:8px;margin:4px 8px 10px;padding:8px 10px;border:1px solid #DADCF5;border-radius:10px;background:#F6F7FF;color:#4B53BC;font:600 13px var(--sans)}
.tm-me span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tm-av{width:32px;height:32px;border-radius:50%;background:#E4E6FB;color:#4B53BC;display:inline-grid;place-items:center;font:700 12px var(--sans);flex:none}.tm-av svg{width:16px;height:16px}.tm-av.me{background:#FBEFD5;color:#9A6B00}
.chat-item .dm-t{display:flex;flex-direction:column;min-width:0;flex:1}.chat-item .dm-t small{font-size:11.5px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.chat-item.on .dm-t small{color:#C9D3E6}
.chat-head .grow{flex:1}.chat-edited{font-size:11px;color:var(--muted);margin-left:4px}
</style>`;
