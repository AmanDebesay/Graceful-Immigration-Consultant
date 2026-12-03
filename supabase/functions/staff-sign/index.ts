// Staff agreements signed online (like DocuSign).
//   view  (public, private link token)  -> the agreement to read, with signatures so far
//   sign  (public, private link token)  -> the employee signs; the owner is told; complete when both have signed
//   email (owner, staff.manage)         -> emails the employee their private signing link from the office mailbox
import { adminClient, callerProfile, corsHeaders, escapeHtml, hasPerm, json, rateLimit, sendEmail } from "../_shared/common.ts";
import { HUB, notifyTeams } from "../_shared/m365.ts";

const SITE = "https://gracefulimmigration.ca";
const shell = (title: string, inner: string) => `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:580px;margin:0 auto;color:#1C2333">
  <div style="background:#0B2A5C;padding:22px 26px;border-radius:14px 14px 0 0;border-bottom:3px solid #D6A23A"><div style="color:#D6A23A;font-size:12px;font-weight:700;letter-spacing:.08em">GRACEFUL IMMIGRATION CONSULTANT INC.</div>
  <div style="color:#fff;font-size:21px;font-weight:700;margin-top:4px">${title}</div></div>
  <div style="border:1px solid #ECE6DA;border-top:0;border-radius:0 0 14px 14px;padding:24px 26px">${inner}</div></div>`;
const button = (href: string, label: string) => `<p style="text-align:center;margin:26px 0"><a href="${href}" style="background:linear-gradient(180deg,#F7D47F,#E2AE45);color:#2A1C04;font-weight:700;text-decoration:none;padding:13px 28px;border-radius:12px;display:inline-block">${label}</a></p>`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);
  const admin = adminClient();
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json(req, { error: "Invalid request" }, 400); }
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  const ua = (req.headers.get("user-agent") ?? "").slice(0, 300);

  if (body.action === "email") {
    const caller = await callerProfile(req, admin);
    if (!caller || !(await hasPerm(admin, caller.role, "staff.manage"))) return json(req, { error: "Not allowed" }, 403);
    const { data: a } = await admin.from("staff_agreements").select("id, number, status, sign_token, employee_name, employee_email, role_title, employer_signed_at, data").eq("id", String(body.id ?? "")).maybeSingle();
    if (!a || a.status !== "sent" || !a.sign_token) return json(req, { error: "Send the agreement for signature first." }, 400);
    const to = String(a.employee_email || a.data?.employee_email || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) return json(req, { error: "The employee's email address is missing or not valid." }, 400);
    const link = `${SITE}/public/staff-sign.html?t=${a.sign_token}`, first = String(a.employee_name || "").split(" ")[0] || "there";
    const kind = a.data?.kind === "contractor" ? "contractor agreement" : "employment agreement";
    const note = String(body.message ?? "").trim().slice(0, 1500);
    const ok = await sendEmail(to, `Please sign your ${kind}: ${a.number}`, shell("Your agreement is ready to sign", `
      <p>Hi ${escapeHtml(first)},</p>
      <p>Your ${escapeHtml(kind)}${a.role_title ? ` for the role of <b>${escapeHtml(a.role_title)}</b>` : ""} (${escapeHtml(a.number)}) is ready${a.employer_signed_at ? " and has been signed by the employer" : ""}. Please read it carefully and sign it online. It takes about two minutes and works on a phone or computer.</p>
      ${note ? `<p style="background:#FBF6EC;border-left:3px solid #D6A23A;padding:10px 14px;white-space:pre-wrap">${escapeHtml(note)}</p>` : ""}
      ${button(link, "Review and sign")}
      <p style="font-size:13px;color:#667085">This private link is only for you. Do not forward it. If you have questions before signing, reply to this email or call (403) 915-4230. You can open the same link later to download the signed copy.</p>`));
    if (!ok) return json(req, { error: "The email could not be sent. Check Microsoft 365 email in Business Settings → Integrations." }, 502);
    await admin.from("staff_agreement_events").insert({ agreement_id: a.id, event: `Signing link emailed to ${to}`, actor_id: caller.id });
    return json(req, { ok: true, to });
  }

  const token = String(body.token ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(token)) return json(req, { error: "This signing link is not valid." }, 400);
  if (!(await rateLimit(req, admin, "staff-sign", 60, 60)).allowed) return json(req, { error: "Too many attempts. Please try again later." }, 429);

  if (body.action === "view") {
    const { data, error } = await admin.rpc("staff_sign_view", { p_token: token, p_ip: ip, p_ua: ua });
    if (error) return json(req, { error: error.message }, 400);
    return json(req, data);
  }
  if (body.action === "sign") {
    if (body.consent !== true) return json(req, { error: "Please confirm that you agree to sign electronically." }, 400);
    const { data, error } = await admin.rpc("staff_sign_sign", { p_token: token, p_name: String(body.name ?? "").slice(0, 120), p_signature: String(body.signature ?? ""), p_ip: ip, p_ua: ua });
    if (error) return json(req, { error: error.message }, 400);
    const { data: s } = await admin.from("org_settings").select("notify_email").eq("id", 1).single();
    const url = `${HUB}#/staff-agreements/${data.id}`;
    if (s?.notify_email) await sendEmail(s.notify_email, `Staff agreement ${data.number} signed by ${data.employee_name}`, shell(data.complete ? "Staff agreement fully signed" : "Staff agreement signed by the employee",
      `<p><b>${escapeHtml(String(body.name))}</b> signed staff agreement <b>${escapeHtml(data.number)}</b>.${data.complete ? " Both parties have signed: it is now the record, and payroll uses its pay terms." : " Please countersign it in the dashboard."}</p>${button(url, data.complete ? "Open the agreement" : "Countersign now")}`)).catch(() => false);
    await notifyTeams(admin, data.complete ? "✍️ Staff agreement fully signed" : "✍️ Staff agreement signed by employee",
      `${String(body.name)} signed ${data.number}.${data.complete ? "" : " Waiting for the employer's signature."}`, url, false, "client").catch(() => null);
    return json(req, { ok: true, complete: data.complete });
  }
  return json(req, { error: "Unknown action" }, 400);
});
