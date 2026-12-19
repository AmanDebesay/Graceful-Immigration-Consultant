// "Case notes" in the left column of the client page: type what has been done on the case and keep a dated list of it.
// The notes are the file's ordinary notes (the same ones shown in Activity and What we know), newest first.
import { db, state, can, esc, icon, staffName, fmtDateTime, modal, confirmBox, toast, callFn } from './core.js';

const CSS = `
.cn{border-radius:22px;border:1px solid rgba(201,162,74,.45);background:radial-gradient(120% 90% at 0 0,#fffdf7 0,#fbf6ea 100%);
  box-shadow:0 1px 0 #fff inset,0 10px 24px -12px rgba(16,42,84,.35),0 2px 6px rgba(16,42,84,.08);overflow:hidden}
.cn-h{display:flex;align-items:center;gap:10px;padding:12px 16px;background:linear-gradient(135deg,#17386b,#24508F);box-shadow:inset 0 -2px 0 #C9A24A}
.cn-h .ic{width:30px;height:30px;border-radius:9px;display:grid;place-items:center;background:linear-gradient(135deg,#e7c873,#C9A24A);color:#17386b}
.cn-h .ic svg{width:16px;height:16px}
.cn-h h3{margin:0;color:#fff;font-family:'Playfair Display',Georgia,serif;font-size:18px;flex:1}
.cn-h small{color:#e7c873;font-weight:600;font-size:12px}
.cn-b{padding:14px}
.cn-new textarea{width:100%;min-height:78px;resize:vertical;border:2px solid #24508F;border-radius:12px;padding:10px 12px;font:inherit;font-size:14px;background:#fff;box-sizing:border-box}
.cn-new textarea:focus{outline:none;border-color:#C9A24A;box-shadow:0 0 0 3px rgba(201,162,74,.25)}
.cn-row{display:flex;align-items:center;gap:8px;margin-top:8px}
.cn-row label{display:flex;align-items:center;gap:5px;font-size:12.5px;color:#475467;flex:1}
.cn-row .btn{padding:7px 14px}
.cn-list{margin-top:14px;display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
.cn-i{position:relative;min-width:0;background:#fff;border:2px solid #24508F;border-radius:14px;padding:10px 12px 10px 14px;box-shadow:0 4px 10px -6px rgba(16,42,84,.3)}
.cn-i.pin{border-color:#C9A24A;background:#fffaf0}
.cn-m{display:flex;align-items:center;gap:6px;font-size:11.5px;color:#667085;margin-bottom:4px}
.cn-m>svg{width:13px;height:13px;flex:none;color:#C9A24A}
.cn-m b{color:#17386b;white-space:nowrap}
.cn-m span[title]{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.cn-m .sp{flex:1}
.cn-m button{border:0;background:none;padding:2px;cursor:pointer;color:#98a2b3;border-radius:6px}
.cn-m button:hover{color:#17386b;background:#eef2f8}
.cn-m button svg{width:14px;height:14px}
.cn-t{font-size:13.5px;color:#1d2939;white-space:pre-wrap;word-break:break-word}
.cn-t.clip{display:-webkit-box;-webkit-line-clamp:5;-webkit-box-orient:vertical;overflow:hidden}
.cn-more{border:0;background:none;color:#24508F;font-weight:600;font-size:12.5px;padding:4px 0 0;cursor:pointer}
.cn-all{width:100%;margin-top:10px}
.cn-empty{font-size:13px;color:#667085;text-align:center;padding:8px 0 2px}
.cn-ai{border:1px solid rgba(231,200,115,.7);background:rgba(255,255,255,.1);color:#fff;border-radius:9px;padding:5px 10px;font:inherit;font-size:12px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:5px}
.cn-ai:hover{background:rgba(231,200,115,.25)}.cn-ai svg{width:14px;height:14px;color:#e7c873}
.cn-sum h4{margin:14px 0 6px;color:#17386b;font-size:14px}.cn-sum h4:first-child{margin-top:0}.cn-sum ul{margin:0;padding-left:20px}.cn-sum li{margin:3px 0}
`;

export async function caseNotes(box, c) {
  if (!box) return;
  if (!document.getElementById('cnCss')) document.head.insertAdjacentHTML('beforeend', `<style id="cnCss">${CSS}</style>`);
  const me = state.profile.id, owner = state.profile.role === 'owner', edit = can('crm.edit');
  let all = [], showAll = false;

  const load = async () => {
    const { data, error } = await db.from('notes').select('*').eq('contact_id', c.id).order('created_at', { ascending: false });
    if (error) { box.innerHTML = ''; return; }
    all = data || []; draw();
  };

  const item = (n) => {
    const mine = n.author_id === me || owner;
    return `<div class="cn-i${n.pinned ? ' pin' : ''}" data-id="${n.id}">
      <div class="cn-m">${n.pinned ? icon('pin') : ''}<b>${esc(staffName(n.author_id) || 'Someone')}</b><span title="${esc(fmtDateTime(n.created_at))}">· ${esc(fmtDateTime(n.created_at))}</span><span class="sp"></span>
        ${mine ? `<button data-pin title="${n.pinned ? 'Unpin' : 'Pin to the top'}">${icon('pin')}</button><button data-ed title="Edit">${icon('edit')}</button><button data-del title="Delete">${icon('trash')}</button>` : ''}</div>
      <div class="cn-t clip">${esc(n.body)}</div><button class="cn-more" data-more hidden>Show more</button></div>`;
  };

  const draw = () => {
    const sorted = [...all.filter((n) => n.pinned), ...all.filter((n) => !n.pinned)];
    const list = showAll ? sorted : sorted.slice(0, 5);
    box.innerHTML = `<div class="cn"><div class="cn-h"><span class="ic">${icon('note')}</span><h3>Case notes</h3><small>${all.length ? `${all.length} note${all.length > 1 ? 's' : ''}` : ''}</small>${owner && all.length ? `<button class="cn-ai" id="cnAi" title="The AI reads this file's notes and history and writes a summary for you to check (owner only)">${icon('sparkle')} AI summary</button>` : ''}</div>
      <div class="cn-b">
        ${edit ? `<div class="cn-new"><textarea id="cnText" placeholder="What was done on the case? e.g. Called IRCC, sent the documents list, client to send passport copy…"></textarea>
          <div class="cn-row"><label><input type="checkbox" id="cnPin"> Pin to the top</label><button class="btn btn-primary btn-sm" id="cnAdd">${icon('plus')} Add note</button></div></div>` : ''}
        <div class="cn-list">${list.map(item).join('') || '<div class="cn-empty">No notes yet.</div>'}</div>
        ${sorted.length > 5 ? `<button class="btn btn-sm cn-all" id="cnAll">${showAll ? 'Show fewer' : `Show all ${sorted.length} notes`}</button>` : ''}
      </div></div>`;
    box.querySelectorAll('.cn-i').forEach((r) => {
      const t = r.querySelector('.cn-t'), b = r.querySelector('[data-more]');
      if (t.scrollHeight > t.clientHeight + 2) { b.hidden = false; b.onclick = () => { const c2 = t.classList.toggle('clip'); b.textContent = c2 ? 'Show more' : 'Show less'; }; }
      const n = all.find((x) => x.id === r.dataset.id);
      r.querySelector('[data-pin]')?.addEventListener('click', async () => {
        const { error } = await db.from('notes').update({ pinned: !n.pinned }).eq('id', n.id);
        if (error) return toast(error.message, 'err'); load();
      });
      r.querySelector('[data-ed]')?.addEventListener('click', () => editNote(n));
      r.querySelector('[data-del]')?.addEventListener('click', async () => {
        if (!(await confirmBox('Delete note', 'Delete this note? This can’t be undone.', 'Delete', true))) return;
        const { error } = await db.from('notes').delete().eq('id', n.id);
        if (error) return toast(error.message, 'err'); toast('Note deleted'); load();
      });
    });
    box.querySelector('#cnAll')?.addEventListener('click', () => { showAll = !showAll; draw(); });
    box.querySelector('#cnAi')?.addEventListener('click', summarize);
    const ta = box.querySelector('#cnText'), add = box.querySelector('#cnAdd');
    if (!ta) return;
    const save = async () => {
      const body = ta.value.trim(); if (!body) return ta.focus();
      add.disabled = true;
      const { error } = await db.from('notes').insert({ contact_id: c.id, author_id: me, body: body.slice(0, 20000), pinned: box.querySelector('#cnPin').checked });
      add.disabled = false;
      if (error) return toast(error.message, 'err');
      toast('Note added'); load();
    };
    add.onclick = save;
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); } });
  };

  // Owner only (the server refuses anyone else): the AI summarizes the file; nothing is saved unless the owner chooses to.
  const summarize = async () => {
    const b = box.querySelector('#cnAi');
    if (!(await confirmBox('AI summary of the notes', 'This client\u2019s notes, calls, emails, cases and deadlines are sent to the AI (Claude) to write a summary. Email addresses, phone and ID numbers are removed first. Nothing is saved unless you choose to keep it.', 'Summarize'))) return;
    b.disabled = true; b.innerHTML = `${icon('sparkle')} Reading the file…`;
    let r;
    try { r = await callFn('ai-intake', { mode: 'notes_summary', contact_id: c.id }); }
    catch (e) { toast(e.message || 'The AI could not summarize the notes.', 'err'); return draw(); }
    draw();
    const ul = (a) => (Array.isArray(a) && a.length ? `<ul>${a.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="dk-muted" style="margin:0">None.</p>');
    const parts = [['Where the file stands', null], ['What has been done', 'done'], ['Waiting on', 'waiting'], ['Suggested next steps', 'next_steps'], ['Dates that matter', 'dates'], ['Please check', 'check']];
    const txt = (a) => (Array.isArray(a) && a.length ? a.map((x) => `- ${x}`).join('\n') : '- None');
    const note = `AI summary (checked by ${staffName(me) || 'the RCIC'}, ${new Date().toLocaleDateString('en-CA')})\n\n${r.summary || ''}\n\n`
      + parts.slice(1).filter(([, k]) => k !== 'check' || (r.check || []).length).map(([h, k]) => `${h}:\n${txt(r[k])}`).join('\n\n');
    modal({ title: 'AI summary of the notes', wide: true, body: `<span data-noai></span><div class="alert info" style="margin-bottom:12px">Written by the AI from the notes and history. Check it before you rely on it or keep it.</div>
      <div class="cn-sum">${parts.map(([h, k]) => (k === 'check' && !(r.check || []).length) ? '' : `<h4>${h}</h4>${k ? ul(r[k]) : `<p style="margin:0">${esc(r.summary || '')}</p>`}`).join('')}</div>`,
      actions: [{ label: 'Close' }, { label: 'Copy', onClick: async () => { try { await navigator.clipboard.writeText(note); toast('Copied'); } catch { toast('Could not copy', 'err'); } return false; } },
        { label: 'Keep as pinned note', cls: 'btn-primary', onClick: async () => {
          const { error } = await db.from('notes').insert({ contact_id: c.id, author_id: me, body: note.slice(0, 20000), pinned: true });
          if (error) { toast(error.message, 'err'); return false; }
          toast('Summary saved as a pinned note'); load();
        } }] });
  };

  const editNote = (n) => {
    modal({ title: 'Edit note', body: `<div class="field"><label>Note</label><textarea class="input" id="enT" rows="8">${esc(n.body)}</textarea></div><span data-noai></span>`,
      actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async (m) => {
        const body = m.querySelector('#enT').value.trim(); if (!body) return false;
        const { error } = await db.from('notes').update({ body: body.slice(0, 20000) }).eq('id', n.id);
        if (error) { toast(error.message, 'err'); return false; }
        toast('Note saved'); load();
      } }] });
  };

  await load();
}
