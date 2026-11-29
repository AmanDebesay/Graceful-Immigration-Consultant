// Shared by the dashboard and the public signing page (no dashboard imports here):
// signatures placed into a staff agreement, the signature certificate, and a draw-or-type signature pad.
const e = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const when = (t) => (t ? new Date(t).toLocaleString('en-CA', { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Edmonton' }) : '');
const sigImg = (s) => (!s ? '' : s.startsWith('data:image') ? `<img src="${s}" alt="signature" style="height:54px;max-width:260px;vertical-align:middle">`
  : `<span style="font-family:'Brush Script MT','Segoe Script',cursive;font-size:28px;color:#0B2A5C">${e(s)}</span>`);

/** The agreement with the signatures and dates placed in its signature section (or added at the end). */
export function fillSignatures(html, a) {
  let out = String(html || ''), placed = false;
  for (const who of ['employer', 'employee']) {
    const sig = a[`${who}_signature`], at = a[`${who}_signed_at`];
    if (!sig) continue;
    const re = new RegExp(`<span data-ssig="${who}">[^<]*</span>`), reD = new RegExp(`<span data-ssig-date="${who}">[^<]*</span>`);
    if (re.test(out)) { placed = true; out = out.replace(re, `<span data-ssig="${who}">${sigImg(sig)}</span>`).replace(reD, `<span data-ssig-date="${who}">${e(when(at))}</span>`); }
  }
  if (!placed && (a.employer_signature || a.employee_signature)) {
    const row = (label, who) => a[`${who}_signature`] ? `<div style="margin:14px 0"><b>${label}</b><br>${sigImg(a[`${who}_signature`])}<br>${e(a[`${who}_signed_name`] || '')} · ${e(when(a[`${who}_signed_at`]))}</div>` : '';
    out += `<div style="border-top:1.5px solid #C9A24A;margin-top:24px;padding-top:10px;font-family:Arial,sans-serif;font-size:13px"><h3 style="margin:0 0 6px">Electronic signatures</h3>${row('Employer', 'employer')}${row('Employee', 'employee')}</div>`;
  }
  return out;
}

/** Signature certificate (audit trail), printed after the agreement. */
export function staffCertificate(a, events = []) {
  const f = (t) => (t ? new Date(t).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'America/Edmonton' }) : '—');
  const td = 'style="border:1px solid #E3DCCD;padding:6px 8px;text-align:left;vertical-align:top"';
  return `<div style="margin-top:30px;border:1px solid #E3DCCD;border-radius:8px;padding:16px 18px;font-family:Arial,sans-serif;font-size:12px;color:#1C2333;page-break-inside:avoid">
    <h3 style="margin:0 0 10px;color:#0B2A5C;font-size:15px">Signature certificate</h3>
    <table style="border-collapse:collapse;width:100%">
      <tr><th ${td}>Document</th><td ${td}>${e(a.number)}${a.role_title ? ' · ' + e(a.role_title) : ''}</td></tr>
      <tr><th ${td}>Fingerprint (SHA-256)</th><td ${td} style="word-break:break-all">${e(a.body_sha256 || '—')}</td></tr>
      <tr><th ${td}>Employer signature</th><td ${td}>${e(a.employer_signed_name || '—')} · ${f(a.employer_signed_at)}</td></tr>
      <tr><th ${td}>Employee signature</th><td ${td}>${e(a.employee_signed_name || '—')} · ${f(a.employee_signed_at)}${a.employee_ip ? ' · IP ' + e(a.employee_ip) : ''}</td></tr></table>
    ${events.length ? `<table style="border-collapse:collapse;width:100%;margin-top:10px"><tr><th ${td}>Event</th><th ${td}>When (Alberta time)</th><th ${td}>IP / device</th></tr>
      ${events.map((v) => `<tr><td ${td}>${e(v.event)}</td><td ${td}>${f(v.created_at)}</td><td ${td} style="word-break:break-all">${e([v.ip, (v.user_agent || '').slice(0, 70)].filter(Boolean).join(' · '))}</td></tr>`).join('')}</table>` : ''}
    <p style="margin:10px 0 0;color:#667085">Signed electronically. Under Alberta's Electronic Transactions Act an electronic signature has the same effect as a handwritten one.</p></div>`;
}

/** Draw-or-type signature pad. Returns { name(), signature() }. */
export function signaturePad(host, { name = '' } = {}) {
  host.innerHTML = `<div class="sp-pad">
    <label style="display:block;font-weight:600;font-size:13px;margin:0 0 6px">Full legal name</label>
    <input type="text" class="input sp-name" value="${e(name)}" autocomplete="name" style="width:100%;padding:11px 13px;border:1px solid #C9D0DC;border-radius:10px;font:inherit">
    <div style="display:flex;gap:6px;margin:12px 0 8px"><button type="button" class="sp-m on" data-m="draw">Draw</button><button type="button" class="sp-m" data-m="type">Type</button><span style="flex:1"></span><button type="button" class="sp-clr">Clear</button></div>
    <canvas width="760" height="190" style="width:100%;height:150px;border:1.5px dashed #B9C2D3;border-radius:12px;background:#fff;touch-action:none;display:block;cursor:crosshair"></canvas>
    <input type="text" class="sp-typed" placeholder="Type your name to sign" hidden style="width:100%;padding:14px;border:1.5px dashed #B9C2D3;border-radius:12px;font-family:'Brush Script MT','Segoe Script',cursive;font-size:30px;color:#0B2A5C">
    <small style="color:#667085">Sign with your mouse, finger or stylus, or type your name.</small>
    <style>.sp-m,.sp-clr{border:1px solid #E4DAC6;background:#fff;border-radius:99px;padding:5px 14px;font:inherit;font-size:13px;font-weight:600;color:#0B2A5C;cursor:pointer}.sp-m.on{background:#0B2A5C;border-color:#0B2A5C;color:#fff}</style></div>`;
  const cv = host.querySelector('canvas'), ctx = cv.getContext('2d'), typed = host.querySelector('.sp-typed');
  ctx.lineWidth = 2.8; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0B2A5C';
  let down = false, drawn = false, mode = 'draw';
  const pos = (ev) => { const r = cv.getBoundingClientRect(); return [(ev.clientX - r.left) * (cv.width / r.width), (ev.clientY - r.top) * (cv.height / r.height)]; };
  cv.onpointerdown = (ev) => { down = true; drawn = true; cv.setPointerCapture(ev.pointerId); ctx.beginPath(); ctx.moveTo(...pos(ev)); };
  cv.onpointermove = (ev) => { if (down) { ctx.lineTo(...pos(ev)); ctx.stroke(); } };
  cv.onpointerup = cv.onpointercancel = () => { down = false; };
  host.querySelector('.sp-clr').onclick = () => { ctx.clearRect(0, 0, cv.width, cv.height); drawn = false; typed.value = ''; };
  host.querySelectorAll('.sp-m').forEach((b) => (b.onclick = () => {
    mode = b.dataset.m; host.querySelectorAll('.sp-m').forEach((x) => x.classList.toggle('on', x === b));
    cv.hidden = mode !== 'draw'; typed.hidden = mode !== 'type';
    if (mode === 'type' && !typed.value) typed.value = host.querySelector('.sp-name').value;
  }));
  return { name: () => host.querySelector('.sp-name').value.trim(), signature: () => (mode === 'draw' ? (drawn ? cv.toDataURL('image/png') : '') : typed.value.trim()) };
}
