// IRCC Emails: emails from IRCC (and emails carrying one of our file numbers) found in the firm's mailbox every 15 minutes.
// Linked only on an exact number (our GIC/GI numbers, an IRCC application number or UCI on the file); the email and
// its attachments are then in the client's "04 Correspondence" folder. Here staff choose the client for the others,
// log each one in the client's Correspondence (scope question, response deadline), undo a wrong link or ignore one.
import { db, can, esc, icon, fmtDateTime, timeAgo, toast, fail, callFn, confirmBox, modal } from '../core.js';
import { searchContacts } from '../contact-search.js';

const TABS = [['needs_client', 'Needs a client'], ['linked', 'To log'], ['logged', 'Logged'], ['ignored', 'Ignored']];
const BY = { application_no: 'IRCC application number', uci: 'UCI', file_no: 'our file number', case_no: 'our case number', manual: 'chosen by staff' };

export async function render(el) {
  const edit = can('crm.edit');
  let tab = sessionStorage.getItem('gi_im_tab') || 'needs_client';

  async function draw() {
    const [{ data: rows, error }, counts, integ] = await Promise.all([
      db.from('ircc_mail').select('*, contacts(id, full_name, file_no), cases(case_number, title)').eq('status', tab).order('received_at', { ascending: false }).limit(200),
      Promise.all(TABS.map(([k]) => db.from('ircc_mail').select('id', { count: 'exact', head: true }).eq('status', k).then((r) => r.count || 0))),
      db.from('integration_settings').select('ircc_mail_checked_at, ircc_mail_errors').eq('id', 1).maybeSingle().then((r) => r.data).catch(() => null),
    ]);
    if (error) { el.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
    const errs = Object.entries(integ?.ircc_mail_errors || {});
    el.innerHTML = `<style>
      .im-head{display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;color:#fff;margin-bottom:14px}.im-head h2{font-family:var(--serif);font-size:28px;margin:4px 0}.im-head p{margin:0;color:#E9D8AE;max-width:760px}.im-head .grow{flex:1}
      .im-row{display:grid;grid-template-columns:1fr auto;gap:14px;padding:14px 16px;border-bottom:1px solid var(--line)}.im-row:last-child{border-bottom:0}
      .im-s{font-weight:700;color:var(--ink)}.im-m{font-size:12.5px;color:var(--muted);margin-top:2px}.im-p{font-size:13px;color:#344054;margin-top:6px;max-height:3.9em;overflow:hidden}
      .im-c{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;align-items:center}.im-chip{display:inline-flex;gap:5px;align-items:center;font-size:12px;padding:3px 9px;border-radius:99px;background:#EEF4FF;color:#0B2A5C;text-decoration:none}
      .im-act{display:flex;flex-direction:column;gap:6px;align-items:flex-end}.im-act .row{gap:6px}
      @media (max-width:760px){.im-row{grid-template-columns:1fr}.im-act{align-items:flex-start}}</style>
    <div class="im-head"><div><h2>IRCC Emails</h2><p>Emails from IRCC are filed in the client's folder when they carry an exact number we have on file (IRCC application number, UCI, our GIC file number or GI case number). Names alone never file an email: those wait here for you to choose. No AI reads these emails.</p></div><div class="grow"></div>
      <small style="color:#C9D3E6">${integ?.ircc_mail_checked_at ? `Checked ${timeAgo(integ.ircc_mail_checked_at)}` : ''}</small>${edit ? `<button class="btn btn-gold" id="scan">${icon('undo')} Check now</button>` : ''}</div>
    ${errs.length ? `<div class="alert warn">${icon('alert')} ${errs.map(([b, e]) => `${esc(b)}: ${esc(e)}`).join(' · ')}</div>` : ''}
    <div class="seg" id="tabs" style="margin-bottom:12px">${TABS.map(([k, l], i) => `<button data-k="${k}" class="${k === tab ? 'on' : ''}">${l} <b>${counts[i]}</b></button>`).join('')}</div>
    <div class="card"><div class="card-b" style="padding:0">${(rows || []).map((m) => `<div class="im-row" data-id="${m.id}">
      <div style="min-width:0"><div class="im-s">${esc(m.subject || '(no subject)')}</div>
        <div class="im-m">${esc(m.sender_name || m.sender || '')} · ${esc(fmtDateTime(m.received_at))}${m.kind === 'file_no' ? ' · carries our file number' : ''}</div>
        <div class="im-p">${esc(m.preview || '')}</div>
        <div class="im-c">${m.contacts ? `<a class="im-chip" href="#/contacts/${m.contacts.id}">${icon('user')} ${esc(m.contacts.full_name)} · ${esc(m.contacts.file_no || '')}</a><small class="dk-muted">by ${esc(BY[m.matched_by] || 'staff')}${m.cases ? ` · ${esc(m.cases.case_number)}` : ''}</small>` : ''}
          ${(m.saved || []).map((s) => `<a class="im-chip" href="${esc(s.web_url || '#')}" target="_blank" rel="noopener">${icon('file')} ${esc(s.name)}</a>`).join('')}
          ${!m.contacts && (m.candidates || []).length ? `<small class="dk-muted">Names found in the email:</small>${m.candidates.map((c) => `<button class="btn btn-sm" data-link="${m.id}" data-c="${c.id}">${icon('user')} ${esc(c.full_name)} · ${esc(c.file_no || '')}</button>`).join('')}` : ''}</div></div>
      <div class="im-act">${!edit ? '' : m.status === 'needs_client' ? `<button class="btn btn-sm btn-gold" data-pick="${m.id}">${icon('user')} Choose client</button><button class="btn btn-sm btn-ghost" data-ign="${m.id}">Ignore</button>`
        : m.status === 'linked' ? `<button class="btn btn-sm btn-gold" data-log="${m.id}">${icon('check')} Log it</button><div class="row"><button class="btn btn-sm btn-ghost" data-unlink="${m.id}" title="Wrong client: remove the copies from this client's folder">Unlink</button><button class="btn btn-sm btn-ghost" data-ign="${m.id}" title="Nothing to log (e.g. an automatic notice)">No need to log</button></div>`
        : m.status === 'ignored' ? `<button class="btn btn-sm" data-back="${m.id}">Restore</button>` : ''}</div></div>`).join('')
      || `<div class="empty" style="padding:28px">${tab === 'needs_client' ? 'No IRCC email is waiting for a client.' : tab === 'linked' ? 'Nothing to log.' : 'Nothing here yet.'}</div>`}</div></div>`;

    const row = (id) => rows.find((x) => x.id === id);
    el.querySelectorAll('#tabs [data-k]').forEach((b) => (b.onclick = () => { tab = b.dataset.k; sessionStorage.setItem('gi_im_tab', tab); draw(); }));
    el.querySelector('#scan')?.addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true; b.textContent = 'Reading the mailbox…';
      try { const r = await callFn('ircc-mail', { action: 'scan' }); toast(r.read ? `${r.read} new email(s): ${r.linked} filed, ${r.waiting} need a client` : 'No new IRCC emails'); }
      catch (err) { fail(err); }
      draw(); window.dispatchEvent(new Event('refresh-counts'));
    });
    const link = async (id, contactId) => {
      try { const r = await callFn('ircc-mail', { action: 'link', id, contact_id: contactId }); toast(`Filed in the client's folder (${r.saved} file${r.saved === 1 ? '' : 's'})`); tab = 'linked'; sessionStorage.setItem('gi_im_tab', tab); draw(); window.dispatchEvent(new Event('refresh-counts')); }
      catch (err) { fail(err); }
    };
    el.querySelectorAll('[data-link]').forEach((b) => (b.onclick = async () => {
      if (await confirmBox('File this email', `File "${row(b.dataset.link).subject}" in ${b.textContent.trim()}'s folder? Check it is really about this person.`, 'File it')) link(b.dataset.link, b.dataset.c);
    }));
    el.querySelectorAll('[data-pick]').forEach((b) => (b.onclick = () => pick((c) => link(b.dataset.pick, c.id))));
    el.querySelectorAll('[data-ign]').forEach((b) => (b.onclick = async () => {
      const m = row(b.dataset.ign);
      const { error: e } = await db.from('ircc_mail').update({ status: 'ignored' }).eq('id', m.id); if (e) return fail(e);
      if (m.task_id) await db.from('tasks').update({ done: true, done_at: new Date().toISOString() }).eq('id', m.task_id);
      toast('Moved to Ignored'); draw(); window.dispatchEvent(new Event('refresh-counts'));
    }));
    el.querySelectorAll('[data-back]').forEach((b) => (b.onclick = async () => {
      const m = row(b.dataset.back);
      const { error: e } = await db.from('ircc_mail').update({ status: m.contact_id ? 'linked' : 'needs_client' }).eq('id', m.id); if (e) return fail(e);
      draw(); window.dispatchEvent(new Event('refresh-counts'));
    }));
    el.querySelectorAll('[data-unlink]').forEach((b) => (b.onclick = async () => {
      const m = row(b.dataset.unlink);
      if (!(await confirmBox('Unlink this email', `Remove "${m.subject}" from ${m.contacts?.full_name}'s file? The copies saved in their 04 Correspondence folder are deleted, and the email goes back to "Needs a client".`, 'Unlink', true))) return;
      try { await callFn('ircc-mail', { action: 'unlink', id: m.id }); toast('Unlinked'); tab = 'needs_client'; sessionStorage.setItem('gi_im_tab', tab); draw(); window.dispatchEvent(new Event('refresh-counts')); } catch (err) { fail(err); }
    }));
    el.querySelectorAll('[data-log]').forEach((b) => (b.onclick = async () => {
      const m = row(b.dataset.log);
      const { data: cases } = await db.from('cases').select('id, case_number, title').eq('contact_id', m.contact_id).order('created_at', { ascending: false });
      const { logCorrespondence } = await import('./file.js');
      logCorrespondence({ contact: m.contacts, cases: cases || [],
        prefill: { direction: 'in', party: m.kind === 'ircc' ? 'ircc' : 'other', occurred_on: String(m.received_at).slice(0, 10), channel: 'Email', case_id: m.case_id, subject: (m.subject || '').slice(0, 300),
          summary: `Email from ${m.sender_name || m.sender}. Saved in 04 Correspondence${(m.saved || []).length ? `: ${m.saved.map((s) => s.name).join(', ')}` : ''}.`.slice(0, 900) },
        done: async (r) => {
          await db.from('ircc_mail').update({ status: 'logged', correspondence_id: r?.id || null }).eq('id', m.id);
          if (m.task_id) await db.from('tasks').update({ done: true, done_at: new Date().toISOString() }).eq('id', m.task_id);
          draw(); window.dispatchEvent(new Event('refresh-counts'));
        } });
    }));
  }

  // Client picker: name, file number or phone
  function pick(then) {
    let t;
    modal({ title: 'Choose the client', icon: 'user', body: `<input class="input" id="pq" placeholder="Name, file number (GIC-…) or phone" autocomplete="off"><div id="pr" style="margin-top:10px;max-height:46vh;overflow:auto"></div>`,
      onOpen: (m) => {
        const q = m.querySelector('#pq'), out = m.querySelector('#pr');
        q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(async () => {
          if (q.value.trim().length < 2) { out.innerHTML = ''; return; }
          const { data } = await searchContacts(db.from('contacts').select('id, full_name, file_no, email, phone'), q.value).limit(12);
          out.innerHTML = (data || []).map((c) => `<button class="btn" style="width:100%;justify-content:flex-start;margin-bottom:6px" data-c="${c.id}">${icon('user')} <b>${esc(c.full_name)}</b>&nbsp;<small class="dk-muted">${esc([c.file_no, c.email || c.phone].filter(Boolean).join(' · '))}</small></button>`).join('') || '<div class="dk-muted">No client found.</div>';
          out.querySelectorAll('[data-c]').forEach((b) => (b.onclick = () => { m.closest('.overlay')?.remove(); then((data || []).find((x) => x.id === b.dataset.c)); }));
        }, 250); });
      }, actions: [{ label: 'Cancel' }] });
  }

  draw().catch((e) => { el.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; });
}
