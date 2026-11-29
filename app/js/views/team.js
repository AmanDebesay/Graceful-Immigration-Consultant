import { db, state, esc, icon, ROLE_LABEL, roleBadge, initials, modal, confirmBox, toast, fail, rpc, callFn, loadStaff, fmtDate } from '../core.js';

const STAFF_ROLES = ['owner', 'rcic', 'case_manager', 'bookkeeper', 'assistant', 'marketing'];
const EDITABLE_ROLES = ['rcic', 'case_manager', 'bookkeeper', 'assistant', 'marketing'];

export async function render(el) {
  const isOwner = state.profile.role === 'owner';
  const [people, perms, rolePerms, mfaRows] = await Promise.all([
    db.from('profiles').select('*').order('role').order('full_name'),
    db.from('permissions').select('*').order('category'),
    db.from('role_permissions').select('*'),
    db.rpc('staff_mfa_status'),
  ]);
  // Who has never opened the dashboard (invite expired, or stuck before their first visit).
  const { data: ws } = await db.from('work_sessions').select('user_id').limit(5000);
  const visited = new Set((ws || []).map((w) => w.user_id));
  const never = (p) => p.active && p.role !== 'client' && !visited.has(p.id);
  const mfa = new Map((mfaRows.data || []).map((r) => [r.user_id, r.enabled]));
  const has = new Set((rolePerms.data || []).map((r) => `${r.role}:${r.permission}`));
  const staff = (people.data || []).filter((p) => p.role !== 'client');
  const clients = (people.data || []).filter((p) => p.role === 'client');

  el.innerHTML = `
    <div class="toolbar"><div class="grow"></div><button class="btn btn-primary" id="invite">${icon('plus')} Invite team member</button></div>
    <div class="card" style="margin-bottom:18px"><div class="card-h"><h3>Team members</h3><small style="color:var(--muted)">${staff.length} people</small></div>
      <div class="table-wrap"><table class="t"><thead><tr><th>Name</th><th>Role</th><th>Job title</th><th>Status</th><th>Two-step</th><th>Since</th><th></th></tr></thead><tbody>
      ${staff.map((p) => `<tr><td><div class="cell-name"><span class="avatar sm">${esc(initials(p.full_name || p.email))}</span><div><b>${esc(p.full_name || '—')}</b><span>${esc(p.email)}</span></div></div></td>
        <td>${roleBadge(p.role)}</td><td>${esc(p.job_title || '—')}</td>
        <td>${!p.active ? '<span class="badge">Deactivated</span>' : never(p) ? '<span class="badge b-AMBER" title="Invited, but has never opened the dashboard">Not seen in the dashboard yet</span>' : '<span class="badge b-GREEN">Active</span>'}</td>
        <td>${mfa.get(p.id) ? '<span class="badge b-GREEN">On</span>' : '<span class="badge b-AMBER" title="They will be asked to set it up at their next sign-in">Not set up</span>'}</td><td>${fmtDate(p.created_at)}</td>
        <td style="text-align:right;white-space:nowrap">${p.id !== state.profile.id ? `${isOwner && mfa.get(p.id) ? `<button class="btn btn-sm" data-mfa="${p.id}" title="Lost phone: they set up a new authenticator at their next sign-in">Reset two-step</button> ` : ''}${never(p) ? `<button class="btn btn-sm btn-gold" data-resend="${p.id}" title="Email a new link to open the account and choose a password (the old one expired)">${icon('mail')} Resend invite</button> ` : ''}${p.active ? `<button class="btn btn-sm" data-welcome="${p.id}" title="Send a branded welcome email">🎉 Welcome email</button> ` : ''}<button class="btn btn-sm" data-edit="${p.id}">Change access</button>` : '<small style="color:var(--muted)">You</small>'}</td></tr>`).join('')}
      </tbody></table></div></div>

    <div class="card" style="margin-bottom:18px"><div class="card-h"><h3>What each role can do</h3>
      <small style="color:var(--muted)">${isOwner ? 'Tick to grant. Owners always have full access.' : 'Only an owner can change these.'}</small></div>
      <div class="table-wrap"><table class="t perm-table"><thead><tr><th>Permission</th>${EDITABLE_ROLES.map((r) => `<th>${ROLE_LABEL[r]}</th>`).join('')}</tr></thead><tbody>
      ${(perms.data || []).map((p) => `<tr><td><b>${esc(p.label)}</b><br><small style="color:var(--muted)">${esc(p.category)}</small></td>
        ${EDITABLE_ROLES.map((r) => `<td><input type="checkbox" data-role="${r}" data-perm="${p.key}" ${has.has(`${r}:${p.key}`) ? 'checked' : ''} ${isOwner ? '' : 'disabled'} aria-label="${esc(ROLE_LABEL[r] + ': ' + p.label)}"></td>`).join('')}</tr>`).join('')}
      </tbody></table></div></div>

    <div class="card"><div class="card-h"><h3>Client portal accounts</h3><small style="color:var(--muted)">${clients.length} clients</small></div>
      ${clients.length ? `<div class="table-wrap"><table class="t"><tbody>${clients.map((p) => `<tr><td>${esc(p.full_name)}</td><td>${esc(p.email)}</td>
        <td>${p.active ? '<span class="badge b-GREEN">Active</span>' : '<span class="badge">Deactivated</span>'}</td>
        <td style="text-align:right"><button class="btn btn-sm" data-edit="${p.id}">Change access</button></td></tr>`).join('')}</tbody></table></div>`
      : '<div class="empty" style="padding:28px">No client accounts yet. Invite a client with the role “Client” to give them portal access.</div>'}</div>`;

  const resend = async (p, btn) => {
    if (!(await confirmBox('Resend invite', `Email ${p.full_name || p.email} a new link to open their account at ${p.email}? The link works once, for about one hour, so ask them to open it soon.`, 'Send new invite'))) return;
    btn.disabled = true;
    try { const r = await callFn('invite-user', { action: 'resend', user_id: p.id }); toast(`New ${r.kind === 'invite' ? 'invitation' : 'password link'} sent to ${r.email}`); }
    catch (e) { fail(e); }
    btn.disabled = false;
  };
  el.querySelectorAll('[data-welcome]').forEach((b) => (b.onclick = async () => (await import('../welcome-email.js')).sendWelcome(staff.find((x) => x.id === b.dataset.welcome)).catch(fail)));
  el.querySelectorAll('[data-resend]').forEach((b) => (b.onclick = () => resend(people.data.find((x) => x.id === b.dataset.resend), b)));
  el.querySelectorAll('[data-mfa]').forEach((b) => (b.onclick = async () => {
    const p = staff.find((x) => x.id === b.dataset.mfa);
    if (!(await confirmBox('Reset two-step verification', `Use this when ${p.full_name || p.email} has lost their phone. Their authenticator stops working and they set up a new one at their next sign-in. Confirm who you are talking to first.`, 'Reset', true))) return;
    try { await callFn('invite-user', { action: 'reset_mfa', user_id: p.id }); toast('Two-step verification reset'); render(el); } catch (e) { fail(e); }
  }));
  el.querySelectorAll('input[data-perm]').forEach((cb) => (cb.onchange = async () => {
    try { await rpc('set_role_permission', { p_role: cb.dataset.role, p_permission: cb.dataset.perm, p_enabled: cb.checked }); toast('Permission updated'); }
    catch (e) { cb.checked = !cb.checked; fail(e); }
  }));

  el.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => {
    const p = people.data.find((x) => x.id === b.dataset.edit);
    const roles = p.role === 'client' ? ['client', ...STAFF_ROLES] : [...STAFF_ROLES, 'client'];
    modal({
      title: `Access for ${p.full_name || p.email}`,
      body: `<div class="field"><label>Role</label><select class="input" id="r">${roles.filter((r) => isOwner || r !== 'owner')
        .map((r) => `<option value="${r}" ${r === p.role ? 'selected' : ''}>${ROLE_LABEL[r]}</option>`).join('')}</select></div>
        <label class="row" style="gap:8px"><input type="checkbox" id="act" ${p.active ? 'checked' : ''}> Account active (untick to block sign-in)</label>`,
      actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async (m) => {
        const role = m.querySelector('#r').value, active = m.querySelector('#act').checked;
        if (!active && !(await confirmBox('Deactivate account', `${p.full_name || p.email} will no longer be able to sign in.`, 'Deactivate', true))) return false;
        await rpc('set_user_access', { p_user: p.id, p_role: role, p_active: active });
        toast('Access updated'); await loadStaff(); render(el);
      } }],
    });
  }));

  el.querySelector('#invite').onclick = () => modal({
    title: 'Invite team member',
    body: `<p style="color:var(--muted);margin-bottom:14px">They'll get an email with a link to set their password.</p>
      <div class="field"><label>Full name</label><input class="input" id="n"></div>
      <div class="field"><label>Email (staff must use a company address)</label><input class="input" id="e" type="email" placeholder="name@gracefulimmigration.ca"></div>
      <div class="row-2"><div class="field"><label>Role</label><select class="input" id="r">${[...STAFF_ROLES, 'client'].filter((r) => isOwner || r !== 'owner')
        .map((r) => `<option value="${r}" ${r === 'assistant' ? 'selected' : ''}>${ROLE_LABEL[r]}</option>`).join('')}</select></div>
      <div class="field"><label>Job title (optional)</label><input class="input" id="j"></div></div>`,
    actions: [{ label: 'Cancel' }, { label: 'Send invite', cls: 'btn-primary', onClick: async (m) => {
      await callFn('invite-user', { full_name: m.querySelector('#n').value, email: m.querySelector('#e').value, role: m.querySelector('#r').value, job_title: m.querySelector('#j').value });
      toast('Invitation sent'); await loadStaff(); render(el);
    } }],
  });
}
