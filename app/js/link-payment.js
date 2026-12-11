// Client page: link money to the applicant it was for, and record who pays (payer) and who sponsors.
// Money is often sent by someone else (a parent, spouse or sponsor), so the sender is shown as "Received from"
// and can be saved as the applicant's payer.
import { db, state, can, esc, icon, fmtDate, modal, toast, fail, rpc } from './core.js';
import { money, issueReceipt, contactsList, clearFinCache } from './fin.js';
import { saveFile } from './practice.js';

const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const title = (s) => String(s || '').trim().toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (x) => x.toUpperCase());
const first = (n) => esc(String(n || '').split(/\s+/)[0] || 'this client');
const CSS = `<style>
  .lp-h{margin:14px 0 6px;color:#0B2A5C;font-size:15px;display:flex;align-items:center;gap:8px}.lp-h:first-child{margin-top:0}
  .lp-list{border:1px solid #E7DFCF;border-radius:12px;overflow:hidden;max-height:300px;overflow-y:auto}
  .lp-row{display:grid;grid-template-columns:96px 1fr 100px auto;gap:10px;align-items:center;padding:9px 12px;border-bottom:1px solid #F0EADF;font-size:13.5px}
  .lp-row:last-child{border-bottom:0}.lp-row.hit{background:#FFF8E6}.lp-row small{display:block;color:#667085;font-size:12px}
  .lp-row b.am{text-align:right}.lp-none{padding:14px;color:#667085;font-size:13px}
  .lp-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}.lp-chips button{border:1px solid #D9CFBC;background:#FFFCF5;border-radius:999px;padding:3px 10px;font:inherit;font-size:12.5px;cursor:pointer}
  .lp-chips button:hover{border-color:#C9A24A;background:#FFF3D6}
  .lp-own{display:grid;grid-template-columns:92px minmax(0,1fr) 92px auto;gap:10px;align-items:center;padding:9px 12px;border-bottom:1px solid #F0EADF;font-size:13.5px}
  .lp-own:last-child{border-bottom:0}.lp-own small{display:block;color:#667085;font-size:12px}.lp-own b.am{text-align:right}
  .lp-act{display:flex;gap:6px;align-items:center;flex-wrap:wrap;justify-content:flex-end}.lp-act select{min-width:150px;padding:4px 8px;height:32px}
</style>`;

/** "Link a payment": a new e-Transfer not receipted yet, or a receipt already issued to someone else (usually the sender). */
export async function linkPayment(c) {
  const since = new Date(Date.now() - 200 * 864e5).toLocaleDateString('en-CA');
  const [{ data: ets }, { data: pays }, { data: trs }, { data: cf }] = await Promise.all([
    db.from('etransfers').select('*').eq('status', 'new').order('received_at', { ascending: false }).limit(60),
    db.from('payments').select('id, number, payment_date, amount, method, reference, received_from, contact_id, contacts(full_name)')
      .eq('voided', false).neq('method', 'trust').neq('contact_id', c.id).gte('payment_date', since).order('payment_date', { ascending: false }).limit(300),
    db.from('trust_transactions').select('id, number, txn_date, amount, reference, received_from, contact_id, moved_to_payment, contacts(full_name)')
      .eq('type', 'deposit').is('moved_to_payment', null).neq('contact_id', c.id).gte('txn_date', since).order('txn_date', { ascending: false }).limit(300),
    db.from('client_files').select('payer_contact_id, sponsor_contact_id').eq('contact_id', c.id).maybeSingle()]);
  const [{ data: myPays }, { data: myTrs }, { data: stg }, { data: sm }, links] = await Promise.all([
    db.from('payments').select('id, number, payment_date, amount, method, reference, received_from').eq('contact_id', c.id).eq('voided', false).order('payment_date', { ascending: false }),
    db.from('trust_transactions').select('id, number, txn_date, amount, reference, received_from').eq('contact_id', c.id).eq('type', 'deposit').is('moved_to_payment', null).order('txn_date', { ascending: false }),
    db.from('file_stages').select('number, name, started_on, closed_on').eq('contact_id', c.id).order('number'),
    db.from('stage_money').select('kind, row_id, stage_no').eq('contact_id', c.id),
    rpc('receipt_links', { p_contact: c.id }).catch(() => [])]);
  const stages = stg || [], smap = new Map((sm || []).map((x) => [`${x.kind}:${x.row_id}`, x.stage_no]));
  const linkOf = new Map((links || []).map((x) => [`${x.kind}:${x.row_id}`, x]));
  const stageByDate = (d) => { const st = stages.find((s2) => (s2.number === 1 || d >= s2.started_on) && (!s2.closed_on || d <= s2.closed_on)); return st ? st.number : (stages[stages.length - 1]?.number || 1); };
  const mine = [...(myPays || []).map((p) => ({ kind: 'payment', id: p.id, number: p.number, date: p.payment_date, amount: p.amount, from: p.received_from, ref: p.reference, fixed: p.method === 'trust' })),
    ...(myTrs || []).map((t) => ({ kind: 'trust', id: t.id, number: t.number, date: t.txn_date, amount: t.amount, from: t.received_from, ref: t.reference }))]
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const ownRow = (r) => { const k = `${r.kind}:${r.id}`, ln = linkOf.get(k), cur = smap.get(k) || stageByDate(r.date);
    return `<div class="lp-own"><span>${fmtDate(r.date)}</span>
      <span><b>${esc(r.from || c.full_name)}</b><small>${esc(r.number || '')} · ${r.kind === 'trust' ? 'Into trust' : r.fixed ? 'Paid from trust' : 'Payment'}${ln ? ` · linked from ${esc(ln.from_name || 'another client')}` : ''}</small></span>
      <b class="am">${money(r.amount)}</b><span class="lp-act">
      ${stages.length > 1 ? `<select class="input" data-stg="${k}" title="Which stage this money counts in">${stages.map((x) => `<option value="${x.number}" ${x.number === cur ? 'selected' : ''}>Stage ${x.number}${x.name ? `: ${esc(x.name)}` : ''}</option>`).join('')}</select>` : ''}
      ${ln ? `<button class="btn btn-sm" data-unl="${k}" title="Send it back to ${esc(ln.from_name || '')}">${icon('history')} Unlink</button>` : ''}
      ${r.fixed ? '' : `<button class="btn btn-sm btn-ghost" data-oth="${k}">Move…</button>`}</span></div>`; };
  // Names that point to this client: the client, the payer and the sponsor (shown first, highlighted).
  const ids = [cf?.payer_contact_id, cf?.sponsor_contact_id].filter((x) => x && x !== c.id);
  const { data: ppl } = ids.length ? await db.from('contacts').select('id, full_name').in('id', ids) : { data: [] };
  const words = new Set([c.full_name, ...(ppl || []).map((p) => p.full_name)].flatMap((n) => norm(n).split(' ')).filter((w) => w.length > 2));
  const hit = (...names) => names.some((n) => norm(n).split(' ').some((w) => words.has(w)));
  const left = (e) => Number(e.amount) - Number(e.receipted_amount || 0);
  const etList = (ets || []).filter((e) => left(e) > 0).map((e) => ({ ...e, hit: hit(e.sender_name) })).sort((a, b) => b.hit - a.hit);
  const recs = [...(pays || []).map((p) => ({ kind: 'payment', id: p.id, number: p.number, date: p.payment_date, amount: p.amount, ref: p.reference, from: p.received_from, client: p.contacts?.full_name, cid: p.contact_id })),
    ...(trs || []).map((t) => ({ kind: 'trust', id: t.id, number: t.number, date: t.txn_date, amount: t.amount, ref: t.reference, from: t.received_from, client: t.contacts?.full_name, cid: t.contact_id }))]
    .map((r) => ({ ...r, hit: ids.includes(r.cid) || hit(r.from, r.client) })).sort((a, b) => (b.hit - a.hit) || String(b.date).localeCompare(String(a.date)));

  const etRows = etList.length ? etList.map((e) => `<div class="lp-row${e.hit ? ' hit' : ''}"><span>${fmtDate(e.received_at)}</span>
      <span><b>${esc(e.sender_name || 'Unknown sender')}</b><small>${e.message ? `“${esc(e.message)}” · ` : ''}${e.account === 'trust' ? 'Client (trust) account' : e.account === 'operating' ? 'Operating account' : 'Account not known'}${e.reference ? ` · ref ${esc(e.reference)}` : ''}</small></span>
      <b class="am">${money(left(e))}</b><button class="btn btn-sm btn-gold" data-et="${e.id}">Issue receipt to ${first(c.full_name)}</button></div>`).join('')
    : '<div class="lp-none">No new e-Transfers waiting for a receipt.</div>';
  const recRow = (r) => `<div class="lp-row${r.hit ? ' hit' : ''}"><span>${fmtDate(r.date)}</span>
      <span><b>${esc(r.from || r.client || '')}</b><small>${esc(r.number || '')} · ${r.kind === 'trust' ? 'Trust receipt' : 'Receipt'} · now under <a href="#/contacts/${r.cid}">${esc(r.client || '')}</a>${r.ref ? ` · ref ${esc(r.ref)}` : ''}</small></span>
      <b class="am">${money(r.amount)}</b><button class="btn btn-sm" data-mv="${r.kind}:${r.id}">Move to ${first(c.full_name)}</button></div>`;
  const drawRecs = (q) => {
    const n = norm(q), list = n ? recs.filter((r) => norm([r.from, r.client, r.number, r.ref, r.amount, money(r.amount)].join(' ')).includes(n)) : recs;
    return list.length ? list.slice(0, 40).map(recRow).join('') + (list.length > 40 ? `<div class="lp-none">${list.length - 40} more: search to narrow the list.</div>` : '')
      : `<div class="lp-none">${n ? 'Nothing matches.' : 'No receipts in the last 200 days under other names.'}</div>`;
  };

  const m = modal({
    title: `Link a payment to ${c.full_name}`, wide: true,
    body: `${CSS}<p class="dk-muted" style="margin-top:0">Money sent by a parent, spouse or sponsor for ${esc(c.full_name)}. Highlighted rows have a name that matches ${esc(c.full_name)} or their payer or sponsor.</p>
      <h4 class="lp-h">${icon('wallet')} Payments on ${first(c.full_name)}’s file</h4>
      <div class="lp-list">${mine.length ? mine.map(ownRow).join('') : '<div class="lp-none">No payments on this file yet.</div>'}</div>
      <small class="dk-muted" style="display:block;margin:6px 0 4px">${stages.length > 1 ? 'Choose the stage each payment counts in. ' : ''}<b>Unlink</b> sends a wrongly linked receipt back to the person it came from; <b>Move…</b> moves it to another client.</small>
      <h4 class="lp-h">${icon('mail')} New e-Transfers (no receipt yet)</h4><div class="lp-list">${etRows}</div>
      <h4 class="lp-h">${icon('file')} Receipts already issued under another name</h4>
      <input class="input" id="lpq" placeholder="Search the sender, client, receipt number, reference or amount" style="margin-bottom:8px">
      <div class="lp-list" id="lprec">${drawRecs('')}</div>
      <small class="dk-muted" style="display:block;margin-top:8px">Moving a receipt moves it (and the invoice it paid) to ${esc(c.full_name)}. The amount, date, account and receipt number stay the same, and the sender stays on the receipt as “Received from”.</small>`,
    actions: [{ label: 'Close' }],
  });
  m.el.querySelector('#lpq').oninput = (e) => { m.el.querySelector('#lprec').innerHTML = drawRecs(e.target.value); };
  const changed = () => { clearFinCache(); window.dispatchEvent(new Event('books-changed')); };
  m.el.addEventListener('change', async (e) => {
    const s2 = e.target.closest('[data-stg]'); if (!s2) return;
    const [kind, rid] = s2.dataset.stg.split(':');
    try {
      const { error } = await db.from('stage_money').upsert({ kind, row_id: rid, contact_id: c.id, stage_no: +s2.value, note: 'Set in Link a payment' }, { onConflict: 'kind,row_id' });
      if (error) throw error; toast(`Counted in stage ${s2.value}`); changed();
    } catch (err) { fail(err); }
  });
  m.el.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.unl) {
      const [kind, rid] = b.dataset.unl.split(':'), r = mine.find((x) => x.id === rid), ln = linkOf.get(b.dataset.unl);
      return modal({ title: `Unlink ${r.number || 'this receipt'}?`,
        body: `<p style="margin-top:0"><b>${money(r.amount)}</b> received ${fmtDate(r.date)} goes back to <b>${esc(ln.from_name || 'the person it came from')}</b>${kind === 'payment' ? ', with the invoice it paid' : ''}. The amount, date, account and receipt number do not change. A payer saved when it was linked stays; change it with <b>Change payer or sponsor</b> if needed.</p>`,
        actions: [{ label: 'Cancel' }, { label: 'Unlink', cls: 'btn-primary', onClick: async () => {
          await rpc('unlink_receipt', { p_kind: kind, p_id: rid }); m.close(); toast(`${r.number || 'Receipt'} sent back to ${ln.from_name || 'the sender'}`); changed();
        } }] });
    }
    if (b.dataset.oth) {
      const [kind, rid] = b.dataset.oth.split(':'), r = mine.find((x) => x.id === rid);
      const list = (await contactsList()).filter((x) => x.id !== c.id);
      return modal({ title: `Move ${r.number || 'this receipt'} to another client`,
        body: `<p style="margin-top:0"><b>${money(r.amount)}</b> received ${fmtDate(r.date)}${r.from ? ` from <b>${esc(r.from)}</b>` : ''}. It moves${kind === 'payment' ? ' with the invoice it paid' : ''}; the amount, date, account and receipt number do not change.</p>
          <div class="field"><label>Move to</label><select class="input" id="lpTo"><option value="">Choose a client…</option>${list.map((x) => `<option value="${x.id}">${esc(x.full_name)}${x.email ? ' · ' + esc(x.email) : ''}</option>`).join('')}</select></div>`,
        actions: [{ label: 'Cancel' }, { label: 'Move receipt', cls: 'btn-primary', onClick: async (mm) => {
          const to = mm.querySelector('#lpTo').value; if (!to) throw new Error('Choose the client.');
          await rpc('move_receipt_to_client', { p_kind: kind, p_id: rid, p_contact: to, p_set_payer: false });
          m.close(); toast(`${r.number || 'Receipt'} moved to ${list.find((x) => x.id === to)?.full_name || 'the client'}`); changed();
        } }] });
    }
    if (b.dataset.et) {
      const et = etList.find((x) => x.id === b.dataset.et); m.close();
      return issueReceipt({ ...et, contact_id: c.id });
    }
    if (b.dataset.mv) {
      const [kind, rid] = b.dataset.mv.split(':'), r = recs.find((x) => x.id === rid);
      const payerSet = !!cf?.payer_contact_id && cf.payer_contact_id !== c.id;
      modal({
        title: `Move ${r.number || 'this receipt'} to ${c.full_name}?`,
        body: `<p style="margin-top:0"><b>${money(r.amount)}</b> received ${fmtDate(r.date)}${r.from ? ` from <b>${esc(r.from)}</b>` : ''}, now under <b>${esc(r.client || '')}</b>.</p>
          <ul style="margin:0 0 10px 18px;padding:0;font-size:14px"><li>The receipt${kind === 'payment' ? ' and the invoice it paid' : ' and the trust money'} move to <b>${esc(c.full_name)}</b>.</li>
          <li>The receipt still says <b>Received from ${esc(r.from || r.client || '')}</b>.</li><li>Amount, date, bank account and receipt number do not change.</li></ul>
          <label class="row" style="gap:8px"><input type="checkbox" id="lpp" ${payerSet ? '' : 'checked'}> Save <b>${esc(r.client || '')}</b> as ${esc(c.full_name)}’s payer${payerSet ? ' <span class="dk-muted">(a payer is already recorded: it stays)</span>' : ''}</label>`,
        actions: [{ label: 'Cancel' }, { label: 'Move receipt', cls: 'btn-primary', onClick: async (mm) => {
          await rpc('move_receipt_to_client', { p_kind: kind, p_id: rid, p_contact: c.id, p_set_payer: mm.querySelector('#lpp').checked });
          m.close(); clearFinCache(); toast(`${r.number || 'Receipt'} moved to ${c.full_name}`);
          window.dispatchEvent(new Event('books-changed'));
        } }],
      });
    }
  });
}

/** The payer and sponsor lines on the client card, with an editor that can fill them from the people who sent money. */
export async function payerSponsorBox(box, c, edit) {
  if (!box) return;
  const { data: f } = await db.from('client_files').select('payer_contact_id, sponsor_contact_id, glance').eq('contact_id', c.id).maybeSingle();
  const ids = [f?.payer_contact_id, f?.sponsor_contact_id].filter(Boolean);
  const { data: ppl } = ids.length ? await db.from('contacts').select('id, full_name').in('id', ids) : { data: [] };
  const nm = (id) => id === c.id ? 'Same as the client' : (ppl || []).find((p) => p.id === id)?.full_name;
  const val = (id) => id ? (id === c.id ? 'Same as the client' : `<a href="#/contacts/${id}">${esc(nm(id) || 'Open')}</a>`) : '<span class="dk-muted">Not recorded</span>';
  box.innerHTML = `<div class="cx-kv">${icon('wallet')}<span>Payer</span><b>${val(f?.payer_contact_id)}</b></div>
    <div class="cx-kv">${icon('users')}<span>Sponsor</span><b>${!f?.sponsor_contact_id && String(f?.glance?.sponsor?.name || '').trim() ? esc(f.glance.sponsor.name) : val(f?.sponsor_contact_id)}</b></div>
    ${edit ? `<a href="#" data-eps style="display:block;margin-top:6px;font-size:13px;font-weight:600">${icon('edit')} ${ids.length ? 'Change' : 'Add'} payer or sponsor</a>` : ''}`;
  box.querySelector('[data-eps]')?.addEventListener('click', (e) => { e.preventDefault(); editPayerSponsor(c, f || {}, () => payerSponsorBox(box, c, edit)); });
}

async function editPayerSponsor(c, f, done) {
  const fin = can('finance.view');
  const [contacts, mine, recent] = await Promise.all([contactsList(),
    fin ? Promise.all([db.from('payments').select('received_from').eq('contact_id', c.id).eq('voided', false), db.from('trust_transactions').select('received_from').eq('contact_id', c.id),
      db.from('etransfers').select('sender_name').eq('contact_id', c.id)]) : [],
    fin ? db.from('etransfers').select('sender_name').order('received_at', { ascending: false }).limit(40) : { data: [] }]);
  // Money senders: first the people who paid for this client, then the latest e-Transfer senders.
  const seen = new Set([norm(c.full_name)]), senders = [];
  for (const n of [...mine.flatMap((r) => (r.data || []).map((x) => x.received_from || x.sender_name)), ...(recent.data || []).map((x) => x.sender_name)]) {
    const k = norm(n); if (!k || seen.has(k)) continue; seen.add(k); senders.push(title(n)); if (senders.length >= 12) break;
  }
  const others = contacts.filter((x) => x.id !== c.id);
  const opts = (sel, payer) => `<option value="">Not recorded</option>${payer ? `<option value="${c.id}" ${sel === c.id ? 'selected' : ''}>Same as the client (${esc(c.full_name)})</option>` : ''}
    ${others.map((x) => `<option value="${x.id}" ${x.id === sel ? 'selected' : ''}>${esc(x.full_name)}${x.email ? ' · ' + esc(x.email) : ''}</option>`).join('')}`;
  const chips = (k) => senders.length ? `<div class="lp-chips"><small class="dk-muted" style="align-self:center">From money senders:</small>${senders.map((s) => `<button type="button" data-chip="${k}" data-n="${esc(s)}">${esc(s)}</button>`).join('')}</div>` : '';
  modal({
    title: `Payer and sponsor for ${c.full_name}`,
    body: `${CSS}<p class="dk-muted" style="margin-top:0">The payer is who pays the fees (often the person who sends the e-Transfer). The client and the payer are recorded separately; only the client gives instructions.</p>
      <div class="field"><label>${icon('wallet')} Payer</label><select class="input" id="psp">${opts(f.payer_contact_id, true)}</select>${chips('psp')}</div>
      <div class="field"><label>${icon('users')} Sponsor <span class="dk-muted">(optional)</span></label><select class="input" id="pss">${opts(f.sponsor_contact_id, false)}</select>${chips('pss')}</div>
      <small class="dk-muted">Clicking a sender who is not in Contacts yet adds them as a new contact when you save.</small>`,
    onOpen: (m) => m.addEventListener('click', (e) => {
      const b = e.target.closest('[data-chip]'); if (!b) return;
      const sel = m.querySelector('#' + b.dataset.chip), name = b.dataset.n, k = norm(name);
      const hit = others.find((x) => norm(x.full_name) === k);
      if (hit) { sel.value = hit.id; return; }
      let o = sel.querySelector(`option[data-new="${window.CSS.escape(name)}"]`);
      if (!o) { o = document.createElement('option'); o.value = 'new:' + name; o.dataset.new = name; o.textContent = `➕ New contact: ${name}`; sel.insertBefore(o, sel.options[1]); }
      sel.value = o.value;
    }),
    actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async (m) => {
      const made = {};
      const pick = async (v) => {
        if (!v.startsWith('new:')) return v || null;
        const full_name = v.slice(4); if (made[full_name]) return made[full_name];
        const { data, error } = await db.from('contacts').insert({ full_name, source: 'other', created_by: state.profile.id }).select('id').single();
        if (error) throw error; clearFinCache(); return (made[full_name] = data.id);
      };
      const payer = await pick(m.querySelector('#psp').value), sponsor = await pick(m.querySelector('#pss').value);
      await saveFile(c.id, { payer_contact_id: payer, sponsor_contact_id: sponsor });
      toast('Saved'); done();
    } }],
  });
}
