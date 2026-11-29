// Welcome email for a new team member: a branded message (logo, welcome banner, first-week steps, their details,
// a sign-off from the owner), edited and previewed in a pop-up, and sent from the office mailbox.
import { db, state, esc, ROLE_LABEL, modal, toast, callFn } from './core.js';

const SITE = 'https://gracefulimmigration.ca';
const ROLE_LINE = {
  marketing: 'You will make our videos and graphics, run our social media pages and help more families find us.',
  assistant: 'You will keep our clients and files moving: calling clients, collecting documents and keeping the team organized.',
  case_manager: 'You will guide our clients’ files from the first document to the final decision.',
  bookkeeper: 'You will keep our books accurate: invoices, payments, expenses and reports.',
  rcic: 'You will advise our clients and lead their applications with care.',
  owner: 'You will help lead Graceful Immigration.',
};
const STEPS = (role) => [
  ['Open your account', 'Use the invitation email from us to choose your password, then sign in at <b>gracefulimmigration.ca/app</b>. Set up two-step verification with an authenticator app on your phone.'],
  ['Read your guide', 'In the dashboard, open <b>How it works</b>. It explains your pages in a few minutes.'],
  ['Sign your agreement', 'Your agreement arrives by email to sign online. It is also in <b>My Documents</b>.'],
  role === 'marketing'
    ? ['See what is assigned to you', 'Your goals are in <b>Goals &amp; KPIs</b> and your first videos are in <b>Video Scripts</b>. Ask anything in <b>Comments &amp; questions</b>.']
    : ['See what is assigned to you', 'Your tasks are in <b>Tasks</b> and your targets in <b>Goals &amp; KPIs</b>. Ask anything in <b>Team Chat</b>.'],
];
const longDate = (d) => (d ? new Date(d + 'T12:00:00').toLocaleDateString('en-CA', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }) : '');
const paras = (t) => esc(t).split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px">${p.replace(/\n/g, '<br>')}</p>`).join('');

export function welcomeHtml(m) {
  const o = m.org || {};
  const row = (k, v) => (v ? `<tr><td style="padding:9px 14px;color:#6B7385;font-size:13px;border-bottom:1px solid #EEE8DB;width:38%">${k}</td><td style="padding:9px 14px;font-size:13.5px;color:#1C2333;border-bottom:1px solid #EEE8DB"><b>${v}</b></td></tr>` : '');
  return `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#F6F1E7;padding:24px 0;font-family:Arial,Helvetica,sans-serif"><tr><td align="center">
<table cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:640px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #E7DECB">
  <tr><td style="background:#0B2A5C;padding:26px 28px 22px;border-bottom:4px solid #D6A23A">
    <table cellpadding="0" cellspacing="0" border="0" width="100%"><tr>
      <td style="width:74px;vertical-align:middle"><img src="${SITE}/public/img/logo-emblem.png" width="62" alt="Graceful Immigration" style="display:block;width:62px;height:auto;border:0"></td>
      <td style="vertical-align:middle;padding-left:12px"><span style="color:#E8C877;font-size:11px;letter-spacing:2.5px;font-weight:bold">${esc(String(o.business_name || 'Graceful Immigration Consultant Inc.').toUpperCase())}</span><br>
        <span style="color:#ffffff;font-family:Georgia,'Times New Roman',serif;font-size:27px;font-weight:bold;line-height:1.25">Welcome to the team, ${esc(m.first)}! &#127881;</span></td></tr></table>
    ${m.roleLabel ? `<div style="margin-top:14px;color:#DCE4F2;font-size:14px;line-height:1.5">You are joining us as our <b style="color:#F2C462">${esc(m.roleLabel)}</b>.${m.roleLine ? ` ${esc(m.roleLine)}` : ''}</div>` : ''}
  </td></tr>
  <tr><td style="padding:26px 28px 6px;font-size:15px;line-height:1.65;color:#1C2333">${paras(m.message)}</td></tr>
  ${m.showDetails ? `<tr><td style="padding:4px 28px 10px"><table cellpadding="0" cellspacing="0" border="0" width="100%" style="border:1px solid #E7DECB;border-radius:10px;border-collapse:separate;overflow:hidden">
    <tr><td colspan="2" style="background:#FBF5E6;padding:10px 14px;font-size:11px;letter-spacing:2px;color:#9A6B12;font-weight:bold">YOUR DETAILS</td></tr>
    ${row('Role', esc(m.roleLabel))}${row('Start date', esc(longDate(m.start)))}${row('First day', esc(m.firstDay))}${row('Your company email', esc(m.workEmail))}${row('Your contact', esc(m.contact))}</table></td></tr>` : ''}
  ${m.showSteps ? `<tr><td style="padding:14px 28px 4px"><div style="font-family:Georgia,'Times New Roman',serif;font-size:19px;color:#0B2A5C;font-weight:bold;margin-bottom:12px">Your first week, step by step</div>
    ${STEPS(m.role).map(([t, d], i) => `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-bottom:12px"><tr>
      <td style="width:42px;vertical-align:top"><div style="width:32px;height:32px;border-radius:16px;background:#D6A23A;color:#2A1C04;font-weight:bold;font-size:15px;text-align:center;line-height:32px">${i + 1}</div></td>
      <td style="vertical-align:top;font-size:14px;line-height:1.55;color:#344054"><b style="color:#0B2A5C;font-size:14.5px">${t}</b><br>${d}</td></tr></table>`).join('')}</td></tr>` : ''}
  <tr><td align="center" style="padding:14px 28px 24px"><a href="${SITE}/app/${m.showGuide ? '#/guide' : ''}" style="background:#E2AE45;background-image:linear-gradient(180deg,#F7D47F,#E2AE45);color:#2A1C04;font-weight:bold;font-size:15px;text-decoration:none;padding:14px 30px;border-radius:12px;display:inline-block">Open your Practice Hub</a>
    ${m.showGuide ? '<div style="font-size:12.5px;color:#667085;margin-top:8px">Opens “How it works”, your short guide to the dashboard.</div>' : ''}</td></tr>
  <tr><td style="padding:0 28px 26px;font-size:15px;line-height:1.6;color:#1C2333">We are so glad you are here.<br><br>Warm regards,<br>
    <span style="font-family:Georgia,'Times New Roman',serif;font-size:18px;color:#0B2A5C;font-weight:bold">${esc(m.from)}</span><br><span style="color:#667085;font-size:13px">${esc(m.fromTitle)}<br>${esc(o.business_name || '')}</span></td></tr>
  <tr><td style="background:#0B2A5C;padding:16px 28px;color:#B9C6DC;font-size:11.5px;line-height:1.6;text-align:center">
    <b style="color:#E8C877">${esc(o.business_name || '')}</b><br>${esc(o.address || '')}${o.phone ? ` · ${esc(o.phone)}` : ''}<br><a href="${SITE}" style="color:#E8C877;text-decoration:none">www.gracefulimmigration.ca</a>${o.rcic_name ? ` · ${esc(o.rcic_name)}, RCIC-IRB${o.licence_number ? ` · CICC ${esc(o.licence_number)}` : ''}` : ''}<br>
    <span style="color:#8797B3">This email is for ${esc(m.first)} only. Please keep company information confidential.</span></td></tr>
</table></td></tr></table>`;
}

const defaultMessage = (first, org) => `Hi ${first},

On behalf of everyone at ${String(org.business_name || 'Graceful Immigration').replace(/\.$/, '')}, welcome! We are excited to have you with us.

Our mission is simple: guide every family and individual on their journey to Canada with honesty, care and excellence. Your work will be a big part of that, and we are here to support you every step of the way.

Below are a few steps to help you get started. If anything is unclear, just reply to this email or message me in Team Chat.`;

/** Opens the welcome email editor for a team member (profile row). */
export async function sendWelcome(p) {
  const org = (await db.from('org_settings').select('*').eq('id', 1).single()).data || {};
  const { data: agr } = await db.from('staff_agreements').select('data, employee_email').eq('profile_id', p.id).order('created_at', { ascending: false }).limit(1);
  const a = agr?.[0]?.data || {};
  const first = (p.full_name || '').split(' ')[0] || 'there';
  const me = state.profile;
  const personal = a.employee_email && a.employee_email.toLowerCase() !== (p.email || '').toLowerCase() ? a.employee_email : '';
  const model = (m) => ({
    org, first: m.querySelector('#wFirst').value.trim() || first, role: p.role, roleLabel: m.querySelector('#wRole').value.trim(), roleLine: ROLE_LINE[p.role] || '',
    start: m.querySelector('#wStart').value, firstDay: m.querySelector('#wDay').value.trim(), workEmail: p.email, contact: m.querySelector('#wContact').value.trim(),
    message: m.querySelector('#wMsg').value, showSteps: m.querySelector('#wSteps').checked, showDetails: m.querySelector('#wDet').checked, showGuide: true,
    from: me.full_name || org.rcic_name || '', fromTitle: me.job_title || (me.role === 'owner' ? 'Founder & RCIC' : ROLE_LABEL[me.role] || ''),
  });
  modal({
    title: `Welcome email for ${p.full_name || p.email}`,
    wide: true,
    body: `<div class="we-grid"><div>
      <div class="field"><label>To (one or more, separated by commas)</label><input class="input" id="wTo" value="${esc([p.email, personal].filter(Boolean).join(', '))}"></div>
      <div class="field"><label>Subject</label><input class="input" id="wSub" value="${esc(`Welcome to the team, ${first}! 🎉`)}"></div>
      <div class="row-2"><div class="field"><label>First name in the email</label><input class="input" id="wFirst" value="${esc(first)}"></div>
        <div class="field"><label>Role shown</label><input class="input" id="wRole" value="${esc(p.job_title || a.role_title || ROLE_LABEL[p.role] || '')}"></div></div>
      <div class="row-2"><div class="field"><label>Start date</label><input class="input" type="date" id="wStart" value="${esc(a.start_date || '')}"></div>
        <div class="field"><label>First day (time, place or Teams)</label><input class="input" id="wDay" placeholder="e.g. 9:00 a.m., Teams call"></div></div>
      <div class="field"><label>Your contact</label><input class="input" id="wContact" value="${esc(`${me.full_name || ''}${org.phone ? ' · ' + org.phone : ''}`)}"></div>
      <div class="field"><label>Your message</label><textarea class="input" id="wMsg" rows="9">${esc(defaultMessage(first, org))}</textarea></div>
      <label class="row" style="gap:8px"><input type="checkbox" id="wSteps" checked> Include “Your first week, step by step”</label>
      <label class="row" style="gap:8px;margin-top:6px"><input type="checkbox" id="wDet" checked> Include “Your details” box</label>
      </div><div><div class="we-lab">Preview</div><iframe id="wPrev" class="we-prev" title="Email preview"></iframe></div></div>
      <style>.we-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);gap:18px}.we-prev{width:100%;height:640px;border:1px solid #E7DECB;border-radius:12px;background:#F6F1E7}
      .we-lab{font-size:12px;font-weight:700;color:var(--muted);margin-bottom:6px;text-transform:uppercase;letter-spacing:.06em}@media(max-width:900px){.we-grid{grid-template-columns:1fr}.we-prev{height:480px}}</style>`,
    onOpen: (m) => {
      const draw = () => { m.querySelector('#wPrev').srcdoc = `<!doctype html><meta charset="utf-8"><body style="margin:0">${welcomeHtml(model(m))}</body>`; };
      m.querySelectorAll('input, textarea').forEach((x) => x.addEventListener('input', draw)); m.querySelectorAll('input[type=checkbox]').forEach((x) => x.addEventListener('change', draw));
      draw();
    },
    actions: [{ label: 'Cancel' }, { label: 'Send welcome email', cls: 'btn-gold', onClick: async (m) => {
      const to = m.querySelector('#wTo').value.split(/[,;\s]+/).filter(Boolean);
      if (!to.length || to.some((x) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x))) throw new Error('Please check the email address(es) in “To”.');
      const d = model(m), html = welcomeHtml(d);
      const text = `${d.message}\n\nOpen your Practice Hub: ${SITE}/app/#/guide\n\nWarm regards,\n${d.from}\n${org.business_name || ''}`;
      await callFn('comms', { action: 'send', from: 'shared', to: to.join(','), subject: m.querySelector('#wSub').value.trim() || `Welcome to the team, ${d.first}!`, body: text, html });
      toast(`Welcome email sent to ${to.join(', ')}`);
    } }],
  });
}
