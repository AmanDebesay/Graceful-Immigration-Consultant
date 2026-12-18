import { db, state, can, esc, icon, STAGES, stageBadge, triageBadge, staffName, staffOptions, timeAgo, modal, toast, clientAvatar } from '../core.js';
import { clearFinCache, downloadCsv } from '../fin.js';

export async function render(el) {
  let stage = 'all', q = '', section = 'active', prio = 'all', joined = [];
  el.innerHTML = `<div class="toolbar">
      <input class="input" id="q" placeholder="Search name, email or phone" style="max-width:300px">
      <select class="input" id="stage" style="max-width:220px"><option value="all">All stages</option>${STAGES.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
      <div class="grow"></div>
      <button class="btn" id="csv">${icon('file')} Export CSV</button>
      ${can('crm.edit') ? `<button class="btn" id="imp">${icon('upload')} Import CSV</button>` : ''}
      ${can('crm.edit') ? `<button class="btn btn-primary" id="add">${icon('plus')} New client</button>` : ''}
    </div><div class="ct-sec" id="sec"></div><div class="card"><div class="table-wrap" id="list"></div></div>
    <style>.ct-sec{display:flex;gap:6px;margin:0 0 10px;flex-wrap:wrap}.ct-sec button{border:1px solid var(--line,#E4E7EC);background:#fff;border-radius:999px;padding:5px 14px;font:inherit;font-size:13px;font-weight:600;cursor:pointer;color:#344054}
    .th-f{border:0;background:none;cursor:pointer;padding:0 2px;margin-left:4px;color:#98A2B3;display:inline-flex;vertical-align:middle;border-radius:4px}.th-f svg{width:13px;height:13px}.th-f.on{color:#fff;background:#C9A24A}
    .ct-join{display:inline-flex !important;gap:4px;align-items:center;margin-top:2px;font-size:11.5px !important;color:#8A6D1F !important;background:#FFF6DB;border-radius:999px;padding:1px 8px;width:max-content}.ct-join svg{width:11px;height:11px}
    .ct-sec button.on{background:#0B2A5C;color:#fff;border-color:#0B2A5C}.ct-sec button b{margin-left:6px;font-size:12px;opacity:.75}</style>`;

  let rows = [];
  async function load() {
    let query = db.from('contacts').select('*').is('file_of', null).order('created_at', { ascending: false }).limit(500);
    if (prio === 'none') query = query.is('priority', null); else if (prio !== 'all') query = query.eq('priority', prio);
    if (!joined.length) joined = (await db.from('contacts').select('id, full_name, file_of, file_role').not('file_of', 'is', null)).data || [];
    if (stage !== 'all') query = query.eq('stage', stage);
    else if (section === 'active') query = query.not('stage', 'in', '(completed,abandoned,closed_lost)');
    else if (section !== 'all') query = query.eq('stage', section);
    drawSections();
    if (q) { const like = `%${q.replace(/[%_,()]/g, '')}%`; query = query.or(`full_name.ilike.${like},email.ilike.${like},phone.ilike.${like}`); }
    const { data, error } = await query;
    const box = el.querySelector('#list');
    if (error) { box.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
    rows = data;
    if (!data.length) { box.innerHTML = `<div class="empty">${icon('users')}<div>No contacts found.</div></div>`; return; }
    const th = (ic, l) => `<th><span class="th-i">${icon(ic)}${l}</span></th>`;
    const when = (d) => `<span class="td-i">${icon('calendar')}${d}</span>`;
    const fth = (ic, l, k, on) => `<th><span class="th-i">${icon(ic)}${l}<button class="th-f ${on ? 'on' : ''}" data-filt="${k}" title="Filter by ${l.toLowerCase()}">${icon('down')}</button></span></th>`;
    box.innerHTML = `<table class="t t-rich"><thead><tr>${th('users', 'Name')}${th('phone', 'Phone')}${fth('layers', 'Stage', 'stage', stage !== 'all')}${fth('award', 'Priority', 'prio', prio !== 'all')}${th('user', 'Owner')}${th('calendar', 'Last contacted')}${th('calendar', 'Added')}<th></th></tr></thead><tbody>
      ${data.map((c) => `<tr class="click" data-id="${c.id}">
        <td><div class="cell-name">${clientAvatar(c, 'avatar')}<div><b>${esc(c.full_name)}</b><span>${esc(c.email || '')}</span>${joined.filter((j) => j.file_of === c.id).map((j) => `<span class="ct-join">${icon('users')} ${esc(j.full_name)} · ${({ sponsor: 'sponsor', payer: 'payer', family: 'family', duplicate: 'same person', other: 'on file' })[j.file_role] || 'on file'}</span>`).join('')}</div></div></td>
        <td class="td-strong">${esc(c.phone || '—')}</td><td>${stageBadge(c.stage)}</td><td>${c.priority ? triageBadge(c.priority) : '<span class="badge plain">—</span>'}</td>
        <td><span class="td-i">${icon('user')}${c.assigned_to ? esc(staffName(c.assigned_to)) : 'Unassigned'}</span></td>
        <td>${when(c.last_activity_at ? timeAgo(c.last_activity_at) : 'Never')}</td><td>${when(timeAgo(c.created_at))}</td>
        <td><button class="row-more" data-more="${c.id}" aria-label="More">⋯</button></td></tr>`).join('')}</tbody></table>`;
    box.querySelectorAll('[data-more]').forEach((b) => (b.onclick = (e) => {
      e.stopPropagation();
      document.querySelector('.dropdown')?.remove();
      const c = data.find((x) => x.id === b.dataset.more), d = document.createElement('div'); d.className = 'dropdown';
      d.innerHTML = `<button data-a="open">${icon('user')} Open client</button>${c.email ? `<button data-a="mail">${icon('mail')} Email</button>` : ''}${c.phone ? `<button data-a="call">${icon('phone')} Call</button>` : ''}`;
      const r = b.getBoundingClientRect(); Object.assign(d.style, { position: 'fixed', top: `${r.bottom + 6}px`, left: `${Math.max(8, r.right - 190)}px`, right: 'auto', zIndex: 50 });
      document.body.appendChild(d);
      d.onclick = (ev) => { const a = ev.target.closest('[data-a]')?.dataset.a; d.remove();
        if (a === 'open') location.hash = `#/contacts/${c.id}`; if (a === 'mail') location.href = `mailto:${c.email}`; if (a === 'call') location.href = `tel:${c.phone}`; };
      setTimeout(() => document.addEventListener('click', () => d.remove(), { once: true }));
    }));
    box.querySelectorAll('tr[data-id]').forEach((tr) => (tr.onclick = () => (location.hash = `#/contacts/${tr.dataset.id}`)));
    // column filters: Stage and Priority
    box.querySelectorAll('[data-filt]').forEach((b) => (b.onclick = (e) => {
      e.stopPropagation(); document.querySelector('.dropdown')?.remove();
      const k = b.dataset.filt, d = document.createElement('div'); d.className = 'dropdown';
      const opts = k === 'stage' ? [['all', 'All stages'], ...STAGES] : [['all', 'All priorities'], ['RED', 'Red'], ['AMBER', 'Amber'], ['GREEN', 'Green'], ['none', 'No priority']];
      const curV = k === 'stage' ? stage : prio;
      d.innerHTML = opts.map(([v, l]) => `<button data-v="${v}">${v === curV ? icon('check') : '<span style="display:inline-block;width:16px"></span>'} ${esc(l)}</button>`).join('');
      const r = b.getBoundingClientRect(); Object.assign(d.style, { position: 'fixed', top: `${r.bottom + 6}px`, left: `${Math.max(8, r.left - 20)}px`, right: 'auto', zIndex: 50, maxHeight: '60vh', overflow: 'auto' });
      document.body.appendChild(d);
      d.onclick = (ev) => { const v = ev.target.closest('[data-v]')?.dataset.v; d.remove(); if (!v) return;
        if (k === 'stage') { stage = v; el.querySelector('#stage').value = v; } else prio = v;
        load(); };
      setTimeout(() => document.addEventListener('click', () => d.remove(), { once: true }));
    }));
  }

  // counts for the section buttons
  async function drawSections() {
    const n = async (f) => (await f(db.from('contacts').select('id', { count: 'exact', head: true }).is('file_of', null))).count ?? 0;
    const [act, done, ab, lost] = await Promise.all([n((x) => x.not('stage', 'in', '(completed,abandoned,closed_lost)')), n((x) => x.eq('stage', 'completed')), n((x) => x.eq('stage', 'abandoned')), n((x) => x.eq('stage', 'closed_lost'))]);
    const S = [['active', 'Active', act], ['completed', 'Service completed', done], ['abandoned', 'Abandoned by client', ab], ['closed_lost', 'Lost', lost], ['all', 'All', act + done + ab + lost]];
    el.querySelector('#sec').innerHTML = S.map(([k, l, c]) => `<button data-sec="${k}" class="${section === k && stage === 'all' ? 'on' : ''}">${l}<b>${c}</b></button>`).join('');
  }
  el.querySelector('#sec').onclick = (e) => { const b = e.target.closest('[data-sec]'); if (!b) return; section = b.dataset.sec; stage = 'all'; el.querySelector('#stage').value = 'all'; load(); };

  let t;
  el.querySelector('#q').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { q = e.target.value.trim(); load(); }, 250); };
  el.querySelector('#stage').onchange = (e) => { stage = e.target.value; load(); };
  el.querySelector('#csv').onclick = () => {
    const cols = ['full_name', 'email', 'phone', 'citizenship', 'language', 'stage', 'priority', 'source', 'created_at'];
    downloadCsv('contacts.csv', [cols, ...rows.map((r) => cols.map((k) => r[k] ?? ''))]);
  };
  el.querySelector('#add')?.addEventListener('click', () => openAdd());
  el.querySelector('#imp')?.addEventListener('click', () => {
    const input = document.createElement('input'); input.type = 'file'; input.accept = '.csv,text/csv';
    input.onchange = async () => {
      const text = await input.files[0].text();
      const parse = (line) => { const out = []; let cur = '', q = false; for (let i = 0; i < line.length; i++) { const ch = line[i];
        if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
        else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out.map((x) => x.trim()); };
      const lines = text.split(/\r?\n/).filter((l) => l.trim());
      const head = parse(lines[0]).map((h) => h.toLowerCase());
      const col = (...names) => head.findIndex((h) => names.some((n) => h.includes(n)));
      const iName = col('full name', 'name'), iFirst = col('first'), iLast = col('last'), iEmail = col('email'), iPhone = col('phone', 'mobile'), iCit = col('citizenship', 'country'), iLang = col('language');
      const rows2 = lines.slice(1).map(parse).map((r) => ({
        full_name: iName >= 0 && !head[iName].includes('first') && !head[iName].includes('last') ? r[iName] : [r[iFirst], r[iLast]].filter(Boolean).join(' '),
        email: iEmail >= 0 ? (r[iEmail] || '').toLowerCase() || null : null, phone: iPhone >= 0 ? r[iPhone] || null : null,
        citizenship: iCit >= 0 ? r[iCit] || null : null, language: iLang >= 0 ? r[iLang] || null : null, source: 'import', created_by: state.profile.id,
      })).filter((r) => r.full_name);
      if (!rows2.length) return toast('No rows found. The file needs a "Name" (or First/Last name) column.', true);
      modal({ title: 'Import contacts', body: `<p>Found <b>${rows2.length}</b> contacts. Contacts whose email already exists will be skipped.</p>
        <div class="table-wrap" style="max-height:260px;margin-top:10px"><table class="t"><tbody>${rows2.slice(0, 8).map((r) => `<tr><td>${esc(r.full_name)}</td><td>${esc(r.email || '')}</td><td>${esc(r.phone || '')}</td></tr>`).join('')}</tbody></table></div>`,
        actions: [{ label: 'Cancel' }, { label: `Import ${rows2.length}`, cls: 'btn-primary', onClick: async () => {
          let ok = 0, skipped = 0;
          for (let i = 0; i < rows2.length; i += 200) {
            const chunk = rows2.slice(i, i + 200);
            const { data, error } = await db.from('contacts').upsert(chunk, { onConflict: 'email', ignoreDuplicates: true }).select('id');
            if (error) { for (const r of chunk) { const { error: e } = await db.from('contacts').insert(r); e ? skipped++ : ok++; } } else { ok += data.length; skipped += chunk.length - data.length; }
          }
          clearFinCache(); toast(`Imported ${ok} contacts${skipped ? `, skipped ${skipped}` : ''}`); load();
        } }] });
    };
    input.click();
  });
  if (location.hash.includes('new=1') && can('crm.edit')) openAdd();
  load();

  function openAdd() {
    modal({
      title: 'New client',
      body: `<div class="field"><label>Full name *</label><input class="input" id="n"></div><div id="cc"></div>
        <div class="row-2"><div class="field"><label>Email</label><input class="input" id="e" type="email"></div>
        <div class="field"><label>Phone</label><input class="input" id="p" type="tel"></div></div>
        <div class="row-2"><div class="field"><label>Stage</label><select class="input" id="s">${STAGES.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
        <div class="field"><label>Assigned to</label><select class="input" id="a">${staffOptions(state.profile.id)}</select></div></div>
        <div class="field"><label>Source</label><select class="input" id="src"><option value="phone">Phone call</option><option value="walk-in">Walk-in</option><option value="referral">Referral</option><option value="whatsapp">WhatsApp</option><option value="social">Social media</option><option value="website">Website</option><option value="other">Other</option></select></div>`,
      onOpen: (m) => {
        // Conflict check (CICC Code): is this person, their email or phone already in the dashboard, as a client, payer, co-signer or flagged person?
        let t;
        const check = () => { clearTimeout(t); t = setTimeout(async () => {
          const name = m.querySelector('#n').value.trim(), email = m.querySelector('#e').value.trim(), phone = m.querySelector('#p').value.replace(/\D/g, '').slice(-10);
          const parts = name.split(/\s+/).filter((x) => x.length > 2), ors = [...parts.map((x) => `full_name.ilike.%${x.replace(/[%_,()]/g, '')}%`), ...(email ? [`email.ilike.${email.replace(/[%_,()]/g, '')}`] : []), ...(phone.length >= 7 ? [`phone.ilike.%${phone.slice(-7)}%`] : [])];
          if (!ors.length) { m.querySelector('#cc').innerHTML = ''; m.dataset.cc = ''; return; }
          const [{ data: cs }, { data: signers }, fl] = await Promise.all([db.from('contacts').select('id, full_name, email, phone, stage').or(ors.join(',')).limit(8),
            name.length > 3 ? db.from('agreement_signers').select('name, agreements(number, contact_id)').ilike('name', `%${parts[parts.length - 1] || name}%`).limit(5) : { data: [] },
            import('../flags.js').then(async (f) => f.matchFlags(await f.loadFlags(), { name, phone, email })).catch(() => [])]);
          const hits = [...(cs || []).map((c) => `<a href="#/contacts/${c.id}" target="_blank">${esc(c.full_name)}</a> <small>(client · ${esc(c.email || c.phone || c.stage)})</small>`),
            ...(signers || []).map((x) => `${esc(x.name)} <small>(co-signer on ${esc(x.agreements?.number || 'an agreement')})</small>`), ...(fl || []).map((f) => `<b style="color:#B42318">⚑ ${esc(f.name)}</b> <small>(flagged)</small>`)];
          m.dataset.cc = hits.length ? hits.map((h) => h.replace(/<[^>]+>/g, '')).join('; ') : 'none';
          m.querySelector('#cc').innerHTML = hits.length ? `<div class="alert info" style="margin:-4px 0 10px"><b>Conflict check:</b> already in the dashboard: ${hits.join(' · ')}. Make sure acting for this person is not a conflict of interest.</div>`
            : `<div class="dk-muted" style="font-size:12px;margin:-6px 0 10px">✓ Conflict check: no one with this name, email or phone in the dashboard.</div>`;
        }, 350); };
        ['#n', '#e', '#p'].forEach((s) => m.querySelector(s).addEventListener('input', check));
      },
      actions: [{ label: 'Cancel' }, { label: 'Add client', cls: 'btn-primary', onClick: async (m) => {
        const full_name = m.querySelector('#n').value.trim();
        if (!full_name) throw new Error('Enter a name.');
        const email = m.querySelector('#e').value.trim().toLowerCase() || null;
        const { data, error } = await db.from('contacts').insert({
          full_name, email, phone: m.querySelector('#p').value.trim() || null, stage: m.querySelector('#s').value,
          assigned_to: m.querySelector('#a').value || null, source: m.querySelector('#src').value, created_by: state.profile.id,
        }).select('id').single();
        if (error) throw new Error(error.code === '23505' ? 'A contact with this email already exists.' : error.message);
        await db.from('activities').insert({ type: 'note', contact_id: data.id, author_id: state.profile.id, body: `Conflict check when the file was opened: ${m.dataset.cc && m.dataset.cc !== 'none' ? 'possible matches reviewed: ' + m.dataset.cc : 'no matches in the dashboard'}.` });
        toast('Contact added');
        location.hash = `#/contacts/${data.id}`;
      } }],
    });
  }
}
