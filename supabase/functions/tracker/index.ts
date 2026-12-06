// Excel tracker in OneDrive: "Practice Hub Reports/Graceful Tracker.xlsx", rebuilt from the dashboard every night (the
// shared job secret) and when the owner clicks "Update now" on the Reports page. Sheets: Summary, Files (one row per
// client file stage: applicant, why they came, status, billed, paid, trust, owing), Calls, Payments, Trust, Invoices.
// It is a copy for reading, filtering and audit: changes made in Excel are not copied back, and the next update replaces it.
import * as XLSX from "npm:xlsx@0.18.5";
import { adminClient, callerProfile, corsHeaders, json } from "../_shared/common.ts";
import { driveConfig, ensureFolder, putBytes } from "../_shared/drive.ts";

const FOLDER = "Practice Hub Reports", FILE = "Graceful Tracker.xlsx";
const TZ = "America/Edmonton";
const day = (d: any) => (d ? (String(d).length === 10 ? String(d) : new Date(d).toLocaleDateString("en-CA", { timeZone: TZ })) : "");
const asDate = (d: any) => { const x = day(d); return x ? new Date(x + "T12:00:00Z") : ""; };
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const txt = (v: any, n = 300) => (v == null ? "" : Array.isArray(v) ? v.join(", ") : typeof v === "object" ? JSON.stringify(v) : String(v)).replace(/\s+/g, " ").trim().slice(0, n);

async function all(admin: any, table: string, cols: string) {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.from(table).select(cols).range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

function sheet(rows: any[], headers: string[], widths: number[]) {
  const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [Object.fromEntries(headers.map((h) => [h, ""]))], { header: headers, cellDates: true, dateNF: "yyyy-mm-dd" });
  ws["!cols"] = widths.map((w) => ({ wch: w }));
  const ref = XLSX.utils.decode_range(ws["!ref"] ?? "A1");
  ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: ref.e.r, c: headers.length - 1 } }) };
  // money columns shown with two decimals
  for (let c = 0; c < headers.length; c++) {
    if (!/Billed|Paid|trust|Owing|Amount|Total|Balance/i.test(headers[c])) continue;
    for (let r = 1; r <= ref.e.r; r++) { const cell = ws[XLSX.utils.encode_cell({ r, c })]; if (cell && cell.t === "n") cell.z = "#,##0.00"; }
  }
  return ws;
}

async function build(admin: any) {
  const [contacts, stages, cases, calls, invoices, payments, trust, smoney, agreements, staff] = await Promise.all([
    all(admin, "contacts", "id, full_name, email, phone, stage, source, services, status_in_canada, citizenship, created_at, file_of, file_role, assigned_to"),
    all(admin, "file_stages", "id, contact_id, number, name, started_on, closed_on, abandoned_at, note"),
    all(admin, "cases", "id, contact_id, case_number, title, application_type, status, ircc_status, opened_on, submitted_on, decision_on, next_action, next_action_on"),
    all(admin, "calls", "id, occurred_at, direction, status, from_number, to_number, caller_name, contact_id, category, service_interest, language, source, campaign, notes, called_back_at, follow_up_on, handled_by, duration_sec"),
    all(admin, "invoices", "id, number, contact_id, issue_date, due_date, status, total, amount_paid, balance"),
    all(admin, "payments", "id, number, contact_id, payment_date, amount, method, received_from, reference, memo, voided"),
    all(admin, "trust_transactions", "id, number, contact_id, txn_date, type, amount, method, reference, memo"),
    all(admin, "stage_money", "kind, row_id, stage_no"),
    all(admin, "agreements", "id, number, type, status, contact_id, created_at"),
    all(admin, "profiles", "id, full_name, email"),
  ]);
  const C = new Map(contacts.map((c: any) => [c.id, c]));
  const who = (id: any) => { const p = staff.find((s: any) => s.id === id); return p ? (p.full_name || p.email) : ""; };
  const name = (id: any) => (C.get(id) as any)?.full_name ?? "";
  const main = (id: any) => { const c: any = C.get(id); return c?.file_of && C.get(c.file_of) ? c.file_of : id; };   // joined people count on the main file
  const smap = new Map(smoney.map((x: any) => [`${x.kind}:${x.row_id}`, x.stage_no]));
  const stagesOf = (cid: string) => stages.filter((s: any) => s.contact_id === cid).sort((a: any, b: any) => a.number - b.number);
  // the stage a money record belongs to: the one the RCIC chose, else the one its date falls in (same rule as the client page)
  const stageOf = (kind: string, row: any, d: any, cid: string) => {
    const set = smap.get(`${kind}:${row.id}`); if (set) return set;
    const st = stagesOf(cid), x = day(d);
    const hit = st.find((s: any) => (s.number === 1 || x >= s.started_on) && (!s.closed_on || x <= s.closed_on));
    return hit ? hit.number : (st[st.length - 1]?.number || 1);
  };
  const callsBy = new Map<string, any[]>();
  for (const k of calls) if (k.contact_id) { const m = main(k.contact_id); callsBy.set(m, [...(callsBy.get(m) ?? []), k]); }

  // Files: every client with a file (stages, money, agreements or cases); one row per stage
  const live = invoices.filter((i: any) => i.status !== "void" && i.status !== "draft");
  const has = new Set<string>([...stages, ...live, ...payments, ...trust, ...agreements, ...cases].map((x: any) => x.contact_id).filter(Boolean).map(main));
  const files: any[] = [];
  for (const cid of has) {
    const c: any = C.get(cid); if (!c) continue;
    const st = stagesOf(cid).length ? stagesOf(cid) : [{ number: 1, name: "", started_on: day(c.created_at), closed_on: null, abandoned_at: null }];
    const ids = new Set([cid, ...contacts.filter((x: any) => x.file_of === cid).map((x: any) => x.id)]);
    const others = contacts.filter((x: any) => x.file_of === cid).map((x: any) => `${x.full_name}${x.file_role ? ` (${x.file_role})` : ""}`).join(", ");
    const cl = (callsBy.get(cid) ?? []).sort((a, b) => String(a.occurred_at).localeCompare(String(b.occurred_at)));
    const why = txt(cl.find((k) => k.service_interest || k.category)?.service_interest || cl.find((k) => k.category)?.category || c.services, 200);
    const cs = cases.filter((k: any) => ids.has(k.contact_id));
    for (const s of st) {
      const iv = live.filter((i: any) => ids.has(i.contact_id) && stageOf("invoice", i, i.issue_date, cid) === s.number);
      const tr = trust.filter((t: any) => ids.has(t.contact_id) && stageOf("trust", t, t.txn_date, cid) === s.number);
      const ag = agreements.filter((a: any) => ids.has(a.contact_id) && a.status !== "void" && stageOf("agreement", a, a.created_at, cid) === s.number);
      const billed = r2(iv.reduce((a: number, i: any) => a + +i.total, 0)), paid = r2(iv.reduce((a: number, i: any) => a + +(i.amount_paid || 0), 0));
      const inTrust = r2(tr.reduce((a: number, t: any) => a + (t.type === "deposit" ? +t.amount : -t.amount), 0));
      files.push({
        "Client (applicant)": c.full_name, "Others on file": others, Email: c.email ?? "", Phone: c.phone ?? "",
        "First contact": asDate(cl[0]?.occurred_at || c.created_at), "How they found us": txt(c.source, 80), "Why they came": why,
        Stage: s.number, "Stage name": s.name ?? "", Status: s.abandoned_at ? "Abandoned" : s.closed_on ? "Closed" : "Open",
        Started: asDate(s.started_on), Closed: asDate(s.closed_on || s.abandoned_at),
        "Application(s)": cs.map((k: any) => [k.application_type || k.title, k.status].filter(Boolean).join(" · ")).join("; "),
        "IRCC status": cs.map((k: any) => k.ircc_status).filter(Boolean).join("; "),
        Agreements: ag.map((a: any) => `${a.number ?? ""} ${a.type ?? ""} (${a.status})`.trim()).join("; "),
        Billed: billed, Paid: paid, "In trust": inTrust, Owing: r2(billed - paid),
        "Next step": cs.map((k: any) => k.next_action ? `${k.next_action}${k.next_action_on ? ` (${k.next_action_on})` : ""}` : "").filter(Boolean).join("; "),
        "Client stage": c.stage ?? "", "Assigned to": who(c.assigned_to),
      });
    }
  }
  files.sort((a, b) => String(a["Client (applicant)"]).localeCompare(String(b["Client (applicant)"])) || a.Stage - b.Stage);

  const callRows = calls.sort((a: any, b: any) => String(b.occurred_at).localeCompare(String(a.occurred_at))).map((k: any) => ({
    Date: k.occurred_at ? new Date(k.occurred_at).toLocaleString("en-CA", { timeZone: TZ, dateStyle: "short", timeStyle: "short" }) : "",
    Direction: k.direction ?? "", Status: k.status ?? "", Caller: k.caller_name || name(k.contact_id), Number: k.direction === "outbound" ? k.to_number : k.from_number,
    Client: k.contact_id ? name(main(k.contact_id)) : "", "Why (category)": txt(k.category, 80), "Service interest": txt(k.service_interest, 120),
    Notes: txt(k.notes, 500), Language: k.language ?? "", Source: [k.source, k.campaign].filter(Boolean).join(" · "),
    "Minutes": k.duration_sec ? Math.round(k.duration_sec / 6) / 10 : "", "Handled by": who(k.handled_by), "Called back": asDate(k.called_back_at), "Follow up on": asDate(k.follow_up_on),
  }));
  const payRows = payments.sort((a: any, b: any) => String(b.payment_date).localeCompare(String(a.payment_date))).map((p: any) => ({
    Date: asDate(p.payment_date), Receipt: p.number ?? "", Client: name(main(p.contact_id)), Stage: p.contact_id ? stageOf("payment", p, p.payment_date, main(p.contact_id)) : "",
    Amount: r2(+p.amount), Method: p.method ?? "", "Paid by": p.received_from ?? "", Reference: p.reference ?? "", Memo: txt(p.memo, 200), Voided: p.voided ? "Yes" : "",
  }));
  const trRows = trust.sort((a: any, b: any) => String(b.txn_date).localeCompare(String(a.txn_date))).map((t: any) => ({
    Date: asDate(t.txn_date), Number: t.number ?? "", Client: name(main(t.contact_id)), Stage: t.contact_id ? stageOf("trust", t, t.txn_date, main(t.contact_id)) : "",
    Type: t.type ?? "", Amount: r2(t.type === "deposit" ? +t.amount : -t.amount), Method: t.method ?? "", Reference: t.reference ?? "", Memo: txt(t.memo, 200),
  }));
  const ivRows = invoices.sort((a: any, b: any) => String(b.issue_date).localeCompare(String(a.issue_date))).map((i: any) => ({
    Invoice: i.number ?? "", Client: name(main(i.contact_id)), Stage: i.contact_id ? stageOf("invoice", i, i.issue_date, main(i.contact_id)) : "",
    Issued: asDate(i.issue_date), Due: asDate(i.due_date), Status: i.status ?? "", Total: r2(+i.total), Paid: r2(+(i.amount_paid || 0)), Balance: r2(+(i.balance || 0)),
  }));

  const sum = (k: string) => r2(files.reduce((a, f) => a + (+f[k] || 0), 0));
  const month = day(new Date()).slice(0, 7);
  const summary = [
    ["Graceful Immigration Consultant Inc. · Practice tracker"], [`Updated ${new Date().toLocaleString("en-CA", { timeZone: TZ, dateStyle: "long", timeStyle: "short" })} (Lethbridge time). Rebuilt from the dashboard every night: changes made here are not kept.`], [],
    ["Client files", has.size], ["Stages open", files.filter((f) => f.Status === "Open").length], ["Stages closed", files.filter((f) => f.Status === "Closed").length], ["Stages abandoned", files.filter((f) => f.Status === "Abandoned").length], [],
    ["Billed (all files)", sum("Billed")], ["Paid", sum("Paid")], ["Owing", sum("Owing")], ["In trust", sum("In trust")], [],
    ["Calls this month", calls.filter((k: any) => day(k.occurred_at).startsWith(month)).length], ["Calls in total", calls.length],
    ["Payments this month", r2(payments.filter((p: any) => !p.voided && day(p.payment_date).startsWith(month)).reduce((a: number, p: any) => a + +p.amount, 0))], [],
    ["Sheets"], ["Files", "One row per client file stage: applicant, why they came, status, billed, paid, trust, owing, next step"],
    ["Calls", "Every call: who, why, notes, who handled it, follow-up"], ["Payments", "Every payment received, with the stage it belongs to"],
    ["Trust", "Trust deposits and withdrawals"], ["Invoices", "Every invoice with its balance"], [], ["Tip", "Use the filter arrows on each header row (e.g. Status = Open, or Owing > 0)."],
  ];
  const ws0 = XLSX.utils.aoa_to_sheet(summary); ws0["!cols"] = [{ wch: 26 }, { wch: 90 }];
  for (const r of [8, 9, 10, 11, 15]) { const cell = ws0[XLSX.utils.encode_cell({ r, c: 1 })]; if (cell) cell.z = "#,##0.00"; }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws0, "Summary");
  XLSX.utils.book_append_sheet(wb, sheet(files, ["Client (applicant)", "Others on file", "Email", "Phone", "First contact", "How they found us", "Why they came", "Stage", "Stage name", "Status", "Started", "Closed", "Application(s)", "IRCC status", "Agreements", "Billed", "Paid", "In trust", "Owing", "Next step", "Client stage", "Assigned to"],
    [24, 24, 26, 15, 12, 16, 26, 6, 24, 10, 12, 12, 30, 18, 30, 11, 11, 11, 11, 30, 12, 16]), "Files");
  XLSX.utils.book_append_sheet(wb, sheet(callRows, ["Date", "Direction", "Status", "Caller", "Number", "Client", "Why (category)", "Service interest", "Notes", "Language", "Source", "Minutes", "Handled by", "Called back", "Follow up on"],
    [16, 9, 10, 22, 15, 22, 18, 24, 50, 10, 16, 8, 16, 12, 12]), "Calls");
  XLSX.utils.book_append_sheet(wb, sheet(payRows, ["Date", "Receipt", "Client", "Stage", "Amount", "Method", "Paid by", "Reference", "Memo", "Voided"], [12, 12, 24, 6, 11, 12, 20, 16, 34, 7]), "Payments");
  XLSX.utils.book_append_sheet(wb, sheet(trRows, ["Date", "Number", "Client", "Stage", "Type", "Amount", "Method", "Reference", "Memo"], [12, 12, 24, 6, 12, 11, 12, 16, 34]), "Trust");
  XLSX.utils.book_append_sheet(wb, sheet(ivRows, ["Invoice", "Client", "Stage", "Issued", "Due", "Status", "Total", "Paid", "Balance"], [12, 24, 6, 12, 12, 10, 11, 11, 11]), "Invoices");
  const out = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return { bytes: new Uint8Array(out), counts: { files: has.size, rows: files.length, calls: calls.length, payments: payments.length } };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  const admin = adminClient();
  const secret = Deno.env.get("IRCC_ALERT_SECRET");
  const byJob = !!secret && req.headers.get("x-alert-secret") === secret;
  if (!byJob) {
    const caller = await callerProfile(req, admin);
    if (!caller || caller.role !== "owner") return json(req, { error: "Only the owner can update the Excel tracker." }, 403);
  }
  try {
    const { bytes, counts } = await build(admin);
    const cfg = await driveConfig(admin);
    const folder = await ensureFolder(cfg.user, null, FOLDER);
    let item: any;
    try { item = await putBytes(cfg.user, folder, FILE, bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"); }
    catch (e) {
      if (/locked|423/i.test(String((e as Error)?.message ?? e))) throw new Error("The tracker is open in Excel and couldn't be replaced. Close it and click Update now (it also updates every night).");
      throw e;
    }
    await admin.from("tracker_runs").insert({ ok: true, url: item?.webUrl ?? null, files: counts.files, rows: counts.rows });
    return json(req, { ok: true, url: item?.webUrl ?? null, ...counts });
  } catch (e) {
    const msg = String((e as Error)?.message ?? e).slice(0, 500);
    await admin.from("tracker_runs").insert({ ok: false, error: msg });
    return json(req, { error: msg }, 500);
  }
});
