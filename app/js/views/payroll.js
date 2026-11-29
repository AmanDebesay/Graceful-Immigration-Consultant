// Payroll: pay runs worked out from each person's SIGNED agreement (staff_agreements.pay).
//   hourly   hours (from Work Time active hours, editable) × wage, + vacation pay % of wages
//   salary   yearly salary ÷ pay periods per year (or by days for an unusual period)
//   contract the fee for the period (prorated by days when the run is a different length)
// CPP, EI and income tax are typed in from CRA's Payroll Deductions Online Calculator (PDOC); contractors have none.
// Approve locks the run and each person sees their pay stub in My Documents.
import { db, state, can, esc, icon, fmtDate, modal, confirmBox, toast, fail } from '../core.js';

const PDOC = 'https://www.canada.ca/en/revenue-agency/services/e-services/digital-services-businesses/payroll-deductions-online-calculator.html';
const ST = { draft: ['Draft', 'b-gold'], approved: ['Approved', 'b-navy'], paid: ['Paid', 'b-GREEN'] };
const D = (s) => new Date(s + 'T12:00:00');
const ymd = (d) => d.toLocaleDateString('en-CA');
const addDays = (s, n) => { const d = D(s); d.setDate(d.getDate() + n); return ymd(d); };
const daysIn = (a, b) => Math.round((D(b) - D(a)) / 864e5) + 1;
// Midnight in Alberta for a date, as a UTC timestamp.
const abStart = (day) => { const g = new Date(day + 'T00:00:00Z'), p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Edmonton', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(g).map((x) => [x.type, x.value]));
  return new Date(g.getTime() - (Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute) - g.getTime())).toISOString(); };
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const money = (n, cur = 'CAD') => `${cur === 'CAD' ? '$' : cur + ' '}${(Number(n) || 0).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const perYear = (f) => { f = String(f || '').toLowerCase(); return /two weeks|bi-?weekly|fortnight/.test(f) ? 26 : /twice a month|semi/.test(f) ? 24 : /month/.test(f) ? 12 : /week/.test(f) ? 52 : 26; };
const isWholeMonths = (a, b) => a.endsWith('-01') && addDays(b, 1).endsWith('-01');
const monthsBetween = (a, b) => { const x = D(a), y = D(addDays(b, 1)); return (y.getFullYear() - x.getFullYear()) * 12 + y.getMonth() - x.getMonth(); };

/** Earnings for one person for a run period, from their signed pay terms. */
export function compute(pay, from, to, hours = 0) {
  const days = daysIn(from, to);
  if (pay.type === 'hourly') {
    const rate = Number(pay.rate) || 0, regular = r2(hours * rate), vac = r2(regular * (Number(pay.vacation_pct ?? 4) / 100));
    return { rate, hours, regular, vacation_pay: vac, basis: `${hours} h × ${money(rate)}/h + ${pay.vacation_pct ?? 4}% vacation pay (paid ${pay.frequency || ''})` };
  }
  if (pay.type === 'salary') {
    const n = perYear(pay.frequency), rate = Number(pay.rate) || 0, exact = Math.abs(days - 365 / n) <= 3;
    return { rate, hours: 0, regular: r2(exact ? rate / n : (rate * days) / 365), vacation_pay: 0,
      basis: exact ? `${money(rate)} a year ÷ ${n} pays` : `${money(rate)} a year × ${days} days ÷ 365` };
  }
  const amt = Number(pay.amount) || 0, cur = pay.currency || 'USD', per = pay.period || 'month';
  if (per === 'project') return { rate: amt, hours: 0, regular: 0, vacation_pay: 0, basis: `Per project (${money(amt, cur)}): enter the amount for this period` };
  if (per === 'month' && isWholeMonths(from, to)) { const m = monthsBetween(from, to); return { rate: amt, hours: 0, regular: r2(amt * m), vacation_pay: 0, basis: `${money(amt, cur)} per month × ${m}` }; }
  const pd = { month: 30.4375, two_weeks: 14, week: 7 }[per] || 30.4375, exact = Math.abs(days - pd) <= 2;
  return { rate: amt, hours: 0, regular: r2(exact ? amt : (amt * days) / pd), vacation_pay: 0, basis: exact ? `${money(amt, cur)} ${per === 'week' ? 'per week' : per === 'two_weeks' ? 'every two weeks' : 'per month'}` : `${money(amt, cur)} × ${days} days ÷ ${pd === 30.4375 ? '30.4 (a month)' : pd}` };
}
const totals = (l) => { const gross = r2(l.regular + l.vacation_pay + Number(l.other_earnings || 0)); return { gross, net: r2(gross - Number(l.cpp || 0) - Number(l.ei || 0) - Number(l.tax || 0) - Number(l.other_deductions || 0)) }; };

export async function render(el, [id] = []) {
  if (!(can('staff.manage') || can('finance.manage'))) { el.innerHTML = '<div class="alert err">Only the owner or bookkeeper can open payroll.</div>'; return; }
  if (id) return run(el, id);
  const { data: runs, error } = await db.from('payroll_runs').select('*, payroll_lines(gross, net, currency)').order('period_end', { ascending: false }).limit(100);
  el.innerHTML = `<div class="toolbar"><div class="grow"></div><button class="btn btn-gold" id="new">${icon('plus')} New pay run</button></div>
    <div class="alert info">Pay is worked out from each person's <b>signed</b> agreement: hourly wage × hours (from Work Time, which you can adjust) plus vacation pay, yearly salary per pay, or the contractor fee. Enter CPP, EI and income tax from CRA's <a href="${PDOC}" target="_blank" rel="noopener">Payroll Deductions Online Calculator</a>. When you approve a run, each person sees their pay stub in My Documents.</div>
    <div class="card"><div class="table-wrap">${error ? `<div class="alert err">${esc(error.message)}</div>` : runs.length ? `<table class="t"><thead><tr><th>Period</th><th>Pay date</th><th>People</th><th>Gross</th><th>Net</th><th>Status</th></tr></thead><tbody>
      ${runs.map((r) => { const by = {}; for (const l of r.payroll_lines || []) { const x = by[l.currency] = by[l.currency] || [0, 0]; x[0] += Number(l.gross); x[1] += Number(l.net); }
        return `<tr class="click" data-id="${r.id}"><td><b>${fmtDate(r.period_start, { month: 'short', day: 'numeric' })} – ${fmtDate(r.period_end)}</b></td><td>${r.pay_date ? fmtDate(r.pay_date) : '—'}</td><td>${(r.payroll_lines || []).length}</td>
          <td>${Object.entries(by).map(([c, [g]]) => money(g, c)).join('<br>') || '—'}</td><td>${Object.entries(by).map(([c, [, n]]) => `<b>${money(n, c)}</b>`).join('<br>') || '—'}</td><td><span class="badge ${ST[r.status][1]}">${ST[r.status][0]}</span></td></tr>`; }).join('')}</tbody></table>`
      : `<div class="empty">${icon('coins')}<div>No pay runs yet.</div></div>`}</div></div>`;
  el.querySelectorAll('tr[data-id]').forEach((tr) => (tr.onclick = () => (location.hash = `#/payroll/${tr.dataset.id}`)));
  el.querySelector('#new').onclick = newRun;
}

function newRun() {
  const t = ymd(new Date()), s = addDays(t, -13);
  modal({ title: 'New pay run',
    body: `<div class="pf-g3"><div class="field"><label>Period from</label><input class="input" type="date" id="f" value="${s}"></div><div class="field"><label>to</label><input class="input" type="date" id="t" value="${t}"></div>
      <div class="field"><label>Pay date</label><input class="input" type="date" id="p" value="${addDays(t, 5)}"></div></div>
      <div class="seg" id="q"><button type="button" data-q="2w">Last 2 weeks</button><button type="button" data-q="lm">Last month</button><button type="button" data-q="tm">This month</button></div>
      <p class="pf-hint" style="margin-top:10px">Everyone with a signed agreement covering these dates is added, with pay worked out from their agreement.</p>`,
    onOpen: (m) => { m.querySelector('#q').onclick = (e) => { const q = e.target.closest('[data-q]')?.dataset.q; if (!q) return; const now = new Date();
      const [a, b] = q === '2w' ? [addDays(t, -13), t] : q === 'lm' ? [ymd(new Date(now.getFullYear(), now.getMonth() - 1, 1)), ymd(new Date(now.getFullYear(), now.getMonth(), 0))] : [ymd(new Date(now.getFullYear(), now.getMonth(), 1)), ymd(new Date(now.getFullYear(), now.getMonth() + 1, 0))];
      m.querySelector('#f').value = a; m.querySelector('#t').value = b; m.querySelector('#p').value = addDays(b, 5); }; },
    actions: [{ label: 'Cancel' }, { label: 'Create and calculate', cls: 'btn-gold', onClick: async (m) => {
      const f = m.querySelector('#f').value, to = m.querySelector('#t').value;
      if (!f || !to || to < f) throw new Error('Check the dates.');
      const { data, error } = await db.from('payroll_runs').insert({ period_start: f, period_end: to, pay_date: m.querySelector('#p').value || null }).select('id').single(); if (error) throw error;
      await fill(data.id, f, to);
      location.hash = `#/payroll/${data.id}`;
    } }] });
}

// Adds a line for each person whose latest signed agreement covers the period.
async function fill(runId, from, to) {
  const { data: agr, error } = await db.from('staff_agreements').select('id, profile_id, employee_name, role_title, pay, signed_on, created_at').eq('status', 'signed').not('pay', 'is', null).order('signed_on', { ascending: false });
  if (error) throw error;
  const seen = new Set(), lines = [];
  const fT = abStart(from), tT = abStart(addDays(to, 1));
  for (const a of agr) {
    const key = a.profile_id || a.employee_name; if (seen.has(key)) continue; seen.add(key);
    const p = a.pay; if (!p?.type) continue;
    if (p.start_date && p.start_date > to) continue;
    if (p.end_date && p.end_date < from) continue;
    let hours = 0;
    if (p.type === 'hourly' && a.profile_id) {
      const { data: ws } = await db.from('work_sessions').select('active_seconds').eq('user_id', a.profile_id).gte('started_at', fT).lt('started_at', tT);
      hours = Math.round(((ws || []).reduce((n, w) => n + w.active_seconds, 0) / 3600) * 4) / 4;
    }
    const c = compute(p, from, to, hours), t = totals({ ...c, other_earnings: 0 });
    lines.push({ run_id: runId, profile_id: a.profile_id, agreement_id: a.id, employee_name: a.employee_name || 'Employee', pay_type: p.type, currency: p.currency || 'CAD',
      rate: c.rate, hours: c.hours, regular: c.regular, vacation_pay: c.vacation_pay, gross: t.gross, net: t.net, basis: c.basis + (p.type === 'hourly' ? ' · hours from Work Time' : '') });
  }
  if (lines.length) { const { error: e } = await db.from('payroll_lines').insert(lines); if (e) throw e; }
  return lines.length;
}

async function run(el, id) {
  const [{ data: r, error }, { data: lines }] = await Promise.all([db.from('payroll_runs').select('*').eq('id', id).single(), db.from('payroll_lines').select('*').eq('run_id', id).order('employee_name')]);
  if (error) { el.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
  const L = lines || [], draft = r.status === 'draft', reload = () => run(el, id);
  const by = {}; for (const l of L) { const x = by[l.currency] = by[l.currency] || { gross: 0, net: 0, cpp: 0, ei: 0, tax: 0 }; ['gross', 'net', 'cpp', 'ei', 'tax'].forEach((k) => { x[k] += Number(l[k]); }); }
  const num = (l, k, step = '0.01') => draft ? `<input class="input pr-in" type="number" min="0" step="${step}" data-l="${l.id}" data-k="${k}" value="${Number(l[k]) || 0}">` : (k === 'hours' ? (Number(l[k]) || '') : money(l[k], l.currency));
  el.innerHTML = `${CSS}<div class="toolbar"><a class="btn btn-sm" href="#/payroll">${icon('arrowL')} Pay runs</a><span class="badge ${ST[r.status][1]}">${ST[r.status][0]}</span><div class="grow"></div>
      <button class="btn" id="xl">${icon('file')} Excel</button><button class="btn" id="pdf">${icon('file')} Summary PDF</button><button class="btn" id="stubs">${icon('file')} Pay stubs PDF</button>
      ${draft ? `<button class="btn" id="recalc" title="Rebuild from the signed agreements and Work Time">${icon('history')} Recalculate</button><button class="btn btn-gold" id="approve">${icon('check')} Approve</button><button class="btn btn-danger" id="del">${icon('trash')}</button>` : ''}
      ${r.status === 'approved' ? `<button class="btn" id="reopen">Reopen</button><button class="btn btn-gold" id="paid">${icon('check')} Mark paid</button>` : ''}</div>
    <div class="pf-strip">
      <div class="pf-tile">${icon('calendar')}<div><small>Period</small><b style="font-size:17px">${fmtDate(r.period_start, { month: 'short', day: 'numeric' })} – ${fmtDate(r.period_end, { month: 'short', day: 'numeric' })}</b><span class="pf-sub">${daysIn(r.period_start, r.period_end)} days · pay date ${r.pay_date ? fmtDate(r.pay_date) : '—'}</span></div></div>
      <div class="pf-tile">${icon('users')}<div><small>People</small><b>${L.length}</b></div></div>
      ${Object.entries(by).map(([c, x]) => `<div class="pf-tile">${icon('coins')}<div><small>Gross ${c}</small><b>${money(x.gross, c)}</b><span class="pf-sub">net ${money(x.net, c)}</span></div></div>`).join('')}</div>
    ${draft ? `<div class="alert info">Hours come from Work Time (active time); change them to the approved hours. Enter <b>CPP, EI and income tax</b> for employees from CRA's <a href="${PDOC}" target="_blank" rel="noopener">Payroll Deductions Online Calculator</a>. Contractors: no deductions. Everything saves as you type.</div>` : ''}
    <div class="card"><div class="table-wrap"><table class="t pr-t"><thead><tr><th>Person</th><th>Hours</th><th>Regular</th><th>Vacation</th><th>Other earnings</th><th>Gross</th><th>CPP</th><th>EI</th><th>Income tax</th><th>Other deductions</th><th>Net pay</th></tr></thead><tbody>
      ${L.map((l) => `<tr data-row="${l.id}"><td><b>${esc(l.employee_name)}</b><small>${esc(l.basis || '')}</small></td>
        <td>${l.pay_type === 'hourly' ? num(l, 'hours', '0.25') : '—'}</td><td data-c="regular">${l.pay_type === 'contract' && /project/i.test(l.basis || '') && draft ? num(l, 'regular') : money(l.regular, l.currency)}</td><td data-c="vacation_pay">${money(l.vacation_pay, l.currency)}</td><td>${num(l, 'other_earnings')}</td>
        <td data-c="gross"><b>${money(l.gross, l.currency)}</b></td>${['cpp', 'ei', 'tax'].map((k) => `<td>${l.pay_type === 'contract' ? '—' : num(l, k)}</td>`).join('')}<td>${num(l, 'other_deductions')}</td>
        <td data-c="net"><b class="pr-net">${money(l.net, l.currency)}</b></td></tr>`).join('') || `<tr><td colspan="11"><div class="empty">${icon('users')}<div>Nobody has a signed agreement with pay terms covering these dates. Sign or upload agreements in Staff Agreements.</div></div></td></tr>`}</tbody></table></div></div>`;
  const $ = (s) => el.querySelector(s);
  // Live recalculation as the owner types; each line saves itself.
  const timers = {};
  el.querySelectorAll('.pr-in').forEach((inp) => inp.addEventListener('input', () => {
    const l = L.find((x) => x.id === inp.dataset.l); l[inp.dataset.k] = Number(inp.value) || 0;
    if (l.pay_type === 'hourly' && inp.dataset.k === 'hours') { l.regular = r2(l.hours * l.rate); const pct = Number((l.basis || '').match(/\+ ([\d.]+)% vacation/)?.[1] ?? 4); l.vacation_pay = r2(l.regular * pct / 100); l.basis = (l.basis || '').replace(/^[\d.]+ h ×/, `${l.hours} h ×`); }
    Object.assign(l, totals(l));
    const row = el.querySelector(`[data-row="${l.id}"]`);
    ['regular', 'vacation_pay', 'gross', 'net'].forEach((k) => { const c = row.querySelector(`[data-c="${k}"]`); if (c && !c.querySelector('input')) c.innerHTML = k === 'gross' || k === 'net' ? `<b${k === 'net' ? ' class="pr-net"' : ''}>${money(l[k], l.currency)}</b>` : money(l[k], l.currency); });
    clearTimeout(timers[l.id]); timers[l.id] = setTimeout(async () => {
      const { error: e } = await db.from('payroll_lines').update({ hours: l.hours, regular: l.regular, vacation_pay: l.vacation_pay, other_earnings: l.other_earnings, cpp: l.cpp, ei: l.ei, tax: l.tax, other_deductions: l.other_deductions, gross: l.gross, net: l.net, basis: l.basis }).eq('id', l.id);
      if (e) fail(e);
    }, 600);
  }));
  $('#recalc')?.addEventListener('click', async () => {
    if (!(await confirmBox('Recalculate', 'Rebuild every line from the signed agreements and Work Time? Hours and deductions you typed are replaced.', 'Recalculate'))) return;
    try { await db.from('payroll_lines').delete().eq('run_id', id); const n = await fill(id, r.period_start, r.period_end); toast(`${n} ${n === 1 ? 'person' : 'people'} calculated`); reload(); } catch (e) { fail(e); }
  });
  const status = async (patch, msg) => { await new Promise((ok) => setTimeout(ok, 700)); const { error: e } = await db.from('payroll_runs').update(patch).eq('id', id); if (e) return fail(e); toast(msg); reload(); };
  $('#approve')?.addEventListener('click', async () => { if (await confirmBox('Approve pay run', 'Approve? The run is locked and each person can see their pay stub in My Documents.', 'Approve')) status({ status: 'approved' }, 'Approved. Pay stubs are now visible to each person.'); });
  $('#reopen')?.addEventListener('click', () => status({ status: 'draft' }, 'Reopened for changes'));
  $('#paid')?.addEventListener('click', () => modal({ title: 'Mark paid', body: `<div class="field"><label>Date paid</label><input class="input" type="date" id="d" value="${r.pay_date || ymd(new Date())}"></div><p class="pf-hint">Record the payroll payment and remittances in Accounting as usual.</p>`,
    actions: [{ label: 'Cancel' }, { label: 'Mark paid', cls: 'btn-gold', onClick: (m) => status({ status: 'paid', paid_at: m.querySelector('#d').value || ymd(new Date()) }, 'Marked as paid') }] }));
  $('#del')?.addEventListener('click', async () => { if (!(await confirmBox('Delete pay run', 'Delete this draft pay run?', 'Delete', true))) return; const { error: e } = await db.from('payroll_runs').delete().eq('id', id); if (e) return fail(e); toast('Deleted'); location.hash = '#/payroll'; });
  const fresh = async () => (await db.from('payroll_lines').select('*').eq('run_id', id).order('employee_name')).data || [];
  $('#xl').onclick = async () => {
    const { downloadXlsx } = await import('../fin.js'), rows = await fresh();
    await downloadXlsx(`payroll-${r.period_start}-to-${r.period_end}.xlsx`, [['Pay run', [['Graceful Immigration Consultant Inc. — Payroll'], [`Period ${r.period_start} to ${r.period_end} · pay date ${r.pay_date || ''} · ${ST[r.status][0]}`], [],
      ['Person', 'Pay type', 'Currency', 'Rate', 'Hours', 'Regular', 'Vacation pay', 'Other earnings', 'Gross', 'CPP', 'EI', 'Income tax', 'Other deductions', 'Net', 'How it was worked out'],
      ...rows.map((l) => [l.employee_name, l.pay_type, l.currency, Number(l.rate), Number(l.hours), Number(l.regular), Number(l.vacation_pay), Number(l.other_earnings), Number(l.gross), Number(l.cpp), Number(l.ei), Number(l.tax), Number(l.other_deductions), Number(l.net), l.basis || ''])],
      [24, 10, 9, 10, 8, 11, 11, 12, 11, 9, 9, 11, 12, 11, 50]]]);
  };
  $('#pdf').onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try {
      const { pdfReport } = await import('../report-pdf.js'), rows = await fresh();
      await pdfReport({ title: 'Payroll summary', subtitle: `${r.period_start} to ${r.period_end} · pay date ${r.pay_date || '—'} · ${ST[r.status][0]}`, file: `payroll-${r.period_start}-to-${r.period_end}.pdf`, landscape: true, by: state.profile.full_name,
        blocks: [{ type: 'kpis', items: [['People', String(rows.length)], ...Object.entries(by).flatMap(([c, x]) => [[`Gross ${c}`, money(x.gross, c)], [`Net ${c}`, money(x.net, c)]])] },
          { type: 'table', head: ['Person', 'Basis', 'Hours', 'Regular', 'Vacation', 'Other', 'Gross', 'CPP', 'EI', 'Tax', 'Other ded.', 'Net'], fontSize: 7.4, widths: { 1: 70 },
            body: rows.map((l) => [l.employee_name, l.basis || '', l.pay_type === 'hourly' ? String(l.hours) : '', money(l.regular, l.currency), money(l.vacation_pay, l.currency), money(l.other_earnings, l.currency), money(l.gross, l.currency), money(l.cpp, l.currency), money(l.ei, l.currency), money(l.tax, l.currency), money(l.other_deductions, l.currency), money(l.net, l.currency)]) }] });
    } catch (err) { fail(err); }
    b.disabled = false;
  };
  $('#stubs').onclick = async (e) => { const b = e.currentTarget; b.disabled = true; try { for (const l of await fresh()) await payStub(l, r); } catch (err) { fail(err); } b.disabled = false; };
}

/** One person's pay stub (PDF). */
export async function payStub(l, r) {
  const { pdfReport } = await import('../report-pdf.js'), c = l.currency;
  const emp = l.pay_type !== 'contract';
  await pdfReport({ title: emp ? 'Pay stub' : 'Contractor payment statement', subtitle: `${l.employee_name} · ${r.period_start} to ${r.period_end}${r.pay_date ? ' · paid ' + r.pay_date : ''}`, file: `pay-stub-${String(l.employee_name).toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${r.period_end}.pdf`,
    blocks: [{ type: 'kpis', items: [['Gross pay', money(l.gross, c)], ['Deductions', money(Number(l.cpp) + Number(l.ei) + Number(l.tax) + Number(l.other_deductions), c)], ['Net pay', money(l.net, c)], ['Pay date', r.pay_date || '—']] },
      { type: 'heading', text: 'Earnings' }, { type: 'table', head: ['Item', 'Detail', 'Amount'], body: [
        [l.pay_type === 'hourly' ? 'Regular wages' : l.pay_type === 'salary' ? 'Salary' : 'Contract fee', l.basis || '', money(l.regular, c)],
        ...(Number(l.vacation_pay) ? [['Vacation pay', '', money(l.vacation_pay, c)]] : []), ...(Number(l.other_earnings) ? [['Other earnings', l.notes || '', money(l.other_earnings, c)]] : []),
        ['Gross pay', '', money(l.gross, c)]] },
      ...(emp ? [{ type: 'heading', text: 'Deductions' }, { type: 'table', head: ['Item', 'Amount'], body: [['CPP contributions', money(l.cpp, c)], ['EI premiums', money(l.ei, c)], ['Income tax', money(l.tax, c)], ...(Number(l.other_deductions) ? [['Other deductions', money(l.other_deductions, c)]] : []), ['Total deductions', money(Number(l.cpp) + Number(l.ei) + Number(l.tax) + Number(l.other_deductions), c)]] }] : []),
      { type: 'heading', text: 'Net pay' }, { type: 'kpis', items: [['Net pay', money(l.net, c), emp ? 'by direct deposit' : 'as set out in the contractor agreement']] },
      { type: 'text', text: emp ? 'Amounts follow the pay terms in your signed employment agreement. Keep this statement for your records.' : 'Amounts follow the fee in your signed independent contractor agreement. You are responsible for your own taxes.' }] });
}

const CSS = `<style>
.pr-t td{vertical-align:top}.pr-t td small{display:block;color:#667085;font-size:11.5px;max-width:260px;margin-top:2px}
.pr-in{width:92px;padding:6px 8px !important;font-size:13px !important;text-align:right}
.pr-net{color:#067647}
</style>`;
