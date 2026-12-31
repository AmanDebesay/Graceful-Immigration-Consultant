// One pathway assessment: the Pathway map tool in a frame, saving its answers to the client file as you work.
import { db, state, can, esc, icon, fmtDateTime, staffName, confirmBox, toast, fail, modal, callFn } from '../core.js';
import { PA_BADGE, draftSummary, canDeletePathway, deletePathway } from './pathways.js';
import * as aiLib from './assistant.js';

export async function render(el, [id], { setTitle }) {
  const [{ data: a, error }, { data: org }] = await Promise.all([
    db.from('pathway_assessments').select('*, contacts(id, full_name, date_of_birth, email), cases(id, case_number, title), agreements(id, number, type, status)').eq('id', id).single(),
    db.from('org_settings').select('*').eq('id', 1).single()]);
  if (error) { el.innerHTML = '<div class="alert err">Assessment not found.</div>'; return; }
  setTitle(`${a.number} · ${a.contacts?.full_name || ''}`);
  const final = a.status === 'final', editable = !final && can('pathway.edit');

  el.innerHTML = `<div class="toolbar"><a class="btn btn-sm" href="#/pathways">← Pathway assessments</a>${PA_BADGE(a.status)}
      <span id="saveState" style="color:var(--muted);font-size:13px">${final ? `Final · ${esc(staffName(a.finalized_by))} · ${fmtDateTime(a.finalized_at)}` : editable ? 'Saves automatically' : 'View only'}</span><div class="grow"></div>
      <a class="btn" href="#/contacts/${a.contact_id}">${icon('user')} ${esc(a.contacts?.full_name || '')}</a>
      ${a.cases ? `<a class="btn" href="#/cases/${a.cases.id}">${icon('folder')} ${esc(a.cases.case_number)}</a>` : ''}
      ${a.agreements ? `<a class="btn" href="#/agreements/${a.agreements.id}">${icon('file')} ${esc(a.agreements.number)}</a>` : ''}
      <button class="btn" id="print" title="The RCIC's working summary, with internal flags">${icon('file')} Internal summary</button>
      <button class="btn btn-gold" id="client">${icon('award')} Client summary</button>
      ${editable && can('pathway.finalize') ? `<button class="btn btn-primary" id="fin">${icon('check')} Mark final</button>` : ''}
      ${final && can('pathway.finalize') ? `<button class="btn" id="reopen">Reopen</button>` : ''}
      ${canDeletePathway(a) ? `<button class="btn btn-danger" id="del" aria-label="Delete assessment" title="Delete this assessment">${icon('trash')}</button>` : ''}</div>
    ${a.agreements?.status === 'signed' ? '' : `<div class="alert err">${a.agreements ? `Agreement ${esc(a.agreements.number)} is not signed yet.` : 'Not linked to a signed agreement.'} You can take the client's intake now; give advice only after the client signs the Initial Consultation Agreement.</div>`}
    ${editable && !can('pathway.finalize') ? '<div class="alert info">When you finish, ask the RCIC to review the assessment and mark it final.</div>' : ''}
    <div class="card" id="sumBox" style="margin-bottom:12px"><div class="card-b" style="padding:14px 18px">
      <div class="row" style="gap:10px;flex-wrap:wrap"><b style="font-family:var(--serif);font-size:17px;color:var(--navy)">${icon('award')} Recommended option</b>
        <span id="sumTop" class="dk-muted">Answer the questions below and the summary drafts itself.</span><div class="grow"></div>
        <button class="btn btn-sm" id="sumToggle" aria-expanded="false">Show summary</button>
        <button class="btn btn-sm" id="sumCopy">${icon('file')} Copy</button>
        <button class="btn btn-sm btn-gold" id="sumUse">Use in client summary</button></div>
      <div id="sumBody" hidden style="margin-top:12px;white-space:pre-wrap;line-height:1.55;font-size:14px;max-height:340px;overflow:auto;border-top:1px solid var(--line,#E4E7EC);padding-top:12px"></div>
      <small class="dk-muted" style="display:block;margin-top:8px">Drafted automatically from the results. Read it and edit it before giving it to the client.</small></div></div>
    <div class="card" id="fits" style="margin-bottom:12px"></div>
    <iframe id="pm" title="Pathway map" style="width:100%;height:calc(100vh - var(--tabh,0px) - 190px);min-height:620px;border:1px solid var(--line,#E4E7EC);border-radius:12px;background:#fff"></iframe>
    <p style="color:var(--muted);font-size:12px;margin-top:8px">Decision support for the RCIC, not legal advice. Confirm every authority, time limit and policy on the official source before advising or filing.</p>`;

  const frame = el.querySelector('#pm'), stateEl = el.querySelector('#saveState');
  let tool = null, saved = '', timer = null, saving = null;
  let cs = a.result?.client_summary || {}; // what goes on the client's copy (names, message, sections)
  const fileNo = a.cases?.case_number || a.number;
  const firstName = () => cs.first_name || (a.contacts?.full_name || '').trim().split(/\s+/)[0] || '';
  let draft = a.result?.auto_summary || '', sumT = null, drawFits = null;
  import('../program-assess.js').then((m) => { drawFits = m.assessmentFits(el.querySelector('#fits'), a); refreshSum(); }).catch(fail);
  const TIER = { rec: 'Highly recommended', poss: 'Possible' };
  function refreshSum() {
    if (!tool) return;
    const r = tool.getResult(), top = r.ranked.find((x) => x.tier === 'rec') || r.ranked.find((x) => x.tier === 'poss');
    draft = draftSummary(r, firstName(), tool.getFacts());
    drawFits?.(tool.getState().answers, r.ranked, r.flags).catch(fail);
    el.querySelector('#sumTop').innerHTML = !r.ranked.length ? 'Answer the questions below and the summary drafts itself.' : top ?`<b>${esc(top.name)}</b> · <span class="badge ${top.tier === 'rec' ? 'b-GREEN' : 'b-gold'}">${TIER[top.tier]}</span>` : 'No open option yet. Keep answering, or check the blocked routes.';
    el.querySelector('#sumBody').textContent = draft;
  }
  const sig = () => { const s = tool.getState(); return JSON.stringify([s.answers, s.checks, s.assessor]); };

  frame.onload = () => {
    tool = frame.contentWindow.PathwayMap;
    if (!tool) { stateEl.textContent = 'The assessment tool did not load. Refresh the page.'; return; }
    tool.setState({ tool: 'pathway-map', v: 1, ref: a.number + (a.cases ? ` · ${a.cases.case_number}` : ''),
      assessor: a.assessor || (editable ? state.profile.full_name : ''), answers: a.answers, checks: a.checks,
      client: { name: a.contacts?.full_name || '', dob: a.contacts?.date_of_birth || '', email: a.contacts?.email || '', file: fileNo } });
    saved = JSON.stringify([a.answers, a.checks, a.assessor || '']);
    refreshSum();
    if (editable && sig() !== saved) schedule();
  };
  frame.src = `tools/pathway-map.html?embed=1&theme=light&ca=${org?.client_account_open ? 1 : 0}${editable ? '' : '&ro=1'}`;

  async function save() {
    clearTimeout(timer); timer = null;
    if (!tool || !editable || sig() === saved) return;
    const s = tool.getState(), r = tool.getResult(), now = sig();
    const top = r.ranked.find((x) => x.tier !== 'block');
    stateEl.textContent = 'Saving…';
    const { error: e } = await db.from('pathway_assessments').update({ answers: s.answers, checks: s.checks, assessor: s.assessor || null,
      result: { ranked: r.ranked, flags: r.flags.map((f) => ({ sev: f.sev, title: f.t, why: f.why })), facts: tool.getFacts(), client_summary: cs, auto_summary: draft },
      top_route: top ? top.name : null, urgent_flags: r.flags.filter((f) => f.sev === 'urgent').length }).eq('id', id);
    if (e) { stateEl.textContent = 'Not saved'; return fail(e); }
    saved = now;
    stateEl.textContent = `Saved ${new Date().toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' })}`;
  }
  const flush = () => (saving = save().finally(() => (saving = null)));
  function schedule() { stateEl.textContent = 'Unsaved changes…'; clearTimeout(timer); timer = setTimeout(flush, 1200); }

  // The tool posts an update after every change; save shortly after the last one.
  const onMsg = (e) => {
    if (!el.isConnected) { window.removeEventListener('message', onMsg); window.removeEventListener('hashchange', onLeave); return; }
    if (e.source !== frame.contentWindow || e.origin !== location.origin || e.data?.type !== 'pathwaymap:update') return;
    clearTimeout(sumT); sumT = setTimeout(refreshSum, 300);
    if (editable && tool && sig() !== saved) schedule();
  };
  const onLeave = () => { if (timer) flush(); window.removeEventListener('message', onMsg); window.removeEventListener('hashchange', onLeave); };
  window.addEventListener('message', onMsg);
  window.addEventListener('hashchange', onLeave);
  window.addEventListener('beforeunload', () => { if (timer) flush(); }, { once: true });

  el.querySelector('#print').onclick = () => {
    if (!tool) return;
    frame.contentWindow.print(); // the tool prints its summary page
  };
  el.querySelector('#client').onclick = () => clientSummary().catch(fail);
  el.querySelector('#sumToggle').onclick = (e) => {
    const b = el.querySelector('#sumBody'); b.hidden = !b.hidden;
    e.currentTarget.textContent = b.hidden ? 'Show summary' : 'Hide summary'; e.currentTarget.setAttribute('aria-expanded', String(!b.hidden));
  };
  el.querySelector('#sumCopy').onclick = async () => { refreshSum(); try { await navigator.clipboard.writeText(draft); toast('Summary copied'); } catch { fail(new Error('Copy did not work. Select the text and copy it.')); } };
  el.querySelector('#sumUse').onclick = () => { refreshSum(); clientSummary(draft).catch(fail); };
  el.querySelector('#fin')?.addEventListener('click', async () => {
    if (!(await confirmBox('Mark final', 'Mark this assessment final? It becomes part of the client file and is locked. You can reopen it later if something changes.', 'Mark final'))) return;
    await (saving || flush());
    const { error: e } = await db.from('pathway_assessments').update({ status: 'final' }).eq('id', id);
    if (e) return fail(e);
    toast('Assessment marked final'); render(el, [id], { setTitle });
  });
  el.querySelector('#reopen')?.addEventListener('click', async () => {
    const { error: e } = await db.from('pathway_assessments').update({ status: 'draft' }).eq('id', id);
    if (e) return fail(e);
    toast('Assessment reopened'); render(el, [id], { setTitle });
  });
  // Client copy: company letterhead, the client's details from the file, the options in plain language, and an acknowledgement to sign.
  async function clientSummary(useDraft) {
    if (!tool) return;
    refreshSum();
    const note = useDraft || cs.note || draft;
    const name = (a.contacts?.full_name || '').trim().split(/\s+/);
    const first = cs.first_name ?? name.slice(0, -1).join(' ') ?? '', last = cs.last_name ?? (name.length > 1 ? name[name.length - 1] : '');
    const lock = !editable;
    modal({ title: `Client summary · ${a.number}`, wide: true,
      body: `<p class="dk-muted" style="margin-bottom:12px">On the company letterhead, like the agreements. Email it to the client as a PDF, or print it. Signature lines are optional.${lock ? ' This assessment is final, so changes here are used for this printout only.' : ''}</p>
        <div class="row-2"><div class="field"><label>First name</label><input class="input" id="sf" value="${esc(first || name[0] || '')}"></div><div class="field"><label>Last name</label><input class="input" id="sl" value="${esc(last)}"></div></div>
        <div class="row-2"><div class="field"><label>Date of birth</label><input class="input" type="date" id="sd" value="${esc(a.contacts?.date_of_birth || '')}" disabled title="From the client's file"></div>
          <div class="field"><label>Email</label><input class="input" id="se" value="${esc(a.contacts?.email || '')}" disabled title="From the client's file"></div></div>
        <div class="row-2"><div class="field"><label>File number</label><input class="input" value="${esc(fileNo)}" disabled></div><div class="field"><label>Agreement</label><input class="input" value="${esc(a.agreements?.number || 'Not linked')}" disabled></div></div>
        <small class="dk-muted" style="display:block;margin:-4px 0 12px">Date of birth and email come from the <a href="#/contacts/${a.contact_id}">client's file</a>. Edit them there if they are missing or wrong.</small>
        <div class="field"><div class="row" style="justify-content:space-between"><label>Message to the client <span class="dk-muted">(drafted from the results; edit freely)</span></label><button type="button" class="btn btn-sm" id="redraft">Redraft from results</button></div><textarea class="input" id="sn" rows="12" placeholder="e.g. Based on our consultation, I recommend we start with the spousal sponsorship. Please gather the documents listed under next steps and book a follow-up.">${esc(note)}</textarea></div>
        <label class="row" style="gap:8px;margin-bottom:6px"><input type="checkbox" id="sfa" ${cs.show_facts === false ? '' : 'checked'}> Include “What you told us” (the client's answers)</label>
        <label class="row" style="gap:8px;margin-bottom:6px"><input type="checkbox" id="sbl" ${cs.show_blocked === false ? '' : 'checked'}> Include options that are not available at this time</label>
        <label class="row" style="gap:8px"><input type="checkbox" id="ssg" ${cs.show_sign ? 'checked' : ''}> Include signature lines (client and RCIC)</label>
        <div id="sentNote"></div>`,
      onOpen: (m) => { sentNote(m).catch(() => {}); m.querySelector('#redraft').onclick = () => { m.querySelector('#sn').value = draftSummary(tool.getResult(), m.querySelector('#sf').value.trim() || firstName(), tool.getFacts()); }; },
      actions: [{ label: 'Cancel' },
        ...(can('pathway.finalize') ? [{ label: 'Email to client', cls: 'btn-primary', onClick: (m) => emailSummary(m) }] : []),
        { label: 'Preview & print', cls: 'btn-gold', onClick: async (m) => {
        const { next, html } = await build(m);
        const { printDoc } = await import('./agreement.js');
        printDoc(html, `${a.number} Pathway summary - ${[next.first_name, next.last_name].filter(Boolean).join(' ')}`, a.status === 'final' ? '' : 'DRAFT: mark the assessment final before giving this to the client.');
      } }] });
  }
  // Saves what is in the Client summary window and makes the letter.
  async function build(m, extra = {}) {
        const v = (q) => m.querySelector(q).value.trim();
        const next = { ...cs, first_name: v('#sf'), last_name: v('#sl'), note: v('#sn'), show_facts: m.querySelector('#sfa').checked, show_blocked: m.querySelector('#sbl').checked, show_sign: m.querySelector('#ssg').checked, ...extra };
        await saveCs(next);
        const r = tool.getResult(), order = { rec: 0, poss: 1, weak: 2, block: 3 };
        const shown = r.ranked.filter((x) => next.show_blocked || x.tier !== 'block').sort((x, y) => order[x.tier] - order[y.tier]);
        const refs = [...new Map(shown.filter((x) => x.tier !== 'block').flatMap((x) => x.refs).map((x) => [x.title, x])).values()].slice(0, 14);
        const dates = r.flags.filter((f) => f.sev !== 'note' && /day|deadline|appeal|Federal Court|removal|procedural fairness|status|RAD/i.test(f.t)).map((f) => ({ t: f.t, why: f.why }));
        const { pathwaySummary, defaults } = await import('../agreement-templates.js');
        const base = defaults('consultation', { settings: org || {} });
        const html = pathwaySummary({ ...base, number: a.number, assessment_date: (a.finalized_at || new Date().toISOString()).slice(0, 10), agreement_number: a.agreements?.number || '',
          file_number: fileNo, first_name: next.first_name, last_name: next.last_name, dob: a.contacts?.date_of_birth || '', email: a.contacts?.email || '',
          facts: tool.getFacts(), routes: shown, dates, note: next.note, refs, show_facts: next.show_facts, show_blocked: next.show_blocked, show_sign: next.show_sign });
        return { next, html, base };
  }
  async function saveCs(next) {
    if (a.status !== 'final' && can('pathway.edit')) {
      await (saving || flush());
      const { data: cur } = await db.from('pathway_assessments').select('result').eq('id', id).single();
      const { error: e } = await db.from('pathway_assessments').update({ result: { ...(cur?.result || {}), client_summary: next } }).eq('id', id);
      if (e) throw e;
    }
    cs = next;
  }
  // When it was last emailed (from the client's email log; a final assessment itself can't change)
  async function sentNote(m) {
    const { data } = await db.from('activities').select('created_at, body').eq('contact_id', a.contact_id).eq('subject', `Your immigration pathway summary · ${a.number}`).order('created_at', { ascending: false }).limit(1);
    const x = data?.[0], to = x && (x.body.match(/^To: (.*)$/m) || [])[1];
    if (x && m.isConnected) m.querySelector('#sentNote').innerHTML = `<div class="alert info" style="margin-top:12px">Emailed to ${esc(to || 'the client')} on ${esc(fmtDateTime(x.created_at))}.</div>`;
  }
  // Email the summary to the client as a PDF (the RCIC only). A draft assessment is marked final first.
  async function emailSummary(m) {
    const to = (a.contacts?.email || '').trim();
    if (!to) throw new Error("There is no email address on the client's file. Add it on the client's file first.");
    if (!m.querySelector('#sn').value.trim()) throw new Error('Write the message to the client first.');
    const first = m.querySelector('#sf').value.trim() || firstName();
    if (!(await confirmBox('Email the summary', `Email the pathway summary to ${first} at ${to} as a PDF?${a.status === 'final' ? '' : ' The assessment is marked final first.'}`, 'Send'))) return false;
    const btn = [...m.querySelectorAll('.btn')].find((b) => b.textContent === 'Email to client'); if (btn) btn.textContent = 'Sending…';
    try {
      await (saving || flush());
      const { next, html, base } = await build(m);
      if (a.status !== 'final') {
        const { error: e } = await db.from('pathway_assessments').update({ status: 'final' }).eq('id', id);
        if (e) throw e;
        a.status = 'final';
      }
      const { receiptPdf } = await import('../receipt-template.js');
      const pdf = await receiptPdf(html, { pad: 44, breaks: true, scale: 1.6, quality: 0.85 });
      const name = `${a.number} Pathway summary - ${[next.first_name, next.last_name].filter(Boolean).join(' ')}.pdf`;
      const text = `Dear ${first},\n\nThank you for your consultation with ${String(base.business_name || '').replace(/\.$/, '')}. Your immigration pathway summary is attached as a PDF. It explains the options we reviewed, our recommendation and your next steps.\n\n${next.note}\n\nIf you have any questions, please reply to this email${base.business_phone ? ` or call us at ${base.business_phone}` : ''}.`;
      await callFn('comms', { action: 'send', contact_id: a.contact_id, from: 'shared', to, subject: `Your immigration pathway summary · ${a.number}`, body: text,
        attachments: [{ name, contentType: 'application/pdf', contentBytes: pdf.base64 }] });
      toast(`Summary emailed to ${to}`);
      render(el, [id], { setTitle });
    } finally { if (btn) btn.textContent = 'Email to client'; }
  }
  // AI summary helper: always on the page; asks what is missing and drafts the client's summary (names and numbers removed first).
  if (can('pathway.edit') && state.profile?.role !== 'marketing') aiHelper();
  function aiHelper() {
    const { md, streamFn } = aiLib;
    const KEY = `gi_pa_ai_${id}`;
    let msgs = []; try { msgs = JSON.parse(sessionStorage.getItem(KEY)) || []; } catch { /* storage unavailable */ }
    const keep = () => { try { sessionStorage.setItem(KEY, JSON.stringify(msgs)); } catch { /* storage unavailable */ } };
    const box = document.createElement('div');
    box.innerHTML = `${AI_CSS}<button class="pa-fab" id="aiFab">${icon('sparkle')} AI interview &amp; summary</button>
      <aside class="pa-ai" id="aiPane" hidden><div class="pa-ai-h"><b>${icon('sparkle')} AI interview &amp; summary</b><div class="grow"></div><button class="btn btn-sm btn-ghost" id="aiClear" title="Start over">New</button><button class="btn btn-sm btn-ghost" id="aiX" aria-label="Close">✕</button></div>
        <div class="pa-ai-log" id="aiLog"></div>
        <div class="pa-ai-q">${editable ? '<button class="btn btn-sm btn-gold" data-q="Start the intake interview. Ask me the most important questions first.">Start interview</button>' : ''}<button class="btn btn-sm" data-q="What is missing or unclear? Give me the questions I should ask the client next.">What should I ask?</button>
          <button class="btn btn-sm" data-q="Draft the client summary of this consultation.">Draft the summary</button>
          <button class="btn btn-sm" data-q="Make the summary shorter and simpler, for a client who reads English as a second language.">Simpler</button>
          <label class="btn btn-sm" title="A Teams or Zoom transcript (.vtt, .docx, .txt) or your typed notes">${icon('file')} Add transcript<input type="file" id="aiTr" accept=".vtt,.txt,.docx,.srt,.md" hidden></label></div>
        <div class="pa-ai-in"><textarea class="input" id="aiIn" rows="3" placeholder="Type what the client told you, or ask a question. Enter to send, Shift+Enter for a new line."></textarea><button class="btn btn-gold" id="aiGo">${icon('send')}</button></div>
        <small class="dk-muted">Names, emails and numbers are removed before anything goes to the AI. Read and edit the draft; the RCIC reviews it and marks the assessment final.</small></aside>`;
    el.appendChild(box);
    const $ = (q) => box.querySelector(q), log = $('#aiLog');
    const fill = (t) => t.replace(/\[(First name|name)\]/gi, firstName() || 'client');
    const part = (t) => { const m = t.match(/---SUMMARY---\s*([\s\S]*?)(?:---END---|$)/); return m ? m[1].trim() : ''; };
    const noAns = (t) => t.replace(/---ANSWERS---[\s\S]*?(---END---|$)/g, '').trim();
    // Answers the AI heard → filled into the assessment (the tool keeps only valid questions and choices)
    function applyAnswers(t) {
      const mm = t.match(/---ANSWERS---\s*([\s\S]*?)---END---/); if (!mm || !tool || !editable) return [];
      let ans; try { ans = JSON.parse(mm[1].trim().replace(/^```(json)?|```$/g, '')); } catch { return []; }
      const qs = Object.fromEntries(tool.getQuestions().map((q) => [q.id, q])), st = tool.getState(), before = JSON.stringify(st.answers || {});
      const clean = Object.fromEntries(Object.entries(ans || {}).filter(([k]) => qs[k]));
      tool.setState({ ...st, answers: { ...(st.answers || {}), ...clean },
        client: { name: a.contacts?.full_name || '', dob: a.contacts?.date_of_birth || '', email: a.contacts?.email || '', file: fileNo } });
      const after = tool.getState().answers || {};
      if (JSON.stringify(after) === before) return [];
      refreshSum(); schedule();
      const lab = (q, c) => (q.options || []).find((o) => o.startsWith(c + '='))?.split('=').slice(1).join('=') || c;
      return Object.keys(clean).filter((k) => after[k] !== undefined).map((k) => `${qs[k].q}: ${Array.isArray(after[k]) ? after[k].map((c) => lab(qs[k], c)).join(', ') : lab(qs[k], after[k])}`);
    }
    const bubble = (m, i) => m.role === 'user' ? `<div class="pa-ai-u">${esc(m.content)}</div>`
      : `<div class="pa-ai-a">${(m.filled || []).length ? `<div class="pa-ai-fill">${icon('check')} Filled in the assessment:<ul>${m.filled.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}${md(fill(noAns(m.content).replace(/---SUMMARY---\s*([\s\S]*?)(---END---|$)/, '\n**Draft summary:**\n$1\n').trim()))}
        ${part(m.content) ? `<div class="pa-ai-use"><button class="btn btn-sm btn-gold" data-use="${i}">${icon('award')} Use in client summary</button><button class="btn btn-sm" data-cp="${i}">${icon('file')} Copy</button></div>` : ''}</div>`;
    const draw = () => {
      log.innerHTML = msgs.length ? msgs.map(bubble).join('') : `<div class="pa-ai-hi">Hi! I can interview with you and fill this assessment.<br><br>${editable ? '• Press <b>Start interview</b>: I ask the most important intake questions first, you type what the client says, and I fill in the answers and ask what comes next.<br>' : ''}• Ask me <b>what to ask the client</b> next.<br>• Type <b>what the client told you</b> in the meeting and I'll add it.<br>• Ask me to <b>draft the client summary</b>, then send it to the Client summary with one click.</div>`;
      log.scrollTop = log.scrollHeight;
    };
    let busy = false;
    async function send(q) {
      if (busy || !q.trim()) return;
      busy = true; $('#aiGo').disabled = true;
      msgs.push({ role: 'user', content: q.trim() }, { role: 'assistant', content: '' }); $('#aiIn').value = ''; draw();
      const last = log.lastElementChild; last.innerHTML = '<i class="dk-muted">Thinking…</i>';
      try {
        refreshSum(); await (saving || flush());
        const t = await streamFn('ai-assist', { pathway_id: id, messages: msgs.slice(0, -1), questions: tool && editable ? tool.getQuestions() : undefined }, (s) => { last.innerHTML = md(fill(noAns(s))); log.scrollTop = log.scrollHeight; });
        msgs[msgs.length - 1].content = t;
        msgs[msgs.length - 1].filled = applyAnswers(t);
      } catch (e) { msgs.splice(-2); fail(e); $('#aiIn').value = q; }
      busy = false; $('#aiGo').disabled = false; keep(); draw();
    }
    const open = (on) => { $('#aiPane').hidden = !on; $('#aiFab').hidden = on; if (on) { draw(); $('#aiIn').focus(); } };
    $('#aiFab').onclick = () => open(true);
    // A fresh assessment: open the interview by itself
    if (editable && !msgs.length && Object.keys(a.answers || {}).length < 3) setTimeout(() => { if (box.isConnected && $('#aiPane').hidden) open(true); }, 900);
    $('#aiX').onclick = () => open(false);
    $('#aiClear').onclick = () => { msgs = []; keep(); draw(); };
    $('#aiGo').onclick = () => send($('#aiIn').value);
    $('#aiTr').onchange = async (e) => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      try {
        const { prepare } = await import('./intake.js'), p = await prepare(f);
        if (!p.text) throw new Error('Use a text transcript (.vtt, .txt or .docx).');
        const clean = p.text.replace(/^WEBVTT.*$/m, '').replace(/^\d+\s*$/gm, '').replace(/^\d\d:\d\d[:.\d]* --> .*$/gm, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 50000);
        send(`Here is the consultation transcript / my notes. Use it to fill gaps, tell me what is still missing, and then draft the client summary.\n\n${clean}`);
      } catch (err) { fail(err); }
    };
    $('#aiIn').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send($('#aiIn').value); } };
    box.addEventListener('click', async (e) => {
      const q = e.target.closest('[data-q]'), u = e.target.closest('[data-use]'), c = e.target.closest('[data-cp]');
      if (q) send(q.dataset.q);
      if (u) clientSummary(fill(part(msgs[+u.dataset.use].content))).catch(fail);
      if (c) { try { await navigator.clipboard.writeText(fill(part(msgs[+c.dataset.cp].content))); toast('Summary copied'); } catch { fail(new Error('Copy did not work. Select the text and copy it.')); } }
    });
  }
  el.querySelector('#del')?.addEventListener('click', async () => {
    if (!(await deletePathway({ id, number: a.number, status: a.status, client: a.contacts?.full_name }))) return;
    clearTimeout(timer); timer = null;
    location.hash = '#/pathways';
  });
}

const AI_CSS = `<style>
.pa-fab{position:fixed;right:24px;bottom:24px;z-index:60;display:inline-flex;gap:8px;align-items:center;padding:12px 18px;border:0;border-radius:999px;background:linear-gradient(120deg,#F7D47F,#E2AE45);color:#3A2A05;font:inherit;font-weight:800;box-shadow:0 12px 28px rgba(0,0,0,.3);cursor:pointer}
.pa-fab svg{width:18px;height:18px}.pa-fab:hover{transform:translateY(-1px)}
.pa-ai{position:fixed;right:16px;bottom:16px;top:86px;z-index:60;width:min(440px,calc(100vw - 32px));display:flex;flex-direction:column;gap:8px;padding:12px;background:#FFFEFB;color:#1C2333;border:1px solid #EBD39A;border-radius:16px;box-shadow:0 20px 50px rgba(0,0,0,.35)}
.pa-ai[hidden]{display:none}.pa-ai-h{display:flex;gap:6px;align-items:center}.pa-ai-h b{display:inline-flex;gap:6px;align-items:center;font-family:var(--serif);color:#0B2A5C;font-size:16px}.pa-ai-h svg{width:17px;height:17px;color:#B8861F}.pa-ai-h .grow{flex:1}
.pa-ai-log{flex:1;overflow:auto;display:flex;flex-direction:column;gap:8px;padding:2px}
.pa-ai-u{align-self:flex-end;max-width:85%;background:#0B2A5C;color:#fff;border-radius:12px 12px 2px 12px;padding:8px 11px;white-space:pre-wrap;font-size:13.5px}
.pa-ai-a{background:#fff;border:1px solid #EFE6D3;border-radius:12px 12px 12px 2px;padding:8px 12px;font-size:13.5px;line-height:1.5}.pa-ai-a p{margin:5px 0}.pa-ai-a ul,.pa-ai-a ol{margin:4px 0 4px 18px}.pa-ai-a h4{margin:8px 0 2px;color:#0B2A5C}
.pa-ai-hi{background:#FFF8E6;border:1px dashed #E2AE45;border-radius:12px;padding:12px;font-size:13.5px;line-height:1.5}
.pa-ai-use{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap}.pa-ai-q{display:flex;gap:6px;flex-wrap:wrap}
.pa-ai-fill{background:#ECFDF3;border:1px solid #ABEFC6;border-radius:10px;padding:6px 10px;margin-bottom:6px;color:#067647;font-size:12.5px}.pa-ai-fill svg{width:14px;height:14px;vertical-align:-2px}.pa-ai-fill ul{margin:2px 0 0 16px;color:#1C2333}
.pa-ai-in{display:flex;gap:6px;align-items:flex-end}.pa-ai-in textarea{flex:1;resize:vertical;min-height:58px}.pa-ai-in .btn svg{width:16px;height:16px}
</style>`;
