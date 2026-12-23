// Client questionnaire by secure link (no account needed). Only a hash of the link's secret is stored.
// Public (by link):  get { token } | save { token, answers } | submit { token, answers }
// Staff (crm.edit, signed in with two-step verification): create { contact_id, case_id?, sections[], email?, send }
//   -> a new link (30 days) for the client, emailed to them when `send` is true; the link is also returned once.
import { adminClient, callerProfile, corsHeaders, escapeHtml, hasPerm, json, notifyStaff, rateLimit, sendEmail, sha256 } from "../_shared/common.ts";

const SITE = "https://gracefulimmigration.ca";
// Keep in step with public/js/qfields.js (the questions themselves live there).
const TITLES: Record<string, string> = { personal: "About you", passport: "Passport", contact: "Contact & address", status: "Status & past applications",
  education: "Education", work: "Work & activities", travel: "Travel history", family: "Family members", app_details: "Your application details", languages: "Languages",
  residences: "Countries you have lived in", addresses: "Address history", edu_summary: "Years of school", previous_relationships: "Previous marriages and relationships",
  relatives_canada: "Relatives in Canada", organizations: "Organizations and groups", government: "Government positions", military: "Military, police and national service",
  sponsor_status: "Your status as the sponsor", eligibility: "Sponsor eligibility questions", past_sponsorships: "People you sponsored before",
  relationship: "Your relationship", rel_visits: "Times you spent together", refugee: "Your refugee story and situation", g5_sponsor: "Group of Five member questions", child_info: "About the child you are sponsoring",
  background: "Background questions" };
const SECTIONS = Object.keys(TITLES);
const MAX_ANSWERS = 200_000;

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
      const { data: c } = await admin.from("contacts").select("id, full_name, email").eq("id", String(body.contact_id ?? "")).maybeSingle();
      if (!c) return json(req, { error: "Client not found." }, 404);
      const sections = (Array.isArray(body.sections) ? body.sections : []).map(String).filter((s: string) => SECTIONS.includes(s));
      if (!sections.length) return json(req, { error: "Choose at least one section." }, 400);
      const to = String(body.email ?? c.email ?? "").trim().toLowerCase();
      if (body.send && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) return json(req, { error: "Add a valid email address for the client." }, 400);
      const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
      // Earlier unfinished links for this client stop working, so only the newest one is live.
      await admin.from("client_questionnaires").update({ status: "cancelled" }).eq("contact_id", c.id).in("status", ["sent", "in_progress"]);
      const { data: row, error } = await admin.from("client_questionnaires").insert({ contact_id: c.id, case_id: body.case_id || null, token_hash: await sha256(token),
        sections, sent_to: body.send ? to : null, sent_by: staff.id }).select("id, expires_at").single();
      if (error) throw new Error(error.message);
      const link = `${SITE}/public/questionnaire.html?t=${token}`;
      if (body.send) {
        const first = escapeHtml(String(c.full_name || "").split(" ")[0] || "there");
        const ok = await sendEmail(to, "Please complete your information for your immigration file", `<div style="font-family:Arial,sans-serif;max-width:600px;color:#1C2333;font-size:15px;line-height:1.6">
          <p>Hello ${first},</p><p>To prepare your application, please fill in the information below. It takes about 15–30 minutes. You can save and come back later using the same link.</p>
          <p><b>Sections:</b> ${sections.map((s: string) => escapeHtml(TITLES[s])).join(" · ")}</p>
          <p style="margin:24px 0"><a href="${link}" style="background:#C9962B;color:#1B1405;padding:14px 26px;border-radius:10px;font-weight:bold;text-decoration:none;display:inline-block">Open my questionnaire</a></p>
          <p style="font-size:13px;color:#667085">This private link works for 30 days. Please do not share it. Your answers are sent securely to Graceful Immigration Consultant Inc.</p>
          <p>Questions? Reply to this email or call (403) 915-4230.</p></div>`);
        if (!ok) return json(req, { ok: true, link, emailed: false, warning: "The link was made but the email could not be sent. Copy the link and send it yourself." });
      }
      await admin.from("activities").insert({ type: "note", contact_id: c.id, author_id: staff.id, body: `Questionnaire ${body.send ? `emailed to ${to}` : "link made"}: ${sections.map((s: string) => TITLES[s]).join(", ")}.` });
      return json(req, { ok: true, id: row.id, link, emailed: !!body.send, expires_at: row.expires_at });
    }

    // ── Client, by link ──
    if (!["get", "save", "submit"].includes(body.action)) return json(req, { error: "Unknown action" }, 400);
    if (!(await rateLimit(req, admin, `q-${body.action}`, body.action === "get" ? 60 : 40, 10)).allowed) return json(req, { error: "Too many requests. Please wait a few minutes." }, 429);
    const token = String(body.token ?? "");
    if (!/^[a-f0-9]{64}$/.test(token)) return json(req, { error: "This link is not valid. Please use the link in your email." }, 404);
    const { data: q } = await admin.from("client_questionnaires").select("id, contact_id, sections, answers, status, expires_at, contacts(full_name)").eq("token_hash", await sha256(token)).maybeSingle();
    if (!q || q.status === "cancelled") return json(req, { error: "This link is no longer active. Please ask our office for a new one." }, 404);
    if (Date.parse(q.expires_at) < Date.now()) return json(req, { error: "This link has expired. Please ask our office for a new one." }, 410);
    const done = ["submitted", "applied"].includes(q.status);

    if (body.action === "get") {
      if (!done && q.status === "sent") await admin.from("client_questionnaires").update({ opened_at: new Date().toISOString() }).eq("id", q.id);
      return json(req, { sections: q.sections, answers: q.answers, submitted: done, first: String((q as any).contacts?.full_name || "").split(" ")[0] || "" });
    }
    if (done) return json(req, { error: "This questionnaire was already sent to our office. Thank you! If something changed, please tell us by email or phone." }, 409);
    const answers = clean(body.answers, q.sections);
    if (JSON.stringify(answers).length > MAX_ANSWERS) return json(req, { error: "That is too much text. Please shorten your answers." }, 400);
    const submit = body.action === "submit";
    await admin.from("client_questionnaires").update({ answers, status: submit ? "submitted" : "in_progress", ...(submit ? { submitted_at: new Date().toISOString() } : {}) }).eq("id", q.id);
    if (submit) {
      const name = (q as any).contacts?.full_name || "A client";
      await notifyStaff(admin, "crm.view", "task", `Questionnaire received: ${name}`, "Review the answers and apply them to the client file.", `#/contacts/${q.contact_id}?tab=known`);
    }
    return json(req, { ok: true, submitted: submit });
  } catch (e) {
    console.error("questionnaire", (e as Error).message);
    return json(req, { error: "Something went wrong. Please try again." }, 500);
  }
});
