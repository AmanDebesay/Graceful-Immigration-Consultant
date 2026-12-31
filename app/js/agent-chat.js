// The small chat window on a case. When a case needs attention it opens a short message by itself (no AI: worked out from the program
// check). The owner can answer, attach documents (saved on the case first) and talk with the agent; what it wants to change shows as a
// card to approve or reject. Other staff see the same message without the AI chat (client content goes to the AI for the owner only).
import { db, state, esc, icon, fmtDate, fmtDateTime, toast, fail, callFn, confirmBox, can } from './core.js';
import { md } from './views/assistant.js';

const CSS = `
.ac-fab{position:fixed;right:22px;bottom:22px;z-index:70;width:58px;height:58px;border-radius:50%;border:0;background:var(--navy);color:#fff;cursor:pointer;box-shadow:0 10px 28px rgba(7,27,58,.38);display:flex;align-items:center;justify-content:center}.ac-fab .svg{width:26px;height:26px}.ac-fab:hover{filter:brightness(1.15)}
.ac-fab b{position:absolute;top:-3px;right:-3px;min-width:22px;height:22px;border-radius:99px;background:#D92D20;color:#fff;font-size:12px;display:flex;align-items:center;justify-content:center;padding:0 5px;border:2px solid #fff}
.ac-pop{position:fixed;right:90px;bottom:28px;z-index:70;max-width:min(330px,calc(100vw - 120px));background:#fff;border:1px solid #E4DAC6;border-radius:16px 16px 4px 16px;box-shadow:0 14px 36px rgba(16,24,40,.24);padding:12px 14px;font-size:13.5px;color:#1C2333;cursor:pointer}.ac-pop b{color:var(--navy)}.ac-pop button{position:absolute;top:4px;right:4px;border:0;background:none;cursor:pointer;padding:4px;color:#667085}.ac-pop button .svg{width:14px;height:14px}
.ac{position:fixed;right:18px;bottom:18px;z-index:71;width:min(430px,calc(100vw - 24px));height:min(680px,calc(100vh - 90px));background:#fff;color:#1C2333;border-radius:18px;box-shadow:0 22px 60px rgba(7,27,58,.42);display:flex;flex-direction:column;overflow:hidden}
.ac-h{background:var(--navy);color:#fff;padding:12px 14px;display:flex;gap:10px;align-items:center}.ac-h b{display:block;font-size:15px}.ac-h small{opacity:.8;font-size:12px}.ac-h button{border:0;background:none;color:#fff;cursor:pointer;padding:6px;border-radius:8px}.ac-h button:hover{background:rgba(255,255,255,.14)}.ac-h .svg{width:18px;height:18px}
.ac-m{flex:1;overflow:auto;padding:14px;display:flex;flex-direction:column;gap:10px;background:#F7F8FA}
.ac-b{max-width:90%;border-radius:14px;padding:9px 13px;font-size:13.5px;line-height:1.5;overflow-wrap:anywhere}.ac-b p{margin:0 0 7px}.ac-b p:last-child{margin:0}.ac-b ul,.ac-b ol{margin:4px 0;padding-left:18px}.ac-a{align-self:flex-start;background:#fff;border:1px solid #E4E7EC;border-bottom-left-radius:4px}.ac-u{align-self:flex-end;background:var(--navy);color:#fff;border-bottom-right-radius:4px;white-space:pre-wrap}.ac-u small{display:block;opacity:.8;margin-top:4px}
.ac-f{display:flex;gap:8px;padding:6px 0;border-top:1px solid #F2F4F7}.ac-f:first-of-type{border:0}.ac-f i{width:9px;height:9px;border-radius:50%;background:#DC6803;flex:none;margin-top:6px}.ac-f.red i{background:#D92D20}.ac-f button{border:0;background:none;color:#1849A9;font:inherit;font-weight:600;cursor:pointer;padding:0;margin-left:auto;flex:none;align-self:flex-start}
.ac-p{align-self:stretch;background:#FFFCF4;border:1px solid #EBD39A;border-radius:14px;padding:11px 13px;font-size:13px}.ac-p>b{display:block;font-size:13.5px;color:var(--navy);margin-bottom:3px}.ac-p details{margin:7px 0}.ac-p summary{cursor:pointer;font-weight:600;color:#1849A9}.ac-p ul{margin:4px 0;padding-left:18px}.ac-p .row{gap:8px;margin-top:9px}
.ac-i{border-top:1px solid #E4E7EC;padding:10px 12px;display:flex;flex-direction:column;gap:8px}.ac-i textarea{resize:none;min-height:46px;max-height:140px}.ac-c{display:flex;gap:6px;flex-wrap:wrap}.ac-c span{background:#EFF8FF;color:#175CD3;border-radius:99px;padding:2px 9px;font-size:12px}.ac-c button{border:1px solid #E4DAC6;background:#FFFCF4;color:var(--navy);border-radius:99px;padding:4px 11px;font:inherit;font-size:12.5px;font-weight:600;cursor:pointer}
@media (max-width:600px){.ac{right:0;left:0;bottom:0;width:100%;height:88vh;border-radius:18px 18px 0 0}}
`;
const ASK = ['What needs attention now?', 'Is anything out of date?', 'What is missing before we file?'];
const VAL = { y: 'Yes', n: 'No', u: 'Not sure', h: 'Have it', x: 'Need it', a: 'Not needed' };

/** Puts the chat button on a case page. host is removed with the page. goTo(section) opens that part of the program check. */
export function mountChat(host, c, { goTo, changed }) {
  const owner = state.profile.role === 'owner'; let flags = [], msgs = [], props = {}, open = false, busy = false, files = [], loaded = false, shown = false;
  const box = document.createElement('div'); box.innerHTML = `<style>${CSS}</style><div id="acW"></div>`; host.appendChild(box); const w = box.querySelector('#acW');
  const KEY = `gi_ac_${c.id}`, reds = () => flags.filter((f) => f.level === 'red').length;
  const load = async () => {
    const { data, error } = await db.from('agent_chats').select('messages').eq('case_id', c.id).maybeSingle(); if (error) throw error; msgs = data?.messages || [];
    await loadProps(); loaded = true;
  };
  const loadProps = async () => { const ids = msgs.flatMap((m) => m.proposals || []); if (!ids.length) { props = {}; return; } const { data } = await db.from('agent_proposals').select('*').in('id', ids.slice(-60)); props = Object.fromEntries((data || []).map((p) => [p.id, p])); };
  const flagBox = () => `<div class="ac-b ac-a" style="max-width:100%">${flags.length ? `<b>${flags.length} thing${flags.length > 1 ? 's need' : ' needs'} attention on this case:</b>${flags.map((f, i) => `<div class="ac-f ${f.level}"><i></i><span>${esc(f.text)}</span><button data-go="${i}">Open</button></div>`).join('')}` : 'Nothing needs attention on this case right now.'}</div>`;
  const does = (p) => { const v = p.payload || {};
    if (p.kind === 'check_answer') return `Answer: <b>${esc(v.label || '')}</b> → <b>${VAL[v.value] || ''}</b>${v.note ? `<br>${esc(v.note)}` : ''}`;
    if (p.kind === 'program_update') return `${v.old ? `Now: ${esc(v.old)}<br>` : ''}${v.op === 'remove' ? '<b>Removed from the list</b>' : `New: <b>${esc(v.text)}</b>`}<br><small>Changes the program list for every case.</small>`;
    if (p.kind === 'note') return esc(v.body || '');
    return [v.title && `<b>${esc(v.title)}</b>`, v.date && fmtDate(v.date), v.status && `Status: ${esc(v.status)}`, v.next_action && `Next: ${esc(v.next_action)}`, v.submitted_on && `Submitted ${fmtDate(v.submitted_on)}`, v.decision_on && `Decision ${fmtDate(v.decision_on)}`, v.ircc_status && `IRCC: ${esc(v.ircc_status)}`, v.details && esc(v.details)].filter(Boolean).join('<br>'); };
  const card = (id) => { const p = props[id]; if (!p) return ''; const ev = p.evidence || [], st = { done: 'Approved and done', rejected: 'Rejected', failed: `Could not be done: ${p.error || ''}`, expired: 'No longer needed', approved: 'Being carried out' }[p.status];
    return `<div class="ac-p" data-p="${id}"><b>${esc(p.title)}</b>${esc(p.summary)}<div style="margin-top:6px;background:#fff;border-radius:8px;padding:7px 10px">${does(p)}</div>
      <details><summary>Why, and the evidence (${ev.length})</summary><p style="margin:6px 0">${esc(p.reasoning)}</p>${ev.length ? `<ul>${ev.map((e) => `<li><b>${esc(e.source)}${e.label ? `: ${esc(e.label)}` : ''}</b>${e.date ? ` (${esc(e.date)})` : ''}${e.unknown ? ' <span class="cv-chip hi">Not found: check this</span>' : ''} ${esc(e.detail)}${/^https:/.test(e.link || '') ? ` <a href="${esc(e.link)}" target="_blank" rel="noopener">Open</a>` : ''}</li>`).join('')}</ul>` : '<p>No evidence was given. Check it yourself first.</p>'}</details>
      ${(p.checks || []).length ? `<b style="font-size:12.5px">Check before approving</b><ul>${p.checks.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${p.status === 'pending' ? `<div class="row"><button class="btn btn-sm btn-gold" data-ok="${id}">${icon('check')} Approve</button><button class="btn btn-sm" data-no="${id}">Reject</button><a href="#/agent" style="margin-left:auto;font-size:12.5px">Change it first</a></div>` : `<div style="margin-top:8px"><span class="cv-chip ${p.status === 'done' ? 'ok' : p.status === 'failed' ? 'hi' : 'na'}">${esc(st)}</span></div>`}</div>`; };
  const draw = () => {
    if (!open) {
      w.innerHTML = `${shown || !reds() ? '' : `<div class="ac-pop" role="status"><button aria-label="Close">${icon('x')}</button><b>${flags.length} thing${flags.length > 1 ? 's need' : ' needs'} attention</b><br>${esc(flags[0].text.slice(0, 150))}${flags[0].text.length > 150 ? '…' : ''}</div>`}
        <button class="ac-fab" aria-label="${owner ? 'Open the case agent' : 'What needs attention'}">${icon(owner ? 'sparkle' : 'alert')}${flags.length ? `<b>${flags.length}</b>` : ''}</button>`;
      w.querySelector('.ac-fab').onclick = toggle; const pop = w.querySelector('.ac-pop');
      if (pop) { pop.onclick = toggle; pop.querySelector('button').onclick = (e) => { e.stopPropagation(); seen(); draw(); }; } return;
    }
    const typed = w.querySelector('textarea')?.value || '';
    w.innerHTML = `<div class="ac" role="dialog" aria-label="Case agent"><div class="ac-h">${icon(owner ? 'sparkle' : 'alert')}<div style="flex:1;min-width:0"><b>${owner ? 'Case agent' : 'Needs attention'}</b><small>${esc(c.case_number)} · ${esc(c.contacts?.full_name || '')}${owner ? ' · only you see this chat' : ''}</small></div>${owner && msgs.length ? `<button id="acD" title="Delete this chat" aria-label="Delete this chat">${icon('trash')}</button>` : ''}<button id="acX" aria-label="Close">${icon('x')}</button></div>
      <div class="ac-m">${flagBox()}${owner ? msgs.map((m) => `${m.role === 'user' ? `<div class="ac-b ac-u" title="${fmtDateTime(m.at)}">${esc(m.content)}${m.files?.length ? `<small>${m.files.map((f) => esc(f.name)).join(', ')}</small>` : ''}</div>` : `<div class="ac-b ac-a" title="${fmtDateTime(m.at)}">${md(m.content)}</div>`}${(m.proposals || []).map(card).join('')}`).join('') : ''}${busy ? `<div class="ac-b ac-a dk-muted">${esc(busy)}</div>` : ''}</div>
      ${owner ? `<div class="ac-i">${files.length ? `<div class="ac-c">${files.map((f, i) => `<span>${esc(f.name)} <a data-rm="${i}" style="cursor:pointer" title="Remove">×</a></span>`).join('')}</div>` : ''}${msgs.length || busy ? '' : `<div class="ac-c">${ASK.map((t) => `<button data-ask>${t}</button>`).join('')}</div>`}
        <textarea class="input" placeholder="Ask, correct it, or say what changed…" aria-label="Message"></textarea><div class="row" style="gap:8px">${can('documents.upload') ? `<label class="btn btn-sm" style="cursor:pointer" title="The files are saved in this case's documents, then read">${icon('upload')} Attach<input type="file" multiple hidden accept=".pdf,.jpg,.jpeg,.png,.webp"></label>` : ''}<small class="dk-muted" style="flex:1">Nothing changes until you approve it.</small><button class="btn btn-sm btn-primary" id="acS" ${busy ? 'disabled' : ''}>${icon('send')} Send</button></div></div>` : ''}</div>`;
    const m = w.querySelector('.ac-m'); if (msgs.length || busy) m.scrollTop = m.scrollHeight;
    w.querySelector('#acX').onclick = toggle; w.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => { goTo(flags[+b.dataset.go].go); toggle(); }));
    if (!owner) return;
    const t = w.querySelector('textarea'); t.value = typed; t.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(t.value); } };
    w.querySelector('#acS').onclick = () => send(t.value); w.querySelectorAll('[data-ask]').forEach((b) => (b.onclick = () => send(b.textContent)));
    const fi = w.querySelector('input[type=file]'); if (fi) fi.onchange = (e) => { files = [...files, ...e.target.files].slice(0, 8); draw(); };
    w.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => { files.splice(+b.dataset.rm, 1); draw(); }));
    w.querySelector('#acD')?.addEventListener('click', async () => { if (busy || !(await confirmBox('Delete this chat?', 'The messages on this case are deleted. Things you approved stay as they are.', 'Delete', true))) return; const { error } = await db.from('agent_chats').delete().eq('case_id', c.id); if (error) return fail(error); msgs = []; props = {}; draw(); });
    w.querySelectorAll('[data-ok]').forEach((b) => (b.onclick = () => decide(b.dataset.ok, true, b))); w.querySelectorAll('[data-no]').forEach((b) => (b.onclick = () => decide(b.dataset.no, false, b)));
  };
  const seen = () => { shown = true; try { sessionStorage.setItem(KEY, flags.map((f) => f.text).join('|').slice(0, 2000)); } catch { /* storage off */ } };
  const toggle = async () => { open = !open; seen(); draw(); if (open && owner) { if (!loaded) try { await load(); draw(); } catch (e) { fail(e); } w.querySelector('textarea')?.focus(); } };
  const decide = async (id, approve, b) => { b.closest('.row').querySelectorAll('button').forEach((y) => (y.disabled = true));
    try { await callFn('agent', { action: 'decide', id, approve }); toast(approve ? 'Approved and done' : 'Rejected'); } catch (e) { fail(e); }
    const kind = props[id]?.kind; await loadProps(); draw(); if (approve && props[id]?.status === 'done') changed(kind); };
  const send = async (text) => {
    text = String(text || '').trim(); if (busy) return; if (!text && !files.length) return; if (!text) text = 'Please read the attached document and tell me what it changes for this case.';
    const list = files, before = msgs, ids = [], names = []; w.querySelector('textarea').value = ''; files = []; busy = list.length ? 'Saving the files on the case…' : 'Reading the case…';
    msgs = [...msgs, { role: 'user', content: text, at: new Date().toISOString(), files: list.map((f) => ({ name: f.name })) }]; draw();
    try {
      const { uploadFile } = list.length ? await import('./files.js') : {};
      for (const f of list) { if (f.saved) { ids.push(f.saved); continue; } const d = await uploadFile(f, { contactId: c.contact_id, caseId: c.id, category: 'documents' }); f.saved = d.id; ids.push(d.id); names.push(d.name); }
      busy = 'Reading the case… this can take up to a minute.'; draw();
      const r = await callFn('agent', { action: 'chat', case_id: c.id, text, document_ids: ids }); msgs = r.messages; await loadProps(); loaded = true;
    } catch (e) { fail(e); msgs = before; files = list; busy = false; if (box.isConnected) { draw(); const t = w.querySelector('textarea'); if (t) t.value = text; } return; }
    busy = false; if (box.isConnected) draw(); if (names.length) changed('upload');
  };
  return { setFlags(f) { flags = f; let was = ''; try { was = sessionStorage.getItem(KEY) || ''; } catch { /* storage off */ } shown = was === f.map((y) => y.text).join('|').slice(0, 2000); if (!open) draw(); else if (!busy) draw(); } };
}
