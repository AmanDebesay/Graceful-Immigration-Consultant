// Book a consultation for a client from the dashboard, the same way the website does: real open times, a Microsoft Teams
// meeting and the confirmation emails. Booked from the dashboard = already paid by default (no payment email); staff can instead
// email the client the pay link (as on the website) or mark it as no fee. The choice is kept on the appointment and the client's file.
import { db, state, esc, icon, toast, fail, callFn, modal } from './core.js';
import { ZONES, pickedZones, timeIn, awake } from './tz.js';

const PAID = ['Paid by e-Transfer', 'Paid in cash', 'Paid by cheque', 'Paid by card in the office', 'Paid another way'];
const REASONS = ['Pro bono / no fee', 'Existing client (covered by the retainer)', 'Free follow-up', 'Other'];
const TZ = 'America/Edmonton';
const fmtDay = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' });
const fmtTime = (iso) => new Date(iso).toLocaleTimeString('en-CA', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });

export async function bookConsultation({ contact = null, done } = {}) {
  let services = [];
  try { services = (await callFn('booking', { action: 'services' })).services || []; } catch (e) { return fail(e); }
  if (!services.length) return fail(new Error('No consultation types are set up for online booking yet (Business Settings → Booking hours).'));
  let picked = contact, slot = null, t;
  const mm = modal({ title: 'Book a consultation', wide: true,
    body: `<p class="dk-muted" style="margin-top:0">The same as booking on the website: a real open time in the calendar, a Microsoft Teams meeting and the confirmation email to the client.</p>
      <div class="field"><label>Client</label><div id="bkWho"></div></div>
      <div class="row-2"><div class="field"><label>Consultation</label><select class="input" id="bkSvc">${services.map((s) => `<option value="${esc(s.id)}">${esc(s.name)} · ${s.minutes} min${Number(s.price) > 0 ? ` · $${Number(s.price).toFixed(2)}` : ' · free'}</option>`).join('')}</select></div>
        <div class="field"><label>From</label><input class="input" type="date" id="bkFrom" value="${new Date().toLocaleDateString('en-CA', { timeZone: TZ })}"></div></div>
      <div class="field"><label class="row" style="gap:8px;justify-content:space-between">Time <small class="dk-muted">(Alberta time)</small>
        <span class="row" style="gap:6px;margin-left:auto">${icon('globe')}<select class="input" id="bkTz" style="width:auto;padding:4px 8px;font-size:12.5px"><option value="">Client's time: not shown</option>${ZONES.map(([z, l]) => `<option value="${z}" ${z === pickedZones()[0] ? 'selected' : ''}>Client in ${esc(l)}</option>`).join('')}</select></span></label><div id="bkSlots" class="dk-muted">Loading open times…</div></div>
      <div class="row-2"><label class="row" style="gap:8px"><input type="checkbox" id="bkCa" checked> Client is in Canada (GST applies)</label></div>
      <div class="field"><label>Note for the meeting <small class="dk-muted">(optional)</small></label><input class="input" id="bkNote" placeholder="e.g. Spousal sponsorship question, speaks Tigrinya"></div>
      <div class="field"><label>Payment</label>
        <label class="row" style="gap:8px;margin-bottom:6px"><input type="radio" name="bkPay" value="paid" checked> <span><b>Already paid</b>: no payment email to the client</span></label>
        <div data-for="paid" style="margin:0 0 10px 24px;padding:10px;border:1px dashed #12B76A;border-radius:10px"><div class="row-2"><div class="field" style="margin:0"><label>How</label><select class="input" id="bkHow">${PAID.map((r) => `<option>${r}</option>`).join('')}</select></div>
          <div class="field" style="margin:0"><label>Note <small class="dk-muted">(optional)</small></label><input class="input" id="bkHowN" placeholder="e.g. e-Transfer ref or date"></div></div>
          <small class="dk-muted">Issue the receipt in Client Receipts when the money shows in the bank.</small></div>
        <label class="row" style="gap:8px;margin-bottom:6px"><input type="radio" name="bkPay" value="link"> <span><b>Not paid yet</b>: email the client the pay link (2 hours to pay, or the time is released)</span></label>
        <label class="row" style="gap:8px"><input type="radio" name="bkPay" value="skip"> <span><b>No fee</b> (pro bono, free follow-up, covered by the retainer)</span></label>
        <div data-for="skip" hidden style="margin:8px 0 0 24px;padding:10px;border:1px dashed #E2AE45;border-radius:10px"><div class="row-2"><div class="field" style="margin:0"><label>Why</label><select class="input" id="bkWhy">${REASONS.map((r) => `<option>${r}</option>`).join('')}</select></div>
          <div class="field" style="margin:0"><label>Note</label><input class="input" id="bkWhyN" placeholder="The reason in your words"></div></div></div></div>`,
    actions: [{ label: 'Cancel' }, { label: 'Book', cls: 'btn-gold', onClick: (m) => book(m) }] });
  const m = mm.el, $ = (q) => m.querySelector(q);
  const who = () => {
    $('#bkWho').innerHTML = picked ? `<div class="row" style="gap:8px"><b>${esc(picked.full_name)}</b><small class="dk-muted">${esc(picked.email || 'no email on file')}${picked.phone ? ' · ' + esc(picked.phone) : ''}</small><button type="button" class="btn btn-sm btn-ghost" id="bkChg">Change</button></div>`
      : `<input class="input" id="bkQ" placeholder="Find a client by name, email or phone, or type a new client's name"><div id="bkRes"></div>
        <div class="row-2" id="bkNew" hidden style="margin-top:8px"><input class="input" id="bkE" type="email" placeholder="New client's email (required)"><input class="input" id="bkP" placeholder="Phone (optional)"></div>`;
    $('#bkChg')?.addEventListener('click', () => { picked = null; who(); });
    $('#bkQ')?.addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(async () => {
      const q = e.target.value.trim().replace(/[%_,()]/g, ' '); if (q.length < 2) { $('#bkRes').innerHTML = ''; $('#bkNew').hidden = true; return; }
      const { data } = await db.from('contacts').select('id, full_name, email, phone').or(`full_name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%`).limit(6);
      $('#bkRes').innerHTML = (data || []).map((c, i) => `<button type="button" class="btn btn-sm" style="margin:6px 6px 0 0" data-c="${i}">${esc(c.full_name)} <small class="dk-muted">${esc(c.email || c.phone || '')}</small></button>`).join('')
        + `<div class="dk-muted" style="font-size:12px;margin-top:6px">${(data || []).length ? 'Pick the client, or ' : ''}fill in the email below to add <b>${esc(e.target.value.trim())}</b> as a new client.</div>`;
      $('#bkNew').hidden = false;
      $('#bkRes').querySelectorAll('[data-c]').forEach((b) => (b.onclick = () => { picked = data[+b.dataset.c]; who(); }));
    }, 250); });
  };
  who();
  let slots = [];
  // Each open time in Alberta time, with the client's own time under it when a place is picked (faded at night there).
  const drawSlots = () => {
    const tz = $('#bkTz').value, by = {}; slots.forEach((s) => (by[fmtDay(s)] = by[fmtDay(s)] || []).push(s));
    $('#bkSlots').innerHTML = Object.keys(by).length ? Object.entries(by).slice(0, 10).map(([d, list]) => `<div style="margin-bottom:8px"><b style="font-size:12.5px;color:#0B2A5C">${d}</b><div class="row" style="gap:6px;flex-wrap:wrap;margin-top:4px">${list.map((s) => `<button type="button" class="btn btn-sm ${s === slot ? 'btn-gold' : ''}" data-s="${s}" style="${tz ? 'flex-direction:column;line-height:1.2;padding:4px 10px' : ''}${tz && !awake(new Date(s), tz) ? ';opacity:.55' : ''}">${fmtTime(s)}${tz ? `<small style="font-size:10.5px;font-weight:400">${timeIn(new Date(s), tz)} theirs</small>` : ''}</button>`).join('')}</div></div>`).join('')
      : 'No open times in the next 14 days. Choose a later date.';
    $('#bkSlots').querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => { slot = b.dataset.s; $('#bkSlots').querySelectorAll('[data-s]').forEach((x) => x.classList.toggle('btn-gold', x === b)); }));
  };
  const loadSlots = async () => {
    slot = null; $('#bkSlots').innerHTML = 'Loading open times…';
    try {
      slots = (await callFn('booking', { action: 'slots', serviceId: $('#bkSvc').value, from: $('#bkFrom').value, days: 14 })).slots || [];
      drawSlots();
    } catch (e) { $('#bkSlots').innerHTML = `<span style="color:#B42318">${esc(e.message)}</span>`; }
  };
  $('#bkSvc').onchange = loadSlots; $('#bkFrom').onchange = loadSlots; $('#bkTz').onchange = drawSlots; loadSlots();
  m.querySelectorAll('[name="bkPay"]').forEach((r) => (r.onchange = () => { const v = m.querySelector('[name="bkPay"]:checked').value; m.querySelectorAll('[data-for]').forEach((x) => (x.hidden = x.dataset.for !== v)); }));

  async function book() {
    if (!slot) throw new Error('Choose a time.');
    if (!picked) {
      const name = $('#bkQ')?.value.trim(), email = $('#bkE')?.value.trim().toLowerCase();
      if (!name || name.length < 2) throw new Error('Find the client, or type the new client\'s full name.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email || '')) throw new Error('Enter the new client\'s email address.');
      const { data, error } = await db.from('contacts').insert({ full_name: name, email, phone: $('#bkP').value.trim() || null, stage: 'consultation_booked', source: 'phone', assigned_to: state.profile.id, created_by: state.profile.id }).select('id, full_name, email, phone').single();
      if (error) throw new Error(error.code === '23505' ? 'A client with this email already exists. Search for them instead.' : error.message);
      picked = data;
    }
    if (!picked.email) throw new Error('This client has no email address. Add it on their file first (the meeting link is emailed).');
    const pay = m.querySelector('[name="bkPay"]:checked').value, skip = pay !== 'link', paid = pay === 'paid';
    const r = await callFn('booking', { action: 'staff_book', serviceId: $('#bkSvc').value, start: slot, name: picked.full_name, email: picked.email, phone: picked.phone || '', notes: $('#bkNote').value.trim(),
      tz: TZ, inCanada: $('#bkCa').checked, contact_id: picked.id, skip_payment: skip, paid_outside: paid, skip_reason: paid ? $('#bkHow').value : skip ? $('#bkWhy').value : undefined, skip_note: paid ? $('#bkHowN').value.trim() : skip ? $('#bkWhyN').value.trim() : undefined });
    await db.from('contacts').update({ stage: 'consultation_booked' }).eq('id', picked.id).in('stage', ['new', 'contacted']);
    toast(r.held ? `Booked ${fmtDay(r.start)} ${fmtTime(r.start)}. The pay link was emailed to ${picked.email}.` : `Booked ${fmtDay(r.start)} ${fmtTime(r.start)}. The Teams invitation was sent to ${picked.email}.`);
    window.dispatchEvent(new Event('crm-changed')); done?.(r);
  }
}
