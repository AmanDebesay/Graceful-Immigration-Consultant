import { db, state, esc, icon, toast, fail, modal, confirmBox, ROLE_LABEL, avatarHtml, callFn } from '../core.js';

export async function render(el) {
  const p = state.profile;
  const { data: factors } = await db.auth.mfa.listFactors();
  const ready = (factors?.all || []).filter((f) => f.status === 'verified');
  const totp = ready.filter((f) => f.factor_type === 'totp'), phones = ready.filter((f) => f.factor_type === 'phone');
  const staffMust = p.role !== 'client';   // staff always need at least one method
  const last4 = (ph) => String(ph || '').replace(/\D/g, '').slice(-4);

  el.innerHTML = `<div class="grid g-2" style="max-width:1000px">
    <div class="card"><div class="card-h"><h3>Profile</h3><span class="badge plain b-navy">${ROLE_LABEL[p.role]}</span></div>
      <div class="card-b photo-row">
        <span id="bigAv">${avatarHtml(p, 'avatar xl')}</span>
        <div><b>Profile photo</b><p class="dk-muted" style="margin:2px 0 10px">Shown on your profile in the top right of the dashboard. A clear head-and-shoulders photo works best.</p>
          <div class="row"><label class="btn btn-gold btn-sm">${icon('camera')} ${p.avatar_url ? 'Change photo' : 'Upload photo'}<input type="file" id="ph0" accept="image/jpeg,image/png,image/webp" hidden></label>
          ${p.avatar_url ? '<button class="btn btn-sm" id="rmPh" type="button">Remove</button>' : ''}</div></div></div>
      <form class="card-b" id="pf" style="border-top:1px solid var(--line)">
        <div class="field"><label>Full name</label><input class="input" id="n" value="${esc(p.full_name)}"></div>
        <div class="field"><label>Email</label><input class="input" value="${esc(p.email)}" disabled></div>
        <div class="row-2"><div class="field"><label>Phone</label><input class="input" id="ph" value="${esc(p.phone || '')}"></div>
        <div class="field"><label>Job title (shown under your name)</label><input class="input" id="jt" value="${esc(p.job_title || '')}" placeholder="e.g. RCIC – IRB"></div></div>
        <div class="row" style="justify-content:flex-end"><button class="btn btn-primary" type="submit">Save profile</button></div>
      </form></div>
    <div class="grid">
      <div class="card"><div class="card-h"><h3>Two-step verification</h3>${ready.length ? '<span class="badge b-GREEN">On</span>' : '<span class="badge b-AMBER">Off</span>'}</div>
        <div class="card-b"><p style="margin-bottom:12px">${ready.length ? 'Each sign-in asks for your password and a 6-digit code.' : 'Protect your account: each sign-in asks for your password and a 6-digit code.'}${staffMust ? ' Required for all staff.' : ''} Adding a second method is a good backup if you lose your phone.</p>
          ${ready.map((f) => `<div class="row" style="gap:10px;padding:9px 0;border-top:1px solid var(--line)">${icon(f.factor_type === 'phone' ? 'phone' : 'lock')}<div style="flex:1"><b>${f.factor_type === 'phone' ? `Text message to ••• ${esc(last4(f.phone))}` : 'Authenticator app'}</b><br><small class="dk-muted">Added ${esc(new Date(f.created_at).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' }))}</small></div>
            ${!staffMust || ready.length > 1 ? `<button class="btn btn-sm" data-unf="${f.id}">Remove</button>` : ''}</div>`).join('')}
          <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:12px"><button class="btn ${ready.length ? '' : 'btn-gold'}" id="mfaOn">${icon('lock')} ${totp.length ? 'Move app to a new phone' : 'Add authenticator app'}</button>
            <button class="btn" id="smsOn">${icon('phone')} ${phones.length ? 'Change text number' : 'Add text-message codes'}</button></div>
          ${staffMust ? '<small class="dk-muted" style="display:block;margin-top:10px">Lost your phone and have no backup method? Ask the owner to reset it on Team &amp; Access.</small>' : ''}</div></div>
      <div class="card"><div class="card-h"><h3>Password</h3></div><form class="card-b" id="pw">
        <div class="field"><label>New password</label><input class="input" type="password" id="p1" autocomplete="new-password"></div>
        <div class="field"><label>Confirm new password</label><input class="input" type="password" id="p2" autocomplete="new-password"></div>
        <div class="row" style="justify-content:flex-end"><button class="btn" type="submit">Change password</button></div></form></div>
      <div class="card"><div class="card-h"><h3>${icon('bell')} Notifications on your phone</h3></div><div class="card-b" id="np">
        <p class="dk-muted" style="margin:0 0 10px;font-size:13px">Everything always shows in the bell. Choose what also pops up on your phone or computer.</p>
        <label style="display:flex;gap:8px;margin-bottom:6px"><input type="radio" name="npm" value="all"> <span><b>Everything</b></span></label>
        <label style="display:flex;gap:8px;margin-bottom:10px"><input type="radio" name="npm" value="important"> <span><b>Only important</b><br><small class="dk-muted">Morning brief, sign-in alerts, calls, signed agreements, client replies, approvals, meetings and money. Comments, goals, scripts and updates wait in the bell.</small></span></label>
        <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="npq"> <span>Quiet hours: nothing from</span>
          <select class="input" id="npf" style="width:auto;padding:4px 8px">${[...Array(24).keys()].map((h) => `<option value="${h}">${String(h).padStart(2, '0')}:00</option>`).join('')}</select> to
          <select class="input" id="npt" style="width:auto;padding:4px 8px">${[...Array(24).keys()].map((h) => `<option value="${h}">${String(h).padStart(2, '0')}:00</option>`).join('')}</select></label>
        <small class="dk-muted" style="display:block;margin-top:4px">Sign-in alerts always come through.</small>
        <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn btn-primary btn-sm" type="button" id="npSave">Save</button></div></div></div>
    </div></div>`;
  {
    const np = p.notify_prefs || {}, $n = (q) => el.querySelector(q);
    (el.querySelector(`input[name="npm"][value="${np.mode === 'important' ? 'important' : 'all'}"]`) || {}).checked = true;
    $n('#npq').checked = !!np.quiet; $n('#npf').value = String(np.quiet_from ?? 21); $n('#npt').value = String(np.quiet_to ?? 7);
    $n('#npSave').onclick = async () => {
      const v = { mode: el.querySelector('input[name="npm"]:checked')?.value || 'all', quiet: $n('#npq').checked, quiet_from: +$n('#npf').value, quiet_to: +$n('#npt').value };
      const { error } = await db.from('profiles').update({ notify_prefs: v }).eq('id', p.id);
      if (error) return fail(error);
      state.profile.notify_prefs = v; toast('Notification settings saved');
    };
  }

  signatureCards(el).catch(() => {});

  el.querySelector('#pf').onsubmit = async (e) => {
    e.preventDefault();
    const patch = { full_name: el.querySelector('#n').value.trim(), phone: el.querySelector('#ph').value.trim() || null, job_title: el.querySelector('#jt').value.trim() || null };
    const { error } = await db.from('profiles').update(patch).eq('id', p.id);
    if (error) return fail(error);
    Object.assign(state.profile, patch); toast('Profile saved');
    window.dispatchEvent(new Event('profile-changed'));
  };

  const setAvatar = async (url) => {
    const { error } = await db.from('profiles').update({ avatar_url: url }).eq('id', p.id);
    if (error) throw error;
    state.profile.avatar_url = url;
    window.dispatchEvent(new Event('profile-changed'));
    render(el);
  };
  el.querySelector('#ph0').onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      if (file.size > 15 * 1024 * 1024) throw new Error('That image is too large. Choose one under 15 MB.');
      const blob = await squareJpeg(file, 400);
      const path = `${p.id}/avatar-${Date.now()}.jpg`;
      const { error } = await db.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
      if (error) throw error;
      const old = p.avatar_url;
      await setAvatar(db.storage.from('avatars').getPublicUrl(path).data.publicUrl);
      const oldPath = old && old.split('/avatars/')[1];
      if (oldPath && oldPath.startsWith(p.id + '/')) db.storage.from('avatars').remove([oldPath]);
      toast('Photo updated');
    } catch (err) { fail(err); }
  };
  el.querySelector('#rmPh')?.addEventListener('click', async () => {
    try {
      const oldPath = p.avatar_url.split('/avatars/')[1];
      await setAvatar(null);
      if (oldPath && oldPath.startsWith(p.id + '/')) db.storage.from('avatars').remove([oldPath]);
      toast('Photo removed');
    } catch (err) { fail(err); }
  });
  el.querySelector('#pw').onsubmit = async (e) => {
    e.preventDefault();
    const a = el.querySelector('#p1').value, b = el.querySelector('#p2').value;
    if (a !== b) return fail(new Error('The passwords do not match.'));
    if (a.length < 10 || !/[a-z]/.test(a) || !/[A-Z]/.test(a) || !/\d/.test(a)) return fail(new Error('Use at least 10 characters with upper and lower case letters and a number.'));
    const { error } = await db.auth.updateUser({ password: a });
    if (error) return fail(error);
    e.target.reset(); toast('Password changed');
  };
  el.querySelectorAll('[data-unf]').forEach((b) => (b.onclick = async () => {
    if (!(await confirmBox('Remove this method', ready.length > 1 ? 'You will still sign in with your other method.' : 'Your account will only be protected by your password.', 'Remove', true))) return;
    const { error } = await db.auth.mfa.unenroll({ factorId: b.dataset.unf }); if (error) return fail(error);
    toast('Removed'); render(el);
  }));
  const clearUnfinished = async () => { for (const f of (factors?.all || []).filter((x) => x.status !== 'verified')) await db.auth.mfa.unenroll({ factorId: f.id }); };
  el.querySelector('#mfaOn')?.addEventListener('click', async () => {
    await clearUnfinished();
    const { data, error } = await db.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Authenticator ${Date.now()}` });
    if (error) return fail(error);
    modal({
      title: 'Set up your authenticator app',
      body: `<ol style="margin-left:18px;line-height:1.7"><li>Open your authenticator app and add an account.</li><li>Scan this QR code (or enter the key below).</li><li>Type the 6-digit code it shows.</li></ol>
        <div class="qr"><img src="${esc(data.totp.qr_code)}" alt="QR code" style="width:180px;height:180px"></div>
        <p style="font-size:12px;color:var(--muted);text-align:center;word-break:break-all">Key: ${esc(data.totp.secret)}</p>
        <div class="field" style="margin-top:12px"><label>6-digit code</label><input class="input otp" id="code" inputmode="numeric" maxlength="6"></div>`,
      actions: [{ label: 'Cancel', onClick: async () => { await db.auth.mfa.unenroll({ factorId: data.id }); } },
        { label: 'Verify & save', cls: 'btn-primary', onClick: async (m) => {
          const { data: ch, error: e1 } = await db.auth.mfa.challenge({ factorId: data.id }); if (e1) throw e1;
          const { error: e2 } = await db.auth.mfa.verify({ factorId: data.id, challengeId: ch.id, code: m.querySelector('#code').value.trim() });
          if (e2) throw new Error('That code is not correct. Try the newest code.');
          for (const f of totp) await db.auth.mfa.unenroll({ factorId: f.id });   // the new phone works, so the old app entry goes
          toast(totp.length ? 'Your new phone is set up' : 'Authenticator app added'); render(el);
        } }],
    });
  });
  el.querySelector('#smsOn')?.addEventListener('click', async () => {
    await clearUnfinished();
    let fid = null, cid = null;
    modal({
      title: 'Text-message codes',
      body: `<div class="field"><label>Mobile number</label><div class="row" style="gap:8px"><input class="input" id="tn" type="tel" placeholder="+1 403 555 0123" value="${esc(p.phone || '')}"><button class="btn" type="button" id="tsend">Text me a code</button></div></div>
        <div class="field"><label>6-digit code</label><input class="input otp" id="code" inputmode="numeric" maxlength="6" disabled></div>
        <small class="dk-muted">Text codes are easier, but an authenticator app is safer (texts can be redirected by phone-number fraud).</small>`,
      onOpen: (m) => { m.querySelector('#tsend').onclick = async () => {
        let num = m.querySelector('#tn').value.replace(/[^\d+]/g, ''); if (!num.startsWith('+')) num = (num.length === 10 ? '+1' : '+') + num;
        try {
          if (fid) await db.auth.mfa.unenroll({ factorId: fid });
          const { data, error } = await db.auth.mfa.enroll({ factorType: 'phone', phone: num, friendlyName: `Phone ${Date.now()}` });
          if (error) throw new Error(/disabled|not enabled|not supported|unsupported/i.test(error.message) ? 'Text-message codes are not switched on for this office yet. Use an authenticator app for now.' : error.message);
          fid = data.id;
          const { data: ch, error: e1 } = await db.auth.mfa.challenge({ factorId: fid }); if (e1) throw e1;
          cid = ch.id; m.querySelector('#code').disabled = false; m.querySelector('#code').focus(); toast('Code sent');
        } catch (e) { fail(e); }
      }; },
      actions: [{ label: 'Cancel', onClick: async () => { if (fid) await db.auth.mfa.unenroll({ factorId: fid }); } },
        { label: 'Verify & save', cls: 'btn-primary', onClick: async (m) => {
          if (!fid || !cid) throw new Error('Text yourself a code first.');
          const { error } = await db.auth.mfa.verify({ factorId: fid, challengeId: cid, code: m.querySelector('#code').value.trim() });
          if (error) throw new Error('That code is not correct or has expired.');
          for (const f of phones) await db.auth.mfa.unenroll({ factorId: f.id });
          toast('Text-message codes are on'); render(el);
        } }],
    });
  });
}

/** Centre-crops an image file to a square JPEG of the given size. */
function squareJpeg(file, size) {
  return new Promise((resolve, reject) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const side = Math.min(img.width, img.height), c = document.createElement('canvas');
      c.width = c.height = size;
      c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
      URL.revokeObjectURL(url);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not process that image.'))), 'image/jpeg', 0.88);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not an image we can read.')); };
    img.src = url;
  });
}

// ── Email signature (same design as the Outlook signature) and handwritten signature ──
async function signatureCards(el) {
  const p = state.profile;
  const { data: row } = await db.from('profiles').select('email_sig').eq('id', p.id).single();
  const sg = row?.email_sig || {};
  const f = (k, label, ph = '', type = 'input') => `<div class="field"><label>${label}</label>${type === 'textarea'
    ? `<textarea class="input" data-s="${k}" rows="3" placeholder="${esc(ph)}">${esc(sg[k] || '')}</textarea>` : `<input class="input" data-s="${k}" value="${esc(sg[k] || '')}" placeholder="${esc(ph)}">`}</div>`;
  el.insertAdjacentHTML('beforeend', `<div class="grid g-2" style="max-width:1000px;margin-top:18px">
    <div class="card"><div class="card-h"><h3>Email signature</h3></div><form class="card-b" id="sigf">
      <p class="dk-muted" style="margin-bottom:12px">Added to emails sent from the dashboard (receipts, invoices, signing links, the Email page), with the Graceful logo. Your name comes from your profile above.</p>
      <div class="row-2">${f('credentials', 'Credentials after your name', 'e.g. RCIC-IRB')}${f('title', 'Title', 'e.g. Case Assistant')}</div>
      <div class="row-2">${f('college_id', 'CICC College ID (RCICs only)', 'e.g. R1056136')}${f('phone', 'Phone', '403-915-4230')}</div>
      ${f('location', 'Location line', 'Lethbridge, Alberta | Serving clients across Canada')}
      ${f('footer', 'Land acknowledgement or note under the line (optional)', '', 'textarea')}
      <div class="row" style="justify-content:flex-end"><button class="btn btn-primary" type="submit">Save signature</button></div></form></div>
    <div class="grid">
      <div class="card"><div class="card-h"><h3>Preview</h3></div><div class="card-b" id="sigPrev" style="background:#fff;overflow:auto"><span class="dk-muted">Loading…</span></div></div>
      <div class="card"><div class="card-h"><h3>Handwritten signature</h3></div><div class="card-b">
        <p class="dk-muted" style="margin-bottom:10px">Printed on the receipts you issue and offered when you sign agreements. Only you can see or use it.</p>
        <div id="hsig"></div><div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn btn-primary" id="hsigSave" type="button">Save handwritten signature</button></div></div></div></div></div>`);
  const prev = async () => {
    const st = await callFn('comms', { action: 'status' }).catch(() => null);
    el.querySelector('#sigPrev').innerHTML = st?.signature_html || '<span class="dk-muted">Preview is shown once email is connected.</span>';
  };
  prev();
  el.querySelector('#sigf').onsubmit = async (e) => {
    e.preventDefault();
    const v = Object.fromEntries([...el.querySelectorAll('[data-s]')].map((i) => [i.dataset.s, i.value.trim()]).filter(([, x]) => x));
    const { error } = await db.from('profiles').update({ email_sig: v }).eq('id', p.id);
    if (error) return fail(error);
    toast('Signature saved'); prev();
  };
  const { signaturePad } = await import('./agreement.js');
  const pad = await signaturePad(el.querySelector('#hsig'), { reuse: true });
  el.querySelector('#hsigSave').onclick = async () => {
    const sig = pad();
    if (!sig) return toast('Draw or type your signature first.');
    const { error } = await db.from('user_signatures').upsert({ user_id: p.id, signature: sig, updated_at: new Date().toISOString() });
    if (error) return fail(error);
    toast('Handwritten signature saved');
  };
}
