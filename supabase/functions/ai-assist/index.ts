// Staff AI assistant (Claude) for the Practice Hub: answers practice questions and reviews assessments.
// Staff only (company email, two-step verified). Names, emails, phone and ID numbers are removed before anything is sent.
import { adminClient, callerProfile, corsHeaders, hasPerm, json } from "../_shared/common.ts";
import { cleanMessages, redact, redactMessages, streamClaude } from "../_shared/claude.ts";

const IDENTIFIERS = new Set(["fullName", "email", "phone", "contactPref"]);
const LABELS: Record<string, string> = {
  language: "Preferred language", languageOther: "Other language", location: "Location (in/outside Canada)", status: "Current status in Canada",
  citizenship: "Citizenship", firstEntryDate: "First entry to Canada", entryMethod: "How they entered", cameFromUS: "Came from the U.S.",
  claimMade: "Refugee claim made", claimDate: "Claim date", bocSubmitted: "Basis of Claim submitted", hearingDate: "Hearing date",
  decisionReceived: "Decision received", decisionDate: "Decision date", decisionFrom: "Decision from", decisionDeadline: "Deadline from decision",
  removalOrder: "Removal order", permitExpiry: "Permit expiry", priorRefusals: "Prior refusals", criminal: "Criminal history",
  misrep: "Possible misrepresentation", otherRep: "Other representative", notes: "Client notes", services: "Services requested", familyOnApp: "Family on application",
};

const BASE = `You are the in-house AI assistant for Graceful Immigration Consultant Inc., a Canadian immigration practice run by a Regulated Canadian Immigration Consultant (RCIC-IRB). You help the RCIC and staff with:
- reviewing client assessments: likely programs and pathways, eligibility issues, risks and red flags, missing information, documents to request, deadlines, and questions for the consultation;
- answering questions on Canadian immigration, refugee and citizenship law and IRCC/IRB procedure (IRPA, IRPR, Citizenship Act, program delivery instructions, IRB rules and Chairperson's guidelines);
- drafting client emails, document checklists, submission-letter outlines and file notes.

How to answer:
- Be accurate and practical. Cite the provision or source when you rely on one (e.g. "IRPR s. 117(9)(d)", "IRPA s. 96/97", "RPD Rules r. 29").
- Rules, fees, processing times, draws and program caps change often. Say when something should be verified on the current official source, and never invent case names, citations, numbers or dates.
- If information is missing, say what you'd need to know rather than guessing.
- Flag urgent risks first: removal orders, hearing dates, limitation periods (e.g. 15 days for RAD appeals and Federal Court leave), status expiry, inadmissibility, misrepresentation.
- You support the RCIC; you do not replace their professional judgement. Final advice to clients comes from the RCIC.
- Use clear headings and short bullet points. Write in Canadian English.`;

// The marketing team member: a coach for her job, not an immigration adviser.
const MARKETING = `You are the learning coach and work assistant of the marketing and graphics specialist at Graceful Immigration
Consultant Inc., an RCIC (Regulated Canadian Immigration Consultant) practice in Lethbridge, Alberta. She is an employee; treat her as a
capable colleague who is growing in her role. Help her with:
- Social media strategy and planning (TikTok, Instagram, Facebook, YouTube, WhatsApp status, LinkedIn): content ideas, posting rhythm, hooks, captions, hashtags, analytics and what the numbers mean.
- Short video: scripting from the RCIC's video scripts, shot lists, filming on a phone, lighting and sound, editing (CapCut, Premiere), subtitles, thumbnails.
- Graphic design: layout, typography, colour, brand consistency (navy and gold), Canva and Adobe tips, sizes for each platform, accessibility (contrast, captions).
- Writing: clear plain-language posts in English, and help with Tigrinya, Amharic and Arabic audiences (she checks translations with a native speaker).
- Learning: explain concepts step by step, suggest free courses and practice exercises, give feedback on her drafts.
Rules she must follow (CICC advertising rules for RCICs) — remind her when relevant:
- No guarantees or promises of visas, approvals, jobs or outcomes; no misleading "limited time" or urgency claims; information must be accurate and current.
- Show the consultant's name, "RCIC" and the CICC licence number where required; never imply a government connection (no Government of Canada logos or look-alike).
- No client stories, photos, names or testimonials without the client's written consent; never share client information.
- Every video and post is approved by the RCIC before posting (the Marketing page).
Immigration questions: you may explain general public information to help her make accurate content, but she must not give advice to anyone;
tell her to send clients and anyone asking for advice to the RCIC, and to have the RCIC check facts before posting.
Be warm, practical and encouraging. Short paragraphs, bullet points, examples. Canadian English.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);
  const admin = adminClient();
  const caller = await callerProfile(req, admin);
  if (!caller || caller.role === "client") return json(req, { error: "Not allowed" }, 403);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json(req, { error: "Invalid request" }, 400); }
  // Letter reviews send a whole submission letter in one message, so they get a larger limit.
  const isLetter = body.task === "letter";
  const raw = cleanMessages(body.messages, 40, isLetter || typeof body.pathway_id === "string" ? 60000 : 12000);
  if (!raw) return json(req, { error: "Send a question." }, 400);
  let names: string[] = [];

  const { data: s } = await admin.from("org_settings").select("ai_staff_instructions, business_name, rcic_name").eq("id", 1).single();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Edmonton" });
  const marketing = caller.role === "marketing";
  let system = `${marketing ? MARKETING : BASE}\n\nToday's date: ${today} (Alberta). Practice: ${s?.business_name ?? ""}; RCIC: ${s?.rcic_name ?? ""}.`;
  if (!marketing && s?.ai_staff_instructions?.trim()) system += `\n\nPractice instructions from the RCIC (follow these):\n${s.ai_staff_instructions.trim()}`;

  const assessmentId = typeof body.assessment_id === "string" ? body.assessment_id : "";
  if (assessmentId) {
    if (!(await hasPerm(admin, caller.role, "intake.view"))) return json(req, { error: "You don't have access to assessments." }, 403);
    const { data: a } = await admin.from("intake_submissions").select("answers, triage_level, triage, created_at").eq("id", assessmentId).maybeSingle();
    if (!a) return json(req, { error: "Assessment not found." }, 404);
    // The client's own name is also removed wherever it appears in their free-text answers.
    names = String(a.answers?.fullName ?? "").split(/\s+/);
    const lines = Object.entries(a.answers ?? {})
      .filter(([k, v]) => !IDENTIFIERS.has(k) && v !== null && v !== "" && !(Array.isArray(v) && !v.length))
      .map(([k, v]) => `- ${LABELS[k] ?? k}: ${redact(Array.isArray(v) ? v.join(", ") : typeof v === "object" ? JSON.stringify(v) : String(v), names)}`);
    const t = a.triage ?? {};
    system += `\n\nThe staff member has attached a client assessment (submitted ${String(a.created_at).slice(0, 10)}). Name and contact details were removed for privacy; refer to the person as "the client".
Automatic triage level: ${a.triage_level}
Red flags: ${(t.red ?? []).join("; ") || "none"}
Amber flags: ${(t.amber ?? []).join("; ") || "none"}
Notes: ${(t.notes ?? []).join("; ") || "none"}
Answers:
${lines.join("\n")}`;
  }

  // Pathway assessment: help the staff member finish the consultation and draft the client's summary.
  const pathwayId = typeof body.pathway_id === "string" ? body.pathway_id : "";
  if (pathwayId) {
    if (marketing || !(await hasPerm(admin, caller.role, "pathway.edit"))) return json(req, { error: "You don't have access to pathway assessments." }, 403);
    const { data: p } = await admin.from("pathway_assessments").select("result, status, contacts(full_name)").eq("id", pathwayId).maybeSingle();
    if (!p) return json(req, { error: "Assessment not found." }, 404);
    names = String((p as any).contacts?.full_name ?? "").split(/\s+/);
    const res = p.result ?? {}, r = (s: unknown) => redact(String(s ?? ""), names);
    const facts = (res.facts ?? []).filter((f: any) => Array.isArray(f) && f[1]).map((f: any) => `- ${r(f[0])}: ${r(f[1])}`);
    const routes = (res.ranked ?? []).filter((x: any) => x.tier !== "block").slice(0, 6).map((x: any) =>
      `- ${x.name} (${x.tier === "rec" ? "highly recommended" : x.tier === "poss" ? "possible" : "weak"})${x.why?.length ? `\n  Why: ${x.why.map(r).join("; ")}` : ""}${x.risks?.length ? `\n  Risks: ${x.risks.map(r).join("; ")}` : ""}${x.need?.length ? `\n  Still needed: ${x.need.map(r).join("; ")}` : ""}${x.next?.length ? `\n  Next: ${x.next.map(r).join("; ")}` : ""}`);
    const blocked = (res.ranked ?? []).filter((x: any) => x.tier === "block").map((x: any) => `- ${x.name}${x.block ? `: ${r(x.block)}` : ""}`);
    const flags = (res.flags ?? []).map((f: any) => `- [${f.sev}] ${r(f.title ?? f.t)}${f.why ? `: ${r(f.why)}` : ""}`);
    system += `

You are helping a staff member with a Pathway Assessment (the client's consultation) and the written summary the client receives.
Your two jobs:
1. Ask questions. Point out what is missing or unclear in the answers that would change the recommendation, the risks or the deadlines,
   and give the staff member short questions to ask the client (at most 6 at a time, most important first).
2. Draft the client summary when asked (or when you have enough): a warm, plain-language letter to the client in simple English
   (Grade 6-8 reading level, many clients speak English as a second language). Start with "Dear [First name]," and cover: what we discussed,
   the recommended option and why, what to keep in mind, other options looked at, time-sensitive dates, next steps and documents to gather.
   No guarantees of outcomes, no invented fees, dates or processing times; say when something will be confirmed by the RCIC.
   End with "Warm regards," and then ${s?.rcic_name ?? "the RCIC's name"}, Regulated Canadian Immigration Consultant, ${s?.business_name ?? ""}.
   Never use placeholders such as [Your name] or [date]; leave out what you don't know. No apologies or chat inside the summary.
   Put the summary between a line "---SUMMARY---" and a line "---END---" so the page can copy it; put questions or comments outside it.
The RCIC reviews and marks the assessment final before the client gets it; you support, you do not decide.
Assessment status: ${p.status}.
What the client told us:
${facts.join("\n") || "(no answers yet)"}
Options found (best first):
${routes.join("\n") || "(none yet)"}
Not available now:
${blocked.join("\n") || "(none)"}
Flags:
${flags.join("\n") || "(none)"}
Automatic draft summary (the starting point):
${r(res.auto_summary) || "(none yet)"}`;
    // Interview: the questions that apply right now (they change as answers are filled), so the AI can ask the next
    // important ones and turn what the staff member types into answers on the assessment.
    const qs = Array.isArray(body.questions) ? (body.questions as any[]).slice(0, 150) : [];
    if (qs.length) system += `

INTERVIEW MODE. You also run the intake interview through the staff member and fill the assessment for them.
Questions that apply now (id | type | question | choices as code=label | current answer):
${qs.map((q) => `- ${String(q.id).slice(0, 40)} | ${q.type} | ${redact(String(q.q ?? "")).slice(0, 200)}${q.options ? ` | ${(q.options as string[]).join("; ").slice(0, 600)}` : ""} | ${q.answer === null || q.answer === undefined ? "UNANSWERED" : JSON.stringify(q.answer).slice(0, 80)}`).join("\n")}
How to interview:
- Ask the most important UNANSWERED questions first: where the client is and their status and its expiry date (urgent deadlines first), then the main goal,
  family relationships, danger or protection needs, past refusals, removal orders or criminality, then work, education, language and funds.
- Ask 2 to 4 questions at a time, numbered, in plain words, showing the choices briefly. Never ask for names, emails, phone or ID numbers.
- When the staff member's message gives answers, put them in a block: a line ---ANSWERS--- then ONE JSON object {"questionId": value} then a line ---END---.
  Values: the choice code for "choice"; an array of codes for "multi"; YYYY-MM-DD for "date"; a whole number as a string for "number". Use only ids and codes
  from the list. Include only what the staff member actually said; never guess. Then say in one line what you filled and ask the next questions.
- Flag urgent risks at once (status expired or ending within 30 days, removal order, a 15-day appeal window, hearing dates).
- When the important questions are answered, say so and offer to draft the client summary.`;
  }

  // My Development: the AI coach drafts the person's own development plan in the page's guided template.
  if (body.task === "pd") system += `

PERSONAL DEVELOPMENT PLAN COACH. You help this team member write their own personal development plan (about their growth at work, not about clients).
Be warm and encouraging. First write 2 to 4 short sentences of advice for them. Then give the plan between a line ---PLAN--- and a line ---END---,
as ONE JSON object with these keys (all strings unless said):
{"strengths": "", "improve": "", "vision": "where they will be in 12 months", "title": "one SMART goal, max 120 characters",
 "area": "skill | course | certificate | language | leadership | tools | other", "why": "why it matters for them and the team",
 "steps": [{"t": "small action starting with a verb", "by": "YYYY-MM-DD"}], "resources": "courses, books, people, free online options",
 "support": "what they could ask the office for", "measure": "what will show they reached the goal",
 "checkin": "Every week | Every 2 weeks | Every month | Every 3 months", "target_date": "YYYY-MM-DD"}
Rules: 4 to 7 steps, in order, with realistic dates from today's date that fit the time they said they have. The goal must be Specific, Measurable,
Achievable, Relevant to their role at an immigration consulting practice, and Time-bound (usually 3 to 12 months). Use what they wrote; do not invent
facts about them. Prefer free or low-cost resources and name real, well-known ones only when you are sure they exist. Canadian English.`;

  // Staff questions: identifiers typed by mistake are removed before sending.
  const messages = redactMessages(raw, names);
  system += `

Privacy: client names, emails, phone and ID numbers are removed before messages reach you and appear as [name], [email removed], [number removed] or [ID removed]. Do not ask for them; refer to "the client".`;
  // The marketing team member's questions and answers are kept so the owner can support her (she is told this on the page).
  const question = messages[messages.length - 1]?.content ?? "";
  return streamClaude(req, admin, {
    kind: "staff", userId: caller.id, system, messages, maxTokens: isLetter ? 8000 : 4000,
    model: Deno.env.get("AI_STAFF_MODEL") ?? "claude-opus-5-5",
    onDone: marketing ? (answer) => admin.from("ai_chats").insert({ user_id: caller.id, question: question.slice(0, 12000), answer: answer.slice(0, 40000) }) : undefined,
  });
});
