// "File at a glance" at the top of the client page: who the applicant(s) are (basic details, as many as needed), who the
// sponsor is, what the case is about, and the money received (from the payments and trust deposits linked to this client).
// Applicants, sponsor and the case note are kept in client_files.glance; the money is read from the books.
import { db, state, can, esc, icon, fmtDate, modal, toast } from './core.js';
import { money, contactsList } from './fin.js';
import { saveFile } from './practice.js';

const CSS = `<style>
  .fg{position:relative;perspective:1200px;background:radial-gradient(120% 140% at 0% 0%,#FFFFFF 0%,#FBF6EA 55%,#F3EAD5 100%);border:1px solid rgba(201,162,74,.45);border-radius:22px;padding:0 0 16px;margin-bottom:18px;overflow:hidden;box-shadow:inset 0 1px 0 #fff,0 2px 3px rgba(11,42,92,.08),0 14px 28px -10px rgba(11,42,92,.35),0 34px 60px -28px rgba(11,42,92,.55)}
  .fg-h{position:relative;display:flex;align-items:center;gap:12px;padding:14px 18px;background:linear-gradient(120deg,#0B2A5C 0%,#163F7A 55%,#1F4F8F 100%);box-shadow:inset 0 -2px 0 #C9A24A,0 6px 14px -6px rgba(11,42,92,.6)}.fg-h::after{content:'';position:absolute;inset:0;background:linear-gradient(180deg,rgba(255,255,255,.14),rgba(255,255,255,0) 55%);pointer-events:none}
  .fg-h .ic{width:36px;height:36px;border-radius:11px;background:linear-gradient(145deg,#F6DE9C,#C9A24A);color:#0B2A5C;display:grid;place-items:center;flex:0 0 36px;box-shadow:inset 0 1px 0 rgba(255,255,255,.7),0 4px 10px -2px rgba(0,0,0,.45)}.fg-h .ic svg{width:18px;height:18px}
  .fg-h h3{margin:0;font-family:'Playfair Display',Georgia,serif;color:#fff;font-size:21px;letter-spacing:.3px;text-shadow:0 1px 2px rgba(0,0,0,.35)}.fg-h .grow{flex:1}.fg-h .btn{position:relative;z-index:1;background:rgba(255,255,255,.95);border-color:transparent;box-shadow:0 3px 8px -2px rgba(0,0,0,.4)}
  .fg-g{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1.2fr) minmax(0,.9fr);gap:16px;padding:18px 18px 0}
  .fg-c{position:relative;padding:14px 16px 16px;min-width:0;background:linear-gradient(180deg,#FFFFFF,#FFFDF8);border-radius:16px;border:2px solid #24508F;box-shadow:inset 0 0 0 1px rgba(255,255,255,.9),0 1px 2px rgba(11,42,92,.06),0 10px 22px -12px rgba(11,42,92,.45);transform:translateZ(0);transition:transform .25s ease,box-shadow .25s ease}.fg-c.s{border-color:#C9A24A}.fg-c.m{border-color:#12B76A}.fg-c:hover{transform:translateY(-4px) rotateX(2deg);box-shadow:inset 0 1px 0 #fff,0 2px 4px rgba(11,42,92,.08),0 22px 34px -14px rgba(11,42,92,.5)}
  .fg-c h4{margin:0 0 10px;font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#A87B1E;display:flex;gap:6px;align-items:center}.fg-c h4 svg{width:13px;height:13px}
  .fg-c h4 .n{background:#F6EBD2;color:#8A6416;border-radius:99px;padding:1px 7px;font-size:10.5px;letter-spacing:0}
  .fg-p+.fg-p{margin-top:12px;padding-top:12px;border-top:1px solid #F3ECDF}
  .fg-who{display:flex;align-items:center;gap:10px;margin-bottom:10px}
  .fg-av{width:38px;height:38px;border-radius:50%;flex:0 0 38px;display:grid;place-items:center;font-weight:700;font-size:13.5px;color:#fff;background:linear-gradient(135deg,#0B2A5C,#24508F);box-shadow:0 0 0 2px #fff,0 0 0 3.5px #E3C98C}
  .fg-av.s{background:linear-gradient(135deg,#8A6416,#C9A24A)}
  .fg-nm{min-width:0}.fg-nm b{display:block;color:#0B2A5C;font-size:15px;line-height:1.25;overflow-wrap:anywhere}
  .fg-tag{display:inline-block;margin-top:3px;font-size:11px;font-weight:600;color:#475467;background:#F2F4F7;border-radius:99px;padding:1px 8px}
  .fg-facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px 14px}
  .fg-f small{display:block;font-size:10.5px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#98A2B3;margin-bottom:1px}
  .fg-f div{font-size:13px;color:#1C2333;overflow-wrap:anywhere}.fg-f.w{grid-column:1/-1}.fg-f a{color:#24508F}
  .fg-note{margin-top:10px;font-size:12.5px;line-height:1.55;color:#475467;background:#FAF7F0;border-radius:10px;padding:8px 10px}
  .fg-note .t{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;white-space:pre-wrap}.fg-note.open .t{display:block}
  .fg-note button{border:0;background:none;padding:0;margin-top:3px;font:inherit;font-size:12px;font-weight:600;color:#24508F;cursor:pointer}
  .fg-none{font-size:13px;color:#8A93A6;border:1.5px dashed #E4DAC6;border-radius:12px;padding:14px;text-align:center;background:#FFFDF8}
  .fg-big{font-family:'Playfair Display',Georgia,serif;font-size:30px;font-weight:700;color:#067647;line-height:1.05}.fg-cap{font-size:12px;color:#8A93A6;margin:2px 0 10px}
  .fg-chips{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-bottom:12px}
  .fg-chip{background:#F8F5EE;border-radius:10px;padding:6px 8px}.fg-chip small{display:block;font-size:10px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#98A2B3}
  .fg-chip b{font-size:13px;color:#1C2333}.fg-chip.red{background:#FEF3F2}.fg-chip.red b{color:#B42318}
  .fg-pay{display:flex;justify-content:space-between;align-items:flex-start;gap:8px;padding:7px 0;border-top:1px solid #F3ECDF;font-size:12.5px}.fg-pay:first-of-type{border-top:0}
  .fg-pay .d{color:#1C2333;font-weight:600}.fg-pay small{display:block;color:#8A93A6;font-size:11.5px;font-weight:400}.fg-pay b{color:#0B2A5C;white-space:nowrap}
  .fg-sm{font-size:12px;color:#8A93A6}
  .fg-about{margin:16px 18px 0;border:2px solid #C9A24A !important;box-shadow:inset 0 1px 0 #fff,0 10px 22px -14px rgba(138,100,22,.55);display:flex;gap:12px;align-items:flex-start;border-radius:14px;padding:12px 14px;background:linear-gradient(180deg,#FFF9EC,#FFF4DC);border:1px solid #F1E2BF}
  .fg-about .q{font-family:Georgia,serif;font-size:34px;line-height:.8;color:#C9A24A;flex:0 0 auto}
  .fg-about small{display:block;font-size:10.5px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#A87B1E;margin-bottom:3px}
  .fg-about p{margin:0;font-size:13.5px;line-height:1.6;color:#1C2333;white-space:pre-wrap}.fg-about.empty{background:#FFFDF8;border-style:dashed}.fg-about.empty p{color:#8A93A6}
  @media (max-width:1150px){.fg-g{grid-template-columns:1fr 1fr}.fg-c:nth-child(3){grid-column:1/-1}}
  @media (max-width:760px){.fg-g{grid-template-columns:1fr}}@media (prefers-reduced-motion:reduce){.fg-c,.fg-c:hover{transition:none;transform:none}}
  .fge-p{border:1px solid #E6DCC8;border-radius:12px;padding:10px 12px;margin-bottom:10px;background:#FFFDF8}.fge-p .row{gap:8px}
  .fge-p .field{margin-bottom:6px}.fg-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}.fge-h{display:flex;align-items:center;gap:8px;margin-bottom:6px}.fge-h b{color:#0B2A5C}.fge-h .grow{flex:1}
</style>`;

const A_FIELDS = [['name', 'Full name'], ['relationship', 'Relationship to the client'], ['dob', 'Date of birth', 'date'], ['country', 'Country (citizenship / lives in)'],
  ['uci', 'UCI'], ['app_no', 'Application no.'], ['email', 'Email'], ['phone', 'Phone'], ['note', 'Note']];
const S_FIELDS = [['name', 'Full name'], ['relationship', 'Relationship to the applicant'], ['status', 'Status in Canada'], ['address', 'Address'],
  ['email', 'Email'], ['phone', 'Phone'], ['note', 'Note']];
const has = (p) => p && Object.values(p).some((v) => String(v || '').trim());

/** The money received for this client: payments (not paid out of trust) + trust deposits − trust refunds. */
async function received(cid) {
  const [{ data: pays }, { data: trs }] = await Promise.all([
    db.from('payments').select('number, payment_date, amount, method, received_from').eq('contact_id', cid).eq('voided', false).neq('method', 'trust').is('moved_to_trust', null),
    db.from('trust_transactions').select('number, txn_date, type, amount, method, received_from, moved_to_payment').eq('contact_id', cid).is('moved_to_payment', null)]);
  const rows = [...(pays || []).map((p) => ({ date: p.payment_date, amount: +p.amount, from: p.received_from, how: 'Payment', no: p.number })),
    ...(trs || []).map((t) => ({ date: t.txn_date, amount: t.type === 'refund' ? -t.amount : +t.amount, from: t.received_from, how: t.type === 'refund' ? 'Trust refund' : 'Into trust', no: t.number }))]
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return { rows, total: rows.reduce((s, r) => s + r.amount, 0) };
}

export async function fileGlance(box, c, opts = {}) {
  if (!box) return;
  const { billed = 0, owing = 0, trust = 0 } = opts;
  const edit = can('crm.edit'), fin = can('finance.view');
  const [{ data: f }, cash] = await Promise.all([
    db.from('client_files').select('glance, sponsor_contact_id').eq('contact_id', c.id).maybeSingle(),
    fin ? received(c.id).catch(() => null) : null]);
  const g = f?.glance || {};
  let sponsor = g.sponsor || {};
  if (!has(sponsor) && f?.sponsor_contact_id) {   // a sponsor chosen from Contacts earlier
    const { data: sc } = await db.from('contacts').select('full_name, email, phone, status_in_canada').eq('id', f.sponsor_contact_id).maybeSingle();
    if (sc) sponsor = { name: sc.full_name, email: sc.email, phone: sc.phone, status: sc.status_in_canada };
  }
  const apps = (g.applicants || []).filter(has);
  const ini = (n) => String(n || '?').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
  const fact = (l, v, wide) => (String(v || '').trim() ? `<div class="fg-f${wide ? ' w' : ''}"><small>${l}</small><div>${v}</div></div>` : '');
  const person = (p, sp) => {
    const facts = sp
      ? fact('Status in Canada', esc(p.status)) + fact('Phone', esc(p.phone)) + fact('Email', p.email ? `<a href="mailto:${esc(p.email)}">${esc(p.email)}</a>` : '', true) + fact('Address', esc(p.address), true)
      : fact('Date of birth', p.dob ? fmtDate(p.dob) : '') + fact('Country', esc(p.country)) + fact('UCI', esc(p.uci)) + fact('Application no.', esc(p.app_no))
        + fact('Phone', esc(p.phone)) + fact('Email', p.email ? `<a href="mailto:${esc(p.email)}">${esc(p.email)}</a>` : '');
    const note = String(p.note || '').trim();
    return `<div class="fg-p"><div class="fg-who"><div class="fg-av${sp ? ' s' : ''}">${esc(ini(p.name))}</div><div class="fg-nm"><b>${esc(p.name || '(no name)')}</b>${p.relationship ? `<span class="fg-tag">${esc(p.relationship)}</span>` : ''}</div></div>
      ${facts ? `<div class="fg-facts">${facts}</div>` : ''}
      ${note ? `<div class="fg-note"><div class="t">${esc(note)}</div>${note.length > 160 ? '<button type="button" data-more>Show more</button>' : ''}</div>` : ''}</div>`;
  };
  const about = String(g.about || '').trim();

  box.innerHTML = `${CSS}<div class="fg"><div class="fg-h"><span class="ic">${icon('idcard')}</span><h3>File at a glance</h3><span class="grow"></span>
      ${edit ? `<button class="btn btn-sm" id="fgEdit">${icon('edit')} Edit</button>` : ''}</div>
    <div class="fg-g">
      <div class="fg-c"><h4>${icon('user')} Applicant${apps.length > 1 ? `s <span class="n">${apps.length}</span>` : ''}</h4>
        ${apps.length ? apps.map((p) => person(p, false)).join('') : `<div class="fg-none">No applicant recorded yet.<br><small>It may be the client or someone else.</small></div>`}</div>
      <div class="fg-c s"><h4>${icon('users')} Sponsor</h4>${has(sponsor) ? person(sponsor, true) : '<div class="fg-none">No sponsor recorded.</div>'}</div>
      <div class="fg-c m"><h4>${icon('wallet')} Money received</h4>
        ${!fin ? '<div class="fg-none">Only staff with finance access see the money.</div>' : cash ? `<div class="fg-big">${money(cash.total)}</div><div class="fg-cap">received for this client</div>
          <div class="fg-chips"><div class="fg-chip"><small>Billed</small><b>${money(billed)}</b></div><div class="fg-chip${owing > 0 ? ' red' : ''}"><small>Owing</small><b>${money(owing)}</b></div><div class="fg-chip"><small>In trust</small><b>${money(trust)}</b></div></div>
          ${cash.rows.slice(0, 4).map((r) => `<div class="fg-pay"><span><span class="d">${fmtDate(r.date)}</span> · ${esc(r.how)}${r.from ? `<small>from ${esc(r.from)}</small>` : ''}</span><b>${money(r.amount)}</b></div>`).join('')
          || '<div class="fg-sm">No payments linked yet. Use <b>Link a payment</b>.</div>'}
          ${cash.rows.length > 4 ? `<div class="fg-sm" style="margin-top:4px">+ ${cash.rows.length - 4} more in Billing</div>` : ''}` : '<div class="fg-sm">Could not load the payments.</div>'}</div>
    </div>
    <div class="fg-about${about ? '' : ' empty'}"><span class="q">“</span><div><small>What the case is about</small><p>${about ? esc(about) : 'Not written yet. Click Edit to add a short summary of the case.'}</p></div></div></div>`;
  box.querySelectorAll('[data-more]').forEach((b) => (b.onclick = () => { const n = b.closest('.fg-note'); n.classList.toggle('open'); b.textContent = n.classList.contains('open') ? 'Show less' : 'Show more'; }));
  box.querySelector('#fgEdit')?.addEventListener('click', () => editGlance(c, { ...g, sponsor: has(g.sponsor) ? g.sponsor : sponsor }, () => fileGlance(box, c, opts)));
}

async function editGlance(c, g, done) {
  const contacts = await contactsList().catch(() => []);
  let apps = (g.applicants || []).filter(has).map((p) => ({ ...p }));
  const sp = { ...(g.sponsor || {}) };
  const who = (pre, i) => (pre === 'a' ? `Applicant ${i + 1} · ` : 'Sponsor · ');
  const inp = (pre, i, [k, l, t], p) => `<div class="field"><label><span class="fg-sr">${who(pre, i)}</span>${l}</label>${k === 'note'
    ? `<textarea class="input" rows="2" data-f="${pre}" data-i="${i}" data-k="${k}">${esc(p[k] || '')}</textarea>`
    : `<input class="input" type="${t || 'text'}" data-f="${pre}" data-i="${i}" data-k="${k}" value="${esc(p[k] || '')}">`}</div>`;
  const grid = (pre, i, fields, p) => {
    const parts = fields.filter(([k]) => k !== 'note');
    let h = ''; for (let j = 0; j < parts.length; j += 2) h += `<div class="row-2">${parts.slice(j, j + 2).map((x) => inp(pre, i, x, p)).join('')}</div>`;
    return h + inp(pre, i, fields.find(([k]) => k === 'note'), p);
  };
  const pick = (pre, i) => `<select class="input" data-pick="${pre}" data-i="${i}" style="max-width:260px"><option value="">Fill from Contacts…</option>
    ${contacts.map((x) => `<option value="${x.id}">${esc(x.full_name)}</option>`).join('')}</select>`;
  const appBox = (p, i) => `<div class="fge-p"><div class="fge-h"><b>Applicant ${i + 1}</b><span class="grow"></span>${pick('a', i)}
      <button type="button" class="btn btn-sm btn-ghost" data-rm="${i}" title="Remove">${icon('trash')}</button></div>${grid('a', i, A_FIELDS, p)}</div>`;
  const readAll = (m) => m.querySelectorAll('[data-f]').forEach((x) => {
    const t = x.dataset.f === 'a' ? apps[+x.dataset.i] : sp; if (t) t[x.dataset.k] = x.value.trim();
  });
  modal({
    title: `File at a glance: ${c.full_name}`, wide: true,
    body: `<div class="field"><label>${icon('note')} What the case is about <small class="dk-muted">(a few lines: the application, the problem, what we are doing)</small></label>
        <textarea class="input" id="fgAbout" rows="4" placeholder="e.g. Reconsideration of a refused sponsorship application (missing document). Principal applicant outside Canada; sponsor in Toronto.">${esc(g.about || '')}</textarea></div>
      ${state.profile?.role === 'owner' ? `<span data-noai></span><div class="alert info" style="display:flex;align-items:center;gap:10px;margin-bottom:10px">${icon('sparkle')}<span style="flex:1">Have the AI fill this in from documents, pictures or pasted text (refusal letter, forms, passport, an email). You check each value before it is used, and nothing is saved until you press Save.</span><button type="button" class="btn btn-sm" id="fgIntake" title="Uses the client\u2019s details and latest assessment">Fill from intake</button><button type="button" class="btn btn-sm btn-gold" id="fgAi">${icon('sparkle')} Fill with AI</button></div>` : ''}
      <div class="fge-h" style="margin-top:6px"><b style="font-size:15px">${icon('user')} Applicants</b><span class="grow"></span>
        <button type="button" class="btn btn-sm" id="fgSelf">${icon('plus')} The client is an applicant</button><button type="button" class="btn btn-sm btn-primary" id="fgAdd">${icon('plus')} Add applicant</button></div>
      <div id="fgApps"></div>
      <div class="fge-h" style="margin-top:6px"><b style="font-size:15px">${icon('users')} Sponsor</b><span class="grow"></span>${pick('s', 0)}</div>
      <div class="fge-p">${grid('s', 0, S_FIELDS, sp)}</div>`,
    onOpen: (m) => {
      const drawApps = () => { m.querySelector('#fgApps').innerHTML = apps.length ? apps.map(appBox).join('') : '<p class="dk-muted" style="margin:0 0 10px">No applicant yet. Click <b>Add applicant</b>.</p>'; };
      drawApps();
      m.querySelector('#fgAdd').onclick = () => { readAll(m); apps.push({}); drawApps(); };
      // Owner only: empty applicant boxes are added first so the AI can add people; empty ones are dropped on Save.
      // Fill from intake: the client's details and latest pathway assessment, given to Fill with AI as text
      m.querySelector('#fgIntake')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget; btn.disabled = true;
        try {
          readAll(m);
          const [{ data: ct }, { data: pa }] = await Promise.all([db.from('contacts').select('*').eq('id', c.id).maybeSingle(),
            db.from('pathway_assessments').select('number, status, answers, result, top_route, updated_at').eq('contact_id', c.id).order('updated_at', { ascending: false }).limit(1)]);
          const skip = /(^id$|_id$|_at$|_by$|token|avatar|photo|score|priority|stage|source|^tags$)/;
          const flat = (o, pre = '') => Object.entries(o || {}).flatMap(([k, v]) => v == null || v === '' ? [] : typeof v === 'object' && !Array.isArray(v) ? flat(v, `${pre}${k}.`)
            : [`${pre}${k.replace(/_/g, ' ')}: ${Array.isArray(v) ? v.join(', ') : v}`]);
          const lines = [`CLIENT (the person whose file this is)`, ...Object.entries(ct || {}).filter(([k, v]) => !skip.test(k) && v != null && v !== '' && typeof v !== 'object').map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`)];
          const a = pa?.[0];
          if (a) lines.push('', `PATHWAY ASSESSMENT ${a.number} (${a.status}${a.top_route ? `, top route: ${a.top_route}` : ''})`, ...flat(a.answers), ...(a.result?.client_summary ? ['', 'Summary: ' + a.result.client_summary] : []));
          const filled = apps.filter(has).length;
          apps = apps.filter(has); while (apps.length < Math.min(8, filled + 3)) apps.push({});
          drawApps();
          (await import('./ai-fill.js')).fillWithAi(m.querySelector('.modal-b') || m, `File at a glance: ${c.full_name}`, { text: lines.join('\n').slice(0, 15000) });
        } catch (err) { toast(err.message, true); }
        btn.disabled = false;
      });
      m.querySelector('#fgAi')?.addEventListener('click', async () => {
        readAll(m);
        const filled = apps.filter(has).length;
        apps = apps.filter(has); while (apps.length < Math.min(8, filled + 3)) apps.push({});
        drawApps();
        (await import('./ai-fill.js')).fillWithAi(m.querySelector('.modal-b') || m, `File at a glance: ${c.full_name}`);
      });
      m.querySelector('#fgSelf').onclick = async () => {
        readAll(m);
        const { data: me } = await db.from('contacts').select('full_name, email, phone, date_of_birth, citizenship').eq('id', c.id).maybeSingle();
        apps.unshift({ name: me?.full_name || c.full_name, relationship: 'The client', dob: me?.date_of_birth || '', country: me?.citizenship || '', email: me?.email || '', phone: me?.phone || '' });
        drawApps();
      };
      m.addEventListener('click', (e) => {
        const b = e.target.closest('[data-rm]'); if (!b) return;
        readAll(m); apps.splice(+b.dataset.rm, 1); drawApps();
      });
      m.addEventListener('change', async (e) => {
        const s = e.target.closest('[data-pick]'); if (!s || !s.value) return;
        readAll(m);
        const { data: x } = await db.from('contacts').select('full_name, email, phone, date_of_birth, citizenship, status_in_canada').eq('id', s.value).maybeSingle();
        if (!x) return;
        const fill = { name: x.full_name, email: x.email || '', phone: x.phone || '' };
        if (s.dataset.pick === 'a') { Object.assign(apps[+s.dataset.i], fill, { dob: x.date_of_birth || apps[+s.dataset.i].dob || '', country: x.citizenship || apps[+s.dataset.i].country || '' }); drawApps(); }
        else {
          Object.assign(sp, fill, { status: x.status_in_canada || sp.status || '' });
          m.querySelectorAll('[data-f="s"]').forEach((i) => (i.value = sp[i.dataset.k] || ''));
        }
        s.value = '';
      });
    },
    actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async (m) => {
      readAll(m);
      const glance = { about: m.querySelector('#fgAbout').value.trim(), applicants: apps.filter(has), sponsor: has(sp) ? sp : {} };
      await saveFile(c.id, { glance });
      toast('Saved'); done();
    } }],
  });
}
