// AI Agent (owner only). Reads the practice's records and PROPOSES actions; it changes nothing on its own.
// Every proposal carries the full reasoning and the evidence (each record it relied on, with date and a link), and waits
// in the owner's approval queue. Approving one carries out exactly that change; rejecting it records the reason.
// Only the owner's account is accepted (two-step sign-in, checked on the server), by the owner's decision.
// Client content is sent to the AI provider (Anthropic) for the review; token counts are logged, the content is not stored
// except the proposals themselves. Every read, proposal and decision goes to agent_log.
//   action "review_case" {case_id}: reads one case file and proposes tasks, deadlines, notes and timeline stages.
//   action "decide" {id, approve, note?, payload?}: the owner's decision on one proposal (payload = the owner's edits).
//   action "scan_mail": reads new emails in the chosen company mailboxes (every 15 minutes by cron, or "Check email now").
//     Each email is matched to a client without AI first (sender address, our numbers, IRCC numbers); bulk mail is not
//     sent to the AI. The AI summarises, flags and proposes: link the email to the client file, deadlines, tasks, a reply.
import Anthropic from "npm:@anthropic-ai/sdk";
import { adminClient, callerProfile, corsHeaders, escapeHtml, isCompanyEmail, json } from "../_shared/common.ts";
import { graph, graphConfigured, graphReply } from "../_shared/m365.ts";

const MODEL = Deno.env.get("AI_STAFF_MODEL") ?? "claude-opus-5-5";
const DL_KINDS = ["ircc_letter", "medical", "biometrics", "passport", "imm5744", "status_check", "court", "internal", "agreement_end", "other"];
const FLOW = ["open", "in_progress", "submitted", "decision_pending"];
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Edmonton" });
const cut = (x: unknown, n: number) => String(x ?? "").replace(/\s+\n/g, "\n").slice(0, n);
const d10 = (x: unknown) => String(x ?? "").slice(0, 10);

function aiFail(req: Request, e: unknown) {
  if (e instanceof Anthropic.AuthenticationError) return json(req, { error: "The AI key is not valid any more. Create a new key at console.anthropic.com and save it in Supabase (ANTHROPIC_API_KEY)." }, 503);
  if (e instanceof Anthropic.RateLimitError) return json(req, { error: "The AI is busy right now. Try again in a minute." }, 429);
  if (/credit balance|billing/i.test(String((e as any)?.message ?? ""))) return json(req, { error: "The AI account has no credit left. Add credit at console.anthropic.com (Settings, Billing)." }, 402);
  return json(req, { error: "The agent could not finish the review. Try again." }, 502);
}

// One AI call with structured output. If the answer can't be read it tries once more in a simpler way, and otherwise
// says why (stop reason), so a failure is never silent.
async function askAI(admin: any, userId: string | null, system: string, content: string, schema: unknown, effort: string):
  Promise<{ out?: any; thrown?: unknown; error?: string }> {
  const client = new Anthropic();
  let why = "";
  for (const attempt of [0, 1]) {
    let msg: any;
    try {
      msg = attempt === 0
        ? await client.beta.messages.stream({ model: MODEL, max_tokens: 32000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
            thinking: { type: "adaptive" }, output_config: { effort, format: { type: "json_schema", schema } }, system, messages: [{ role: "user", content }] } as any).finalMessage()
        : await client.messages.stream({ model: MODEL, max_tokens: 32000,
            output_config: { effort: "medium", format: { type: "json_schema", schema } }, system, messages: [{ role: "user", content }] } as any).finalMessage();
    } catch (e) { console.error("Claude error", attempt, e); if (attempt === 1) return { thrown: e }; why = String((e as any)?.message ?? e).slice(0, 200); continue; }
    await admin.from("ai_usage").insert({ kind: "agent", user_id: userId, model: String(msg.model ?? MODEL), input_tokens: msg.usage?.input_tokens ?? 0, output_tokens: msg.usage?.output_tokens ?? 0 });
    if (msg.stop_reason === "refusal") {   // say which kind, so it can be put right (e.g. reasoning_extraction = our wording)
      const d = msg.stop_details ?? {};
      console.error("agent refusal", attempt, msg.id, JSON.stringify(d));
      return { error: `The AI service declined this request (category: ${d.category ?? "not given"}${d.explanation ? `; ${String(d.explanation).slice(0, 200)}` : ""}). Nothing was changed.` };
    }
    const text = ((msg.content ?? []) as any[]).filter((b) => b.type === "text").map((b) => b.text).join("");
    try { return { out: JSON.parse(text) }; } catch {
      why = `stop reason ${msg.stop_reason}; ${(msg.content ?? []).map((b: any) => b.type).join(", ") || "no content"}; ${msg.usage?.output_tokens ?? 0} tokens out`;
      console.error("agent answer unreadable", attempt, why, text.slice(0, 300));
    }
  }
  return { error: `The agent's answer could not be read (${why}). Try again.` };
}

type Ref = { source: string; label: string; date: string; link: string };

// One case, as numbered records the AI must cite. Contact details and ID numbers are left out: the review doesn't need them.
async function caseFile(admin: any, caseId: string, money: boolean) {
  const one = async (p: PromiseLike<any>) => { try { const r = await p; return r.data ?? null; } catch { return null; } };
  const cs = await one(admin.from("cases").select("*").eq("id", caseId).maybeSingle());
  if (!cs) return null;
  const cid = cs.contact_id;
  const [ct, cls, dls, tasks, notes, acts, docs, invs] = await Promise.all([
    one(admin.from("contacts").select("id, full_name, date_of_birth, citizenship, country, province, location, status_in_canada, language, services").eq("id", cid).maybeSingle()),
    one(admin.from("case_checklists").select("id, name, stage, case_checklist_items(id, section, label, required, status, note, done_at)").eq("case_id", caseId)),
    one(admin.from("deadlines").select("id, title, due_on, kind, owner, done, note, created_at").eq("contact_id", cid).order("due_on").limit(40)),
    one(admin.from("tasks").select("id, title, details, due_date, priority, done, created_at").eq("contact_id", cid).eq("done", false).order("due_date").limit(40)),
    one(admin.from("notes").select("id, body, created_at").eq("contact_id", cid).order("created_at", { ascending: false }).limit(40)),
    one(admin.from("activities").select("id, type, direction, subject, body, outcome, occurred_at").eq("contact_id", cid).order("occurred_at", { ascending: false }).limit(60)),
    one(admin.from("client_documents").select("id, name, category, doc_type, created_at, case_id, checklist_item_id").eq("contact_id", cid).order("created_at", { ascending: false }).limit(150)),
    money ? one(admin.from("invoices").select("id, number, issue_date, status, total, balance").eq("contact_id", cid).neq("status", "void").order("issue_date")) : Promise.resolve(null),
  ]);
  const refs: Record<string, Ref> = {};
  const caseLink = `#/cases/${caseId}`;
  let n = 0;
  const tag = (p: string, r: Ref) => { const k = `${p}${++n}`; refs[k] = r; return `[${k}]`; };
  const first = String(ct?.full_name ?? "").trim().split(/\s+/)[0] || "the client";
  let t = `CASE FILE (today ${today()}, Alberta)\n`;
  t += `${tag("C", { source: "Case", label: `Case ${cs.case_number}`, date: d10(cs.opened_on || cs.created_at), link: caseLink })} Case ${cs.case_number}: ${cs.application_type || ""} · ${cs.title || ""}\n`
    + `  status ${cs.status}; opened ${d10(cs.opened_on || cs.created_at)}${cs.submitted_on ? `; submitted ${cs.submitted_on}` : ""}${cs.decision_on ? `; decision ${cs.decision_on}` : ""}`
    + `${cs.visa_office ? `; office ${cs.visa_office}` : ""}${cs.ircc_status ? `; IRCC status "${cut(cs.ircc_status, 200)}" (checked ${cs.ircc_checked_on || "?"})` : ""}`
    + `${cs.next_action ? `; next action "${cut(cs.next_action, 200)}"${cs.next_action_on ? ` by ${cs.next_action_on}` : ""}` : ""}${cs.deadline ? `; case deadline ${cs.deadline}` : ""}\n`
    + (cs.description ? `  description: ${cut(cs.description, 2000)}\n` : "");
  for (const m of Array.isArray(cs.milestones) ? cs.milestones : []) t += `${tag("M", { source: "Timeline stage", label: m.label, date: m.date || "", link: caseLink })} Own stage "${cut(m.label, 80)}" after ${m.after} ${m.date || ""} ${m.done ? "done" : "to come"}\n`;
  if (ct) t += `${tag("P", { source: "Client", label: first, date: "", link: `#/contacts/${cid}` })} Client ${first}: citizenship ${ct.citizenship || "?"}; lives ${ct.country || "?"} ${ct.province || ""}; ${ct.location === "in" ? "in Canada" : ct.location === "out" ? "outside Canada" : ""}; status ${ct.status_in_canada || "?"}; language ${ct.language || "?"}\n`;
  for (const cl of cls ?? []) {
    t += `${tag("L", { source: "Checklist", label: cl.name, date: "", link: `#/checklists/${cl.id}` })} Checklist "${cut(cl.name, 120)}" stage ${cl.stage}\n`;
    for (const it of (cl.case_checklist_items ?? []).slice(0, 120)) {
      const files = (docs ?? []).filter((d: any) => d.checklist_item_id === it.id).length;
      t += `  ${tag("K", { source: "Checklist item", label: it.label, date: d10(it.done_at), link: `#/checklists/${cl.id}` })} ${it.status}${it.required ? "" : " (optional)"}: ${cut(it.label, 160)}${files ? ` · ${files} file(s)` : ""}${it.note ? ` · note: ${cut(it.note, 200)}` : ""}\n`;
    }
  }
  if (dls?.length) t += "## Deadlines\n" + dls.map((d: any) => `${tag("D", { source: "Deadline", label: d.title, date: d.due_on, link: "#/deadlines" })} ${d.due_on} ${d.done ? "DONE" : "OPEN"} (${d.owner}, ${d.kind}): ${cut(d.title, 200)}${d.note ? ` · ${cut(d.note, 200)}` : ""}`).join("\n") + "\n";
  if (tasks?.length) t += "## Open tasks\n" + tasks.map((x: any) => `${tag("T", { source: "Task", label: x.title, date: x.due_date || "", link: "#/tasks" })} ${x.due_date || "no date"} [${x.priority}] ${cut(x.title, 200)}${x.details ? ` · ${cut(x.details, 300)}` : ""}`).join("\n") + "\n";
  if (notes?.length) t += "## File notes (newest first)\n" + notes.map((x: any) => `${tag("N", { source: "File note", label: cut(x.body, 60), date: d10(x.created_at), link: caseLink })} ${d10(x.created_at)}: ${cut(x.body, 1500)}`).join("\n") + "\n";
  if (acts?.length) t += "## Calls, emails, meetings (newest first)\n" + acts.map((a: any) => `${tag("A", { source: a.type === "email" ? "Email" : "Activity", label: cut(a.subject || a.type, 80), date: d10(a.occurred_at), link: caseLink })} ${d10(a.occurred_at)} ${a.type}${a.direction ? ` ${a.direction}` : ""}: ${cut(a.subject, 200)}${a.body ? ` | ${cut(a.body, 1200)}` : ""}${a.outcome ? ` | outcome ${cut(a.outcome, 200)}` : ""}`).join("\n") + "\n";
  if (docs?.length) t += "## Documents on file (names only)\n" + docs.map((d: any) => `${tag("F", { source: "Document", label: d.name, date: d10(d.created_at), link: caseLink })} ${d10(d.created_at)} ${d.category}${d.doc_type ? `/${d.doc_type}` : ""}: ${cut(d.name, 150)}`).join("\n") + "\n";
  if (invs?.length) t += "## Invoices\n" + invs.map((i: any) => `${tag("I", { source: "Invoice", label: `Invoice ${i.number}`, date: i.issue_date, link: `#/invoices/${i.id}` })} ${i.issue_date} ${i.number} ${i.status} total $${i.total} balance $${i.balance}`).join("\n") + "\n";
  t = t.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]").replace(/\+?\d(?:[\s().-]{0,2}\d){9,}/g, "[number]").slice(0, 150000);
  return { cs, ct, text: t, refs };
}

const S = (description: string) => ({ type: "string", description });
const SCHEMA = {
  type: "object", additionalProperties: false, required: ["overview", "proposals"], properties: {
    overview: S("Three to five sentences for the RCIC: where this case stands, what is urgent, what is missing"),
    proposals: { type: "array", description: "At most 8. Only actions clearly supported by the file. Empty if nothing is needed.", items: {
      type: "object", additionalProperties: false,
      required: ["kind", "title", "summary", "explanation", "evidence", "confidence", "checks", "payload"], properties: {
        kind: { type: "string", enum: ["task", "deadline", "note", "milestone"] },
        title: S("One line: the action, e.g. 'Add deadline: biometrics by 2027-01-14'"),
        summary: S("Two sentences: what approving does and why it matters"),
        explanation: S("A short justification for the RCIC, in plain English: the facts in the file that support the action, the rule or count behind any date, and the consequence of doing nothing. Cite records by their tags, e.g. [K12]"),
        evidence: { type: "array", description: "Every record relied on", items: { type: "object", additionalProperties: false, required: ["ref", "detail"], properties: {
          ref: S("A tag from the file, e.g. A7"), detail: S("What that record says that supports the action (quote short wording, dates, amounts)") } } },
        confidence: { type: "string", enum: ["high", "medium", "low"] },
        checks: { type: "array", items: { type: "string" }, description: "What the RCIC should check before approving, short" },
        payload: { type: "object", additionalProperties: false, required: ["title", "details", "date", "priority", "deadline_kind", "owner", "body", "after", "done"], properties: {
          title: S("task/deadline title, or the stage label for milestone; \"\" for note"),
          details: S("task details; \"\" otherwise"),
          date: S("YYYY-MM-DD: task due date, deadline date or stage date; \"\" if none"),
          priority: { type: "string", enum: ["low", "normal", "high", "urgent"] },
          deadline_kind: { type: "string", enum: DL_KINDS },
          owner: { type: "string", enum: ["us", "client", "ircc"], description: "Who must act by the deadline" },
          body: S("The note text for kind note; \"\" otherwise"),
          after: { type: "string", enum: FLOW, description: "milestone: the standard stage it comes after" },
          done: { type: "boolean", description: "milestone: already happened" } } } } } } },
};
const SYSTEM = `You are the practice agent for a Regulated Canadian Immigration Consultant (RCIC-IRB) in Alberta. You review one case file
and propose concrete next actions for the RCIC to approve one by one. You never act yourself; the RCIC decides.
Rules:
- Propose only what the file clearly supports. No guesses presented as facts. If something is unclear, say so in "checks" or propose a task to find out.
- Do not repeat what is already there: no task or deadline that already exists (same subject, similar date), no stage already on the timeline.
- Every proposal must be justified to the RCIC: the explanation cites the records by tag, gives the basis for any date
  (e.g. "IRCC letter dated 2026-12-10 [A4] gives 30 days, so 2027-01-09"), and evidence lists each record relied on.
- Deadlines: only real dates from IRCC letters, expiries, or the RCIC's own notes. Tasks: practical work for the office.
  Notes: a short factual summary worth keeping. Milestones: events that already happened (AOR, biometrics, medical…) found in the file but missing from the timeline.
- Plain, professional English. Never legal advice to the client; this is for the RCIC.`;

// ================= Email (step 2)
const htmlToText = (h: string) => h.replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<script[\s\S]*?<\/script>/gi, "")
  .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|tr|li|h\d|td)>/gi, "\n").replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&quot;/g, '"')
  .replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
// Leave out the quoted earlier messages under a reply
const dropQuoted = (t: string) => t.split(/\n(?:-{2,}\s*Original Message|From:\s.+\nSent:|On .{5,80} wrote:|_{10,})/i)[0].split("\n").filter((l) => !/^\s*>/.test(l)).join("\n").trim();
const BULK = /^(no-?reply|do-?not-?reply|donotreply|newsletters?|news|notifications?|notify|mailer(-daemon)?|marketing|updates?|info-noreply|bounce)[@+.-]/i;
const FILE_NO = /\bGIC-\d{4}-\d{4,}\b/gi, CASE_NO = /\bGI-\d{4}-\d{4,}\b/gi;
const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
const digits = (s: string) => s.replace(/\D/g, "");
const words = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
const ACTIVE = ["open", "in_progress", "submitted", "decision_pending"];

async function agentMailboxes(admin: any, cfg: any): Promise<string[]> {
  let list: string[] = (cfg?.mailboxes ?? []) as string[];
  const chosen = list.length > 0;
  if (!list.length) {
    const { data: owners } = await admin.from("profiles").select("email").eq("role", "owner").eq("active", true);
    list = ((owners ?? []) as any[]).map((o) => String(o.email ?? ""));
  }
  const boxes = [...new Set(list.map((b) => b.toLowerCase().trim()).filter(isCompanyEmail))];
  if (chosen) return boxes;
  // Not chosen: the owners' own mailboxes, leaving out any account without a mailbox (e.g. a test login)
  const ok: string[] = [];
  for (const b of boxes) { try { await graph(`/users/${encodeURIComponent(b)}/mailFolders/inbox?$select=id`); ok.push(b); } catch { /* no mailbox */ } }
  return ok;
}

const MAIL_SCHEMA = {
  type: "object", additionalProperties: false, required: ["emails"], properties: {
    emails: { type: "array", items: { type: "object", additionalProperties: false, required: ["ref", "flag", "summary", "client_ref", "case_ref", "proposals"], properties: {
      ref: S("The email's tag, e.g. E2"),
      flag: { type: "string", enum: ["deadline", "reply", "decision", "money", "fyi"], description: "deadline: a date by which something must be done; reply: someone waits for our answer; decision: an IRCC decision or status change; money: payments, invoices, refunds; fyi: nothing to do" },
      summary: S("Two sentences for the RCIC: who wrote, what they want or say, anything urgent"),
      client_ref: S("The client tag (P…) this email is about, or \"\" if none of the listed clients fits for sure"),
      case_ref: S("The case tag (C…) it is about, or \"\""),
      proposals: { type: "array", description: "Only what the email clearly calls for; often none for fyi", items: { type: "object", additionalProperties: false,
        required: ["kind", "title", "summary", "explanation", "evidence", "confidence", "checks", "payload"], properties: {
          kind: { type: "string", enum: ["file_email", "deadline", "task", "email_reply"], description: "file_email: save this email on the client's file (only when client_ref is set)" },
          title: S("One line: the action"), summary: S("Two sentences: what approving does and why"),
          explanation: S("A short justification for the RCIC: what the email says (quote short wording), what identifies the client (which tag), the basis for any date, and the consequence of doing nothing. Cite tags"),
          evidence: { type: "array", items: { type: "object", additionalProperties: false, required: ["ref", "detail"], properties: { ref: S("A tag, e.g. E2 or P5"), detail: S("What it shows") } } },
          confidence: { type: "string", enum: ["high", "medium", "low"] },
          checks: { type: "array", items: { type: "string" } },
          payload: { type: "object", additionalProperties: false, required: ["title", "details", "date", "priority", "deadline_kind", "owner", "reply"], properties: {
            title: S("task or deadline title; \"\" otherwise"), details: S("task details; \"\" otherwise"), date: S("YYYY-MM-DD or \"\""),
            priority: { type: "string", enum: ["low", "normal", "high", "urgent"] }, deadline_kind: { type: "string", enum: DL_KINDS },
            owner: { type: "string", enum: ["us", "client", "ircc"] },
            reply: S("email_reply only: the reply text, plain, ready to send, in the RCIC's voice, signed 'Aman Debesay, RCIC-IRB'. \"\" otherwise") } } } } } } } } },
};
const MAIL_SYSTEM = `You are the practice agent for a Regulated Canadian Immigration Consultant (RCIC-IRB) in Alberta. You read new emails that
arrived in the practice's mailbox and, for each, write a short summary, set a flag, and propose actions for the RCIC to approve one by one.
You never act yourself.
Rules:
- Identify the client only from the listed clients (tags P…) and their cases (C…). A tag marked "matched" was found by the system
  (sender address or a file number) and is reliable. Otherwise pick a client only if the email clearly is about that person; if unsure, leave client_ref "".
- file_email: propose it for every email that belongs on a client's file (client_ref set), so the RCIC can file it.
- deadline: only for a real date in the email (IRCC request, medical, biometrics, passport, a hearing). Explain how the date was worked out.
- task: practical office work the email calls for (e.g. "Ask client for police certificate").
- email_reply: when someone waits for an answer. Write a short, polite, professional reply that does NOT give legal advice, promise
  outcomes, or confirm facts not in the email; for questions needing the RCIC's judgment, acknowledge and say the RCIC will follow up.
  Never reply to IRCC or government senders, no-reply addresses, or newsletters.
- Never translate client messages. If an email is not in English, say so in the summary and propose a task for the RCIC.
- Evidence must cite the email tag and any client or case tag used.`;

async function scanMail(admin: any, cfg: any, userId: string | null) {
  const boxes = await agentMailboxes(admin, cfg);
  const errors: Record<string, string> = {};
  const runId = crypto.randomUUID();
  let added = 0;
  const since = new Date(cfg.mail_checked_at ? Date.parse(cfg.mail_checked_at) - 30 * 60_000 : Date.now() - 3 * 86400_000).toISOString();
  const [{ data: contacts }, { data: cases }] = await Promise.all([
    admin.from("contacts").select("id, full_name, email, file_no, profile").limit(5000),
    admin.from("cases").select("id, contact_id, case_number, title, application_type, status, ircc_file_number, uci").limit(5000)]);
  const byEmail = new Map<string, string>();
  for (const c of (contacts ?? []) as any[]) if (c.email) byEmail.set(String(c.email).toLowerCase().trim(), c.id);
  const named = ((contacts ?? []) as any[]).map((c) => ({ c, w: [...new Set(words(String(c.full_name ?? "")).split(" ").filter((x) => x.length >= 2))] })).filter((x) => x.w.length >= 2);
  const caseOf = (cid: string) => ((cases ?? []) as any[]).filter((k) => k.contact_id === cid && ACTIVE.includes(k.status));
  function match(from: string, all: string) {
    for (const f of all.match(CASE_NO) ?? []) { const k = (cases ?? []).find((x: any) => x.case_number?.toUpperCase() === f.toUpperCase()); if (k) return { contact_id: k.contact_id, case_id: k.id, by: "case_no" }; }
    for (const f of all.match(FILE_NO) ?? []) { const c = (contacts ?? []).find((x: any) => x.file_no?.toUpperCase() === f.toUpperCase()); if (c) return { contact_id: c.id, case_id: null, by: "file_no" }; }
    const T = norm(all);
    for (const k of (cases ?? []) as any[]) { const a = norm(String(k.ircc_file_number ?? "")); if (a.length >= 8 && T.includes(a)) return { contact_id: k.contact_id, case_id: k.id, by: "application_no" }; }
    for (const tok of all.match(/\b\d[\d\s-]{6,14}\d\b/g) ?? []) { const u = digits(tok); if (u.length < 8) continue;
      const k = (cases ?? []).find((x: any) => digits(String(x.uci ?? "")) === u); if (k) return { contact_id: k.contact_id, case_id: k.id, by: "uci" }; }
    const cid = byEmail.get(from);
    if (cid) return { contact_id: cid, case_id: null, by: "email" };
    return null;
  }

  for (const box of boxes) {
    let list: any[] = [];
    try {
      const r = await graph(`/users/${encodeURIComponent(box)}/mailFolders/inbox/messages?$filter=${encodeURIComponent(`receivedDateTime ge ${since}`)}&$orderby=receivedDateTime desc&$top=50&$select=id,conversationId,subject,from,receivedDateTime,body,webLink,hasAttachments,inferenceClassification`);
      list = r?.value ?? [];
    } catch (e) { errors[box] = String((e as Error).message ?? e).slice(0, 200); continue; }
    if (!list.length) continue;
    const { data: seen } = await admin.from("agent_mail").select("message_id").in("message_id", list.map((m) => m.id));
    const done = new Set(((seen ?? []) as any[]).map((x) => x.message_id));
    for (const m of list) {
      if (done.has(m.id)) continue;
      const from = String(m.from?.emailAddress?.address ?? "").toLowerCase(), subject = String(m.subject ?? "");
      const raw = String(m.body?.content ?? ""), text = dropQuoted(m.body?.contentType === "html" ? htmlToText(raw) : raw);
      const own = isCompanyEmail(from), bulk = !own && (BULK.test(from) || m.inferenceClassification === "other");
      const hit = own ? null : match(from, `${subject}\n${text}`);
      const row = { message_id: m.id, mailbox: box, conversation_id: m.conversationId ?? null, received_at: m.receivedDateTime, sender: from.slice(0, 200),
        sender_name: String(m.from?.emailAddress?.name ?? "").slice(0, 200), subject: subject.slice(0, 300), preview: text.slice(0, 8000), web_link: m.webLink ?? null,
        has_attachments: !!m.hasAttachments, contact_id: hit?.contact_id ?? null, case_id: hit?.case_id ?? (hit ? caseOf(hit.contact_id).length === 1 ? caseOf(hit.contact_id)[0].id : null : null),
        matched_by: hit?.by ?? null, status: own || (bulk && !hit) ? "skipped" : "new", skip_reason: own ? "From our own team" : bulk && !hit ? "Bulk or newsletter (Outlook's Other tab, or a no-reply sender)" : null,
        flag: own || (bulk && !hit) ? "fyi" : null };
      const { error } = await admin.from("agent_mail").insert(row);
      if (!error) added++; else if (!/duplicate/i.test(error.message)) errors[box] = error.message.slice(0, 200);
    }
  }
  await admin.from("agent_settings").update({ mail_checked_at: new Date().toISOString(), mail_errors: Object.keys(errors).length ? errors : null }).eq("id", 1);

  // The AI reads the new emails, a few at a time (oldest first); any left over are read on the next run
  const { data: todo } = await admin.from("agent_mail").select("*").eq("status", "new").order("received_at").limit(18);
  let proposed = 0, reviewed = 0;
  for (let i = 0; i < (todo ?? []).length; i += 6) {
    const batch = (todo as any[]).slice(i, i + 6);
    const refs: Record<string, Ref> = {}, mailRef: Record<string, any> = {}, pRef: Record<string, string> = {}, cRef: Record<string, string> = {};
    let n = 0, t = `Today ${today()} (Alberta).\n\n## Clients that may be involved\n`;
    const people = new Map<string, boolean>();   // contact id → matched by the system
    for (const m of batch) {
      if (m.contact_id) people.set(m.contact_id, true);
      const W = ` ${words(`${m.sender_name} ${m.subject} ${m.preview}`)} `;
      for (const x of named) if (!people.has(x.c.id) && x.w.every((p) => W.includes(` ${p} `))) people.set(x.c.id, false);
    }
    for (const [cid, matched] of [...people].slice(0, 30)) {
      const c = (contacts ?? []).find((x: any) => x.id === cid); if (!c) continue;
      const k = `P${++n}`; pRef[k] = cid; refs[k] = { source: "Client", label: c.full_name, date: "", link: `#/contacts/${cid}` };
      t += `[${k}] ${c.full_name}${matched ? " (matched by the system)" : ""}\n`;
      for (const cs of caseOf(cid)) { const ck = `C${++n}`; cRef[ck] = cs.id; refs[ck] = { source: "Case", label: cs.case_number, date: "", link: `#/cases/${cs.id}` };
        t += `  [${ck}] case ${cs.case_number}: ${cs.application_type || cs.title || ""} · ${cs.status}\n`; }
    }
    if (!people.size) t += "(none found)\n";
    t += "\n## New emails\n";
    for (const m of batch) {
      const k = `E${++n}`; mailRef[k] = m; refs[k] = { source: "Email", label: m.subject || "(no subject)", date: d10(m.received_at), link: m.web_link || "" };
      const pk = Object.keys(pRef).find((x) => pRef[x] === m.contact_id);
      t += `### [${k}] received ${String(m.received_at).slice(0, 16).replace("T", " ")} UTC in ${m.mailbox}\nFrom: ${m.sender_name || ""} <${m.sender}>${pk ? ` (system match: ${pk}, by ${m.matched_by})` : ""}\nSubject: ${m.subject}\n${m.has_attachments ? "Has attachments.\n" : ""}${cut(m.preview, 6000)}\n\n`;
    }
    const r = await askAI(admin, userId, MAIL_SYSTEM, `${t}\nSummarise, flag and propose actions for each email.`, MAIL_SCHEMA, "medium");
    if (!r.out) {
      await admin.from("agent_mail").update({ status: "failed", skip_reason: r.error ?? "The AI could not be reached" }).in("id", batch.map((m) => m.id));
      await admin.from("agent_log").insert({ actor: "agent", action: "fail", detail: `Email review failed: ${r.error ?? String((r.thrown as any)?.message ?? "AI error").slice(0, 200)}`, run_id: runId, user_id: userId });
      continue;
    }
    await admin.from("agent_log").insert({ actor: "agent", action: "read", detail: `Read ${batch.length} email(s): ${batch.map((m) => `"${cut(m.subject, 60)}"`).join(", ")}`, run_id: runId, user_id: userId });
    for (const e of (Array.isArray(r.out.emails) ? r.out.emails : [])) {
      const m = mailRef[String(e.ref ?? "").replace(/[\[\]\s]/g, "")]; if (!m) continue;
      const cid = m.contact_id ?? pRef[String(e.client_ref ?? "").replace(/[\[\]\s]/g, "")] ?? null;
      const caseId = cRef[String(e.case_ref ?? "").replace(/[\[\]\s]/g, "")] ?? m.case_id ?? null;
      await admin.from("agent_mail").update({ flag: e.flag, summary: cut(e.summary, 1000), status: "reviewed", contact_id: cid, case_id: caseId,
        matched_by: m.contact_id ? m.matched_by : cid ? "agent" : null }).eq("id", m.id);
      reviewed++;
      const rows = (Array.isArray(e.proposals) ? e.proposals : []).slice(0, 5)
        .filter((x: any) => !(x.kind === "file_email" && !cid) && !(x.kind === "email_reply" && (!String(x.payload?.reply ?? "").trim() || BULK.test(m.sender) || /\.gc\.ca$/i.test(m.sender))))
        .map((x: any) => ({
          kind: x.kind, title: cut(x.title, 300), summary: cut(x.summary, 1500), reasoning: cut(x.explanation, 8000),
          evidence: (Array.isArray(x.evidence) ? x.evidence : []).slice(0, 20).map((ev: any) => { const k = String(ev.ref ?? "").replace(/[\[\]\s]/g, ""), rr = refs[k];
            return { ref: k, source: rr?.source ?? "Record", label: rr?.label ?? "", date: rr?.date ?? "", link: rr?.link ?? "", detail: cut(ev.detail, 800), unknown: !rr }; }),
          confidence: x.confidence, checks: (Array.isArray(x.checks) ? x.checks : []).slice(0, 8).map((c: unknown) => cut(c, 300)),
          contact_id: cid, case_id: caseId, payload: { ...(x.payload ?? {}), mail_id: m.id }, run_id: runId }));
      if (rows.length) { const { error } = await admin.from("agent_proposals").insert(rows); if (!error) proposed += rows.length; else console.error(error); }
    }
  }
  await admin.from("agent_log").insert({ actor: "agent", action: "run", detail: `Email check: ${boxes.length} mailbox(es), ${added} new, ${reviewed} read by the AI, ${proposed} proposal(s)${Object.keys(errors).length ? `; problems: ${Object.values(errors).join("; ").slice(0, 300)}` : ""}`, run_id: runId, user_id: userId });
  return { added, reviewed, proposed, errors };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);
  const admin = adminClient();
  let body: Record<string, any>;
  try { body = await req.json(); } catch { return json(req, { error: "Invalid request" }, 400); }
  const { data: cfg } = await admin.from("agent_settings").select("*").eq("id", 1).single();
  // The 15-minute email check (cron, with the shared secret): only that action, and only when the owner allowed it
  const secret = Deno.env.get("IRCC_ALERT_SECRET");
  if (secret && req.headers.get("x-alert-secret") === secret) {
    if (body.action !== "scan_mail") return json(req, { error: "Not allowed" }, 403);
    if (!cfg?.enabled || !cfg?.can_email || !graphConfigured() || !Deno.env.get("ANTHROPIC_API_KEY")) return json(req, { ok: true, skipped: true });
    // @ts-ignore EdgeRuntime is provided by Supabase
    EdgeRuntime.waitUntil(scanMail(admin, cfg, null).catch((e) => console.error("scanMail", e)));
    return json(req, { ok: true, started: true });
  }
  const caller = await callerProfile(req, admin);
  if (!caller) return json(req, { error: "Your sign-in has expired. Reload the page and sign in again." }, 401);
  if (caller.role !== "owner") return json(req, { error: "The agent is for the owner only." }, 403);
  const log = (row: Record<string, unknown>) => admin.from("agent_log").insert({ user_id: caller.id, ...row });

  // ---- The owner's decision on one proposal
  if (body.action === "decide") {
    const { data: p } = await admin.from("agent_proposals").select("*").eq("id", String(body.id ?? "")).maybeSingle();
    if (!p) return json(req, { error: "That proposal no longer exists." }, 404);
    if (p.status !== "pending") return json(req, { error: `This proposal was already ${p.status}.` }, 409);
    const note = cut(body.note, 1000).trim() || null;
    if (!body.approve) {
      await admin.from("agent_proposals").update({ status: "rejected", decided_by: caller.id, decided_at: new Date().toISOString(), decision_note: note }).eq("id", p.id);
      await log({ actor: "owner", action: "reject", detail: `${p.title}${note ? ` — ${note}` : ""}`, contact_id: p.contact_id, case_id: p.case_id, proposal_id: p.id });
      return json(req, { ok: true, status: "rejected" });
    }
    // Claim it first, so a double click can never carry it out (or send an email) twice
    const { data: claimed } = await admin.from("agent_proposals").update({ status: "approved", decided_by: caller.id, decided_at: new Date().toISOString() })
      .eq("id", p.id).eq("status", "pending").select("id").maybeSingle();
    if (!claimed) return json(req, { error: "This proposal was already decided." }, 409);
    const edited = body.payload && typeof body.payload === "object" ? { ...p.payload, ...body.payload, mail_id: p.payload?.mail_id } : p.payload;
    const pl = edited as Record<string, any>;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(pl.date ?? "")) ? pl.date : null;
    let result: Record<string, unknown> = {}, error: string | null = null;
    try {
      const { data: cs } = p.case_id ? await admin.from("cases").select("id, case_number, contact_id, milestones").eq("id", p.case_id).maybeSingle() : { data: null };
      let contactId = p.contact_id ?? cs?.contact_id ?? null;
      if (pl.contact_id && pl.contact_id !== contactId) {   // the owner chose another client
        const { data: other } = await admin.from("contacts").select("id").eq("id", String(pl.contact_id)).maybeSingle();
        if (!other) throw new Error("That client was not found.");
        contactId = other.id;
      }
      if (p.kind === "task") {
        const title = cut(pl.title, 300).trim();
        if (!title) throw new Error("The task has no title.");
        const { data, error: e } = await admin.from("tasks").insert({ contact_id: contactId, title, details: cut([pl.details, cs ? `Case ${cs.case_number}` : ""].filter(Boolean).join("\n"), 4000),
          due_date: date, priority: ["low", "normal", "high", "urgent"].includes(pl.priority) ? pl.priority : "normal", assigned_to: caller.id, created_by: caller.id, link: cs ? `#/cases/${cs.id}` : null }).select("id").single();
        if (e) throw e;
        result = { task_id: data.id };
      } else if (p.kind === "deadline") {
        const title = cut(pl.title, 300).trim();
        if (title.length < 2 || !date) throw new Error("The deadline needs a title and a date.");
        const { data, error: e } = await admin.from("deadlines").insert({ contact_id: contactId, case_id: p.case_id, title, due_on: date,
          kind: DL_KINDS.includes(pl.deadline_kind) ? pl.deadline_kind : "other", owner: ["us", "client", "ircc"].includes(pl.owner) ? pl.owner : "us",
          source: "agent", note: cut(p.summary, 1000), assigned_to: caller.id, created_by: caller.id }).select("id").single();
        if (e) throw e;
        result = { deadline_id: data.id };
      } else if (p.kind === "note") {
        const text = cut(pl.body, 8000).trim();
        if (!text || !contactId) throw new Error("The note is empty or has no client.");
        const { data, error: e } = await admin.from("notes").insert({ contact_id: contactId, author_id: caller.id, body: cs ? `Case ${cs.case_number}: ${text}` : text }).select("id").single();
        if (e) throw e;
        result = { note_id: data.id };
      } else if (p.kind === "milestone") {
        const label = cut(pl.title, 80).trim();
        if (!cs || !label) throw new Error("The stage needs a case and a name.");
        const m = { id: crypto.randomUUID(), label, after: FLOW.includes(pl.after) ? pl.after : "submitted", date, done: pl.done !== false };
        const { error: e } = await admin.from("cases").update({ milestones: [...(Array.isArray(cs.milestones) ? cs.milestones : []), m] }).eq("id", cs.id);
        if (e) throw e;
        result = { milestone_id: m.id };
      } else if (p.kind === "file_email" || p.kind === "email_reply") {
        const { data: m } = await admin.from("agent_mail").select("*").eq("id", String(pl.mail_id ?? "")).maybeSingle();
        if (!m) throw new Error("The email is no longer in the agent's list.");
        if (p.kind === "file_email") {
          if (!contactId) throw new Error("Choose the client first.");
          const { data, error: e } = await admin.from("activities").insert({ type: "email", direction: "inbound", subject: cut(m.subject || "(no subject)", 300),
            body: cut(`${m.sender_name || ""} <${m.sender}>\n\n${m.preview || ""}`, 8000), occurred_at: m.received_at, contact_id: contactId, author_id: caller.id }).select("id").single();
          if (e) throw e;
          await admin.from("agent_mail").update({ linked: true, contact_id: contactId, case_id: contactId === p.contact_id ? p.case_id ?? m.case_id : null, matched_by: contactId !== m.contact_id || m.matched_by === "agent" ? "owner" : m.matched_by }).eq("id", m.id);
          result = { activity_id: data.id };
        } else {
          const text = String(pl.reply ?? "").trim();
          if (!text) throw new Error("The reply is empty.");
          if (!graphConfigured()) throw new Error("Microsoft 365 isn't connected.");
          const html = text.split(/\n{2,}/).map((para) => `<p>${escapeHtml(para).replace(/\n/g, "<br>")}</p>`).join("");
          await graphReply(m.mailbox, m.message_id, html);
          if (contactId) await admin.from("activities").insert({ type: "email", direction: "outbound", subject: cut(`Re: ${m.subject || ""}`, 300), body: cut(text, 8000),
            occurred_at: new Date().toISOString(), contact_id: contactId, author_id: caller.id });
          result = { sent_to: m.sender };
        }
      } else throw new Error("This kind of action can't be carried out yet.");
    } catch (e) { error = String((e as any)?.message ?? e).slice(0, 500); }
    await admin.from("agent_proposals").update({ status: error ? "failed" : "done", decided_by: caller.id, decided_at: new Date().toISOString(),
      decision_note: note, payload: edited, result, error }).eq("id", p.id);
    await log({ actor: "owner", action: error ? "fail" : "approve", detail: `${p.title}${error ? ` — failed: ${error}` : ""}`, contact_id: p.contact_id, case_id: p.case_id, proposal_id: p.id });
    return error ? json(req, { error: `Approved, but it could not be carried out: ${error}` }, 400) : json(req, { ok: true, status: "done", result });
  }

  // ---- Reviews: need the agent switched on
  if (!cfg?.enabled) return json(req, { error: "The agent is switched off. Turn it on at the top of the Agent page." }, 403);

  if (body.action === "review_case") {
    if (!cfg.can_cases) return json(req, { error: "Reading case files is switched off in the agent's permissions." }, 403);
    if (!Deno.env.get("ANTHROPIC_API_KEY")) return json(req, { error: "The AI isn't set up yet." }, 503);
    const f = await caseFile(admin, String(body.case_id ?? ""), !!cfg.can_money);
    if (!f) return json(req, { error: "Case not found." }, 404);
    const runId = crypto.randomUUID();
    await log({ actor: "agent", action: "read", detail: `Read case ${f.cs.case_number} (${Object.keys(f.refs).length} records)`, contact_id: f.cs.contact_id, case_id: f.cs.id, run_id: runId });
    const r = await askAI(admin, caller.id, SYSTEM, `${f.text}\n\nReview this case and propose the next actions.`, SCHEMA, "high");
    if (r.thrown) return aiFail(req, r.thrown);
    if (!r.out) {
      await log({ actor: "agent", action: "fail", detail: `Case ${f.cs.case_number}: ${r.error}`, contact_id: f.cs.contact_id, case_id: f.cs.id, run_id: runId });
      return json(req, { error: r.error }, 502);
    }
    const out = r.out;
    const rows = (Array.isArray(out.proposals) ? out.proposals : []).slice(0, 8).map((x: any) => ({
      kind: x.kind, title: cut(x.title, 300), summary: cut(x.summary, 1500), reasoning: cut(x.explanation, 8000),
      evidence: (Array.isArray(x.evidence) ? x.evidence : []).slice(0, 20).map((e: any) => {
        const k = String(e.ref ?? "").replace(/[\[\]\s]/g, ""), r = f.refs[k];
        return { ref: k, source: r?.source ?? "Record", label: r?.label ?? "", date: r?.date ?? "", link: r?.link ?? "", detail: cut(e.detail, 800), unknown: !r };
      }),
      confidence: x.confidence, checks: (Array.isArray(x.checks) ? x.checks : []).slice(0, 8).map((c: unknown) => cut(c, 300)),
      contact_id: f.cs.contact_id, case_id: f.cs.id, payload: x.payload ?? {}, run_id: runId,
    }));
    if (rows.length) {
      const { error: e } = await admin.from("agent_proposals").insert(rows);
      if (e) { console.error(e); return json(req, { error: "The proposals could not be saved." }, 500); }
    }
    await log({ actor: "agent", action: "propose", detail: `Case ${f.cs.case_number}: ${rows.length} proposal(s). ${cut(out.overview, 600)}`, contact_id: f.cs.contact_id, case_id: f.cs.id, run_id: runId });
    return json(req, { ok: true, overview: cut(out.overview, 2000), count: rows.length, run_id: runId });
  }

  if (body.action === "scan_mail") {
    if (!cfg.can_email) return json(req, { error: "Reading email is switched off in the agent's permissions." }, 403);
    if (!graphConfigured()) return json(req, { error: "Microsoft 365 isn't connected yet." }, 503);
    if (!Deno.env.get("ANTHROPIC_API_KEY")) return json(req, { error: "The AI isn't set up yet." }, 503);
    // @ts-ignore EdgeRuntime is provided by Supabase
    EdgeRuntime.waitUntil(scanMail(admin, cfg, caller.id).catch((e) => console.error("scanMail", e)));
    return json(req, { ok: true, started: true });
  }

  return json(req, { error: "Unknown action" }, 400);
});
