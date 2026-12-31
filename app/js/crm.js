// Shared CRM forms: log activity, deal editor, case editor.
import { db, state, esc, icon, avatarHtml, modal, confirmBox, toast, staffOptions, today, callFn } from './core.js';
import { money, itemsList, contactsList, contactOptions } from './fin.js';
import { RULES, checkAppNo, checkUci, suggestOffice, COUNTRIES, IN_CANADA, ALL_OFFICES } from './ircc-rules.js';

export const ACT_TYPES = [['call', 'Call', 'phone'], ['email', 'Email', 'mail'], ['meeting', 'Meeting', 'calendar'], ['whatsapp', 'WhatsApp', 'phone'], ['sms', 'Text message', 'phone'], ['note', 'Note', 'note']];
export const ACT_LABEL = Object.fromEntries(ACT_TYPES.map(([k, l]) => [k, l]));
export const ACT_ICON = Object.fromEntries(ACT_TYPES.map(([k, , i]) => [k, i]));
export const DEAL_STAGES = [['qualified', 'Qualified'], ['consultation', 'Consultation'], ['proposal', 'Proposal sent'], ['negotiation', 'Agreement pending'], ['won', 'Won'], ['lost', 'Lost']];
export const DEAL_LABEL = Object.fromEntries(DEAL_STAGES);
export const CASE_STATUS = [['open', 'Open'], ['in_progress', 'Preparing'], ['submitted', 'Submitted to IRCC'], ['decision_pending', 'Awaiting decision'],
  ['approved', 'Approved'], ['refused', 'Refused'], ['withdrawn', 'Withdrawn'], ['closed', 'Closed']];
export const CASE_LABEL = Object.fromEntries(CASE_STATUS);
const CASE_CLS = { open: 'b-blue', in_progress: 'b-gold', submitted: 'b-navy', decision_pending: 'b-AMBER', approved: 'b-GREEN', refused: 'b-RED', withdrawn: '', closed: '' };
export const caseBadge = (s) => `<span class="badge ${CASE_CLS[s] || ''}">${esc(CASE_LABEL[s] || s)}</span>`;
export const dealBadge = (s) => `<span class="badge ${s === 'won' ? 'b-GREEN' : s === 'lost' ? 'b-RED' : 'b-gold'}">${esc(DEAL_LABEL[s] || s)}</span>`;
export const APP_TYPES = ['Spousal Sponsorship', 'Parent/Grandparent Sponsorship', 'Express Entry PR', 'Provincial Nominee (AAIP)', 'Work Permit', 'Work Permit Extension',
  'Study Permit', 'Study Permit Extension', 'Visitor Visa (TRV)', 'Super Visa', 'Visitor Record', 'PR Card Renewal', 'Citizenship', 'Refugee Claim', 'PRRA / H&C',
  'Restoration of Status', 'LMIA (Employer)', 'Private Refugee Sponsorship', 'Refusal / Reconsideration', 'IRB Appeal (IAD/RAD)', 'Other'];

const changed = () => window.dispatchEvent(new Event('crm-changed'));

export function logActivity({ contactId, companyId, dealId, type = 'call' } = {}) {
  const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  modal({
    title: 'Log activity',
    body: `<div class="seg" id="atype" style="margin-bottom:14px;flex-wrap:wrap">${ACT_TYPES.map(([k, l]) => `<button type="button" data-k="${k}" class="${k === type ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="row-2"><div class="field"><label>Direction</label><select class="input" id="dir"><option value="outbound">Outbound (we contacted them)</option><option value="inbound">Inbound (they contacted us)</option></select></div>
      <div class="field"><label>When</label><input class="input" type="datetime-local" id="when" value="${now}"></div></div>
      <div class="field"><label>Subject</label><input class="input" id="subj" placeholder="e.g. Discussed spousal sponsorship options"></div>
      <div class="field"><label>Details</label><textarea class="input" id="body" placeholder="What was discussed, advice given, next steps"></textarea></div>
      <div class="row-2"><div class="field"><label>Outcome</label><select class="input" id="out"><option value="">—</option><option>Connected</option><option>Left voicemail</option><option>No answer</option><option>Booked consultation</option><option>Sent information</option><option>Follow-up needed</option><option>Not interested</option></select></div>
      <div class="field"><label>Duration (minutes)</label><input class="input" type="number" id="dur" min="0"></div></div>
      <label class="row" style="gap:8px"><input type="checkbox" id="fu"> Create a follow-up task for <input class="input" type="date" id="fud" value="${new Date(Date.now() + 2 * 86400000).toLocaleDateString('en-CA')}" style="width:160px"></label>`,
    onOpen: (m) => { m.querySelector('#atype').onclick = (e) => { if (e.target.dataset.k) { type = e.target.dataset.k; m.querySelectorAll('#atype button').forEach((b) => b.classList.toggle('on', b.dataset.k === type)); } }; },
    actions: [{ label: 'Cancel' }, { label: 'Save activity', cls: 'btn-primary', onClick: async (m) => {
      const subj = m.querySelector('#subj').value.trim(), body = m.querySelector('#body').value.trim();
      if (!subj && !body) throw new Error('Add a subject or details.');
      const { error } = await db.from('activities').insert({ type, direction: type === 'note' ? null : m.querySelector('#dir').value, subject: subj || null, body: body || null,
        outcome: m.querySelector('#out').value || null, duration_min: Number(m.querySelector('#dur').value) || null, occurred_at: new Date(m.querySelector('#when').value).toISOString(),
        contact_id: contactId || null, company_id: companyId || null, deal_id: dealId || null, author_id: state.profile.id });
      if (error) throw error;
      if (m.querySelector('#fu').checked) {
        await db.from('tasks').insert({ title: `Follow up: ${subj || ACT_LABEL[type]}`, due_date: m.querySelector('#fud').value, contact_id: contactId || null,
          assigned_to: state.profile.id, created_by: state.profile.id });
      }
      if (contactId) await db.from('contacts').update({ stage: 'contacted' }).eq('id', contactId).eq('stage', 'new');
      toast('Activity logged'); changed(); window.dispatchEvent(new Event('refresh-counts'));
    } }],
  });
}

export async function editDeal(deal = {}, { contactId } = {}) {
  const [items, contacts, { data: companies }] = await Promise.all([itemsList(), contactsList(), db.from('companies').select('id, name').order('name')]);
  modal({
    title: deal.id ? 'Edit deal' : 'New deal',
    body: `<div class="field"><label>Deal name</label><input class="input" id="t" value="${esc(deal.title || '')}" placeholder="e.g. Spousal sponsorship — Haile family"></div>
      <div class="row-2"><div class="field"><label>Client</label><select class="input" id="c">${contactOptions(contacts, deal.contact_id || contactId)}</select></div>
      <div class="field"><label>Company (employer)</label><select class="input" id="co"><option value="">None</option>${(companies || []).map((x) => `<option value="${x.id}" ${x.id === deal.company_id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div></div>
      <div class="row-2"><div class="field"><label>Service</label><select class="input" id="it"><option value="">—</option>${items.map((i) => `<option value="${i.id}" data-p="${i.unit_price}" ${i.id === deal.item_id ? 'selected' : ''}>${esc(i.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Value (CAD)</label><input class="input" type="number" step="0.01" id="v" value="${deal.value ?? ''}"></div></div>
      <div class="row-2"><div class="field"><label>Stage</label><select class="input" id="s">${DEAL_STAGES.map(([k, l]) => `<option value="${k}" ${k === (deal.stage || 'qualified') ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field"><label>Expected close</label><input class="input" type="date" id="ec" value="${deal.expected_close || ''}"></div></div>
      <div class="row-2"><div class="field"><label>Owner</label><select class="input" id="o">${staffOptions(deal.owner_id || state.profile.id)}</select></div>
      <div class="field" id="lrw"><label>Lost reason</label><input class="input" id="lr" value="${esc(deal.lost_reason || '')}"></div></div>`,
    onOpen: (m) => {
      m.querySelector('#it').onchange = (e) => { const p = e.target.selectedOptions[0]?.dataset.p; if (p && !m.querySelector('#v').value) m.querySelector('#v').value = p; };
      const s = m.querySelector('#s'), f = () => (m.querySelector('#lrw').style.visibility = s.value === 'lost' ? 'visible' : 'hidden'); s.onchange = f; f();
    },
    actions: [
      ...(deal.id ? [{ label: 'Delete', cls: 'btn-danger', onClick: async () => { const { error } = await db.from('deals').delete().eq('id', deal.id); if (error) throw error; toast('Deal deleted'); changed(); } }] : []),
      { label: 'Cancel' },
      { label: 'Save deal', cls: 'btn-primary', onClick: async (m) => {
        const row = { title: m.querySelector('#t').value.trim(), contact_id: m.querySelector('#c').value || null, company_id: m.querySelector('#co').value || null,
          item_id: m.querySelector('#it').value || null, value: Number(m.querySelector('#v').value || 0), stage: m.querySelector('#s').value,
          expected_close: m.querySelector('#ec').value || null, owner_id: m.querySelector('#o').value || null, lost_reason: m.querySelector('#lr').value || null };
        if (!row.title) throw new Error('Name the deal.');
        if (!row.contact_id) throw new Error('Choose a client.');
        const { error } = deal.id ? await db.from('deals').update(row).eq('id', deal.id) : await db.from('deals').insert({ ...row, created_by: state.profile.id });
        if (error) throw error;
        if (row.stage === 'won') await db.from('contacts').update({ stage: 'retained' }).eq('id', row.contact_id);
        toast('Deal saved'); changed();
      } }],
  });
}

// Form label with an icon (the navy-headed form style, .nf in app.css): L(icon, text, required, hint)
const L = (ic, text, req, sub) => `<label>${icon(ic)}<span>${text}${req ? ' <em class="nf-req">*</em>' : ''}${sub ? `<small>${sub}</small>` : ''}</span></label>`;
export async function editCase(c = {}, { contactId } = {}) {
  const contacts = await contactsList();
  modal({
    title: c.id ? `Edit Case ${c.case_number}` : 'Open a New Case', icon: c.id ? 'briefcase' : 'folder',
    sub: c.id ? 'Update the case details and IRCC numbers.' : 'Create a new immigration case and capture key details.',
    body: `<div class="nf">
      <div class="row-2"><div class="field">${L('users', 'Client', 1)}<select class="input" id="cl" ${c.id ? 'disabled' : ''}>${contactOptions(contacts, c.contact_id || contactId)}</select></div>
      <div class="field">${L('layers', 'Application type', 1)}<select class="input" id="ty">${APP_TYPES.map((t) => `<option ${t === c.application_type ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>
      <div class="row-2"><div class="field">${L('file', 'Case title', 1)}<select class="input" id="tis"></select></div>
        <div class="field">${L('pen', 'Custom title (optional)', 0, 'Title as it will appear in the case list.')}<input class="input" id="ti" value="${esc(c.title || '')}" placeholder="e.g. Outland spousal sponsorship — sponsor & spouse"></div></div>
      <div class="cg-note" id="tyNote" hidden></div>
      <div class="field" id="pgF" hidden>${L('route', 'IRCC program', 0, 'Opens the eligibility, admissibility, document and form lists for this program.')}<select class="input" id="pg"></select></div>
      <div class="row-2"><div class="field">${L('pulse', 'Status', 1)}<select class="input" id="st">${CASE_STATUS.map(([k, l]) => `<option value="${k}" ${k === (c.status || 'open') ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field">${L('flag', 'Priority')}<div class="nf-in"><i class="nf-dot" id="prDot"></i><select class="input" id="pr">${['normal', 'high', 'urgent', 'low'].map((p) => `<option value="${p}" ${p === (c.priority || 'normal') ? 'selected' : ''}>${p[0].toUpperCase() + p.slice(1)}</option>`).join('')}</select></div></div></div>
      <div class="row-2"><div class="field">${L('user', 'Assigned to')}<div class="nf-in"><span class="nf-av" id="asAv"></span><select class="input" id="as">${staffOptions(c.assigned_to || state.profile.id)}</select></div></div>
      <div class="field">${L('calendar', 'Key deadline')}<input class="input" type="date" id="dl" value="${c.deadline || ''}"></div></div>
      <div class="row-2"><div class="field">${L('checksq', 'Submitted on')}<input class="input" type="date" id="so" value="${c.submitted_on || ''}"></div>
      <div class="field">${L('award', 'Decision on')}<input class="input" type="date" id="do" value="${c.decision_on || ''}"></div></div>
      <div class="row-2"><div class="field">${L('hash', 'IRCC application / file no.')}<input class="input" id="fn" value="${esc(c.ircc_file_number || '')}" autocomplete="off"><small class="cg-hint" id="fnH"></small></div>
      <div class="field">${L('idcard', 'UCI (client ID)')}<input class="input" id="uci" value="${esc(c.uci || '')}" inputmode="numeric" autocomplete="off"><small class="cg-hint" id="uciH"></small></div></div>
      <div class="row-2"><div class="field">${L('pin', 'Where the applicant lives now')}<select class="input" id="ctry"><option value="">Not recorded</option><option>${IN_CANADA}</option>${COUNTRIES.map((x) => `<option ${x === c.applicant_country ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
        <small class="cg-hint" id="natH"></small></div>
      <div class="field">${L('bank', 'Visa office / processing office')}<input class="input" id="vo" list="voList" value="${esc(c.visa_office || '')}" placeholder="Choose the applicant's country first"><datalist id="voList">${ALL_OFFICES.map((o) => `<option value="${esc(o)}">`).join('')}</datalist>
        <small class="cg-hint" id="voH"></small></div></div>
      <div class="nf-na"><div class="field">${L('clipboard', 'Next action')}<input class="input" id="na" value="${esc(c.next_action || '')}" placeholder="e.g. Send biometrics instruction letter to client"></div>
      <div class="field">${L('clock', 'Next action due')}<input class="input" type="date" id="nad" value="${c.next_action_on || ''}"></div></div>
      <div class="field">${L('note', 'Notes')}<textarea class="input" id="ds" rows="4" placeholder="Add relevant notes, updates, or reminders…">${esc(c.description || '')}</textarea></div></div>
      <style>.cg-hint{display:block;margin-top:4px;font-size:12px;color:#667085}.cg-hint.warn{color:#B54708;font-weight:600}.cg-hint.bad{color:#B42318;font-weight:700}
        .cg-note{background:#FFF8E8;border:1px solid #EBD39A;border-radius:10px;padding:8px 12px;font-size:12.5px;color:#3B2F12;margin:-4px 0 12px}
        .cg-use{border:0;background:none;color:#1849A9;font:inherit;font-weight:700;cursor:pointer;padding:0;text-decoration:underline}</style>`,
    onOpen: (m) => {
      // IRCC guidance: titles for the type, what the numbers look like, the visa office for where the applicant lives
      const $ = (q) => m.querySelector(q), ty = () => $('#ty').value;
      let person = {};
      const titles = () => {
        const r = RULES[ty()] || {}, list = r.titles || [], cur = $('#ti').value.trim();
        $('#tis').innerHTML = `<option value="">Choose a title…</option>${list.map((t) => `<option ${t === cur ? 'selected' : ''}>${esc(t)}</option>`).join('')}<option value="__own">Write my own</option>`;
        $('#tyNote').hidden = !(r.note || r.noIrcc); $('#tyNote').textContent = r.note || r.noIrcc || '';
      };
      const hint = (el, h) => { el.textContent = h.msg || ''; el.className = `cg-hint${h.msg && !h.ok ? ' bad' : h.msg && $(`#${el.id.replace('H', '')}`).value ? ' warn' : ''}`; };
      const appNo = () => hint($('#fnH'), checkAppNo($('#fn').value, ty()));
      const uci = () => hint($('#uciH'), checkUci($('#uci').value));
      const office = () => {
        const sug = suggestOffice(ty(), $('#ctry').value), h = $('#voH');
        h.className = 'cg-hint';
        h.innerHTML = sug ? `IRCC: ${esc(sug)}${$('#vo').value.trim() === sug ? ' ✓' : ` · <button type="button" class="cg-use" id="voUse">Use this</button>`}` : 'Choose where the applicant lives now to see the responsible office (IRCC list of visa offices).';
        $('#voUse')?.addEventListener('click', () => { $('#vo').value = sug; office(); });
      };
      const nat = () => { $('#natH').textContent = [person.citizenship && `Nationality: ${person.citizenship}`, person.country && `Address country: ${person.country}`].filter(Boolean).join(' · '); };
      const loadPerson = async () => {
        const id = $('#cl').value; if (!id) { person = {}; nat(); return; }
        const { data } = await db.from('contacts').select('citizenship, country').eq('id', id).maybeSingle(); person = data || {};
        if (!$('#ctry').value && person.country) $('#ctry').value = /^canada$/i.test(person.country) ? IN_CANADA : COUNTRIES.find((x) => x.toLowerCase() === String(person.country).toLowerCase()) || '';
        nat(); office();
      };
      $('#tis').onchange = () => { if ($('#tis').value === '__own') { $('#ti').focus(); return; } if ($('#tis').value) $('#ti').value = $('#tis').value; };
      $('#ty').onchange = () => { titles(); appNo(); office(); };
      $('#fn').oninput = appNo; $('#fn').onblur = () => { $('#fn').value = checkAppNo($('#fn').value, ty()).value; appNo(); };
      $('#uci').oninput = uci; $('#uci').onblur = () => { $('#uci').value = checkUci($('#uci').value).value; uci(); };
      $('#ctry').onchange = office; $('#vo').oninput = office; $('#cl').addEventListener('change', loadPerson);
      titles(); appNo(); uci(); loadPerson();
      import('./program-check.js').then(async ({ listPrograms, programOptions }) => { const l = await listPrograms(), dr = () => { $('#pg').innerHTML = programOptions(l, ty(), $('#pg').value || c.program || ''); }; dr(); $('#pgF').hidden = false; $('#ty').addEventListener('change', dr); }).catch(() => {});
      // Look: navy header, priority colour dot, the assignee's photo or initials, a tick on the main button
      const dot = () => { $('#prDot').style.background = { urgent: '#D92D20', high: '#F79009', normal: '#12B76A', low: '#98A2B3' }[$('#pr').value]; };
      const av = () => { const p = state.staff.find((x) => x.id === $('#as').value); $('#asAv').innerHTML = p ? avatarHtml(p, 'avatar nf-avi') : ''; $('#asAv').hidden = !p; };
      $('#pr').addEventListener('change', dot); $('#as').addEventListener('change', av); dot(); av();
      const ok = m.querySelector('.modal-f .btn-primary'); if (ok) ok.innerHTML = `${icon('check')} ${esc(ok.textContent)}`;
    },
    actions: [{ label: 'Cancel' }, { label: c.id ? 'Save case' : 'Open case', cls: 'btn-primary', onClick: async (m) => {
      const v = (s) => m.querySelector(s).value;
      const u = checkUci(v('#uci')), an = checkAppNo(v('#fn'), v('#ty'));
      if (!u.ok) throw new Error(u.msg);
      if (!an.ok) throw new Error(an.msg);
      m.querySelector('#uci').value = u.value; m.querySelector('#fn').value = an.value;
      const row = { title: v('#ti').trim() || v('#ty'), application_type: v('#ty'), status: v('#st'), priority: v('#pr'), assigned_to: v('#as') || null,
        deadline: v('#dl') || null, submitted_on: v('#so') || null, decision_on: v('#do') || null, ircc_file_number: v('#fn') || null, uci: v('#uci') || null, description: v('#ds') || null,
        visa_office: v('#vo').trim() || null, applicant_country: v('#ctry') || null, next_action: v('#na').trim() || null, next_action_on: v('#nad') || null, ...(m.querySelector('#pgF').hidden ? {} : { program: v('#pg') || null }) };
      if (!c.id && !v('#cl')) throw new Error('Choose a client.');
      if (row.status === 'submitted' && !row.submitted_on) row.submitted_on = today();
      const END = { refused: 'Refused', withdrawn: 'Withdrawn', closed: 'Closed' };
      if (c.id && END[row.status] && row.status !== c.status
        && !(await confirmBox(`Mark the case as ${END[row.status]}?`, `This ends the case: it leaves the active cases list${row.status === 'refused' ? ' and the refusal is recorded' : ''}. You can change the status back later.`, `Yes, ${END[row.status].toLowerCase()}`, true))) return false;
      const { data, error } = c.id ? await db.from('cases').update(row).eq('id', c.id).select('id').single()
        : await db.from('cases').insert({ ...row, contact_id: v('#cl'), created_by: state.profile.id }).select('id').single();
      if (error) throw error;
      if (!c.id) await db.from('contacts').update({ stage: 'retained' }).eq('id', v('#cl'));
      toast(c.id ? 'Case saved' : 'Case opened'); changed();
      if (row.status === 'approved' && c.status !== 'approved') import('./fx.js').then((f) => f.confetti({ message: 'Approved! Congratulations 🎉' })).catch(() => {});
      if (!c.id && row.program) { try { sessionStorage.setItem(`gi_case_tab_${data.id}`, 'check'); } catch { /* storage off */ } }
      if (!c.id) location.hash = `#/cases/${data.id}`;
    } }],
  });
}

export { money };

// ── Email a client from Microsoft 365 (my mailbox or the shared mailbox) ──
export const EMAIL_TEMPLATES = [
  ['', 'Blank email', ''],
  ['Your consultation with Graceful Immigration', 'Consultation confirmation',
    'Hello {first},\n\nThank you for booking a consultation with Graceful Immigration Consultant Inc. Your consultation is confirmed for [date and time] by [Zoom / Microsoft Teams]. The meeting link will be sent before the call.\n\nPayment: please call (403) 915-4230 to pay the consultation fee before the meeting.\n\nPlease have your passport and any letters from IRCC nearby during the call.'],
  ['Documents needed for your file', 'Request documents',
    'Hello {first},\n\nTo continue with your application, please send us the following documents:\n\n- [document 1]\n- [document 2]\n- [document 3]\n\nPlease scan each document in colour as a PDF. Do not send passports or identity documents by WhatsApp. Reply to this email or ask us for a secure upload link.\n\nIf you have any questions, call us at (403) 915-4230.'],
  ['Update on your application', 'Application update',
    'Hello {first},\n\nI wanted to give you an update on your file: [update].\n\nNext steps: [next steps].\n\nPlease let me know if you have any questions.'],
  ['Payment reminder', 'Payment reminder',
    'Hello {first},\n\nThis is a friendly reminder that [amount] is due for [milestone/invoice number]. You can pay by Interac e-Transfer to payments@gracefulimmigration.ca (please put the invoice number in the message) or by calling (403) 915-4230.\n\nThank you.'],
];

let commsStatus = null;
const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const addrs = (v) => String(v || '').split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
const badMsg = (bad) => bad.map((x) => /@(gmail|hotmail|outlook|yahoo|live|icloud)$/.test(x) ? `"${x}" is missing the ending (did you mean ${x}.com?)` : `"${x}" is not a complete email address`).join('; ');
// html(text): builds a formatted message from the text typed in the box (e.g. a receipt). files: attachments already prepared
// ({ name, contentType, contentBytes } base64), sent along with any the user adds.
export async function composeEmail({ contact = null, to = '', subject = '', body = '', onSent = null, html = null, files: preset = [] } = {}) {
  if (!commsStatus) commsStatus = await callFn('comms', { action: 'status' }).catch((e) => ({ error: e.message }));
  const st = commsStatus;
  const first = (contact?.full_name || '').split(' ')[0] || 'there';
  const txt2html = (t) => esc(t).split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
  const TB = [['block'], ['bold', 'Bold', 'bold'], ['italic', 'Italic', 'italic'], ['underline', 'Underline', 'underline'], ['|'], ['justifyLeft', 'Align left', 'alignl'], ['justifyCenter', 'Centre', 'alignc'], ['|'],
    ['insertUnorderedList', 'Bullets', 'ul'], ['insertOrderedList', 'Numbered list', 'ol'], ['|'], ['link', 'Add a link', 'link'], ['table', 'Insert a table', 'table'], ['|'], ['undo', 'Undo', 'undo'], ['redo', 'Redo', 'redo']];
  modal({
    title: contact ? `Email ${contact.full_name}` : 'New Email', wide: true, icon: 'mail',
    sub: contact ? 'Compose and send an email to your client.' : 'Compose and send an email from Outlook.',
    body: `<div class="nf">${!st.email ? `<div class="alert info">Email isn't connected to Microsoft 365 yet, so it can't be sent from here. The owner can connect it in <b>Business Settings → Integrations</b>.</div>` : ''}
      <div class="row-2"><div class="field">${L('userplus', 'From')}<select class="input" id="fr">
          <option value="me">${esc(state.profile.email)} (me)</option>${(st.mailboxes || []).filter((m) => m !== state.profile.email.toLowerCase()).map((m) => `<option value="shared">${esc(m)} (shared)</option>`).join('')}</select></div>
        <div class="field">${L('layers', 'Template')}<select class="input" id="tp">${EMAIL_TEMPLATES.map(([, l], i) => `<option value="${i}">${esc(i === 0 && body ? 'Message already prepared — keep it' : l)}</option>`).join('')}</select></div></div>
      <div class="row-2"><div class="field">${L('users', 'To', 1)}<input type="hidden" id="to" value="${esc(to || contact?.email || '')}">
          <div class="input nf-chips" id="toBox"><span id="toChips"></span><input id="toIn" placeholder="Add an address…" autocomplete="off" aria-label="To"></div>
          <div id="toSug" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px"></div><small id="toErr" style="display:none;color:#B42318;font-weight:600;margin-top:4px"></small>
          <small class="cg-hint">One or more: press Enter or a comma after each address.</small></div>
        <div class="field">${L('userplus', 'Cc <small class="nf-opt">(optional)</small>')}<input class="input" id="cc" placeholder="Separate addresses with commas"></div></div>
      <div class="row-2"><div class="field">${L('eyeoff', 'Bcc <small class="nf-opt">(optional)</small>')}<input class="input" id="bcc" placeholder="Separate addresses with commas"></div>
        <div class="field">${L('clip', 'Attachments <small class="nf-opt">(up to 3 MB total)</small>')}<label class="input nf-file"><input type="file" id="af" multiple><span class="nf-fbtn">${icon('clip')} Choose files</span><span id="afN">No file chosen</span></label>
          <div id="pre">${preset.map((f, i) => `<div class="row" data-pre="${i}" style="gap:6px;margin-top:6px;font-size:13px">${icon('file')} <b>${esc(f.name)}</b> <span class="dk-muted">attached · ${Math.max(1, Math.round(f.contentBytes.length * 0.75 / 1024))} KB</span><button type="button" class="btn btn-ghost btn-sm" data-unpre="${i}" aria-label="Remove attachment">${icon('x')}</button></div>`).join('')}</div></div></div>
      <div class="field">${L('file', 'Subject', 1)}<input class="input" id="su" value="${esc(subject)}" placeholder="Enter the email subject…"></div>
      <label class="nf-hi"><input type="checkbox" id="hi"> Mark as high importance <span>${icon('flag')}</span></label>
      <div class="field">${L('pen', 'Message', 1)}<div class="nf-rte"><div class="nf-tb" id="tb">${TB.map(([c, t, ic]) => c === '|' ? '<i></i>' : c === 'block'
          ? '<select id="blk" title="Text style"><option value="p">Paragraph</option><option value="h2">Heading</option><option value="h3">Small heading</option><option value="blockquote">Quote</option></select>'
          : `<button type="button" data-c="${c}" title="${t}" aria-label="${t}">${icon(ic)}</button>`).join('')}</div>
        <div class="nf-ed" id="bo" contenteditable="true" spellcheck="true" role="textbox" aria-multiline="true" aria-label="Message" data-ph="Type your message here…">${body ? txt2html(body) : ''}</div></div></div>
      <div class="nf-info">${icon('info')}<span>${html ? 'Sent in the Graceful letter format with the details below your message. ' : ''}Your email signature (set in My profile) is added automatically. The email is saved in Outlook Sent Items${contact ? ' and on this client\'s file' : ''}.</span></div></div>`,
    onOpen: (m) => {
      const $ = (q) => m.querySelector(q);
      // To: each address is a chip (× removes it); typing then Enter, comma or leaving the box adds it.
      const toEl = $('#to'), toIn = $('#toIn'), sug = $('#toSug');
      let list = addrs(toEl.value);
      const sync = () => { toEl.value = [...list, ...addrs(toIn.value)].join(', '); };
      const drawChips = () => {
        $('#toChips').innerHTML = list.map((x, i) => `<span class="nf-chip ${EMAIL_OK.test(x) ? '' : 'bad'}">${esc(x)}<button type="button" data-rm="${i}" aria-label="Remove ${esc(x)}">×</button></span>`).join('');
        sync(); drawSug();
      };
      const commit = () => { const add = addrs(toIn.value); if (!add.length) return; list = [...new Set([...list, ...add])]; toIn.value = ''; drawChips(); };
      m.commitTo = commit;
      const sugs = [...new Set([contact?.email, to].map((x) => String(x || '').trim().toLowerCase()).filter(Boolean))];
      function drawSug() {
        const cur = addrs(toEl.value);
        sug.innerHTML = sugs.filter((x) => !cur.includes(x)).map((x) => `<button type="button" class="btn btn-sm" data-add="${esc(x)}">${icon('plus')} ${esc(x)}${x === String(contact?.email || '').toLowerCase() ? ' (client)' : ''}</button>`).join('');
        const bad = cur.filter((x) => !EMAIL_OK.test(x)), err = $('#toErr');
        err.style.display = bad.length ? 'block' : 'none';
        err.textContent = bad.length ? badMsg(bad) : '';
      }
      toIn.addEventListener('keydown', (e) => {
        if (['Enter', ',', ';', 'Tab'].includes(e.key) && toIn.value.trim()) { e.preventDefault(); commit(); }
        else if (e.key === 'Backspace' && !toIn.value && list.length) { list.pop(); drawChips(); }
      });
      toIn.addEventListener('input', () => { if (/[,;\s]$/.test(toIn.value)) commit(); else { sync(); drawSug(); } });
      toIn.addEventListener('blur', commit);
      toIn.addEventListener('paste', () => setTimeout(commit));
      $('#toBox').onclick = (e) => { const b = e.target.closest('[data-rm]'); if (b) { list.splice(+b.dataset.rm, 1); drawChips(); } toIn.focus(); };
      sug.onclick = (e) => { const b = e.target.closest('[data-add]'); if (!b) return; list = [...new Set([...list, b.dataset.add])]; drawChips(); };
      drawChips();
      $('#af').onchange = () => { const f = [...$('#af').files]; $('#afN').textContent = f.length ? f.map((x) => x.name).join(', ') : 'No file chosen'; };
      m.querySelectorAll('[data-unpre]').forEach((b) => (b.onclick = () => { preset[+b.dataset.unpre] = null; b.closest('[data-pre]').remove(); }));
      // The message editor: a small toolbar over an editable box.
      const ed = $('#bo');
      $('#tb').addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
      $('#tb').onclick = (e) => {
        const b = e.target.closest('[data-c]'); if (!b) return; ed.focus();
        const c = b.dataset.c;
        if (c === 'link') { const u = prompt('Link address (https://…)'); if (u && /^(https?:|mailto:)/i.test(u.trim())) document.execCommand('createLink', false, u.trim()); return; }
        if (c === 'table') { document.execCommand('insertHTML', false, '<table style="border-collapse:collapse;margin:6px 0">' + '<tr>' + '<td style="border:1px solid #C9D1DE;padding:6px 10px;min-width:90px">&nbsp;</td>'.repeat(3) + '</tr>'.repeat(1) + ('<tr>' + '<td style="border:1px solid #C9D1DE;padding:6px 10px">&nbsp;</td>'.repeat(3) + '</tr>').repeat(2) + '</table><p><br></p>'); return; }
        document.execCommand(c, false, null);
      };
      $('#blk').onchange = (e) => { ed.focus(); document.execCommand('formatBlock', false, e.target.value); };
      $('#tp').onchange = (e) => {
        // A prepared message (e.g. a signing link) is only replaced after the user confirms.
        if (body && +e.target.value && !confirm('Replace the prepared message (and any link in it) with this template?')) { e.target.value = '0'; return; }
        const [s, , b] = EMAIL_TEMPLATES[+e.target.value];
        if (s) $('#su').value = s;
        if (b) ed.innerHTML = txt2html(b.replace(/\{first\}/g, first));
      };
      const ok = m.querySelector('.modal-f .btn-gold'); if (ok) ok.innerHTML = `${icon('send')} Send email`;
    },
    actions: [{ label: 'Cancel' }, { label: 'Send email', cls: 'btn-gold', onClick: async (m) => {
      if (!st.email) throw new Error('Email is not connected to Microsoft 365 yet.');
      m.commitTo?.();
      for (const k of ['to', 'cc', 'bcc']) {
        const all = addrs(m.querySelector(`#${k}`).value), bad = all.filter((x) => !EMAIL_OK.test(x));
        if (k === 'to' && !all.length) throw new Error('Add at least one address in To.');
        if (bad.length) { m.querySelector(k === 'to' ? '#toIn' : `#${k}`).focus(); throw new Error(`${k === 'to' ? 'To' : k === 'cc' ? 'Cc' : 'Bcc'}: ${badMsg(bad)}`); }
        if (all.length > 10) throw new Error(`${k.toUpperCase()}: up to 10 addresses.`);
      }
      const ed = m.querySelector('#bo'), text = ed.innerText.replace(/\n{3,}/g, '\n\n').trim();
      if (!m.querySelector('#su').value.trim() && !confirm('There is no subject. Send anyway?')) return false;
      if (!text) throw new Error('Write a message.');
      if (/\[[^\]]+\]/.test(text) && !confirm('The message still has [placeholders] in square brackets. Send anyway?')) return false;
      const files = [...m.querySelector('#af').files];
      const ready = preset.filter(Boolean);
      if (files.reduce((n, f) => n + f.size, 0) + ready.reduce((n, f) => n + f.contentBytes.length * 0.75, 0) > 3 * 1024 * 1024) throw new Error('Attachments are larger than 3 MB in total. Share big files another way.');
      const added = await Promise.all(files.map((f) => new Promise((res, rej) => {
        const fr = new FileReader(); fr.onerror = () => rej(new Error(`Could not read ${f.name}`));
        fr.onload = () => res({ name: f.name, contentType: f.type || 'application/octet-stream', contentBytes: String(fr.result).split(',')[1] || '' });
        fr.readAsDataURL(f);
      })));
      const attachments = [...ready, ...added];
      // Formatting from the editor is kept (the server strips anything active); letter-format emails wrap the plain text.
      const r = await callFn('comms', { action: 'send', contact_id: contact?.id || null, from: m.querySelector('#fr').value,
        to: m.querySelector('#to').value, cc: m.querySelector('#cc').value, bcc: m.querySelector('#bcc').value, subject: m.querySelector('#su').value, body: text,
        html: html ? html(text) : `<style>p{margin:0 0 12px}</style>${ed.innerHTML}`,
        attachments, importance: m.querySelector('#hi').checked ? 'high' : 'normal' });
      toast(`Email sent from ${r.from}`); changed(); onSent?.(r);
    } }],
  });
}

// ── Appointments & client document expiry dates (dashboard widgets) ──
export const APPT_KINDS = [['consultation', 'Client consultation'], ['document_review', 'Document review'], ['follow_up', 'Follow-up meeting'], ['hearing', 'IRB hearing / interview'], ['other', 'Other']];
export const APPT_LABEL = Object.fromEntries(APPT_KINDS);
export const DOC_TYPES = ['Passport', 'Work permit', 'Study permit', 'Visitor record', 'Temporary resident visa', 'PR card', 'Medical exam', 'Police certificate', 'Biometrics', 'Language test', 'ECA report', 'Other'];
const localInput = (d) => new Date(new Date(d).getTime() - new Date(d).getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export async function editAppointment(a = {}, { contactId } = {}) {
  const contacts = await contactsList();
  const start = a.starts_at ? localInput(a.starts_at) : localInput(Math.ceil(Date.now() / 3600000) * 3600000 + 86400000);
  const mins = a.starts_at && a.ends_at ? Math.round((new Date(a.ends_at) - new Date(a.starts_at)) / 60000) : 60;
  modal({
    title: a.id ? 'Edit appointment' : 'New appointment',
    body: `<div class="field"><label>Client</label><select class="input" id="c">${contactOptions(contacts, a.contact_id || contactId, '— No client —')}</select></div>
      <div class="row-2"><div class="field"><label>Type</label><select class="input" id="k">${APPT_KINDS.map(([k, l]) => `<option value="${k}" ${k === (a.kind || 'consultation') ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field"><label>Topic</label><input class="input" id="t" value="${esc(a.title || '')}" placeholder="e.g. PR eligibility assessment"></div></div>
      <div class="row-2"><div class="field"><label>Starts</label><input class="input" type="datetime-local" id="s" value="${start}"></div>
      <div class="field"><label>Length</label><select class="input" id="m">${[15, 30, 45, 60, 90, 120].map((n) => `<option value="${n}" ${n === mins ? 'selected' : ''}>${n} minutes</option>`).join('')}</select></div></div>
      <div class="row-2"><div class="field"><label>Where</label><select class="input" id="l">${['Zoom', 'Microsoft Teams', 'Phone', 'In person', 'IRB virtual hearing'].map((x) => `<option ${x === (a.location || 'Zoom') ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div class="field"><label>Meeting link (optional)</label><input class="input" id="u" value="${esc(a.meeting_link || '')}" placeholder="https://"></div></div>
      <div class="field"><label>Notes</label><textarea class="input" id="n">${esc(a.notes || '')}</textarea></div>`,
    actions: [
      ...(a.id ? [{ label: 'Delete', cls: 'btn-danger', onClick: async () => { if (!confirm('Delete this appointment?')) return false; const { error } = await db.from('appointments').delete().eq('id', a.id); if (error) throw error; toast('Appointment deleted'); changed(); } }] : []),
      { label: 'Cancel' },
      { label: 'Save', cls: 'btn-primary', onClick: async (m) => {
        const v = (s) => m.querySelector(s).value;
        const startsAt = new Date(v('#s'));
        if (isNaN(startsAt)) throw new Error('Choose a start date and time.');
        const kind = v('#k');
        const row = { contact_id: v('#c') || null, kind, title: v('#t').trim() || APPT_LABEL[kind], starts_at: startsAt.toISOString(),
          ends_at: new Date(startsAt.getTime() + Number(v('#m')) * 60000).toISOString(), location: v('#l'), meeting_link: v('#u').trim() || null, notes: v('#n').trim() || null };
        if (row.meeting_link && !/^https:\/\//i.test(row.meeting_link)) throw new Error('The meeting link must start with https://');
        const { error } = a.id ? await db.from('appointments').update(row).eq('id', a.id) : await db.from('appointments').insert({ ...row, assigned_to: state.profile.id });
        if (error) throw error; toast('Appointment saved'); changed();
      } }],
  });
}

export async function editKeyDate(k = {}, { contactId } = {}) {
  const contacts = await contactsList();
  modal({
    title: k.id ? 'Edit document date' : 'Track a document expiry',
    body: `<div class="field"><label>Client</label><select class="input" id="c">${contactOptions(contacts, k.contact_id || contactId)}</select></div>
      <div class="row-2"><div class="field"><label>Document</label><select class="input" id="d">${DOC_TYPES.map((x) => `<option ${x === k.doc_type ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div class="field"><label>Expires on</label><input class="input" type="date" id="e" value="${esc(k.expires_on || '')}"></div></div>
      <div class="field"><label>Notes</label><input class="input" id="n" value="${esc(k.notes || '')}" placeholder="e.g. apply for extension 90 days before"></div>`,
    actions: [
      ...(k.id ? [{ label: 'Delete', cls: 'btn-danger', onClick: async () => { const { error } = await db.from('key_dates').delete().eq('id', k.id); if (error) throw error; toast('Removed'); changed(); } }] : []),
      { label: 'Cancel' },
      { label: 'Save', cls: 'btn-primary', onClick: async (m) => {
        const row = { contact_id: m.querySelector('#c').value, doc_type: m.querySelector('#d').value, expires_on: m.querySelector('#e').value, notes: m.querySelector('#n').value.trim() || null };
        if (!row.contact_id) throw new Error('Choose a client.');
        if (!row.expires_on) throw new Error('Enter the expiry date.');
        const { error } = k.id ? await db.from('key_dates').update(row).eq('id', k.id) : await db.from('key_dates').insert(row);
        if (error) throw error; toast('Document date saved'); changed();
      } }],
  });
}
