// Submission letter editor: guided form on the left, readiness check + live letter on the right.
// Drafts autosave. The RCIC finalizes (locks) the letter; their saved handwritten signature is placed on it then.
import { db, state, can, esc, icon, fmtDate, fmtDateTime, modal, confirmBox, toast, fail, callFn } from '../core.js';
import { TYPES, COACH, DELIVERY, letterHtml, letterText, checkLetter, defaultLetterhead, letterheadHtml } from '../letter-templates.js';
import { letterBadge } from './letters.js';

const P_LABEL = { applicant: 'Principal applicant', dob: 'Date of birth', passport: 'Passport number', our_file: 'Our file number', uci: 'UCI', app_no: 'Application number', citizenship: 'Country of citizenship', residence: 'Country of residence', status: 'Current status in Canada', app_type: 'Application' };
const LOGO = () => new URL('../public/img/logo-full.png', location.href.split('#')[0]).href;
const rowsFor = (s) => Math.min(28, Math.max(4, String(s || '').split('\n').reduce((n, l) => n + 1 + Math.floor(l.length / 70), 0) + 1));

export async function render(el, [id], { setTitle }) {
  const { data: L, error } = await db.from('submission_letters').select('*, contacts(id, full_name), cases(id, case_number)').eq('id', id).single();
  if (error || !L) { el.innerHTML = '<div class="alert err">Letter not found.</div>'; return; }
  const [{ data: org }, { data: me }, { data: mine }] = await Promise.all([
    db.from('org_settings').select('*').eq('id', 1).single(),
    db.from('profiles').select('full_name, job_title, email_sig, role').eq('id', state.profile.id).single(),
    db.from('user_signatures').select('signature').eq('user_id', state.profile.id).maybeSingle(),
  ]);
  const t = TYPES[L.type] || TYPES.general;
  const d = structuredClone(L.data || {});
  d.particulars ||= {}; d.extra ||= {}; d.sections ||= []; d.enclosures ||= [];
  let title = L.title;
  const locked = L.status === 'final' || !can('letters.edit');
  const canFinal = can('letters.finalize');
  setTitle(`${L.number} · ${title}`);

  const sg = me?.email_sig || {};
  const draftSigner = { name: me?.full_name || org?.rcic_name, credentials: sg.credentials || 'RCIC-IRB', title: sg.title || me?.job_title || '', college_id: sg.college_id || org?.licence_number };
  const ctx = (clean = false) => ({ org, logo: LOGO(), clean, letterhead: d.letterhead || org?.letterhead || null, editLh: !clean && !locked, signer: d.signed || (canFinal ? draftSigner : { name: org?.rcic_name, credentials: 'RCIC-IRB', college_id: org?.licence_number }), signature: L.status === 'final' ? d.signed?.signature : '' });
  const tmplSec = (key) => t.sections.find((s) => s.key === key);
  const pList = t.particulars.map((p) => (Array.isArray(p) ? p : [p, P_LABEL[p] || p]));
  const dis = locked ? 'disabled' : '';
  const tips = (arr) => arr?.length ? `<ul class="sl-tips">${arr.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  const sec = (title, inner, open = false) => `<details class="agr-sec" ${open ? 'open' : ''}><summary>${title}</summary><div class="agr-sec-b">${inner}</div></details>`;
  const aiBtn = (target) => locked ? '' : `<button class="btn btn-sm" type="button" data-ai="${target}">${icon('sparkle')} Improve with AI</button>`;

  const sectionCard = (x, i) => {
    const ts = tmplSec(x.key);
    return `<div class="sl-sec ${x.on ? '' : 'off'}" data-i="${i}">
      <div class="row" style="gap:8px;align-items:center;margin-bottom:6px">
        <label class="row" style="gap:6px;flex:none" title="Include this section"><input type="checkbox" data-s="${i}" data-f="on" ${x.on ? 'checked' : ''} ${dis}></label>
        <input class="input" data-s="${i}" data-f="heading" value="${esc(x.heading || '')}" placeholder="Heading" style="font-weight:600" ${dis}>
        ${locked ? '' : `<button class="btn btn-ghost btn-sm" type="button" data-up="${i}" title="Move up" aria-label="Move up">↑</button><button class="btn btn-ghost btn-sm" type="button" data-del="${i}" title="Remove section" aria-label="Remove section">${icon('trash')}</button>`}</div>
      <details class="sl-coach"><summary>${icon('book')} How to write this section</summary>${tips(ts?.help || ['State the point, the rule, then apply the facts with Tab references.'])}</details>
      ${ts?.snippets?.length && !locked ? `<div class="row" style="gap:6px;flex-wrap:wrap;margin:6px 0">${ts.snippets.map((sn, j) => `<button class="btn btn-sm" type="button" data-snip="${i}:${j}">+ ${esc(sn[0])}</button>`).join('')}</div>` : ''}
      <textarea class="input sl-ta" data-s="${i}" data-f="text" rows="${rowsFor(x.text)}" ${dis}>${esc(x.text || '')}</textarea>
      <div class="row" style="justify-content:flex-end;margin-top:6px">${aiBtn('s' + i)}</div></div>`;
  };
  const enclRows = () => d.enclosures.map((e, i) => `<div class="row sl-encl" style="gap:6px;margin-bottom:6px"><span class="sl-tab">Tab ${i + 1}</span>
      <input class="input" data-e="${i}" value="${esc(e.desc || '')}" placeholder="Document description" ${dis}>
      ${locked ? '' : `<button class="btn btn-ghost btn-sm" type="button" data-eup="${i}" aria-label="Move up">↑</button><button class="btn btn-ghost btn-sm" type="button" data-edel="${i}" aria-label="Remove">${icon('trash')}</button>`}</div>`).join('');

  const form = () => `
    ${sec(`${icon('book')} Legal test & approach`, `<div class="sl-test"><b>${t.kind === 'rules' ? 'Rules-based letter' : 'Persuasive letter'}</b> — ${t.kind === 'rules'
      ? 'show each requirement is met, concisely, with the document that proves it. Explain anything missing.'
      : 'convince the officer to exercise discretion. Lead with your strongest point, tie every fact to the test, and prove each one.'}</div>
      <p style="margin:8px 0"><b>The test:</b> ${esc(t.test)}</p>
      <details class="sl-coach"><summary>Before you write</summary>${tips(COACH.before)}</details>
      <details class="sl-coach"><summary>While you write</summary>${tips(COACH.writing)}</details>
      <details class="sl-coach"><summary>Before you file</summary>${tips(COACH.filing)}</details>
      <details class="sl-coach"><summary>Working with the client</summary>${tips(COACH.client)}</details>`, true)}
    ${sec('Letter details', `<div class="field"><label>Title (for your list)</label><input class="input" id="ttl" value="${esc(title)}" ${dis}></div>
      <div class="row-2"><div class="field"><label>Date</label><input class="input" type="date" data-k="date" value="${esc(d.date || '')}" ${dis}></div>
      <div class="field"><label>How it is sent</label><select class="input" data-k="delivery" ${dis}>${Object.entries(DELIVERY).map(([k, v]) => `<option value="${k}" ${d.delivery === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}<option value="" ${!d.delivery ? 'selected' : ''}>(don’t show)</option></select></div></div>
      <div class="field"><label>To (IRCC office and address)</label><textarea class="input" data-k="recipient" rows="3" ${dis}>${esc(d.recipient || '')}</textarea></div>
      <div class="row-2"><div class="field"><label>Salutation</label><input class="input" data-k="salutation" value="${esc(d.salutation || '')}" placeholder="Dear Officer: / Dear Sir or Madam:" ${dis}></div>
      <div class="field"><label>Fees</label><select class="input" data-k="fees" ${dis}>${[['online', 'Paid online — receipt enclosed'], ['included', 'Payment included'], ['exempt', 'No fee payable'], ['', '(don’t mention)']].map(([v, l]) => `<option value="${v}" ${(d.fees || '') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
      ${(t.extraFields || []).map(([k, lab, , opts]) => `<div class="field"><label>${esc(lab)}</label><select class="input" data-x="${k}" ${dis}>${opts.map(([v, l]) => `<option value="${v}" ${d.extra[k] === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`).join('')}`)}
    ${sec('RE: block (file particulars)', `<p class="dk-muted" style="font-size:12.5px;margin-bottom:8px">Filled in from the client file and case. Empty lines are left out of the letter.</p>
      ${pList.map(([k, lab]) => `<div class="field"><label>${esc(lab)}</label><input class="input" ${['dob', 'decision_date'].includes(k) ? 'type="date"' : ''} data-p="${k}" value="${esc(d.particulars[k] || '')}" ${dis}></div>`).join('')}`)}
    ${sec('Opening — the heart of the case', `<details class="sl-coach" open><summary>${icon('book')} How to write the opening</summary>${tips(t.opening.help)}</details>
      <textarea class="input sl-ta" data-k="opening" rows="${rowsFor(d.opening)}" ${dis}>${esc(d.opening || '')}</textarea>
      <label class="row" style="gap:8px;margin-top:8px"><input type="checkbox" data-k="rep_statement" ${d.rep_statement ? 'checked' : ''} ${dis}> <span>Add the representation paragraph (IMM 5476 enclosed)</span></label>
      <div class="row" style="justify-content:flex-end;margin-top:6px">${aiBtn('opening')}</div>`, true)}
    ${sec('Body — sections', `<p class="dk-muted" style="font-size:12.5px;margin-bottom:8px">Headings follow the legal test. Untick a section to leave it out. Refer to evidence as “Tab 3” or “Tab 3, p. 2” — the numbers match the enclosure list below. Lines starting with “- ” become bullets; “&gt; ” makes a quotation.</p>
      <div id="secs">${d.sections.map(sectionCard).join('')}</div>${locked ? '' : `<button class="btn btn-sm" type="button" id="addSec">${icon('plus')} Add a section</button>`}`, true)}
    ${sec('Conclusion & request', `<details class="sl-coach"><summary>${icon('book')} How to write the conclusion</summary>${tips(['Close with your second-strongest point, then make the exact request (what remedy, under which provision).', 'For persuasive letters, ask for an opportunity to respond (or an interview) if the officer has credibility concerns.'])}</details>
      <textarea class="input sl-ta" data-k="conclusion" rows="${rowsFor(d.conclusion)}" ${dis}>${esc(d.conclusion || '')}</textarea><div class="row" style="justify-content:flex-end;margin-top:6px">${aiBtn('conclusion')}</div>`)}
    ${sec(`Enclosures (${d.enclosures.length} tabs)`, `<p class="dk-muted" style="font-size:12.5px;margin-bottom:8px">List every document in the order it is attached. Tab numbers follow this order.</p><div id="encl">${enclRows()}</div>
      ${locked ? '' : `<button class="btn btn-sm" type="button" id="addEncl">${icon('plus')} Add a document</button>`}`)}
    ${sec('Sign-off & client review', `<div class="row-2"><div class="field"><label>Closing</label><input class="input" data-k="closing" value="${esc(d.closing || '')}" ${dis}></div>
      <div class="field"><label>Client reviewed the draft on</label><input class="input" type="date" data-k="client_reviewed" value="${esc(d.client_reviewed || '')}" ${dis}></div></div>
      <p class="dk-muted" style="font-size:12.5px">${L.status === 'final' ? `Signed by ${esc(d.signed?.name || '')} when finalized on ${fmtDateTime(L.finalized_at)}.` : canFinal ? `When you finalize, your name, College ID${mine?.signature ? ' and saved handwritten signature' : ''} go on the letter.${mine?.signature ? '' : ' Save a handwritten signature under My Account to have it printed.'}` : 'The RCIC signs the letter when they finalize it.'}</p>`)}`;

  el.innerHTML = `<div class="toolbar no-print"><a class="btn btn-sm" href="#/contacts/${L.contact_id}">← ${esc(L.contacts?.full_name || 'Client')}</a>${letterBadge(L.status)}
      <small class="dk-muted" style="margin-left:6px">${esc(L.number)} · ${esc(t.short)}${L.cases ? ` · <a href="#/cases/${L.cases.id}">${esc(L.cases.case_number)}</a>` : ''}</small><span id="saved" class="dk-muted" style="font-size:12px;margin-left:8px"></span><div class="grow"></div>
      ${state.profile.role === 'owner' && !locked ? `<button class="btn btn-gold" id="aidraft">${icon('sparkle')} Draft with AI</button>` : ''}
      ${can('letters.view') ? `<button class="btn" id="review">${icon('sparkle')} AI review</button>` : ''}
      ${can('letters.view') ? `<button class="btn" id="explain">${icon('users')} Explain to client</button>` : ''}<button class="btn" id="files">${icon('folder')} Upload file names</button>
      <button class="btn" id="word">${icon('file')} Word</button><button class="btn" id="print">${icon('file')} Print / PDF</button>
      ${canFinal && L.status === 'draft' ? `<button class="btn btn-primary" id="final">${icon('check')} Finalize & sign</button>` : ''}
      ${canFinal && L.status === 'final' ? `<button class="btn" id="reopen">Reopen to edit</button>` : ''}
      ${can('letters.edit') && L.status === 'draft' ? `<button class="btn btn-danger" id="del" aria-label="Delete draft">${icon('trash')}</button>` : ''}</div>
    ${L.status === 'final' ? `<div class="alert ok no-print">Final — signed by ${esc(d.signed?.name || '')} on ${fmtDate(L.finalized_at)}. ${canFinal ? 'Reopen it to make changes.' : ''}</div>` : ''}
    <div class="agr-layout"><div class="card agr-form" id="form">${form()}</div>
      <div><div class="card sl-ready" id="ready"></div>
        <div class="card agr-preview"><div class="card-h"><h3>Letter</h3><small style="color:var(--muted)">Yellow = still to fill in${locked ? '' : ' · Double-click the letterhead to edit it'}</small></div><div class="card-b" id="pv" style="padding:0;overflow:auto"></div></div></div></div>`;

  const pv = el.querySelector('#pv'), ready = el.querySelector('#ready'), saved = el.querySelector('#saved');
  const knownNames = () => [d.particulars.sponsor].filter(Boolean).flatMap((n) => String(n).split(/\s+/));
  const refresh = () => {
    pv.innerHTML = letterHtml(d, L.type, ctx());
    const r = checkLetter(d, L.type, { knownNames: knownNames() });
    const lv = { error: ['b-RED', 'Fix'], warn: ['b-AMBER', 'Improve'], info: ['', 'Note'] };
    const color = r.score >= 85 ? 'var(--green)' : r.score >= 60 ? 'var(--amber)' : 'var(--red)';
    ready.innerHTML = `<div class="card-b"><div class="row" style="gap:14px;align-items:center">
        <div class="sl-score" style="--c:${color}"><b>${r.score}</b><small>/100</small></div>
        <div><b style="color:var(--navy)">Readiness check</b><br><small class="dk-muted">${r.words} words · ${r.issues.filter((i) => i.level === 'error').length} to fix · ${r.issues.filter((i) => i.level === 'warn').length} to improve. Automatic checks — use AI review for a full critique.</small></div></div>
      ${r.issues.length ? `<details class="sl-issues" ${r.issues.some((i) => i.level !== 'info') ? 'open' : ''}><summary>${r.issues.length} item${r.issues.length > 1 ? 's' : ''}</summary><ul>${r.issues.map((i) => `<li><span class="badge ${lv[i.level][0]}">${lv[i.level][1]}</span> <b>${esc(i.where)}:</b> ${esc(i.msg)}</li>`).join('')}</ul></details>`
        : '<div class="alert ok" style="margin-top:10px">No automatic issues found. Read it aloud and have someone else review it before filing.</div>'}</div>`;
    return r;
  };

  let timer = null;
  const save = () => {
    if (locked) return;
    clearTimeout(timer); saved.textContent = 'Saving…';
    timer = setTimeout(async () => {
      const { error: er } = await db.from('submission_letters').update({ data: d, title }).eq('id', id);
      saved.textContent = er ? 'Not saved — ' + er.message : 'Saved';
    }, 900);
  };
  const changed = () => { refresh(); save(); };
  const redrawSecs = () => { el.querySelector('#secs').innerHTML = d.sections.map(sectionCard).join(''); };
  const redrawEncl = () => { el.querySelector('#encl').innerHTML = enclRows(); };

  const formEl = el.querySelector('#form');
  formEl.addEventListener('input', (e) => {
    const i = e.target;
    if (i.id === 'ttl') { title = i.value; setTitle(`${L.number} · ${title}`); return save(); }
    if (i.dataset.k) d[i.dataset.k] = i.type === 'checkbox' ? i.checked : i.value;
    else if (i.dataset.p) d.particulars[i.dataset.p] = i.value;
    else if (i.dataset.x) d.extra[i.dataset.x] = i.value;
    else if (i.dataset.s) { const s = d.sections[+i.dataset.s]; s[i.dataset.f] = i.type === 'checkbox' ? i.checked : i.value; if (i.dataset.f === 'on') i.closest('.sl-sec').classList.toggle('off', !i.checked); }
    else if (i.dataset.e) d.enclosures[+i.dataset.e].desc = i.value;
    else return;
    if (i.tagName === 'TEXTAREA') i.rows = rowsFor(i.value);
    changed();
  });
  formEl.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b || locked && !b.dataset.ai) return;
    if (b.id === 'addSec') { d.sections.push({ key: 'c' + Date.now(), heading: '', text: '', on: true }); redrawSecs(); changed(); }
    else if (b.dataset.del) { if (await confirmBox('Remove this section?', 'Its heading and text are deleted from this letter.', 'Remove', true)) { d.sections.splice(+b.dataset.del, 1); redrawSecs(); changed(); } }
    else if (b.dataset.up) { const i = +b.dataset.up; if (i > 0) { [d.sections[i - 1], d.sections[i]] = [d.sections[i], d.sections[i - 1]]; redrawSecs(); changed(); } }
    else if (b.dataset.snip) { const [i, j] = b.dataset.snip.split(':').map(Number); const sn = tmplSec(d.sections[i].key).snippets[j][1]; d.sections[i].text = `${String(d.sections[i].text || '').trimEnd()}\n\n${sn}`.trim(); redrawSecs(); changed(); }
    else if (b.id === 'addEncl') { d.enclosures.push({ desc: '' }); redrawEncl(); changed(); el.querySelector(`[data-e="${d.enclosures.length - 1}"]`)?.focus(); }
    else if (b.dataset.edel) { d.enclosures.splice(+b.dataset.edel, 1); redrawEncl(); changed(); toast('Removed. Check your Tab references — the numbers after it moved up.'); }
    else if (b.dataset.eup) { const i = +b.dataset.eup; if (i > 0) { [d.enclosures[i - 1], d.enclosures[i]] = [d.enclosures[i], d.enclosures[i - 1]]; redrawEncl(); changed(); toast('Moved. Update any Tab references that changed.'); } }
    else if (b.dataset.ai) improve(b.dataset.ai);
  });

  // ── AI (Claude via the staff assistant). Identifiers are removed before sending. ──
  const scrub = (text) => {
    let s = String(text || '');
    const names = [d.particulars.applicant, d.particulars.sponsor].filter(Boolean).flatMap((n) => String(n).split(/\s+/)).filter((n) => n.length >= 2);
    for (const n of names) s = s.replace(new RegExp(`(^|[^\\p{L}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'giu'), '$1[name]');
    for (const k of ['dob', 'passport', 'uci', 'app_no', 'profile_no', 'lmia', 'pal', 'our_file']) { const v = String(d.particulars[k] || '').trim(); if (v.length >= 4) s = s.split(v).join('[removed]'); }
    return s;
  };
  const ask = async (prompt, box) => {
    const { streamFn, md } = await import('./assistant.js');
    return streamFn('ai-assist', { task: 'letter', messages: [{ role: 'user', content: prompt }] }, (txt) => { box.innerHTML = md(txt.replace(/<<<REWRITE>>>|<<<END>>>/g, '')); box.scrollTop = box.scrollHeight; });
  };
  const PRIV = '<p class="dk-muted" style="font-size:12px;margin-bottom:8px">The client’s name, date of birth, UCI and file numbers are removed before the text is sent to the AI. Other names you typed are sent as written. The AI can be wrong — check every suggestion and citation.</p>';

  el.querySelector('#review')?.addEventListener('click', () => {
    modal({ title: 'AI review of this letter', wide: true, body: `${PRIV}<div id="out" class="ai-out" style="max-height:60vh;overflow:auto"><div class="loading" style="min-height:80px"><div class="spin"></div>Reviewing…</div></div>`,
      onOpen: async (m) => {
        const box = m.querySelector('#out');
        const auto = checkLetter(d, L.type, { knownNames: knownNames() }).issues.map((i) => `- ${i.where}: ${i.msg}`).join('\n');
        const prompt = `You are reviewing a draft ${t.label} letter to IRCC written by a Regulated Canadian Immigration Consultant. Review it as a senior Canadian immigration practitioner and legal-writing instructor would.

Assess three areas:
1. Technical — grammar, punctuation, spelling, usage. Quote the exact phrase and give the correction.
2. Formal — structure and organization: CREAC (Conclusion, Rule, Explanation, Application, Conclusion) in each argument section; all necessary parts present (date, delivery method, recipient, RE block, representation statement, clear request, enclosure list, signature); professional, respectful tone (no instructions to the officer, no informality, no exaggeration).
3. Substantive — is the purpose obvious and the legal conclusion clear; is the client's story rational and in order (people introduced before they appear); is the correct, current law and policy cited (flag outdated references such as former manuals, and say "verify" for any citation or pinpoint you cannot confirm — never invent citations); are the legally relevant facts tied to the legal test; is every factual statement supported by an enclosed tab; what would an officer doubt or find missing; what evidence would close each gap.

The legal test for this kind of letter: ${t.test}
This is a ${t.kind === 'rules' ? 'rules-based letter — it should be concise and show each requirement is met' : 'persuasive letter — it should lead with the strongest point, close with the second strongest, and prove every fact'}.

Automatic checks already flagged:
${auto || '- none'}

Reply with these headings:
## Verdict (2–3 sentences and a readiness score out of 10)
## Top 5 fixes (in priority order)
## Section by section
## Evidence to add
## Suggested opening (rewrite the opening in 2–3 sentences using only facts in the letter)

Canadian English. Do not add facts that are not in the letter.

--- LETTER ---
${scrub(letterText(d, L.type))}`;
        try { await ask(prompt, box); } catch (err) { box.innerHTML = `<div class="alert err">${esc(err.message)}</div>`; }
      },
      actions: [{ label: 'Close' }] });
  });

  el.querySelector('#explain')?.addEventListener('click', () => {
    modal({ title: 'Plain-language summary for the client', wide: true, body: `${PRIV}<div id="out" class="ai-out" style="max-height:60vh;overflow:auto"><div class="loading" style="min-height:80px"><div class="spin"></div>Writing…</div></div>`,
      onOpen: async (m) => {
        const box = m.querySelector('#out');
        const prompt = `Below is a submission letter an immigration consultant prepared for IRCC on behalf of a client. Write a short, warm, plain-language explanation the consultant can send to the client with the draft so the client understands exactly what is being submitted for them.

Include: what we are asking IRCC for; the main reasons we give, in everyday words; each law, form or case reference explained in one simple sentence (e.g. "IRPA s. 25(1) is the part of the immigration law that lets an officer make an exception for humanitarian reasons"); the documents we rely on; and a request that the client read the letter carefully and tell us about ANY fact, date or name that is wrong or missing before we file it — they know their life better than anyone.
Use short sentences (grade 7 reading level), no legal jargon, Canadian English. Address the client as "you". Do not add facts or promise any outcome. Start with "Here is what your letter says".

--- LETTER ---
${scrub(letterText(d, L.type))}`;
        try { await ask(prompt, box); } catch (err) { box.innerHTML = `<div class="alert err">${esc(err.message)}</div>`; }
      },
      actions: [{ label: 'Copy', onClick: (m) => { navigator.clipboard?.writeText(m.querySelector('#out').innerText.replace(/\[name\]/g, String(d.particulars.applicant || '').split(/\s+/)[0] || '')); toast('Copied'); return false; } }, { label: 'Close' }] });
  });
  el.querySelector('#files').onclick = () => {
    const last = String(d.particulars.applicant || 'Client').trim().split(/\s+/).pop();
    const clean = (x) => String(x).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    const names = d.enclosures.filter((e) => String(e.desc || '').trim()).map((e, i) => `${String(i + 1).padStart(2, '0')}. ${last} - ${clean(e.desc)}.pdf`);
    names.push(`${String(names.length + 1).padStart(2, '0')}. ${last} - Submission Letter.pdf`);
    modal({ title: 'Upload file names (in enclosure order)', wide: true, body: `<p class="dk-muted" style="margin-bottom:8px">Name each PDF like this so the officer sees the documents in your Tab order. The submission letter goes last (online PR portal: “Documents related to the e-APR not captured in other fields”). Keep each file under 4 MB.</p>
      <textarea class="input" id="fn" rows="${Math.min(22, names.length + 1)}" readonly style="font-family:Consolas,monospace;font-size:12.5px">${esc(names.join('\n'))}</textarea>`,
      actions: [{ label: 'Copy list', cls: 'btn-primary', onClick: (m) => { navigator.clipboard?.writeText(m.querySelector('#fn').value); toast('Copied'); return false; } }, { label: 'Close' }] });
  };

  function improve(target) {
    const isSec = target.startsWith('s');
    const s = isSec ? d.sections[+target.slice(1)] : null;
    const heading = isSec ? s.heading : target === 'opening' ? 'Opening paragraph' : 'Conclusion and request';
    const text = isSec ? s.text : d[target];
    const help = isSec ? tmplSec(s.key)?.help || [] : target === 'opening' ? t.opening.help : ['Close with the second-strongest point and an exact request.'];
    let result = '';
    modal({ title: `Improve: ${heading}`, wide: true, body: `${PRIV}<div id="out" class="ai-out" style="max-height:55vh;overflow:auto"><div class="loading" style="min-height:80px"><div class="spin"></div>Working…</div></div>`,
      onOpen: async (m) => {
        const box = m.querySelector('#out');
        const prompt = `Improve one part of a ${t.label} letter to IRCC, written by a Regulated Canadian Immigration Consultant.
Part: ${heading}
Legal test for the letter: ${t.test}
Guidance for this part:
${help.map((h) => '- ' + h).join('\n')}

Rules: keep every fact as given — do not add new facts, names, dates or numbers. Where evidence is needed write [Tab ?]. Where a fact is missing write [confirm: …]. Keep existing Tab references. Plain, professional, respectful language; short paragraphs; for argument sections use CREAC. Lines starting with "- " are bullets. Do not invent citations; keep only ones already present unless a well-known leading authority is essential, and then add "(verify)".

Reply in exactly this format:
<<<REWRITE>>>
(the improved text only)
<<<END>>>
## What I changed
## Evidence that would strengthen it

--- CURRENT TEXT ---
${scrub(text || '(empty)')}

--- REST OF THE LETTER, for context ---
${scrub(letterText(d, L.type)).slice(0, 14000)}`;
        try { result = await ask(prompt, box); } catch (err) { box.innerHTML = `<div class="alert err">${esc(err.message)}</div>`; }
      },
      actions: [{ label: 'Close' }, ...(locked ? [] : [{ label: 'Use the rewrite', cls: 'btn-primary', onClick: () => {
        const mm = result.match(/<<<REWRITE>>>\s*([\s\S]*?)\s*<<<END>>>/);
        if (!mm) throw new Error('The rewrite isn’t ready yet, or the reply had no rewrite.');
        // Put real names back where the scrubbed text had [name]
        const first = String(d.particulars.applicant || '').trim();
        const back = mm[1].replace(/\[name\]/g, first ? first.split(/\s+/).pop() : '[name]');
        if (isSec) s.text = back; else d[target] = back;
        if (isSec) redrawSecs(); else { const ta = el.querySelector(`[data-k="${target}"]`); ta.value = back; ta.rows = rowsFor(back); }
        changed(); toast('Section replaced. Check names, facts and [placeholders].');
      } }])] });
  }

  // ── Draft with AI (owner only: the documents and text go to the AI as they are) ──
  // Many documents + pasted text → the AI keeps case notes, asks the important questions first, then writes the whole letter
  // in this type's structure. The conversation and notes are kept on the letter, so drafting can continue later.
  el.querySelector('#aidraft')?.addEventListener('click', () => {
    const ses = d.ai_draft ||= { facts: '', messages: [] };
    let files = [], draft = null, busy = false;
    const spec = { label: t.label, kind: t.kind, test: t.test, opening_help: t.opening.help, conclusion_hint: t.conclusion, enclosures_hint: t.enclosures,
      sections: t.sections.map((x) => ({ key: x.key, heading: x.heading, help: x.help, optional: !!x.optional })), particulars: pList.map(([k, lab]) => ({ key: k, label: lab })), particulars_now: d.particulars };
    const mm = modal({ title: `Draft with AI · ${t.short}`, wide: true,
      body: `<style>.ld-chat{max-height:42vh;overflow:auto;display:flex;flex-direction:column;gap:8px;margin:10px 0;padding:2px}.ld-b{padding:9px 12px;border-radius:12px;font-size:13.5px;line-height:1.5;max-width:92%}
        .ld-b.u{align-self:flex-end;background:#0B2A5C;color:#fff;white-space:pre-wrap}.ld-b.a{align-self:flex-start;background:#F4F1EA;color:#1C2333}.ld-b.a p{margin:0 0 6px}.ld-b.a ol,.ld-b.a ul{margin:4px 0 4px 18px;padding:0}
        .ld-drop{border:2px dashed #D9CBA8;border-radius:12px;padding:12px;text-align:center;cursor:pointer;background:#FFFCF4;color:#0B2A5C}.ld-drop.on{border-color:#0B2A5C;background:#EEF2F8}.ld-drop small{display:block;color:#667085}
        .ld-files{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.ld-files span{background:#fff;border:1px solid #E4DAC6;border-radius:99px;padding:3px 10px;font-size:12px}.ld-files span.sent{opacity:.55}.ld-files button{border:0;background:none;color:#98A2B3;cursor:pointer;padding:0 0 0 4px}</style>
        <p class="dk-muted" style="margin:0 0 8px;font-size:12.5px">Give the AI everything: the refusal or IRCC letter, GCMS notes, the earlier submission, the client's documents, emails, your notes. It reads them, asks what it still needs (most important first), then writes the whole letter. Nothing changes in the letter until you click <b>Put the draft into the letter</b>. The documents are sent to the AI (Anthropic) as they are, by your choice as the owner; check every fact and citation.</p>
        <div class="ld-drop" id="ldDrop">${icon('upload')} <b>Drop documents here, or click to choose</b><small>PDF, Word, photos, emails, text, up to 20 at a time. You can add more later.</small><input type="file" id="ldIn" multiple hidden></div>
        <div class="ld-files" id="ldFiles"></div>
        <div class="ld-chat" id="ldChat"></div>
        <details style="margin-bottom:8px"><summary class="dk-muted" style="cursor:pointer;font-size:12.5px">The AI's case notes</summary><div id="ldFacts" style="white-space:pre-wrap;font-size:12.5px;max-height:24vh;overflow:auto;background:#FAF8F3;border-radius:8px;padding:8px;margin-top:6px"></div></details>
        <textarea class="input" id="ldMsg" rows="4" placeholder="Paste text (refusal letter, GCMS notes, the client's story…) or answer the AI's questions here."></textarea>`,
      actions: [{ label: 'Close' }, { label: 'Send', cls: 'btn-primary', onClick: () => { go(false); return false; } }, { label: 'Write the letter now', cls: 'btn', onClick: () => { go(true); return false; } },
        { label: 'Put the draft into the letter', cls: 'btn-gold', onClick: () => apply() }] });
    const m = mm.el, $ = (q) => m.querySelector(q);
    const putBtn = [...m.querySelectorAll('.modal-f .btn')].pop();
    const drawFiles = () => { $('#ldFiles').innerHTML = files.map((f, i) => `<span class="${f.sent ? 'sent' : ''}">${esc(f.file.name)}${f.sent ? ' ✓' : `<button type="button" data-x="${i}" aria-label="Remove">×</button>`}</span>`).join(''); };
    const drawChat = async () => {
      const { md } = await import('./assistant.js');
      $('#ldChat').innerHTML = ses.messages.length ? ses.messages.map((x) => `<div class="ld-b ${x.role === 'assistant' ? 'a' : 'u'}">${x.role === 'assistant' ? md(x.text) : esc(x.text.length > 1200 ? x.text.slice(0, 1200) + '… (pasted text)' : x.text)}</div>`).join('')
        : '<div class="ld-b a">Add the documents and any text you have, then press <b>Send</b>. I will read them and ask only what I still need.</div>';
      $('#ldChat').scrollTop = $('#ldChat').scrollHeight;
      $('#ldFacts').textContent = ses.facts || 'Nothing yet.';
      putBtn.disabled = !draft;
    };
    const add = (list) => { for (const f of list) if (files.length < 40) files.push({ file: f, sent: false }); drawFiles(); };
    $('#ldDrop').onclick = () => $('#ldIn').click();
    $('#ldIn').onchange = (e) => { add([...e.target.files]); e.target.value = ''; };
    $('#ldDrop').ondragover = (e) => { e.preventDefault(); $('#ldDrop').classList.add('on'); };
    $('#ldDrop').ondragleave = () => $('#ldDrop').classList.remove('on');
    $('#ldDrop').ondrop = (e) => { e.preventDefault(); $('#ldDrop').classList.remove('on'); add([...e.dataTransfer.files]); };
    $('#ldFiles').onclick = (e) => { const b = e.target.closest('[data-x]'); if (b) { files.splice(+b.dataset.x, 1); drawFiles(); } };
    async function go(write) {
      if (busy) return;
      const text = $('#ldMsg').value.trim(), fresh = files.filter((f) => !f.sent).slice(0, 20);
      if (!write && !text && !fresh.length) return toast('Add documents or type something first.');
      busy = true;
      const btns = [...m.querySelectorAll('.modal-f .btn')]; btns.forEach((b) => (b.disabled = true));
      $('#ldChat').insertAdjacentHTML('beforeend', `${text ? `<div class="ld-b u">${esc(text.length > 1200 ? text.slice(0, 1200) + '…' : text)}</div>` : ''}<div class="ld-b a" id="ldWait"><span class="spin" style="width:14px;height:14px;border-width:2px;display:inline-block;vertical-align:middle;margin:0 6px 0 0"></span>${fresh.length ? `Reading ${fresh.length} document${fresh.length > 1 ? 's' : ''}… ` : ''}${write ? 'Writing the letter (this can take a few minutes)…' : 'Thinking…'}</div>`);
      $('#ldChat').scrollTop = $('#ldChat').scrollHeight;
      try {
        const { prepare } = await import('./intake.js');
        const prepared = [];
        for (const f of fresh) prepared.push(await prepare(f.file));
        const long = text.length > 1500;   // long text is a pasted document; short text is an answer
        const r = await callFn('ai-intake', { mode: 'letter_draft', letter: spec, facts: ses.facts, messages: ses.messages.slice(-24).concat(text && !long ? [{ role: 'user', text }] : []),
          text: long ? text : '', files: prepared, current: letterText(d, L.type), write });
        if (r.error) throw new Error(r.error);
        fresh.forEach((f) => (f.sent = true));
        if (text) ses.messages.push({ role: 'user', text: long ? `(Pasted text, ${text.length.toLocaleString()} characters)
${text.slice(0, 600)}…` : text });
        if (write && !text) ses.messages.push({ role: 'user', text: 'Write the letter now.' });
        ses.facts = r.facts || ses.facts;
        ses.messages.push({ role: 'assistant', text: (r.reply || '') + (r.ready ? `

**Draft ready:** opening, ${r.draft.sections.length} section${r.draft.sections.length === 1 ? '' : 's'}, conclusion and ${r.draft.enclosures.length} enclosure${r.draft.enclosures.length === 1 ? '' : 's'}. Press **Put the draft into the letter** to see it there.` : '') });
        if (r.ready && r.draft?.sections?.length) draft = r.draft;
        ses.messages = ses.messages.slice(-60); $('#ldMsg').value = ''; save();
      } catch (err) { fail(err); }
      busy = false; btns.forEach((b) => (b.disabled = false)); drawFiles(); await drawChat();
    }
    async function apply() {
      if (!draft) throw new Error('No draft yet. Press "Write the letter now" first.');
      if (draft.opening) d.opening = draft.opening;
      if (draft.conclusion) d.conclusion = draft.conclusion;
      const used = new Set();
      draft.sections.forEach((x, i) => {
        const at = d.sections.findIndex((y) => y.key === x.key && !used.has(y.key));
        if (at >= 0) { Object.assign(d.sections[at], { heading: x.heading || d.sections[at].heading, text: x.text, on: true }); used.add(x.key); }
        else { d.sections.push({ key: x.key || 'ai' + Date.now() + i, heading: x.heading, text: x.text, on: true }); used.add(x.key); }
      });
      // template sections the AI left out: off if still the untouched starter
      d.sections.forEach((y) => { if (!used.has(y.key) && (!String(y.text || '').trim() || y.text === tmplSec(y.key)?.starter?.replaceAll('[Client]', String(d.particulars.applicant || '').trim() || '[Client]'))) y.on = false; });
      // AI order first
      d.sections.sort((a, b) => { const ia = draft.sections.findIndex((x) => x.key === a.key), ib = draft.sections.findIndex((x) => x.key === b.key); return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib); });
      if (draft.enclosures?.length) d.enclosures = draft.enclosures.map((desc) => ({ desc }));
      for (const { key, value } of draft.particulars || []) if (value && pList.some(([k]) => k === key) && !String(d.particulars[key] || '').trim()) d.particulars[key] = value;
      clearTimeout(timer);
      const { error: er } = await db.from('submission_letters').update({ data: d, title }).eq('id', id);
      if (er) throw er;
      toast('Draft put into the letter. Check every [confirm: …], [Tab ?], fact and citation.');
      render(el, [id], { setTitle });
    }
    drawFiles(); drawChat();
  });

  // ── Output ──
  const fileBase = () => `${L.number} ${title}`.replace(/[\\/:*?"<>|]+/g, ' ').trim();
  el.querySelector('#print').onclick = async () => {
    const r = checkLetter(d, L.type, { knownNames: knownNames() });
    const banner = L.status === 'draft' ? `DRAFT — not finalized${r.issues.some((i) => i.level === 'error') ? ' · has items to fix' : ''}` : '';
    (await import('./agreement.js')).printDoc(letterHtml(d, L.type, ctx(true)), fileBase(), banner);
  };
  el.querySelector('#word').onclick = () => {
    const html = letterHtml(d, L.type, ctx(true)).replace(/class="ph"/g, '');
    const doc = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>${esc(fileBase())}</title>
      <style>@page WordSection1{size:8.5in 11.0in;margin:0.9in 0.9in 0.9in 0.9in}div.WordSection1{page:WordSection1}</style></head><body><div class="WordSection1">${html}</div></body></html>`;
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿', doc], { type: 'application/msword' })); a.download = fileBase() + '.doc'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  el.querySelector('#final')?.addEventListener('click', async () => {
    const r = checkLetter(d, L.type, { knownNames: knownNames() });
    const errs = r.issues.filter((i) => i.level === 'error');
    modal({ title: 'Finalize and sign this letter', body: `${errs.length ? `<div class="alert err" style="margin-bottom:10px">${errs.length} item${errs.length > 1 ? 's' : ''} still to fix:<ul style="margin:6px 0 0 18px">${errs.slice(0, 6).map((i) => `<li>${esc(i.where)}: ${esc(i.msg)}</li>`).join('')}</ul></div>` : '<div class="alert ok" style="margin-bottom:10px">No items to fix.</div>'}
      <p>The letter is locked and signed by <b>${esc(draftSigner.name || '')}, ${esc(draftSigner.credentials)}</b>${mine?.signature ? ' with your saved handwritten signature' : ' (name printed in script — no saved handwritten signature)'}. You can reopen it later; that is recorded in the audit log.</p>
      <label class="row" style="gap:8px;margin-top:10px;align-items:flex-start"><input type="checkbox" id="ok1" style="margin-top:3px"><span>I have reviewed the facts with the client, checked every citation, and the enclosures match the package.</span></label>`,
      actions: [{ label: 'Cancel' }, { label: 'Finalize & sign', cls: 'btn-primary', onClick: async (m) => {
        if (!m.querySelector('#ok1').checked) throw new Error('Please confirm the review first.');
        clearTimeout(timer);
        d.signed = { ...draftSigner, signature: mine?.signature || '', at: new Date().toISOString() };
        const { error: er } = await db.from('submission_letters').update({ data: d, title, status: 'final' }).eq('id', id);
        if (er) { delete d.signed; throw er; }
        toast('Letter finalized'); render(el, [id], { setTitle });
      } }] });
  });
  el.querySelector('#reopen')?.addEventListener('click', async () => {
    if (!(await confirmBox('Reopen this letter?', 'It becomes an editable draft again and the signature is removed until you finalize it again.', 'Reopen'))) return;
    delete d.signed;
    const { error: er } = await db.from('submission_letters').update({ status: 'draft', data: d }).eq('id', id);
    if (er) return fail(er);
    render(el, [id], { setTitle });
  });
  el.querySelector('#del')?.addEventListener('click', async () => {
    if (!(await confirmBox('Delete this draft?', 'This can’t be undone.', 'Delete', true))) return;
    const { error: er } = await db.from('submission_letters').delete().eq('id', id);
    if (er) return fail(er);
    toast('Draft deleted'); location.hash = `#/contacts/${L.contact_id}`;
  });

  // ── Letterhead editor: double-click the letterhead on the letter ──
  pv.addEventListener('dblclick', (e) => { if (!locked && e.target.closest('[data-lh]')) { window.getSelection()?.removeAllRanges(); editLetterhead(); } });
  function editLetterhead() {
    const std = defaultLetterhead(org || {});
    let lh = { ...std, ...(d.letterhead || org?.letterhead || {}) };
    const mayDefault = can('settings.manage');
    const seg = (k, opts) => `<div class="lh-seg" data-seg="${k}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" class="${String(lh[k]) === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    const mm = modal({ title: 'Edit letterhead', wide: true,
      body: `<style>.lh-seg{display:inline-flex;border:1px solid var(--line);border-radius:9px;overflow:hidden}.lh-seg button{border:0;background:#fff;padding:6px 12px;font:inherit;font-size:13px;cursor:pointer;color:#344054}
        .lh-seg button+button{border-left:1px solid var(--line)}.lh-seg button.on{background:var(--navy);color:#fff}.lh-pv{border:1px dashed #D9CBA8;border-radius:10px;background:#fff;overflow:auto;margin-bottom:12px}
        .lh-pv .sl{padding:18px 26px 4px}.lh-g{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.lh-g input[type=range]{width:100%}</style>
        <div class="lh-pv" id="lhPv"></div>
        <div class="field"><label>Business name</label><input class="input" id="lhName" value="${esc(lh.name)}"></div>
        <div class="field"><label>Lines under the name (one per line)</label><textarea class="input" id="lhLines" rows="5">${esc(lh.lines)}</textarea></div>
        <div class="row" style="gap:18px;flex-wrap:wrap;margin-bottom:10px">
          <div><label style="display:block;font-size:12.5px;font-weight:600;margin-bottom:4px">Align text</label>${seg('align', [['left', '⇤ Left'], ['center', '↔ Centre'], ['right', 'Right ⇥']])}</div>
          <div><label style="display:block;font-size:12.5px;font-weight:600;margin-bottom:4px">Logo</label>${seg('logo', [['left', 'Left'], ['top', 'Above'], ['right', 'Right'], ['none', 'Hide']])}</div></div>
        <div class="lh-g"><div class="field"><label>Logo size <span id="lsV"></span></label><input type="range" id="lhLs" min="50" max="200" step="2" value="${lh.logo_size}"></div>
          <div class="field"><label>Name size <span id="nsV"></span></label><input type="range" id="lhNs" min="10" max="28" step="0.5" value="${lh.name_size}"></div>
          <div class="field"><label>Line size <span id="tsV"></span></label><input type="range" id="lhTs" min="7" max="14" step="0.5" value="${lh.line_size}"></div></div>
        <p class="dk-muted" style="font-size:12.5px;margin:4px 0 0"><b>Save for this letter</b> changes only this letter.${mayDefault ? ' <b>Save for all letters</b> makes it the standard letterhead for every submission letter (letters with their own letterhead keep it).' : ''}</p>`,
      actions: [{ label: 'Cancel' }, { label: 'Reset to standard', onClick: () => { lh = { ...std, ...(org?.letterhead || {}) }; fill(); return false; } },
        ...(mayDefault ? [{ label: 'Save for all letters', onClick: async () => {
          const { error: er } = await db.from('org_settings').update({ letterhead: lh }).eq('id', 1);
          if (er) throw er;
          org.letterhead = lh; delete d.letterhead; changed(); toast('Letterhead saved for all letters');
        } }] : []),
        { label: 'Save for this letter', cls: 'btn-primary', onClick: () => { d.letterhead = lh; changed(); toast('Letterhead updated'); } }] });
    const m = mm.el, $ = (q) => m.querySelector(q);
    const draw = () => {
      $('#lhPv').innerHTML = `<div class="sl" style="font-family:Arial,Helvetica,sans-serif;color:#1C2333">${letterheadHtml({ org, logo: LOGO(), letterhead: lh })}</div>`;
      $('#lsV').textContent = lh.logo_size + 'px'; $('#nsV').textContent = lh.name_size + 'pt'; $('#tsV').textContent = lh.line_size + 'pt';
    };
    const fill = () => {
      $('#lhName').value = lh.name; $('#lhLines').value = lh.lines; $('#lhLs').value = lh.logo_size; $('#lhNs').value = lh.name_size; $('#lhTs').value = lh.line_size;
      m.querySelectorAll('[data-seg]').forEach((g) => g.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === String(lh[g.dataset.seg]))));
      draw();
    };
    m.addEventListener('input', (e) => {
      const id = e.target.id;
      if (id === 'lhName') lh.name = e.target.value; else if (id === 'lhLines') lh.lines = e.target.value;
      else if (id === 'lhLs') lh.logo_size = +e.target.value; else if (id === 'lhNs') lh.name_size = +e.target.value; else if (id === 'lhTs') lh.line_size = +e.target.value;
      else return;
      draw();
    });
    m.addEventListener('click', (e) => { const b = e.target.closest('[data-seg] button'); if (!b) return; lh[b.closest('[data-seg]').dataset.seg] = b.dataset.v; fill(); });
    draw();
  }

  refresh();
}
