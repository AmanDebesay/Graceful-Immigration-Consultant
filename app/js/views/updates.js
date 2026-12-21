// System updates: what's new in the dashboard and how to use it. Drafted automatically from the change history,
// approved by the owner, then sent to the team (a notification each). Everyone reads the sent ones here.
import { db, state, esc, icon, fmtDate, timeAgo, toast, fail, callFn, confirmBox, ROLE_LABEL } from '../core.js';
import { md } from './assistant.js';

const ROLES = ['rcic', 'case_manager', 'bookkeeper', 'assistant', 'marketing'];
const who = (a) => (!a || !a.length ? 'Everyone on the team' : a.map((r) => ROLE_LABEL[r] || r).join(', '));

export async function render(el, [openId] = []) {
  const owner = state.profile?.role === 'owner';
  const [{ data: sent }, { data: drafts }] = await Promise.all([
    db.from('system_updates').select('*').eq('status', 'sent').order('sent_at', { ascending: false }).limit(50),
    owner ? db.from('system_updates').select('*').eq('status', 'draft').order('created_at', { ascending: false }).limit(1) : { data: [] }]);
  const d = (drafts || [])[0];
  el.innerHTML = `${CSS}<div class="su-head"><span class="su-badge">${icon('sparkle')} System updates</span><h2>What's new in your dashboard</h2>
      <p>New features and how to use them${owner ? '. Drafts are written for you automatically; nothing goes to the team until you approve it.' : '.'}</p></div>
    ${owner ? (d ? `<div class="card su-draft"><div class="card-b">
        <div class="su-dh"><span class="badge b-gold">Draft · waiting for your approval</span><small class="dk-muted">Written ${timeAgo(d.created_at)} from ${(d.changes || []).length} change${(d.changes || []).length === 1 ? '' : 's'}</small></div>
        <div class="alert warn" id="newer" style="display:none;margin:8px 0"></div>
        <div class="su-grid"><div>
          <div class="field"><label>Title</label><input class="input" id="t" value="${esc(d.title)}" maxlength="200"></div>
          <div class="field"><label>Message <small class="dk-muted">## for headings, - for bullets, **bold**</small></label><textarea class="input" id="b" rows="16">${esc(d.body)}</textarea></div>
          <div class="field"><label>Send to</label><div class="su-aud"><label><input type="checkbox" id="all" ${!(d.audience || []).length ? 'checked' : ''}> Everyone on the team</label>
            ${ROLES.map((r) => `<label><input type="checkbox" data-r="${r}" ${(d.audience || []).includes(r) ? 'checked' : ''}> ${esc(ROLE_LABEL[r] || r)}</label>`).join('')}</div></div>
        </div><div><label class="su-pl">Preview: how the team sees it</label><div class="su-card su-prev" id="pv"></div></div></div>
        <div class="su-btns"><button class="btn btn-ghost" id="no">Discard</button><button class="btn" id="again">${icon('sparkle')} Write it again</button><div class="grow"></div>
          <button class="btn" id="save">Save</button><button class="btn btn-gold" id="send">${icon('send')} Approve &amp; send</button></div></div></div>`
      : `<div class="card"><div class="card-b su-none"><span>${icon('check')} No draft waiting. A draft is written automatically when the dashboard changes.</span><button class="btn btn-sm" id="check">${icon('sparkle')} Check for changes now</button></div></div>`) : ''}
    <div class="su-list">${(sent || []).map((u) => `<article class="su-card${u.id === openId ? ' open' : ''}" id="u-${u.id}"><div class="su-meta"><span>${icon('sparkle')} ${fmtDate(u.sent_at)}</span>${owner ? `<span class="dk-muted">To: ${esc(who(u.audience))}</span>` : ''}</div>
        <h3>${esc(u.title)}</h3><div class="su-body">${md(u.body)}</div></article>`).join('') || `<div class="card"><div class="empty">${icon('sparkle')}<div>No system updates yet.</div></div></div>`}</div>`;
  const $ = (q) => el.querySelector(q);
  if (openId) setTimeout(() => $(`#u-${openId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
  if (!owner) return;
  $('#check')?.addEventListener('click', async (e) => {
    const b = e.currentTarget; b.disabled = true; b.innerHTML = 'Checking…';
    try { const r = await callFn('system-updates', { action: 'draft' }); if (r.draft) render(el, []); else { toast(r.note || 'No new changes since the last update.'); b.disabled = false; b.innerHTML = `${icon('sparkle')} Check for changes now`; } }
    catch (err) { fail(err); b.disabled = false; b.innerHTML = `${icon('sparkle')} Check for changes now`; }
  });
  if (!d) return;
  // Changes made after this draft was written: offer to write it again so they are included
  callFn('system-updates', { action: 'draft' }).then((r) => {
    if (!r?.newer || !$('#newer')) return;
    $('#newer').style.display = '';
    $('#newer').innerHTML = `${icon('info')} <b>${r.newer} newer change${r.newer === 1 ? '' : 's'}</b> since this draft was written. Click <b>Write it again</b> to include ${r.newer === 1 ? 'it' : 'them'} (your edits to this draft are replaced).`;
  }).catch(() => {});
  const aud = () => ($('#all').checked ? [] : [...el.querySelectorAll('[data-r]:checked')].map((x) => x.dataset.r));
  const preview = () => { $('#pv').innerHTML = `<div class="su-meta"><span>${icon('sparkle')} Today</span></div><h3>${esc($('#t').value)}</h3><div class="su-body">${md($('#b').value)}</div>`; };
  el.addEventListener('input', preview); preview();
  $('#all').onchange = () => { if ($('#all').checked) el.querySelectorAll('[data-r]').forEach((x) => (x.checked = false)); };
  el.querySelectorAll('[data-r]').forEach((x) => (x.onchange = () => { if (x.checked) $('#all').checked = false; if (!aud().length) $('#all').checked = true; }));
  const save = async () => { const { error } = await db.from('system_updates').update({ title: $('#t').value.trim(), body: $('#b').value, audience: aud() }).eq('id', d.id); if (error) throw error; };
  $('#save').onclick = async () => { try { await save(); toast('Saved'); } catch (e) { fail(e); } };
  $('#no').onclick = async () => {
    if (!(await confirmBox('Discard this update', 'Discard this draft? Nothing is sent. The next draft will cover only changes made after it.', 'Discard', true))) return;
    const { error } = await db.from('system_updates').update({ status: 'dismissed' }).eq('id', d.id); if (error) return fail(error); toast('Discarded'); render(el, []);
  };
  $('#again').onclick = async (e) => {
    if (!(await confirmBox('Write it again', 'Write a new draft from the same changes? Your edits to this draft are replaced.', 'Write again'))) return;
    const b = e.currentTarget; b.disabled = true; b.innerHTML = 'Writing…';
    try { await callFn('system-updates', { action: 'draft', force: true }); render(el, []); } catch (err) { fail(err); b.disabled = false; b.innerHTML = `${icon('sparkle')} Write it again`; }
  };
  $('#send').onclick = async () => {
    if (!$('#t').value.trim() || !$('#b').value.trim()) return fail(new Error('Write a title and a message first.'));
    if (!(await confirmBox('Approve & send', `Send “${$('#t').value.trim()}” to ${who(aud())}? Each person gets a notification and can read it on System updates.`, 'Send'))) return;
    try { await save(); const { data: n, error } = await db.rpc('system_update_send', { p_id: d.id }); if (error) throw error; toast(`Sent to ${n} team member${n === 1 ? '' : 's'}`); render(el, []); } catch (e) { fail(e); }
  };
}

/** Dashboard, owner only: write a draft once a day when the dashboard has changed, and show a banner when one is waiting. */
export async function ownerBanner(box) {
  if (!box || state.profile?.role !== 'owner') return;
  const today = new Date().toLocaleDateString('en-CA');
  let checked = null; try { checked = localStorage.getItem('gi_su_check'); } catch (e) { /* private window */ }
  if (checked !== today) { try { localStorage.setItem('gi_su_check', today); } catch (e) { /* private window */ } await callFn('system-updates', { action: 'draft' }).catch(() => null); }
  const { data } = await db.from('system_updates').select('id, title').eq('status', 'draft').limit(1);
  if (!data?.length || !box.isConnected) return;
  box.innerHTML = `<a class="su-ban" href="#/updates">${icon('sparkle')}<span><b>A System update is ready for your review</b><small>${esc(data[0].title)} · approve it to send it to the team</small></span><em>Review &amp; send ${icon('arrowr')}</em></a>
    <style>.su-ban{display:flex;gap:12px;align-items:center;margin-bottom:14px;padding:12px 16px;border-radius:14px;background:linear-gradient(120deg,#FFF3D6,#F7D47F);color:#3A2A05 !important;text-decoration:none;box-shadow:0 10px 24px rgba(0,0,0,.2)}
      .su-ban>svg{width:22px;height:22px;flex:none}.su-ban span{flex:1;display:flex;flex-direction:column}.su-ban small{color:#6B4E12}.su-ban em{font-style:normal;font-weight:800;display:inline-flex;gap:4px;align-items:center}.su-ban em svg{width:15px;height:15px}</style>`;
}

const CSS = `<style>
.su-head{color:#fff;margin-bottom:14px}.su-head h2{font-family:var(--serif);font-size:26px;margin:6px 0 4px}.su-head p{margin:0;color:#E9D8AE}
.su-badge{display:inline-flex;gap:6px;align-items:center;font-size:12px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#F2C462}.su-badge svg{width:15px;height:15px}
.su-draft{margin-bottom:18px;border:2px solid #E2AE45 !important}.su-dh{display:flex;gap:10px;align-items:center;margin-bottom:12px}
.su-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px}.su-pl{display:block;font-weight:600;font-size:13px;margin-bottom:6px}
.su-aud{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:13.5px}.su-aud label{display:flex;gap:6px;align-items:center}
.su-btns{display:flex;gap:8px;align-items:center;margin-top:12px}.su-btns .grow{flex:1}
.su-none{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap}.su-none span{display:flex;gap:6px;align-items:center;color:#067647}.su-none svg{width:16px;height:16px}
.su-list{display:flex;flex-direction:column;gap:14px;max-width:900px}
.su-card{background:#FFFEFB;border:1px solid #EBD39A;border-radius:16px;padding:18px 22px;box-shadow:0 12px 28px rgba(0,0,0,.18);color:#1C2333}
.su-card.open{border:2px solid #E2AE45}.su-card h3{font-family:var(--serif);color:#0B2A5C;font-size:20px;margin:4px 0 8px}
.su-meta{display:flex;gap:12px;align-items:center;font-size:12px;color:#B8861F;font-weight:700}.su-meta svg{width:13px;height:13px}
.su-body h4{color:#0B2A5C;margin:14px 0 4px}.su-body p{margin:6px 0}.su-body ul,.su-body ol{margin:6px 0 6px 20px}
.su-prev{max-height:520px;overflow:auto;box-shadow:none}
@media (max-width:900px){.su-grid{grid-template-columns:1fr}}
</style>`;
