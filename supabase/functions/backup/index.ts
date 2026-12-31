// Weekly backup of the practice data to OneDrive: one JSON file per table in "Practice Hub Backups/<date>".
// Run by the weekly job (shared x-alert-secret) or by the owner from the Practice Health page ("Back up now").
import { adminClient, callerProfile, corsHeaders, json } from "../_shared/common.ts";
import { driveConfig, ensureFolder, putFile } from "../_shared/drive.ts";

const TABLES = ["contacts", "companies", "cases", "agreements", "agreement_signers", "agreement_events", "pathway_assessments", "intake_submissions",
  "appointments", "tasks", "deadlines", "key_dates", "notes", "activities", "calls", "client_documents", "client_folders", "submission_letters", "case_checklists", "case_checklist_items", "case_checks", "ircc_programs",
  "invoices", "invoice_lines", "payments", "payment_applications", "trust_transactions", "expenses", "bills", "journal_entries", "journal_lines",
  "accounts", "reconciliations", "month_closes", "profiles", "org_settings"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  const admin = adminClient();
  const secret = Deno.env.get("IRCC_ALERT_SECRET");
  const byJob = !!secret && req.headers.get("x-alert-secret") === secret;
  if (!byJob) {
    const caller = await callerProfile(req, admin);
    if (!caller || caller.role !== "owner") return json(req, { error: "Only the owner can run a backup." }, 403);
  }
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "America/Edmonton" });
  let tables = 0, rows = 0, folderName = `Practice Hub Backups/${day}`;
  try {
    const cfg = await driveConfig(admin);
    const top = await ensureFolder(cfg.user, null, "Practice Hub Backups");
    const folder = await ensureFolder(cfg.user, top, day);
    const skipped: string[] = [];
    for (const t of TABLES) {
      const all: unknown[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await admin.from(t).select("*").range(from, from + 999);
        if (error) { skipped.push(t); break; }
        all.push(...(data ?? []));
        if (!data || data.length < 1000) break;
      }
      if (skipped.includes(t)) continue;
      await putFile(cfg.user, folder, `${t}.json`, JSON.stringify(all), "application/json");
      tables++; rows += all.length;
    }
    await putFile(cfg.user, folder, "README.txt", `Graceful Practice Hub backup, ${day}.\nOne JSON file per table (${tables} tables, ${rows} rows).${skipped.length ? `\nNot included (not found): ${skipped.join(", ")}` : ""}\nClient documents themselves are already in OneDrive (Graceful Clients); this backup holds the dashboard records.\n`, "text/plain");
    await admin.from("backup_runs").insert({ ok: true, folder: folderName, tables, rows });
    return json(req, { ok: true, folder: folderName, tables, rows });
  } catch (e) {
    const msg = String((e as Error)?.message ?? e).slice(0, 500);
    await admin.from("backup_runs").insert({ ok: false, folder: folderName, tables, rows, error: msg });
    return json(req, { error: msg }, 500);
  }
});
