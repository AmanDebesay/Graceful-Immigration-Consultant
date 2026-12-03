import { db, state, esc, toast, fail, icon, modal, callFn, confirmBox } from '../core.js';
import { APP_TYPES } from '../crm.js';

const FIELDS = [
  ['business_name', 'Business legal name'], ['rcic_name', 'RCIC name'], ['licence_number', 'CICC licence number'],
  ['phone', 'Business phone'], ['email', 'Public email'], ['address', 'Business address (printed on agreements, as CICC requires)'],
  ['gst_number', 'GST/HST registration number'], ['gst_rate', 'GST rate (%)'], ['notify_email', 'Send new-assessment alerts to'],
  ['pay_email', 'e-Transfer email for invoices (operating account)'], ['trust_email', 'e-Transfer email for retainers (client trust account)'],
  ['operating_last4', 'Operating bank account: last 4 digits'], ['trust_last4', 'Client (trust) bank account: last 4 digits'],
];
const money = (n) => Number(n || 0).toLocaleString('en-CA', { style: 'currency', currency: 'CAD' });
const total = (p) => (p.milestones || []).reduce((s, m) => s + Number(m.fee || 0), 0);

export async function render(el) {
  const tab = (location.hash.match(/tab=(booking|fees|pricing|checklists|ai|integrations|reviews|backup)/) || [])[1] || 'business';
  el.innerHTML = `<div class="toolbar"><div class="seg" id="tabs"><button data-t="business">Business details</button><button data-t="booking">Booking hours</button><button data-t="fees">Fee schedule</button><button data-t="pricing">Pricing &amp; rules</button><button data-t="checklists">Checklists</button><button data-t="ai">AI assistant</button><button data-t="integrations">Integrations</button><button data-t="reviews">Website reviews</button>${state.profile?.role === 'owner' ? '<button data-t="backup">Backup &amp; export</button>' : ''}</div></div><div id="pane"></div>`;
  el.querySelectorAll('#tabs button').forEach((b) => {
    b.classList.toggle('on', b.dataset.t === tab);
    b.onclick = () => { location.hash = b.dataset.t === 'business' ? '#/settings' : `#/settings?tab=${b.dataset.t}`; };
  });
  const pane = el.querySelector('#pane');
  if (tab === 'booking') return (await import('./booking-hours.js')).bookingHours(pane);
  if (tab === 'pricing' || tab === 'backup') return (await import('./settings-practice.js'))[tab](pane);
  ({ fees, checklists, ai, business, integrations, reviews }[tab])(pane);
}

async function integrations(el) {
  const [{ data: integ, error }, { data: org }, status] = await Promise.all([
    db.from('integration_settings').select('teams_webhook_url, teams_webhook_client, teams_webhook_marketing, shared_mailbox, receipts_mailbox, files_drive_user, files_root').eq('id', 1).single(),
    db.from('org_settings').select('ircc_rep_id').eq('id', 1).single(),
    callFn('comms', { action: 'status' }).catch(() => ({})),
  ]);
  if (error) { el.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
  const badge = (on) => `<span class="badge ${on ? 'b-GREEN' : 'b-AMBER'}">${on ? 'Connected' : 'Not connected'}</span>`;
  el.innerHTML = `<div class="grid g-2" style="align-items:start">
    <div class="card"><div class="card-h"><h3>${icon('mail')} Microsoft 365 email</h3>${badge(status.email)}</div><div class="card-b">
      <p class="dk-muted" style="margin-bottom:12px">Staff send client emails from their own company mailbox or the shared mailbox. Emails are saved in Outlook Sent Items and on the client's file, and a client's Outlook emails show on their <b>Emails</b> tab. System emails (new-assessment alerts, agreement notices) are sent from the shared mailbox.</p>
      <div class="field"><label for="sm">Shared mailbox</label><input class="input" id="sm" value="${esc(integ.shared_mailbox)}"></div>
      <div class="field"><label for="rm">Receipts mailbox (receipts emailed here appear in Accounting → Receipts)</label><input class="input" id="rm" value="${esc(integ.receipts_mailbox)}"></div>
      ${status.email ? '' : '<div class="alert info">To connect, register an app in Microsoft Entra and add its three values as Supabase secrets (MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET). Your developer has the step-by-step guide.</div>'}</div></div>
    <div class="card"><div class="card-h"><h3>${icon('chat')} Microsoft Teams alerts</h3>${badge(!!integ.teams_webhook_url)}</div><div class="card-b">
      <p class="dk-muted" style="margin-bottom:12px">Each kind of alert goes to its own channel; each alert links to the file in the dashboard. Anyone with a link can post to that channel, so keep the links private. If the Client or Marketing link is empty, those alerts go to General. Client information never goes to Marketing.</p>
      ${[['twc', 'teams_webhook_client', 'client', 'Client Agreements and Billing (private)', 'Signed agreements, assessments, website bookings and payments, client portal, contractor invoices'],
         ['twm', 'teams_webhook_marketing', 'marketing', 'Marketing and Social (private)', 'Comments on video scripts only'],
         ['tw', 'teams_webhook_url', 'general', 'Practice Hub alerts (general)', 'Everything else, and the fallback']].map(([id, col, ch, lab, help]) => `
      <div class="field"><label for="${id}">${lab}</label>
        <div class="row" style="gap:6px;flex-wrap:nowrap"><input class="input" id="${id}" value="${esc(integ[col] || '')}" placeholder="https://…powerplatform.com/… or https://…logic.azure.com/…" autocomplete="off">
        <button class="btn btn-sm" data-test="${ch}" ${integ[col] || (ch !== 'general' && integ.teams_webhook_url) ? '' : 'disabled'}>Test</button></div>
        <small class="dk-muted">${help}.</small></div>`).join('')}
      <small class="dk-muted">In Teams: open the channel → ⋯ → <b>Workflows</b> → <b>Send webhook alerts to a channel</b> → copy the link it gives you. Save, then press Test on each line.</small></div></div>
    <div class="card"><div class="card-h"><h3>${icon('folder')} Client files (OneDrive)</h3>${badge(!!integ.files_drive_user && status.email)}</div><div class="card-b">
      <p class="dk-muted" style="margin-bottom:12px">Uploaded client documents and signed agreements are saved in this OneDrive, one folder per client named <b>date + client name</b>, with sub-folders: 01 Agreements, 02 Client documents, 03 Forms &amp; submissions, 04 Correspondence, 05 IRCC decisions. Staff open files through the dashboard, so they don't need access to the OneDrive itself.</p>
      <div class="field"><label for="du">OneDrive of (company account)</label><input class="input" id="du" value="${esc(integ.files_drive_user || '')}" placeholder="aman@gracefulimmigration.ca"></div>
      <div class="field"><label for="dr">Main folder name</label><input class="input" id="dr" value="${esc(integ.files_root || 'Graceful Clients')}"></div>
      <div class="alert info" style="font-size:12.5px">One-time setup in Microsoft Entra: the <b>Graceful Practice Hub</b> app needs the Microsoft Graph application permission <b>Files.ReadWrite.All</b>, with admin consent.</div>
      <button class="btn btn-sm" id="testDrive" ${integ.files_drive_user ? '' : 'disabled'}>Test connection</button> <span id="driveRes" style="font-size:13px"></span></div></div>
    <div class="card"><div class="card-h"><h3>${icon('globe')} IRCC</h3></div><div class="card-b">
      <div class="field"><label for="rid">Representative IRCC ID (shown on the IRCC Portal tab; not a password)</label><input class="input" id="rid" value="${esc(org?.ircc_rep_id || '')}" placeholder="From your IRCC enrolment email"></div>
      <small class="dk-muted">Never store your IRCC password here. You sign in to the IRCC Portal yourself.</small></div></div>
  </div>
  <div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn btn-primary" id="saveInt">Save integrations</button></div>`;
  el.querySelector('#saveInt').onclick = async () => {
    const du = el.querySelector('#du').value.trim().toLowerCase() || null, dr = el.querySelector('#dr').value.trim() || 'Graceful Clients';
    if (du && !/@gracefulimmigration\.ca$/.test(du)) return fail(new Error('Use a company Microsoft 365 account for client files.'));
    const [tw, twc, twm] = ['#tw', '#twc', '#twm'].map((q) => el.querySelector(q).value.trim() || null), sm = el.querySelector('#sm').value.trim().toLowerCase(), rm = el.querySelector('#rm').value.trim().toLowerCase(), rid = el.querySelector('#rid').value.trim() || null;
    if ([tw, twc, twm].some((u) => u && !/^https:\/\//.test(u))) return fail(new Error('Each Teams link must start with https://'));
    if (twm && (twm === twc || twm === tw)) return fail(new Error('The Marketing link must be different from the other two, so client alerts never reach Marketing.'));
    if (!/@gracefulimmigration\.ca$/.test(sm) || !/@gracefulimmigration\.ca$/.test(rm)) return fail(new Error('Mailboxes must be company addresses.'));
    const [a, b] = await Promise.all([
      db.from('integration_settings').update({ teams_webhook_url: tw, teams_webhook_client: twc, teams_webhook_marketing: twm, shared_mailbox: sm, receipts_mailbox: rm, files_drive_user: du, files_root: dr }).eq('id', 1),
      db.from('org_settings').update({ ircc_rep_id: rid }).eq('id', 1)]);
    if (a.error || b.error) return fail(a.error || b.error);
    toast('Integrations saved'); integrations(el);
  };
  el.querySelector('#testDrive').onclick = async (e) => {
    e.target.disabled = true; const out = el.querySelector('#driveRes'); out.textContent = 'Checking…';
    try { const r = await callFn('files', { action: 'test' }); out.innerHTML = `<span style="color:var(--green)">Connected — folder “${esc(r.name)}” is ready.</span>${r.web_url ? ` <a href="${esc(r.web_url)}" target="_blank" rel="noopener">Open in OneDrive</a>` : ''}`; }
    catch (err) { out.innerHTML = `<span style="color:var(--red)">${esc(err.message)}</span>`; }
    e.target.disabled = false;
  };
  el.querySelectorAll('[data-test]').forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try { await callFn('comms', { action: 'teams_test', channel: b.dataset.test }); toast(`Test alert sent (${b.dataset.test}). Check that it landed in the right channel.`); } catch (err) { fail(err); }
    b.disabled = false;
  }));
}

async function business(el) {
  const { data: s, error } = await db.from('org_settings').select('*').eq('id', 1).single();
  if (error) { el.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
  const FI = { business_name: 'briefcase', rcic_name: 'user', licence_number: 'idcard', phone: 'phone', email: 'mail', address: 'pin', gst_number: 'hash', gst_rate: 'coins', notify_email: 'bell', pay_email: 'wallet', trust_email: 'shield', operating_last4: 'wallet', trust_last4: 'shield' };
  el.innerHTML = `<div class="bs-grid">
    <div class="card"><div class="card-h"><h3>${icon('briefcase')} Business details</h3><small style="color:var(--muted)">Used on agreements, invoices and emails</small></div>
      <form class="card-b" id="f"><div class="bs-fields">${FIELDS.map(([k, l]) => `<div class="field ${k === 'address' ? 'bs-wide' : ''}"><label for="${k}">${icon(FI[k] || 'note')} ${l}</label>
        <input class="input" id="${k}" value="${esc(s[k] ?? '')}" ${k === 'gst_rate' ? 'type="number" step="0.01" min="0" max="20"' : ''}></div>`).join('')}</div>
        <label class="bs-toggle"><input type="checkbox" id="cao" ${s.client_account_open ? 'checked' : ''}><span class="bs-sw"></span>
          <span><b>Client Account is open</b><small>The College-required account for client funds. Until it is ticked, pathway assessments warn against taking retainers or advance payments.</small></span></label>
        <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn btn-primary" type="submit">${icon('check')} Save changes</button></div></form></div>
    <div class="bs-side">
      <div class="card"><div class="card-h"><h3>${icon('file')} Your letterhead</h3><small style="color:var(--muted)">Live preview</small></div>
        <div class="card-b"><div class="bs-lh" id="lh"></div><small class="dk-muted">This is how your details appear at the top of agreements, letters, invoices and receipts.</small></div></div>
      <div class="card"><div class="card-h"><h3>${icon('shield')} Compliance check</h3></div><div class="card-b" id="cc"></div></div>
    </div></div>`;
  const val = (k) => el.querySelector('#' + k)?.value.trim() || '';
  const drawLh = () => {
    el.querySelector('#lh').innerHTML = `<div class="bs-lh-top"><img src="../public/img/logo-emblem.png" alt=""><div><b>${esc(val('business_name') || 'Business name')}</b>
      <span>Guide · Support · Belong</span><small>${esc(val('rcic_name'))}, RCIC-IRB · College ID ${esc(val('licence_number'))}</small></div></div>
      <div class="bs-lh-contact">${icon('pin')} ${esc(val('address') || '—')}<br>${icon('phone')} ${esc(val('phone') || '—')} &nbsp; ${icon('mail')} ${esc(val('email') || '—')}${val('gst_number') ? `<br>${icon('hash')} GST/HST ${esc(val('gst_number'))}` : ''}</div>`;
    const checks = [[/^R\d{6,7}$/i.test(val('licence_number')), 'College ID looks right (R + 6 or 7 digits)'], [/\d/.test(val('address')) , 'Full street address (the College requires it on agreements)'],
      [!!val('phone') && !!val('email'), 'Phone and email filled in'], [!!val('gst_number'), 'GST/HST number (only if you are registered)'], [el.querySelector('#cao').checked, 'Client (trust) account recorded as open'], [!!val('pay_email') && !!val('trust_email') && val('pay_email') !== val('trust_email'), 'Separate e-Transfer emails for invoices and for trust money']];
    el.querySelector('#cc').innerHTML = checks.map(([ok, t]) => `<div class="bs-chk ${ok ? 'ok' : ''}">${icon(ok ? 'check' : 'alert')}<span>${t}</span></div>`).join('');
  };
  el.querySelector('#f').addEventListener('input', drawLh); el.querySelector('#f').addEventListener('change', drawLh); drawLh();
  el.querySelector('#f').onsubmit = async (e) => {
    e.preventDefault();
    const patch = Object.fromEntries(FIELDS.map(([k]) => [k, el.querySelector('#' + k).value.trim() || null]));
    patch.client_account_open = el.querySelector('#cao').checked;
    patch.gst_rate = Number(patch.gst_rate || 0);
    for (const k of ['operating_last4', 'trust_last4']) if (patch[k] && !/^\d{3,4}$/.test(patch[k])) return fail(new Error('Bank account: enter only the last 4 digits (they tell the dashboard which account an e-Transfer or Stripe payout went into).'));
    for (const k of ['business_name', 'rcic_name', 'licence_number', 'phone', 'email', 'address', 'notify_email', 'pay_email', 'trust_email']) if (!patch[k]) return fail(new Error('Fill in every field except GST number.'));
    const { error: er } = await db.from('org_settings').update(patch).eq('id', 1);
    er ? fail(er) : toast('Settings saved');
  };
}

async function fees(el) {
  const [{ data: s }, { data: pk, error }] = await Promise.all([
    db.from('org_settings').select('consult_fee_30, consult_fee_60, gst_number, gst_rate').eq('id', 1).single(),
    db.from('service_packages').select('*').order('category').order('sort').order('name')]);
  if (error) { el.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
  const cats = [...new Set(pk.map((p) => p.category || 'Other services'))];
  const unpriced = pk.filter((p) => p.active && total(p) === 0).length;
  el.innerHTML = `<div class="alert info">Set your prices once here. When you click <b>Generate agreement</b> for a client, the service you pick fills in the program, the services and the milestone fees automatically. You can still adjust them for that client before you sign and send.
      ${s.gst_number ? `GST (${s.gst_rate}%) is added on top of these fees.` : 'Fees are shown without GST (no GST number in Business details).'}</div>
    <div class="card" style="max-width:760px;margin-bottom:16px"><div class="card-h"><h3>Consultation fees</h3><small style="color:var(--muted)">Initial Consultation Agreement</small></div>
      <form class="card-b" id="cf"><div class="row-2">
        <div class="field"><label for="c30">30-minute consultation (CAD)</label><input class="input" id="c30" type="number" step="0.01" min="0" value="${esc(s.consult_fee_30)}"></div>
        <div class="field"><label for="c60">60-minute consultation (CAD)</label><input class="input" id="c60" type="number" step="0.01" min="0" value="${esc(s.consult_fee_60)}"></div></div>
        <p style="color:var(--muted);font-size:12.5px;margin:0 0 10px">Linked to the <b>30-Minute Consultation</b> and <b>1-Hour Consultation</b> items in Products &amp; Services: changing the price in either place changes both, and the website booking page and card payments use it right away.</p>
        <div class="row" style="justify-content:flex-end"><button class="btn btn-primary" type="submit">Save consultation fees</button></div></form></div>
    <div class="card"><div class="card-h"><h3>Services & prices</h3><div class="grow"></div><button class="btn btn-gold btn-sm" id="add">${icon('plus')} Add service</button></div>
      ${unpriced ? `<div class="alert err" style="margin:12px 16px 0">${unpriced} active service${unpriced > 1 ? 's have' : ' has'} no price yet. Click a row to set its milestone fees.</div>` : ''}
      <div class="table-wrap"><table class="t"><thead><tr><th>Service</th><th>Milestones</th><th class="r">Total fee</th><th>Status</th></tr></thead><tbody>
      ${cats.map((c) => `<tr><th colspan="4" style="background:var(--bg-soft,#F4F6FA);font-size:12px;letter-spacing:.06em;text-transform:uppercase">${esc(c)}</th></tr>`
        + pk.filter((p) => (p.category || 'Other services') === c).map((p) => `<tr class="click" data-id="${p.id}"><td><b>${esc(p.name)}</b><br><small style="color:var(--muted)">${esc(p.program)}</small></td>
        <td>${(p.milestones || []).length}</td><td class="r">${total(p) ? money(total(p)) : '<span class="badge b-gold">Set price</span>'}</td>
        <td>${p.active ? '<span class="badge b-GREEN">Active</span>' : '<span class="badge">Hidden</span>'}</td></tr>`).join('')).join('')}</tbody></table></div></div>`;
  el.querySelector('#cf').onsubmit = async (e) => {
    e.preventDefault();
    const { error: er } = await db.from('org_settings').update({ consult_fee_30: Number(el.querySelector('#c30').value || 0), consult_fee_60: Number(el.querySelector('#c60').value || 0) }).eq('id', 1);
    er ? fail(er) : toast('Consultation fees saved');
  };
  el.querySelector('#add').onclick = () => editPackage(null, () => fees(el), cats);
  el.querySelectorAll('tr[data-id]').forEach((tr) => (tr.onclick = () => editPackage(pk.find((p) => p.id === tr.dataset.id), () => fees(el), cats)));
}

function editPackage(p, done, cats = []) {
  const pkg = p ? structuredClone(p) : { name: '', category: '', program: '', scope: null, active: true, sort: 200,
    milestones: [{ name: 'Signing of this agreement', included: 'Eligibility assessment, document checklist and file opening', fee: 0 },
      { name: 'Application ready for submission', included: 'Forms completed, documents reviewed, submission letter prepared', fee: 0 },
      { name: 'Application submitted to IRCC', included: 'Submission and acknowledgement of receipt; follow-up until decision', fee: 0 }] };
  const row = (m, i) => `<div class="ms-row" data-i="${i}" style="display:grid;grid-template-columns:1.1fr 1.6fr 110px 34px;gap:8px;margin-bottom:8px">
      <input class="input" data-m="name" placeholder="Milestone" value="${esc(m.name)}">
      <input class="input" data-m="included" placeholder="What is included" value="${esc(m.included)}">
      <input class="input" data-m="fee" type="number" step="0.01" min="0" placeholder="Fee" value="${esc(m.fee || '')}">
      <button class="btn btn-sm" type="button" data-del title="Remove">✕</button></div>`;
  modal({
    title: p ? 'Edit service' : 'Add service', wide: true,
    body: `<div class="row-2"><div class="field"><label>Service name (shown when generating)</label><input class="input" id="pn" value="${esc(pkg.name)}"></div>
      <div class="field"><label>Category</label><input class="input" id="pc" list="pcl" value="${esc(pkg.category || '')}" placeholder="e.g. Refusals & reconsideration"><datalist id="pcl">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></div></div>
      <div class="field"><label>Program wording in the agreement (be specific — CICC requires the exact category and program)</label><input class="input" id="pp" value="${esc(pkg.program)}"></div>
      <label style="font-size:12.5px;font-weight:600">Fees by milestone (CAD, before GST) — the fee is earned when each milestone is completed</label>
      <div id="ms" style="margin-top:6px">${pkg.milestones.map(row).join('')}</div>
      <div class="row" style="justify-content:space-between;margin:4px 0 14px"><button class="btn btn-sm" type="button" id="am">${icon('plus')} Add milestone</button><b id="tot"></b></div>
      <div class="field"><label>Services to be provided (one per line). Leave blank to use the standard list.</label><textarea class="input" id="ps" rows="4">${esc(pkg.scope || '')}</textarea></div>
      <label class="row" style="gap:8px"><input type="checkbox" id="pa" ${pkg.active ? 'checked' : ''}> Active (offered when generating agreements)</label>`,
    onOpen: (m) => {
      const read = () => [...m.querySelectorAll('.ms-row')].map((r) => ({ name: r.querySelector('[data-m="name"]').value.trim(), included: r.querySelector('[data-m="included"]').value.trim(), fee: Number(r.querySelector('[data-m="fee"]').value || 0) }));
      const sum = () => { m.querySelector('#tot').textContent = 'Total: ' + money(read().reduce((s, x) => s + x.fee, 0)); };
      const wire = () => { m.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => { b.closest('.ms-row').remove(); sum(); })); m.querySelectorAll('[data-m="fee"]').forEach((i) => (i.oninput = sum)); sum(); };
      m.querySelector('#am').onclick = () => { const list = read(); list.push({ name: '', included: '', fee: 0 }); m.querySelector('#ms').innerHTML = list.map(row).join(''); wire(); };
      m._read = read; wire();
    },
    actions: [
      ...(p ? [{ label: 'Delete', cls: 'btn-danger', onClick: async () => {
        if (!confirm(`Delete "${p.name}"? Agreements already generated keep their fees.`)) return false;
        const { error } = await db.from('service_packages').delete().eq('id', p.id); if (error) throw error; toast('Service deleted'); done();
      } }] : []),
      { label: 'Cancel' },
      { label: 'Save', cls: 'btn-primary', onClick: async (m) => {
        const milestones = m._read().filter((x) => x.name || x.fee);
        const rec = { name: m.querySelector('#pn').value.trim(), category: m.querySelector('#pc').value.trim() || 'Other services', program: m.querySelector('#pp').value.trim(), scope: m.querySelector('#ps').value.trim() || null,
          active: m.querySelector('#pa').checked, milestones };
        if (!rec.name || !rec.program) throw new Error('Enter the service name and the program wording.');
        if (!milestones.length) throw new Error('Add at least one milestone.');
        if (milestones.some((x) => !x.name)) throw new Error('Every milestone needs a name.');
        const { error } = p ? await db.from('service_packages').update(rec).eq('id', p.id) : await db.from('service_packages').insert(rec);
        if (error) throw error; toast('Service saved'); done();
      } }],
  });
}

async function ai(el) {
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const [{ data: s, error }, { data: use }] = await Promise.all([
    db.from('org_settings').select('ai_staff_instructions, ai_public_instructions, ai_public_enabled').eq('id', 1).single(),
    db.from('ai_usage').select('kind, input_tokens, output_tokens').gte('created_at', since).limit(10000)]);
  if (error) { el.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
  const sum = (k) => (use || []).filter((u) => u.kind === k).reduce((a, u) => ({ n: a.n + 1, tok: a.tok + u.input_tokens + u.output_tokens }), { n: 0, tok: 0 });
  const st = sum('staff'), pu = sum('public');
  el.innerHTML = `<div class="alert info">Both assistants run on Claude by Anthropic. To make the dashboard assistant work like the Claude you've trained, copy the <b>custom instructions</b> (and any key knowledge) from your Claude Project and paste them below. Messages are sent to Anthropic for processing and are not used to train AI models; conversations are not stored here, only usage counts.</div>
    <div class="grid g-2" style="align-items:start">
      <form class="card" id="af"><div class="card-h"><h3>Dashboard assistant (staff)</h3></div><div class="card-b">
        <div class="field"><label for="si">Your instructions and knowledge</label><textarea class="input" id="si" rows="14" placeholder="e.g. How I like assessments structured, my preferred programs, office procedures, fee policies, templates, tone…">${esc(s.ai_staff_instructions)}</textarea>
        <small class="dk-muted">Used for every staff conversation, together with built-in rules (cite IRPA/IRPR, verify current rules, flag deadlines first).</small></div></div></form>
      <div class="card"><div class="card-h"><h3>Website assistant (public)</h3><label class="row" style="gap:8px;font-weight:600"><input type="checkbox" id="pe" ${s.ai_public_enabled ? 'checked' : ''}> Show on website</label></div><div class="card-b">
        <div class="field"><label for="pi">Extra instructions for the public assistant</label><textarea class="input" id="pi" rows="8" placeholder="e.g. Office hours, holiday closures, a current promotion, how to send documents…">${esc(s.ai_public_instructions)}</textarea>
        <small class="dk-muted">It already knows your services, consultation fees, languages, phone, email and booking page, and it never gives immigration advice.</small></div></div></div>
    </div>
    <div class="row" style="justify-content:space-between;margin-top:16px"><span class="dk-muted">Last 30 days: staff ${st.n} answers (${st.tok.toLocaleString()} tokens) · website ${pu.n} answers (${pu.tok.toLocaleString()} tokens)</span>
      <button class="btn btn-primary" id="saveAi">Save AI settings</button></div>`;
  el.querySelector('#saveAi').onclick = async () => {
    const { error: er } = await db.from('org_settings').update({ ai_staff_instructions: el.querySelector('#si').value.trim(), ai_public_instructions: el.querySelector('#pi').value.trim(), ai_public_enabled: el.querySelector('#pe').checked }).eq('id', 1);
    er ? fail(er) : toast('AI settings saved');
  };
}

async function reviews(el) {
  const [{ data: sm, error }, { data: list }] = await Promise.all([
    db.from('review_summary').select('*').eq('id', 1).single(),
    db.from('site_reviews').select('*').order('sort').order('review_date', { ascending: false })]);
  if (error) { el.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
  const stars = (n) => '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(n);
  el.innerHTML = `<div class="alert info">These reviews appear in the Google reviews strip on your homepage. Copy them exactly as written on Google (real, unedited reviews only), or connect automatic sync with a Google Places API key.</div>
    <div class="grid g-2" style="align-items:start">
      <form class="card" id="sf"><div class="card-h"><h3>Rating summary</h3>${sm.synced_at ? `<small class="dk-muted">Synced ${new Date(sm.synced_at).toLocaleString('en-CA')}</small>` : ''}</div><div class="card-b">
        <div class="row-2"><div class="field"><label>Google rating</label><input class="input" id="sr" type="number" step="0.1" min="0" max="5" value="${esc(sm.rating)}"></div>
          <div class="field"><label>Number of reviews</label><input class="input" id="sc" type="number" min="0" value="${esc(sm.review_count)}"></div></div>
        <div class="field"><label>"See all reviews" link (your Google Maps listing)</label><input class="input" id="su" value="${esc(sm.reviews_url || '')}" placeholder="https://maps.google.com/..."></div>
        <div class="field"><label>"Review us on Google" link (Business Profile → Ask for reviews → copy link)</label><input class="input" id="sw" value="${esc(sm.write_review_url || '')}" placeholder="https://g.page/r/.../review"></div>
        <div class="field"><label>Google place ID (for automatic sync)</label><input class="input" id="sp" value="${esc(sm.place_id || '')}" placeholder="ChIJ..."></div>
        <div class="row" style="justify-content:space-between"><button class="btn btn-sm" type="button" id="sync">${icon('history')} Sync from Google</button><button class="btn btn-primary" type="submit">Save</button></div></div></form>
      <div class="card"><div class="card-h"><h3>Reviews on the website</h3><button class="btn btn-gold btn-sm" id="add">${icon('plus')} Add review</button></div>
        <div class="card-b" style="padding-top:4px">${(list || []).length ? (list || []).map((r) => `<div class="check" style="align-items:flex-start">
            <div style="flex:1;min-width:0"><b>${esc(r.author)}</b> <span style="color:#F29900">${stars(r.rating)}</span> <small class="dk-muted">${r.review_date || ''} · ${r.source}</small>
              <div class="dk-muted" style="font-size:13px;margin-top:2px">${esc((r.body || '').slice(0, 140))}${(r.body || '').length > 140 ? '…' : ''}</div></div>
            <span class="badge ${r.visible ? 'b-GREEN' : ''}">${r.visible ? 'Shown' : 'Hidden'}</span><button class="btn btn-sm" data-e="${r.id}">Edit</button></div>`).join('')
          : '<div class="dk-empty">No reviews yet. Click <b>Add review</b> and copy your Google reviews here.</div>'}</div></div>
    </div>`;
  el.querySelector('#sf').onsubmit = async (e) => {
    e.preventDefault();
    const url = (v) => v.trim() || null;
    const patch = { rating: Number(el.querySelector('#sr').value || 5), review_count: Number(el.querySelector('#sc').value || 0), reviews_url: url(el.querySelector('#su').value), write_review_url: url(el.querySelector('#sw').value), place_id: url(el.querySelector('#sp').value) };
    if ([patch.reviews_url, patch.write_review_url].some((u) => u && !/^https:\/\//.test(u))) return fail(new Error('Links must start with https://'));
    const { error: er } = await db.from('review_summary').update(patch).eq('id', 1);
    er ? fail(er) : toast('Saved');
  };
  el.querySelector('#sync').onclick = async (e) => {
    e.target.disabled = true;
    try { const r = await callFn('reviews-sync', {}); toast(`Synced: ${r.count} reviews, rating ${r.rating}`); reviews(el); } catch (err) { fail(err); }
    e.target.disabled = false;
  };
  const edit = (r = {}) => modal({
    title: r.id ? 'Edit review' : 'Add review', wide: true,
    body: `<div class="row-2"><div class="field"><label>Reviewer name (as shown on Google)</label><input class="input" id="ra" value="${esc(r.author || '')}"></div>
      <div class="row-2" style="gap:8px"><div class="field"><label>Stars</label><select class="input" id="rs">${[5, 4, 3, 2, 1].map((n) => `<option ${n === (r.rating || 5) ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div class="field"><label>Review date</label><input class="input" type="date" id="rd" value="${esc(r.review_date || '')}"></div></div></div>
      <div class="field"><label>Review text (exactly as written)</label><textarea class="input" id="rb" rows="5">${esc(r.body || '')}</textarea></div>
      <div class="field"><label>Your reply (optional)</label><textarea class="input" id="rr" rows="2">${esc(r.owner_reply || '')}</textarea></div>
      <div class="row-2"><div class="field"><label>Order (lower shows first)</label><input class="input" type="number" id="ro" value="${esc(r.sort ?? 100)}"></div>
        <label class="row" style="gap:8px;align-self:end;margin-bottom:14px"><input type="checkbox" id="rv" ${r.visible === false ? '' : 'checked'}> Show on website</label></div>`,
    actions: [
      ...(r.id ? [{ label: 'Delete', cls: 'btn-danger', onClick: async () => { if (!confirm('Delete this review from the website?')) return false; const { error: er } = await db.from('site_reviews').delete().eq('id', r.id); if (er) throw er; toast('Deleted'); reviews(el); } }] : []),
      { label: 'Cancel' },
      { label: 'Save', cls: 'btn-primary', onClick: async (m) => {
        const v = (q) => m.querySelector(q).value.trim();
        const row = { author: v('#ra'), rating: Number(v('#rs')), review_date: v('#rd') || null, body: v('#rb'), owner_reply: v('#rr') || null, sort: Number(v('#ro') || 100), visible: m.querySelector('#rv').checked, source: r.source || 'google' };
        if (!row.author) throw new Error('Enter the reviewer name.');
        const { error: er } = r.id ? await db.from('site_reviews').update(row).eq('id', r.id) : await db.from('site_reviews').insert(row);
        if (er) throw er; toast('Review saved'); reviews(el);
      } }],
  });
  el.querySelector('#add').onclick = () => edit();
  el.querySelectorAll('[data-e]').forEach((b) => (b.onclick = () => edit((list || []).find((x) => x.id === b.dataset.e))));
}

// Checklist templates are edited as plain text: "# Documents / # Forms / # RCIC review" start a part,
// "## Heading" starts a group, a line starting with "?" is optional, every other line is a required item.
const PART_HEAD = { documents: '# Documents', forms: '# Forms', review: '# RCIC review' };
const toText = (items) => {
  let out = [], stage = null, section = null;
  for (const i of items || []) {
    if (i.stage !== stage) { out.push((out.length ? '\n' : '') + PART_HEAD[i.stage]); stage = i.stage; section = null; }
    if ((i.section || null) !== section) { if (i.section) out.push('## ' + i.section); section = i.section || null; }
    out.push((i.required ? '' : '? ') + i.label);
  }
  return out.join('\n');
};
const fromText = (t) => {
  const items = []; let stage = 'documents', section = null;
  for (const raw of t.split('\n')) {
    const ln = raw.trim(); if (!ln) continue;
    if (ln.startsWith('## ')) { section = ln.slice(3).trim() || null; continue; }
    if (ln.startsWith('#')) { const k = ln.replace(/^#+/, '').trim().toLowerCase(); stage = k.startsWith('form') ? 'forms' : k.includes('review') ? 'review' : 'documents'; section = null; continue; }
    const opt = ln.startsWith('?');
    items.push({ stage, section, label: opt ? ln.slice(1).trim() : ln, required: !opt });
  }
  return items;
};

async function checklists(el) {
  const { data: tp, error } = await db.from('checklist_templates').select('*').order('sort').order('name');
  if (error) { el.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
  el.innerHTML = `<div class="alert info">These are the starting lists your team uses on each case (Cases → a case → <b>Start checklist</b>). Changing a list here does not change checklists already started.
      Each list has three parts: <b>Documents</b> (collected by the assistant), <b>Forms</b> (case manager or RCIC) and <b>RCIC review</b> (only the RCIC ticks these, then approves).</div>
    <div class="card"><div class="card-h"><h3>Checklist templates</h3><div class="grow"></div><button class="btn btn-gold btn-sm" id="add">${icon('plus')} New checklist</button></div>
      <div class="table-wrap"><table class="t"><thead><tr><th>Checklist</th><th>Suggested for case types</th><th class="r">Items</th><th>Status</th></tr></thead><tbody>
      ${(tp || []).map((t) => `<tr class="click" data-id="${t.id}"><td><b>${esc(t.name)}</b></td><td>${esc((t.application_types || []).join(', ') || 'Any (general)')}</td>
        <td class="r">${(t.items || []).length}</td><td>${t.active ? '<span class="badge b-GREEN">Active</span>' : '<span class="badge">Hidden</span>'}</td></tr>`).join('')}</tbody></table></div></div>`;
  const edit = (t = { name: '', application_types: [], items: [], active: true, sort: (tp || []).length }) => modal({
    title: t.id ? 'Edit checklist' : 'New checklist', wide: true,
    body: `<div class="field"><label>Name</label><input class="input" id="nm" value="${esc(t.name)}"></div>
      <div class="field"><label>Suggest for these case types</label><div class="row" style="gap:6px 14px;flex-wrap:wrap">${APP_TYPES.map((a) => `<label class="row" style="gap:6px;font-size:13px"><input type="checkbox" data-ty value="${esc(a)}" ${(t.application_types || []).includes(a) ? 'checked' : ''}>${esc(a)}</label>`).join('')}</div></div>
      <div class="field"><label>Items — <code># Documents</code>, <code># Forms</code>, <code># RCIC review</code> start each part; <code>## Heading</code> groups items; start a line with <code>?</code> for “if applicable”</label>
        <textarea class="input" id="tx" rows="18" style="font-family:ui-monospace,Consolas,monospace;font-size:12.5px">${esc(toText(t.items))}</textarea></div>
      <label class="row" style="gap:8px"><input type="checkbox" id="ac" ${t.active ? 'checked' : ''}> Active (offered when starting a checklist)</label>
      ${t.id ? '<div style="margin-top:12px"><button class="btn btn-sm btn-danger" id="dl" type="button">Delete this template</button></div>' : ''}`,
    onOpen: (m) => m.querySelector('#dl')?.addEventListener('click', async () => {
      if (!(await confirmBox('Delete template', `Delete “${t.name}”? Checklists already started are kept.`, 'Delete', true))) return;
      const { error: e } = await db.from('checklist_templates').delete().eq('id', t.id);
      if (e) return fail(e);
      m.closest('.overlay').remove(); toast('Template deleted'); checklists(el);
    }),
    actions: [{ label: 'Cancel' }, { label: 'Save checklist', cls: 'btn-gold', onClick: async (m) => {
      const row = { name: m.querySelector('#nm').value.trim(), application_types: [...m.querySelectorAll('[data-ty]:checked')].map((x) => x.value),
        items: fromText(m.querySelector('#tx').value), active: m.querySelector('#ac').checked, sort: t.sort ?? 0, updated_at: new Date().toISOString() };
      if (!row.name) throw new Error('Give the checklist a name.');
      if (!row.items.length) throw new Error('Add at least one item.');
      const { error: e } = t.id ? await db.from('checklist_templates').update(row).eq('id', t.id) : await db.from('checklist_templates').insert(row);
      if (e) throw e;
      toast('Checklist saved'); checklists(el);
    } }],
  });
  el.querySelector('#add').onclick = () => edit();
  el.querySelectorAll('tr[data-id]').forEach((tr) => (tr.onclick = () => edit(tp.find((x) => x.id === tr.dataset.id))));
}
