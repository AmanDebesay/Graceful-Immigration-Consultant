// Client questionnaire by secure link (no account needed). Only a hash of the link's secret is stored.
// Public (by link):  get { token } | save { token, answers, reply } | submit { token, answers, reply }
//                    upload_session { token, req, file_name, size } -> OneDrive upload URL | register { token, req, item_id }
// Staff (crm.edit, signed in with two-step verification):
//   create { contact_id, case_id?, sections[], docs?[{ item_id?, label }], message?, message_tr?, email?, send }
//   -> a new link (30 days) for the client, emailed to them when `send` is true; the link is also returned once.
// Uploaded files go to the case client's OneDrive folder and documents list (marked "from client"); the checklist item
// gets a note so staff check the document. A translation is pasted by staff; nothing here is sent to an AI.
import { adminClient, callerProfile, corsHeaders, escapeHtml, hasPerm, json, notifyStaff, rateLimit, sendEmail, sha256 } from "../_shared/common.ts";
import { cleanName, clientFolder, getItem, uploadSession } from "../_shared/drive.ts";

const SITE = "https://gracefulimmigration.ca";
// Keep in step with public/js/qfields.js (the questions themselves live there).
const TITLES: Record<string, string> = { personal: "About you", passport: "Passport", contact: "Contact & address", status: "Status & past applications",
  education: "Education", work: "Work & activities", travel: "Travel history", family: "Family members", app_details: "Your application details", languages: "Languages",
  residences: "Countries you have lived in", addresses: "Address history", edu_summary: "Years of school", previous_relationships: "Previous marriages and relationships",
  relatives_canada: "Relatives in Canada", organizations: "Organizations and groups", government: "Government positions", military: "Military, police and national service",
  sponsor_status: "Your status as the sponsor", eligibility: "Sponsor eligibility questions", past_sponsorships: "People you sponsored before",
  relationship: "Your relationship", rel_visits: "Times you spent together", refugee: "Your refugee story and situation", g5_sponsor: "Group of Five member questions", child_info: "About the child you are sponsoring",
  visit: "Your visit to Canada", host_info: "About you as the host", household: "People counted in your family size", study: "Your study plan", job: "Your job in Canada",
  background: "Background questions" };
const SECTIONS = Object.keys(TITLES);
const MAX_ANSWERS = 200_000;
const MAX_FILE = 50 * 1024 * 1024;
const BLOCKED = /\.(exe|bat|cmd|com|msi|scr|ps1|vbs|js|jar|sh|dll|html?|svg)$/i;

/** Keeps only the sections asked for, as plain strings / lists of plain-string rows. */
function clean(answers: unknown, sections: string[]) {
  const out: Record<string, unknown> = {};
  if (!answers || typeof answers !== "object") return out;
  for (const s of sections) {
    const v = (answers as Record<string, unknown>)[s];
    if (Array.isArray(v)) out[s] = v.slice(0, 40).map((row) => Object.fromEntries(Object.entries(row && typeof row === "object" ? row : {}).slice(0, 20).map(([k, x]) => [String(k).slice(0, 40), String(x ?? "").slice(0, 600)])));
    else if (v && typeof v === "object") out[s] = Object.fromEntries(Object.entries(v).slice(0, 40).map(([k, x]) => [String(k).slice(0, 40), String(x ?? "").slice(0, 3000)]));
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);
  let body: Record<string, any>;
  try { body = await req.json(); } catch { return json(req, { error: "Invalid request" }, 400); }
  const admin = adminClient();

  try {
    // ── Staff: make a link ──
    if (body.action === "create") {
      const staff = await callerProfile(req, admin);
      if (!staff || staff.role === "client" || !(await hasPerm(admin, staff.role, "crm.edit"))) return json(req, { error: "Only staff can send a questionnaire." }, 403);
      const { data: c } = await admin.from("contacts").select("id, full_name, email, file_of").eq("id", String(body.contact_id ?? "")).maybeSingle();
      if (!c) return json(req, { error: "Client not found." }, 404);
      const sections = (Array.isArray(body.sections) ? body.sections : []).map(String).filter((s: string) => SECTIONS.includes(s));
      // The case must belong to this person's file (their own, or the file they are joined to as sponsor/family).
      let caseId: string | null = null;
      if (body.case_id) {
        const { data: cs } = await admin.from("cases").select("id, contact_id").eq("id", String(body.case_id)).maybeSingle();
        if (!cs || (cs.contact_id !== c.id && cs.contact_id !== c.file_of)) return json(req, { error: "That case is not part of this client's file." }, 400);
        caseId = cs.id;
      }
      let docs = (Array.isArray(body.docs) ? body.docs : []).slice(0, 30).map((d: any) => ({ item_id: d?.item_id ? String(d.item_id) : null, label: String(d?.label ?? "").trim().slice(0, 200) })).filter((d: any) => d.label);
      const itemIds = docs.map((d: any) => d.item_id).filter(Boolean);
      if (itemIds.length) {
        const { data: items } = caseId ? await admin.from("case_checklist_items").select("id, case_checklists!inner(case_id)").in("id", itemIds).eq("case_checklists.case_id", caseId) : { data: [] };
        const ok = new Set((items ?? []).map((i: any) => i.id));
        docs = docs.map((d: any) => (d.item_id && !ok.has(d.item_id) ? { ...d, item_id: null } : d));
      }
      const message = String(body.message ?? "").trim().slice(0, 4000) || null, message_tr = String(body.message_tr ?? "").trim().slice(0, 8000) || null;
      if (!sections.length && !docs.length && !message) return json(req, { error: "Choose at least one section, document or message." }, 400);
      const to = String(body.email ?? c.email ?? "").trim().toLowerCase();
      if (body.send && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) return json(req, { error: "Add a valid email address for the client." }, 400);
      const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
      // Earlier unfinished links for this client stop working, so only the newest one is live.
      await admin.from("client_questionnaires").update({ status: "cancelled" }).eq("contact_id", c.id).in("status", ["sent", "in_progress"]);
      const { data: row, error } = await admin.from("client_questionnaires").insert({ contact_id: c.id, case_id: caseId, token_hash: await sha256(token),
        sections, docs, message, message_tr, sent_to: body.send ? to : null, sent_by: staff.id }).select("id, expires_at").single();
      if (error) throw new Error(error.message);
      const link = `${SITE}/public/questionnaire.html?t=${token}`;
      const what = [sections.length ? `<p><b>Questions:</b> ${sections.map((s: string) => escapeHtml(TITLES[s])).join(" · ")}</p>` : "",
        docs.length ? `<p><b>Documents to upload:</b> ${docs.map((d: any) => escapeHtml(d.label)).join(" · ")}</p>` : "",
        message ? "<p><b>There is a message for you from our office.</b></p>" : ""].join("");
      if (body.send) {
        const first = escapeHtml(String(c.full_name || "").split(" ")[0] || "there");
        const ok = await sendEmail(to, "Please complete your information for your immigration file", `<div style="font-family:Arial,sans-serif;max-width:600px;color:#1C2333;font-size:15px;line-height:1.6">
          <p>Hello ${first},</p><p>To prepare your application, please open your private page below. You can save and come back later using the same link.</p>
          ${what}
          <p style="margin:24px 0"><a href="${link}" style="background:#C9962B;color:#1B1405;padding:14px 26px;border-radius:10px;font-weight:bold;text-decoration:none;display:inline-block">Open my page</a></p>
          <p style="font-size:13px;color:#667085">This private link works for 30 days. Please do not share it. Your answers and files are sent securely to Graceful Immigration Consultant Inc.</p>
          <p>Questions? Reply to this email or call (403) 915-4230.</p></div>`);
        if (!ok) return json(req, { ok: true, link, emailed: false, warning: "The link was made but the email could not be sent. Copy the link and send it yourself." });
      }
      const parts = [sections.length ? sections.map((s: string) => TITLES[s]).join(", ") : "", docs.length ? `${docs.length} document${docs.length === 1 ? "" : "s"}` : "", message ? "a message" : ""].filter(Boolean).join("; ");
      await admin.from("activities").insert({ type: "note", contact_id: c.id, author_id: staff.id, body: `Questionnaire ${body.send ? `emailed to ${to}` : "link made"}: ${parts}.` });
      return json(req, { ok: true, id: row.id, link, emailed: !!body.send, expires_at: row.expires_at });
    }

    // ── Client, by link ──
    if (!["get", "save", "submit", "upload_session", "register"].includes(body.action)) return json(req, { error: "Unknown action" }, 400);
    const limit = body.action === "get" ? 60 : body.action === "upload_session" || body.action === "register" ? 80 : 40;
    if (!(await rateLimit(req, admin, `q-${body.action}`, limit, 10)).allowed) return json(req, { error: "Too many requests. Please wait a few minutes." }, 429);
    const token = String(body.token ?? "");
    if (!/^[a-f0-9]{64}$/.test(token)) return json(req, { error: "This link is not valid. Please use the link in your email." }, 404);
    const { data: q } = await admin.from("client_questionnaires").select("id, contact_id, case_id, sections, answers, status, expires_at, docs, files, message, message_tr, reply, contacts(full_name, file_of), cases(contact_id)").eq("token_hash", await sha256(token)).maybeSingle();
    if (!q || q.status === "cancelled") return json(req, { error: "This link is no longer active. Please ask our office for a new one." }, 404);
    if (Date.parse(q.expires_at) < Date.now()) return json(req, { error: "This link has expired. Please ask our office for a new one." }, 410);
    const done = ["submitted", "applied"].includes(q.status);
    const docs: any[] = Array.isArray(q.docs) ? q.docs : [], files: any[] = Array.isArray(q.files) ? q.files : [];

    if (body.action === "get") {
      if (!done && q.status === "sent") await admin.from("client_questionnaires").update({ opened_at: new Date().toISOString() }).eq("id", q.id);
      return json(req, { sections: q.sections, answers: q.answers, submitted: done, first: String((q as any).contacts?.full_name || "").split(" ")[0] || "",
        message: q.message, message_tr: q.message_tr, reply: q.reply || "", docs: docs.map((d) => d.label), files: files.map((f) => ({ req: f.req, name: f.name })) });
    }
    if (done) return json(req, { error: "This was already sent to our office. Thank you! If something changed, please tell us by email or phone." }, 409);

    if (body.action === "upload_session" || body.action === "register") {
      const r = Number(body.req);
      if (!Number.isInteger(r) || r < 0 || r >= docs.length) return json(req, { error: "Choose which document this is." }, 400);
      if (files.length >= 60) return json(req, { error: "That is a lot of files. Please call our office." }, 400);
      // Files belong in the case's main client folder (the applicant), so the whole application is in one place.
      const owner = (q as any).cases?.contact_id || (q as any).contacts?.file_of || q.contact_id;
      const f = await clientFolder(admin, owner, "documents");
      if (body.action === "upload_session") {
        const name = cleanName(String(body.file_name ?? "").slice(0, 200)), size = Number(body.size ?? 0);
        if (!name || BLOCKED.test(name)) return json(req, { error: "This type of file can't be uploaded. Please send a PDF, photo or Office document." }, 400);
        if (!(size > 0) || size > MAX_FILE) return json(req, { error: "Files must be smaller than 50 MB." }, 400);
        const ses = await uploadSession(f.user, f.folderId, `From client - ${name}`);
        return json(req, { upload_url: ses.uploadUrl });
      }
      const item = await getItem(f.user, String(body.item_id ?? "").slice(0, 200));
      if (!item || item.parentReference?.id !== f.folderId) return json(req, { error: "The upload didn't finish. Please try again." }, 400);
      if (files.some((x) => x.drive_item_id === item.id)) return json(req, { ok: true, name: item.name });
      const d = docs[r], who = (q as any).contacts?.full_name || "The client";
      const { data: doc, error } = await admin.from("client_documents").insert({ contact_id: owner, case_id: q.case_id, checklist_item_id: d.item_id || null, category: "documents",
        doc_type: String(d.label).slice(0, 120), name: item.name, drive_item_id: item.id, web_url: item.webUrl, size: item.size, mime: item.file?.mimeType ?? null, from_client: true }).select("id").single();
      if (error) throw new Error(error.message);
      await admin.from("client_questionnaires").update({ files: [...files, { req: r, name: item.name, doc_id: doc.id, drive_item_id: item.id, at: new Date().toISOString() }] }).eq("id", q.id);
      if (d.item_id) {
        const { data: it } = await admin.from("case_checklist_items").select("note").eq("id", d.item_id).maybeSingle();
        const line = `Client sent ${item.name} (${new Date().toLocaleDateString("en-CA", { timeZone: "America/Edmonton" })}). Check it, then tick.`;
        await admin.from("case_checklist_items").update({ note: [it?.note, line].filter(Boolean).join("\n").slice(-2000) }).eq("id", d.item_id);
      }
      await admin.from("activities").insert({ type: "note", direction: "inbound", subject: "Document uploaded by link", contact_id: owner, body: `${who}: ${item.name} (for: ${d.label})` });
      return json(req, { ok: true, name: item.name });
    }

    const answers = clean(body.answers, q.sections);
    if (JSON.stringify(answers).length > MAX_ANSWERS) return json(req, { error: "That is too much text. Please shorten your answers." }, 400);
    const reply = String(body.reply ?? "").trim().slice(0, 5000) || null;
    const submit = body.action === "submit";
    await admin.from("client_questionnaires").update({ answers, reply, status: submit ? "submitted" : "in_progress", ...(submit ? { submitted_at: new Date().toISOString() } : {}) }).eq("id", q.id);
    if (submit) {
      const name = (q as any).contacts?.full_name || "A client";
      await notifyStaff(admin, "crm.view", "task", `Questionnaire received: ${name}`, `Review the answers${files.length ? `, ${files.length} file${files.length === 1 ? "" : "s"}` : ""}${reply ? " and their reply" : ""}, then apply them to the client file.`, `#/contacts/${q.contact_id}?tab=known`);
    }
    return json(req, { ok: true, submitted: submit });
  } catch (e) {
    console.error("questionnaire", (e as Error).message);
    return json(req, { error: "Something went wrong. Please try again." }, 500);
  }
});
