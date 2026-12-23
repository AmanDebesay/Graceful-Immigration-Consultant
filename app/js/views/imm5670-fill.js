// Review and fill IRCC's IMM 5670 (Sponsorship Undertaking and Settlement Plan, Groups of Five). The draft starts from
// the client file (the client as principal applicant, sponsors joined to the file as group members). The owner can let
// the AI read the client file, documents and pasted text to fill or improve the answers (AI with client data is
// owner-only). Every answer is checked here; Approve fills IRCC's official PDF and saves it in the client's OneDrive.
// Totals follow the form's own rules (the form recalculates them in Adobe). Group members sign in Adobe.
import { db, state, can, esc, icon, fmtDateTime, toast, fail, callFn, confirmBox, staffName } from '../core.js';

export const NEEDS = [
  'Ensure transportation is available to and from appointments and activities', 'Arrange interpreter services (if applicable)', 'Make child care arrangements (if applicable)',
  'Update the refugees’ contact information with IRCC as required', 'Review and update the Settlement Plan as required',
  'Contingency plan for family members who may arrive later under the One Year Window (if applicable)',
  'Review NAT details and any special needs identified', 'Confirm that sponsorship residency requirements continue to be met', 'Ensure plans are in place for housing',
  'Meet the refugee(s) at the airport and provide transportation to the final destination', 'Apply for the provincial/territorial health plan and the IFHP, and register with the IFHP portal',
  'Apply for SIN, Canada Child Benefit (if applicable) and other federal/provincial programs', 'Adequate clothing (incl. winter), food staples, linens, household needs and furniture; help with shopping',
  'Referrals and information on primary health care for immediate health or dental issues', 'Referrals for counselling or other mental health services, help making appointments',
  'Basic household orientation (phone, equipment, fire alarms, emergency contacts)', 'General orientation (public transportation, neighbourhood, banking, shopping, rights and responsibilities)',
  'Ensure the refugee(s) have a cell phone or landline and internet', 'School registration and requirements; register school-aged children',
  'Update the refugees’ contact information with IRCC (temporary and permanent addresses)',
  'Detailed orientation (financial literacy, budgeting, bills, rent, community services, health care)', 'Connect the refugee(s) to settlement services in their community',
  'Help the refugee(s) get a language assessment (if applicable)', 'Help with skills and credentials assessment (if applicable)', 'Help find a family physician and dentist',
  'Connect to community programs, groups, activities or events', 'Follow up with IRCC on the PR card if not yet received',
  'Help identify options for employment, continued language classes and education/vocational programs',
  'Verify documents (SIN, PR cards, health cards) and that the Canada Child Benefit is received', 'Identify unmet service needs (IFH care, travel loan repayment, social assistance, permanent housing)',
  'Make sure they know IRCC-funded settlement services and help connect', 'Information on provincial social assistance, if needed',
  'Help move to new housing if required; subsidized housing information; start-up items', 'Verify access to the Canadian Dental Care Plan (if applicable)',
  'Remind them to file income taxes every year (CCB and CDCP)', 'Information on Canadian citizenship and how to apply',
];
const PERIODS = [[0, 'Ongoing over the sponsorship period'], [6, 'Pre-arrival, after the Notice of Arrival Transmission (NAT)'], [9, 'Arrival and first three weeks'],
  [20, '1–3 months after arrival'], [27, '4–6 months after arrival'], [28, '7–9 months after arrival'], [30, '10–12 months after arrival']];
// Needs whose "why it does not apply" box keeps its text in IRCC's form (for the others the form doesn't save it)
const WHY_KEPT = (i) => !(i >= 1 && i <= 8) && i !== 22;
const MIN_REQ = [0, 21400, 29900, 32000, 34100, 36300, 38100, 41100, 44100, 47100, 50100, 53100, 56100, 59100, 62100, 65100];
const MARITAL = ['Annulled Marriage', 'Common-Law', 'Divorced', 'Legally Separated', 'Married', 'Single', 'Widowed'];
const REL = [['1', 'Spouse or common-law partner'], ['2', 'Child under 22'], ['3', 'Child 22 or older'], ['4', 'Child of a dependent child (grandchild)']];
const START = [['household', 'Household items (window coverings, utensils, pots, cleaning products)'], ['furniture', 'Furniture (beds, mattresses, dining set, couches, lamps)'],
  ['linens', 'Linens (including bedding)'], ['food', 'Food staples (flour, sugar, rice, spices)'], ['clothing', 'Regular and seasonal clothing'],
  ['utility', 'Utility connection fees'], ['school', 'School fees and supplies (if applicable)']];
const MONTHLY = [['basic', 'Basic needs (food and incidentals)'], ['shelter', 'Shelter (housing, including utilities)'], ['transit', 'Monthly transit passes for everyone 18 or older'],
  ['comms', 'Communication allowance (phone and internet)']];
const INKIND = [['shelter', 'Shelter'], ['furniture', 'Furniture'], ['clothing', 'Clothing'], ['household', 'Household effects (kitchen supplies, cleaning products)'],
  ['linens', 'Linens'], ['school', 'School fees and supplies (if applicable)'], ['food', 'Food staples']];
const COUNTRIES = ["Afghanistan", "Albania", "Algeria", "Andorra", "Angola", "Antigua And Barbuda", "Argentina", "Armenia", "Australia", "Austria", "Azerbaijan", "Bahamas", "Bahrain", "Bangladesh", "Barbados", "Belarus", "Belgium", "Belize", "Benin", "Bhutan", "Bolivia", "Bosnia and Herzegovina", "Botswana", "Brazil", "Brunei Darussalam", "Bulgaria", "Burkina Faso", "Burma (Myanmar)", "Burundi", "Cabo Verde", "Cambodia", "Cameroon", "Canada", "Central African Republic", "Chad", "Chile", "China", "China (Hong Kong SAR)", "China (Macao SAR)", "Colombia", "Comoros", "Costa Rica", "Croatia", "Cuba", "Cyprus", "Czech Republic", "Democratic Rep. of Congo", "Denmark", "Djibouti", "Dominica", "Dominican Republic", "Ecuador", "Egypt", "El Salvador", "Equatorial Guinea", "Eritrea", "Estonia", "Eswatini", "Ethiopia", "Federated States of Micronesia", "Fiji", "Finland", "France", "Gabon", "Gambia", "Georgia", "Germany, Federal Republic Of", "Ghana", "Greece", "Grenada", "Guatemala", "Guinea", "Guinea-Bissau", "Guyana", "Haiti", "Honduras", "Hungary", "Iceland", "India", "Indonesia", "Iran", "Iraq", "Ireland", "Israel", "Italy", "Ivory Coast", "Jamaica", "Japan", "Jordan", "Kazakhstan", "Kenya", "Kiribati", "Korea, North (DPRK)", "Korea, South", "Kosovo", "Kuwait", "Kyrgyzstan", "Laos", "Latvia", "Lebanon", "Lesotho", "Liberia", "Libya", "Liechtenstein", "Lithuania", "Luxembourg", "Madagascar", "Malawi", "Malaysia", "Maldives", "Mali", "Malta", "Marshall Islands", "Mauritania", "Mauritius", "Mexico", "Moldova", "Monaco", "Mongolia", "Montenegro", "Morocco", "Mozambique", "Namibia", "Nauru", "Nepal", "Netherlands, The", "New Caledonia", "New Zealand", "Nicaragua", "Niger", "Nigeria", "North Macedonia, Republic Of", "Northern Mariana Islands", "Norway", "Oman", "Pakistan", "Palestinian Authority", "Panama", "Papua New Guinea", "Paraguay", "Peru", "Philippines", "Poland", "Portugal", "Qatar", "Republic of Congo", "Republic of Palau", "Romania", "Russia", "Rwanda", "Saint Kitts and Nevis", "Saint Lucia", "Samoa", "San Marino", "Sao Tome and Principe", "Saudi Arabia", "Senegal", "Serbia, Republic Of", "Seychelles", "Sierra Leone", "Singapore", "Slovakia", "Slovenia", "Solomon Islands", "Somalia", "South Africa, Republic Of", "South Sudan", "Spain", "Sri Lanka", "St. Vincent and the Grenadines", "Stateless", "Sudan", "Suriname", "Sweden", "Switzerland", "Syria", "Taiwan", "Tajikistan", "Tanzania", "Thailand", "Timor-Leste (Timor oriental)", "Togo", "Tonga", "Trinidad and Tobago", "Tunisia", "Türkiye", "Turkmenistan", "Tuvalu", "Uganda", "UK - Brit. Ntl. Overseas", "UK - Brit. overseas citizen", "UK - Brit. overseas terr.", "UK - British citizen", "Ukraine", "United Arab Emirates", "United States of America", "Uruguay", "Uzbekistan", "Vanuatu", "Vatican City State", "Venezuela", "Vietnam", "Western Sahara", "Yemen", "Zambia", "Zimbabwe"];

const fileName = (v) => `${['IMM5670', v.pa?.given, v.pa?.family].map((x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')).filter(Boolean).join('_').slice(0, 80)}.pdf`;
const money = (n) => `$${Math.round(n).toLocaleString('en-CA')}`;
const getP = (o, p) => p.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
function setP(o, p, val) {
  const ks = p.split('.'); let x = o;
  ks.slice(0, -1).forEach((k, i) => { if (x[k] == null || typeof x[k] !== 'object') x[k] = /^\d+$/.test(ks[i + 1]) ? [] : {}; x = x[k]; });
  x[ks[ks.length - 1]] = val;
}
/** Every answer present with the right shape (old drafts, AI answers). */
function shape(v) {
  v = v && typeof v === 'object' ? v : {};
  for (const k of ['members', 'fam', 'linked']) if (!Array.isArray(v[k])) v[k] = [];
  if (!v.pa || typeof v.pa !== 'object') v.pa = {};
  for (const k of ['start', 'monthly', 'inkind']) if (!v[k] || typeof v[k] !== 'object') v[k] = {};
  const n = Array.isArray(v.needs) ? v.needs : [];
  v.needs = NEEDS.map((_, i) => ({ on: !!n[i]?.on, who: n[i]?.who || '', why_not: n[i]?.why_not || '' }));
  while (v.members.length < 5) v.members.push({});
  return v;
}
function totals(v) {
  const n = (x) => Number(String(x || '').replace(/[^\d.]/g, '')) || 0;
  const size = (v.pa.family ? 1 : 0) + v.fam.filter((f) => f.family).length, minReq = MIN_REQ[Math.min(size, 15)] || 0;
  const startSum = START.reduce((a, [k]) => a + n(v.start[k]), 0), annual = MONTHLY.reduce((a, [k]) => a + n(v.monthly[k]) * 12, 0);
  const living = startSum + annual, inkind = INKIND.reduce((a, [k]) => a + n(v.inkind[k]), 0);
  const need = Math.max(living, minReq) - inkind, committed = v.members.reduce((a, m) => a + n(m.amount), 0) + n(v.trust);
  return { size, minReq, startSum, annual, living, inkind, need, committed, balance: committed - (need > 0 ? need : minReq) };
}
// flat list of "path = value" to see what the AI changed
const flat = (o, pre = '', out = {}) => { if (o && typeof o === 'object') { for (const [k, x] of Object.entries(o)) flat(x, pre ? `${pre}.${k}` : k, out); } else out[pre] = String(o ?? ''); return out; };

export async function render5670(el, d, { setTitle, reload } = {}) {
  setTitle?.(`IMM 5670 · ${d.contacts?.full_name || ''}`);
  const v = shape(structuredClone(d.values || {})), done = d.status === 'approved', edit = can('documents.upload') && d.status === 'review';
  const owner = state.profile?.role === 'owner';
  let changed = new Set(), aiFiles = [], aiOut = v._ai || null, savedAt = '', timer = null;
  // every change is saved by itself a moment later (and right after the AI fills the answers)
  const autosave = () => { if (!edit) return; clearTimeout(timer); const s1 = el.querySelector('#saved'); if (s1) s1.textContent = 'Saving…';
    timer = setTimeout(() => save().catch((e) => { const s2 = el.querySelector('#saved'); if (s2) s2.textContent = 'Not saved'; fail(e); }), 1200); };

  const dis = edit ? '' : 'disabled';
  const hl = (p) => (changed.has(p) ? ' ai-chg' : '');
  const inp = (p, label, { type = 'text', hint = '', ph = '', wide = false } = {}) => `<div class="field${wide ? ' wide' : ''}${hl(p)}"><label>${esc(label)}${hint ? ` <small class="dk-muted">${esc(hint)}</small>` : ''}</label>
    <input class="input" data-p="${p}" type="${type}" value="${esc(getP(v, p) ?? '')}" placeholder="${esc(ph)}" ${dis} maxlength="${wide ? 600 : 120}"></div>`;
  const sel = (p, label, opts, { blank = '—' } = {}) => `<div class="field${hl(p)}"><label>${esc(label)}</label><select class="input" data-p="${p}" ${dis}>
    <option value="">${blank}</option>${opts.map((o) => { const [k, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(k)}" ${String(getP(v, p) ?? '') === k ? 'selected' : ''}>${esc(l)}</option>`; }).join('')}</select></div>`;
  const person = (b) => `${inp(`${b}.family`, 'Family name', { hint: 'as on the passport' })}${inp(`${b}.given`, 'Given name(s)')}
    ${sel(`${b}.sex`, 'Gender', [['F', 'Female'], ['M', 'Male'], ['X', 'Another gender']])}${inp(`${b}.dob`, 'Date of birth', { type: 'date' })}
    ${inp(`${b}.birthplace`, 'Place and country of birth', { ph: 'City, Country' })}${sel(`${b}.marital`, 'Marital status', MARITAL)}
    ${sel(`${b}.cit`, 'Citizenship', COUNTRIES)}${sel(`${b}.cit2`, 'Other citizenship', COUNTRIES, { blank: 'None (N/A)' })}`;
  const del = (list, i, what) => (edit ? `<button class="btn btn-sm btn-ghost" data-del="${list}.${i}" title="Remove this ${what}">${icon('x')} Remove</button>` : '');

  function draw() {
    const t = totals(v);
    el.innerHTML = `${CSS}<div class="toolbar"><a class="btn btn-sm" href="#/contacts/${d.contact_id}">${icon('arrowL')} ${esc(d.contacts?.full_name || 'Client')}</a>
        ${d.cases ? `<a class="btn btn-sm" href="#/cases/${d.case_id}">${esc(d.cases.case_number)}</a>` : ''}<div class="grow"></div>
        ${edit ? `<span class="dk-muted" id="saved" style="font-size:12.5px;color:#E9D8AE">${savedAt ? `Saved ${savedAt}` : ''}</span><button class="btn btn-ghost" id="no">Not needed</button><button class="btn" id="sv">Save</button><button class="btn btn-gold" id="ok">${icon('check')} Approve &amp; create form</button>` : ''}</div>
      <div class="if-head"><div><span class="if-code">IMM 5670</span><h2>Sponsorship Undertaking and Settlement Plan · Groups of Five</h2><p>${esc(d.contacts?.full_name || '')}${d.edition ? ` · edition ${esc(d.edition)}` : ''}</p></div>
        <span class="badge ${done ? 'b-GREEN' : d.status === 'dismissed' ? '' : 'b-gold'}">${done ? 'Approved and saved' : d.status === 'dismissed' ? 'Not needed' : 'Waiting for your review'}</span></div>
      ${done ? `<div class="alert ok">${icon('check')} Saved in the client's OneDrive (Forms &amp; submissions) as <b>${esc(d.file_name || '')}</b>${d.approved_at ? ` · approved by ${esc(staffName(d.approved_by))} ${esc(fmtDateTime(d.approved_at))}` : ''}.
          <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-sm btn-gold" id="open">${icon('file')} Download to open in Adobe</button><button class="btn btn-sm" id="od">${icon('external')} Show in OneDrive</button></div>
          <small style="display:block;margin-top:6px">IRCC forms only display in Adobe Acrobat or Adobe Reader. In a browser they look blank or show "Please wait…", even though they are filled.</small></div>`
        : `<div class="alert info">${icon('sparkle')} Started from the client file. Complete and check every answer${owner ? ', or let the AI fill them from the file and your documents' : ''}, then <b>Approve</b>: IRCC's official form is filled and saved in the client's OneDrive as <b id="fn">${esc(fileName(v))}</b>. Open it in Adobe, check the totals, click <b>Validate</b>, and each group member signs section G.</div>`}

      ${owner && edit ? `<div class="card ai5670"><div class="card-h"><h3>${icon('sparkle')} Fill with AI</h3><small class="dk-muted">Reads this client's whole file, the people joined to it, and what you add here</small></div><div class="card-b">
        <div class="ai-drop" id="aiDrop">${icon('upload')} <b>Drop documents, or click to choose</b> <small class="dk-muted">Passports, the settlement plan, members' details, bank letters, emails. PDF, photos, Word, text. You can also paste images.</small><input type="file" id="aiIn" multiple hidden></div>
        <div id="aiFiles" class="ai-files"></div>
        <textarea class="input" id="aiText" rows="3" placeholder="Paste text (the group's plan, members' details, the refugee's information), or tell the AI what to do, e.g. 'members split the costs equally; Selam handles housing and the airport pick-up'"></textarea>
        <div class="row" style="gap:8px;margin-top:8px;align-items:center"><button class="btn btn-primary" id="aiGo">${icon('sparkle')} Read &amp; fill the answers</button><span class="dk-muted" id="aiState" style="font-size:12.5px"></span></div>
        <div id="aiRes">${aiOut ? aiResult() : ''}</div>
        <p class="dk-muted" style="font-size:12px;margin:8px 0 0">The documents and the client file go to the AI (Anthropic). Answers it changes are marked in yellow. Nothing is saved until you press Save or Approve.</p></div></div>` : ''}

      <div class="card"><div class="card-h"><h3>A · Group members</h3><small class="dk-muted">IRCC needs at least 5 members, each 18+, citizen or PR, living in the community of settlement</small></div><div class="card-b">
        ${v.members.filter((m) => m.family).length < 5 ? `<div class="alert warn" style="margin-bottom:10px">${icon('alert')} ${v.members.filter((m) => m.family).length} of at least 5 group members filled in.</div>` : ''}
        ${v.members.map((m, i) => `<div class="blk"><div class="blk-h"><b>Member ${i + 1}</b>${i >= 5 ? del('members', i, 'member') : ''}</div><div class="if-fields f4">
          ${inp(`members.${i}.family`, 'Family name')}${inp(`members.${i}.given`, 'Given name(s)')}${inp(`members.${i}.dob`, 'Date of birth', { type: 'date' })}${inp(`members.${i}.uci`, 'UCI (if known)')}
          ${inp(`members.${i}.rel`, 'Relationship to principal applicant', { hint: 'if any' })}${inp(`members.${i}.address`, 'Address (number and street)')}${inp(`members.${i}.apt`, 'Apt/unit')}${inp(`members.${i}.city`, 'City')}
          ${inp(`members.${i}.province`, 'Province', { ph: 'AB' })}${inp(`members.${i}.postal`, 'Postal code')}${inp(`members.${i}.home`, 'Home phone')}${inp(`members.${i}.cell`, 'Business or cell phone')}
          ${inp(`members.${i}.email`, 'Email', { type: 'email' })}${inp(`members.${i}.amount`, 'Personal income contribution ($)', { type: 'number', hint: 'section E v' })}</div></div>`).join('')}
        ${edit ? `<button class="btn btn-sm" data-add="members">${icon('plus')} Add a member</button>` : ''}</div></div>

      <div class="card"><div class="card-h"><h3>B · Refugee applicant(s)</h3></div><div class="card-b">
        <div class="blk"><div class="blk-h"><b>Principal applicant</b></div><div class="if-fields f4">${person('pa')}</div></div>
        ${v.fam.map((f, i) => `<div class="blk"><div class="blk-h"><b>Family member ${i + 1}</b>${del('fam', i, 'family member')}</div><div class="if-fields f4">${person(`fam.${i}`)}
          ${sel(`fam.${i}.rel`, 'Relationship to principal applicant', REL)}${sel(`fam.${i}.acc`, 'Coming to Canada', [['yes', 'Accompanying'], ['no', 'Non-accompanying']], { blank: 'Accompanying' })}
          ${f.rel === '3' ? inp(`fam.${i}.why`, 'Why this person is included as a dependant', { wide: true }) : ''}</div></div>`).join('')}
        ${edit && v.fam.length < 14 ? `<button class="btn btn-sm" data-add="fam">${icon('plus')} Add a family member</button>` : ''}</div></div>

      <div class="card"><div class="card-h"><h3>C · Linked sponsorship applications</h3><small class="dk-muted">Family members who must travel together under other undertakings</small></div><div class="card-b">
        ${v.linked.map((l, i) => `<div class="if-fields f4 lnk">${inp(`linked.${i}.name`, 'Other principal applicant (family and given names)')}${inp(`linked.${i}.dob`, 'Date of birth', { type: 'date' })}${inp(`linked.${i}.app_no`, 'Application number (if known)')}<div class="field" style="align-self:end">${del('linked', i, 'linked application')}</div></div>`).join('') || '<p class="dk-muted" style="margin:0 0 8px">None.</p>'}
        ${edit ? `<button class="btn btn-sm" data-add="linked">${icon('plus')} Add a linked application</button>` : ''}</div></div>

      <div class="card"><div class="card-h"><h3>D · Settlement needs checklist</h3><span class="row" style="gap:6px">${edit ? `<button class="btn btn-sm" id="tickAll">Tick all</button>` : ''}</span></div><div class="card-b">
        <p class="dk-muted" style="margin:0 0 8px;font-size:12.5px">Tick each support the group will provide and write who will provide it. For a need that doesn't apply, untick it and say why.</p>
        <table class="t nd"><tbody>${NEEDS.map((lbl, i) => { const n = v.needs[i], per = PERIODS.find(([s]) => s === i);
          return `${per ? `<tr class="nd-p"><td colspan="3">${esc(per[1])}</td></tr>` : ''}<tr class="${hl(`needs.${i}.on`) || hl(`needs.${i}.who`) ? 'ai-chg' : ''}">
            <td style="width:28px"><input type="checkbox" data-p="needs.${i}.on" ${n.on ? 'checked' : ''} ${dis}></td><td class="nd-l">${esc(lbl)}</td>
            <td style="width:42%">${n.on ? `<input class="input" data-p="needs.${i}.who" value="${esc(n.who)}" placeholder="Who will provide it / details" ${dis} maxlength="600">`
              : WHY_KEPT(i) ? `<input class="input" data-p="needs.${i}.why_not" value="${esc(n.why_not)}" placeholder="Why it does not apply" ${dis} maxlength="600">` : '<small class="dk-muted">Explain in Adobe if it does not apply</small>'}</td></tr>`; }).join('')}</tbody></table></div></div>

      <div class="card"><div class="card-h"><h3>D · Housing plan and BVOR</h3><small class="dk-muted">Type here, then paste into the form in Adobe</small></div><div class="card-b">
        <div class="alert info" style="margin:0 0 10px">${icon('info')} IRCC's PDF does not keep these boxes in its saved data, so they can't be filled for you. After downloading the filled form, open it in Adobe and paste each answer with the <b>Copy</b> buttons (the BVOR box is at the top of page 1, the housing questions after “Ensure plans are in place for housing”).</div>
        ${[['housing_plan', '1. Housing arrangements: temporary housing at first (and when you move to permanent housing), the type of housing, the number of rooms for the refugee(s) and who else lives there', 6],
          ['housing_address', '2. Address of the planned housing, if known', 2], ['housing_backup', '3. Back-up plan if the first housing plan does not work', 4]].map(([k, l, r]) => `<div class="field${hl(k)}"><label>${esc(l)} <button class="btn btn-sm btn-ghost" data-copy="${k}" type="button">Copy</button></label>
          <textarea class="input" data-p="${k}" rows="${r}" ${dis} maxlength="${k === 'housing_plan' ? 4000 : 3000}">${esc(v[k] || '')}</textarea></div>`).join('')}
        <div class="row" style="gap:16px;align-items:flex-end;flex-wrap:wrap"><label class="check"><input type="checkbox" data-p="bvor" ${v.bvor ? 'checked' : ''} ${dis}><span>Blended Visa Office-Referred (BVOR) sponsorship</span></label>
          ${v.bvor ? inp('bvor_profile', 'BVOR profile no.') : ''}</div>
        <p class="dk-muted" style="font-size:12.5px;margin:6px 0 0">Members who can host the refugee answer “Can you host the refugee…” in their Group of Five questions; their answers are on their client files.</p></div></div>

      <div class="card"><div class="card-h"><h3>E · Sponsorship cost estimate</h3><small class="dk-muted">Use the cost table in Appendix A of the G5 guide (IMM 2200)</small></div><div class="card-b">
        <div class="sum5"><div><span>Family size</span><b>${t.size}</b></div><div><span>Minimum financial requirement</span><b>${money(t.minReq)}</b></div>
          <div><span>Total annual living costs</span><b class="${t.living && t.living < t.minReq ? 'neg' : ''}">${money(t.living)}</b></div><div><span>In-kind deductions</span><b>${money(t.inkind)}</b></div>
          <div><span>Financial requirement</span><b>${money(Math.max(t.need, 0))}</b></div><div><span>Committed funds</span><b>${money(t.committed)}</b></div>
          <div><span>Balance</span><b class="${t.balance < 0 ? 'neg' : 'pos'}">${money(t.balance)}</b></div></div>
        ${t.living && t.living < t.minReq ? `<div class="alert warn" style="margin:8px 0">${icon('alert')} Total annual living costs must be at least the minimum financial requirement (${money(t.minReq)}).</div>` : ''}
        ${t.balance < 0 ? `<div class="alert warn" style="margin:8px 0">${icon('alert')} The balance must not be negative: the committed funds are ${money(-t.balance)} short.</div>` : ''}
        <div class="cost-grid">
          <div><h4>ii. One-time start-up costs</h4>${START.map(([k, l]) => inp(`start.${k}`, l, { type: 'number' })).join('')}</div>
          <div><h4>ii. Ongoing monthly costs <small class="dk-muted">(× 12 for the year)</small></h4>${MONTHLY.map(([k, l]) => inp(`monthly.${k}`, l, { type: 'number' })).join('')}
            <h4 style="margin-top:14px">v. Funds held in trust (if any)</h4>${inp('trust', 'Amount in trust ($)', { type: 'number' })}${inp('trust_expl', 'How the trust funds were obtained (submit proof)', { wide: true })}
            <p class="dk-muted" style="font-size:12.5px">Each member's personal income contribution is entered with the member in section A.</p></div>
          <div><h4>iii. Donations (in-kind deductions)</h4>${INKIND.map(([k, l]) => inp(`inkind.${k}`, l, { type: 'number' })).join('')}</div>
        </div></div></div>

      <div class="card"><div class="card-h"><h3>F · G · Declarations and signatures</h3></div><div class="card-b"><p style="margin:0;font-size:13.5px">Done in Adobe: open the filled form, click <b>Validate</b>, and each group member types their name in the signature box with the date (section G). Then save it back to the client's folder and include it with the Generic Application package.</p></div></div>`;
    wire();
  }

  function aiResult() {
    return `<div class="ai-res"><b>${icon('check')} ${aiOut.n} answer${aiOut.n === 1 ? '' : 's'} filled or changed${aiOut.at ? ` on ${esc(fmtDateTime(aiOut.at))}` : ''}</b>${changed.size ? ' (marked in yellow)' : ''}. ${esc(aiOut.summary || '')}
      ${aiOut.missing?.length ? `<div style="margin-top:6px"><b>Still missing:</b><ul style="margin:4px 0 0;padding-left:18px">${aiOut.missing.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}</div>`;
  }

  const read = () => { const f = el.querySelector('#fn'); if (f) f.textContent = fileName(v); };
  function wire() {
    el.querySelectorAll('[data-p]').forEach((i) => {
      i.addEventListener(i.type === 'checkbox' || i.tagName === 'SELECT' ? 'change' : 'input', () => {
        setP(v, i.dataset.p, i.type === 'checkbox' ? i.checked : i.value.trim()); autosave();
        // redraw when the layout depends on the answer (tick, relationship); otherwise just the totals
        if (i.type === 'checkbox' || /\.rel$/.test(i.dataset.p)) { keepScroll(draw); return; }
        if (/^(start|monthly|inkind|trust|members\.\d+\.amount|pa\.family|fam\.\d+\.family)/.test(i.dataset.p)) updateSums();
        read();
      });
    });
    el.querySelectorAll('[data-add]').forEach((b) => (b.onclick = () => { v[b.dataset.add].push(b.dataset.add === 'fam' ? { acc: 'yes' } : {}); keepScroll(draw); autosave(); }));
    el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => { const [k, i] = b.dataset.del.split('.'); v[k].splice(+i, 1); changed = new Set(); keepScroll(draw); autosave(); }));
    el.querySelectorAll('[data-copy]').forEach((b) => (b.onclick = async () => { try { await navigator.clipboard.writeText(String(v[b.dataset.copy] || '')); b.textContent = 'Copied'; setTimeout(() => (b.textContent = 'Copy'), 1500); } catch { fail(new Error('Copy did not work: select the text and press Ctrl+C.')); } }));
    el.querySelector('#tickAll')?.addEventListener('click', () => { v.needs.forEach((n) => (n.on = true)); keepScroll(draw); autosave(); });
    el.querySelector('#sv')?.addEventListener('click', async () => { try { await save(); toast('Saved'); } catch (e) { fail(e); } });
    el.querySelector('#no')?.addEventListener('click', async () => {
      if (!(await confirmBox('Not needed', 'Mark this IMM 5670 as not needed? You can prepare a new one later.', 'Not needed'))) return;
      const { error: e } = await db.from('ircc_form_drafts').update({ status: 'dismissed' }).eq('id', d.id); if (e) return fail(e);
      toast('Marked as not needed'); reload?.();
    });
    el.querySelector('#ok')?.addEventListener('click', approve);
    el.querySelector('#open')?.addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try { const r = await callFn('files', { action: 'open', id: d.document_id }); const a = document.createElement('a'); a.href = r.url; a.download = d.file_name || 'IMM5670.pdf'; a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
        toast('Downloading. Open it with Adobe Acrobat'); } catch (err) { fail(err); }
      b.disabled = false;
    });
    el.querySelector('#od')?.addEventListener('click', async () => {
      const w = window.open('about:blank', '_blank');
      try { const r = await callFn('files', { action: 'open', id: d.document_id }); if (w) w.location = r.web_url || r.url; } catch (err) { w?.close(); fail(err); }
    });
    // AI
    const drop = el.querySelector('#aiDrop'); if (!drop) return;
    const drawFiles = () => { el.querySelector('#aiFiles').innerHTML = aiFiles.map((f, i) => `<span class="ai-f">${esc(f.name)} <button type="button" data-x="${i}" aria-label="Remove">×</button></span>`).join(''); };
    const add = (list) => { aiFiles.push(...list); aiFiles = aiFiles.slice(0, 20); drawFiles(); };
    drawFiles();
    drop.onclick = () => el.querySelector('#aiIn').click();
    el.querySelector('#aiIn').onchange = (e) => { add([...e.target.files]); e.target.value = ''; };
    drop.ondragover = (e) => e.preventDefault();
    drop.ondrop = (e) => { e.preventDefault(); add([...e.dataTransfer.files]); };
    el.querySelector('#aiFiles').onclick = (e) => { const b = e.target.closest('[data-x]'); if (b) { aiFiles.splice(+b.dataset.x, 1); drawFiles(); } };
    el.querySelector('#aiText').addEventListener('paste', (e) => {
      const fs = [...(e.clipboardData?.files || [])]; if (!fs.length) return;
      e.preventDefault(); add(fs.map((f, i) => (f.name && f.name !== 'image.png' ? f : new File([f], `Pasted image ${aiFiles.length + i + 1}.png`, { type: f.type || 'image/png' }))));
    });
    el.querySelector('#aiGo').onclick = runAi;
  }

  function updateSums() {
    const box = el.querySelector('.sum5'); if (!box) return;
    const t = totals(v), b = box.querySelectorAll('b');
    [String(t.size), money(t.minReq), money(t.living), money(t.inkind), money(Math.max(t.need, 0)), money(t.committed), money(t.balance)].forEach((x, i) => (b[i].textContent = x));
    b[6].className = t.balance < 0 ? 'neg' : 'pos';
  }
  function keepScroll(fn) { const y = window.scrollY; const txt = el.querySelector('#aiText')?.value; fn(); window.scrollTo(0, y); const ta = el.querySelector('#aiText'); if (ta && txt) ta.value = txt; }

  async function runAi() {
    const go = el.querySelector('#aiGo'), st = el.querySelector('#aiState'), text = el.querySelector('#aiText').value.trim();
    go.disabled = true; const t0 = Date.now(); const tick = setInterval(() => (st.textContent = `Reading the client file${aiFiles.length ? ` and ${aiFiles.length} document${aiFiles.length > 1 ? 's' : ''}` : ''}… ${Math.round((Date.now() - t0) / 1000)} s`), 500);
    try {
      const { prepare } = await import('./intake.js');
      const files = []; for (const f of aiFiles) files.push(await prepare(f));
      const r = await callFn('ai-intake', { mode: 'imm5670', contact_id: d.contact_id, values: v, needs: NEEDS, text, files });
      if (!r?.values) throw new Error('The AI returned no answers. Try again.');
      const before = flat(v), next = shape(r.values);
      Object.assign(v, next);
      const after = flat(v);
      changed = new Set(Object.keys(after).filter((k) => after[k] !== (before[k] ?? '') && after[k] !== ''));
      aiOut = { n: changed.size, summary: r.summary, missing: r.missing, at: new Date().toISOString() }; v._ai = aiOut;
      await save(); keepScroll(draw); toast(`${changed.size} answers filled or changed and saved: check the yellow ones`);
    } catch (e) { fail(e); } finally { clearInterval(tick); const s2 = el.querySelector('#aiState'); if (s2) s2.textContent = ''; const g2 = el.querySelector('#aiGo'); if (g2) g2.disabled = false; }
  }

  const save = async () => { clearTimeout(timer); const { error: e } = await db.from('ircc_form_drafts').update({ values: v }).eq('id', d.id); if (e) throw e;
    savedAt = new Date().toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' }); const s3 = el.querySelector('#saved'); if (s3) s3.textContent = `Saved ${savedAt}`; };
  async function approve(e) {
    const b = e.currentTarget, old = b.innerHTML;
    const miss = [];
    if (!v.pa.family) miss.push('the principal applicant’s family name');
    if (!v.members.some((m) => m.family)) miss.push('the group members');
    if (miss.length) return fail(new Error(`Please add ${miss.join(' and ')}.`));
    const nm = v.members.filter((m) => m.family).length, t = totals(v);
    const warn = [nm < 5 ? `only ${nm} group member${nm === 1 ? '' : 's'} (IRCC needs at least 5)` : '', t.balance < 0 ? 'a negative balance in section E' : ''].filter(Boolean);
    if (!(await (await import('./ircc-fill.js')).checkRequired(d, v))) return;
    if (!(await confirmBox('Approve IMM 5670', `${warn.length ? `Note: ${warn.join(' and ')}. ` : ''}Fill IRCC's official IMM 5670 with these answers and save it in ${d.contacts?.full_name || 'the client'}'s OneDrive as ${fileName(v)}?`, 'Approve & create'))) return;
    b.disabled = true; b.innerHTML = 'Filling IRCC’s form…';
    try { await save(); const r = await callFn('files', { action: 'fill_ircc_form', draft_id: d.id, values: v }); toast(`Saved as ${r.name}`); reload?.(); }
    catch (err) { fail(err); b.disabled = false; b.innerHTML = old; }
  }

  draw();
}

const CSS = `<style>
.if-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:14px;color:#fff}.if-head h2{font-family:var(--serif);font-size:26px;margin:2px 0}
.if-head p{margin:0;color:#E9D8AE}.if-code{font-size:12px;font-weight:800;letter-spacing:.12em;color:#F2C462}
.if-fields{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}.if-fields.f4{grid-template-columns:repeat(4,1fr)}.if-fields .field{margin-bottom:10px}.if-fields .field.wide{grid-column:1/-1}
.card + .card{margin-top:16px}.ai5670{border:1px solid #E9D8AE;background:#FFFCF4}
.blk{border:1px solid var(--line,#E4E7EC);border-radius:12px;padding:10px 12px 2px;margin-bottom:10px}.blk-h{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}
.ai-chg input,.ai-chg select,input.ai-chg{background:#FFF6CC !important;border-color:#E2B93B !important}tr.ai-chg td{background:#FFF9DB}
.ai-drop{border:2px dashed #D9CBA8;border-radius:12px;padding:10px;text-align:center;cursor:pointer;background:#fff;color:#0B2A5C;margin-bottom:8px}
.ai-files{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px}.ai-f{background:#fff;border:1px solid #E4DAC6;border-radius:99px;padding:3px 10px;font-size:12px}.ai-f button{border:0;background:none;color:#98A2B3;cursor:pointer}
.ai-res{margin-top:10px;background:#fff;border:1px solid #E4E7EC;border-radius:10px;padding:10px 12px;font-size:13.5px}
.nd td{vertical-align:middle;padding:6px 8px}.nd .nd-l{font-size:13.5px}.nd-p td{background:#0B2A5C;color:#fff;font-weight:700;font-size:12.5px;letter-spacing:.03em}
.sum5{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-bottom:12px}.sum5>div{background:#F8F9FB;border-radius:10px;padding:8px 10px}
.sum5 span{display:block;font-size:11.5px;color:#667085}.sum5 b{font-size:17px}.sum5 b.neg{color:#B42318}.sum5 b.pos{color:#067647}
.cost-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:18px}.cost-grid h4{margin:0 0 8px;font-size:14px}
.lnk{border-bottom:1px dashed #E4E7EC;margin-bottom:8px}
@media (max-width:1100px){.if-fields.f4{grid-template-columns:1fr 1fr}.cost-grid{grid-template-columns:1fr}}
@media (max-width:700px){.if-fields,.if-fields.f4{grid-template-columns:1fr}}
</style>`;
