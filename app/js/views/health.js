// Practice Health: the business at a glance (funnel, revenue, speed) and a CICC compliance score with a fix for each gap.
// The owner also sees the weekly OneDrive backup and can run one now.
import { db, state, can, esc, icon, fmtDate, timeAgo, toast, fail, callFn, rpc } from '../core.js';
import { money } from '../fin.js';

const CSS = `<style>
.hl-head{color:#fff;margin-bottom:14px;display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap}.hl-head h2{font-family:var(--serif);font-size:28px;margin:4px 0}.hl-head p{margin:0;color:#E9D8AE}.hl-head .grow{flex:1}
.hl-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(420px,1fr));gap:16px}.hl-wide{grid-column:1/-1}
.hl-card{background:#FFFEFB;border:1px solid #EBD39A;border-radius:18px;box-shadow:0 12px 28px rgba(0,0,0,.18);color:#1C2333;padding:16px 18px;animation:tdIn .35s ease both}
.hl-card h3{display:flex;gap:8px;align-items:center;margin:0 0 12px;font-family:var(--serif);font-size:17px;color:#0B2A5C}.hl-card h3 svg{width:18px;height:18px;color:#B8861F}
.fn{display:flex;flex-direction:column;gap:8px}.fn-r{display:grid;grid-template-columns:150px 1fr 70px;gap:10px;align-items:center;font-size:13px}
.fn-bar{height:26px;border-radius:8px;background:linear-gradient(90deg,#0B2A5C,#2F6FDE);color:#fff;font-weight:700;font-size:12px;display:flex;align-items:center;padding:0 8px;min-width:30px;transition:width .6s ease}
.fn-r small{color:#667085;text-align:right}
.rv{display:flex;align-items:flex-end;gap:6px;height:170px;padding-top:10px}.rv div{flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;height:100%;justify-content:flex-end}
.rv i{display:block;width:100%;border-radius:6px 6px 0 0;background:linear-gradient(180deg,#F7D47F,#D6A23A);min-height:2px;transition:height .6s ease}.rv small{font-size:10.5px;color:#667085}.rv b{font-size:10px;color:#344054}
.svc{display:flex;flex-direction:column;gap:6px}.svc-r{display:grid;grid-template-columns:1fr 90px;gap:8px;font-size:13px}.svc-r em{display:block;height:6px;border-radius:4px;background:#E2AE45;margin-top:3px}
.sp{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.sp div{background:#F6F2E8;border-radius:12px;padding:12px;text-align:center}.sp b{display:block;font-size:24px;color:#0B2A5C}.sp small{color:#667085;font-size:12px}
.cs-top{display:flex;gap:18px;align-items:center;margin-bottom:10px}.cs-ring{--p:0;width:110px;height:110px;border-radius:50%;background:conic-gradient(var(--c) calc(var(--p)*1%),#EEE6D4 0);display:grid;place-items:center;flex:none}
.cs-ring span{width:84px;height:84px;border-radius:50%;background:#FFFEFB;display:grid;place-items:center;font:800 26px var(--sans);color:#0B2A5C}
.cs-i{display:flex;gap:10px;align-items:center;padding:9px 0;border-top:1px solid #F2EBDD;font-size:13.5px}.cs-i .d{width:22px;height:22px;border-radius:50%;display:grid;place-items:center;color:#fff;flex:none;font-size:12px;font-weight:800}
.cs-i .m{flex:1}.cs-i small{display:block;color:#667085}
@media (max-width:640px){.hl-grid{grid-template-columns:1fr}.fn-r{grid-template-columns:110px 1fr 54px}}
</style>`;
const q = (on, p) => (on ? p.then((r) => r.data || []).catch(() => []) : Promise.resolve([]));
const RETAINERS = ['retainer', 'limited_scope', 'doc_review', 'monitoring'];

export async function render(el) {
  const owner = state.profile.role === 'owner', fin = can('finance.view'), crm = can('crm.view');
  if (!crm && !fin) { el.innerHTML = `<div class="card"><div class="empty">${icon('lock')}<div>Practice Health is for the RCIC and managers.</div></div></div>`; return; }
  let period = 90;
  el.innerHTML = `${CSS}<div class="hl-head"><div><span style="color:#F2C462;font-weight:800;letter-spacing:.1em;font-size:12px;text-transform:uppercase">${icon('bars')} Practice Health</span>
    <h2>How the practice is doing</h2><p>Leads to paying clients, revenue, speed, and how ready you are for a CICC review.</p></div><div class="grow"></div>
    <div class="seg" id="per"><button data-d="30">30 days</button><button data-d="90" class="on">90 days</button><button data-d="365">12 months</button></div></div><div class="hl-grid" id="g"><div class="loading"><div class="spin"></div>Working it out…</div></div>`;
  el.querySelector('#per').onclick = (e) => { const b = e.target.closest('[data-d]'); if (!b) return; period = +b.dataset.d; el.querySelectorAll('#per button').forEach((x) => x.classList.toggle('on', x === b)); draw(); };

  const since12 = new Date(Date.now() - 365 * 864e5).toISOString();
  const [calls, appts, agrs, contacts, cases, pays, invs, docs, closes, pas, ledger, backups] = await Promise.all([
    q(crm, db.from('calls').select('occurred_at, direction, from_number').eq('direction', 'inbound').gte('occurred_at', since12).limit(5000)),
    q(crm, db.from('appointments').select('starts_at, kind, contact_id').eq('kind', 'consultation').gte('starts_at', since12).limit(5000)),
    q(true, db.from('agreements').select('id, type, status, client_signed_at, copy_sent_at, drive_item_id, contact_id, created_at').neq('status', 'void').limit(5000)),
    q(crm, db.from('contacts').select('id, created_at, stage').limit(10000)),
    q(crm, db.from('cases').select('id, contact_id, status, created_at, application_type, title').limit(10000)),
    q(fin, db.from('payments').select('payment_date, amount, voided').eq('voided', false).gte('payment_date', since12.slice(0, 10)).limit(10000)),
    q(fin, db.from('invoices').select('total, balance, status, issue_date, cases(application_type, title)').neq('status', 'void').gte('issue_date', since12.slice(0, 10)).limit(10000)),
    q(crm, db.from('client_documents').select('contact_id, name, doc_type').or('name.ilike.%5476%,doc_type.ilike.%5476%,doc_type.ilike.%representative%').limit(10000)),
    q(fin, db.from('month_closes').select('month, signed_at')),
    q(can('pathway.view'), db.from('pathway_assessments').select('contact_id, status, finalized_at').eq('status', 'final')),
    fin ? rpc('trust_ledger').catch(() => []) : [],
    q(owner, db.from('backup_runs').select('*').order('ran_at', { ascending: false }).limit(1)),
  ]);
  const [errs, oldCases] = await Promise.all([q(owner, db.from('app_errors').select('at, page, message, user_id').gte('at', new Date(Date.now() - 7 * 864e5).toISOString()).order('at', { ascending: false }).limit(50)),
    q(owner, db.from('cases').select('id, case_number, title, status, updated_at, contacts(full_name)').in('status', ['approved', 'refused', 'withdrawn', 'closed']).order('updated_at').limit(2000))]);
  let keepYears = +(localStorage.getItem('gi_keep_years') || 7);
  if (!el.isConnected) return;
  draw();

  function draw() {
    const from = new Date(Date.now() - period * 864e5), fromD = from.toISOString().slice(0, 10), inP = (t) => t && new Date(t) >= from;
    const g = el.querySelector('#g'), out = [];
    // ── Funnel ──
    if (crm) {
      const people = new Set(calls.filter((c) => inP(c.occurred_at)).map((c) => String(c.from_number || '').replace(/\D/g, '').slice(-10) || Math.random()));
      const steps = [['New contacts', contacts.filter((c) => inP(c.created_at)).length], ['Callers (people)', people.size], ['Consultations booked', appts.filter((a) => inP(a.starts_at)).length],
        ['Consultation agreements', agrs.filter((a) => a.type === 'consultation' && a.status === 'signed' && inP(a.client_signed_at)).length],
        ['Retained (signed)', agrs.filter((a) => RETAINERS.includes(a.type) && a.status === 'signed' && inP(a.client_signed_at)).length], ['Cases opened', cases.filter((k) => inP(k.created_at)).length]];
      const max = Math.max(1, ...steps.map((s) => s[1]));
      out.push(`<section class="hl-card"><h3>${icon('trend')}Leads to clients · last ${period} days</h3><div class="fn">${steps.map(([l, n], i) => `<div class="fn-r"><span>${l}</span><div><div class="fn-bar" style="width:${Math.max(4, (n / max) * 100)}%">${n}</div></div>
        <small>${i && steps[i - 1][1] ? Math.round((n / steps[i - 1][1]) * 100) + '%' : ''}</small></div>`).join('')}</div><p class="dk-muted" style="font-size:12px;margin:10px 0 0">The % is compared with the step above. Callers come from the Call Log (Twilio lines and imported screenshots).</p></section>`);
    }
    // ── Revenue ──
    if (fin) {
      const months = [...Array(12)].map((_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 11 + i); return d.toISOString().slice(0, 7); });
      const byM = months.map((m) => pays.filter((p) => p.payment_date.startsWith(m)).reduce((s, p) => s + +p.amount, 0)), top = Math.max(1, ...byM);
      const total = pays.filter((p) => p.payment_date >= fromD).reduce((s, p) => s + +p.amount, 0);
      const svc = {}; invs.filter((i) => i.issue_date >= fromD).forEach((i) => { const k = i.cases?.application_type || i.cases?.title || 'Other / not linked to a case'; svc[k] = (svc[k] || 0) + (+i.total - +i.balance); });
      const sv = Object.entries(svc).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 7), svMax = Math.max(1, ...sv.map((x) => x[1]));
      out.push(`<section class="hl-card"><h3>${icon('coins')}Money received · ${money(total)} in ${period} days</h3><div class="rv">${months.map((m, i) => `<div title="${m}: ${money(byM[i])}"><b>${byM[i] ? Math.round(byM[i] / 100) / 10 + 'k' : ''}</b><i style="height:${(byM[i] / top) * 100}%"></i><small>${new Date(m + '-15').toLocaleDateString('en-CA', { month: 'short' })}</small></div>`).join('')}</div></section>`);
      out.push(`<section class="hl-card"><h3>${icon('layers')}Paid by service · last ${period} days</h3>${sv.length ? `<div class="svc">${sv.map(([k, v]) => `<div class="svc-r"><span>${esc(k)}<em style="width:${(v / svMax) * 100}%"></em></span><b style="text-align:right">${money(v)}</b></div>`).join('')}</div>` : '<p class="dk-muted">No paid invoices in this period.</p>'}</section>`);
    }
    // ── Speed ──
    if (crm) {
      const signedAt = (cid, types) => agrs.filter((a) => a.contact_id === cid && types.includes(a.type) && a.client_signed_at).map((a) => a.client_signed_at).sort()[0];
      const avg = (xs) => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : null), dd = (a, b) => (new Date(b) - new Date(a)) / 864e5;
      const c2a = avg(contacts.filter((c) => inP(c.created_at)).map((c) => { const s = signedAt(c.id, ['consultation']); return s ? dd(c.created_at, s) : null; }).filter((x) => x !== null && x >= 0));
      const a2r = avg(contacts.map((c) => { const a = signedAt(c.id, ['consultation']), r = signedAt(c.id, RETAINERS); return a && r && inP(r) ? dd(a, r) : null; }).filter((x) => x !== null && x >= 0));
      const open = cases.filter((k) => ['open', 'in_progress'].includes(k.status)), age = avg(open.map((k) => dd(k.created_at, new Date())));
      out.push(`<section class="hl-card"><h3>${icon('clock')}Speed</h3><div class="sp"><div><b>${c2a ?? '—'}</b><small>days from new contact to consultation agreement</small></div>
        <div><b>${a2r ?? '—'}</b><small>days from consultation to retainer</small></div><div><b>${age ?? '—'}</b><small>average days open cases have been in preparation (${open.length})</small></div></div></section>`);
    }
    // ── CICC compliance ──
    const checks = [];
    const signed = agrs.filter((a) => a.status === 'signed');
    if (signed.length) {
      const noCopy = signed.filter((a) => !a.copy_sent_at), noFile = signed.filter((a) => !a.drive_item_id);
      checks.push([1 - noCopy.length / signed.length, 'Clients have a copy of their signed agreement', noCopy.length ? `${noCopy.length} without a copy (Retainer Agreement Regulation 5.5)` : 'All copies given', noCopy[0] ? `#/agreements/${noCopy[0].id}` : '']);
      checks.push([1 - noFile.length / signed.length, 'Signed agreements kept in the client file', noFile.length ? `${noFile.length} not saved to OneDrive` : 'All filed', noFile[0] ? `#/agreements/${noFile[0].id}` : '']);
    }
    if (crm) {
      const retained = [...new Set(signed.filter((a) => RETAINERS.includes(a.type)).map((a) => a.contact_id))], has = new Set(docs.map((d) => d.contact_id)), miss = retained.filter((c) => !has.has(c));
      if (retained.length) checks.push([1 - miss.length / retained.length, 'Representative form (IMM 5476) on each retained file', miss.length ? `${miss.length} retained client${miss.length > 1 ? 's' : ''} without an IMM 5476 in their documents` : 'All on file', miss[0] ? `#/contacts/${miss[0]}` : '']);
    }
    if (pas.length) {
      const bad = pas.filter((p) => !agrs.some((a) => a.contact_id === p.contact_id && a.type === 'consultation' && a.client_signed_at && (!p.finalized_at || a.client_signed_at <= p.finalized_at)));
      checks.push([1 - bad.length / pas.length, 'Advice given only after a signed consultation agreement', bad.length ? `${bad.length} final assessment${bad.length > 1 ? 's' : ''} without an earlier signed consultation agreement` : 'All in order', bad[0] ? `#/contacts/${bad[0].contact_id}` : '']);
    }
    if (fin) {
      const months = [1, 2, 3].map((i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); return d.toISOString().slice(0, 8) + '01'; });
      const done = months.filter((m) => closes.some((c) => c.month === m && c.signed_at)).length;
      checks.push([done / 3, 'Client account reconciled every month', done === 3 ? 'Last 3 months signed off' : `${3 - done} of the last 3 months not signed off (within 90 days, Client Account Regulation 9.1)`, done === 3 ? '' : '#/trust']);
      const neg = (ledger || []).filter((r) => +r.balance < 0);
      checks.push([neg.length ? 0 : 1, 'No client trust balance below zero', neg.length ? `${neg.length} client${neg.length > 1 ? 's' : ''} below zero (s. 6.3)` : 'All balances zero or above', neg.length ? '#/trust' : '']);
    }
    if (checks.length) {
      const score = Math.round((checks.reduce((s, c) => s + c[0], 0) / checks.length) * 100), col = score >= 90 ? '#12B76A' : score >= 70 ? '#E2AE45' : '#D92D20';
      out.push(`<section class="hl-card hl-wide"><h3>${icon('shield')}CICC compliance</h3><div class="cs-top"><div class="cs-ring" style="--p:${score};--c:${col}"><span>${score}</span></div>
        <div><b style="font-size:16px;color:#0B2A5C">${score >= 90 ? 'Ready for a review' : score >= 70 ? 'A few things to tidy up' : 'Needs attention'}</b><p class="dk-muted" style="margin:4px 0 0">A quick self-check against the CICC Code, the Retainer Agreement Regulation and the Client Account Regulation. Click a line to fix it.</p></div></div>
        ${checks.map(([v, t, sub, href]) => `<div class="cs-i"><span class="d" style="background:${v >= 0.999 ? '#12B76A' : v >= 0.7 ? '#E2AE45' : '#D92D20'}">${v >= 0.999 ? '✓' : '!'}</span><div class="m"><b>${t}</b><small>${esc(sub)}</small></div>
          ${href ? `<a class="btn btn-sm btn-gold" href="${href}">Fix</a>` : ''}<b style="width:44px;text-align:right">${Math.round(v * 100)}%</b></div>`).join('')}</section>`);
    }
    // ── Backup (owner) ──
    if (owner) {
      const b = backups[0];
      out.push(`<section class="hl-card"><h3>${icon('folder')}Weekly backup to OneDrive</h3>
        <p style="margin:0 0 10px">${b ? `${b.ok ? '✓ Last backup' : '✗ Last backup failed'} ${timeAgo(b.ran_at)}${b.ok ? ` · ${b.tables} tables, ${b.rows.toLocaleString()} records · <small class="dk-muted">${esc(b.folder)}</small>` : `<br><small style="color:#B42318">${esc(b.error || '')}</small>`}` : 'No backup yet. It runs every Sunday at 3 a.m.'}</p>
        <button class="btn btn-sm btn-gold" id="bk">${icon('folder')} Back up now</button><p class="dk-muted" style="font-size:12px;margin:8px 0 0">One file per table in OneDrive → Practice Hub Backups → date. Client documents are already in OneDrive.</p></section>`);
    }
    if (owner) {
      const grouped = Object.values(errs.reduce((a, e) => { const k = e.message; (a[k] = a[k] || { ...e, n: 0 }).n++; return a; }, {}));
      out.push(`<section class="hl-card"><h3>${icon('alert')}Page errors this week</h3>${grouped.length ? grouped.slice(0, 8).map((e) => `<div class="cs-i"><span class="d" style="background:#D92D20">${e.n}</span><div class="m"><b>${esc(e.message.slice(0, 120))}</b><small>${esc(e.page || '')} · ${timeAgo(e.at)}</small></div></div>`).join('')
        + '<p class="dk-muted" style="font-size:12px;margin:8px 0 0">Send me a screenshot of this card and I can fix them.</p>' : `<p style="color:#067647;margin:0">${icon('check')} No errors recorded this week.</p>`}</section>`);
      const cut = new Date(); cut.setFullYear(cut.getFullYear() - keepYears);
      const due = oldCases.filter((k) => new Date(k.updated_at) < cut);
      out.push(`<section class="hl-card"><h3>${icon('folder')}Record keeping</h3><p style="margin:0 0 8px">Closed files kept longer than <select id="ky" class="input" style="display:inline-block;width:auto;padding:2px 6px">${[6, 7, 10].map((y) => `<option ${y === keepYears ? 'selected' : ''}>${y}</option>`).join('')}</select> years: <b>${due.length}</b></p>
        ${due.slice(0, 6).map((k) => `<div class="cs-i"><div class="m"><b>${esc(k.case_number)} · ${esc(k.contacts?.full_name || '')}</b><small>${esc(k.status)} · last change ${fmtDate(k.updated_at)}</small></div><a class="btn btn-sm" href="#/cases/${k.id}">Review</a></div>`).join('')}
        <p class="dk-muted" style="font-size:12px;margin:8px 0 0">Files past the retention period you follow can be reviewed for secure deletion. Check the period against the current CICC rules and your insurer before deleting anything.</p></section>`);
    }
    if (owner) out.unshift(`<section class="hl-card hl-wide"><h3>${icon('sparkle')}Ask about your practice</h3><div class="row" style="gap:8px"><input class="input" id="askq" placeholder="e.g. Which service brought in the most money this year? How many consultations turned into retainers?" style="flex:1"><button class="btn btn-gold" id="askb">Ask</button></div>
      <div id="aska" style="margin-top:10px"></div><p class="dk-muted" style="font-size:12px;margin:6px 0 0">Only totals are sent to the AI (no client names). Answers use the figures on this page for the last 12 months.</p></section>`);
    g.innerHTML = out.join('') || '<div class="card"><div class="empty">Nothing to show yet.</div></div>';
    const ask = async () => {
      const qn = g.querySelector('#askq').value.trim(); if (!qn) return;
      const box = g.querySelector('#aska'); box.innerHTML = '<div class="loading" style="min-height:40px"><div class="spin"></div></div>';
      const ym = (d) => String(d || '').slice(0, 7), count = (arr, f) => arr.reduce((a, x) => { const k = f(x); if (k) a[k] = (a[k] || 0) + 1; return a; }, {});
      const sum = (arr, f, v) => arr.reduce((a, x) => { const k = f(x); if (k) a[k] = Math.round(((a[k] || 0) + v(x)) * 100) / 100; return a; }, {});
      const data = { money_received_by_month: sum(pays, (p) => ym(p.payment_date), (p) => +p.amount), paid_by_service: sum(invs, (i) => i.cases?.application_type || i.cases?.title || 'Other', (i) => +i.total - +i.balance),
        invoiced_by_month: sum(invs, (i) => ym(i.issue_date), (i) => +i.total), outstanding_balance: invs.reduce((s, i) => s + +i.balance, 0),
        new_contacts_by_month: count(contacts, (c) => ym(c.created_at)), contacts_by_stage: count(contacts, (c) => c.stage), cases_by_status: count(cases, (k) => k.status), cases_by_type: count(cases, (k) => k.application_type || 'Not set'),
        cases_opened_by_month: count(cases, (k) => ym(k.created_at)), consultations_by_month: count(appts, (a) => ym(a.starts_at)), inbound_calls_by_month: count(calls, (c) => ym(c.occurred_at)),
        agreements_signed_by_month_and_type: count(agrs.filter((a) => a.client_signed_at), (a) => `${ym(a.client_signed_at)} ${a.type}`), trust_held_total: (ledger || []).reduce((s, r) => s + +r.balance, 0) };
      try { const r = await callFn('ai-intake', { mode: 'ask', question: qn, data }); const { md } = await import('./assistant.js'); box.innerHTML = `<div class="su-body">${md(r.answer)}</div>`; }
      catch (err) { box.innerHTML = ''; fail(err); }
    };
    g.querySelector('#askb')?.addEventListener('click', ask);
    g.querySelector('#askq')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') ask(); });
    g.querySelector('#ky')?.addEventListener('change', (e) => { keepYears = +e.target.value; try { localStorage.setItem('gi_keep_years', keepYears); } catch { /* storage off */ } draw(); });
    g.querySelector('#bk')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget; btn.disabled = true; btn.textContent = 'Backing up…';
      try { const r = await callFn('backup', {}); toast(`Backup saved: ${r.tables} tables, ${r.rows.toLocaleString()} records`); backups[0] = { ok: true, ran_at: new Date().toISOString(), ...r }; draw(); }
      catch (err) { fail(err); btn.disabled = false; btn.innerHTML = `${icon('folder')} Back up now`; }
    });
  }
}
