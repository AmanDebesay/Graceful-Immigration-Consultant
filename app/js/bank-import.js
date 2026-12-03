// Bank files for reconciling: reads the CSV a bank gives you (TD EasyWeb "accountactivity.csv", RBC "csv" download, or any
// file with Date / Description / Debit / Credit / Amount / Balance columns) and matches each bank line to the books.

/** One CSV line → cells (handles quotes and commas inside quotes). */
function cells(line) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}
const amt = (s) => { const v = String(s || '').replace(/[$,\s]/g, '').replace(/^\((.*)\)$/, '-$1'); return v === '' || isNaN(+v) ? null : Math.round(+v * 100) / 100; };
/** 11/30/2026, 2026-11-30, 30 Nov 2026 → 2026-11-30 (North American banks write month/day). */
function isoDate(s) {
  const t = String(s || '').trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  const d = new Date(t); return isNaN(d) ? null : d.toLocaleDateString('en-CA');
}

/** → [{ date, desc, amount (+ money in, − money out), balance|null }] in the file's order. */
export function parseBankCsv(text) {
  const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return [];
  const head = cells(lines[0]).map((h) => h.toLowerCase());
  const rows = [];
  if (head.some((h) => /date/.test(h))) {
    const at = (re) => head.findIndex((h) => re.test(h));
    const di = at(/transaction date|^date|posted/), d1 = at(/description 1|^description|details|memo/), d2 = at(/description 2/);
    const ai = at(/^cad\$?|^amount/), de = at(/debit|withdraw|out/), cr = at(/credit|deposit|in$/), bi = at(/balance/);
    for (const l of lines.slice(1)) {
      const c = cells(l), date = isoDate(c[di]);
      if (!date) continue;
      const amount = ai >= 0 && amt(c[ai]) !== null ? amt(c[ai]) : (amt(c[cr]) || 0) - (amt(c[de]) || 0);
      rows.push({ date, desc: [c[d1], d2 >= 0 ? c[d2] : ''].filter(Boolean).join(' · '), amount, balance: bi >= 0 ? amt(c[bi]) : null });
    }
  } else {
    // TD EasyWeb: date, description, money out, money in, balance (no header)
    for (const l of lines) {
      const c = cells(l), date = isoDate(c[0]);
      if (!date) continue;
      rows.push({ date, desc: c[1] || '', amount: (amt(c[3]) || 0) - (amt(c[2]) || 0), balance: amt(c[4]) });
    }
  }
  return rows.filter((r) => r.amount !== 0);   // "OPEN ACCOUNT" and other $0 lines
}

/** The statement end: the last date in the file and, when the bank gives running balances, the balance after it. */
export function statementEnd(rows) {
  if (!rows.length) return { date: null, balance: null };
  const last = rows.reduce((m, r, i) => (r.date >= rows[m].date ? i : m), 0);
  return { date: rows[last].date, balance: rows[last].balance };
}

/** Pairs bank lines with open book lines → Map(bank index → [book line ids]): same amount, dates within 6 days, closest
 *  date first; then one bank line against 2 or 3 book lines that add up to it (one e-Transfer split between clients). */
export function matchLines(bank, book) {
  const used = new Set(), pairs = new Map();
  const dd = (a, b) => Math.abs((new Date(a + 'T12:00:00') - new Date(b + 'T12:00:00')) / 864e5);
  bank.forEach((b, i) => {
    let best = null;
    for (const l of book) {
      if (used.has(l.id) || Math.abs(l.v - b.amount) > 0.005) continue;
      const d = dd(l.date, b.date);
      if (d <= 6 && (!best || d < best.d)) best = { id: l.id, d };
    }
    if (best) { used.add(best.id); pairs.set(i, [best.id]); }
  });
  bank.forEach((b, i) => {
    if (pairs.has(i)) return;
    const near = book.filter((l) => !used.has(l.id) && Math.sign(l.v) === Math.sign(b.amount) && dd(l.date, b.date) <= 6).slice(0, 25);
    const sum = (xs) => Math.round(xs.reduce((s, l) => s + l.v, 0) * 100) / 100;
    let found = null;
    for (let x = 0; x < near.length && !found; x++) for (let y = x + 1; y < near.length && !found; y++) {
      if (Math.abs(sum([near[x], near[y]]) - b.amount) < 0.005) found = [near[x], near[y]];
      else for (let z = y + 1; z < near.length && !found; z++) if (Math.abs(sum([near[x], near[y], near[z]]) - b.amount) < 0.005) found = [near[x], near[y], near[z]];
    }
    if (found) { found.forEach((l) => used.add(l.id)); pairs.set(i, found.map((l) => l.id)); }
  });
  return pairs;
}
