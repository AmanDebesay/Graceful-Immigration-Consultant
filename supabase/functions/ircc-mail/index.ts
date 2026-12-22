// IRCC emails → client files. Reads new emails from IRCC (and emails carrying one of our file numbers) in the chosen
// company mailboxes (Business settings; by default the owner's own mailbox) and lists each in `ircc_mail`.
// An email is linked to a client only on an exact number found in it:
//   our client file number (GIC-2026-0012), our case number (GI-2026-0003), an IRCC application / file number or a UCI
//   recorded on a case or on the client's file.
// Linked: the email (.eml, opens in Outlook) and its attachments are saved in the client's "04 Correspondence" folder
// and a task asks someone to log it (scope question and response deadline). Not linked: it waits under
// "Needs a client" with the clients whose names appear in it as suggestions; a person chooses. No AI reads these emails.
// Called every 15 minutes by cron (x-alert-secret) and by staff: { action: "scan" | "link" | "unlink", id?, contact_id?, case_id? }.
import { adminClient, callerProfile, corsHeaders, hasPerm, isCompanyEmail, json, notifyStaff } from "../_shared/common.ts";
import { graph, graphConfigured } from "../_shared/m365.ts";
import { cleanName, clientFolder, deleteItem, driveConfig, putFile } from "../_shared/drive.ts";

const htmlToText = (h: string) => h.replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<script[\s\S]*?<\/script>/gi, "")
  .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|tr|li|h\d|td)>/gi, "\n").replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&quot;/g, '"')
  .replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
// Government of Canada immigration senders
const isIrcc = (from: string) => /@([a-z0-9-]+\.)*(cic\.gc\.ca|ircc\.gc\.ca|ircc-ircc\.gc\.ca|cbsa-asfc\.gc\.ca|irb-cisr\.gc\.ca|canada\.ca)$/i.test(from);
const FILE_NO = /\bGIC-\d{4}-\d{4,}\b/gi, CASE_NO = /\bGI-\d{4}-\d{4,}\b/gi;
const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
const digits = (s: string) => s.replace(/\D/g, "");
const words = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);
  const admin = adminClient();
  const secret = Deno.env.get("IRCC_ALERT_SECRET");
  const byCron = !!secret && req.headers.get("x-alert-secret") === secret;
  let caller: any = null;
  if (!byCron) {
    caller = await callerProfile(req, admin);
    if (!caller || !(await hasPerm(admin, caller.role, "crm.edit"))) return json(req, { error: "Not allowed" }, 403);
  }
  if (!graphConfigured()) return json(req, { error: "Microsoft 365 isn't connected yet." }, 503);
  const body = await req.json().catch(() => ({}));
  const action = byCron ? "scan" : String(body.action ?? "scan");

  try {
    if (action === "link") {
      const { data: m } = await admin.from("ircc_mail").select("*").eq("id", String(body.id ?? "")).maybeSingle();
      if (!m) return json(req, { error: "This email was not found." }, 404);
      if (m.contact_id) return json(req, { error: "This email is already linked to a client. Unlink it first." }, 400);
      const { data: c } = await admin.from("contacts").select("id").eq("id", String(body.contact_id ?? "")).maybeSingle();
      if (!c) return json(req, { error: "Choose a client." }, 400);
      const caseId = body.case_id ? String(body.case_id) : null;
      await admin.from("ircc_mail").update({ contact_id: c.id, case_id: caseId, matched_by: "manual", matched_value: null, status: "linked", linked_by: caller.id, linked_at: new Date().toISOString() }).eq("id", m.id);
      const r = await fileIt(admin, { ...m, contact_id: c.id, case_id: caseId }, caller.id);
      await admin.from("audit_log").insert({ actor_id: caller.id, action: "ircc_mail_linked", entity: "contact", entity_id: c.id, details: { subject: m.subject, saved: r.saved.length } });
      return json(req, { ok: true, saved: r.saved.length });
    }
    if (action === "unlink") {
      const { data: m } = await admin.from("ircc_mail").select("*").eq("id", String(body.id ?? "")).maybeSingle();
      if (!m) return json(req, { error: "This email was not found." }, 404);
      if (m.status === "logged") return json(req, { error: "This email is already logged in the client's correspondence. Delete that entry first." }, 400);
      // Take the copies back out of that client's folder: a wrong match must not leave another person's letter there
      const cfg = await driveConfig(admin);
      for (const s of (m.saved ?? []) as any[]) {
        if (s.id) await deleteItem(cfg.user, s.id).catch(() => null);
        await admin.from("client_documents").delete().eq("drive_item_id", s.id);
      }
      if (m.task_id) await admin.from("tasks").delete().eq("id", m.task_id).eq("done", false);
      await admin.from("ircc_mail").update({ contact_id: null, case_id: null, matched_by: null, matched_value: null, status: "needs_client", saved: [], task_id: null, linked_by: null, linked_at: null }).eq("id", m.id);
      await admin.from("audit_log").insert({ actor_id: caller.id, action: "ircc_mail_unlinked", entity: "contact", entity_id: m.contact_id, details: { subject: m.subject } });
      return json(req, { ok: true });
    }
    if (action !== "scan") return json(req, { error: "Unknown action" }, 400);
    return json(req, await scan(admin));
  } catch (e) {
    return json(req, { error: String((e as Error).message ?? e).slice(0, 300) }, 500);
  }
});

async function mailboxes(admin: any): Promise<string[]> {
  const { data: integ } = await admin.from("integration_settings").select("ircc_mailboxes").eq("id", 1).single();
  let list: string[] = (integ?.ircc_mailboxes ?? []) as string[];
  if (!list.length) {
    const { data: owners } = await admin.from("profiles").select("email").eq("role", "owner").eq("active", true);
    list = ((owners ?? []) as any[]).map((o) => String(o.email ?? ""));
  }
  return [...new Set(list.map((b) => b.toLowerCase().trim()).filter(isCompanyEmail))];
}

async function scan(admin: any) {
  const boxes = await mailboxes(admin);
  const errors: Record<string, string> = {};
  let read = 0, linked = 0, waiting = 0;
  // What to match against: our numbers, and the IRCC numbers recorded on cases and client files
  const [{ data: contacts }, { data: cases }] = await Promise.all([
    admin.from("contacts").select("id, full_name, file_no, profile").limit(5000),
    admin.from("cases").select("id, contact_id, case_number, ircc_file_number, uci").limit(5000),
  ]);
  const appNos = new Map<string, { contact_id: string; case_id: string }>(), ucis = new Map<string, { contact_id: string; case_id: string | null }>();
  for (const k of (cases ?? []) as any[]) {
    const a = norm(String(k.ircc_file_number ?? "")); if (a.length >= 8) appNos.set(a, { contact_id: k.contact_id, case_id: k.id });
    const u = digits(String(k.uci ?? "")); if (u.length >= 8) ucis.set(u, { contact_id: k.contact_id, case_id: k.id });
  }
  for (const c of (contacts ?? []) as any[]) { const u = digits(String(c.profile?.uci ?? "")); if (u.length >= 8 && !ucis.has(u)) ucis.set(u, { contact_id: c.id, case_id: null }); }
  const named = ((contacts ?? []) as any[]).map((c) => ({ c, w: [...new Set(words(String(c.full_name ?? "")).split(" ").filter((x) => x.length >= 2))] })).filter((x) => x.w.length >= 2);

  function match(all: string) {
    // Exact numbers only
    let hit: { contact_id: string; case_id: string | null; by: string; value: string } | null = null;
    for (const f of all.match(FILE_NO) ?? []) { const c = (contacts ?? []).find((x: any) => x.file_no?.toUpperCase() === f.toUpperCase()); if (c) { hit = { contact_id: c.id, case_id: null, by: "file_no", value: c.file_no }; break; } }
    if (!hit) for (const f of all.match(CASE_NO) ?? []) { const k = (cases ?? []).find((x: any) => x.case_number?.toUpperCase() === f.toUpperCase()); if (k) { hit = { contact_id: k.contact_id, case_id: k.id, by: "case_no", value: k.case_number }; break; } }
    if (!hit) { const T = norm(all); for (const [a, v] of appNos) if (T.includes(a)) { hit = { ...v, by: "application_no", value: a }; break; } }
    if (!hit) for (const tok of all.match(/\b\d[\d\s-]{6,14}\d\b/g) ?? []) { const v = ucis.get(digits(tok)); if (v) { hit = { ...v, by: "uci", value: digits(tok) }; break; } }
    // Names alone only suggest: every part of the client's name (two or more) appears in the email, in any order
    // (IRCC writes "Family, Given Middle")
    const W = ` ${words(all)} `;
    const candidates = hit ? [] : named.filter((x) => x.w.every((p) => W.includes(` ${p} `)))
      .slice(0, 5).map(({ c }) => ({ id: c.id, full_name: c.full_name, file_no: c.file_no }));
    return { hit, candidates };
  }

  // Emails still waiting for a client: a number added to a case since then files them; name suggestions are refreshed
  const { data: waitingRows } = await admin.from("ircc_mail").select("*").eq("status", "needs_client").limit(500);
  for (const w of (waitingRows ?? []) as any[]) {
    const { hit, candidates } = match(`${w.subject ?? ""}\n${w.preview ?? ""}`);
    if (hit) {
      const { data: up } = await admin.from("ircc_mail").update({ contact_id: hit.contact_id, case_id: hit.case_id, matched_by: hit.by, matched_value: hit.value, candidates: [], status: "linked", linked_at: new Date().toISOString() })
        .eq("id", w.id).eq("status", "needs_client").is("contact_id", null).select().maybeSingle();
      if (up) { linked++; try { await fileIt(admin, up, null); } catch (e) { errors[w.mailbox] = `Saving to OneDrive: ${String((e as Error).message ?? e).slice(0, 160)}`; } }
    } else if (JSON.stringify(candidates) !== JSON.stringify(w.candidates ?? [])) await admin.from("ircc_mail").update({ candidates }).eq("id", w.id);
  }

  for (const box of boxes) {
    let list: any[] = [];
    try {
      const sel = "$select=id,subject,from,receivedDateTime,body,hasAttachments&$top=50";
      const failed: string[] = [];
      const found = await Promise.all(['"cic.gc.ca"', '"ircc"', '"GIC"'].map((q) => graph(`/users/${encodeURIComponent(box)}/messages?$search=${encodeURIComponent(q)}&${sel}`)
        .catch((e) => { failed.push(String((e as Error).message ?? e)); return { value: [] }; })));
      if (failed.length) errors[box] = failed[0].slice(0, 200);   // shown on the IRCC Emails page
      if (failed.length === 3) continue;
      const byId = new Map<string, any>(); for (const f of found) for (const m of (f?.value ?? [])) byId.set(m.id, m);
      list = [...byId.values()];
    } catch (e) { errors[box] = String((e as Error).message ?? e).slice(0, 200); continue; }
    const since = Date.now() - 45 * 86400_000;
    list = list.filter((m) => Date.parse(m.receivedDateTime) >= since);
    if (!list.length) continue;
    const { data: seen } = await admin.from("ircc_mail").select("message_id").in("message_id", list.map((m) => m.id));
    const done = new Set(((seen ?? []) as any[]).map((s) => s.message_id));
    for (const m of list) {
      if (done.has(m.id)) continue;
      const from = String(m.from?.emailAddress?.address ?? "").toLowerCase(), subject = String(m.subject ?? "");
      const raw = String(m.body?.content ?? ""), text = m.body?.contentType === "html" ? htmlToText(raw) : raw;
      const all = `${subject}\n${text}`;
      const tagged = (subject.match(FILE_NO) ?? []).length > 0;
      const ircc = isIrcc(from) && (!/canada\.ca$/i.test(from) || /immigration|IRCC|citizenship|IRCC/i.test(all));
      if (!ircc && !tagged) continue;           // only IRCC emails and emails carrying our file number
      if (isCompanyEmail(from)) continue;        // our own emails (sent items, staff) are never filed
      read++;
      const { hit, candidates } = match(all);
      const row = {
        message_id: m.id, mailbox: box, received_at: m.receivedDateTime, sender: from.slice(0, 200), sender_name: String(m.from?.emailAddress?.name ?? "").slice(0, 200),
        subject: subject.slice(0, 300), preview: text.replace(/\s+/g, " ").slice(0, 400), kind: ircc ? "ircc" : "file_no",
        contact_id: hit?.contact_id ?? null, case_id: hit?.case_id ?? null, matched_by: hit?.by ?? null, matched_value: hit?.value ?? null,
        candidates, status: hit ? "linked" : "needs_client", linked_at: hit ? new Date().toISOString() : null,
      };
      const { data: ins, error } = await admin.from("ircc_mail").insert(row).select().single();
      if (error) { if (!/duplicate/i.test(error.message)) errors[box] = error.message.slice(0, 200); continue; }
      if (hit) { linked++; try { await fileIt(admin, ins, null); } catch (e) { errors[box] = `Saving to OneDrive: ${String((e as Error).message ?? e).slice(0, 160)}`; } }
      else { waiting++; await notifyStaff(admin, "crm.edit", "task", ircc ? "IRCC email needs a client" : "Email with a file number needs a client", `"${subject.slice(0, 120)}" · choose the client in IRCC Emails`, "#/ircc-mail"); }
    }
  }
  await admin.from("integration_settings").update({ ircc_mail_checked_at: new Date().toISOString(), ircc_mail_errors: Object.keys(errors).length ? errors : null }).eq("id", 1);
  return { mailboxes: boxes.length, read, linked, waiting, errors };
}

/** Saves the email (.eml) and its attachments in the client's "04 Correspondence" folder and creates the task to log it. */
async function fileIt(admin: any, m: any, by: string | null) {
  const { data: c } = await admin.from("contacts").select("id, full_name, assigned_to").eq("id", m.contact_id).single();
  const f = await clientFolder(admin, m.contact_id, "correspondence");
  const day = String(m.received_at).slice(0, 10), who = m.kind === "ircc" ? "IRCC" : "Email";
  const base = cleanName(`${day} ${who} - ${m.subject || "no subject"}`).slice(0, 100);
  const saved: any[] = [];
  const keep = async (name: string, bytes: Uint8Array, type: string, docType: string) => {
    const item = await putFile(f.user, f.folderId, name, bytes, type);
    if (!item?.id) return;
    saved.push({ id: item.id, name: item.name, web_url: item.webUrl });
    await admin.from("client_documents").insert({ contact_id: m.contact_id, case_id: m.case_id, category: "correspondence", doc_type: docType, name: item.name,
      drive_item_id: item.id, web_url: item.webUrl, size: item.size, mime: type, uploaded_by: by });
  };
  const mime = await fetchRaw(m.mailbox, `/messages/${encodeURIComponent(m.message_id)}/$value`);
  if (mime) await keep(`${base}.eml`, mime, "message/rfc822", m.kind === "ircc" ? "IRCC email" : "Email");
  const att = await graph(`/users/${encodeURIComponent(m.mailbox)}/messages/${encodeURIComponent(m.message_id)}/attachments?$top=20`).catch(() => ({ value: [] }));
  for (const a of (att?.value ?? []) as any[]) {
    if (a["@odata.type"] !== "#microsoft.graph.fileAttachment" || a.isInline || !a.contentBytes || a.size > 25 * 1024 * 1024) continue;
    const bytes = Uint8Array.from(atob(a.contentBytes), (ch) => ch.charCodeAt(0));
    await keep(cleanName(`${day} ${who} - ${a.name}`).slice(0, 120), bytes, a.contentType || "application/octet-stream", m.kind === "ircc" ? "IRCC letter" : "Email attachment");
  }
  const title = m.kind === "ircc" ? `IRCC wrote about ${c?.full_name ?? "a client"}: log it` : `Email about ${c?.full_name ?? "a client"}: log it`;
  const { data: task } = await admin.from("tasks").insert({ title: title.slice(0, 200), contact_id: m.contact_id, due_date: new Date().toLocaleDateString("en-CA", { timeZone: "America/Edmonton" }),
    priority: m.kind === "ircc" ? "high" : "normal", assigned_to: c?.assigned_to ?? by,
    details: `"${String(m.subject ?? "").slice(0, 200)}" (${day}). The email and its attachments are in the client's 04 Correspondence folder. Open IRCC Emails and click "Log it" to record it in Correspondence (scope question and any response deadline).` })
    .select("id").single();
  await admin.from("ircc_mail").update({ saved, task_id: task?.id ?? null }).eq("id", m.id);
  if (m.kind === "ircc") await notifyStaff(admin, "crm.edit", "task", `IRCC email filed for ${c?.full_name ?? "a client"}`, `"${String(m.subject ?? "").slice(0, 120)}" · log it in Correspondence`, "#/ircc-mail");
  return { saved };
}

async function fetchRaw(box: string, path: string): Promise<Uint8Array | null> {
  const { graphToken } = await import("../_shared/m365.ts");
  const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(box)}${path}`, { headers: { Authorization: `Bearer ${await graphToken()}` } });
  if (!r.ok) return null;
  const b = new Uint8Array(await r.arrayBuffer());
  return b.length && b.length < 30 * 1024 * 1024 ? b : null;
}
