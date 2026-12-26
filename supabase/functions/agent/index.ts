// AI Agent (owner only). Reads the practice's records and PROPOSES actions; it changes nothing on its own.
// Every proposal carries the full reasoning and the evidence (each record it relied on, with date and a link), and waits
// in the owner's approval queue. Approving one carries out exactly that change; rejecting it records the reason.
// Only the owner's account is accepted (two-step sign-in, checked on the server), by the owner's decision.
// Client content is sent to the AI provider (Anthropic) for the review; token counts are logged, the content is not stored
// except the proposals themselves. Every read, proposal and decision goes to agent_log.
//   action "review_case" {case_id}: reads one case file and proposes tasks, deadlines, notes and timeline stages.
//   action "decide" {id, approve, note?, payload?}: the owner's decision on one proposal (payload = the owner's edits).
import Anthropic from "npm:@anthropic-ai/sdk";
import { adminClient, callerProfile, corsHeaders, json } from "../_shared/common.ts";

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
      required: ["kind", "title", "summary", "reasoning", "evidence", "confidence", "checks", "payload"], properties: {
        kind: { type: "string", enum: ["task", "deadline", "note", "milestone"] },
        title: S("One line: the action, e.g. 'Add deadline: biometrics by 2027-01-14'"),
        summary: S("Two sentences: what approving does and why it matters"),
        reasoning: S("The full reasoning, step by step, in plain English: what the file shows, how the date or conclusion was worked out (the rule or count used), and what would happen if nothing is done. Cite records by their tags, e.g. [K12]"),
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
- Every proposal must explain itself fully: the reasoning cites the records by tag, says how any date was calculated
  (e.g. "IRCC letter dated 2026-12-10 [A4] gives 30 days, so 2027-01-09"), and evidence lists each record relied on.
- Deadlines: only real dates from IRCC letters, expiries, or the RCIC's own notes. Tasks: practical work for the office.
  Notes: a short factual summary worth keeping. Milestones: events that already happened (AOR, biometrics, medical…) found in the file but missing from the timeline.
- Plain, professional English. Never legal advice to the client; this is for the RCIC.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);
  const admin = adminClient();
  const caller = await callerProfile(req, admin);
  if (!caller) return json(req, { error: "Your sign-in has expired. Reload the page and sign in again." }, 401);
  if (caller.role !== "owner") return json(req, { error: "The agent is for the owner only." }, 403);
  let body: Record<string, any>;
  try { body = await req.json(); } catch { return json(req, { error: "Invalid request" }, 400); }
  const { data: cfg } = await admin.from("agent_settings").select("*").eq("id", 1).single();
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
    const edited = body.payload && typeof body.payload === "object" ? { ...p.payload, ...body.payload } : p.payload;
    const pl = edited as Record<string, any>;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(pl.date ?? "")) ? pl.date : null;
    let result: Record<string, unknown> = {}, error: string | null = null;
    try {
      const { data: cs } = p.case_id ? await admin.from("cases").select("id, case_number, contact_id, milestones").eq("id", p.case_id).maybeSingle() : { data: null };
      const contactId = p.contact_id ?? cs?.contact_id ?? null;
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
    let msg;
    try {
      msg = await new Anthropic().beta.messages.create({
        model: MODEL, max_tokens: 16000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        thinking: { type: "adaptive" }, output_config: { effort: "high", format: { type: "json_schema", schema: SCHEMA } }, system: SYSTEM,
        messages: [{ role: "user", content: `${f.text}\n\nReview this case and propose the next actions.` }],
      } as any);
    } catch (e) { console.error("Claude error", e); return aiFail(req, e); }
    await admin.from("ai_usage").insert({ kind: "agent", user_id: caller.id, model: MODEL, input_tokens: msg.usage?.input_tokens ?? 0, output_tokens: msg.usage?.output_tokens ?? 0 });
    let out: any;
    try { out = JSON.parse((msg.content as any[]).find((b) => b.type === "text")?.text ?? ""); } catch { return json(req, { error: "The agent's answer could not be read. Try again." }, 502); }
    const rows = (Array.isArray(out.proposals) ? out.proposals : []).slice(0, 8).map((x: any) => ({
      kind: x.kind, title: cut(x.title, 300), summary: cut(x.summary, 1500), reasoning: cut(x.reasoning, 8000),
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

  return json(req, { error: "Unknown action" }, 400);
});
