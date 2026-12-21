// Compliance & CPD: one place to show the practice keeps the College's rules, year by year (the CPD year).
// - CPD log: everyone records their courses and hours with the certificate; the yearly target and the month the CPD
//   year starts are practice rules (Business Settings), 16 hours from July 1 unless changed.
// - The compliance pack (for whoever can see each part): licence and insurance on file, CPD hours, the register of
//   signed agreements, monthly client account sign-offs, and closed files past the retention period.
//   "Download pack" prints it (save as PDF) for the practice's records or a College review; "Excel" exports the same.
import { db, state, can, esc, icon, fmtDate, modal, confirmBox, toast, fail, staffName } from '../core.js';
import { downloadXlsx } from '../fin.js';

const BUCKET = 'cpd-certificates';
const pad = (n) => String(n).padStart(2, '0');
const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const yearOf = (date, m) => (date.getMonth() + 1 >= m ? date.getFullYear() : date.getFullYear() - 1);
const range = (y, m) => { const from = `${y}-${pad(m)}-01`, to = `${y + 1}-${pad(m)}-01`, last = new Date(y + 1, m - 1, 0); return { from, to, last: isoDay(last) }; };
const label = (y, m) => (m === 1 ? String(y) : `${y}–${String(y + 1).slice(2)}`);
const longDate = (s) => new Date(s + 'T12:00:00').toLocaleDateString('en-CA', { month: 'long', day: 'numeric', year: 'numeric' });
const monthName = (s) => new Date(s + 'T12:00:00').toLocaleDateString('en-CA', { month: 'long', year: 'numeric' });
const hrs = (n) => (Math.round(n * 10) / 10).toLocaleString('en-CA');
const AGR = { consultation: 'Consultation', retainer: 'Retainer', amendment: 'Amendment', non_engagement: 'Non-engagement', termination: 'Closing / termination', limited_scope: 'Limited-scope retainer', doc_review: 'Document review' };
const CLOSED = ['approved', 'refused', 'withdrawn', 'closed'];
const KIND = { mandatory: 'Mandatory (College)', elective: 'Elective' };

const CSS = `<style>
.cp-head{display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;color:#fff;margin-bottom:14px}.cp-head h2{font-family:var(--serif);font-size:28px;margin:4px 0}.cp-head p{margin:0;color:#E9D8AE}.cp-head .grow{flex:1}
.cp-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(460px,1fr));gap:16px;margin-top:16px}.cp-wide{grid-column:1/-1}
.cp-bar{height:12px;border-radius:99px;background:#EEF2F6;overflow:hidden;margin:8px 0 4px}.cp-bar i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#E2AE45,#F2C462)}.cp-bar.done i{background:#12B76A}
.cp-big{display:flex;align-items:baseline;gap:8px}.cp-big b{font-size:32px;color:#0B2A5C;font-family:var(--serif)}.cp-big span{color:var(--muted)}
.cp-st{display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:700;padding:2px 9px;border-radius:99px}.cp-ok{background:#ECFDF3;color:#067647}.cp-warn{background:#FFFAEB;color:#B54708}.cp-bad{background:#FEF3F2;color:#B42318}
.cp-t td,.cp-t th{font-size:13px}.cp-t td small{display:block;color:var(--muted)}
@media (max-width:700px){.cp-grid{grid-template-columns:1fr}}</style>`;

export async function render(el) {
  const me = state.profile?.id, manage = can('staff.manage'), biz = can('settings.manage'), crm = can('crm.view'), fin = can('finance.view');
  const { data: org } = await db.from('org_settings').select('*').eq('id', 1).single();
  const rules = org?.rules || {}, m = Math.min(12, Math.max(1, +rules.cpd_year_start_month || 7)), target = +rules.cpd_hours || 16, keepYears = +rules.retention_years || 7;
  const thisYear = yearOf(new Date(), m);
  let y = thisYear;

  async function draw() {
    const r = range(y, m), q = (on, p) => (on ? p.then((x) => x.data || []) : Promise.resolve([]));
    el.innerHTML = '<div class="loading"><div class="spin"></div></div>';
    const cut = new Date(); cut.setFullYear(cut.getFullYear() - keepYears);
    const [cpd, agrs, closes, docs, old] = await Promise.all([
      q(true, db.from('cpd_entries').select('*').gte('taken_on', r.from).lt('taken_on', r.to).order('taken_on', { ascending: false })),
      q(crm, db.from('agreements').select('id, number, type, title, status, client_signed_at, rcic_name, copy_sent_at, drive_item_id, contacts(full_name, file_no)').gte('client_signed_at', r.from).lt('client_signed_at', r.to).order('client_signed_at')),
      q(fin, db.from('month_closes').select('month, signed_at, signed_by, note').gte('month', r.from).lt('month', r.to)),
      q(biz, db.from('business_documents').select('id, category, title, issuer, reference_no, issued_on, expires_on, file_path').in('category', ['college', 'insurance', 'licences']).order('category')),
      q(crm, db.from('cases').select('id, case_number, status, updated_at, contacts(full_name, file_no)').in('status', CLOSED).lt('updated_at', cut.toISOString()).order('updated_at').limit(500)),
    ]);
    const mine = cpd.filter((e) => e.profile_id === me), sum = (l) => l.reduce((s, e) => s + +e.hours, 0);
    const myH = sum(mine), myMand = sum(mine.filter((e) => e.kind === 'mandatory'));
    const people = manage ? [...new Map([...state.staff.filter((s) => s.active && s.role !== 'client').map((s) => [s.id, s.full_name || s.email]), ...cpd.map((e) => [e.profile_id, staffName(e.profile_id)])]).entries()] : [];
    const nowMonth = `${new Date().getFullYear()}-${pad(new Date().getMonth() + 1)}-01`;
    const months = []; for (let d = new Date(r.from + 'T12:00:00'); isoDay(d) < r.to && isoDay(d) < nowMonth; d.setMonth(d.getMonth() + 1)) months.push(isoDay(d).slice(0, 8) + '01');
    const today = isoDay(new Date()), soon = isoDay(new Date(Date.now() + 60 * 864e5));
    const expiry = (d) => !d ? '<span class="cp-st cp-ok">No expiry</span>' : d < today ? '<span class="cp-st cp-bad">Expired</span>' : d <= soon ? '<span class="cp-st cp-warn">Renew soon</span>' : '<span class="cp-st cp-ok">Valid</span>';
    const signed = agrs.filter((a) => a.status !== 'void');
    const pack = { r, y, cpd, people, agrs: signed, closes, months, docs, old };

    el.innerHTML = `${CSS}<div class="cp-head"><div><h2>Compliance &amp; CPD</h2><p>Your CPD hours and the practice's compliance records for the CPD year ${esc(longDate(r.from))} to ${esc(longDate(r.last))}.</p></div><div class="grow"></div>
      <select class="input" id="yr" style="width:auto">${[0, 1, 2, 3].map((i) => thisYear - i).map((v) => `<option value="${v}" ${v === y ? 'selected' : ''}>CPD year ${label(v, m)}</option>`).join('')}</select>
      ${manage || biz || fin || crm ? `<button class="btn" id="xl">${icon('file')} Excel</button><button class="btn btn-gold" id="pk">${icon('shield')} Download compliance pack</button>` : ''}</div>
    <div class="cp-grid">
      <section class="card"><div class="card-h"><h3>${icon('award')} My CPD hours</h3><button class="btn btn-sm btn-gold" id="add">${icon('plus')} Add course</button></div><div class="card-b">
        <div class="cp-big"><b>${hrs(myH)}</b><span>of ${hrs(target)} hours${myMand ? ` · ${hrs(myMand)} mandatory` : ''}</span></div>
        <div class="cp-bar ${myH >= target ? 'done' : ''}"><i style="width:${Math.min(100, (myH / target) * 100)}%"></i></div>
        <small class="dk-muted">${myH >= target ? '✓ Target reached for this CPD year.' : `${hrs(target - myH)} hour(s) still to do by ${esc(longDate(r.last))}.`} Keep each certificate: the College can ask for proof.</small>
        <div class="table-wrap" style="margin-top:12px"><table class="t cp-t"><thead><tr><th>Date</th><th>Course</th><th>Hours</th><th>Certificate</th><th></th></tr></thead><tbody>
          ${mine.map((e) => `<tr><td style="white-space:nowrap">${fmtDate(e.taken_on)}</td><td><b>${esc(e.title)}</b><small>${esc([e.provider, KIND[e.kind]].filter(Boolean).join(' · '))}</small></td><td>${hrs(+e.hours)}</td>
            <td>${e.file_path ? `<button class="btn btn-sm" data-open="${e.id}">${icon('file')} Open</button>` : '<span class="cp-st cp-warn">Missing</span>'}</td>
            <td style="white-space:nowrap"><button class="btn btn-sm btn-ghost" data-edit="${e.id}" title="Edit">${icon('pen')}</button><button class="btn btn-sm btn-ghost" data-del="${e.id}" title="Delete">${icon('trash')}</button></td></tr>`).join('')
            || '<tr><td colspan="5" class="dk-muted">No courses recorded for this CPD year yet.</td></tr>'}</tbody></table></div></div></section>
      ${manage ? `<section class="card"><div class="card-h"><h3>${icon('users')} Team CPD</h3></div><div class="card-b"><table class="t cp-t"><thead><tr><th>Person</th><th>Hours</th><th>Courses</th><th>Without certificate</th></tr></thead><tbody>
        ${people.map(([id, name]) => { const l = cpd.filter((e) => e.profile_id === id), h = sum(l); return `<tr><td><b>${esc(name)}</b></td><td>${hrs(h)} / ${hrs(target)} ${h >= target ? '<span class="cp-st cp-ok">✓</span>' : ''}</td><td>${l.length}</td><td>${l.filter((e) => !e.file_path).length || '—'}</td></tr>`; }).join('')}
        </tbody></table><small class="dk-muted">The target applies to licensed consultants (RCICs). Others can record training here too.</small></div></section>` : ''}
      ${biz ? `<section class="card"><div class="card-h"><h3>${icon('shield')} Licence and insurance</h3><a class="btn btn-sm" href="#/business-files">Business Files</a></div><div class="card-b">
        <p style="margin:0 0 8px">Licence <b>${esc(org?.licence_number || '—')}</b> · ${esc(org?.rcic_name || '')}</p>
        <table class="t cp-t"><tbody>${docs.map((d) => `<tr><td><b>${esc(d.title)}</b><small>${esc([d.issuer, d.reference_no].filter(Boolean).join(' · '))}</small></td><td style="white-space:nowrap">${d.expires_on ? `until ${fmtDate(d.expires_on)}` : ''}</td><td>${expiry(d.expires_on)}</td><td>${d.file_path ? '' : '<span class="cp-st cp-warn">No file</span>'}</td></tr>`).join('')
          || '<tr><td class="dk-muted">No College, licence or insurance records yet. Add them in Business Files.</td></tr>'}</tbody></table></div></section>` : ''}
      ${fin ? `<section class="card"><div class="card-h"><h3>${icon('wallet')} Client account sign-offs</h3><a class="btn btn-sm" href="#/trust">Client account</a></div><div class="card-b">
        <table class="t cp-t"><tbody>${months.map((mo) => { const c = closes.find((x) => x.month === mo && x.signed_at); return `<tr><td><b>${esc(monthName(mo))}</b></td><td>${c ? `<span class="cp-st cp-ok">✓ Reconciled</span> <small>${esc(staffName(c.signed_by))}, ${fmtDate(c.signed_at)}</small>` : '<span class="cp-st cp-bad">Not signed off</span>'}</td></tr>`; }).join('')
          || '<tr><td class="dk-muted">No month of this CPD year has ended yet.</td></tr>'}</tbody></table>
        <small class="dk-muted">Each month is reconciled (bank, journal and every client ledger) and signed off on the Client account page.</small></div></section>` : ''}
      ${crm ? `<section class="card cp-wide"><div class="card-h"><h3>${icon('file')} Register of signed agreements</h3><small class="dk-muted">${signed.length} signed this CPD year</small></div><div class="card-b">
        <div class="table-wrap" style="max-height:420px"><table class="t cp-t"><thead><tr><th>Signed</th><th>Agreement</th><th>Client</th><th>Type</th><th>Copy to client</th><th>In client file</th></tr></thead><tbody>
        ${signed.map((a) => `<tr><td style="white-space:nowrap">${fmtDate(a.client_signed_at)}</td><td><a href="#/agreements/${a.id}"><b>${esc(a.number)}</b></a><small>${esc(a.rcic_name || '')}</small></td>
          <td>${esc(a.contacts?.full_name || '')}<small>${esc(a.contacts?.file_no || '')}</small></td><td>${esc(AGR[a.type] || a.type)}</td>
          <td>${a.copy_sent_at ? '<span class="cp-st cp-ok">✓</span>' : '<span class="cp-st cp-bad">No</span>'}</td><td>${a.drive_item_id ? '<span class="cp-st cp-ok">✓</span>' : '<span class="cp-st cp-warn">No</span>'}</td></tr>`).join('')
          || '<tr><td colspan="6" class="dk-muted">No agreements signed in this CPD year.</td></tr>'}</tbody></table></div></div></section>
      <section class="card cp-wide"><div class="card-h"><h3>${icon('folder')} Record keeping</h3><small class="dk-muted">Closed files kept longer than ${keepYears} years (Business Settings → rules)</small></div><div class="card-b">
        ${old.length ? `<table class="t cp-t"><tbody>${old.slice(0, 20).map((k) => `<tr><td><a href="#/cases/${k.id}"><b>${esc(k.case_number)}</b></a></td><td>${esc(k.contacts?.full_name || '')}<small>${esc(k.contacts?.file_no || '')}</small></td><td>${esc(k.status)}</td><td>last change ${fmtDate(k.updated_at)}</td></tr>`).join('')}</tbody></table>`
          : `<p style="margin:0;color:#067647">${icon('check')} No closed file is past the ${keepYears}-year retention period.</p>`}
        <small class="dk-muted">Review these for secure destruction. Check the period against the College's rules and your insurer first.</small></div></section>` : ''}
    </div>`;

    el.querySelector('#yr').onchange = (e) => { y = +e.target.value; draw(); };
    el.querySelector('#add').onclick = () => edit();
    el.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => edit(cpd.find((e) => e.id === b.dataset.edit))));
    el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
      const e = cpd.find((x) => x.id === b.dataset.del);
      if (!(await confirmBox('Delete course', `Delete "${e.title}" (${hrs(+e.hours)} h) and its certificate?`, 'Delete'))) return;
      const { error } = await db.from('cpd_entries').delete().eq('id', e.id); if (error) return fail(error);
      if (e.file_path) await db.storage.from(BUCKET).remove([e.file_path]);
      toast('Deleted'); draw();
    }));
    el.querySelectorAll('[data-open]').forEach((b) => (b.onclick = async () => {
      const e = cpd.find((x) => x.id === b.dataset.open), w = window.open('about:blank', '_blank');
      const { data, error } = await db.storage.from(BUCKET).createSignedUrl(e.file_path, 600);
      if (error) { w?.close(); return fail(error); } if (w) w.location = data.signedUrl;
    }));
    el.querySelector('#pk')?.addEventListener('click', () => printPack(pack));
    el.querySelector('#xl')?.addEventListener('click', () => excel(pack).catch(fail));
  }

  function edit(e = {}) {
    modal({ title: e.id ? 'Edit course' : 'Add a CPD course', icon: 'award', body: `
      <div class="field"><label>Course or activity</label><input class="input" id="c_title" maxlength="200" value="${esc(e.title || '')}" placeholder="e.g. Spousal sponsorship update webinar"></div>
      <div class="row-2"><div class="field"><label>Provider</label><input class="input" id="c_provider" maxlength="150" value="${esc(e.provider || '')}" placeholder="e.g. CICC, CAPIC"></div>
        <div class="field"><label>Date completed</label><input class="input" id="c_date" type="date" value="${esc(e.taken_on || isoDay(new Date()))}"></div></div>
      <div class="row-2"><div class="field"><label>Hours</label><input class="input" id="c_hours" type="number" min="0.5" max="40" step="0.5" value="${esc(e.hours ?? '')}"></div>
        <div class="field"><label>Type</label><select class="input" id="c_kind">${Object.entries(KIND).map(([k, l]) => `<option value="${k}" ${(e.kind || 'elective') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
      <div class="field"><label>Notes</label><textarea class="input" id="c_notes" rows="2" maxlength="1000">${esc(e.notes || '')}</textarea></div>
      <div class="field"><label>${e.file_path ? `Replace certificate (now: ${esc(e.file_name || '')})` : 'Certificate (PDF or photo, up to 10 MB)'}</label><input class="input" id="c_file" type="file" accept=".pdf,image/*"></div>`,
    actions: [{ label: 'Cancel' }, { label: e.id ? 'Save' : 'Add course', cls: 'btn-primary', onClick: async (mm) => {
      const g = (k) => mm.querySelector('#c_' + k).value.trim();
      const row = { title: g('title'), provider: g('provider') || null, taken_on: g('date'), hours: +g('hours'), kind: g('kind'), notes: g('notes') || null };
      if (!row.title) throw new Error('Name the course.');
      if (!row.taken_on) throw new Error('Add the date you completed it.');
      if (!(row.hours > 0 && row.hours <= 40)) throw new Error('Hours must be between 0.5 and 40.');
      const file = mm.querySelector('#c_file').files[0];
      if (file) {
        if (file.size > 10 * 1024 * 1024) throw new Error('The certificate is larger than 10 MB.');
        const ext = (file.name.split('.').pop() || 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);
        const path = `${me}/${crypto.randomUUID()}.${ext}`;
        const { error: ue } = await db.storage.from(BUCKET).upload(path, file, { contentType: file.type || 'application/octet-stream' });
        if (ue) throw ue;
        Object.assign(row, { file_path: path, file_name: file.name.slice(0, 160) });
      }
      const { error } = e.id ? await db.from('cpd_entries').update(row).eq('id', e.id) : await db.from('cpd_entries').insert(row);
      if (error) { if (row.file_path) await db.storage.from(BUCKET).remove([row.file_path]); throw error; }
      if (file && e.file_path) await db.storage.from(BUCKET).remove([e.file_path]);
      const yy = yearOf(new Date(row.taken_on + 'T12:00:00'), m); if (yy !== y && yy <= thisYear) y = yy;
      toast(e.id ? 'Saved' : 'Course added'); draw();
    } }] });
  }

  async function printPack(p) {
    const s = (t) => esc(t ?? ''), row = (cells) => `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
    const table = (head, rows, empty) => rows.length ? `<table><thead><tr>${head.map((h) => `<th>${s(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>` : `<p class="none">${s(empty)}</p>`;
    const sum = (l) => l.reduce((a, e) => a + +e.hours, 0), who = manage ? p.people : [[me, staffName(me)]];
    const parts = [`<h2>1. Continuing professional development</h2><p>Target: ${hrs(target)} hours per CPD year (${s(longDate(p.r.from))} to ${s(longDate(p.r.last))}).</p>`
      + who.map(([id, name]) => { const l = p.cpd.filter((e) => e.profile_id === id); return l.length || id === me ? `<h3>${s(name)}: ${hrs(sum(l))} of ${hrs(target)} hours</h3>${table(['Date', 'Course', 'Provider', 'Type', 'Hours', 'Certificate'], l.map((e) => row([s(e.taken_on), s(e.title), s(e.provider), s(KIND[e.kind]), hrs(+e.hours), e.file_path ? 'On file' : 'Missing'])), 'No courses recorded.')}` : ''; }).join('')];
    if (biz) parts.push(`<h2>2. Licence and insurance</h2><p>Licence ${s(org?.licence_number)} · ${s(org?.rcic_name)}</p>${table(['Record', 'Issuer / reference', 'Issued', 'Expires', 'File'], p.docs.map((d) => row([s(d.title), s([d.issuer, d.reference_no].filter(Boolean).join(' · ')), s(d.issued_on), s(d.expires_on || 'No expiry'), d.file_path ? 'On file' : 'Missing'])), 'No records.')}`);
    if (fin) parts.push(`<h2>3. Client account: monthly reconciliation</h2>${table(['Month', 'Status', 'Signed off by', 'Date'], p.months.map((mo) => { const c = p.closes.find((x) => x.month === mo && x.signed_at); return row([s(monthName(mo)), c ? 'Reconciled' : '<b>Not signed off</b>', c ? s(staffName(c.signed_by)) : '', c ? s(String(c.signed_at).slice(0, 10)) : '']); }), 'No month of this CPD year has ended yet.')}<p class="note">The detailed monthly client account reports are printed from the Client account page and kept with the bank statements.</p>`);
    if (crm) {
      parts.push(`<h2>4. Register of signed agreements</h2>${table(['Signed', 'Number', 'Client', 'File no.', 'Type', 'RCIC', 'Copy to client', 'In client file'], p.agrs.map((a) => row([s(String(a.client_signed_at).slice(0, 10)), s(a.number), s(a.contacts?.full_name), s(a.contacts?.file_no), s(AGR[a.type] || a.type), s(a.rcic_name), a.copy_sent_at ? 'Yes' : '<b>No</b>', a.drive_item_id ? 'Yes' : '<b>No</b>'])), 'No agreements signed in this CPD year.')}`);
      parts.push(`<h2>5. Record keeping</h2><p>Closed files kept longer than ${keepYears} years: ${p.old.length}.</p>${table(['Case', 'Client', 'File no.', 'Status', 'Last change'], p.old.map((k) => row([s(k.case_number), s(k.contacts?.full_name), s(k.contacts?.file_no), s(k.status), s(String(k.updated_at).slice(0, 10))])), 'None.')}`);
    }
    const html = `<style>.cpk{font:12.5px/1.45 Arial,sans-serif;color:#101828;max-width:900px;margin:0 auto}.cpk h1{font:700 22px Georgia,serif;color:#0B2A5C;margin:0}.cpk h2{font:700 15px Arial;color:#0B2A5C;border-bottom:2px solid #E2AE45;padding-bottom:4px;margin:22px 0 8px}
      .cpk h3{font-size:13px;margin:12px 0 6px}.cpk table{width:100%;border-collapse:collapse;margin:4px 0}.cpk th,.cpk td{border:1px solid #D0D5DD;padding:4px 6px;text-align:left;vertical-align:top}.cpk th{background:#F2F4F7;font-size:11.5px}
      .cpk .none,.cpk .note{color:#475467}.cpk .sig{margin-top:40px;display:flex;gap:40px}.cpk .sig div{flex:1;border-top:1px solid #101828;padding-top:4px}@media print{.cpk h2{break-after:avoid}.cpk tr{break-inside:avoid}}</style>
      <div class="cpk"><h1>${s(org?.business_name || 'GRACEFUL Immigration Consultant Inc.')}</h1><p><b>Compliance pack</b> · CPD year ${s(longDate(p.r.from))} to ${s(longDate(p.r.last))}<br>
      ${s(org?.rcic_name)}${org?.licence_number ? `, licence ${s(org.licence_number)}` : ''} · prepared ${s(longDate(isoDay(new Date())))} by ${s(staffName(me))}</p>
      ${parts.join('')}<div class="sig"><div>Signature of the licensee</div><div>Date</div></div></div>`;
    const { printDoc } = await import('./agreement.js');
    printDoc(html, `Compliance pack ${label(p.y, m)}`);
  }

  async function excel(p) {
    const sheets = [['CPD', [['Person', 'Date', 'Course', 'Provider', 'Type', 'Hours', 'Certificate'], ...p.cpd.map((e) => [staffName(e.profile_id), e.taken_on, e.title, e.provider || '', KIND[e.kind], +e.hours, e.file_path ? 'On file' : 'Missing'])], [24, 12, 40, 22, 18, 8, 12]]];
    if (biz) sheets.push(['Licence & insurance', [['Record', 'Issuer', 'Reference', 'Issued', 'Expires', 'File'], ...p.docs.map((d) => [d.title, d.issuer || '', d.reference_no || '', d.issued_on || '', d.expires_on || '', d.file_path ? 'On file' : 'Missing'])], [40, 26, 20, 12, 12, 10]]);
    if (fin) sheets.push(['Reconciliations', [['Month', 'Status', 'Signed off by', 'Date'], ...p.months.map((mo) => { const c = p.closes.find((x) => x.month === mo && x.signed_at); return [monthName(mo), c ? 'Reconciled' : 'Not signed off', c ? staffName(c.signed_by) : '', c ? String(c.signed_at).slice(0, 10) : '']; })], [20, 16, 24, 12]]);
    if (crm) {
      sheets.push(['Agreements', [['Signed', 'Number', 'Client', 'File no.', 'Type', 'RCIC', 'Copy to client', 'In client file'], ...p.agrs.map((a) => [String(a.client_signed_at).slice(0, 10), a.number, a.contacts?.full_name || '', a.contacts?.file_no || '', AGR[a.type] || a.type, a.rcic_name || '', a.copy_sent_at ? 'Yes' : 'No', a.drive_item_id ? 'Yes' : 'No'])], [12, 16, 28, 16, 22, 22, 12, 12]]);
      sheets.push(['Record keeping', [['Case', 'Client', 'File no.', 'Status', 'Last change'], ...p.old.map((k) => [k.case_number, k.contacts?.full_name || '', k.contacts?.file_no || '', k.status, String(k.updated_at).slice(0, 10)])], [16, 28, 16, 12, 12]]);
    }
    await downloadXlsx(`compliance-pack-${label(p.y, m)}.xlsx`, sheets);
  }

  draw().catch((e) => { el.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; });
}
