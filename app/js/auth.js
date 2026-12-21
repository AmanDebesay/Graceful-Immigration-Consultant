// Sign-in, password set/reset (from invite & recovery links) and two-factor challenge screens.
import { db, esc, fail } from './core.js';

const root = () => document.getElementById('app');
const appUrl = () => location.origin + location.pathname;

function frame(inner) {
  root().innerHTML = `<div class="auth">
    <div class="auth-art">
      <div class="brand"><img src="../public/img/logo-emblem.png" alt=""><b>Graceful</b></div>
      <div><h2>Practice management for Graceful Immigration</h2>
        <p>Assessments, clients, agreements and finances, all in one secure place hosted in Canada.</p></div>
      <small style="color:rgba(255,255,255,.55)">Authorized users only. Activity is logged.</small>
    </div>
    <div class="auth-form"><div class="auth-box">${inner}</div></div>
  </div>`;
}
const err = (msg) => { const b = document.getElementById('authMsg'); b.className = 'alert err'; b.textContent = msg; b.hidden = false; };
const ok = (msg) => { const b = document.getElementById('authMsg'); b.className = 'alert ok'; b.textContent = msg; b.hidden = false; };

export function showLogin(message) {
  frame(`<h1>Welcome back</h1><p>Sign in to your Graceful account.</p>
    <div id="authMsg" class="alert" hidden></div>
    <form id="loginForm">
      <div class="field"><label for="em">Email</label><input class="input" id="em" type="email" autocomplete="email" required></div>
      <div class="field"><label for="pw">Password</label><input class="input" id="pw" type="password" autocomplete="current-password" required></div>
      <button class="btn btn-primary" type="submit">Sign in</button>
    </form>
    <div class="auth-links"><a href="#" id="forgot">Forgot password?</a><a href="#" id="hasCode">Have a code?</a><a href="../public/index.html">Back to website</a></div>`);
  if (message) ok(message);
  document.getElementById('forgot').onclick = (e) => { e.preventDefault(); showForgot(); };
  document.getElementById('hasCode').onclick = (e) => { e.preventDefault(); showCode(em.value.trim()); };
  document.getElementById('loginForm').onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button'); btn.disabled = true;
    const { error } = await db.auth.signInWithPassword({ email: em.value.trim(), password: pw.value });
    btn.disabled = false;
    if (error) return err(error.message === 'Invalid login credentials' ? 'Email or password is incorrect.' : error.message);
    sessionStorage.removeItem('gi_auth_kind');
    location.hash = '#/';
    window.dispatchEvent(new Event('auth-changed'));
  };
}

function showForgot() {
  frame(`<h1>Reset password</h1><p>We'll email you a code to set a new password.</p>
    <div id="authMsg" class="alert" hidden></div>
    <form id="fForm"><div class="field"><label for="em">Email</label><input class="input" id="em" type="email" required></div>
    <button class="btn btn-primary" type="submit">Send reset email</button></form>
    <div class="auth-links"><a href="#" id="back">Back to sign in</a><a href="#" id="hasCode2">I already have a code</a></div>`);
  document.getElementById('hasCode2').onclick = (e) => { e.preventDefault(); showCode(em.value.trim()); };
  document.getElementById('back').onclick = (e) => { e.preventDefault(); showLogin(); };
  document.getElementById('fForm').onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button'); btn.disabled = true;
    const { error } = await db.auth.resetPasswordForEmail(em.value.trim(), { redirectTo: appUrl() });
    btn.disabled = false;
    if (error) return err(/rate limit/i.test(error.message) ? 'Too many reset emails were sent in the last hour. Please try again later or ask an administrator for a code.' : error.message);
    showCode(em.value.trim(), 'If an account exists for that email, a reset email is on its way. Click the link in it, or if the email shows a 6-digit code, enter it below. If the link says it has expired, ask your administrator for a code.');
  };
}

/** Set a password with a 6-digit code (from a reset/invite email, or given by an administrator).
    Codes survive email link scanners such as Microsoft 365 Safe Links, which use up one-time links. */
export function showCode(email = '', message) {
  frame(`<h1>Set your password</h1><p>Enter your email, the 6-digit code you received, and a new password.</p>
    <div id="authMsg" class="alert" hidden></div>
    <form id="cForm">
      <div class="field"><label for="em">Email</label><input class="input" id="em" type="email" autocomplete="email" required value="${esc(email)}"></div>
      <div class="field"><label for="code">6-digit code</label><input class="input otp" id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required></div>
      <div class="field"><label for="p1">New password</label><input class="input" id="p1" type="password" autocomplete="new-password" required minlength="10"></div>
      <div class="field"><label for="p2">Confirm password</label><input class="input" id="p2" type="password" autocomplete="new-password" required></div>
      <p style="font-size:12.5px;color:var(--muted);margin:-4px 0 14px">At least 10 characters, with upper and lower case letters and a number.</p>
      <button class="btn btn-primary" type="submit">Set password &amp; sign in</button>
    </form>
    <div class="auth-links"><a href="#" id="back">Back to sign in</a></div>`);
  if (message) ok(message);
  document.getElementById('back').onclick = (e) => { e.preventDefault(); showLogin(); };
  document.getElementById(email ? 'code' : 'em').focus();
  document.getElementById('cForm').onsubmit = async (e) => {
    e.preventDefault();
    if (p1.value !== p2.value) return err('The passwords do not match.');
    if (!/[a-z]/.test(p1.value) || !/[A-Z]/.test(p1.value) || !/\d/.test(p1.value) || p1.value.length < 10) {
      return err('Use at least 10 characters with upper and lower case letters and a number.');
    }
    const btn = e.target.querySelector('button'); btn.disabled = true;
    const mail = em.value.trim(), token = code.value.trim();
    window.__giCodeFlow = true;
    let res = await db.auth.verifyOtp({ email: mail, token, type: 'recovery' });
    if (res.error) res = await db.auth.verifyOtp({ email: mail, token, type: 'invite' });
    if (res.error) { window.__giCodeFlow = false; btn.disabled = false; return err('That code is wrong or has expired. Request a new one with "Forgot password?".'); }
    const { error } = await db.auth.updateUser({ password: p1.value });
    window.__giCodeFlow = false;
    btn.disabled = false;
    if (error && !/different from the old/i.test(error.message)) return err(error.message);
    sessionStorage.removeItem('gi_auth_kind');
    location.hash = '#/';
    window.dispatchEvent(new Event('auth-changed'));
  };
}

export function showSetPassword(kind) {
  frame(`<h1>${kind === 'invite' ? 'Welcome to Graceful' : 'Choose a new password'}</h1>
    <p>${kind === 'invite' ? 'Set a password to activate your account.' : 'Enter a new password for your account.'}</p>
    <div id="authMsg" class="alert" hidden></div>
    <form id="spForm">
      <div class="field"><label for="p1">New password</label><input class="input" id="p1" type="password" autocomplete="new-password" required minlength="10"></div>
      <div class="field"><label for="p2">Confirm password</label><input class="input" id="p2" type="password" autocomplete="new-password" required></div>
      <p style="font-size:12.5px;color:var(--muted);margin:-4px 0 14px">At least 10 characters, with upper and lower case letters and a number.</p>
      <button class="btn btn-primary" type="submit">Save password</button>
    </form>
    <div class="auth-links"><a href="#" id="toLogin">Already set your password? Sign in</a></div>`);
  document.getElementById('toLogin').onclick = async (e) => {
    e.preventDefault(); sessionStorage.removeItem('gi_auth_kind'); await db.auth.signOut(); showLogin();
  };
  document.getElementById('spForm').onsubmit = async (e) => {
    e.preventDefault();
    if (p1.value !== p2.value) return err('The passwords do not match.');
    if (!/[a-z]/.test(p1.value) || !/[A-Z]/.test(p1.value) || !/\d/.test(p1.value) || p1.value.length < 10) {
      return err('Use at least 10 characters with upper and lower case letters and a number.');
    }
    const btn = e.target.querySelector('button'); btn.disabled = true;
    const { error } = await db.auth.updateUser({ password: p1.value });
    window.__giCodeFlow = false;
    btn.disabled = false;
    if (error && !/different from the old/i.test(error.message)) return err(error.message);
    sessionStorage.removeItem('gi_auth_kind');
    location.hash = '#/';
    window.dispatchEvent(new Event('auth-changed'));
  };
}

export function showLinkError(desc) {
  showLogin();
  err(/expired|invalid/i.test(desc) ? 'That link has expired or was already used (some email security scanners open links automatically). Use "Have a code?" with the code from your email, or "Forgot password?".' : desc);
}

const lastDigits = (ph) => String(ph || '').replace(/\D/g, '').slice(-4);
const mfaErr = (x) => (/invalid|expired/i.test(x?.message || '') ? 'That code is not correct or has expired. Try the newest code.' : x?.message || String(x));

/** The code step after the password: the authenticator app or a text message, whichever the person set up. */
export function showMfaChallenge(factors) {
  const list = (Array.isArray(factors) ? factors : [{ id: factors, factor_type: 'totp' }]).filter(Boolean);
  let f = list.find((x) => x.factor_type === 'totp') || list[0];
  const draw = async () => {
    const phone = f.factor_type === 'phone', other = list.find((x) => x.factor_type !== f.factor_type);
    frame(`<h1>Two-step verification</h1><p>${phone ? `We texted a 6-digit code to your phone ending in <b>${esc(lastDigits(f.phone))}</b>.` : 'Enter the 6-digit code from your authenticator app.'}</p>
      <div id="authMsg" class="alert" hidden></div>
      <form id="mfaForm"><div class="field"><input class="input otp" id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required></div>
      <button class="btn btn-primary" type="submit">Verify</button></form>
      <div class="auth-links">${phone ? '<a href="#" id="resend">Text me a new code</a>' : ''}${other ? `<a href="#" id="swap">${other.factor_type === 'phone' ? 'Text me a code instead' : 'Use my authenticator app instead'}</a>` : ''}<a href="#" id="out">Use a different account</a></div>`);
    document.getElementById('out').onclick = async (e) => { e.preventDefault(); await db.auth.signOut(); showLogin(); };
    document.getElementById('swap')?.addEventListener('click', (e) => { e.preventDefault(); f = other; draw(); });
    let challengeId = null;
    const send = async () => { const { data, error } = await db.auth.mfa.challenge({ factorId: f.id }); if (error) { err(mfaErr(error)); return; } challengeId = data.id; };
    if (phone) await send();
    document.getElementById('resend')?.addEventListener('click', async (e) => { e.preventDefault(); await send(); if (challengeId) ok('A new code is on its way.'); });
    document.getElementById('code').focus();
    document.getElementById('mfaForm').onsubmit = async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('button'); btn.disabled = true;
      try {
        if (!phone || !challengeId) { const { data: ch, error: e1 } = await db.auth.mfa.challenge({ factorId: f.id }); if (e1) throw e1; challengeId = ch.id; }
        const { error: e2 } = await db.auth.mfa.verify({ factorId: f.id, challengeId, code: code.value.trim() });
        if (e2) throw e2;
        window.dispatchEvent(new Event('auth-changed'));
      } catch (x) { err(mfaErr(x)); if (!phone) challengeId = null; }
      finally { btn.disabled = false; }
    };
  };
  draw();
}

/** Staff must set up two-step verification before the dashboard opens: an authenticator app or text messages. */
export async function showMfaSetup() {
  // Abandoned, unfinished set-ups are cleared first.
  const { data: fs } = await db.auth.mfa.listFactors();
  for (const x of (fs?.all || []).filter((y) => y.status !== 'verified')) await db.auth.mfa.unenroll({ factorId: x.id });
  frame(`<h1>Protect your account</h1><p>Staff accounts need a second step when signing in, so a stolen password alone can never open client files. Choose how you want to get your codes:</p>
    <div id="authMsg" class="alert" hidden></div>
    <div style="display:grid;gap:10px;margin:6px 0 14px">
      <button class="btn btn-primary" id="useApp" style="justify-content:flex-start;padding:14px 16px;text-align:left"><span><b>Authenticator app</b> (recommended)<br><small style="font-weight:500;opacity:.85">Microsoft Authenticator or Google Authenticator on your phone. Works without signal.</small></span></button>
      <button class="btn" id="useSms" style="justify-content:flex-start;padding:14px 16px;text-align:left"><span><b>Text message</b><br><small style="font-weight:500;color:var(--muted)">A 6-digit code is texted to your mobile each time you sign in.</small></span></button>
    </div>
    <div id="setup"></div>
    <div class="auth-links"><a href="#" id="out">Sign out</a></div>`);
  document.getElementById('out').onclick = async (e) => { e.preventDefault(); await db.auth.signOut(); showLogin(); };
  const box = document.getElementById('setup');
  const done = () => { sessionStorage.removeItem('gi_auth_kind'); window.dispatchEvent(new Event('auth-changed')); };
  let pending = null;
  const clear = async () => { if (pending) { await db.auth.mfa.unenroll({ factorId: pending }).catch(() => {}); pending = null; } };

  document.getElementById('useApp').onclick = async () => {
    await clear();
    const { data, error } = await db.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Authenticator ${new Date().toISOString().slice(0, 10)}` });
    if (error) return err(error.message);
    pending = data.id;
    box.innerHTML = `<ol style="margin:0 0 10px 18px;line-height:1.7"><li>Open the app and add an account (choose “scan a QR code”).</li><li>Scan this code, or type the key below.</li><li>Enter the 6-digit code the app shows.</li></ol>
      <div class="qr" style="text-align:center"><img src="${esc(data.totp.qr_code)}" alt="QR code" style="width:180px;height:180px"></div>
      <p style="font-size:12px;color:var(--muted);text-align:center;word-break:break-all">Key: ${esc(data.totp.secret)}</p>
      <form id="vForm"><div class="field"><input class="input otp" id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required placeholder="6-digit code"></div>
      <button class="btn btn-primary" type="submit">Verify &amp; continue</button></form>`;
    document.getElementById('code').focus();
    document.getElementById('vForm').onsubmit = async (e) => {
      e.preventDefault(); const btn = e.target.querySelector('button'); btn.disabled = true;
      try {
        const { data: ch, error: e1 } = await db.auth.mfa.challenge({ factorId: data.id }); if (e1) throw e1;
        const { error: e2 } = await db.auth.mfa.verify({ factorId: data.id, challengeId: ch.id, code: code.value.trim() }); if (e2) throw e2;
        pending = null; done();
      } catch (x) { err(mfaErr(x)); } finally { btn.disabled = false; }
    };
  };

  document.getElementById('useSms').onclick = async () => {
    await clear();
    box.innerHTML = `<form id="pForm"><div class="field"><label for="ph">Mobile number</label><input class="input" id="ph" type="tel" autocomplete="tel" required placeholder="+1 403 555 0123"></div>
      <button class="btn btn-primary" type="submit">Text me a code</button></form>`;
    document.getElementById('ph').focus();
    document.getElementById('pForm').onsubmit = async (e) => {
      e.preventDefault(); const btn = e.target.querySelector('button'); btn.disabled = true;
      let num = ph.value.replace(/[^\d+]/g, ''); if (!num.startsWith('+')) num = (num.length === 10 ? '+1' : '+') + num;
      try {
        const { data, error } = await db.auth.mfa.enroll({ factorType: 'phone', phone: num, friendlyName: `Phone ${lastDigits(num)}` });
        if (error) throw new Error(/disabled|not enabled|not supported|unsupported/i.test(error.message) ? 'Text-message codes are not switched on for this office yet. Please use an authenticator app for now.' : error.message);
        pending = data.id;
        const { data: ch, error: e1 } = await db.auth.mfa.challenge({ factorId: data.id }); if (e1) throw e1;
        box.innerHTML = `<p>We texted a 6-digit code to the number ending in <b>${esc(lastDigits(num))}</b>.</p>
          <form id="vForm"><div class="field"><input class="input otp" id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required></div>
          <button class="btn btn-primary" type="submit">Verify &amp; continue</button></form>`;
        document.getElementById('code').focus();
        document.getElementById('vForm').onsubmit = async (ev) => {
          ev.preventDefault(); const b2 = ev.target.querySelector('button'); b2.disabled = true;
          try { const { error: e2 } = await db.auth.mfa.verify({ factorId: data.id, challengeId: ch.id, code: code.value.trim() }); if (e2) throw e2; pending = null; done(); }
          catch (x) { err(mfaErr(x)); } finally { b2.disabled = false; }
        };
      } catch (x) { err(mfaErr(x)); await clear(); btn.disabled = false; }
    };
  };
}

export { esc, fail };
