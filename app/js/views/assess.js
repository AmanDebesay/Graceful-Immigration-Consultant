// Assess case (owner only): an internal chat with the AI about which direction a client's case should take.
// The AI reads the client's file on the server (profile, intake, assessments, cases, notes, history, documents list) and can
// check current rules on canada.ca. Conversations are kept per client and only the owner can see them. Answers can be
// saved to the file notes, and the direction chosen can be recorded.
import { db, state, esc, icon, fmtDate, toast, fail, modal, confirmBox, callFn, FN_URL, SUPABASE_KEY } from '../core.js';
import { md } from './assistant.js';

const MARK = '⁣';   // the server sends this when the AI starts checking an official website
const STARTERS = [
  ['Full assessment: which direction?', 'Assess this case. Which realistic options does the client have, ranked? For each: the eligibility test and whether the facts meet it, the main risks and time limits. Then tell me which direction you recommend and the next steps.'],
  ['Compare the options', 'Compare the two or three best options for this client side by side: eligibility, chances, cost and time, risks, and what happens if it is refused.'],
  ['Refusal risks', 'What are the main refusal risks in this case and how can we address each one (evidence, explanations, letters)?'],
  ['What is missing?', 'What information and documents are still missing to decide the direction, and what questions should I ask the client at the next meeting?'],
  ['After a refusal', 'Given the refusal, compare reconsideration, judicial review, an appeal (if available) and a new application: time limits, chances and what each would need.'],
  ['Urgent dates', 'Are there any urgent dates or status problems in this file (status expiry, maintained status, appeal or JR windows, hearings, IRCC letters)?'],
];
const CSS = `<style>
.as{display:grid;grid-template-columns:220px 1fr;gap:14px;align-items:start}@media(max-width:900px){.as{grid-template-columns:1fr}}
.as-list{border:1px solid var(--line,#E4E7EC);border-radius:12px;background:#fff;padding:8px}
.as-list button.as-it{display:block;width:100%;text-align:left;border:0;background:none;padding:8px 10px;border-radius:8px;cursor:pointer;font:inherit}
.as-list button.as-it:hover{background:#F7F3EA}.as-list button.as-it.on{background:#0B2A5C;color:#fff}.as-list button.as-it small{display:block;opacity:.7;font-size:11px}
.as-main{border:1px solid var(--line,#E4E7EC);border-radius:12px;background:#fff;display:flex;flex-direction:column;min-height:520px}
.as-top{display:flex;gap:8px;align-items:center;padding:10px 14px;border-bottom:1px solid #EEF0F3;flex-wrap:wrap}.as-top b{font-size:15px}
.as-priv{font-size:12px;color:#667085;display:flex;gap:4px;align-items:center}.as-priv svg{width:13px;height:13px}
.as-msgs{flex:1;overflow:auto;padding:14px;max-height:62vh;display:flex;flex-direction:column;gap:12px}
.as-m{max-width:92%;border-radius:12px;padding:10px 14px;line-height:1.5;font-size:14px}.as-m p{margin:0 0 8px}.as-m p:last-child{margin:0}
.as-m h4{margin:10px 0 4px;font-size:14px;color:#0B2A5C}.as-m ul,.as-m ol{margin:4px 0 8px;padding-left:20px}
.as-u{align-self:flex-end;background:#0B2A5C;color:#fff;white-space:pre-wrap}.as-a{align-self:flex-start;background:#FBF8F1;border:1px solid #EFE6D2}
.as-files{font-size:12px;opacity:.85;margin-top:6px}.as-acts{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap}
.as-acts button{border:1px solid #E4DAC6;background:#fff;border-radius:999px;padding:2px 10px;font-size:12px;cursor:pointer}
.as-wait{color:#667085;font-style:italic;display:flex;gap:8px;align-items:center}
.as-start{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:8px}
.as-start button{text-align:left;border:1px solid #E4DAC6;background:#FFFCF4;border-radius:10px;padding:10px;cursor:pointer;font:inherit;font-weight:600;color:#0B2A5C}
.as-in{border-top:1px solid #EEF0F3;padding:10px 14px;display:flex;flex-direction:column;gap:8px}
.as-in textarea{width:100%;min-height:70px;resize:vertical}.as-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.as-chip{background:#EEF2F8;border-radius:999px;padding:2px 8px;font-size:12px;display:inline-flex;gap:4px;align-items:center}.as-chip button{border:0;background:none;cursor:pointer;padding:0}
.as-main.as-drop{outline:3px dashed #C9A24A;outline-offset:-6px;background:#FFFCF4}
.as-lh{font-size:11px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#98A2B3;margin:12px 8px 4px;display:flex;gap:4px;align-items:center}.as-lh svg{width:12px;height:12px}
.sm-ai{background:#FBF8F1;border:1px solid #EFE6D2;border-radius:10px;padding:10px;margin-top:10px}.sm-ai .as-start button{font-weight:600;padding:6px 10px;font-size:13px}
.sm-tp{border:1px solid #E4DAC6;border-top:3px solid #C9A24A;border-radius:10px;padding:10px 12px;margin-bottom:12px;background:#fff}
.sm-grid{display:grid;grid-template-columns:1fr 1fr;gap:0 12px}.sm-grid .field{margin-bottom:8px}@media(max-width:700px){.sm-grid{grid-template-columns:1fr}}
.sm-note{background:#FFFAEB;border:1px solid #FEDF89;border-radius:8px;padding:8px 10px;font-size:13px;margin-bottom:10px;white-space:pre-wrap}
.as-quick{display:flex;gap:6px;flex-wrap:wrap}.as-quick button{border:1px solid #E4DAC6;background:#FFFCF4;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:600;color:#0B2A5C;cursor:pointer}
.as-quick button:disabled,.as-acts button:disabled{opacity:.5;cursor:default}
.as-fbar{margin:8px 14px 0;padding:6px 10px;border:1px dashed #D0D5DD;border-radius:10px;font-size:12px;display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.as-fbar .as-chip.off{text-decoration:line-through;opacity:.55}
.as-chip.up{background:#FFF6DB}.as-ul{font-size:11px;color:#667085}
.as-u .as-edit{display:block;margin-top:6px;background:none;border:0;color:#E9D8AE;font-size:12px;cursor:pointer;padding:0;text-align:right;width:100%}
.as-dec{margin:10px 14px 0;padding:10px 12px;border-radius:10px;background:#ECFDF3;border:1px solid #ABEFC6;font-size:14px}
</style>`;

export async function assessPanel(host, c) {
  if (state.profile?.role !== 'owner') { host.innerHTML = '<div class="empty">Only the owner can use Assess case.</div>'; return; }
  let list = [], sums = [], cur = null, files = [], busy = false;
  const load = async () => {
    const { data, error } = await db.from('case_assessments').select('*').eq('contact_id', c.id).order('updated_at', { ascending: false });
    if (error) throw error;
    list = data || [];
    const sm = await db.from('client_summaries').select('*').eq('contact_id', c.id).order('updated_at', { ascending: false });
    sums = sm.data || [];
  };
  try { await load(); } catch (e) { host.innerHTML = `<div class="empty">Could not load the assessments: ${esc(e.message)}</div>`; return; }
  // its own box: the tab area is shared with the other tabs, so the handlers must not sit on it
  host.innerHTML = ''; const body = document.createElement('div'); host.appendChild(body);
  cur = list[0] || null;

  const first = (c.full_name || 'the client').split(/\s+/)[0];
  const msgHtml = (m, i) => m.role === 'user'
    ? `<div class="as-m as-u">${esc(m.content)}${m.files?.length ? `<div class="as-files">${icon('file')} ${m.files.map((f) => esc(typeof f === 'string' ? f : f.name)).join(', ')}</div>` : ''}${i === lastUser() && !busy ? `<button class="as-edit" data-edit="${i}">${icon('edit')} Edit and send again</button>` : ''}</div>`
    : `<div class="as-m as-a">${md(m.content)}<div class="as-acts"><button data-copy="${i}">${icon('clipboard')} Copy</button><button data-note="${i}">${icon('note')} Save as file note</button><button data-dec="${i}">${icon('check')} Record as decision</button><button data-sum="${i}">${icon('mail')} Use for client summary</button><button data-save="${i}">${icon('folder')} Save to client files</button>${i === (cur?.messages || []).length - 1 && !busy ? `<button data-retry="${i}">${icon('history')} Answer again</button>` : ''}</div></div>`;
  const lastUser = () => { const ms = cur?.messages || []; for (let k = ms.length - 1; k >= 0; k--) if (ms[k].role === 'user') return k; return -1; };
  // every file the AI reads in this assessment (kept in storage, read again on each turn)
  const allFiles = () => (cur?.messages || []).flatMap((m, mi) => (m.files || []).filter((f) => typeof f === 'object' && f.path).map((f, fi) => ({ ...f, mi, fi })));
  const chips = () => files.map((f, i) => `<span class="as-chip ${f.path ? '' : 'up'}">${esc(f.name)}${f.path ? '' : ' <span class="as-ul">uploading…</span>'}<button data-rmf="${i}" title="Remove">${icon('x')}</button></span>`).join(' ');

  function draw() {
    const msgs = cur?.messages || [];
    const typed = body.querySelector('#asQ')?.value || '';
    const af = allFiles();
    body.innerHTML = `${CSS}<div class="as">
      <div class="as-list"><button class="btn btn-sm btn-primary" id="asNew" style="width:100%;margin-bottom:6px">${icon('plus')} New assessment</button>
        ${list.map((a) => `<button class="as-it ${cur?.id === a.id ? 'on' : ''}" data-id="${a.id}">${esc(a.title)}<small>${fmtDate(a.updated_at)} · ${((n) => `${n} question${n === 1 ? '' : 's'}`)((a.messages || []).filter((m) => m.role === 'user').length)}${a.decision ? ' · decided' : ''}</small></button>`).join('') || '<div class="dk-muted" style="font-size:13px;padding:6px">No assessments yet.</div>'}
        ${sums.length ? `<div class="as-lh">${icon('mail')} Summaries to the client</div>${sums.map((x) => `<button class="as-it" data-sid="${x.id}">${esc(x.subject || 'Summary')}<small>${x.status === 'sent' ? `Sent ${fmtDate(x.sent_at)}` : `Draft · ${fmtDate(x.updated_at)}`}</small></button>`).join('')}` : ''}</div>
      <div class="as-main">
        <div class="as-top"><b>${icon('sparkle')} Assess ${esc(first)}’s case</b>${cur ? `<button class="btn btn-ghost btn-sm" id="asRen" title="Rename">${icon('edit')}</button><button class="btn btn-ghost btn-sm" id="asDel" title="Delete this assessment">${icon('trash')}</button><button class="btn btn-sm" id="asSave" title="Save this assessment as a draft document in the client's files">${icon('folder')} Save to client files</button>` : ''}
          <div class="grow" style="flex:1"></div><span class="as-priv">${icon('lock')} Internal · only you · the AI reads this client’s file (no contact details or ID numbers)</span></div>
        ${cur?.decision ? `<div class="as-dec"><b>Decision:</b> ${esc(cur.decision)}</div>` : ''}
        ${af.length ? `<div class="as-fbar"><b>${icon('file')} The AI reads these files on every question:</b> ${af.map((f) => `<span class="as-chip ${f.off ? 'off' : ''}">${esc(f.name)}<button data-foff="${f.mi}:${f.fi}" title="${f.off ? 'Use it again' : 'Stop using this file'}">${icon(f.off ? 'plus' : 'x')}</button></span>`).join(' ')}</div>` : ''}
        <div class="as-msgs" id="asMsgs">${msgs.length ? msgs.map(msgHtml).join('') : `<div><p class="dk-muted" style="margin-top:0">Ask anything about this case. The AI has read what is in the dashboard for ${esc(first)}: the profile and What we know, intake and pathway assessments, cases, deadlines, agreements, notes, calls and emails, and the list of documents. You can attach letters or documents too. It checks current rules on canada.ca when it needs to.</p>
          <div class="as-start">${STARTERS.map(([t], i) => `<button data-st="${i}">${esc(t)}</button>`).join('')}</div></div>`}</div>
        <div class="as-in">
          <div class="as-quick">${STARTERS.map(([t], i) => `<button data-st="${i}" ${busy ? 'disabled' : ''} title="Sends this question, with anything you typed and attached">${esc(t)}</button>`).join('')}</div>
          <textarea class="input" id="asQ" placeholder="Ask about this case, add facts the file doesn't have, paste text or a screenshot (Ctrl+V), or drop files here… (Ctrl+Enter to send)"></textarea>
          <div class="as-row"><label class="btn btn-ghost btn-sm" style="cursor:pointer">${icon('upload')} Attach<input type="file" id="asF" multiple hidden accept=".pdf,.jpg,.jpeg,.png,.webp,.gif,.heic,.bmp,.tif,.tiff,.docx,.txt,.eml,.msg,.html,.xlsx,.xls,.csv"></label>
            <span id="asFl">${chips()}</span>
            <label class="check" style="margin:0;font-size:13px"><input type="checkbox" id="asWeb" checked><span>Check current rules online</span></label>
            <div style="flex:1"></div>
            <button class="btn btn-sm btn-gold" id="asSum" title="Draft the assessment summary letter to the client, then edit and send it">${icon('mail')} Draft summary to client</button>
            ${msgs.length ? `<button class="btn btn-sm" id="asMemo" title="A short decision memo from this conversation">${icon('note')} Write decision memo</button>` : ''}
            ${busy ? `<button class="btn btn-sm btn-danger" id="asStop">${icon('x')} Stop</button>` : `<button class="btn btn-primary btn-sm" id="asSend">${icon('send')} Send</button>`}</div>
        </div>
      </div></div>`;
    const box = body.querySelector('#asMsgs'); box.scrollTop = box.scrollHeight;
    const q = body.querySelector('#asQ'); q.value = typed;
  }

  async function persist() {
    const now = new Date().toISOString();
    if (cur.id) {
      const { error } = await db.from('case_assessments').update({ messages: cur.messages, title: cur.title, decision: cur.decision ?? null, updated_at: now }).eq('id', cur.id);
      if (error) throw error;
    } else {
      const { data, error } = await db.from('case_assessments').insert({ contact_id: c.id, title: cur.title, messages: cur.messages, created_by: state.profile.id }).select().single();
      if (error) throw error;
      Object.assign(cur, data); list.unshift(cur);
    }
    cur.updated_at = now;
  }

  let ctrl = null;
  /** Streams the AI's answer; Stop aborts it. */
  async function stream(payload, onText, signal) {
    const { data: { session } } = await db.auth.getSession();
    const res = await fetch(`${FN_URL}/ai-intake`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: `Bearer ${session?.access_token}` }, body: JSON.stringify(payload) });
    if (!res.ok || !res.body) { const t = await res.text(); let m = t; try { m = JSON.parse(t).error || t; } catch { /* text */ } throw new Error(m || 'The AI could not answer.'); }
    const rd = res.body.getReader(), dec = new TextDecoder(); let text = '';
    for (;;) { const { done, value } = await rd.read(); if (done) break; text += dec.decode(value, { stream: true }); onText(text); }
    return text;
  }

  async function send(text, { retry = false } = {}) {
    text = (text || '').trim();
    if (busy) return;
    if (files.some((f) => !f.path)) return toast('Wait a moment: a file is still uploading.', true);
    if (!retry && !text && !files.length) return toast('Type a question, or attach a file.', true);
    if (!text) text = 'Please read the attached file(s) and tell me what they mean for this case.';
    busy = true;
    if (!cur) cur = { title: text.replace(/\s+/g, ' ').slice(0, 60), messages: [] };
    const sent = files; files = [];
    if (!retry) cur.messages.push({ role: 'user', content: text, at: new Date().toISOString(), ...(sent.length ? { files: sent.map(({ name, path, mime, kind, size }) => ({ name, path, mime, kind, size })) } : {}) });
    const q = body.querySelector('#asQ'); if (q && !retry) q.value = '';
    const web = body.querySelector('#asWeb')?.checked !== false;
    draw();
    const box = body.querySelector('#asMsgs');
    const out = document.createElement('div'); out.className = 'as-m as-a';
    box.appendChild(out); box.scrollTop = box.scrollHeight;
    const t0 = Date.now(); let got = '', searching = false;
    const wait = () => `<div class="as-wait"><div class="spin" style="width:16px;height:16px"></div> ${searching ? 'Checking official sources (canada.ca)' : allFiles().some((f) => !f.off) ? `Reading ${esc(first)}’s file and the attached documents` : `Reading ${esc(first)}’s file and thinking`}… ${Math.round((Date.now() - t0) / 1000)}s</div>`;
    out.innerHTML = wait();
    const tick = setInterval(() => { if (!got) out.innerHTML = wait(); }, 1000);
    ctrl = new AbortController();
    let answer = '', stopped = false;
    try {
      answer = await stream({ mode: 'assess', contact_id: c.id, web, messages: cur.messages.map(({ role, content, files: fs }) => ({ role, content, ...(Array.isArray(fs) ? { files: fs.filter((f) => typeof f === 'object') } : {}) })) }, (t) => {
        searching = t.includes(MARK);
        got = t.split(MARK).join('').trim();
        out.innerHTML = got ? md(got) : wait();
        if (box.scrollHeight - box.scrollTop - box.clientHeight < 140) box.scrollTop = box.scrollHeight;
      }, ctrl.signal);
    } catch (e) {
      if (e.name === 'AbortError') { stopped = true; answer = got; }
      else {
        clearInterval(tick); ctrl = null;
        if (!retry) { const m = cur.messages.pop(); files = sent; busy = false; draw(); body.querySelector('#asQ').value = m.content; }
        else { busy = false; draw(); }
        return fail(e);
      }
    }
    clearInterval(tick); ctrl = null;
    answer = answer.split(MARK).join('').trim();
    if (stopped && !answer) {
      // stopped before any answer: put the question back to change it
      if (!retry) { const m = cur.messages.pop(); files = sent; busy = false; draw(); body.querySelector('#asQ').value = m.content; } else { busy = false; draw(); }
      return toast('Stopped');
    }
    if (!answer) { busy = false; if (!retry) { const m = cur.messages.pop(); files = sent; draw(); body.querySelector('#asQ').value = m.content; } else draw(); return fail(new Error('The AI gave no answer. Try again.')); }
    cur.messages.push({ role: 'assistant', content: stopped ? `${answer}\n\n_(Stopped)_` : answer, at: new Date().toISOString() });
    try { await persist(); } catch (e) { fail(e); }
    busy = false; draw();
  }

  /** The summary letter to the client: drafted by the AI from the whole file and this assessment, edited, redrafted, sent. */
  async function summary(row, fromAnswer) {
    let rec = row ? { ...row } : { subject: '', body: '', status: 'draft' };
    if (!row && fromAnswer) {
      // an answer that already holds a letter: take "Subject: …" and the letter from "Dear …" (or the whole answer)
      const plain = fromAnswer.replace(/\*\*/g, '').replace(/^#{1,4}\s*/gm, '');
      const sj = plain.match(/^\s*Subject:\s*(.+)$/mi);
      const at = plain.search(/^\s*(Dear|Hello|Hi)\b/mi);
      rec.subject = sj ? sj[1].trim() : '';
      rec.body = (at >= 0 ? plain.slice(at) : plain).trim();
    }
    const lang = (c.language || '').trim();
    // company letterhead: the practice's details and the client's file number
    const [{ data: org }, { data: cs }] = await Promise.all([db.from('org_settings').select('*').eq('id', 1).single(),
      db.from('cases').select('case_number').eq('contact_id', c.id).order('created_at', { ascending: false }).limit(1)]);
    const { summaryEmailHtml } = await import('../summary-template.js');
    const H0 = { title: 'Assessment summary', date: new Date().toLocaleDateString('en-CA'), to: c.full_name || '', re: rec.subject || '', file: cs?.[0]?.case_number || '', ...(rec.header || {}) };
    const CHIPS = [['Simpler English', 'Make it simpler and easier to read for someone whose first language is not English.'], ['Shorter', 'Make it shorter, keeping the recommendation, dates and next steps.'],
      ['More on next steps', 'Explain the next steps and the documents we need in more detail, as a clear list.'], ['Warmer', 'Make the tone warmer and more reassuring, without promising any outcome.'],
      ['Remove brackets', 'Remove every [bracketed] placeholder: fill it from the file or leave the sentence out, and tell me in the notes what you removed.']];
    let busyAi = false, notes = '';
    const sent = rec.status === 'sent';
    const { el: m, close } = modal({ title: sent ? 'Summary sent to the client' : 'Summary to the client', wide: true,
      body: `${sent ? `<div class="alert info">Sent ${fmtDate(rec.sent_at)}${rec.sent_to ? ` to ${esc(rec.sent_to)}` : ''}. You can copy it or send it again.</div>` : ''}
        <div class="sm-tp"><div class="as-row" style="margin-bottom:6px"><b>${icon('file')} Company letter template</b><span class="dk-muted" style="font-size:12px">The email goes out on the letterhead (logo, ${esc(org?.business_name || 'company name')}, these lines, and the practice’s details at the foot). Edit any line.</span><div style="flex:1"></div><button type="button" class="btn btn-sm" id="smPrev">${icon('eye')} Preview</button></div>
          <div class="sm-grid"><div class="field"><label>Title</label><input class="input" id="hT" value="${esc(H0.title)}"></div><div class="field"><label>Date</label><input class="input" type="date" id="hD" value="${esc(H0.date)}"></div>
            <div class="field"><label>To</label><input class="input" id="hTo" value="${esc(H0.to)}"></div><div class="field"><label>Our file no.</label><input class="input" id="hF" value="${esc(H0.file)}"></div>
            <div class="field" style="grid-column:1/-1"><label>Re</label><input class="input" id="hR" value="${esc(H0.re)}" placeholder="e.g. Refused Group of Five sponsorship: our assessment and next steps"></div></div></div>
        <div id="smNote"></div>
        <div class="field"><label>Email subject</label><input class="input" id="smS" value="${esc(rec.subject)}"></div>
        <div class="field"><label>Letter</label><textarea class="input" id="smB" rows="16" placeholder="Press “Draft with AI” and the AI writes the summary from ${esc(first)}’s file${cur ? ' and this assessment' : ''}.">${esc(rec.body)}</textarea></div>
        <div class="sm-ai"><div class="as-row" style="margin-bottom:8px"><b>${icon('sparkle')} AI</b><span class="dk-muted" style="font-size:12px">knows ${esc(first)}’s whole file${cur ? ` and the assessment “${esc(cur.title)}”${cur.decision ? ' and your decision' : ''}` : ''}</span><div style="flex:1"></div>
          <button class="btn btn-sm btn-primary" id="smDraft">${icon('sparkle')} ${rec.body ? 'Redraft from scratch' : 'Draft with AI'}</button></div>
          <div class="as-start" style="margin-bottom:8px">${CHIPS.map(([t], i) => `<button data-chip="${i}">${esc(t)}</button>`).join('')}${lang && !/^english$/i.test(lang) ? `<button data-tr>${icon('globe')} In ${esc(lang)}</button>` : ''}</div>
          <div class="as-row"><input class="input" id="smAsk" style="flex:1" placeholder="Or tell the AI what to change, e.g. “mention the 60-day court limit”, “address it to Berhane”"><button class="btn btn-sm" id="smGo">${icon('send')} Change</button></div></div>`,
      actions: [{ label: 'Close' }, { label: 'Copy', onClick: async (mm) => { await navigator.clipboard.writeText(`${mm.querySelector('#smS').value}\n\n${mm.querySelector('#smB').value}`).catch(() => {}); toast('Copied'); return false; } },
        { label: 'Save draft', onClick: async (mm) => { await keep(mm); toast('Draft saved'); return false; } },
        { label: 'Review and send to client', cls: 'btn-gold', onClick: async (mm) => {
          await keep(mm);
          const { composeEmail } = await import('../crm.js');
          const hdr = rec.header;
          composeEmail({ contact: c, subject: rec.subject, body: rec.body, html: (t) => summaryEmailHtml(org || {}, hdr, t), onSent: async (r) => {
            rec.status = 'sent'; rec.sent_at = new Date().toISOString(); rec.sent_to = r?.to || c.email || null;
            await db.from('client_summaries').update({ status: 'sent', sent_at: rec.sent_at, sent_to: rec.sent_to, subject: rec.subject, body: rec.body, updated_at: rec.sent_at }).eq('id', rec.id);
            if (cur?.id) await saveNote(`Assessment summary sent to the client (${fmtDate(new Date())}): ${rec.subject}`, false).catch(() => {});
            await load(); draw();
          } });
          close();
          return false;
        } }] });
    const $ = (q) => m.querySelector(q);
    const hdrOf = (mm) => ({ title: mm.querySelector('#hT').value.trim(), date: mm.querySelector('#hD').value, to: mm.querySelector('#hTo').value.trim(), re: mm.querySelector('#hR').value.trim(), file: mm.querySelector('#hF').value.trim() });
    $('#smPrev').onclick = () => modal({ title: 'Preview: how the client sees the email', wide: true,
      body: `<iframe id="pvF" style="width:100%;height:68vh;border:1px solid #E4E7EC;border-radius:8px;background:#fff"></iframe>`,
      onOpen: (pm) => { const d = pm.querySelector('#pvF').contentDocument; d.open(); d.write(`<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:20px;background:#fff">${summaryEmailHtml(org || {}, hdrOf(m), $('#smB').value)}<p style="font:12px Arial;color:#98A2B3;margin-top:18px">(Your email signature from My profile is added below when it is sent.)</p></body></html>`); d.close(); } });
    async function keep(mm) {
      rec.subject = mm.querySelector('#smS').value.trim(); rec.body = mm.querySelector('#smB').value.trim(); rec.header = hdrOf(mm);
      if (!rec.body) throw new Error('The letter is empty. Press “Draft with AI” or write it.');
      const now = new Date().toISOString();
      if (rec.id) {
        const { error } = await db.from('client_summaries').update({ subject: rec.subject, body: rec.body, header: rec.header, updated_at: now }).eq('id', rec.id);
        if (error) throw error;
      } else {
        const { data, error } = await db.from('client_summaries').insert({ contact_id: c.id, assessment_id: cur?.id || null, subject: rec.subject, body: rec.body, header: rec.header, created_by: state.profile.id }).select().single();
        if (error) throw error;
        rec = { ...rec, ...data };
      }
      await load(); draw();
    }
    async function ai(instruction, opts = {}) {
      if (busyAi) return;
      busyAi = true;
      const btns = m.querySelectorAll('.sm-ai button'); btns.forEach((b) => (b.disabled = true));
      const B = $('#smB'), old = B.value;
      B.value = ''; B.placeholder = 'The AI is writing… (about 20 to 60 seconds)';
      try {
        const r = await callFn('ai-intake', { mode: 'summary', contact_id: c.id, assessment_id: cur?.id || rec.assessment_id || null,
          draft: opts.fresh ? null : { subject: $('#smS').value, body: old }, instruction, language: opts.language || '' });
        if (r.subject) { const re = $('#hR'); if (!re.value.trim() || re.value.trim() === $('#smS').value.trim()) re.value = r.subject; $('#smS').value = r.subject; }
        B.value = r.body || old;
        notes = (r.notes || '').trim();
        $('#smNote').innerHTML = notes ? `<div class="sm-note"><b>Check before sending:</b> ${esc(notes)}</div>` : '';
        if (/\[[^\]]+\]/.test(B.value)) $('#smNote').insertAdjacentHTML('beforeend', '<div class="sm-note">The letter still has [brackets] to fill in.</div>');
      } catch (e) { B.value = old; fail(e); }
      finally { busyAi = false; btns.forEach((b) => (b.disabled = false)); B.placeholder = ''; }
    }
    $('#smDraft').onclick = () => ai('', { fresh: true });
    $('#smGo').onclick = () => { const q = $('#smAsk').value.trim(); if (!q) return; ai(q); $('#smAsk').value = ''; };
    $('#smAsk').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#smGo').click(); } };
    m.querySelectorAll('[data-chip]').forEach((b) => (b.onclick = () => ai(CHIPS[+b.dataset.chip][1])));
    m.querySelector('[data-tr]')?.addEventListener('click', () => ai(`Translate the whole letter into ${lang}.`, { language: lang }));
    if (!row && !fromAnswer) ai('', { fresh: true });
  }

  /** Saves the assessment (all of it, or one answer) as a draft PDF or Word document in the client's files (Documents). */
  function saveToFiles(only) {
    const msgs = cur?.messages || [];
    if (!msgs.some((m) => m.role === 'assistant')) return toast('Ask the AI first: there is nothing to save yet.', true);
    const day = new Date().toLocaleDateString('en-CA');
    const clean = (x) => x.replace(/[\\/:*?"<>|#%]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90);
    modal({ title: 'Save to client files', body: `<p class="dk-muted" style="margin-top:0">Saved in ${esc(first)}’s Documents (and OneDrive folder) as an internal draft. Staff who can see this client’s documents can open it.</p>
        <div class="field"><label>What to save</label>
          <label class="check"><input type="radio" name="wh" value="all" ${only === null ? 'checked' : ''}><span>The whole assessment: questions and answers${cur.decision ? ', and the decision' : ''}</span></label>
          ${only !== null ? '<label class="check"><input type="radio" name="wh" value="one" checked><span>Only this answer</span></label>' : ''}</div>
        <div class="field"><label>Format</label>
          <label class="check"><input type="radio" name="fm" value="pdf" checked><span>PDF</span></label>
          <label class="check"><input type="radio" name="fm" value="doc"><span>Word (you can edit it)</span></label></div>
        <div class="field"><label>File name</label><input class="input" id="fnm" value="${esc(clean(`Case assessment DRAFT - ${cur.title} - ${day}`))}"></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Save to files', cls: 'btn-primary', onClick: async (m) => {
        const all = m.querySelector('[name=wh]:checked').value === 'all', fmt = m.querySelector('[name=fm]:checked').value;
        const name = clean(m.querySelector('#fnm').value) || clean(`Case assessment DRAFT - ${day}`);
        const { data: org } = await db.from('org_settings').select('business_name, rcic_name').eq('id', 1).single();
        const items = all ? msgs : [msgs[only]];
        const css = 'font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#1C2333';
        const html = `<div class="gr" style="${css};width:720px;padding:0 48px;box-sizing:content-box">
          <table width="100%" style="border-collapse:collapse"><tr><td><img src="${location.origin}/public/img/logo-full.png" width="70" style="display:block"></td>
            <td style="text-align:right"><div style="font-family:Georgia,serif;font-size:17px;color:#0B2A5C;font-weight:bold">${esc(org?.business_name || '')}</div><div style="font-size:12px;color:#B42318;font-weight:bold;letter-spacing:1px">INTERNAL DRAFT · NOT FOR THE CLIENT</div></td></tr></table>
          <div style="border-top:2.5px solid #C9A24A;border-bottom:1px solid #0B2A5C;height:2px;margin:8px 0 14px"></div>
          <div style="font-family:Georgia,serif;font-size:20px;color:#0B2A5C;font-weight:bold">Case assessment</div>
          <table style="margin:6px 0 14px;font-size:12.5px"><tr><td style="color:#6B7385;padding-right:12px">Client</td><td><b>${esc(c.full_name || '')}</b></td></tr>
            <tr><td style="color:#6B7385;padding-right:12px">Topic</td><td><b>${esc(cur.title)}</b></td></tr>
            <tr><td style="color:#6B7385;padding-right:12px">Date</td><td><b>${fmtDate(new Date())}</b></td></tr>
            <tr><td style="color:#6B7385;padding-right:12px">Prepared by</td><td><b>${esc(org?.rcic_name || state.profile.full_name || '')}, with AI assistance</b></td></tr></table>
          ${cur.decision ? `<div style="background:#ECFDF3;border:1px solid #ABEFC6;border-radius:6px;padding:8px 10px;margin-bottom:14px"><b>Decision:</b> ${esc(cur.decision)}</div>` : ''}
          ${items.map((x) => x.role === 'user'
            ? `<div style="margin:14px 0 6px;padding:8px 10px;background:#EEF2F8;border-left:3px solid #0B2A5C"><b>Question:</b> ${esc(x.content).replace(/\n/g, '<br>')}${x.files?.length ? `<br><i style="color:#6B7385">Attached: ${x.files.map(esc).join(', ')}</i>` : ''}</div>`
            : `<div class="ans">${md(x.content)}</div>`).join('')}
          <p style="margin-top:20px;font-size:11px;color:#6B7385;border-top:1px solid #E3DCCD;padding-top:8px">Internal working draft prepared with AI assistance and reviewed by the RCIC. Verify current rules on canada.ca before relying on it. Not legal advice to the client until confirmed in writing.</p></div>`;
        const style = `<style>.ans h4{font-family:Georgia,serif;color:#0B2A5C;font-size:15px;margin:12px 0 4px}.ans p{margin:0 0 8px}.ans ul,.ans ol{margin:4px 0 8px;padding-left:20px}.md-t{border-collapse:collapse;width:100%;margin:6px 0 10px;font-size:12px}.md-t th,.md-t td{border:1px solid #D0D5DD;padding:5px 7px;vertical-align:top;text-align:left}.md-t th{background:#F2F4F7}</style>`;
        let file;
        if (fmt === 'pdf') {
          const { receiptPdf } = await import('../receipt-template.js');
          const pdf = await receiptPdf(style + html, { pad: 40, breaks: true });
          file = new File([pdf.blob], `${name}.pdf`, { type: 'application/pdf' });
        } else {
          const doc = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${esc(name)}</title>${style}</head><body>${html.replace('width:720px;padding:0 48px;box-sizing:content-box', '')}</body></html>`;
          file = new File(['\ufeff' + doc], `${name}.doc`, { type: 'application/msword' });
        }
        const { uploadFile } = await import('../files.js');
        await uploadFile(file, { contactId: c.id, category: 'documents', docType: 'Case assessment (draft)' });
        toast(`Saved to ${first}’s files: ${file.name}`);
      } }] });
  }

  async function saveNote(text, pinned) {
    const { error } = await db.from('notes').insert({ contact_id: c.id, author_id: state.profile.id, body: text.slice(0, 20000), pinned });
    if (error) throw error;
  }

  body.addEventListener('click', async (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if ((t.id === 'asNew' || t.dataset.id) && busy) return toast('Wait for the answer, or press Stop.', true);
    if (t.id === 'asNew') { cur = null; files = []; return draw(); }
    if (t.dataset.id) { cur = list.find((a) => a.id === t.dataset.id); files = []; return draw(); }
    if (t.dataset.st !== undefined) { const typed = body.querySelector('#asQ').value.trim(); return send(`${STARTERS[+t.dataset.st][1]}${typed ? `\n\n${typed}` : ''}`); }
    if (t.id === 'asStop') { ctrl?.abort(); return; }
    if (t.dataset.edit !== undefined) {
      // take the last question back into the box (with its files) and remove it and its answer
      const k = +t.dataset.edit, m = cur.messages[k];
      cur.messages.splice(k);
      files = (m.files || []).filter((f) => typeof f === 'object');
      draw(); body.querySelector('#asQ').value = m.content; body.querySelector('#asQ').focus();
      if (cur.id) persist().catch(fail);
      return;
    }
    if (t.dataset.retry !== undefined) { cur.messages.pop(); return send('', { retry: true }); }
    if (t.dataset.foff) {
      const [mi, fi] = t.dataset.foff.split(':').map(Number), f = cur.messages[mi].files[fi];
      f.off = !f.off; draw(); persist().catch(fail);
      return toast(f.off ? `The AI no longer reads ${f.name}` : `The AI reads ${f.name} again`);
    }
    if (t.id === 'asSend') return send(body.querySelector('#asQ').value);
    if (t.id === 'asSave') return saveToFiles(null);
    if (t.dataset.save !== undefined) return saveToFiles(+t.dataset.save);
    if (t.id === 'asSum') return summary(null);
    if (t.dataset.sid) return summary(sums.find((x) => x.id === t.dataset.sid));
    if (t.dataset.sum !== undefined) return summary(null, (cur?.messages || [])[+t.dataset.sum]?.content);
    if (t.id === 'asMemo') return send('Write a short internal decision memo from this conversation for the client file: the client’s goal; the recommended direction and why; other options considered and why not; main risks and how we will address them; urgent dates; information and documents still needed; next steps. Plain text with short headings, no more than one page.');
    if (t.dataset.rmf !== undefined) { const [f] = files.splice(+t.dataset.rmf, 1); if (f?.path) db.storage.from('assessments').remove([f.path]).catch(() => {}); body.querySelector('#asFl').innerHTML = chips(); return; }
    const msgs = cur?.messages || [];
    if (t.dataset.copy !== undefined) { await navigator.clipboard.writeText(msgs[+t.dataset.copy].content).catch(() => {}); return toast('Copied'); }
    if (t.dataset.note !== undefined) {
      const text = msgs[+t.dataset.note].content;
      return modal({ title: 'Save as file note', body: `<p class="dk-muted" style="margin-top:0">The note is added to ${esc(first)}’s file, where staff who can see the file can read it. Edit it first if you like.</p>
          <textarea class="input" id="nt" rows="14">${esc(`Case assessment (${fmtDate(new Date())}):\n\n${text}`)}</textarea><label class="check"><input type="checkbox" id="np"><span>Pin it to the top of the notes</span></label>`, wide: true,
        actions: [{ label: 'Cancel' }, { label: 'Save note', cls: 'btn-primary', onClick: async (m) => { await saveNote(m.querySelector('#nt').value.trim(), m.querySelector('#np').checked); toast('Saved to the file notes'); } }] });
    }
    if (t.dataset.dec !== undefined) {
      const text = msgs[+t.dataset.dec].content;
      const guess = (text.match(/recommend[^\n]*\n?([^\n]{10,300})/i)?.[0] || text.split('\n').find((l) => l.trim().length > 20) || '').replace(/[#*]/g, '').trim().slice(0, 300);
      return modal({ title: 'Record the decision', body: `<div class="field"><label>Direction chosen</label><textarea class="input" id="dc" rows="3" placeholder="e.g. Apply for a spousal open work permit now, then inland spousal sponsorship">${esc(cur.decision || guess)}</textarea></div>
          <label class="check"><input type="checkbox" id="dn" checked><span>Also add it to the file notes (pinned)</span></label>`,
        actions: [{ label: 'Cancel' }, { label: 'Save decision', cls: 'btn-primary', onClick: async (m) => {
          const d = m.querySelector('#dc').value.trim(); if (!d) throw new Error('Write the direction chosen.');
          cur.decision = d; await persist();
          if (m.querySelector('#dn').checked) await saveNote(`Case direction decided (${fmtDate(new Date())}): ${d}`, true);
          toast('Decision recorded'); draw();
        } }] });
    }
    if (t.id === 'asRen') {
      return modal({ title: 'Rename', body: `<input class="input" id="rn" value="${esc(cur.title)}" maxlength="200">`,
        actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async (m) => { cur.title = m.querySelector('#rn').value.trim() || cur.title; await persist(); draw(); } }] });
    }
    if (t.id === 'asDel') {
      if (!(await confirmBox('Delete this assessment?', 'The conversation is deleted for good. Notes you saved to the file stay.', 'Delete', true))) return;
      const { error } = await db.from('case_assessments').delete().eq('id', cur.id);
      if (error) return fail(error);
      const paths = allFiles().map((f) => f.path);
      if (paths.length) db.storage.from('assessments').remove(paths).catch(() => {});
      list = list.filter((a) => a.id !== cur.id); cur = list[0] || null; draw(); toast('Deleted');
    }
  });
  body.addEventListener('keydown', (e) => { if (e.target.id === 'asQ' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(e.target.value); } });
  // files from Attach, pasted (screenshots, copied pictures or files) or dropped on the chat
  async function addFiles(list) {
    const { prepare } = await import('./intake.js');
    let n = files.length;
    for (const f0 of [...list]) {
      if (files.length >= 10) { toast('At most 10 files at a time', true); break; }
      // pasted pictures arrive as "image.png": give them a clear name
      const f = /^image\.(png|jpe?g|gif|webp)$/i.test(f0.name || '') || !f0.name ? new File([f0], `Pasted picture ${++n}.${(f0.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: f0.type }) : f0;
      const ref = { name: f.name };
      files.push(ref); refreshChips();
      try {
        const pf = await prepare(f);
        const kind = typeof pf.text === 'string' ? 'text' : pf.mime === 'application/pdf' ? 'pdf' : 'image';
        const blob = kind === 'text' ? new Blob([pf.text], { type: 'text/plain' }) : new Blob([Uint8Array.from(atob(pf.data), (ch) => ch.charCodeAt(0))], { type: pf.mime });
        const path = `${c.id}/${crypto.randomUUID()}-${f.name.replace(/[^\w.-]+/g, '_').slice(-80)}${kind === 'text' && !/\.txt$/i.test(f.name) ? '.txt' : ''}`;
        const { error } = await db.storage.from('assessments').upload(path, blob, { contentType: blob.type });
        if (error) throw error;
        Object.assign(ref, { path, mime: blob.type, kind, size: blob.size });
      } catch (err) { files = files.filter((x) => x !== ref); fail(err); }
      refreshChips();
    }
  }
  function refreshChips() { const fl = body.querySelector('#asFl'); if (fl) fl.innerHTML = chips(); }
  body.addEventListener('change', async (e) => {
    if (e.target.id !== 'asF') return;
    await addFiles(e.target.files);
    e.target.value = '';
  });
  body.addEventListener('paste', (e) => {
    const fs = [...(e.clipboardData?.files || [])];
    if (!fs.length) return;   // plain text pastes into the box as usual
    e.preventDefault();
    addFiles(fs);
    const text = e.clipboardData.getData('text/plain');
    const q = body.querySelector('#asQ');
    if (text && q && !/^\s*$/.test(text) && !fs.some((f) => f.name === text.trim())) q.setRangeText(text, q.selectionStart, q.selectionEnd, 'end');
  });
  body.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); body.querySelector('.as-main')?.classList.add('as-drop'); } });
  body.addEventListener('dragleave', (e) => { if (!body.contains(e.relatedTarget)) body.querySelector('.as-main')?.classList.remove('as-drop'); });
  body.addEventListener('drop', (e) => { if (!e.dataTransfer?.files?.length) return; e.preventDefault(); body.querySelector('.as-main')?.classList.remove('as-drop'); addFiles(e.dataTransfer.files); });
  draw();
}
