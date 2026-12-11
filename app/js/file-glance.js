// "File at a glance" at the top of the client page: who the applicant(s) are (basic details, as many as needed), who the
// sponsor is, what the case is about, and the money received (from the payments and trust deposits linked to this client).
// Applicants, sponsor and the case note are kept in client_files.glance; the money is read from the books.
import { db, state, can, esc, icon, fmtDate, modal, toast } from './core.js';
import { money, contactsList } from './fin.js';
import { saveFile } from './practice.js';

const CSS = `<style>
  .fg{background:#fff;border:1px solid #E6DCC8;border-radius:16px;padding:14px 16px;margin-bottom:14px;box-shadow:0 1px 2px rgba(16,24,40,.04)}
  .fg-h{display:flex;align-items:center;gap:8px;margin-bottom:10px}.fg-h h3{margin:0;font-family:'Playfair Display',Georgia,serif;color:#0B2A5C;font-size:19px}
  .fg-h .grow{flex:1}.fg-g{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr) minmax(0,.9fr);gap:12px}
  .fg-c{border:1px solid #EEE6D6;border-radius:12px;padding:10px 12px;background:#FFFDF8}.fg-c h4{margin:0 0 6px;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#B8861F;display:flex;gap:6px;align-items:center}
  .fg-c h4 svg{width:14px;height:14px}.fg-p{padding:6px 0;border-top:1px dashed #EEE6D6}.fg-p:first-of-type{border-top:0;padding-top:0}
  .fg-p b{color:#0B2A5C;font-size:14px}.fg-p .rel{font-size:12px;color:#667085;margin-left:4px}.fg-kv{font-size:12.5px;color:#344054;line-height:1.55}.fg-kv span{color:#667085}
  .fg-none{font-size:12.5px;color:#93370D;background:#FFFAEB;border:1px solid #FEDF89;border-radius:8px;padding:6px 9px}
  .fg-big{font-size:24px;font-weight:700;color:#067647;line-height:1.1}.fg-sm{font-size:12px;color:#667085}
  .fg-pay{font-size:12.5px;display:flex;justify-content:space-between;gap:8px;padding:3px 0;border-top:1px dashed #EEE6D6}.fg-pay:first-of-type{border-top:0}
  .fg-about{margin-top:12px;border-left:4px solid #C9A24A;background:#FFF8E6;border-radius:8px;padding:9px 12px;font-size:13.5px;white-space:pre-wrap;color:#1C2333}
  .fg-about b{display:block;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#B8861F;margin-bottom:3px;white-space:normal}
  @media (max-width:1100px){.fg-g{grid-template-columns:1fr}}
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
  const kv = (p, keys) => keys.map(([k, l, t]) => (k !== 'name' && k !== 'relationship' && String(p[k] || '').trim()
    ? `<div class="fg-kv"><span>${l}:</span> ${t === 'date' ? fmtDate(p[k]) : esc(p[k])}</div>` : '')).join('');
  const person = (p, keys) => `<div class="fg-p"><b>${esc(p.name || '(no name)')}</b>${p.relationship ? `<span class="rel">· ${esc(p.relationship)}</span>` : ''}${kv(p, keys)}</div>`;

  box.innerHTML = `${CSS}<div class="fg"><div class="fg-h">${icon('idcard')}<h3>File at a glance</h3><span class="grow"></span>
      ${edit ? `<button class="btn btn-sm" id="fgEdit">${icon('edit')} Edit applicants, sponsor &amp; case note</button>` : ''}</div>
    <div class="fg-g">
      <div class="fg-c"><h4>${icon('user')} Applicant${apps.length > 1 ? `s (${apps.length})` : ''}</h4>
        ${apps.length ? apps.map((p) => person(p, A_FIELDS)).join('') : `<div class="fg-none">Not recorded yet: who is the applicant? (It may be the client or someone else.)</div>`}</div>
      <div class="fg-c"><h4>${icon('users')} Sponsor</h4>${has(sponsor) ? person(sponsor, S_FIELDS) : '<div class="fg-sm">No sponsor recorded.</div>'}</div>
      <div class="fg-c"><h4>${icon('wallet')} Money received</h4>
        ${!fin ? '<div class="fg-sm">Only staff with finance access see the money.</div>' : cash ? `<div class="fg-big">${money(cash.total)}</div>
          <div class="fg-sm" style="margin-bottom:6px">Billed ${money(billed)} · Owing <b style="color:${owing > 0 ? 'var(--red)' : 'inherit'}">${money(owing)}</b> · In trust ${money(trust)}</div>
          ${cash.rows.slice(0, 5).map((r) => `<div class="fg-pay"><span>${fmtDate(r.date)} · ${esc(r.how)}${r.from ? ` · <small>${esc(r.from)}</small>` : ''}</span><b>${money(r.amount)}</b></div>`).join('')
          || '<div class="fg-sm">No payments linked to this client yet. Use <b>Link a payment</b>.</div>'}
          ${cash.rows.length > 5 ? `<div class="fg-sm">+ ${cash.rows.length - 5} more in Billing</div>` : ''}` : '<div class="fg-sm">Could not load the payments.</div>'}</div>
    </div>
    ${String(g.about || '').trim() ? `<div class="fg-about"><b>What the case is about</b>${esc(g.about)}</div>`
      : `<div class="fg-about" style="background:#FFFAEB;border-left-color:#FEDF89;color:#93370D"><b>What the case is about</b>Not written yet.</div>`}</div>`;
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
      ${state.profile?.role === 'owner' ? `<span data-noai></span><div class="alert info" style="display:flex;align-items:center;gap:10px;margin-bottom:10px">${icon('sparkle')}<span style="flex:1">Have the AI fill this in from documents, pictures or pasted text (refusal letter, forms, passport, an email). You check each value before it is used, and nothing is saved until you press Save.</span><button type="button" class="btn btn-sm btn-gold" id="fgAi">${icon('sparkle')} Fill with AI</button></div>` : ''}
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
