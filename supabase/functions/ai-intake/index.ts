// AI Intake (owner only): reads a file (PDF, photo, text) or a pasted email with Claude and PROPOSES what to do in the
// dashboard: which client and case it is about, a note, tasks, IRCC deadlines, case or client details to update, and
// where to save the file. Nothing is changed here; the owner approves each action in the dashboard, which applies it
// with the normal permissions and checks. Only the owner's account is accepted (not other staff, by the owner's choice).
// Client content is sent to the AI provider (Anthropic) to do this; token counts are logged, the content is not stored.
import Anthropic from "npm:@anthropic-ai/sdk";
import { adminClient, callerProfile, corsHeaders, json } from "../_shared/common.ts";

const MODEL = Deno.env.get("AI_STAFF_MODEL") ?? "claude-opus-5-5";
const MAX = 12 * 1024 * 1024;
const DL_KINDS = ["ircc_letter", "medical", "biometrics", "passport", "imm5744", "status_check", "court", "internal", "agreement_end", "other"];
const DOC_CATS = ["documents", "forms", "correspondence", "decisions", "agreements", "representative"];

const S = (description: string) => ({ type: "string", description });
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
        required: ["type", "why", "text", "date", "deadline_kind", "owner", "priority", "case_fields", "contact_fields", "doc_category", "doc_type", "doc_name"],
        properties: {
          type: { type: "string", enum: ["note", "task", "deadline", "case_update", "contact_update", "save_document"] },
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
- IRCC number rules: UCI is 8 or 10 digits (0000-0000 or 00-0000-0000). Private refugee sponsorship application numbers are G + 9 digits (from ROC-O);
  family class usually F + 9 digits; Express Entry / economic E; visitor V; study S; work W; citizenship C.
- Notes are kept on the client file: write them in plain professional English, short.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);
  const admin = adminClient();
  const caller = await callerProfile(req, admin);
  if (!caller || caller.role !== "owner") return json(req, { error: "AI Intake is for the owner only." }, 403);
  if (!Deno.env.get("ANTHROPIC_API_KEY")) return json(req, { error: "The AI isn't set up yet." }, 503);
  let body: Record<string, any>;
  try { body = await req.json(); } catch { return json(req, { error: "Invalid request" }, 400); }

  const text = String(body.text ?? "").slice(0, 60000).trim();
  const file = body.file as { name?: string; mime?: string; data?: string } | undefined;
  if (!text && !file?.data) return json(req, { error: "Add a file or paste an email." }, 400);
  const blocks: any[] = [];
  if (file?.data) {
    const mime = String(file.mime || ""), size = Math.floor(String(file.data).length * 0.75);
    if (size > MAX) return json(req, { error: "The file is too large (12 MB at most)." }, 400);
    if (mime === "application/pdf") blocks.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: file.data } });
    else if (/^image\/(jpeg|png|webp|gif)$/.test(mime)) blocks.push({ type: "image", source: { type: "base64", media_type: mime, data: file.data } });
    else if (/^text\/|message\/rfc822/.test(mime) || /\.(txt|eml)$/i.test(file.name || "")) blocks.push({ type: "document", source: { type: "text", media_type: "text/plain", data: new TextDecoder().decode(Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0))) } });
    else return json(req, { error: "Upload a PDF, a photo (JPG, PNG) or a text/.eml email, or paste the email text." }, 400);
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
  blocks.push({ type: "text", text: `${ctx}\n\n${text ? `Pasted email / text:\n"""\n${text}\n"""\n\n` : ""}${file?.name ? `File name: ${file.name}\n` : ""}Read it and propose the dashboard actions.` });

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
    return json(req, { error: e instanceof Anthropic.RateLimitError ? "The AI is busy right now. Try again in a minute." : "The AI could not read this. Try again." }, e instanceof Anthropic.RateLimitError ? 429 : 502);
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
