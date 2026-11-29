// My Documents (every staff member): agreements to sign and signed agreements, my files, and my pay stubs.
import { db, state, esc, icon, fmtDate, modal, toast, fail, rpc } from '../core.js';
import { fillSignatures, staffCertificate, signaturePad } from '../staff-sign-common.js';

const KIND = { agreement: 'Agreement', id: 'ID / work permit', tax: 'Tax form', banking: 'Banking', certificate: 'Certificate', performance: 'Performance review', other: 'Other' };

export async function render(el) {
  const me = state.profile;
  const [{ data: agrs, error }, { data: docs }, { data: stubs }] = await Promise.all([
    db.from('staff_agreements').select('*').eq('profile_id', me.id).in('status', ['sent', 'signed', 'superseded']).order('created_at', { ascending: false }),
    db.from('staff_documents').select('*').eq('profile_id', me.id).order('created_at', { ascending: false }),
    db.from('payroll_lines').select('*, payroll_runs!inner(id, period_start, period_end, pay_date, status)').eq('profile_id', me.id).order('created_at', { ascending: false }).limit(60)]);
  if (error) { el.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
  const toSign = (agrs || []).filter((a) => a.status === 'sent' && !a.employee_signed_at);
  const money = (n, c) => `${c === 'CAD' ? '$' : c + ' '}${(Number(n) || 0).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  el.innerHTML = `${toSign.map((a) => `<div class="pf-push" style="margin-bottom:16px;display:flex;gap:14px;align-items:center;flex-wrap:wrap"><span style="font-size:28px">✍️</span>
      <div style="flex:1;min-width:220px"><b style="font-size:16px">Your agreement is ready to sign</b><br>${esc(a.number)}${a.role_title ? ' · ' + esc(a.role_title) : ''}${a.employer_signed_at ? ` · already signed by ${esc(a.employer_signed_name)}` : ''}</div>
      <button class="btn btn-gold" data-sign="${a.id}">${icon('pen')} Review and sign</button></div>`).join('')}
    <div class="pf-2col">
      <div class="card"><div class="card-h"><h3>${icon('pen')} My agreements</h3></div><div class="table-wrap">
        ${(agrs || []).length ? `<table class="t"><thead><tr><th>Agreement</th><th>Status</th><th></th></tr></thead><tbody>${agrs.map((a) => `<tr><td><b>${esc(a.number)}</b><br><small>${esc(a.role_title || '')}</small></td>
          <td>${a.status === 'superseded' ? '<span class="badge">Replaced by a newer version</span>' : a.status === 'signed' ? `<span class="badge b-GREEN">Signed</span> <small>${a.signed_on ? fmtDate(a.signed_on) : ''}</small>` : a.employee_signed_at ? '<span class="badge b-blue">Waiting for employer</span>' : '<span class="badge b-gold">To sign</span>'}</td>
          <td style="text-align:right;white-space:nowrap">${a.file_path ? `<button class="btn btn-sm" data-file="${esc(a.file_path)}">${icon('external')} Signed copy</button> ` : ''}${a.sent_html || a.body_html ? `<button class="btn btn-sm" data-view="${a.id}">${icon('file')} View</button>` : ''}</td></tr>`).join('')}</tbody></table>`
          : `<div class="empty">${icon('pen')}<div>No agreements yet.</div></div>`}</div></div>
      <div class="card"><div class="card-h"><h3>${icon('folder')} My files</h3></div><div class="table-wrap">
        ${(docs || []).filter((d) => !d.agreement_id).length ? `<table class="t"><tbody>${docs.filter((d) => !d.agreement_id).map((d) => `<tr><td><b>${esc(d.title)}</b><br><small>${esc(KIND[d.kind] || '')} · ${fmtDate(d.created_at)}</small></td><td style="text-align:right"><button class="btn btn-sm" data-file="${esc(d.file_path)}">${icon('external')} Open</button></td></tr>`).join('')}</tbody></table>`
          : `<div class="empty">${icon('folder')}<div>No files yet. The office adds documents here (tax forms, certificates…).</div></div>`}</div></div></div>
    <div class="card" style="margin-top:16px"><div class="card-h"><h3>${icon('coins')} My pay stubs</h3></div><div class="table-wrap">
      ${(stubs || []).length ? `<table class="t"><thead><tr><th>Period</th><th>Pay date</th><th>Gross</th><th>Net pay</th><th></th></tr></thead><tbody>${stubs.map((l) => `<tr><td><b>${fmtDate(l.payroll_runs.period_start, { month: 'short', day: 'numeric' })} – ${fmtDate(l.payroll_runs.period_end)}</b></td><td>${l.payroll_runs.pay_date ? fmtDate(l.payroll_runs.pay_date) : '—'}${l.payroll_runs.status === 'paid' ? ' <span class="badge b-GREEN">Paid</span>' : ''}</td>
        <td>${money(l.gross, l.currency)}</td><td><b>${money(l.net, l.currency)}</b></td><td style="text-align:right"><button class="btn btn-sm" data-stub="${l.id}">${icon('file')} Pay stub PDF</button></td></tr>`).join('')}</tbody></table>`
        : `<div class="empty">${icon('coins')}<div>Your pay stubs appear here once a pay run is approved.</div></div>`}</div></div>`;

  el.querySelectorAll('[data-file]').forEach((b) => (b.onclick = async () => { const { data, error: e } = await db.storage.from('staff-files').createSignedUrl(b.dataset.file, 600); if (e) return fail(e); window.open(data.signedUrl, '_blank', 'noopener'); }));
  el.querySelectorAll('[data-stub]').forEach((b) => (b.onclick = async () => { const l = stubs.find((x) => x.id === b.dataset.stub); b.disabled = true; try { await (await import('./payroll.js')).payStub(l, l.payroll_runs); } catch (e) { fail(e); } b.disabled = false; }));
  el.querySelectorAll('[data-view]').forEach((b) => (b.onclick = async () => {
    const a = agrs.find((x) => x.id === b.dataset.view);
    const { data: ev } = await db.from('staff_agreement_events').select('event, ip, user_agent, created_at').eq('agreement_id', a.id).order('created_at');
    const html = fillSignatures(a.body_html || a.sent_html, a) + (['signed', 'superseded'].includes(a.status) && a.sign_method === 'electronic' ? staffCertificate(a, ev || []) : '');
    modal({ title: a.number, wide: true, body: `<div style="max-height:65vh;overflow:auto;background:#fff;padding:20px;border-radius:10px">${html}</div>`,
      actions: [{ label: 'Close' }, { label: 'Print / PDF', cls: 'btn-gold', onClick: async () => { const { printDoc } = await import('./agreement.js'); printDoc(html, `${a.number} - ${a.employee_name}`, ''); } }] });
  }));
  el.querySelectorAll('[data-sign]').forEach((b) => (b.onclick = () => {
    const a = agrs.find((x) => x.id === b.dataset.sign); let pad = null;
    modal({ title: `Sign ${a.number}`, wide: true,
      body: `<div style="max-height:45vh;overflow:auto;background:#fff;padding:18px;border:1px solid #ECE6DA;border-radius:10px;margin-bottom:14px">${fillSignatures(a.sent_html, a)}</div>
        <div id="padBox"></div>
        <label class="row" style="gap:8px;margin-top:12px;align-items:flex-start"><input type="checkbox" id="c1" style="margin-top:3px"> I have read and understood this agreement, had the opportunity to ask questions and get independent advice, and agree to its terms.</label>
        <label class="row" style="gap:8px;margin-top:8px;align-items:flex-start"><input type="checkbox" id="c2" style="margin-top:3px"> I agree to sign electronically. My electronic signature is legally binding, the same as a handwritten signature.</label>`,
      onOpen: (m) => { pad = signaturePad(m.querySelector('#padBox'), { name: a.employee_name || me.full_name }); },
      actions: [{ label: 'Cancel' }, { label: 'Sign agreement', cls: 'btn-gold', onClick: async (m) => {
        if (pad.name().length < 2 || !pad.signature()) throw new Error('Type your full legal name and add your signature.');
        if (!m.querySelector('#c1').checked || !m.querySelector('#c2').checked) throw new Error('Please tick both boxes to confirm.');
        const r = await rpc('staff_sign_in_app', { p_id: a.id, p_as: 'employee', p_name: pad.name(), p_signature: pad.signature(), p_ua: navigator.userAgent });
        toast(r.complete ? 'Signed. Your agreement is complete.' : 'Signed. The employer will countersign.'); render(el);
      } }] });
  }));
}
