// "Money in by day" on the Command centre: every dollar received, each day since the first one, split by the account it
// reached: Operating (business income: invoices paid, fees with no invoice) and Client trust (money held for clients).
// Counted once: payments taken from a client's trust funds are a move, not new money, so they are left out; a receipt
// moved between accounts counts only where it ended up; voided payments are left out. Needs finance.view.
import { db, esc, today } from './core.js';

const OP = '#0A1F44', TR = '#C9962F';
const money = (n) => '$' + Number(n || 0).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money0 = (n) => '$' + Math.round(Number(n || 0)).toLocaleString('en-CA');
const addDay = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const fmtDay = (iso, o = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) => new Date(iso + 'T12:00:00').toLocaleDateString('en-CA', o);

const CSS = `<style id="mcCss">
.mc-top{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap}
.mc-seg{display:inline-flex;border:1px solid #E4D7BC;border-radius:10px;overflow:hidden}.mc-seg button{border:0;background:#fff;padding:6px 12px;font-size:12.5px;font-weight:600;color:#475467;cursor:pointer}
.mc-seg button.on{background:#0A1F44;color:#fff}
.mc-stats{display:flex;gap:22px;flex-wrap:wrap}.mc-stats div{display:flex;flex-direction:column}.mc-stats b{font-size:20px;color:#0A1F44;font-variant-numeric:tabular-nums}.mc-stats span{font-size:12px;color:#667085}
.mc-leg{display:flex;gap:16px;font-size:12.5px;color:#475467;align-items:center;flex-wrap:wrap}.mc-leg i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;vertical-align:-1px}
.mc-svg{width:100%;height:auto;display:block;overflow:visible}.mc-svg text{font-size:11px;fill:#667085;font-family:inherit}
.mc-hit{fill:transparent;cursor:crosshair}.mc-hit:hover{fill:rgba(10,31,68,.06)}
.mc-tip{position:fixed;z-index:9999;pointer-events:none;background:#fff;border:1px solid #E4D7BC;border-radius:10px;box-shadow:0 8px 24px -10px rgba(10,31,68,.4);padding:8px 11px;font-size:12.5px;color:#1C2333;min-width:170px}
.mc-tip b{display:block;margin-bottom:4px}.mc-tip div{display:flex;justify-content:space-between;gap:14px}.mc-tip i{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:6px}
.mc-tbl{max-height:280px;overflow:auto}.mc-tbl td,.mc-tbl th{font-variant-numeric:tabular-nums}
.mc-foot{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:12px;color:#667085}.mc-foot button{border:0;background:none;color:#0A1F44;font-weight:600;cursor:pointer;padding:0;font-size:12px}
</style>`;

async function all(make) {
  const out = [];
  for (let i = 0; i < 100000; i += 1000) {
    const { data, error } = await make().range(i, i + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function moneyByDay(box) {
  if (!box) return;
  if (!document.getElementById('mcCss')) document.head.insertAdjacentHTML('beforeend', CSS);
  box.innerHTML = '<div class="h"><h2>Money in by day</h2></div><p style="color:#667085;font-size:13px">Adding up every payment…</p>';
  let pays, trust, refunds = [];
  try {
    [pays, trust] = await Promise.all([
      all(() => db.from('payments').select('payment_date, amount, method, voided, moved_to_trust').eq('voided', false).neq('method', 'trust').is('moved_to_trust', null).order('payment_date')),
      all(() => db.from('trust_transactions').select('txn_date, amount, moved_to_payment').eq('type', 'deposit').is('moved_to_payment', null).order('txn_date')),
    ]);
    // refunds paid back (operating refunds and trust refunds): shown as money out next to the totals
    const [rf, tr] = await Promise.all([db.from('refunds').select('refund_date, total').then((r) => r.data || [], () => []),
      db.from('trust_transactions').select('txn_date, amount').eq('type', 'refund').then((r) => r.data || [], () => [])]);
    refunds = [...rf.map((x) => ({ d: x.refund_date, a: Number(x.total) })), ...tr.map((x) => ({ d: x.txn_date, a: Number(x.amount) }))];
  } catch (e) { box.innerHTML = `<div class="h"><h2>Money in by day</h2></div><p class="dk-muted" style="font-size:13px">Could not load payments (${esc(e.message || e)}).</p>`; return; }

  const days = new Map();   // date -> { op, tr, n }
  const add = (d, k, amt) => { if (!d) return; const x = days.get(d) || { op: 0, tr: 0, n: 0 }; x[k] += Number(amt || 0); x.n++; days.set(d, x); };
  pays.forEach((p) => add(p.payment_date, 'op', p.amount));
  trust.forEach((t) => add(t.txn_date, 'tr', t.amount));
  if (!days.size) { box.innerHTML = '<div class="h"><h2>Money in by day</h2></div><p style="color:#667085;font-size:13px">No money received yet.</p>'; return; }
  const first = [...days.keys()].sort()[0], last = today();

  let range = 'all', table = false;
  const draw = () => {
    const from = range === 'all' ? first : [first, addDay(last, -(+range - 1))].sort().pop();
    const list = [];
    for (let d = from; d <= last; d = addDay(d, 1)) list.push({ d, ...(days.get(d) || { op: 0, tr: 0, n: 0 }) });
    const tot = (k) => list.reduce((s, x) => s + x[k], 0);
    const sumOp = tot('op'), sumTr = tot('tr'), withMoney = list.filter((x) => x.op + x.tr > 0);
    const out = refunds.filter((r) => r.d >= from && r.d <= last).reduce((s, r) => s + r.a, 0);
    const best = withMoney.reduce((b, x) => (x.op + x.tr > (b ? b.op + b.tr : 0) ? x : b), null);

    // chart geometry
    const W = Math.max(320, Math.round(box.clientWidth - 40) || 700), H = 220, L = 52, R = 8, T = 10, B = 26;
    const pw = W - L - R, ph = H - T - B, n = list.length, slot = pw / n, bw = Math.max(1, Math.min(22, slot - (slot > 4 ? 2 : 0)));
    const max = Math.max(1, ...list.map((x) => x.op + x.tr));
    const step = (() => { const raw = max / 4, p = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw); })();
    const top = Math.ceil(max / step) * step, y = (v) => T + ph - (v / top) * ph;
    let svg = '';
    for (let v = 0; v <= top + 0.001; v += step) svg += `<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="${v ? '#EEF0F3' : '#D0D5DD'}"/><text x="${L - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${money0(v)}</text>`;
    // x labels: the 1st of each month (or each week when the range is short)
    const lab = n <= 45 ? (x, i) => i === 0 || new Date(x.d + 'T12:00:00').getDay() === 1 : (x, i) => i === 0 || x.d.endsWith('-01');
    let lastX = -99;
    list.forEach((x, i) => {
      const cx = L + slot * i + slot / 2;
      if (lab(x, i) && cx - lastX > 46) { svg += `<text x="${cx.toFixed(1)}" y="${H - 8}" text-anchor="middle">${esc(fmtDay(x.d, n <= 45 ? { month: 'short', day: 'numeric' } : (i === 0 || x.d.slice(5, 7) === '01') ? { month: 'short', year: 'numeric' } : { month: 'short' }))}</text>`; lastX = cx; }
      const x0 = (cx - bw / 2).toFixed(1), gap = bw >= 4 ? 1 : 0;
      if (x.op > 0) svg += `<rect x="${x0}" y="${y(x.op).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0.5, y(0) - y(x.op)).toFixed(1)}" fill="${OP}" rx="${bw >= 6 && !x.tr ? 2 : 0}"/>`;
      if (x.tr > 0) { const yb = y(x.op) - (x.op > 0 ? gap : 0); svg += `<rect x="${x0}" y="${(yb - (y(0) - y(x.tr))).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0.5, y(0) - y(x.tr)).toFixed(1)}" fill="${TR}" rx="${bw >= 6 ? 2 : 0}"/>`; }
      svg += `<rect class="mc-hit" data-i="${i}" x="${(L + slot * i).toFixed(1)}" y="${T}" width="${Math.max(slot, 1).toFixed(2)}" height="${ph}"/>`;
    });

    box.innerHTML = `<div class="mc-top"><div class="h" style="flex-direction:column;align-items:flex-start;gap:2px"><h2>Money in by day</h2>
        <span style="color:#667085;font-weight:500">Every payment received, by the account it went into. Moves from trust to an invoice are not counted again.</span></div>
        <div class="mc-seg" role="group" aria-label="Range">${[['30', '30 days'], ['90', '90 days'], ['365', '1 year'], ['all', 'Since we started']].map(([k, l]) => `<button type="button" data-r="${k}" class="${range === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <div class="mc-stats"><div><b>${money0(sumOp + sumTr)}</b><span>Total received</span></div><div><b style="color:${OP}">${money0(sumOp)}</b><span>Operating (business)</span></div>
        <div><b style="color:#8A6414">${money0(sumTr)}</b><span>Client trust</span></div>
        <div><b>${best ? money0(best.op + best.tr) : '—'}</b><span>Best day${best ? ' · ' + esc(fmtDay(best.d, { month: 'short', day: 'numeric', year: 'numeric' })) : ''}</span></div>
        <div><b>${withMoney.length} of ${n}</b><span>Days with money in</span></div>
        ${out > 0 ? `<div><b style="color:#B42318">−${money0(out)}</b><span>Refunded to clients · net ${money0(sumOp + sumTr - out)}</span></div>` : ''}</div>
      <div class="mc-leg"><span><i style="background:${OP}"></i>Operating account</span><span><i style="background:${TR}"></i>Client trust account</span></div>
      ${table ? `<div class="mc-tbl table-wrap"><table class="t"><thead><tr><th>Day</th><th style="text-align:right">Operating</th><th style="text-align:right">Client trust</th><th style="text-align:right">Total</th></tr></thead><tbody>
          ${withMoney.slice().reverse().map((x) => `<tr><td>${esc(fmtDay(x.d))}</td><td style="text-align:right">${money(x.op)}</td><td style="text-align:right">${money(x.tr)}</td><td style="text-align:right"><b>${money(x.op + x.tr)}</b></td></tr>`).join('')}</tbody></table></div>`
        : `<svg class="mc-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Money received each day from ${esc(fmtDay(from))} to today: ${money0(sumOp + sumTr)} in total">${svg}</svg>`}
      <div class="mc-foot"><span>From ${esc(fmtDay(from, { month: 'long', day: 'numeric', year: 'numeric' }))} to today · receipts by payment date</span><button type="button" id="mcTbl">${table ? 'Show the chart' : 'Show as a table'}</button></div>`;
    box.querySelectorAll('[data-r]').forEach((b) => (b.onclick = () => { range = b.dataset.r; draw(); }));
    box.querySelector('#mcTbl').onclick = () => { table = !table; draw(); };
    // hover: the day, each account and the total
    let tip = document.getElementById('mcTip');
    if (!tip) { tip = document.createElement('div'); tip.id = 'mcTip'; tip.className = 'mc-tip'; tip.hidden = true; document.body.appendChild(tip); }
    box.querySelectorAll('.mc-hit').forEach((h) => {
      h.onmousemove = (e) => {
        const x = list[+h.dataset.i];
        tip.innerHTML = `<b>${esc(fmtDay(x.d))}</b>${x.op + x.tr > 0 ? `<div><span><i style="background:${OP}"></i>Operating</span><span>${money(x.op)}</span></div><div><span><i style="background:${TR}"></i>Client trust</span><span>${money(x.tr)}</span></div>
          <div style="border-top:1px solid #EEF0F3;margin-top:4px;padding-top:4px"><span>Total · ${x.n} payment${x.n > 1 ? 's' : ''}</span><b style="margin:0">${money(x.op + x.tr)}</b></div>` : '<span style="color:#667085">No money in</span>'}`;
        tip.hidden = false;
        const r = tip.getBoundingClientRect();
        tip.style.left = Math.min(window.innerWidth - r.width - 8, e.clientX + 14) + 'px';
        tip.style.top = Math.max(8, e.clientY - r.height - 12) + 'px';
      };
      h.onmouseleave = () => { tip.hidden = true; };
    });
  };
  draw();
  let rt = null, lastW = box.clientWidth;   // redraw only when the width changes (not the height the chart itself sets)
  const ro = new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => { if (!box.isConnected) return ro.disconnect(); if (box.clientWidth !== lastW) { lastW = box.clientWidth; draw(); } }, 150); });
  ro.observe(box);
}
