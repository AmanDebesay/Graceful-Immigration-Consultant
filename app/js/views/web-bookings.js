// Online Bookings: every consultation booked on the website (paid, awaiting payment, released, refunded),
// and the promo codes clients can use when booking.
import { db, can, canDraftAgreements, esc, icon, modal, toast, fail, fmtDate, fmtDateTime, confirmBox, state, callFn, kpis, pctChange, pager as pagerOf } from '../core.js';
import { money, orgSettings } from '../fin.js';

const total = (d) => Number(d?.net ?? 0) + Number(d?.gst ?? 0);
const at = (d) => d?.start ? fmtDateTime(new Date(d.start)) : '—';

// What the client said they need help with → a program name and icon for the Service column.
const PROG = [[/spous|partner|common.?law|wife|husband/i, 'Spousal sponsorship', 'heart'], [/parent|grandparent|super ?visa|family/i, 'Family sponsorship', 'users'],
  [/express|ee\b|crs|skilled/i, 'Express Entry (PR)', 'award'], [/\bpr\b|permanent/i, 'Permanent residence', 'idcard'], [/study|student|school|college|universit/i, 'Study permit', 'book'],
  [/pgwp|post.?grad/i, 'PGWP', 'briefcase'], [/work|lmia|job|employ/i, 'Work permit', 'briefcase'], [/visit|trv|tourist|travel/i, 'Visitor visa (TRV)', 'send'],
  [/citizen/i, 'Citizenship', 'flag'], [/refug|asylum|protect/i, 'Refugee claim', 'shield'], [/appeal|refus|procedural|pfl/i, 'Refusal / appeal', 'scale']];
const program = (d) => { const hit = PROG.find(([re]) => re.test(d.notes || '')); return hit ? [hit[1], hit[2]] : ['General consultation', 'chat']; };
const PAID = ['paid', 'paid_after_cancel', 'free'], CANC = ['cancelled', 'cancelled_unpaid', 'refunded'];
const stage = (r) => CANC.includes(r.status) ? 'cancelled' : PAID.includes(r.status) && Number(r.details?.start) < Date.now() ? 'completed' : 'scheduled';
const STAGE = { scheduled: ['Scheduled', 'b-gold'], completed: ['Completed', 'b-GREEN'], cancelled: ['Cancelled', 'b-RED dot'] };
const payOf = (r) => ['paid', 'paid_after_cancel'].includes(r.status) || (r.status === 'cancelled' && r.paid_at) ? 'paid' : r.status === 'free' ? 'free'
  : r.status === 'awaiting_payment' ? 'awaiting' : r.status === 'refunded' ? 'refunded' : 'notpaid';
const PAY = { paid: ['Paid', 'b-GREEN dot'], free: ['Free (promo)', 'b-blue'], awaiting: ['Awaiting', 'b-gold dot'], refunded: ['Refunded', ''], notpaid: ['Not paid', 'b-RED'] };
const pill = ([l, c]) => `<span class="badge ${c}">${l}</span>`;
const WB_CSS = `<style id="wbCss">
.wb-top{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:16px}.wb-top .grow{flex:1}
.wb-mo{display:inline-flex;align-items:center;gap:8px;background:#fff;border:1px solid var(--line,#D0D5DD);border-radius:12px;padding:0 6px 0 12px;height:42px;box-shadow:0 1px 2px rgba(17,26,44,.05)}
.wb-mo svg{width:18px;height:18px;color:#1F56D0}.wb-mo input{border:0;background:none;font:inherit;font-weight:700;color:#1F2937;height:38px;outline:none}
.wb-mo button{border:0;background:none;color:#667085;font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;padding:4px 6px}
.wb-t td.dt{white-space:nowrap}.wb-t .dtc{display:flex;gap:10px;align-items:center}.wb-t .dtc svg{width:20px;height:20px;color:#344054;flex:none}
.wb-t td b{color:#0F1B33}.wb-t td small{display:block;color:#5B6678;font-size:12.5px;margin-top:1px}
.wb-t .svc{display:flex;gap:8px;align-items:center;white-space:nowrap}.wb-t .svc svg{width:18px;height:18px;color:#1F56D0;flex:none}
.wb-t th.srt{cursor:pointer;user-select:none;white-space:nowrap}.wb-t th.srt::after{content:' ⇅';color:#98A2B3;font-weight:600}
.wb-t .agr-s{display:flex;gap:6px;align-items:flex-start;color:#067647;font-weight:700;font-size:13px;text-decoration:none}.wb-t .agr-s svg{width:18px;height:18px;flex:none;margin-top:1px}
.wb-t .agr-s small{color:#067647;font-weight:600}
.wb-t .btn-ga{background:#EAF1FF!important;color:#1F56D0!important;border:1px solid #CFE0FF!important;box-shadow:none!important;font-weight:700}
.wb-menu{position:fixed;z-index:300;background:#fff;border:1px solid #E4E8EF;border-radius:12px;box-shadow:0 18px 40px -16px rgba(15,27,51,.4);padding:6px;min-width:230px;text-align:left}
.wb-menu button,.wb-menu a{display:flex;gap:8px;align-items:center;width:100%;border:0;background:none;padding:9px 10px;border-radius:8px;font:inherit;font-size:13.5px;color:#1F2937;cursor:pointer;text-decoration:none;white-space:nowrap}
.wb-menu button:hover,.wb-menu a:hover{background:#F2F6FF}.wb-menu svg{width:16px;height:16px;color:#475467}
.wb-sel{display:flex;gap:10px;align-items:center;background:#0E2A5E;color:#fff;border-radius:12px;padding:8px 14px;margin-bottom:12px;font-weight:600}.wb-sel .grow{flex:1}
.wb-info summary{cursor:pointer;color:#475467;font-size:13px;font-weight:600;list-style:none;display:inline-flex;gap:6px;align-items:center}.wb-info summary svg{width:15px;height:15px}
.wb-info .alert{margin-top:8px}
.wb-t th,.wb-t td{padding-left:10px;padding-right:10px}.wb-t td:nth-child(3){min-width:190px}
.wb-t .btn-ga{white-space:nowrap;padding:6px 10px;font-size:12.5px}
.wb-t th:last-child,.wb-t td:last-child{position:sticky;right:0;background:#fff;box-shadow:-8px 0 10px -8px rgba(15,27,51,.18)}
.wb-ab{display:flex;gap:6px;justify-content:flex-start;align-items:center}.wb-ab .act{width:34px;height:34px;color:#1F56D0}.wb-ab .act.dots{color:#344054}.wb-ab .act.on{background:#EAF1FF;border-color:#1F56D0}
.wb-menu .red,.wb-menu .red svg{color:#B42318}.wb-menu .grn,.wb-menu .grn svg{color:#067647}.wb-menu hr{border:0;border-top:1px solid #EEF1F5;margin:4px 2px}
.wb-dl{display:grid;grid-template-columns:150px 1fr;gap:8px 14px;margin:0}.wb-dl dt{color:#5B6678;font-weight:600}.wb-dl dd{margin:0;color:#101828}
.wb-t thead th:last-child{background:inherit;background-color:#F8FAFC}
</style>`;

export async function render(el, _p, { setTitle } = {}) {
  let tab = 'bookings';
  const manage = can('finance.manage'), admin = can('settings.manage');
  const now = new Date(), ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  let month = ym, q = '', svc = '', st = '', pay = '', sort = ['dt', -1];
  const sel = new Set();
  el.innerHTML = `${WB_CSS}<div class="wb-top"><div class="seg" id="tab"><button data-k="bookings">Bookings</button>${admin ? '<button data-k="hours">Availability</button><button data-k="services">Services</button>' : ''}<button data-k="promo">Promo codes</button>${admin ? '<button data-k="settings">Booking settings</button>' : ''}</div>
      <div class="grow"></div><span id="tools"></span></div>
    <div id="body"></div>`;
  el.querySelector('#tab').onclick = (e) => {
    const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return;
    if (k === 'services') { location.hash = '#/settings?tab=pricing'; return; }
    if (k === 'settings') { location.hash = '#/settings?tab=booking'; return; }
    tab = k; draw();
  };

  async function draw() {
    el.querySelectorAll('#tab button').forEach((b) => b.classList.toggle('on', b.dataset.k === tab));
    if (tab === 'hours') { el.querySelector('#tools').innerHTML = ''; return (await import('./booking-hours.js')).bookingHours(el.querySelector('#body')); }
    return tab === 'bookings' ? bookings() : promos();
  }

  let all = null;
  async function bookings() {
    const tools = el.querySelector('#tools'), body = el.querySelector('#body');
    tools.innerHTML = `<label class="wb-mo" title="Show bookings for this month (by appointment date)">${icon('calendar')}<input type="month" id="mo" value="${month}"><button id="moAll" type="button">${month ? 'All months' : 'This month'}</button></label>`;
    tools.querySelector('#mo').onchange = (e) => { month = e.target.value; bookings(); };
    tools.querySelector('#moAll').onclick = () => { month = month ? '' : ym; bookings(); };
    if (!all) {
      const { data, error } = await db.from('pending_bookings').select('*').neq('status', 'expired').order('created_at', { ascending: false }).limit(2000);
      if (error) { body.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
      all = data || [];
    }
    const mOf = (r) => { const s = Number(r.details?.start); if (!s) return ''; const d = new Date(s); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
    const prevM = (() => { const [y, m] = (month || ym).split('-').map(Number); const d = new Date(y, m - 2, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; })();
    const inM = month ? all.filter((r) => mOf(r) === month) : all, before = month ? all.filter((r) => mOf(r) === prevM) : [];
    const n = inM.length, pc = (x) => (n ? `${Math.round((x / n) * 100)}% of bookings` : '—');
    const cnt = (rows, f) => rows.filter(f).length;
    const paidN = cnt(inM, (r) => payOf(r) === 'paid'), waitN = cnt(inM, (r) => r.status === 'awaiting_payment'), doneN = cnt(inM, (r) => stage(r) === 'completed'), cancN = cnt(inM, (r) => stage(r) === 'cancelled');
    const tc = pctChange(n, before.length), dc = pctChange(doneN, cnt(before, (r) => stage(r) === 'completed'));
    const vs = (c) => (month && c != null ? { note: `${c >= 0 ? '+' : ''}${c}% from last month`, up: c >= 0, down: c < 0 } : { note: month ? 'First month with bookings' : 'All months' });
    body.innerHTML = `${kpis([{ icon: 'calendar', label: 'Total bookings', value: n, tone: 'blue', key: '', ...vs(tc) },
      { icon: 'check', label: 'Paid', value: paidN, tone: 'green', note: pc(paidN), key: 'pay:paid' },
      { icon: 'clock', label: 'Awaiting payment', value: waitN, tone: 'amber', note: pc(waitN), key: 'pay:awaiting' },
      { icon: 'checksq', label: 'Completed', value: doneN, tone: 'purple', key: 'st:completed', ...vs(dc) },
      { icon: 'x', label: 'Cancelled', value: cancN, tone: 'red', note: pc(cancN), key: 'st:cancelled' }])}
      <div class="fl-row"><div class="fl-s">${icon('search')}<input class="input" id="wq" placeholder="Search by client name, email or phone…" value="${esc(q)}" autocomplete="off"></div>
        <select class="input" id="wsv"><option value="">All services</option><option value="cal-30">30-minute consultation</option><option value="cal-60">1-hour consultation</option></select>
        <select class="input" id="wst"><option value="">All statuses</option><option value="scheduled">Scheduled</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select>
        <select class="input" id="wpy"><option value="">All payment status</option><option value="paid">Paid</option><option value="awaiting">Awaiting</option><option value="notpaid">Not paid</option><option value="refunded">Refunded</option><option value="free">Free (promo)</option></select>
        <div class="grow"></div><button class="btn" id="wex">${icon('download')} Export</button>${can('crm.edit') ? `<a class="btn btn-primary" href="../public/book.html" target="_blank" rel="noopener" title="Opens the website booking page in a new tab, to book for a client">${icon('plus')} Add booking</a>` : ''}</div>
      <div id="wsel"></div>
      <div class="card"><div class="table-wrap" id="wtab"></div><div id="wpg"></div></div>
      <details class="wb-info" style="margin-top:12px"><summary>${icon('alert')} How online bookings and refunds work</summary><div class="alert info">Clients book on the website, then have <b>2 hours to pay by card</b>. Unpaid bookings are released automatically (the client is emailed and the meeting is cancelled) and stay here as history.
        <b>Refund policy:</b> cancelled 3+ hours before the start = full refund; later or no-show = no refund. Refunds are made in Stripe (Payments → the payment → Refund), then marked here.</div></details>`;
    body.querySelector('#wsv').value = svc; body.querySelector('#wst').value = st; body.querySelector('#wpy').value = pay;
    const agrOf = await agreementsFor(inM);
    body.querySelectorAll('[data-kp]').forEach((t) => (t.onclick = () => {
      const [k, v] = t.dataset.kp.split(':');
      if (!k) { st = ''; pay = ''; } else if (k === 'pay') { pay = pay === v ? '' : v; st = ''; } else { st = st === v ? '' : v; pay = ''; }
      body.querySelector('#wst').value = st; body.querySelector('#wpy').value = pay; list();
    }));
    const list = () => {
      const qq = q.toLowerCase();
      const rows = inM.filter((r) => { const d = r.details || {};
        return (!svc || d.serviceId === svc) && (!st || stage(r) === st) && (!pay || payOf(r) === pay) && (!qq || `${d.name} ${d.email} ${d.phone}`.toLowerCase().includes(qq)); });
      const key = { dt: (r) => Number(r.details?.start) || 0, cl: (r) => String(r.details?.name || '').toLowerCase(), am: (r) => total(r.details) };
      rows.sort((a, b) => (key[sort[0]](a) > key[sort[0]](b) ? 1 : key[sort[0]](a) < key[sort[0]](b) ? -1 : 0) * sort[1]);
      body.querySelectorAll('[data-kp]').forEach((t) => t.classList.toggle('on', !!t.dataset.kp && (t.dataset.kp === `pay:${pay}` || t.dataset.kp === `st:${st}`)));
      const tab = body.querySelector('#wtab');
      if (!rows.length) { tab.innerHTML = `<div class="empty">${icon('calendar')}<div>No website bookings ${inM.length ? 'match these filters' : month ? 'with an appointment in this month' : 'yet'}.</div></div>`; body.querySelector('#wpg').innerHTML = ''; return; }
      tab.innerHTML = `<table class="t wb-t"><thead><tr><th style="width:40px"><input type="checkbox" id="wall" aria-label="Select all"></th><th class="srt" data-s="dt">Date &amp; time</th><th class="srt" data-s="cl">Client</th><th>Service</th><th>Status</th><th>Payment</th><th class="srt" data-s="am" style="text-align:right">Amount</th><th>Agreement</th><th>Actions</th></tr></thead><tbody id="wtb"></tbody></table>`;
      tab.querySelectorAll('[data-s]').forEach((h) => (h.onclick = () => { sort = [h.dataset.s, sort[0] === h.dataset.s ? -sort[1] : (h.dataset.s === 'cl' ? 1 : -1)]; list(); }));
      tab.querySelector('#wall').onchange = (e) => { rows.forEach((r) => (e.target.checked ? sel.add(r.id) : sel.delete(r.id))); pager.go(cur); selBar(); };
      let cur = 1;
      const pager = pagerOf(body.querySelector('#wpg'), rows, (page) => {
        cur = Math.floor(rows.indexOf(page[0]) / (Number(localStorage.getItem('gi-pg-wb')) || 10)) + 1;
        tab.querySelector('#wtb').innerHTML = page.map((r) => { const d = r.details || {}, [pn, pi] = program(d);
          return `<tr><td><input type="checkbox" data-ck="${r.id}" ${sel.has(r.id) ? 'checked' : ''} aria-label="Select"></td>
          <td class="dt"><div class="dtc">${icon('calendar')}<div><b>${esc(at(d))}</b><small>${d.serviceId === 'cal-30' ? '30-minute' : d.serviceId === 'cal-60' ? '1-hour' : ''} consultation${d.inCanada === false ? ' · outside Canada' : ''}</small></div></div></td>
          <td><b>${esc(d.name || '')}</b><small>${esc(d.email || '')}</small>${d.phone ? `<small>${esc(d.phone)}</small>` : ''}</td>
          <td><span class="svc" title="${esc(d.notes || 'No note from the client')}">${icon(pi)}${esc(pn)}</span></td>
          <td>${pill(STAGE[stage(r)])}${r.status === 'awaiting_payment' && r.pay_deadline ? `<small>pay by ${esc(fmtDateTime(r.pay_deadline))}</small>` : ''}${r.status === 'paid_after_cancel' ? '<small>paid after release: rebook or refund</small>' : ''}</td>
          <td>${pill(PAY[payOf(r)])}${d.paid_outside ? `<small>${esc(d.paid_outside)}</small>` : ''}</td>
          <td style="text-align:right"><b>${money(total(d))}</b>${r.promo_code ? `<small>${esc(r.promo_code)} −${money(r.discount)}</small>` : ''}</td>
          <td>${agrCell(r, agrOf.get(r.id))}</td>
          <td>${quick(r)}</td></tr>`; }).join('');
        tab.querySelectorAll('[data-ck]').forEach((c) => (c.onchange = () => { c.checked ? sel.add(c.dataset.ck) : sel.delete(c.dataset.ck); selBar(); }));
        tab.querySelectorAll('[data-ga]').forEach((b) => (b.onclick = async () => {
          b.disabled = true; b.textContent = 'Generating…';
          try { await generate(all.find((x) => x.id === b.dataset.ga)); } catch (e) { fail(e); b.disabled = false; b.textContent = 'Generate agreement'; }
        }));
        tab.querySelectorAll('[data-act]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); rowMenu(b, all.find((x) => x.id === b.dataset.act), agrOf.get(b.dataset.act)); }));
        tab.querySelectorAll('[data-view]').forEach((b) => (b.onclick = () => view(all.find((x) => x.id === b.dataset.view), agrOf.get(b.dataset.view))));
      }, { noun: 'bookings', sizes: [10, 25, 50, 100], key: 'wb' });
      const selBar = () => {
        const bar = body.querySelector('#wsel');
        bar.innerHTML = sel.size ? `<div class="wb-sel"><span>${sel.size} selected</span><div class="grow"></div><button class="btn btn-sm" id="wsx">${icon('download')} Export selected</button><button class="btn btn-sm" id="wsc">Clear</button></div>` : '';
        bar.querySelector('#wsx')?.addEventListener('click', () => exportRows(all.filter((r) => sel.has(r.id))));
        bar.querySelector('#wsc')?.addEventListener('click', () => { sel.clear(); selBar(); pager.go(cur); });
      };
      selBar();
      body.querySelector('#wex').onclick = () => exportRows(rows);
    };
    body.querySelector('#wq').oninput = (e) => { q = e.target.value.trim(); list(); };
    body.querySelector('#wsv').onchange = (e) => { svc = e.target.value; list(); };
    body.querySelector('#wst').onchange = (e) => { st = e.target.value; list(); };
    body.querySelector('#wpy').onchange = (e) => { pay = e.target.value; list(); };
    list();
  }
  const refresh = () => { all = null; bookings(); };

  // Quick buttons in the Actions column: the booking, email, call (when a phone is given) and the ⋯ menu.
  function quick(r) {
    const d = r.details || {}, tel = String(d.phone || '').replace(/[^\d+]/g, '');
    return `<div class="wb-ab"><button class="act" data-view="${r.id}" title="View booking" aria-label="View booking">${icon('calendar')}</button>
      ${d.email ? `<a class="act" href="mailto:${esc(d.email)}" title="Email ${esc(d.name || 'the client')}" aria-label="Email">${icon('mail')}</a>` : ''}
      ${tel ? `<a class="act" href="tel:${esc(tel)}" title="Call ${esc(d.phone)}" aria-label="Call">${icon('phone')}</a>` : ''}
      <button class="act dots" data-act="${r.id}" aria-label="More actions" title="More actions">${icon('dots')}</button></div>`;
  }
  // The day of the booking in the Outlook calendar (the meeting is there; moving it there updates the client's invitation).
  const outlookDay = (d) => { const t = new Date(Number(d.start)); const [y, m, dd] = t.toLocaleDateString('en-CA', { timeZone: 'America/Edmonton' }).split('-').map(Number);
    return `https://outlook.office.com/calendar/view/day/${y}/${m}/${dd}`; };

  function rowMenu(btn, r, x = {}) {
    document.querySelector('.wb-menu')?.remove();
    document.querySelectorAll('.wb-ab .act.on').forEach((b) => b.classList.remove('on'));
    const d = r.details || {}, items = [], live = !['cancelled', 'cancelled_unpaid', 'refunded'].includes(r.status);
    items.push(`<button data-do="vw">${icon('eye')} View booking</button>`);
    if (x.link && live && Number(d.start) > Date.now() - 36e5) items.push(`<a href="${esc(x.link)}" target="_blank" rel="noopener">${icon('video')} Join Teams meeting</a>`);
    if (can('crm.edit') && ['awaiting_payment', 'paid', 'free'].includes(r.status)) items.push(`<button data-do="rs">${icon('calendar')} Reschedule</button>`);
    if (d.start) items.push(`<a href="${outlookDay(d)}" target="_blank" rel="noopener">${icon('external')} Open the day in Outlook</a>`);
    if (can('crm.edit') && ['awaiting_payment', 'cancelled_unpaid'].includes(r.status) && d.start > Date.now()) items.push(`<button data-do="pd" class="grn">${icon('check')} ${r.status === 'cancelled_unpaid' ? 'Paid already: rebook' : 'Mark as paid (e-Transfer, cash…)'}</button>`);
    if (manage && ['paid', 'paid_after_cancel', 'free', 'awaiting_payment'].includes(r.status)) items.push(`<button data-do="mk" class="red">${icon('x')} Cancel booking or refund…</button>`);
    items.push('<hr>');
    if (d.email) items.push(`<a href="mailto:${esc(d.email)}">${icon('mail')} Send email</a>`);
    if (x.a) items.push(`<a href="#/agreements/${x.a.id}">${icon('file')} ${x.a.status === 'signed' ? 'Open signed agreement' : 'Send agreement'} ${esc(x.a.number || '')}</a>`);
    else if (canDraftAgreements() && ['paid', 'free', 'paid_after_cancel'].includes(r.status)) items.push(`<button data-do="ga">${icon('file')} Send agreement</button>`);
    if (x.cid) items.push(`<a href="#/contacts/${x.cid}">${icon('user')} View client</a>`);
    const m = document.createElement('div'); m.className = 'wb-menu'; m.innerHTML = items.join('');
    document.body.appendChild(m); btn.classList.add('on');
    const rc = btn.getBoundingClientRect();
    m.style.right = `${Math.max(8, innerWidth - rc.right)}px`;
    const h = m.offsetHeight;
    m.style.top = `${rc.bottom + 6 + h > innerHeight ? Math.max(8, rc.top - 6 - h) : rc.bottom + 6}px`;
    const close = () => { m.remove(); btn.classList.remove('on'); };
    addEventListener('scroll', close, { once: true, capture: true });
    m.onclick = async (e) => { const b = e.target.closest('[data-do]'); close(); if (!b) return;
      const k = b.dataset.do;
      if (k === 'pd') paidAlready(r); else if (k === 'mk') mark(r); else if (k === 'vw') view(r, x); else if (k === 'rs') reschedule(r);
      else if (k === 'ga') { try { await generate(r); } catch (err) { fail(err); } } };
    setTimeout(() => document.addEventListener('click', close, { once: true }));
  }
  // Move a booking to another open time: the Outlook/Teams meeting moves and the client is emailed (Teams link unchanged).
  function reschedule(r) {
    const d = r.details || {}, TZ = 'America/Edmonton';
    const ymd = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: TZ });
    let from = ymd(Date.now()), pick = null;
    modal({
      title: `Reschedule: ${d.name || 'booking'}`,
      wide: true,
      body: `<style>.rs-days{display:grid;gap:12px;max-height:46vh;overflow:auto;padding-right:4px}.rs-day b{display:block;margin-bottom:6px;color:#0F1B33}
        .rs-t{display:flex;flex-wrap:wrap;gap:6px}.rs-t button{border:1px solid #D5DBE5;background:#fff;border-radius:9px;padding:7px 11px;font:inherit;font-size:13.5px;font-weight:600;cursor:pointer;color:#1F2937}
        .rs-t button:hover{border-color:#1F56D0;color:#1F56D0}.rs-t button.on{background:#1F56D0;border-color:#1F56D0;color:#fff}
        .rs-nav{display:flex;gap:8px;align-items:center;margin:12px 0}.rs-nav .grow{flex:1}</style>
        <p style="margin-top:0">Now: <b>${esc(at(d))}</b> (Alberta time) · ${d.serviceId === 'cal-30' ? '30 minutes' : '1 hour'}. Pick a new open time below.
        The Outlook meeting moves and the Teams link stays the same.${r.status === 'awaiting_payment' ? ' The client gets a new pay link with the new date; the payment deadline does not move later.' : ''}</p>
        <div class="rs-nav"><button class="btn btn-sm" id="rsPrev">« Earlier</button><span id="rsRange" style="font-weight:600;color:#344054"></span><div class="grow"></div><input type="date" class="input" id="rsFrom" style="width:auto"><button class="btn btn-sm" id="rsNext">Later »</button></div>
        <div class="rs-days" id="rsDays"><div class="empty">Loading open times…</div></div>
        <div class="field" style="margin-top:12px"><label>Note <small class="dk-muted">(optional, kept in the client file)</small></label><input class="input" id="rsNote" placeholder="e.g. Client asked by phone to move it"></div>
        <label class="row" style="gap:8px"><input type="checkbox" id="rsMail" checked> Email ${esc(d.email || 'the client')} the new time${r.status === 'awaiting_payment' ? ' and the new pay link' : ''}</label>`,
      onOpen: (m) => load(m),
      actions: [{ label: 'Cancel' }, { label: 'Move booking', cls: 'btn-primary', onClick: async (m) => {
        if (!pick) { toast('Pick a new time first', true); return false; }
        const res = await callFn('booking', { action: 'staff_reschedule', id: r.id, start: pick, note: m.querySelector('#rsNote').value.trim(), email: m.querySelector('#rsMail').checked });
        toast(`Moved to ${fmtDateTime(res.start)}${res.emailed ? ': the client was emailed' : ''}`);
        window.dispatchEvent(new Event('crm-changed')); refresh();
      } }],
    });
    async function load(m) {
      const box = m.querySelector('#rsDays'), inp = m.querySelector('#rsFrom');
      inp.value = from; pick = null;
      m.querySelector('#rsPrev').disabled = from <= ymd(Date.now());
      m.querySelector('#rsPrev').onclick = () => { const t = new Date(from + 'T12:00:00'); t.setDate(t.getDate() - 14); from = ymd(Math.max(t.getTime(), Date.now())); load(m); };
      m.querySelector('#rsNext').onclick = () => { const t = new Date(from + 'T12:00:00'); t.setDate(t.getDate() + 14); from = ymd(t.getTime()); load(m); };
      inp.onchange = () => { if (inp.value) { from = inp.value < ymd(Date.now()) ? ymd(Date.now()) : inp.value; load(m); } };
      const end = new Date(from + 'T12:00:00'); end.setDate(end.getDate() + 13);
      m.querySelector('#rsRange').textContent = `${fmtDate(from)} – ${fmtDate(ymd(end.getTime()))}`;
      box.innerHTML = '<div class="empty">Loading open times…</div>';
      let res;
      try { res = await callFn('booking', { action: 'staff_slots', id: r.id, from, days: 14 }); } catch (e) { box.innerHTML = `<div class="alert err">${esc(e.message)}</div>`; return; }
      const by = new Map();
      for (const iso of res.slots || []) { const k = ymd(iso); if (!by.has(k)) by.set(k, []); by.get(k).push(iso); }
      if (!by.size) { box.innerHTML = '<div class="empty">No open times in these two weeks. Try later dates.</div>'; return; }
      box.innerHTML = [...by].map(([k, list]) => `<div class="rs-day"><b>${esc(new Date(list[0]).toLocaleDateString('en-CA', { timeZone: TZ, weekday: 'long', month: 'long', day: 'numeric' }))}</b>
        <div class="rs-t">${list.map((iso) => `<button type="button" data-t="${iso}">${esc(new Date(iso).toLocaleTimeString('en-CA', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }))}</button>`).join('')}</div></div>`).join('');
      box.onclick = (e) => { const b = e.target.closest('[data-t]'); if (!b) return; box.querySelectorAll('.on').forEach((x) => x.classList.remove('on')); b.classList.add('on'); pick = b.dataset.t; };
    }
  }
  // Everything about one booking, in one window.
  function view(r, x = {}) {
    const d = r.details || {}, [pn] = program(d);
    const row = (k, v) => (v ? `<dt>${k}</dt><dd>${v}</dd>` : '');
    modal({
      title: `${d.name || 'Booking'}: ${at(d)}`,
      body: `<dl class="wb-dl">${row('When', `${esc(at(d))} <small style="color:var(--muted)">(Alberta time)</small>`)}
        ${row('Consultation', d.serviceId === 'cal-30' ? '30 minutes' : d.serviceId === 'cal-60' ? '1 hour' : '')}
        ${row('About', esc(pn))}${row('Client said', d.notes ? esc(d.notes) : '<span style="color:var(--muted)">No note</span>')}
        ${row('Email', d.email ? `<a href="mailto:${esc(d.email)}">${esc(d.email)}</a>` : '')}${row('Phone', d.phone ? `<a href="tel:${esc(String(d.phone).replace(/[^\d+]/g, ''))}">${esc(d.phone)}</a>` : '')}
        ${row('Location', d.inCanada === false ? 'Outside Canada (no GST)' : 'In Canada')}
        ${row('Status', pill(STAGE[stage(r)]))}${row('Payment', `${pill(PAY[payOf(r)])}${d.paid_outside ? ` ${esc(d.paid_outside)}` : ''}`)}
        ${row('Amount', `${money(total(d))}${r.promo_code ? ` <small style="color:var(--muted)">(promo ${esc(r.promo_code)}, −${money(r.discount)})</small>` : ''}`)}
        ${r.status === 'awaiting_payment' && r.pay_deadline ? row('Pay by', esc(fmtDateTime(r.pay_deadline))) : ''}
        ${r.cancel_reason ? row('Cancel note', esc(r.cancel_reason)) : ''}
        ${row('Agreement', x.a ? `<a href="#/agreements/${x.a.id}">${esc(x.a.number || 'Open')}</a> · ${esc(x.a.status)}` : 'None yet')}
        ${row('Teams meeting', x.link ? `<a href="${esc(x.link)}" target="_blank" rel="noopener">Join link</a>` : '')}
        ${row('Booked', r.created_at ? esc(fmtDateTime(r.created_at)) : '')}</dl>`,
      actions: [...(x.cid ? [{ label: 'View client', onClick: () => { location.hash = `#/contacts/${x.cid}`; } }] : []), { label: 'Close', cls: 'btn-primary' }],
    });
  }
  function exportRows(rows) {
    if (!rows.length) return toast('Nothing to export', true);
    const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['Date and time', 'Length', 'Client', 'Email', 'Phone', 'Service', 'Status', 'Payment', 'Amount', 'Promo code', 'Note from client'].map(cell).join(',')]
      .concat(rows.map((r) => { const d = r.details || {}; return [at(d), d.serviceId === 'cal-30' ? '30 min' : '1 hour', d.name, d.email, d.phone, program(d)[0], STAGE[stage(r)][0], PAY[payOf(r)][0], total(d).toFixed(2), r.promo_code || '', d.notes || ''].map(cell).join(','); }));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv' }));
    a.download = `online-bookings-${month || 'all'}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ── Consultation agreement from a booking: no typing needed ──
  const dayOf = (d) => d?.start ? new Date(d.start).toLocaleDateString('en-CA', { timeZone: 'America/Edmonton' }) : '';
  async function agreementsFor(rows) {
    const out = new Map(), emails = [...new Set(rows.map((r) => String(r.details?.email || '').toLowerCase()).filter(Boolean))];
    if (!emails.length) return out;
    const { data: cs } = await db.from('contacts').select('id, email').in('email', emails);
    const byEmail = new Map((cs || []).map((c) => [String(c.email).toLowerCase(), c.id]));
    const ids = [...new Set((cs || []).map((c) => c.id))];
    const { data: ags } = ids.length ? await db.from('agreements').select('id, number, status, contact_id, data').in('contact_id', ids).eq('type', 'consultation').neq('status', 'void').order('created_at', { ascending: false }) : { data: [] };
    const apIds = [...new Set(rows.map((r) => r.appointment_id).filter(Boolean))];
    const { data: aps } = apIds.length ? await db.from('appointments').select('id, meeting_link').in('id', apIds) : { data: [] };
    const linkOf = new Map((aps || []).map((x) => [x.id, x.meeting_link]));
    for (const r of rows) {
      const cid = byEmail.get(String(r.details?.email || '').toLowerCase());
      const days = [r.details?.start, ...(r.details?.moved_from || [])].map((t) => dayOf({ start: t }));
      const a = (ags || []).find((g) => g.contact_id === cid && days.includes(g.data?.consult_date)) || null;
      out.set(r.id, { cid, a, link: linkOf.get(r.appointment_id) || null });
    }
    return out;
  }
  function agrCell(r, x = {}) {
    const AS = { draft: ['Draft: review & send', 'b-gold'], sent: ['Sent to sign', 'b-blue'], viewed: ['Viewed', 'b-gold'], signed: ['Signed', 'b-GREEN'] };
    if (x.a?.status === 'signed') return `<a href="#/agreements/${x.a.id}" class="agr-s">${icon('check')}<span>Signed<small>${esc(x.a.number || '')}</small></span></a>`;
    if (x.a) return `<a href="#/agreements/${x.a.id}" class="badge ${AS[x.a.status]?.[1] || ''}" style="text-decoration:none">${esc(x.a.number || '')} · ${AS[x.a.status]?.[0] || esc(x.a.status)}</a>`;
    if (!['paid', 'free', 'paid_after_cancel'].includes(r.status)) return '<span style="color:var(--muted)">—</span>';
    return canDraftAgreements() ? `<button class="btn btn-sm btn-ga" data-ga="${r.id}">${icon('file')} Generate agreement</button>` : '<span style="color:var(--muted)">Not yet</span>';
  }
  async function generate(r) {
    const d = r.details || {}, email = String(d.email || '').toLowerCase();
    const [settings, { defaults }] = await Promise.all([orgSettings(), import('../agreement-templates.js')]);
    // The client file is made when they pay; if it is missing (e.g. an old booking), make it from the booking.
    let { data: contact } = await db.from('contacts').select('*').eq('email', email).order('created_at').limit(1).maybeSingle();
    if (!contact) {
      const { data: c, error } = await db.from('contacts').insert({ full_name: String(d.name || email).slice(0, 120), email, phone: d.phone || null, source: 'website', created_by: state.profile.id }).select('*').single();
      if (error) throw error; contact = c;
    }
    const minutes = d.serviceId === 'cal-30' ? 30 : 60, free = r.status === 'free' || total(d) === 0;
    const fee = Number(d.net ?? (minutes === 30 ? settings.consult_fee_30 : settings.consult_fee_60) ?? 0);
    const data = defaults('consultation', { contact, settings, consult: { minutes, fee }, proBono: free ? 'Free consultation (promo code)' : null });
    Object.assign(data, { consult_date: dayOf(d) || data.consult_date, consult_method: 'Video call (Microsoft Teams)', fee,
      payment_method: free ? 'Not applicable (no fee)' : 'Paid by card when booking on the website' });
    if (d.inCanada === false) data.gst_rate = 0;
    const { data: row, error } = await db.from('agreements').insert({ type: 'consultation', title: `Initial Consultation Agreement — ${contact.full_name}`,
      contact_id: contact.id, data, created_by: state.profile.id }).select('id').single();
    if (error) throw error;
    toast('Agreement ready: check it, then Send to client for signature');
    location.hash = `#/agreements/${row.id}`;
  }

  // Booked for a client who already paid another way (or has no fee): confirm it, or book the released time again.
  function paidAlready(r) {
    const d = r.details || {}, rel = r.status === 'cancelled_unpaid';
    modal({
      title: `${d.name}: ${at(d)}`,
      body: `<p style="margin-top:0">${rel ? 'This time was released because it was not paid online. If the client already paid another way, it is <b>booked again at the same time</b> (if the time is still open) with a new Teams meeting.' : 'The client already paid another way: the booking is confirmed and the online pay link is cancelled.'}</p>
        <div class="row-2"><div class="field"><label>How</label><select class="input" id="pdHow">${['Paid by e-Transfer', 'Paid in cash', 'Paid by cheque', 'Paid by card in the office', 'Paid another way', 'No fee (pro bono / covered by the retainer)'].map((x) => `<option>${x}</option>`).join('')}</select></div>
          <div class="field"><label>Note <small class="dk-muted">(optional)</small></label><input class="input" id="pdNote" placeholder="e.g. e-Transfer ref or date"></div></div>
        <label class="row" style="gap:8px"><input type="checkbox" id="pdMail" checked> Email ${esc(d.email || 'the client')} the confirmation with the Teams link${rel ? ' (it tells them to ignore the “time released” email)' : ''}</label>
        <small class="dk-muted" style="display:block;margin-top:8px">Issue the receipt in Client Receipts when the money shows in the bank.</small>`,
      actions: [{ label: 'Cancel' }, { label: rel ? 'Rebook as paid' : 'Confirm as paid', cls: 'btn-gold', onClick: async (m) => {
        const how = m.querySelector('#pdHow').value, free = how.startsWith('No fee');
        const res = await callFn('booking', { action: 'staff_paid', id: r.id, reason: free ? 'No fee (pro bono / covered by the retainer)' : how, free, note: m.querySelector('#pdNote').value.trim(), email: m.querySelector('#pdMail').checked });
        toast(res.rebooked ? 'Booked again at the same time' : 'Confirmed as paid'); window.dispatchEvent(new Event('crm-changed')); refresh();
      } }],
    });
  }

  function mark(r) {
    const d = r.details || {}, paid = ['paid', 'paid_after_cancel'].includes(r.status);
    modal({
      title: `${d.name}: ${at(d)}`,
      body: `<p>Record what happened to this booking. This only updates the record here.</p>
        <ul style="margin:8px 0 0 18px;color:var(--muted);font-size:13.5px"><li>Cancel the meeting in Outlook/Calendar yourself if it is still there.</li>
        ${paid ? '<li>Make the refund in Stripe first (Payments → find the payment → Refund), then mark it Refunded here. Then record a credit note on the invoice in Sales &amp; Invoices.</li>' : ''}</ul>
        <div class="field" style="margin-top:12px"><label>Note (optional)</label><input class="input" id="why" placeholder="e.g. Client cancelled by phone 5 hours before"></div>`,
      actions: [{ label: 'Close' }, { label: 'Cancelled (no refund)', onClick: (m) => save(r, 'cancelled', m) },
        ...(paid ? [{ label: 'Refunded', cls: 'btn-primary', onClick: (m) => save(r, 'refunded', m) }] : [])],
    });
  }
  async function save(r, status, m) {
    const { error } = await db.from('pending_bookings').update({ status, cancelled_at: new Date().toISOString(), cancel_reason: m.querySelector('#why').value.trim() || null }).eq('id', r.id);
    if (error) throw error; toast('Saved'); refresh();
  }

  // Promo codes are the same ones as in Business Settings → Pricing (one list): % or $ off, for chosen services.
  async function promos() {
    const tools = el.querySelector('#tools');
    tools.innerHTML = manage ? `<button class="btn btn-primary" id="newp">${icon('plus')} New promo code</button>` : '';
    const [{ data: rows = [], error }, { data: org }, { data: items = [] }] = await Promise.all([
      db.from('promo_codes').select('*').order('created_at', { ascending: false }),
      db.from('org_settings').select('consult_item_30, consult_item_60').eq('id', 1).single(),
      db.from('items').select('id, name').eq('active', true).order('name')]);
    const body = el.querySelector('#body');
    if (error) { body.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
    const c30 = org?.consult_item_30, c60 = org?.consult_item_60;
    const nameOf = (id) => (items || []).find((x) => x.id === id)?.name || 'a removed service';
    const forText = (p) => { const ids = p.item_ids || []; if (!ids.length) return 'All services';
      if (ids.length === 2 && ids.includes(c30) && ids.includes(c60)) return 'Both consultations';
      return ids.map(nameOf).join(', '); };
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Edmonton' });
    const status = (p) => !p.active ? 'Off' : p.ends_on && p.ends_on < today ? 'Expired' : p.starts_on && p.starts_on > today ? 'Not started' : p.use_limit && p.uses >= p.use_limit ? 'Used up' : 'Active';
    const disc = (p) => p.kind === 'fixed' ? `${money(p.value)} off` : `${Number(p.value)}% off`;
    body.innerHTML = `<div class="alert">Clients type the code when booking a consultation on the website. The discount comes off the fee before GST and shows on the client's invoice and in the books. These are the same codes as in <b>Business Settings → Pricing</b>, where they can also be used on quotes.</div>
      <div class="card"><div class="table-wrap">${rows.length ? `<table class="t"><thead><tr><th>Code</th><th>Discount</th><th>For</th><th>Valid</th><th>Used</th><th>Status</th><th></th></tr></thead><tbody>
      ${rows.map((p) => `<tr style="${status(p) === 'Active' ? '' : 'opacity:.6'}"><td><b>${esc(p.code)}</b>${p.terms ? `<br><small style="color:var(--muted)">${esc(p.terms.slice(0, 90))}</small>` : ''}</td><td>${disc(p)}</td>
        <td>${esc(forText(p))}</td>
        <td>${p.starts_on || p.ends_on ? `${p.starts_on ? esc(fmtDate(p.starts_on)) : 'now'} – ${p.ends_on ? esc(fmtDate(p.ends_on)) : 'no end'}` : 'No end date'}</td>
        <td>${p.uses}${p.use_limit ? ` of ${p.use_limit}` : ''}</td><td><span class="badge ${status(p) === 'Active' ? 'b-GREEN' : ''}">${status(p)}</span></td>
        <td style="text-align:right">${manage ? `<button class="btn btn-sm" data-e="${p.id}">Edit</button>` : ''}</td></tr>`).join('')}
      </tbody></table>` : `<div class="empty">${icon('dollar')}<div>No promo codes yet.${manage ? ' Click <b>New promo code</b> to make one.' : ''}</div></div>`}</div></div>`;
    tools.querySelector('#newp')?.addEventListener('click', () => editPromo({}, { c30, c60 }));
    body.querySelectorAll('[data-e]').forEach((b) => (b.onclick = () => editPromo(rows.find((x) => x.id === b.dataset.e), { c30, c60 })));
  }

  function editPromo(p, { c30, c60 }) {
    const ids = p.item_ids || [];
    const cur = !p.id ? 'both' : !ids.length ? 'all' : ids.length === 2 && ids.includes(c30) && ids.includes(c60) ? 'both'
      : ids.length === 1 && ids[0] === c30 ? '30' : ids.length === 1 && ids[0] === c60 ? '60' : 'custom';
    const opt = (v, l) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`;
    modal({
      title: p.id ? `Edit ${p.code}` : 'New promo code',
      body: `<div class="row-2"><div class="field"><label>Code</label><input class="input" id="c" value="${esc(p.code || '')}" ${p.id ? 'disabled' : ''} placeholder="e.g. WELCOME10" style="text-transform:uppercase"></div>
        <div class="field"><label>Discount</label><div class="row" style="gap:6px"><select class="input" id="k" style="max-width:96px"><option value="percent">%</option><option value="fixed" ${p.kind === 'fixed' ? 'selected' : ''}>$ off</option></select>
          <input class="input" id="v" type="number" min="0.01" step="0.01" value="${p.value ?? 10}"></div></div></div>
        <div class="field"><label>Applies to</label><select class="input" id="ap">${opt('both', 'Both consultations (30-minute and 1-hour)')}${opt('30', '30-minute consultation only')}${opt('60', '1-hour consultation only')}${opt('all', 'All services (consultations, and quotes for other services)')}${cur === 'custom' ? opt('custom', 'Services chosen in Business Settings → Pricing') : ''}</select></div>
        <div class="row-2"><div class="field"><label>Starts (optional)</label><input class="input" id="s" type="date" value="${esc(p.starts_on || '')}"></div>
        <div class="field"><label>Ends (optional)</label><input class="input" id="e" type="date" value="${esc(p.ends_on || '')}"></div></div>
        <div class="row-2"><div class="field"><label>Maximum uses (blank = unlimited)</label><input class="input" id="mx" type="number" min="1" step="1" value="${p.use_limit ?? ''}"></div>
        <label class="row" style="gap:8px;margin-top:26px"><input type="checkbox" id="on" ${p.active ?? true ? 'checked' : ''}> Active</label></div>
        <div class="field"><label>Terms of the promotion (kept on record, optional)</label><textarea class="input" id="t" rows="2" placeholder="e.g. Community event Dec 2026. One use per client. Leave blank to write it automatically.">${esc(p.terms || '')}</textarea></div>`,
      actions: [
        ...(p.id && !p.uses ? [{ label: 'Delete', cls: 'btn-danger', onClick: async () => {
          if (!(await confirmBox('Delete promo code', `Delete ${p.code}? It has not been used.`, 'Delete', true))) return false;
          const { error } = await db.from('promo_codes').delete().eq('id', p.id); if (error) throw error; toast('Deleted'); promos(); } }] : []),
        { label: 'Cancel' },
        { label: 'Save', cls: 'btn-primary', onClick: async (m) => {
          const v = (id) => m.querySelector(id).value.trim();
          const ap = v('#ap');
          if (((ap === 'both' || ap === '30') && !c30) || ((ap === 'both' || ap === '60') && !c60)) throw new Error('The consultation services are not linked yet. Please contact support.');
          const item_ids = ap === 'both' ? [c30, c60] : ap === '30' ? [c30] : ap === '60' ? [c60] : ap === 'all' ? [] : ids;
          const row = { kind: v('#k'), value: Number(v('#v')), item_ids, starts_on: v('#s') || null, ends_on: v('#e') || null,
            use_limit: v('#mx') ? Number(v('#mx')) : null, active: m.querySelector('#on').checked, terms: v('#t') || null };
          if (!(row.value > 0)) throw new Error('Enter the discount.');
          if (row.kind === 'percent' && row.value > 100) throw new Error('A percentage cannot be over 100.');
          if (row.starts_on && row.ends_on && row.ends_on < row.starts_on) throw new Error('The end date is before the start date.');
          const label = row.kind === 'fixed' ? `$${row.value} off` : `${row.value}% off`;
          const forL = { both: 'consultations booked online', 30: 'the 30-minute consultation', 60: 'the 1-hour consultation', all: 'professional fees', custom: 'the chosen services' }[ap];
          if (!row.terms) row.terms = `${label} ${forL}${row.starts_on ? `, from ${row.starts_on}` : ''}${row.ends_on ? ` until ${row.ends_on}` : ''}${row.use_limit ? `, limited to ${row.use_limit} use${row.use_limit > 1 ? 's' : ''}` : ''}. Applied before GST. Not combinable with other discounts.`;
          let error;
          if (p.id) ({ error } = await db.from('promo_codes').update(row).eq('id', p.id));
          else {
            const code = v('#c').toUpperCase().replace(/\s+/g, '');
            if (!/^[A-Z0-9_-]{3,30}$/.test(code)) throw new Error('Use 3–30 letters, numbers, - or _ (no spaces).');
            ({ error } = await db.from('promo_codes').insert({ ...row, code, created_by: state.profile?.id ?? null }));
            if (error?.code === '23505') throw new Error('That code already exists.');
          }
          if (error) throw error; toast('Promo code saved'); promos();
        } }],
    });
  }

  setTitle?.('Online Bookings');
  draw();
}
