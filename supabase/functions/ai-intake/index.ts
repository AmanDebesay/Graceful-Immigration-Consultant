// AI Intake (owner only): reads a file (PDF, photo, text) or a pasted email with Claude and PROPOSES what to do in the
// dashboard: which client and case it is about, a note, tasks, IRCC deadlines, case or client details to update, and
// where to save the file. Nothing is changed here; the owner approves each action in the dashboard, which applies it
// with the normal permissions and checks. Only the owner's account is accepted (not other staff, by the owner's choice).
// Client content is sent to the AI provider (Anthropic) to do this; token counts are logged, the content is not stored.
// mode "calls": reads screenshots of a phone's call history (or WhatsApp calls) and lists each call for the owner to
// check before anything is added to the Call Log.
// mode "agreement": fills the matter fields of an agreement being generated (tasks, fees, scope, exclusions, end…) from
// the owner's notes, and says if another agreement type fits better. The legal wording stays the template's.
import Anthropic from "npm:@anthropic-ai/sdk";
import { adminClient, callerProfile, corsHeaders, json } from "../_shared/common.ts";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";

const MODEL = Deno.env.get("AI_STAFF_MODEL") ?? "claude-opus-5-5";
const MAX = 20 * 1024 * 1024, MAX_FILES = 10;   // all files together (the browser shrinks large photos first)
const DL_KINDS = ["ircc_letter", "medical", "biometrics", "passport", "imm5744", "status_check", "court", "internal", "agreement_end", "other"];
const DOC_CATS = ["documents", "forms", "correspondence", "decisions", "agreements", "representative"];

const S = (description: string) => ({ type: "string", description });
// A clear message when the AI provider refuses: key not valid / no credit left / busy
function aiFail(req: Request, e: unknown, fallback: string) {
  if (e instanceof Anthropic.AuthenticationError) return json(req, { error: "The AI key is not valid any more. A new key must be created at console.anthropic.com and saved in Supabase (ANTHROPIC_API_KEY)." }, 503);
  if (e instanceof Anthropic.RateLimitError) return json(req, { error: "The AI is busy right now. Try again in a minute." }, 429);
  if (/credit balance|billing/i.test(String((e as any)?.message ?? ""))) return json(req, { error: "The AI account has no credit left. Add credit at console.anthropic.com (Settings, Billing)." }, 402);
  if (e instanceof Anthropic.BadRequestError) return json(req, { error: `${fallback} (The AI service said: ${String((e as any)?.message ?? "").replace(/\s+/g, " ").slice(0, 300)})` }, 502);
  return json(req, { error: fallback }, 502);
}

// Agreement fields the AI may fill (the matter only: never client identity, business details or legal mechanics)
const AGR_FIELDS: Record<string, string> = {
  program: "Program / application the agreement is for", preliminary_advice: "Advice already given (short)", scope: "Services to be provided, one per line",
  timeframes: "Timelines, one per line", instructions: "Special client instructions", excluded: "Services NOT included, one per line",
  billing: "flat or hourly", milestones: "Tasks / stages with what is included and the professional fee (CAD, before GST)", hourly_rate: "CAD per hour", est_hours: "Estimated hours",
  retainer: "Retainer deposit to trust (CAD)", disbursements: "Disbursements, one per line", payment_days: "Days to pay an invoice",
  end_trigger: "When a limited-scope agreement ends, in words", end_date: "End date YYYY-MM-DD or empty", purpose: "Purpose of the consultation", consult_length: "e.g. 60 minutes",
  consult_method: "How the consultation happens", fee: "Consultation fee (CAD)", matter: "The matter (non-engagement)", reason: "Reason (amendment / closing)", changes: "Changes, one per line",
  fee_change: "Fee change", close_kind: "completed, client_ended or withdrawn", file_status: "Status of the file at closing", deadlines: "Upcoming deadlines the client must know", next_steps: "Next steps for the client",
  final_account: "Final account summary", documents_list: "Documents being reviewed", deliverable: "What the review delivers", review_days: "Business days for the review",
  payer_other: "true if someone other than the client pays", payer_name: "Payer's name", payer_relationship: "Payer's relationship to the client", payer_email: "Payer email", payer_phone: "Payer phone",
  relationship: "Personal relationship (pro bono for family or friends)",
};
const AGR_TYPES: Record<string, string> = {
  consultation: "Initial Consultation Agreement: paid advice before representation", retainer: "Retainer / Service Agreement: full representation on an application",
  limited_scope: "Limited-scope retainer: named tasks only (status check, ATIP/GCMS notes, one email or webform), ends when they are done",
  doc_review: "Document / application review: someone else prepared the forms", monitoring: "Ongoing monitoring plan: monthly watching of a file",
  amendment: "Amendment to a signed retainer", non_engagement: "Non-engagement letter: declining the matter", termination: "Closing letter: the file ends",
  payer: "Third-party payer agreement", conflict: "Conflict consent", consent_share: "Consent to share information",
};
function agreementSchema(fields: Record<string, unknown>) {
  const props: Record<string, any> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (!AGR_FIELDS[k]) continue;
    props[k] = k === "milestones" ? { type: "array", description: AGR_FIELDS[k], items: { type: "object", additionalProperties: false, required: ["name", "included", "fee"], properties: { name: { type: "string" }, included: { type: "string" }, fee: { type: "number" } } } }
      : typeof v === "number" ? { type: "number", description: AGR_FIELDS[k] } : typeof v === "boolean" ? { type: "boolean", description: AGR_FIELDS[k] } : { type: "string", description: AGR_FIELDS[k] };
  }
  return { type: "object", additionalProperties: false, required: ["suggested_type", "type_reason", "fields", "todo"], properties: {
    suggested_type: { type: "string", enum: Object.keys(AGR_TYPES) }, type_reason: S("One sentence: why this type fits the notes"),
    fields: { type: "object", additionalProperties: false, required: Object.keys(props), properties: props },
    todo: { type: "array", items: { type: "string" }, description: "What the notes did not say and the RCIC must still decide or check (fees, dates, payer...), short" } } };
}
const AGR_SYSTEM = `You help an RCIC (Regulated Canadian Immigration Consultant, Alberta) prepare a client agreement under the CICC Code of Professional
Conduct and the Retainer Agreement Regulation. The agreement's legal wording is fixed; you only fill the matter fields from the RCIC's notes.
- Return every field. Where the notes say nothing about a field, return its CURRENT value unchanged.
- Never invent fees, dates or amounts. If the notes give no fee for a task, keep fee 0 and add it to "todo".
- Write tasks (milestones) as clear service names with what is included, e.g. "Application status check and report", "GCMS notes (ATIP) request", "One webform enquiry to IRCC".
- "excluded" must name what is not included when the notes describe a narrow job.
- Limited scope: set end_trigger from the notes (e.g. "when IRCC replies to the enquiry, or 90 days after signing, whichever is first").
- suggested_type: the agreement type that best fits the notes (a status check or GCMS request only is limited_scope; full application work is retainer).
- Plain professional English. No client identity fields.`;
const schema = {
  type: "object", additionalProperties: false,
  required: ["kind", "summary", "contact_id", "case_id", "match_reason", "actions"],
  properties: {
    kind: { type: "string", enum: ["client_email", "ircc_letter", "client_document", "receipt", "other"] },
    summary: S("One or two plain sentences: what this is and what it asks for."),
    contact_id: S("id of the matching client from the list, or \"\" if none matches"),
    case_id: S("id of the matching case of that client, or \"\""),
    match_reason: S("Why this client/case (e.g. same email, UCI or application number); or why no match."),
    actions: {
      type: "array", items: {
        type: "object", additionalProperties: false,
        required: ["type", "file", "why", "text", "date", "deadline_kind", "owner", "priority", "case_fields", "contact_fields", "doc_category", "doc_type", "doc_name"],
        properties: {
          type: { type: "string", enum: ["note", "task", "deadline", "case_update", "contact_update", "save_document"] },
          file: { type: "integer", description: "save_document: the number of the file to save (1, 2, …); otherwise 0" },
          why: S("Short reason, quoting the part of the file it comes from"),
          text: S("note: the note text. task: the task title. deadline: the deadline title. Otherwise \"\""),
          date: S("task due date or deadline date as YYYY-MM-DD, or \"\""),
          deadline_kind: { type: "string", enum: [...DL_KINDS, ""] },
          owner: { type: "string", enum: ["us", "client", "ircc", ""], description: "deadline: who must act" },
          priority: { type: "string", enum: ["low", "normal", "high", "urgent", ""] },
          case_fields: { type: "object", additionalProperties: false, required: ["uci", "ircc_file_number", "application_type", "visa_office", "status", "submitted_on", "decision_on"],
            properties: { uci: S(""), ircc_file_number: S(""), application_type: S(""), visa_office: S(""), status: { type: "string", enum: ["", "open", "in_progress", "submitted", "decision_pending", "approved", "refused", "withdrawn", "closed"] }, submitted_on: S("YYYY-MM-DD or \"\""), decision_on: S("YYYY-MM-DD or \"\"") } },
          contact_fields: { type: "object", additionalProperties: false, required: ["email", "phone", "date_of_birth", "address", "city", "country", "citizenship"],
            properties: { email: S(""), phone: S(""), date_of_birth: S("YYYY-MM-DD or \"\""), address: S(""), city: S(""), country: S(""), citizenship: S("") } },
          doc_category: { type: "string", enum: [...DOC_CATS, ""] },
          doc_type: S("save_document: what the document is, e.g. Biometrics instruction letter, Passport"),
          doc_name: S("save_document: file name, e.g. 2026-12-01 Biometrics instruction letter.pdf"),
        },
      },
    },
  },
};

const SYSTEM = `You help an RCIC (Regulated Canadian Immigration Consultant) in Lethbridge, Alberta file what arrives — client emails,
IRCC letters, client documents, receipts — into the Practice Hub dashboard. You only PROPOSE actions; the RCIC approves each one.

Rules:
- Match the client by email address, phone, UCI, application number or full name in the list provided. If unsure, leave contact_id "" and say why.
- Only propose what the content supports. Leave every field you are not proposing as "". Use exact values from the content (dates, numbers, names).
- Dates as YYYY-MM-DD. Today is given. For IRCC letters, compute the deadline from the letter (e.g. "within 30 days of the date of this letter") and say how in "why".
- IRCC letters: propose a deadline (kind: biometrics, medical, passport, ircc_letter…; owner: client when the client must act, us when the RCIC must respond),
  a task for the RCIC (e.g. "Send the biometrics instruction letter to the client"), a note summarising the letter, and save_document in "correspondence"
  (or "decisions" for approvals/refusals). Add case_update for new numbers (UCI, application number) or status (e.g. submitted when an Acknowledgement of Receipt arrives).
- Client emails: a note with the useful facts (dates, answers, documents promised), tasks for anything the RCIC must do, contact_update for new contact
  details, case_update only for IRCC numbers or dates the client states. Never copy greetings or signatures into notes.
- Client documents (passport, police certificate, marriage certificate…): save_document in "documents" with a clear doc_type; contact_update for a date of birth or
  citizenship shown on an ID; a deadline (kind passport) for a passport expiry date.
- Receipts and bills: kind "receipt", no actions (they go through Expense Receipts).
- Several files: they are numbered File 1, File 2…; propose one save_document per file worth keeping, with its number in "file".
  Use "kind" for the main item. Files can be converted text of Word or Excel documents: treat them as the documents they came from.
- IRCC number rules: UCI is 8 or 10 digits (0000-0000 or 00-0000-0000). Private refugee sponsorship application numbers are G + 9 digits (from ROC-O);
  family class usually F + 9 digits; Express Entry / economic E; visitor V; study S; work W; citizenship C.
- Notes are kept on the client file: write them in plain professional English, short.`;

// Everything the dashboard knows about one client, as text for the AI (owner-only modes). Contact details and ID numbers
// are left out: the analysis and letters don't need them.
async function clientFile(admin: any, cid: string): Promise<{ ct: any; file: string; first: string; today: string } | null> {
  const one = async (p: PromiseLike<any>) => { try { const r = await p; return r.data ?? null; } catch { return null; } };
  const [ct, cases, notes, acts, dls, intakes, pas, agrs, cdocs, cfile, invs, appts, cas, sums] = await Promise.all([
    one(admin.from("contacts").select("*").eq("id", cid).maybeSingle()),
    one(admin.from("cases").select("case_number, title, application_type, status, visa_office, submitted_on, decision_on, next_action, next_action_on, description, created_at").eq("contact_id", cid).order("created_at")),
    one(admin.from("notes").select("body, pinned, created_at").eq("contact_id", cid).order("created_at", { ascending: false }).limit(60)),
    one(admin.from("activities").select("type, direction, subject, body, outcome, occurred_at").eq("contact_id", cid).order("occurred_at", { ascending: false }).limit(80)),
    one(admin.from("deadlines").select("title, due_on, owner, kind, done").eq("contact_id", cid).eq("done", false).order("due_on").limit(30)),
    one(admin.from("intake_submissions").select("rows, triage_level, triage, created_at").eq("contact_id", cid).order("created_at", { ascending: false }).limit(3)),
    one(admin.from("pathway_assessments").select("number, status, top_route, result, answers, updated_at").eq("contact_id", cid).order("updated_at", { ascending: false }).limit(2)),
    one(admin.from("agreements").select("number, type, title, status, created_at").eq("contact_id", cid).order("created_at")),
    one(admin.from("client_documents").select("name, category, created_at").eq("contact_id", cid).order("created_at", { ascending: false }).limit(200)),
    one(admin.from("client_files").select("aliases, interpreter_needed, interpreter_language, related").eq("contact_id", cid).maybeSingle()),
    one(admin.from("invoices").select("number, issue_date, status, total, balance").eq("contact_id", cid).neq("status", "void").order("issue_date")),
    one(admin.from("appointments").select("title, kind, starts_at, notes").eq("contact_id", cid).order("starts_at", { ascending: false }).limit(20)),
    one(admin.from("case_assessments").select("title, decision, updated_at").eq("contact_id", cid).order("updated_at", { ascending: false }).limit(10)),
    one(admin.from("client_summaries").select("subject, status, sent_at, updated_at").eq("contact_id", cid).order("updated_at", { ascending: false }).limit(10)),
  ]);
if (!ct) return null;
  const pr = (ct.profile ?? {}) as Record<string, any>;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Edmonton" });
  const age = ct.date_of_birth ? Math.floor((Date.parse(today) - Date.parse(ct.date_of_birth)) / 31557600000) : null;
  const cut = (x: unknown, n: number) => String(x ?? "").replace(/\s+\n/g, "\n").slice(0, n);
  const line = (k: string, v: unknown) => (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length) ? "" : `- ${k}: ${Array.isArray(v) ? v.join(", ") : v}\n`);
  const first = String(ct.full_name ?? "").trim().split(/\s+/)[0] || "the client";
  let file = `CLIENT FILE (as recorded by the practice, ${today})\n## Applicant\n`
    + line("First name", first) + line("Age", age) + line("Date of birth", ct.date_of_birth) + line("Gender", pr.gender) + line("Place of birth", pr.place_of_birth)
    + line("Citizenship", ct.citizenship) + line("Marital status", pr.marital_status) + line("Where now", ct.location === "in" ? "In Canada" : ct.location === "out" ? "Outside Canada" : "")
    + line("Status in Canada", ct.status_in_canada) + line("Country of residence", ct.country) + line("Province", ct.province) + line("Language", ct.language)
    + line("Interpreter", cfile?.interpreter_needed ? cfile.interpreter_language || "yes" : "") + line("Passport expiry", pr.passport_expiry)
    + line("Services asked for", ct.services) + line("Who pays", pr.payer_relationship)
    + (pr.history ? `## Immigration history\n${cut(pr.history, 4000)}\n` : "") + (pr.refusals ? `## Refusals\n${cut(pr.refusals, 4000)}\n` : "")
    + (pr.people ? `## Family and people\n${cut(pr.people, 3000)}\n` : "") + (cfile?.related ? `## Related files\n${cut(JSON.stringify(cfile.related), 1500)}\n` : "")
    + (ct.notes ? `## Contact notes\n${cut(ct.notes, 3000)}\n` : "");
  if (cases?.length) file += `## Cases\n${cases.map((x: any) => `- ${x.application_type || x.title || "case"} · ${x.status}${x.visa_office ? ` · office ${x.visa_office}` : ""}${x.submitted_on ? ` · submitted ${x.submitted_on}` : ""}${x.decision_on ? ` · decision ${x.decision_on}` : ""}${x.next_action ? ` · next: ${x.next_action}${x.next_action_on ? ` by ${x.next_action_on}` : ""}` : ""}${x.description ? `\n  ${cut(x.description, 1500)}` : ""}`).join("\n")}\n`;
  if (dls?.length) file += `## Open deadlines\n${dls.map((d: any) => `- ${d.due_on}: ${d.title} (${d.owner || ""})`).join("\n")}\n`;
  if (agrs?.length) file += `## Agreements\n${agrs.map((a: any) => `- ${a.type} ${a.status} (${String(a.created_at).slice(0, 10)})${a.title ? ` ${cut(a.title, 120)}` : ""}`).join("\n")}\n`;
  for (const it of intakes ?? []) file += `## Intake form (${String(it.created_at).slice(0, 10)}, triage ${it.triage_level})\n${(Array.isArray(it.rows) ? it.rows : []).map((r: any) => `- ${cut(r?.[0], 150)}: ${cut(r?.[1], 600)}`).join("\n")}\n${it.triage ? `Triage flags: ${cut(JSON.stringify(it.triage), 2000)}\n` : ""}`;
  for (const pa of pas ?? []) file += `## Pathway assessment ${pa.number} (${pa.status}, ${String(pa.updated_at).slice(0, 10)})\nTop option: ${pa.top_route || "-"}\nAnswers: ${cut(JSON.stringify(pa.answers), 8000)}\nResult: ${cut(JSON.stringify(pa.result), 8000)}\n`;
  if (notes?.length) file += `## File notes (newest first)\n${notes.map((n: any) => `- ${String(n.created_at).slice(0, 10)}${n.pinned ? " (pinned)" : ""}: ${cut(n.body, 2000)}`).join("\n")}\n`;
  if (acts?.length) file += `## History: calls, emails, meetings (newest first)\n${acts.map((a: any) => `- ${String(a.occurred_at).slice(0, 10)} ${a.type}${a.direction ? ` ${a.direction}` : ""}: ${cut(a.subject, 200)}${a.body ? ` | ${cut(a.body, 900)}` : ""}${a.outcome ? ` | outcome: ${cut(a.outcome, 200)}` : ""}`).join("\n")}\n`;
  if (invs?.length) file += `## Invoices\n${invs.map((i: any) => `- ${i.issue_date} ${i.status} total $${i.total}, balance $${i.balance}`).join("\n")}\n`;
  if (appts?.length) file += `## Appointments\n${appts.map((x: any) => `- ${String(x.starts_at).slice(0, 10)} ${x.kind || ""} ${cut(x.title, 120)}${x.notes ? ` | ${cut(x.notes, 600)}` : ""}`).join("\n")}\n`;
  if (cas?.some((x: any) => x.decision)) file += `## Directions decided by the RCIC\n${cas.filter((x: any) => x.decision).map((x: any) => `- ${String(x.updated_at).slice(0, 10)}: ${cut(x.decision, 600)}`).join("\n")}\n`;
  if (sums?.length) file += `## Summaries written to the client\n${sums.map((x: any) => `- ${x.status === "sent" ? `sent ${String(x.sent_at).slice(0, 10)}` : "draft"}: ${cut(x.subject, 200)}`).join("\n")}\n`;
  if (cdocs?.length) file += `## Documents on file (names only)\n${cdocs.map((d: any) => `- ${d.category}: ${cut(d.name, 150)}`).join("\n")}\n`;
  // leave out contact details and ID numbers that may sit in free text
  file = file.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]").replace(/\+?\d(?:[\s().-]{0,2}\d){9,}/g, "[number]").slice(0, 150000);
  return { ct, file, first, today };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);
  const admin = adminClient();
  const caller = await callerProfile(req, admin);
  if (!caller) return json(req, { error: "Your sign-in has expired. Reload the page and sign in again." }, 401);
  if (caller.role !== "owner") return json(req, { error: "AI Intake is for the owner only." }, 403);
  if (!Deno.env.get("ANTHROPIC_API_KEY")) return json(req, { error: "The AI isn't set up yet." }, 503);
  let body: Record<string, any>;
  try { body = await req.json(); } catch { return json(req, { error: "Invalid request" }, 400); }
  // An empty file (0 bytes, e.g. a OneDrive file that is only online) would make the AI refuse the whole request
  const empty = (Array.isArray(body.files) ? body.files : body.file ? [body.file] : []).find((f: any) => !String(f?.data ?? "").trim() && !String(f?.text ?? "").trim());
  if (empty) return json(req, { error: `${String(empty.name || "A file").slice(0, 120)} is empty (0 bytes), so it can't be read. If it is in OneDrive, right-click it and choose "Always keep on this device", or save it again, then add it again.` }, 400);

  // Agreement fields from the owner's notes
  if (body.mode === "agreement") {
    const notes = String(body.notes ?? "").slice(0, 20000).trim(), type = String(body.type ?? "");
    if (!notes) return json(req, { error: "Write your notes first." }, 400);
    const fields = Object.fromEntries(Object.entries(body.fields ?? {}).filter(([k]) => AGR_FIELDS[k]));
    if (!Object.keys(fields).length) return json(req, { error: "This agreement type has nothing the AI can fill." }, 400);
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Edmonton" });
    const client = new Anthropic();
    let msg;
    try {
      msg = await client.beta.messages.create({
        model: MODEL, max_tokens: 8000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        output_config: { effort: "medium", format: { type: "json_schema", schema: agreementSchema(fields) } }, system: AGR_SYSTEM,
        messages: [{ role: "user", content: `Today: ${today}. Agreement type chosen: ${type} (${AGR_TYPES[type] ?? ""}).\nTypes available:\n${Object.entries(AGR_TYPES).map(([k, v]) => `- ${k}: ${v}`).join("\n")}\n\nCurrent field values (JSON):\n${JSON.stringify(fields)}\n\nThe RCIC's notes:\n"""\n${notes}\n"""\n\nFill the fields from the notes.` }],
      } as any);
    } catch (e) {
      console.error("Claude error", e);
      return aiFail(req, e, "The AI could not read the notes. Try again.");
    }
    await admin.from("ai_usage").insert({ kind: "intake", user_id: caller.id, model: MODEL, input_tokens: msg.usage?.input_tokens ?? 0, output_tokens: msg.usage?.output_tokens ?? 0 });
    try { return json(req, JSON.parse((msg.content as any[]).find((b) => b.type === "text")?.text ?? "")); }
    catch { return json(req, { error: "The AI's answer could not be read. Try again." }, 502); }
  }

  // New client from documents: reads the documents and text about a person who is not yet in the dashboard and proposes
  // the client profile, the case (if an application is involved), IRCC deadlines, which files to save, and what the RCIC
  // must still do or confirm (agreement, fee and payment, consent, missing details). Nothing is created here.
  if (body.mode === "new_client") {
    const files = (Array.isArray(body.files) ? body.files : []).slice(0, MAX_FILES) as { name?: string; mime?: string; data?: string; text?: string }[];
    const text = String(body.text ?? "").slice(0, 100000).trim();
    if (!files.length && !text) return json(req, { error: "Add the documents or paste some text." }, 400);
    if (files.reduce((t, f) => t + String(f.data ?? "").length * 0.75 + String(f.text ?? "").length, 0) > MAX) return json(req, { error: "The files are too large together (20 MB at most). Send fewer at a time." }, 400);
    const content: any[] = [];
    for (const [n, f] of files.entries()) {
      const mime = String(f.mime || ""), label = `File ${n + 1}: ${String(f.name || "unnamed").slice(0, 120)}`;
      content.push({ type: "text", text: label });
      if (typeof f.text === "string") content.push({ type: "document", source: { type: "text", media_type: "text/plain", data: f.text.slice(0, 200000) }, title: label });
      else if (mime === "application/pdf") content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: f.data }, title: label });
      else if (/^image\/(jpeg|png|webp|gif)$/.test(mime)) content.push({ type: "image", source: { type: "base64", media_type: mime, data: f.data } });
      else return json(req, { error: `${f.name || "A file"}: this kind of file can't be read. Save it as PDF or JPG and try again.` }, 400);
    }
    const types = (Array.isArray(body.app_types) ? body.app_types : []).map(String).slice(0, 40);
    content.push({ type: "text", text: `Today: ${new Date().toLocaleDateString("en-CA", { timeZone: "America/Edmonton" })} (Alberta).
${text ? `Text the RCIC pasted:\n"""\n${text}\n"""\n` : ""}
Build the new client's profile from these.` });
    const str = (d = "") => ({ type: "string", description: d });
    const schema = { type: "object", additionalProperties: false, required: ["summary", "contact", "case", "deadlines", "documents", "note", "agreement", "todo", "others"], properties: {
      summary: S("Two or three sentences for the RCIC: who this is, what they need, and anything urgent (a deadline, an expiry, a refusal)"),
      contact: { type: "object", additionalProperties: false, required: ["full_name", "email", "phone", "date_of_birth", "citizenship", "language", "address", "city", "province", "postal_code", "country", "location", "status_in_canada", "source", "gender", "place_of_birth", "marital_status", "passport_number", "passport_expiry"],
        properties: { full_name: str("Given names then family name, exactly as on the ID document"), email: str(), phone: str("As written, with country code when shown"), date_of_birth: str("YYYY-MM-DD or \"\""),
          citizenship: str("Country of citizenship"), language: str("Preferred language if stated, e.g. Tigrinya"), address: str("Street address"), city: str(), province: str("Province or state"), postal_code: str(), country: str("Country of residence"),
          location: str("Where the person is now, short, e.g. 'Lethbridge, AB' or 'Addis Ababa, Ethiopia'"), status_in_canada: str("e.g. Visitor, Work permit holder, Student, PR, Refugee claimant, Outside Canada; \"\" if unknown"),
          source: { type: "string", enum: ["", "phone", "walk-in", "referral", "whatsapp", "social", "website", "email", "other"] },
          gender: { type: "string", enum: ["", "Female", "Male", "Another gender"] }, place_of_birth: str("City, country of birth"),
          marital_status: { type: "string", enum: ["", "Single", "Married", "Common-law", "Separated", "Divorced", "Widowed", "Annulled marriage"] },
          passport_number: str("As on the passport"), passport_expiry: str("YYYY-MM-DD or \"\"") } },
      case: { type: "object", additionalProperties: false, required: ["needed", "application_type", "title", "uci", "ircc_file_number", "visa_office", "applicant_country", "status", "submitted_on", "description"],
        properties: { needed: { type: "boolean", description: "true when the documents show an application to prepare or one already with IRCC" },
          application_type: { type: "string", enum: ["", ...types], description: "Closest application type from the list" }, title: str("Short case title, e.g. 'Outland spousal sponsorship' or 'Status check: private refugee sponsorship'"),
          uci: str("8 or 10 digits as written, or \"\""), ircc_file_number: str("Application number as written, or \"\""), visa_office: str(), applicant_country: str("Country where the applicant lives now"),
          status: { type: "string", enum: ["", "open", "in_progress", "submitted", "decision_pending", "approved", "refused", "withdrawn", "closed"] }, submitted_on: str("YYYY-MM-DD or \"\""),
          description: str("What the case is about and where it stands, 2-4 short sentences") } },
      deadlines: { type: "array", items: { type: "object", additionalProperties: false, required: ["text", "date", "kind", "owner", "why"], properties: {
        text: str("Deadline title"), date: str("YYYY-MM-DD"), kind: { type: "string", enum: DL_KINDS }, owner: { type: "string", enum: ["us", "client", "ircc"] }, why: str("Where it comes from and how the date was worked out") } } },
      documents: { type: "array", description: "One per uploaded file worth keeping on the client file", items: { type: "object", additionalProperties: false, required: ["file", "doc_type", "doc_category", "doc_name"], properties: {
        file: { type: "integer", description: "The file number (1, 2, …)" }, doc_type: str("What it is, e.g. Passport, Refusal letter"), doc_category: { type: "string", enum: DOC_CATS }, doc_name: str("e.g. 2026-12-03 Passport - bio page.pdf") } } },
      note: str("A short file note with the useful facts that have no field (family members, history, what the person asks for, dates). Plain professional English"),
      agreement: { type: "object", additionalProperties: false, required: ["type", "why"], properties: { type: { type: "string", enum: Object.keys(AGR_TYPES) }, why: str("One sentence") } },
      todo: { type: "array", items: { type: "string" }, description: "What the RCIC must still do or confirm before and after opening the file, most important first, short and specific (e.g. 'Confirm the fee and send the limited-scope agreement', 'Ask for the passport expiry page', 'Get IMM 5476 signed'). At most 10" },
      others: { type: "array", items: { type: "string" }, description: "Other people in the documents (spouse, children, sponsor, payer) as 'Name: relationship, any key detail'" } } };
    let msg;
    try {
      msg = await new Anthropic().beta.messages.create({
        model: MODEL, max_tokens: 10000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        output_config: { effort: "medium", format: { type: "json_schema", schema } },
        system: `You help an RCIC (Regulated Canadian Immigration Consultant, Lethbridge, Alberta) open a new client file in the Practice Hub dashboard from the
documents and text given. You only PROPOSE; the RCIC checks everything before it is saved.
- The client is the person who needs the immigration service (the applicant or, for a sponsorship, whoever the documents show is hiring the RCIC; say which in summary if unclear).
- Only use what the documents or text say: never guess. Leave a field "" when it is not supported. Names exactly as on the identity document.
- Dates as YYYY-MM-DD. Compute IRCC deadlines from letters (e.g. "within 30 days of the date of this letter") and say how in "why". Add a passport-expiry deadline (kind passport, owner client) when a passport expires within 12 months.
- IRCC numbers: UCI is 8 or 10 digits; application numbers start with a letter (F family, E economic, V visitor, S study, W work, C citizenship, G private refugee sponsorship) then 9 digits.
- Agreement: a status check, GCMS notes or a single enquiry is limited_scope; preparing a full application is retainer; advice only is consultation.
- todo must always cover, when they apply: the agreement to send, the fee to confirm and the payment to receive (into the client account if it is a retainer for future work),
  the Use of a Representative form (IMM 5476) for IRCC work, and any important detail or document still missing.`,
        messages: [{ role: "user", content }],
      } as any);
    } catch (e) { console.error("Claude error", e); return aiFail(req, e, "The AI could not read this. Try again."); }
    await admin.from("ai_usage").insert({ kind: "intake", user_id: caller.id, model: MODEL, input_tokens: msg.usage?.input_tokens ?? 0, output_tokens: msg.usage?.output_tokens ?? 0 });
    try {
      const out = JSON.parse((msg.content as any[]).find((b) => b.type === "text")?.text ?? "");
      out.documents = (out.documents ?? []).filter((d: any) => d.file >= 1 && d.file <= files.length);
      return json(req, out);
    } catch { return json(req, { error: "The AI's answer could not be read. Try again." }, 502); }
  }

  // Fill with AI: any form in the dashboard. The browser sends the form's own fields (label, type, choices, current value)
  // and the documents / text; the AI proposes values only for those fields, only from what the documents say.
  if (body.mode === "fill") {
    const fields = (Array.isArray(body.fields) ? body.fields : []).slice(0, 150).map((f: any) => ({ key: String(f.key ?? "").slice(0, 10), label: String(f.label ?? "").slice(0, 140),
      type: String(f.type ?? "text").slice(0, 20), options: Array.isArray(f.options) ? f.options.slice(0, 300) : undefined, current: String(f.current ?? "").slice(0, 2000) })).filter((f) => /^f\d+$/.test(f.key));
    if (!fields.length) return json(req, { error: "This form has no fields the AI can fill." }, 400);
    const files = (Array.isArray(body.files) ? body.files : []).slice(0, 20) as { name?: string; mime?: string; data?: string; text?: string }[];
    const text = String(body.text ?? "").slice(0, 100000).trim();
    if (!files.length && !text) return json(req, { error: "Add a document or paste some text." }, 400);
    if (files.reduce((t, f) => t + String(f.data ?? "").length * 0.75 + String(f.text ?? "").length, 0) > MAX) return json(req, { error: "The files are too large together (20 MB at most). Send fewer at a time." }, 400);
    const content: any[] = [];
    for (const [n, f] of files.entries()) {
      const mime = String(f.mime || ""), label = `Document ${n + 1}: ${String(f.name || "unnamed").slice(0, 120)}`;
      content.push({ type: "text", text: label });
      if (typeof f.text === "string") content.push({ type: "document", source: { type: "text", media_type: "text/plain", data: f.text.slice(0, 200000) }, title: label });
      else if (mime === "application/pdf") content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: f.data }, title: label });
      else if (/^image\/(jpeg|png|webp|gif)$/.test(mime)) content.push({ type: "image", source: { type: "base64", media_type: mime, data: f.data } });
      else return json(req, { error: `${f.name || "A file"}: this kind of file can't be read. Save it as PDF or JPG and try again.` }, 400);
    }
    content.push({ type: "text", text: `Today: ${new Date().toLocaleDateString("en-CA", { timeZone: "America/Edmonton" })} (Alberta).
Form: ${String(body.title ?? "").slice(0, 200)} (dashboard page ${String(body.page ?? "").slice(0, 80)})
Fields (JSON: key, label, type, choices, current value):
${JSON.stringify(fields)}
${text ? `\nText the RCIC pasted:\n"""\n${text}\n"""` : ""}

Propose values for the fields the documents or text support.` });
    const schema = { type: "object", additionalProperties: false, required: ["summary", "fields", "missing"], properties: {
      summary: S("One or two sentences: what the documents are and anything the RCIC should notice (e.g. an expiry date, a deadline, a mismatch with the current values)"),
      fields: { type: "array", items: { type: "object", additionalProperties: false, required: ["key", "value", "why"], properties: {
        key: S("Field key from the list (f0, f1…)"), value: S("The value. For a choice field: exactly one of its choice values. For yes/no: yes or no. Dates: YYYY-MM-DD. Amounts: digits only, e.g. 1250.00. Phone: as written"),
        why: S("Where it comes from, short (e.g. 'Passport, p. 1' or 'IRCC letter dated 2026-11-04')") } } },
      missing: { type: "array", items: { type: "string" }, description: "Labels of important fields the documents do not answer (at most 6)" } } };
    let msg;
    try {
      msg = await new Anthropic().beta.messages.create({
        model: MODEL, max_tokens: 8000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        output_config: { effort: "medium", format: { type: "json_schema", schema } },
        system: `You fill in forms in a Canadian immigration consultancy's dashboard from the documents and text given, for the RCIC to check.
Only use what the documents or text actually say: never guess or invent. Leave out a field when the documents don't support it, and leave out fields
whose current value is already right. Names exactly as on the identity document. For choice fields pick the closest choice value (never a value that
is not in the list). Notes and long-text fields: a short, factual summary useful to the RCIC. Canadian English.`,
        messages: [{ role: "user", content }],
      } as any);
    } catch (e) { console.error("Claude error", e); return aiFail(req, e, "The AI could not read this. Try again."); }
    await admin.from("ai_usage").insert({ kind: "intake", user_id: caller.id, model: MODEL, input_tokens: msg.usage?.input_tokens ?? 0, output_tokens: msg.usage?.output_tokens ?? 0 });
    try {
      const out = JSON.parse((msg.content as any[]).find((b) => b.type === "text")?.text ?? "");
      const keys = new Set(fields.map((f) => f.key));
      out.fields = (out.fields ?? []).filter((x: any) => keys.has(x.key));
      return json(req, out);
    } catch { return json(req, { error: "The AI's answer could not be read. Try again." }, 502); }
  }

  // Letter drafting with the RCIC: reads the documents and text given (refusal letter, GCMS notes, earlier submissions,
  // the client's story…), interviews the RCIC with the important questions first, keeps cumulative case notes (so files
  // are sent once), and when ready writes the whole letter in the letter type's structure. Nothing is saved here: the RCIC
  // puts the draft into the letter. Long drafts can take minutes, so the reply is streamed with keep-alive spaces.
  if (body.mode === "letter_draft") {
    const L = body.letter ?? {};
    const files = (Array.isArray(body.files) ? body.files : []).slice(0, 20) as { name?: string; mime?: string; data?: string; text?: string }[];
    if (files.reduce((t, f) => t + String(f.data ?? "").length * 0.75 + String(f.text ?? "").length, 0) > MAX) return json(req, { error: "The files are too large together (20 MB at most). Send fewer at a time; the AI keeps notes, so you can add more in the next message." }, 400);
    const content: any[] = [];
    for (const [n, f] of files.entries()) {
      const mime = String(f.mime || ""), label = `Document ${n + 1}: ${String(f.name || "unnamed").slice(0, 120)}`;
      content.push({ type: "text", text: label });
      if (typeof f.text === "string") content.push({ type: "document", source: { type: "text", media_type: "text/plain", data: f.text.slice(0, 200000) }, title: label });
      else if (mime === "application/pdf") content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: f.data }, title: label });
      else if (/^image\/(jpeg|png|webp|gif)$/.test(mime)) content.push({ type: "image", source: { type: "base64", media_type: mime, data: f.data } });
      else return json(req, { error: `${f.name || "A file"}: this kind of file can't be read. Save it as PDF or JPG and try again.` }, 400);
    }
    const chat = (Array.isArray(body.messages) ? body.messages : []).slice(-24)
      .map((m: any) => `${m.role === "assistant" ? "AI" : "RCIC"}: ${String(m.text ?? "").slice(0, 8000)}`).join("\n\n");
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Edmonton" });
    content.push({ type: "text", text: `Today: ${today} (Alberta).
LETTER TYPE: ${String(L.label ?? "").slice(0, 200)} (${L.kind === "rules" ? "rules-based: concise, show each requirement is met with the document that proves it" : "persuasive: lead with the strongest point, tie every fact to the test, prove each fact"})
LEGAL TEST: ${String(L.test ?? "").slice(0, 3000)}
OPENING GUIDANCE: ${JSON.stringify(L.opening_help ?? []).slice(0, 2000)}
SECTIONS (use these keys and headings; rename a heading to fit the facts, e.g. "Ground 1: …"; leave out optional sections that don't apply; add a section with a new key only if truly needed):
${JSON.stringify(L.sections ?? []).slice(0, 12000)}
RE: BLOCK FIELDS (keys and labels): ${JSON.stringify(L.particulars ?? []).slice(0, 3000)}
RE: values already on file: ${JSON.stringify(L.particulars_now ?? {}).slice(0, 3000)}
USUAL CONCLUSION: ${String(L.conclusion_hint ?? "").slice(0, 2000)}
USUAL ENCLOSURES: ${JSON.stringify(L.enclosures_hint ?? []).slice(0, 2000)}

CASE NOTES SO FAR (yours, from earlier turns):
${String(body.facts ?? "").slice(0, 40000) || "(none yet)"}

THE LETTER AS IT STANDS NOW:
${String(body.current ?? "").slice(0, 30000) || "(empty)"}

CONVERSATION SO FAR:
${chat || "(none yet)"}

${body.text ? `TEXT THE RCIC PASTED NOW:\n"""\n${String(body.text).slice(0, 100000)}\n"""\n` : ""}${files.length ? `${files.length} new document(s) are attached above. Add what matters from them to the case notes.\n` : ""}
${body.write ? "The RCIC asked you to WRITE THE FULL LETTER NOW with what you have. Use [confirm: …] for anything still unknown." : "Continue: update the case notes, then either ask your next questions or, if you have enough for a strong letter, write it."}` });

    const schema = { type: "object", additionalProperties: false, required: ["reply", "facts", "ready", "draft"], properties: {
      reply: S("Your message to the RCIC in simple Markdown: the next questions (numbered, most important first, at most 6, each short and specific) — or, when you wrote the draft, 3-6 bullets on what to check and the evidence still needed"),
      facts: S("Cumulative case notes for drafting: every relevant fact, date, application/file type, decision date and exact quotes of the refusal grounds or GCMS lines, each document received (Document n: what it is and what it proves), and the RCIC's answers. Keep everything from the earlier notes and add the new."),
      ready: { type: "boolean", description: "true only when the draft below is fully written" },
      draft: { type: "object", additionalProperties: false, required: ["opening", "sections", "conclusion", "enclosures", "particulars"], properties: {
        opening: S("Opening paragraph(s). Empty if not ready"),
        sections: { type: "array", description: "Body sections in order. Empty if not ready", items: { type: "object", additionalProperties: false, required: ["key", "heading", "text"], properties: {
          key: S("The section key from the template, or a new short key"), heading: S("Heading"), text: S("Section text. Lines starting with '- ' are bullets, '> ' quotes. Evidence as 'Tab n' matching the enclosures list") } } },
        conclusion: S("Conclusion and exact request. Empty if not ready"),
        enclosures: { type: "array", items: { type: "string" }, description: "Enclosure list in Tab order (Tab 1 first). Empty if not ready" },
        particulars: { type: "array", description: "RE: block values you found (only keys from the RE: fields)", items: { type: "object", additionalProperties: false, required: ["key", "value"], properties: { key: S("RE: field key"), value: S("Value (dates as YYYY-MM-DD)") } } } } } } };
    const system = `You are a senior Canadian immigration practitioner helping a Regulated Canadian Immigration Consultant (RCIC) draft a letter to IRCC
(or the IRB / ROC-O when the facts say so). You read the documents provided and interview the RCIC like an experienced colleague.

Interview: ask only what you need, the most important first (decision date and where it was made, application type, every refusal ground in the
officer's words, the evidence that answers each ground and whether it was already on file, new evidence and why it is new, deadlines, the client's
key facts). Never ask for what the documents already say. When you have enough for a strong letter (or the RCIC asks), write it.

Writing: follow the letter type's legal test and section structure; CREAC for argument sections; lead with the strongest point; respectful,
plain, professional Canadian English; short paragraphs; quote the refusal / GCMS words exactly; every fact tied to evidence as "Tab n" matching your
enclosure list (put the documents in a sensible Tab order). Never invent facts, names, dates, numbers, quotes or documents: write [confirm: …] where
a fact is missing and [Tab ?] where evidence is needed. Cite only well-known authorities you are sure of and add "(verify)"; never invent citations.
For a refusal, remind the RCIC in your reply of the Federal Court leave deadline (15 days for decisions made in Canada, 60 days outside), which a
reconsideration request does not stop. If IRCC has already reopened the file (e.g. redetermination), write a cover/submission letter for the
updated documents instead of a reconsideration request, and say so.`;

    const enc = new TextEncoder();
    const stream = new ReadableStream({
      async start(ctrl) {
        const tick = setInterval(() => { try { ctrl.enqueue(enc.encode(" ")); } catch { /* closed */ } }, 8000);
        let out: any;
        try {
          const msg = await new Anthropic().beta.messages.create({
            model: MODEL, max_tokens: 20000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
            output_config: { effort: "medium", format: { type: "json_schema", schema } }, system, messages: [{ role: "user", content }],
          } as any);
          await admin.from("ai_usage").insert({ kind: "intake", user_id: caller.id, model: MODEL, input_tokens: msg.usage?.input_tokens ?? 0, output_tokens: msg.usage?.output_tokens ?? 0 });
          try { out = JSON.parse((msg.content as any[]).find((b) => b.type === "text")?.text ?? ""); }
          catch { out = { error: msg.stop_reason === "max_tokens" ? "The letter was too long to finish in one go. Ask for fewer sections, or write it in two parts." : "The AI's answer could not be read. Try again." }; }
        } catch (e) {
          console.error("Claude error", e);
          const m = String((e as any)?.message ?? "");
          out = { error: e instanceof Anthropic.AuthenticationError ? "The AI key is not valid any more." : e instanceof Anthropic.RateLimitError ? "The AI is busy right now. Try again in a minute."
            : /credit balance|billing/i.test(m) ? "The AI account has no credit left. Add credit at console.anthropic.com (Settings, Billing)." : "The AI could not draft this. Try again." };
        }
        clearInterval(tick);
        ctrl.enqueue(enc.encode(JSON.stringify(out)));
        ctrl.close();
      },
    });
    return new Response(stream, { headers: { ...corsHeaders(req), "Content-Type": "application/json" } });
  }

  // Assess the client's case (owner only): a chat with the RCIC about which direction to take. The client's file is read
  // here from the database (profile, intake, assessments, cases, notes, history, documents list); contact details and ID
  // numbers are left out because the analysis doesn't need them. Current IRCC rules can be checked on canada.ca and other
  // official sites. The reply streams back as plain text; the conversation is kept by the dashboard (owner only).
  if (body.mode === "assess") {
    const cid = String(body.contact_id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(cid)) return json(req, { error: "Open a client first." }, 400);
    // the whole conversation; files attached to a question are kept in storage and read again on every turn
    const turns = (Array.isArray(body.messages) ? body.messages : []).slice(-80)
      .filter((m: any) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
      .map((m: any) => ({ role: m.role, content: String(m.content).slice(0, 30000),
        files: m.role === "user" && Array.isArray(m.files) ? m.files.filter((f: any) => f && typeof f.path === "string" && f.path.startsWith(`${cid}/`) && !f.off).slice(0, 20) : [] }));
    while (turns.length && turns[0].role !== "user") turns.shift();
    if (!turns.length || turns[turns.length - 1].role !== "user") return json(req, { error: "Type a question." }, 400);

    const cf = await clientFile(admin, cid);
    if (!cf) return json(req, { error: "This client could not be found." }, 404);
    const { file, today } = cf;

    const system = `You are a senior Canadian immigration advisor helping a Regulated Canadian Immigration Consultant (RCIC) assess a client's case
and decide which direction to take. This is an internal working conversation between you and the RCIC; the client never sees it.
The RCIC decides and is responsible for the advice; you help them think it through like an experienced colleague.

How to work:
- Everything the practice has recorded about this client is in the client file below (profile, intake, assessments, cases, notes, calls,
  emails, appointments, money, documents): use it and never ask the RCIC for something that is already there.
- Base everything on the client file and what the RCIC tells you or attaches. Never invent facts. When something important is
  unknown, say what it is and why it matters.
- When asked to assess, cover: the client's goal and situation in two or three lines; every realistic pathway (including ones the RCIC
  may not have considered: e.g. spousal/common-law, work permits and LMIA exemptions, PNPs, Express Entry, study, H&C, PRRA, refugee
  claim, TRP, restoration, reconsideration, judicial review, new application vs appeal), ranked with why; the eligibility test for each
  and whether the facts meet it; the main refusal risks (credibility, ties, funds, purpose, relationship genuineness, admissibility,
  misrepresentation, prior refusals) and how to address them; time limits and urgent dates (status expiry, maintained status, 15/30-day
  appeal or JR windows, hearing dates); what information and documents are still needed; questions to ask the client; and a clear
  recommended direction with next steps.
- Name the law where it helps (IRPA / IRPR section, program instructions, leading case law) but keep it practical.
- Rules, fees, processing times, CRS cut-offs and program openings change: check current information with web search on official
  sites before relying on it, and say when you did. If you could not check, say "verify on canada.ca".
- In searches use only general terms (program, country, rule). Never put the client's name, dates of birth or other personal details in a search.
- Be direct and honest about weak cases, including when the best advice is not to apply now. No guarantees.
- Write in plain professional English with short headings and bullets. Keep follow-up answers focused on the question.
- Today is ${today}. The practice is in Alberta, Canada.

${file}`;

    // newest files first, up to about 30 MB in all; older ones beyond that are named but not read
    let room = 30 * 1024 * 1024, skipped: string[] = [];
    const blocks = new Map<any, any[]>();
    for (const t of [...turns].reverse()) {
      if (!t.files.length) continue;
      const out: any[] = [];
      for (const f of t.files) {
        const name = String(f.name || "file").slice(0, 120);
        try {
          const { data: blob, error } = await admin.storage.from("assessments").download(f.path);
          if (error || !blob) throw error || new Error("missing");
          if (blob.size > room) { skipped.push(name); continue; }
          room -= blob.size;
          const mime = String(f.mime || blob.type || "");
          if (f.kind === "text" || mime.startsWith("text/")) out.push({ type: "document", source: { type: "text", media_type: "text/plain", data: (await blob.text()).slice(0, 200000) }, title: name });
          else if (mime === "application/pdf") out.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: encodeBase64(new Uint8Array(await blob.arrayBuffer())) }, title: name });
          else if (/^image\/(jpeg|png|webp|gif)$/.test(mime)) out.push({ type: "text", text: `Picture: ${name}` }, { type: "image", source: { type: "base64", media_type: mime, data: encodeBase64(new Uint8Array(await blob.arrayBuffer())) } });
        } catch (e) { console.error("assess file", f.path, e); skipped.push(name); }
      }
      blocks.set(t, out);
    }
    const messages: any[] = turns.map((t) => {
      const b = blocks.get(t) || [];
      return { role: t.role, content: b.length ? [...b, { type: "text", text: t.content }] : t.content };
    });
    if (skipped.length) {
      const last = messages[messages.length - 1];
      const note = `(Not read this time, too large or missing: ${skipped.join(", ")}.)`;
      last.content = typeof last.content === "string" ? `${last.content}\n\n${note}` : [...last.content, { type: "text", text: note }];
    }
    const tools: any[] = body.web === false ? [] : [{ type: "web_search_20260209", name: "web_search", max_uses: 5,
      allowed_domains: ["canada.ca", "laws-lois.justice.gc.ca", "irb-cisr.gc.ca", "decisions.fct-cf.gc.ca", "canlii.org", "alberta.ca", "welcomebc.ca", "ontario.ca", "saskatchewan.ca", "immigratemanitoba.com", "college-ic.ca"] }];

    const enc = new TextEncoder();
    const headers = { ...corsHeaders(req), "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" };
    const stream = new ReadableStream({
      async start(ctl) {
        let inTok = 0, outTok = 0, searched = 0, sentText = false;
        const run = async () => {
          for (let round = 0; round < 4; round++) {
            const st = new Anthropic().beta.messages.stream({
              model: MODEL, max_tokens: 32000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
              thinking: { type: "adaptive" }, output_config: { effort: "medium" }, cache_control: { type: "ephemeral" }, system, messages, tools,
            } as any);
            for await (const ev of st as any) {
              if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta") { sentText = true; ctl.enqueue(enc.encode(ev.delta.text)); }
              else if (ev.type === "content_block_start" && ev.content_block?.type === "server_tool_use") { searched++; ctl.enqueue(enc.encode(`\u2063`)); }
            }
            const fin: any = await st.finalMessage();
            inTok += fin.usage?.input_tokens ?? 0; outTok += fin.usage?.output_tokens ?? 0;
            if (fin.stop_reason === "pause_turn") { messages.push({ role: "assistant", content: fin.content }); continue; }
            if (fin.stop_reason === "refusal") ctl.enqueue(enc.encode("\n\n(The AI declined to answer this. Try rephrasing the question.)"));
            if (fin.stop_reason === "max_tokens") ctl.enqueue(enc.encode("\n\n(The answer was cut off because it was very long. Ask it to continue.)"));
            break;
          }
        };
        try {
          try { await run(); }
          catch (e) {
            // web search not allowed on the AI account (or refused): answer from the file only
            if (!(tools.length && !sentText && e instanceof Anthropic.BadRequestError)) throw e;
            console.error("assess: retry without web search", e);
            tools.length = 0;
            ctl.enqueue(enc.encode("_(The online check of current rules isn't available on the AI account, so this answer is from the file only. Verify rules on canada.ca.)_\n\n"));
            await run();
          }
        } catch (e) {
          console.error("assess error", e);
          const m = e instanceof Anthropic.AuthenticationError ? "The AI key is not valid any more (ANTHROPIC_API_KEY in Supabase)."
            : e instanceof Anthropic.RateLimitError ? "The AI is busy right now. Try again in a minute."
            : /credit balance|billing/i.test(String((e as any)?.message ?? "")) ? "The AI account has no credit left. Add credit at console.anthropic.com (Settings, Billing)."
            : "The answer was interrupted. Try again.";
          ctl.enqueue(enc.encode(`\n\n(${m})`));
        } finally {
          ctl.close();
          await admin.from("ai_usage").insert({ kind: "intake", user_id: caller.id, model: MODEL, input_tokens: inTok, output_tokens: outTok });
        }
      },
    });
    return new Response(stream, { headers });
  }

  // Meeting minutes (owner only, because minutes can mention clients): the owner's own summary of a team meeting is put
  // into the formal minutes template. Nothing is saved here; the owner checks it and posts it to the attendees.
  if (body.mode === "meeting_minutes") {
    const text = String(body.text ?? "").slice(0, 20000).trim();
    if (text.length < 20) return json(req, { error: "Type your summary first." }, 400);
    const mt = (body.meeting ?? {}) as any;
    const list = (v: any, n: number): any[] => (Array.isArray(v) ? v : []).slice(0, n);
    const user = `MEETING: ${String(mt.title ?? "").slice(0, 200)}\nWHEN: ${String(mt.when ?? "").slice(0, 200)}\nPURPOSE: ${String(mt.purpose ?? "").slice(0, 1000) || "-"}`
      + `\nAGENDA:\n${list(mt.agenda, 30).map((a: any, i: number) => `${i + 1}. ${String(a).slice(0, 200)}`).join("\n") || "-"}`
      + `\nINVITED (and their reply): ${list(mt.attendees, 40).map((a: any) => `${String(a?.name ?? "").slice(0, 80)}${a?.reply ? ` (${a.reply})` : ""}`).join(", ") || "-"}`
      + `\nTEAM MEMBERS: ${list(mt.team, 40).map((n: any) => String(n).slice(0, 80)).join(", ")}`
      + `\nTODAY: ${new Date().toLocaleDateString("en-CA", { timeZone: "America/Edmonton" })}\n\nTHE OWNER'S SUMMARY OF THE MEETING:\n${text}`;
    const S = (d: string) => ({ type: "string", description: d });
    const schema = { type: "object", additionalProperties: false, required: ["summary", "present", "absent", "discussion", "decisions", "actions", "next_meeting", "unclear"], properties: {
      summary: S("Two or three sentences: the purpose and the main outcomes"),
      present: { type: "array", items: { type: "string" }, description: "Full names of those who attended (from the invited list; everyone invited who did not decline, unless the summary says otherwise)" },
      absent: { type: "array", items: { type: "string" }, description: "Full names of invited people who did not attend, only when the summary or replies say so" },
      discussion: { type: "array", items: { type: "object", additionalProperties: false, required: ["topic", "points"], properties: {
        topic: S("Topic heading (use the agenda wording where it fits)"), points: { type: "array", items: { type: "string" }, description: "What was said: short, factual sentences" } } } },
      decisions: { type: "array", items: { type: "string" }, description: "Each decision as one clear sentence" },
      actions: { type: "array", items: { type: "object", additionalProperties: false, required: ["title", "who", "due"], properties: {
        title: S("The action, starting with a verb"), who: S("Full name from the team members list, or empty if not said"), due: S("YYYY-MM-DD, or empty if not said") } } },
      next_meeting: S("Date, time and focus of the next meeting if said, else empty"),
      unclear: { type: "array", items: { type: "string" }, description: "Short notes on anything the owner should check (e.g. an action with no person or date); empty if all clear" } } };
    let msg;
    try {
      msg = await new Anthropic().beta.messages.create({
        model: MODEL, max_tokens: 6000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        output_config: { effort: "medium", format: { type: "json_schema", schema } },
        system: `You write the formal minutes of an internal team meeting at a Canadian immigration consulting practice, from the owner's own summary.
Write in clear, professional Canadian English, third person, past tense ("The team agreed…"). Keep every fact from the summary and add nothing:
no invented numbers, names, dates or decisions. Group what was said under topics (use the agenda topics where they fit, and add others the summary mentions).
Turn relative dates ("Friday", "next week") into YYYY-MM-DD using today's date. Use people's full names from the team list.
Clients may be mentioned: refer to them only as the summary does, and never add personal details.`,
        messages: [{ role: "user", content: user }],
      } as any);
    } catch (e) { console.error("Claude error", e); return aiFail(req, e, "The AI could not write the minutes. Try again."); }
    await admin.from("ai_usage").insert({ kind: "intake", user_id: caller.id, model: MODEL, input_tokens: msg.usage?.input_tokens ?? 0, output_tokens: msg.usage?.output_tokens ?? 0 });
    try { return json(req, JSON.parse((msg.content as any[]).find((b) => b.type === "text")?.text ?? "")); }
    catch { return json(req, { error: "The AI's answer could not be read. Try again." }, 502); }
  }

  // Case notes summary (owner only): reads the client's file (notes, calls, emails, cases, deadlines; contact details and
  // ID numbers removed) and writes a short summary of where the file stands. Nothing is saved here; the owner reads it
  // and chooses whether to keep it as a pinned note.
  if (body.mode === "notes_summary") {
    const cid = String(body.contact_id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(cid)) return json(req, { error: "Invalid client" }, 400);
    const cf = await clientFile(admin, cid);
    if (!cf) return json(req, { error: "Client not found." }, 404);
    if (!/## File notes|## History/.test(cf.file)) return json(req, { error: "There are no notes or history on this file yet to summarize." }, 400);
    const S = (d: string) => ({ type: "string", description: d });
    const L = (d: string) => ({ type: "array", items: { type: "string" }, description: d });
    const schema = { type: "object", additionalProperties: false, required: ["summary", "done", "waiting", "next_steps", "dates", "check"], properties: {
      summary: S("Three to five sentences: who the client is (first name only), what service, where the file stands today"),
      done: L("What has been done on the file, oldest to newest, each one short line starting with the date (YYYY-MM-DD) when known"),
      waiting: L("What the file is waiting on and from whom (client, IRCC, us), short"),
      next_steps: L("Suggested next steps for the RCIC, starting with a verb, most urgent first"),
      dates: L("Upcoming dates and deadlines that matter, as 'YYYY-MM-DD: what', soonest first"),
      check: L("Anything unclear, conflicting or missing in the notes the RCIC should check; empty if none") } };
    let msg;
    try {
      msg = await new Anthropic().beta.messages.create({
        model: MODEL, max_tokens: 6000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        output_config: { effort: "medium", format: { type: "json_schema", schema } },
        system: `You summarize a client file for the RCIC (Regulated Canadian Immigration Consultant) who runs a Canadian immigration practice.
Use only what is in the file: never invent facts, dates, numbers or decisions. Where the notes conflict, say so in "check".
Write short, plain, professional Canadian English. Refer to the client by first name only. Today is ${cf.today}.`,
        messages: [{ role: "user", content: cf.file }],
      } as any);
    } catch (e) { console.error("Claude error", e); return aiFail(req, e, "The AI could not summarize the notes. Try again."); }
    await admin.from("ai_usage").insert({ kind: "intake", user_id: caller.id, model: MODEL, input_tokens: msg.usage?.input_tokens ?? 0, output_tokens: msg.usage?.output_tokens ?? 0 });
    try { return json(req, JSON.parse((msg.content as any[]).find((b) => b.type === "text")?.text ?? "")); }
    catch { return json(req, { error: "The AI's answer could not be read. Try again." }, 502); }
  }

  // Video script (owner only): drafts the title, main message, questions to answer and content of a marketing video
  // from the owner's idea. Nothing is saved here; the owner checks it in the script editor. Follows CICC advertising rules.
  if (body.mode === "video_script") {
    const idea = String(body.idea ?? "").slice(0, 20000).trim();
    if (idea.length < 10) return json(req, { error: "Say what the video is about first." }, 400);
    const v = (body.script ?? {}) as any;
    const str = (x: any, n: number) => String(x ?? "").slice(0, n);
    const user = `WHAT THE VIDEO IS ABOUT (the RCIC's idea and notes):
${idea}`
      + `

LENGTH: ${str(body.length, 40) || "about 60 seconds"}
WHO IT IS FOR: ${str(body.audience, 300) || "people thinking of immigrating to Canada, or already in Canada"}`
      + `
PLATFORMS: ${(Array.isArray(v.platforms) ? v.platforms : []).slice(0, 10).map((p: any) => str(p, 30)).join(", ") || "-"}
LANGUAGE OF THE VIDEO: ${str(v.language, 40) || "English"}`
      + `

WHAT IS IN THE SCRIPT NOW (improve it, keep what is good):
Title: ${str(v.title, 200) || "-"}
Main message: ${str(v.main_message, 1000) || "-"}`
      + `
Questions: ${(Array.isArray(v.questions) ? v.questions : []).slice(0, 20).map((q: any) => str(q, 300)).filter(Boolean).join(" | ") || "-"}
Content: ${str(v.body, 12000) || "-"}`
      + `

TODAY: ${new Date().toLocaleDateString("en-CA", { timeZone: "America/Edmonton" })}`;
    const S = (d: string) => ({ type: "string", description: d });
    const schema = { type: "object", additionalProperties: false, required: ["title", "main_message", "questions", "body", "check"], properties: {
      title: S("Short, catchy video title (max 80 characters), no clickbait, no promises"),
      main_message: S("The one thing viewers must remember: one or two plain sentences"),
      questions: { type: "array", items: { type: "string" }, description: "3 to 6 questions the video answers, in the order they come, each a short question viewers would ask" },
      body: S("The content for the marketing person to film from: a hook line, the answer to each question in short spoken sentences, and a closing call to action with the website and phone. Plain text with blank lines between parts; label the parts (HOOK, Q1 ..., CLOSING). Fit the length."),
      check: { type: "array", items: { type: "string" }, description: "Facts the RCIC must confirm before filming (fees, processing times, eligibility rules, dates, program names that change), short; empty if none" } } };
    let msg;
    try {
      msg = await new Anthropic().beta.messages.create({
        model: MODEL, max_tokens: 8000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        output_config: { effort: "medium", format: { type: "json_schema", schema } },
        system: `You write short social media video scripts (TikTok, Instagram, Facebook, YouTube) for Graceful Immigration Consultant Inc., a Canadian
immigration consulting practice in Lethbridge, Alberta. The presenter speaks to camera. Write in the language asked, warm, clear and simple (grade 7 level),
short spoken sentences. Follow the CICC Code of Professional Conduct rules on advertising:
- No promises or guarantees of approval, visas, jobs or outcomes; no "100%", "guaranteed", "fast-track" claims; no misleading urgency ("limited time").
- Information must be accurate. Do not invent numbers, fees, processing times or rules. Where a fact may have changed, say it generally and list it in "check".
- No client stories, names or testimonials.
- It is general information, not legal advice: the closing invites viewers to book a consultation.
- End with how to reach us: gracefulimmigration.ca or (403) 915-4230, and that the consultant is an RCIC (Regulated Canadian Immigration Consultant).
Keep what the RCIC wrote when it is good, and keep to the RCIC's topic.`,
        messages: [{ role: "user", content: user }],
      } as any);
    } catch (e) { console.error("Claude error", e); return aiFail(req, e, "The AI could not draft the script. Try again."); }
    await admin.from("ai_usage").insert({ kind: "intake", user_id: caller.id, model: MODEL, input_tokens: msg.usage?.input_tokens ?? 0, output_tokens: msg.usage?.output_tokens ?? 0 });
    try { return json(req, JSON.parse((msg.content as any[]).find((b) => b.type === "text")?.text ?? "")); }
    catch { return json(req, { error: "The AI's answer could not be read. Try again." }, 502); }
  }

  // Money into file stages (owner only): for each trust deposit, payment and invoice, which stage it belongs to, from
  // when it came, what it says, the agreements, and what work was done. Asks the RCIC when it isn't sure. Nothing is saved
  // here. Returns { rows: [{ ref, stage, sure, why }], questions, summary }.
  if (body.mode === "stage_money") {
    const cid = String(body.contact_id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(cid)) return json(req, { error: "Open a client first." }, 400);
    const cf = await clientFile(admin, cid);
    if (!cf) return json(req, { error: "This client could not be found." }, 404);
    const [{ data: st }, { data: tr }, { data: pay }, { data: inv }, { data: et }, { data: sm }] = await Promise.all([
      admin.from("file_stages").select("number, name, started_on, closed_on, note").eq("contact_id", cid).order("number"),
      admin.from("trust_transactions").select("id, txn_date, type, amount, method, memo, reference").eq("contact_id", cid).order("txn_date"),
      admin.from("payments").select("id, payment_date, amount, method, memo, voided, moved_from_trust").eq("contact_id", cid).order("payment_date"),
      admin.from("invoices").select("id, number, issue_date, status, total, notes, invoice_lines(description, amount)").eq("contact_id", cid).neq("status", "void").order("issue_date"),
      admin.from("etransfers").select("received_at, amount, message, account_last4").eq("contact_id", cid).order("received_at"),
      admin.from("stage_money").select("kind, row_id, stage_no, note").eq("contact_id", cid),
    ]);
    if (!st?.length) return json(req, { error: "This file has no stages yet." }, 400);
    const set = new Map((sm ?? []).map((x: any) => [`${x.kind}:${x.row_id}`, x]));
    const rows: { ref: string; kind: string; id: string; text: string }[] = [];
    const cur = (k: string, i: string) => { const x: any = set.get(`${k}:${i}`); return x ? ` [set by the RCIC: stage ${x.stage_no}${x.note ? `, ${x.note}` : ""}]` : ""; };
    for (const t of tr ?? []) rows.push({ ref: `r${rows.length + 1}`, kind: "trust", id: t.id, text: `Trust ${t.type} ${t.txn_date} $${t.amount} ${t.method || ""} ${t.memo || ""}${cur("trust", t.id)}` });
    for (const x of pay ?? []) if (!x.voided) rows.push({ ref: `r${rows.length + 1}`, kind: "payment", id: x.id, text: `Payment ${x.payment_date} $${x.amount} ${x.method || ""}${x.moved_from_trust ? " (moved from trust)" : ""} ${x.memo || ""}${cur("payment", x.id)}` });
    for (const x of inv ?? []) rows.push({ ref: `r${rows.length + 1}`, kind: "invoice", id: x.id, text: `Invoice ${x.number || ""} ${x.issue_date} ${x.status} $${x.total}: ${(x.invoice_lines ?? []).map((l: any) => `${l.description} $${l.amount}`).join("; ")} ${x.notes || ""}${cur("invoice", x.id)}` });
    if (!rows.length) return json(req, { error: "There is no money on this file yet." }, 400);
    const answers = (Array.isArray(body.answers) ? body.answers : []).slice(0, 20).map((a: any) => `Q: ${String(a?.q ?? "").slice(0, 500)}\nA: ${String(a?.a ?? "").slice(0, 2000)}`).join("\n");
    const extra = String(body.text ?? "").slice(0, 4000).trim();
    const user = `${cf.file}\n\nFILE STAGES\n${st.map((x: any) => `Stage ${x.number}${x.name ? ` (${x.name})` : ""}: ${x.started_on} to ${x.closed_on || "now (open)"}${x.note ? ` | ${x.note}` : ""}`).join("\n")}`
      + `\n\nE-TRANSFER EMAILS\n${(et ?? []).map((x: any) => `- ${String(x.received_at).slice(0, 16)} $${x.amount} to account ending ${x.account_last4 || "?"}${x.message ? `: "${String(x.message).slice(0, 300)}"` : ""}`).join("\n") || "none"}`
      + `\n\nMONEY RECORDS\n${rows.map((r) => `${r.ref}: ${r.text}`).join("\n")}`
      + `${answers ? `\n\nTHE RCIC ANSWERED\n${answers}` : ""}${extra ? `\n\nTHE RCIC SAYS: ${extra}` : ""}\n\nSay which stage each money record belongs to.`;
    const schema = { type: "object", additionalProperties: false, required: ["summary", "rows", "questions"], properties: {
      summary: { type: "string", description: "One or two sentences for the RCIC: what each stage was paid, and what is still earned but in trust" },
      rows: { type: "array", items: { type: "object", additionalProperties: false, required: ["ref", "stage", "sure", "why"], properties: {
        ref: { type: "string", description: "The record's ref (r1, r2…)" }, stage: { type: "integer", description: "Stage number" },
        sure: { type: "boolean", description: "false when the sources don't settle it" }, why: { type: "string", description: "Short reason, e.g. 'Matches the $100 consultation fee, paid before the consultation'" } } } },
      questions: { type: "array", items: { type: "string" }, description: "Short questions for the RCIC about the records you are not sure of (at most 5); empty when everything is clear" } } };
    let msg;
    try {
      msg = await new Anthropic().beta.messages.create({
        model: MODEL, max_tokens: 6000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        output_config: { effort: "medium", format: { type: "json_schema", schema } },
        system: `You help a Canadian immigration consultant (RCIC) sort a client's money into the file's stages (stage 1, stage 2…), each a
separate piece of work with its own agreement and fees. For every money record decide the stage it pays for. Use: the date it came compared with the
stage dates (money often arrives before the next stage formally opens, as a retainer for it), the amount compared with the fees in the agreements and
invoices, the memo and e-Transfer message, and what work was done when (activity, notes, agreements). A retainer for the next service belongs to the
next stage even if it came before the previous stage was closed. Where a record was already set by the RCIC, keep it unless the RCIC's answers say
otherwise. When the sources don't settle a record, give your best guess with sure=false and ask a short, specific question (amount, date, service).
Never invent fees or services. Canadian English.`,
        messages: [{ role: "user", content: user }],
      } as any);
    } catch (e) { console.error("Claude error", e); return aiFail(req, e, "The AI could not sort the money. Try again."); }
    await admin.from("ai_usage").insert({ kind: "intake", user_id: caller.id, model: MODEL, input_tokens: msg.usage?.input_tokens ?? 0, output_tokens: msg.usage?.output_tokens ?? 0 });
    try {
      const out = JSON.parse((msg.content as any[]).find((b) => b.type === "text")?.text ?? "");
      const byRef = new Map(rows.map((r) => [r.ref, r])), max = Math.max(...st.map((x: any) => x.number));
      out.rows = (out.rows ?? []).filter((x: any) => byRef.has(x.ref) && x.stage >= 1 && x.stage <= max).map((x: any) => ({ ...x, kind: byRef.get(x.ref)!.kind, id: byRef.get(x.ref)!.id }));
      return json(req, out);
    } catch { return json(req, { error: "The AI's answer could not be read. Try again." }, 502); }
  }

  // IMM 5670 (G5 sponsorship undertaking and settlement plan), owner only: proposes the form's answers from the client
  // file, the people joined to it, and the documents and text the RCIC adds. Nothing is saved here: the RCIC reviews the
  // answers on the form page. Returns { values, summary, missing }.
  // Application information from documents (owner only): reads the client's documents (a submitted package, passport,
  // certificates, old forms) and proposes answers for one person's sections. The owner reviews and ticks each answer.
  if (body.mode === "appinfo") {
    const cid = String(body.contact_id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(cid)) return json(req, { error: "Choose the person the documents are about." }, 400);
    const { data: ct } = await admin.from("contacts").select("id, full_name, date_of_birth").eq("id", cid).maybeSingle();
    if (!ct) return json(req, { error: "This person could not be found." }, 404);
    const files = (Array.isArray(body.files) ? body.files : []).slice(0, MAX_FILES) as { name?: string; mime?: string; data?: string; text?: string }[];
    if (!files.length) return json(req, { error: "Add at least one document to read." }, 400);
    if (files.reduce((t, f) => t + String(f.data ?? "").length * 0.75 + String(f.text ?? "").length, 0) > MAX) return json(req, { error: "The files are too large together (20 MB at most). Send fewer at a time." }, 400);
    const clean = (x: unknown, n: number) => String(x ?? "").replace(/[\u0000-\u001f]/g, " ").slice(0, n);
    const secs = (Array.isArray(body.sections) ? body.sections : []).slice(0, 40).map((x: any) => ({
      key: clean(x?.key, 40).replace(/[^\w]/g, ""), title: clean(x?.title, 120), list: !!x?.list,
      fields: (Array.isArray(x?.fields) ? x.fields : []).slice(0, 60).map((f: any) => ({ k: clean(f?.k, 40).replace(/[^\w]/g, ""), label: clean(f?.label, 200), options: Array.isArray(f?.options) ? f.options.slice(0, 40).map((o: any) => clean(o, 80)) : null })).filter((f: any) => f.k),
    })).filter((x: any) => x.key && x.fields.length);
    if (!secs.length) return json(req, { error: "No questions were given." }, 400);
    const content: any[] = [];
    for (const [n, f] of files.entries()) {
      const mime = String(f.mime || ""), label = `Document ${n + 1}: ${String(f.name || "unnamed").slice(0, 120)}`;
      content.push({ type: "text", text: label });
      if (typeof f.text === "string") content.push({ type: "document", source: { type: "text", media_type: "text/plain", data: f.text.slice(0, 200000) }, title: label });
      else if (mime === "application/pdf") content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: f.data }, title: label });
      else if (/^image\/(jpeg|png|webp|gif)$/.test(mime)) content.push({ type: "image", source: { type: "base64", media_type: mime, data: f.data } });
      else return json(req, { error: `${f.name || "A file"}: this kind of file can't be read. Save it as PDF or JPG and try again.` }, 400);
    }
    const shape = secs.map((x: any) => `"${x.key}" (${x.title})${x.list ? " is a LIST of rows, each row" : ""}: { ${x.fields.map((f: any) => `"${f.k}": ${f.label}${f.options ? ` [one of: ${f.options.join(" | ")}]` : ""}`).join("; ")} }`).join("\n");
    content.push({ type: "text", text: `THE PERSON: ${clean(ct.full_name, 120)}${ct.date_of_birth ? `, born ${ct.date_of_birth}` : ""}. Role on the application: ${clean(body.role, 80) || "applicant"} (${clean(body.kit, 80) || "immigration application"}).
Documents may also be about other people (e.g. a whole family's package): use only what is about this person, or what this person declared.

QUESTIONS (section keys and field keys)
${shape}

WHAT IS ON FILE NOW (JSON, may be empty)
${JSON.stringify(body.current ?? {}).slice(0, 40000)}` });
    const schema = { type: "object", additionalProperties: false, required: ["summary", "missing", "answers_json"], properties: {
      summary: S("Two or three sentences for the RCIC: which documents you used and anything to check"),
      missing: { type: "array", items: { type: "string" }, description: "Important answers the documents do not give (at most 10)" },
      answers_json: S("One JSON object: section key -> object of field key -> answer string (list sections: section key -> array of row objects). Only answers the documents give.") } };
    let msg;
    try {
      msg = await new Anthropic().beta.messages.create({
        model: MODEL, max_tokens: 20000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        output_config: { effort: "medium", format: { type: "json_schema", schema } },
        system: `You help a Regulated Canadian Immigration Consultant (RCIC) record a client's application information from documents they already have
(IRCC forms already filled or submitted, passports, certificates, letters). The RCIC reviews and ticks every answer before anything is saved.
Rules:
- Use only what the documents say. Never guess or invent names, dates, numbers or places. Leave out anything the documents don't give.
- Answer only for the person named, using the section and field keys given. Where a field lists options, answer with one of them exactly (Yes/No questions: "Yes" or "No").
- Dates YYYY-MM-DD (YYYY-MM when only the month is given). Names as on the identity document; keep the document's spelling.
- List sections (addresses, schooling, jobs, travel, family…): one row per entry, newest first, using the field keys given.
- If a document is unreadable or about someone else, say so in the summary.
Canadian English.`,
        messages: [{ role: "user", content }],
      } as any);
    } catch (e) { console.error("Claude error", e); return aiFail(req, e, "The AI could not read the documents. Try again."); }
    await admin.from("ai_usage").insert({ kind: "intake", user_id: caller.id, model: MODEL, input_tokens: msg.usage?.input_tokens ?? 0, output_tokens: msg.usage?.output_tokens ?? 0 });
    if ((msg as any).stop_reason === "refusal") return json(req, { error: "The AI declined this request." }, 502);
    if ((msg as any).stop_reason === "max_tokens") return json(req, { error: "The answer was too long. Try again with fewer documents." }, 502);
    let raw: any;
    try {
      const out = JSON.parse((msg.content as any[]).find((b) => b.type === "text")?.text ?? "");
      raw = { summary: String(out.summary ?? ""), missing: Array.isArray(out.missing) ? out.missing.map(String).slice(0, 10) : [], a: JSON.parse(String(out.answers_json ?? "").replace(/^```(?:json)?\s*|\s*```$/g, "") || "{}") };
    } catch { return json(req, { error: "The AI's answer could not be read. Try again." }, 502); }
    // keep only the keys asked, as strings
    const answers: Record<string, any> = {};
    for (const x of secs) {
      const v = raw.a?.[x.key]; if (!v) continue;
      const pick = (o: any) => Object.fromEntries(x.fields.map((f: any) => [f.k, o?.[f.k] == null ? "" : String(o[f.k]).slice(0, 2000)]).filter(([, y]: any) => y.trim()));
      if (x.list) { const rows = (Array.isArray(v) ? v : []).slice(0, 40).map(pick).filter((r: any) => Object.keys(r).length); if (rows.length) answers[x.key] = rows; }
      else { const o = pick(v); if (Object.keys(o).length) answers[x.key] = o; }
    }
    return json(req, { summary: raw.summary, missing: raw.missing, answers });
  }

  if (body.mode === "imm5670") {
    const cid = String(body.contact_id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(cid)) return json(req, { error: "Open a client first." }, 400);
    const cf = await clientFile(admin, cid);
    if (!cf) return json(req, { error: "This client could not be found." }, 404);
    const files = (Array.isArray(body.files) ? body.files : []).slice(0, 20) as { name?: string; mime?: string; data?: string; text?: string }[];
    if (files.reduce((t, f) => t + String(f.data ?? "").length * 0.75 + String(f.text ?? "").length, 0) > MAX) return json(req, { error: "The files are too large together (20 MB at most). Send fewer at a time." }, 400);
    // the form needs the people's contact details, so they are given here (owner only, by the owner's choice)
    const { data: ppl } = await admin.from("contacts").select("full_name, file_role, date_of_birth, citizenship, email, phone, address, city, province, postal_code, country, profile")
      .or(`id.eq.${cid},file_of.eq.${cid}`);
    const people = (ppl ?? []).map((x: any) => `- ${x.full_name} (${x.file_role || "main client"}): born ${x.date_of_birth || "?"}, citizenship ${x.citizenship || "?"}, gender ${x.profile?.gender || "?"}, place of birth ${x.profile?.place_of_birth || "?"}, marital ${x.profile?.marital_status || "?"}, address ${[x.address, x.city, x.province, x.postal_code, x.country].filter(Boolean).join(", ") || "?"}, phone ${x.phone || "?"}, email ${x.email || "?"}`).join("\n");
    const content: any[] = [];
    for (const [n, f] of files.entries()) {
      const mime = String(f.mime || ""), label = `Document ${n + 1}: ${String(f.name || "unnamed").slice(0, 120)}`;
      content.push({ type: "text", text: label });
      if (typeof f.text === "string") content.push({ type: "document", source: { type: "text", media_type: "text/plain", data: f.text.slice(0, 200000) }, title: label });
      else if (mime === "application/pdf") content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: f.data }, title: label });
      else if (/^image\/(jpeg|png|webp|gif)$/.test(mime)) content.push({ type: "image", source: { type: "base64", media_type: mime, data: f.data } });
      else return json(req, { error: `${f.name || "A file"}: this kind of file can't be read. Save it as PDF or JPG and try again.` }, 400);
    }
    const needs = (Array.isArray(body.needs) ? body.needs : []).slice(0, 40).map((x: any, i: number) => `${i}: ${String(x).slice(0, 120)}`).join("\n");
    const text = String(body.text ?? "").slice(0, 100000).trim(), ask = String(body.instruction ?? "").slice(0, 4000).trim();
    content.push({ type: "text", text: `${cf.file}\n\nPEOPLE ON THIS FILE (with contact details for the form)\n${people}\n\nSETTLEMENT NEEDS (section D, by index)\n${needs}\n\nCURRENT ANSWERS (JSON)\n${JSON.stringify(body.values ?? {}).slice(0, 60000)}\n${text ? `\nTEXT THE RCIC PASTED\n"""\n${text}\n"""\n` : ""}${ask ? `\nTHE RCIC ASKS: ${ask}\n` : ""}\nReturn the complete set of answers for IMM 5670.` });
    // the answers' shape, shown to the AI as a template (a nested schema this large is too complex for strict structured output)
    const SHAPE = `{
  "members": [ { "family": "", "given": "", "dob": "YYYY-MM-DD", "uci": "", "rel": "relationship to the principal applicant, if any", "address": "number and street", "apt": "", "city": "", "province": "AB", "postal": "", "home": "home phone digits", "cell": "business or cell phone digits", "email": "", "amount": "personal income contribution, whole dollars" } ],
  "pa": { "family": "", "given": "", "dob": "YYYY-MM-DD", "sex": "F | M | X", "birthplace": "City, Country", "marital": "Annulled Marriage | Common-Law | Divorced | Legally Separated | Married | Single | Widowed", "cit": "country", "cit2": "other citizenship or empty" },
  "fam": [ { same fields as "pa", plus "rel": "1 spouse or common-law partner | 2 child under 22 | 3 child 22 or older | 4 grandchild", "acc": "yes (accompanying) | no", "why": "for a child 22 or older: why included as a dependant" } ],
  "linked": [ { "name": "other principal applicant's family and given names", "dob": "YYYY-MM-DD", "app_no": "" } ],
  "needs": [ { "on": true, "who": "member(s) responsible and short details", "why_not": "if not provided: why it does not apply" } ],
  "start": { "household": "", "furniture": "", "linens": "", "food": "", "clothing": "", "utility": "", "school": "" },
  "monthly": { "basic": "", "shelter": "", "transit": "", "comms": "" },
  "inkind": { "shelter": "", "furniture": "", "clothing": "", "household": "", "linens": "", "school": "", "food": "" },
  "trust": "funds held in trust, whole dollars", "trust_expl": "how the trust funds were obtained",
  "bvor": false, "bvor_profile": "BVOR profile number, only for a Blended Visa Office-Referred case",
  "housing_plan": "D.1: housing arrangements: temporary housing at first (where, for how long, rooms, who else lives there), then the permanent housing (type, rent including utilities, who signs the lease, furnishing)",
  "housing_address": "D.2: address of the planned housing, if known (say so if the permanent address is not known yet)",
  "housing_backup": "D.3: the back-up plan if the first housing plan does not work"
}`;
    const schema = { type: "object", additionalProperties: false, required: ["summary", "missing", "values_json"], properties: {
      summary: { type: "string", description: "Two or three sentences for the RCIC: what you used and anything to check" },
      missing: { type: "array", items: { type: "string" }, description: "Important answers still missing (at most 10)" },
      values_json: { type: "string", description: "The complete answers as one JSON object in exactly the shape given (empty string for unknown values)" } } };
    let msg;
    try {
      msg = await new Anthropic().beta.messages.create({
        model: MODEL, max_tokens: 16000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        output_config: { effort: "medium", format: { type: "json_schema", schema } },
        system: `You help a Regulated Canadian Immigration Consultant (RCIC) prepare IRCC form IMM 5670, the Sponsorship Undertaking and Settlement
Plan for a Group of Five (G5) privately sponsoring refugees. You return the complete set of answers; the RCIC reviews every answer before the form is filled.
Rules:
- Use only facts in the client file, the people on the file, the documents and the RCIC's text. Never invent names, dates, amounts or addresses.
- Keep each current answer unless the sources give a better or more complete one; fill blanks the sources answer; leave the rest empty and list important gaps in "missing".
- The principal applicant is the refugee being sponsored (usually the main client); group members are the sponsors in Canada. Do not put the refugee among the members.
- Names exactly as on identity documents; family names in capitals. Dates YYYY-MM-DD. Phones as digits. Amounts as whole dollars, digits only.
- Settlement needs: return exactly one entry per index given. Mark a need as provided when the plan or the RCIC says so, with the responsible member(s) in "who";
  keep current ticks unless told otherwise. Never claim a support is arranged when the sources don't say so.
- Costs: only amounts the sources give. Do not estimate.
- "values_json" is one JSON object in this shape (members, fam, linked and needs are lists; "needs" has exactly one entry per settlement need index):
${SHAPE}
Canadian English.`,
        messages: [{ role: "user", content }],
      } as any);
    } catch (e) { console.error("Claude error", e); return aiFail(req, e, "The AI could not prepare the answers. Try again."); }
    await admin.from("ai_usage").insert({ kind: "intake", user_id: caller.id, model: MODEL, input_tokens: msg.usage?.input_tokens ?? 0, output_tokens: msg.usage?.output_tokens ?? 0 });
    if ((msg as any).stop_reason === "refusal") return json(req, { error: "The AI declined this request. Try again with different wording." }, 502);
    if ((msg as any).stop_reason === "max_tokens") return json(req, { error: "The answer was too long. Try again with fewer documents." }, 502);
    try {
      const out = JSON.parse((msg.content as any[]).find((b) => b.type === "text")?.text ?? "");
      const values = JSON.parse(String(out.values_json ?? "").replace(/^```(?:json)?\s*|\s*```$/g, ""));
      return json(req, { summary: out.summary, missing: out.missing, values });
    } catch { return json(req, { error: "The AI's answer could not be read. Try again." }, 502); }
  }

  // Client summary (owner only): drafts or redrafts the assessment summary letter the client receives, from the client's
  // whole file and the RCIC's Assess case conversation and decision. Returns { subject, body, notes }; nothing is sent here.
  if (body.mode === "summary") {
    const cid = String(body.contact_id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(cid)) return json(req, { error: "Open a client first." }, 400);
    const cf = await clientFile(admin, cid);
    if (!cf) return json(req, { error: "This client could not be found." }, 404);
    const { data: org } = await admin.from("org_settings").select("business_name, rcic_name").eq("id", 1).single();
    let conv = "";
    const aid = String(body.assessment_id ?? "");
    if (/^[0-9a-f-]{36}$/i.test(aid)) {
      const { data: a } = await admin.from("case_assessments").select("title, decision, messages").eq("id", aid).eq("contact_id", cid).maybeSingle();
      if (a) conv = `RCIC'S CASE ASSESSMENT ("${a.title}")\n${a.decision ? `Direction decided by the RCIC: ${a.decision}\n` : ""}`
        + (Array.isArray(a.messages) ? a.messages : []).slice(-30).map((m: any) => `${m.role === "user" ? "RCIC" : "Advisor"}: ${String(m.content ?? "").slice(0, 12000)}`).join("\n\n").slice(0, 120000);
    }
    const draft = body.draft && (body.draft.subject || body.draft.body) ? `CURRENT DRAFT\nSubject: ${String(body.draft.subject ?? "").slice(0, 300)}\n${String(body.draft.body ?? "").slice(0, 30000)}` : "";
    const ask = String(body.instruction ?? "").slice(0, 4000).trim();
    const lang = String(body.language ?? "").slice(0, 40).trim();
    const sign = `${org?.rcic_name ?? ""}\nRegulated Canadian Immigration Consultant\n${org?.business_name ?? ""}`.trim();
    const schema = { type: "object", additionalProperties: false, required: ["subject", "body", "notes"], properties: {
      subject: { type: "string", description: "Email subject, short" },
      body: { type: "string", description: "The full letter as plain text (no Markdown symbols), ready to send" },
      notes: { type: "string", description: "One to three short lines for the RCIC only: anything to check before sending (facts you were unsure of, dates to confirm). Empty if none." } } };
    let msg;
    try {
      msg = await new Anthropic().beta.messages.create({
        model: MODEL, max_tokens: 16000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        thinking: { type: "adaptive" }, output_config: { effort: "medium", format: { type: "json_schema", schema } },
        system: `You draft the assessment summary letter that a Regulated Canadian Immigration Consultant (RCIC) sends to a client by email after
assessing their case. The RCIC reviews and edits it before sending.
Write to the client in warm, clear, plain English (Grade 6-8 reading level; many clients speak English as a second language), short paragraphs,
simple headings in plain text (e.g. "What we discussed"), and "-" bullets where lists help. No Markdown symbols such as ** or #.
Cover, in this order and only where the file supports it: a greeting with the client's first name ("Dear ${cf.first},"); what we looked at and the
client's goal; our assessment of their situation; the recommended option and why; other options considered and why they are not recommended now;
risks or weak points and how we plan to address them; important dates and deadlines; next steps (for the client and for us); documents and
information we need from them; fees only if they are written in the file; an invitation to ask questions.
Rules: use only facts in the client file and the RCIC's assessment; follow the direction the RCIC decided; never invent dates, fees, processing times or
promises; never guarantee an outcome (decisions are made by IRCC); say "we will confirm" where something is still open. Do not mention the AI or the
internal assessment conversation. Never use placeholders such as [date]; leave out what you don't know and mention it in "notes".
End with "Warm regards," then:
${sign}
${lang && !/^english$/i.test(lang) ? `Write the whole letter in ${lang} (natural, respectful), keeping names, dates, amounts and IRCC terms exact; write "notes" in English.` : ""}`,
        messages: [{ role: "user", content: `${cf.file}\n\n${conv || "(No Assess case conversation was chosen: base the summary on the file.)"}\n\n${draft}\n\n${ask ? `THE RCIC ASKS: ${ask}` : draft ? "Improve this draft." : "Draft the summary letter."}` }],
      } as any);
    } catch (e) { console.error("Claude error", e); return aiFail(req, e, "The AI could not draft the summary. Try again."); }
    await admin.from("ai_usage").insert({ kind: "intake", user_id: caller.id, model: MODEL, input_tokens: msg.usage?.input_tokens ?? 0, output_tokens: msg.usage?.output_tokens ?? 0 });
    if ((msg as any).stop_reason === "refusal") return json(req, { error: "The AI declined to draft this. Try again with different wording." }, 502);
    try { return json(req, JSON.parse((msg.content as any[]).find((b) => b.type === "text")?.text ?? "")); }
    catch { return json(req, { error: "The AI's answer could not be read. Try again." }, 502); }
  }

  // Small owner-only helpers: translate a client message, a case risk check, and questions about the practice's numbers.
  if (["translate", "risk", "ask"].includes(body.mode)) {
    const S = (d: string) => ({ type: "string", description: d });
    const spec: Record<string, { system: string; schema: any; text: string; tokens: number }> = {
      translate: {
        system: `You translate messages from a Canadian immigration consultancy to its clients. Keep the meaning, warmth and every date, amount, link and
reference number exactly. Use simple, natural, respectful language that a native speaker would use. Do not add anything.`,
        schema: { type: "object", additionalProperties: false, required: ["subject", "body"], properties: { subject: S("Translated subject"), body: S("Translated message") } },
        text: `Translate into ${String(body.language ?? "").slice(0, 40)}.\n\nSubject: ${String(body.subject ?? "").slice(0, 300)}\n\nMessage:\n${String(body.body ?? "").slice(0, 12000)}`, tokens: 6000 },
      risk: {
        system: `You review a Canadian immigration file for an RCIC before it is filed with IRCC, like an experienced senior consultant. Look for common refusal
reasons for this application type (eligibility, insufficient evidence, relationship genuineness, funds, ties, admissibility, misrepresentation risk,
incomplete forms, missing translations, expired documents, deadlines). Be specific and practical; never invent facts that are not in the file.
Say "verify on canada.ca" for anything that depends on current rules.`,
        schema: { type: "object", additionalProperties: false, required: ["level", "summary", "risks", "missing", "next"], properties: {
          level: { type: "string", enum: ["low", "medium", "high"] }, summary: S("Two sentences"),
          risks: { type: "array", items: { type: "object", additionalProperties: false, required: ["issue", "why", "fix"], properties: { issue: S("The risk"), why: S("Why IRCC may refuse or question it"), fix: S("What to do") } } },
          missing: { type: "array", items: { type: "string" }, description: "Documents or information still missing" },
          next: { type: "array", items: { type: "string" }, description: "The next 3-5 steps, in order" } } },
        text: `Case file (JSON):\n${JSON.stringify(body.file ?? {}).slice(0, 60000)}\n\nReview it.`, tokens: 8000 },
      ask: {
        system: `You answer the owner's questions about their immigration practice using ONLY the practice figures given (JSON, already summarised, no client
names). Be concise: a direct answer first, then the numbers behind it, then one practical suggestion if useful. If the figures can't answer the
question, say what is missing. Amounts are CAD. Use simple Markdown (bold, bullets).`,
        schema: { type: "object", additionalProperties: false, required: ["answer"], properties: { answer: S("Markdown answer") } },
        text: `Today: ${new Date().toLocaleDateString("en-CA", { timeZone: "America/Edmonton" })}\nPractice figures (JSON):\n${JSON.stringify(body.data ?? {}).slice(0, 60000)}\n\nQuestion: ${String(body.question ?? "").slice(0, 1000)}`, tokens: 4000 },
    };
    const sp = spec[body.mode];
    let msg;
    try {
      msg = await new Anthropic().beta.messages.create({
        model: MODEL, max_tokens: sp.tokens, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        output_config: { effort: "medium", format: { type: "json_schema", schema: sp.schema } }, system: sp.system,
        messages: [{ role: "user", content: sp.text }],
      } as any);
    } catch (e) { console.error("Claude error", e); return aiFail(req, e, "The AI could not answer. Try again."); }
    await admin.from("ai_usage").insert({ kind: "intake", user_id: caller.id, model: MODEL, input_tokens: msg.usage?.input_tokens ?? 0, output_tokens: msg.usage?.output_tokens ?? 0 });
    try { return json(req, JSON.parse((msg.content as any[]).find((b) => b.type === "text")?.text ?? "")); }
    catch { return json(req, { error: "The AI's answer could not be read. Try again." }, 502); }
  }

  // Document check: what each client document is, whether it is usable (expired, pages missing, not translated, unclear),
  // which checklist item it fits, and what is still missing from the checklist.
  if (body.mode === "doccheck") {
    const docs = (Array.isArray(body.files) ? body.files : []).slice(0, MAX_FILES) as { name?: string; mime?: string; data?: string; text?: string }[];
    if (!docs.length) return json(req, { error: "Add the client's documents." }, 400);
    if (docs.reduce((t, f) => t + String(f.data ?? "").length * 0.75 + String(f.text ?? "").length, 0) > MAX) return json(req, { error: "The files are too large together (20 MB at most). Send fewer at a time." }, 400);
    const content: any[] = [];
    for (const [n, f] of docs.entries()) {
      const mime = String(f.mime || ""), label = `File ${n + 1}: ${String(f.name || "unnamed").slice(0, 120)}`;
      content.push({ type: "text", text: label });
      if (typeof f.text === "string") content.push({ type: "document", source: { type: "text", media_type: "text/plain", data: f.text.slice(0, 200000) }, title: label });
      else if (mime === "application/pdf") content.push({ type: "document", source: { type: "base64", media_type: mime, data: f.data }, title: label });
      else if (/^image\/(jpeg|png|webp|gif)$/.test(mime)) content.push({ type: "image", source: { type: "base64", media_type: mime, data: f.data } });
      else return json(req, { error: `${f.name || "A file"}: save it as PDF or JPG and try again.` }, 400);
    }
    const checklist = (Array.isArray(body.checklist) ? body.checklist : []).map((x: unknown) => String(x).slice(0, 200)).slice(0, 120);
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Edmonton" });
    content.push({ type: "text", text: `Today: ${today}. Application: ${String(body.application ?? "not given").slice(0, 200)}.\n${checklist.length ? `Document checklist for this file:\n${checklist.map((c: string) => `- ${c}`).join("\n")}` : "No checklist given: judge each document on its own."}\n\nCheck each file.` });
    const schema = { type: "object", additionalProperties: false, required: ["documents", "missing", "summary"], properties: {
      summary: { type: "string", description: "Two or three plain sentences for the RCIC" },
      missing: { type: "array", items: { type: "string" }, description: "Checklist items not covered by any file (empty if no checklist)" },
      documents: { type: "array", items: { type: "object", additionalProperties: false, required: ["file", "looks_like", "person", "checklist_item", "status", "problems", "expires"], properties: {
        file: { type: "integer", description: "File number" }, looks_like: { type: "string", description: "What the document is, e.g. 'Passport bio page (Eritrea)'" },
        person: { type: "string", description: "Whose document it is, as written on it; empty if not shown" },
        checklist_item: { type: "string", description: "The checklist item it fits, exactly as written in the checklist; empty if none" },
        status: { type: "string", enum: ["ok", "problem", "unclear"] },
        problems: { type: "array", items: { type: "string" }, description: "e.g. expired, expires within 6 months, pages missing, not in English or French and no certified translation, blurry or cut off, name differs from other documents, unsigned, wrong form version" },
        expires: { type: "string", description: "Expiry date YYYY-MM-DD if shown, else empty" } } } } } };
    let msg;
    try {
      msg = await new Anthropic().beta.messages.create({
        model: MODEL, max_tokens: 12000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        output_config: { effort: "medium", format: { type: "json_schema", schema } },
        system: `You check client documents for an RCIC (Canadian immigration consultant) before an IRCC application is filed. For each file say what it is,
whose it is, which checklist item it fits, and any problem IRCC would care about: expired or expiring within 6 months (passports, permits),
pages missing (passports need all pages with stamps when asked; bank statements need every page), not in English or French without a certified translation
and translator's affidavit, unreadable or cut-off scans, names or dates that differ between documents, missing signatures, or an outdated IRCC form version.
Be factual and short. Never invent details that are not visible.`,
        messages: [{ role: "user", content }],
      } as any);
    } catch (e) { console.error("Claude error", e); return aiFail(req, e, "The AI could not check the documents. Try again."); }
    await admin.from("ai_usage").insert({ kind: "intake", user_id: caller.id, model: MODEL, input_tokens: msg.usage?.input_tokens ?? 0, output_tokens: msg.usage?.output_tokens ?? 0 });
    try { return json(req, JSON.parse((msg.content as any[]).find((b) => b.type === "text")?.text ?? "")); }
    catch { return json(req, { error: "The AI's answer could not be read. Try again." }, 502); }
  }

  // Call-history screenshots → a list of calls (nothing is saved here; the owner reviews them in the Call Log)
  if (body.mode === "calls") {
    const imgs = (Array.isArray(body.files) ? body.files : []).slice(0, MAX_FILES) as { name?: string; mime?: string; data?: string }[];
    if (!imgs.length) return json(req, { error: "Add a screenshot of the call history." }, 400);
    if (imgs.reduce((t, f) => t + String(f.data ?? "").length * 0.75, 0) > MAX) return json(req, { error: "The screenshots are too large together. Send fewer at a time." }, 400);
    const content: any[] = [];
    for (const [n, f] of imgs.entries()) {
      const mime = String(f.mime || "");
      if (mime === "application/pdf") content.push({ type: "document", source: { type: "base64", media_type: mime, data: f.data }, title: `Screenshot ${n + 1}` });
      else if (/^image\/(jpeg|png|webp|gif)$/.test(mime)) content.push({ type: "text", text: `Screenshot ${n + 1}` }, { type: "image", source: { type: "base64", media_type: mime, data: f.data } });
      else return json(req, { error: `${f.name || "A file"}: use a screenshot (PNG or JPG).` }, 400);
    }
    const now = new Date(), today = now.toLocaleDateString("en-CA", { timeZone: "America/Edmonton" });
    const time = now.toLocaleTimeString("en-CA", { timeZone: "America/Edmonton", hour: "2-digit", minute: "2-digit", hour12: false });
    const weekday = now.toLocaleDateString("en-CA", { timeZone: "America/Edmonton", weekday: "long" });
    content.push({ type: "text", text: `Now: ${weekday} ${today} ${time} (Alberta). ${String(body.note ?? "").slice(0, 500)}\nList every call shown in the screenshots.` });
    const schema = { type: "object", additionalProperties: false, required: ["calls", "warnings"], properties: {
      warnings: { type: "string", description: "Anything unclear (cut-off rows, unreadable times, dates you had to guess); empty if none" },
      calls: { type: "array", items: { type: "object", additionalProperties: false, required: ["when", "date_guessed", "number", "name", "direction", "status", "channel", "duration_sec", "count"], properties: {
        when: { type: "string", description: "Local Alberta date and time, YYYY-MM-DDTHH:MM" },
        date_guessed: { type: "boolean", description: "true if the screenshot did not show the date clearly and you inferred it" },
        number: { type: "string", description: "Phone number as shown, digits with + and country code if shown; empty if only a name is shown" },
        name: { type: "string", description: "Contact name or label shown (e.g. a saved name, 'Spam risk', a city); empty if none" },
        direction: { type: "string", enum: ["inbound", "outbound"] },
        status: { type: "string", enum: ["answered", "missed", "voicemail", "outgoing"], description: "outgoing for calls we made; missed for missed/declined/unanswered incoming" },
        channel: { type: "string", enum: ["phone", "whatsapp", "teams", "messenger", "other"] },
        duration_sec: { type: "integer", description: "Call length in seconds if shown, else 0" },
        count: { type: "integer", description: "If one row stands for several calls, e.g. '(3)', how many; else 1" } } } } } };
    let msg;
    try {
      msg = await new Anthropic().beta.messages.create({
        model: MODEL, max_tokens: 16000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        output_config: { effort: "medium", format: { type: "json_schema", schema } },
        system: `You read screenshots of a phone's call history (iPhone Recents, Android Phone app, WhatsApp, Teams) for an immigration consultant in Lethbridge, Alberta.
Return one entry per row. Rules:
- Direction and status from the icons and colours: red names or a missed-call icon = missed incoming; an outgoing arrow or "Outgoing" = outbound (status outgoing);
  "Incoming" or a normal incoming row = answered; "Voicemail" = voicemail. iPhone shows outgoing calls with a small phone-arrow icon under the name.
- Dates: phones show "Yesterday", a weekday ("Monday") for the last week, or a date. Work out the real date from "Now". A time alone means today.
  If a row shows only a date and no time, use 12:00 and set date_guessed true. Never invent a number that isn't shown.
- If the same screenshot rows appear in two screenshots (overlap), list them once.
- Keep the number exactly as shown (with +1 or +251 etc. if shown).`,
        messages: [{ role: "user", content }],
      } as any);
    } catch (e) { console.error("Claude error", e); return aiFail(req, e, "The AI could not read the screenshots. Try again."); }
    await admin.from("ai_usage").insert({ kind: "intake", user_id: caller.id, model: MODEL, input_tokens: msg.usage?.input_tokens ?? 0, output_tokens: msg.usage?.output_tokens ?? 0 });
    try { return json(req, JSON.parse((msg.content as any[]).find((b) => b.type === "text")?.text ?? "")); }
    catch { return json(req, { error: "The AI's answer could not be read. Try again." }, 502); }
  }

  const text = String(body.text ?? "").slice(0, 60000).trim();
  // Files: PDFs and photos as they are; Word, Excel, emails and other text already turned into text by the browser
  const files = (Array.isArray(body.files) ? body.files : body.file ? [body.file] : []).slice(0, MAX_FILES) as { name?: string; mime?: string; data?: string; text?: string }[];
  if (!text && !files.length) return json(req, { error: "Add a file or paste an email." }, 400);
  const total = files.reduce((t, f) => t + String(f.data ?? "").length * 0.75 + String(f.text ?? "").length, 0);
  if (total > MAX) return json(req, { error: "The files are too large together (20 MB at most). Send fewer at a time." }, 400);
  const blocks: any[] = [];
  for (const [n, f] of files.entries()) {
    const mime = String(f.mime || ""), label = `File ${n + 1}: ${String(f.name || "unnamed").slice(0, 120)}`;
    blocks.push({ type: "text", text: label });
    if (typeof f.text === "string") blocks.push({ type: "document", source: { type: "text", media_type: "text/plain", data: f.text.slice(0, 200000) }, title: label });
    else if (mime === "application/pdf") blocks.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: f.data }, title: label });
    else if (/^image\/(jpeg|png|webp|gif)$/.test(mime)) blocks.push({ type: "image", source: { type: "base64", media_type: mime, data: f.data } });
    else return json(req, { error: `${f.name || "A file"}: this kind of file can't be read. Save it as PDF or JPG and try again.` }, 400);
  }

  // What the dashboard knows, so Claude can match the client and case
  const [{ data: cs }, { data: ks }] = await Promise.all([
    admin.from("contacts").select("id, full_name, email, phone, citizenship, stage").order("created_at", { ascending: false }).limit(600),
    admin.from("cases").select("id, contact_id, case_number, title, application_type, status, uci, ircc_file_number, visa_office").order("created_at", { ascending: false }).limit(800),
  ]);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Edmonton" });
  const hint = body.contact_id ? `\nThe RCIC says this is about client id ${String(body.contact_id).slice(0, 40)}.` : "";
  const ctx = `Today: ${today} (Alberta).${hint}\n\nClients (id | name | email | phone | citizenship | stage):\n${(cs ?? []).map((c: any) => `${c.id} | ${c.full_name} | ${c.email ?? ""} | ${c.phone ?? ""} | ${c.citizenship ?? ""} | ${c.stage}`).join("\n")}
\nCases (id | client id | number | type | title | status | UCI | application no. | visa office):\n${(ks ?? []).map((k: any) => `${k.id} | ${k.contact_id} | ${k.case_number} | ${k.application_type ?? ""} | ${k.title ?? ""} | ${k.status} | ${k.uci ?? ""} | ${k.ircc_file_number ?? ""} | ${k.visa_office ?? ""}`).join("\n")}`;
  blocks.push({ type: "text", text: `${ctx}\n\n${text ? `Pasted email / text:\n"""\n${text}\n"""\n\n` : ""}${files.length ? `${files.length} file(s) are attached above.\n` : ""}Read it and propose the dashboard actions.` });

  const client = new Anthropic();
  let msg;
  try {
    msg = await client.beta.messages.create({
      model: MODEL, max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      output_config: { effort: "medium", format: { type: "json_schema", schema } },
      system: SYSTEM, messages: [{ role: "user", content: blocks }],
    } as any);
  } catch (e) {
    console.error("Claude error", e);
    return aiFail(req, e, "The AI could not read this. Try again.");
  }
  await admin.from("ai_usage").insert({ kind: "intake", user_id: caller.id, model: MODEL, input_tokens: msg.usage?.input_tokens ?? 0, output_tokens: msg.usage?.output_tokens ?? 0 });
  const out = (msg.content as any[]).find((b) => b.type === "text")?.text ?? "";
  let result;
  try { result = JSON.parse(out); } catch { return json(req, { error: "The AI's answer could not be read. Try again." }, 502); }
  // Only ids that exist, and a case that belongs to that client
  const contact = (cs ?? []).find((c: any) => c.id === result.contact_id) ?? null;
  const kase = contact ? (ks ?? []).find((k: any) => k.id === result.case_id && k.contact_id === contact.id) ?? null : null;
  result.contact_id = contact?.id ?? ""; result.case_id = kase?.id ?? "";
  return json(req, result);
});
