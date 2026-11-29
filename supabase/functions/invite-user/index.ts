// Invites a staff member (or client) by email and assigns their role. Caller needs the staff.manage permission.
import { adminClient, callerProfile, COMPANY_DOMAIN, corsHeaders, escapeHtml, hasPerm, isCompanyEmail, json, sendEmail } from "../_shared/common.ts";

const ROLES = ["owner", "rcic", "case_manager", "bookkeeper", "assistant", "marketing", "client"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);
  const admin = adminClient();

  const caller = await callerProfile(req, admin);
  if (!caller || !(await hasPerm(admin, caller.role, "staff.manage"))) return json(req, { error: "Not allowed" }, 403);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json(req, { error: "Invalid request" }, 400); }

  // Lost phone: an owner clears someone's authenticator so they set up a new one at their next sign-in.
  if (body.action === "reset_mfa") {
    if (caller.role !== "owner") return json(req, { error: "Only an owner can reset two-step verification." }, 403);
    const userId = String(body.user_id ?? "");
    if (userId === caller.id) return json(req, { error: "Ask the other owner to reset yours." }, 400);
    const { data: f, error: le } = await admin.auth.admin.mfa.listFactors({ userId });
    if (le) return json(req, { error: le.message }, 400);
    for (const x of f?.factors ?? []) await admin.auth.admin.mfa.deleteFactor({ id: x.id, userId });
    await admin.from("audit_log").insert({ actor_id: caller.id, action: "mfa_reset", entity: "profile", entity_id: userId, details: {} });
    return json(req, { ok: true });
  }

  const origin0 = req.headers.get("origin") ?? "https://gracefulimmigration.ca";
  const appUrl = `${origin0.includes("github.io") ? origin0 + "/Graceful-Immigration-Consultant" : origin0}/app/`;

  // Who has never signed in (their invite may have expired): { user_id: last_sign_in_at | null }.
  if (body.action === "signin_status") {
    const out: Record<string, string | null> = {};
    for (let page = 1; page <= 10; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
      if (error) return json(req, { error: error.message }, 400);
      for (const u of data.users) out[u.id] = u.last_sign_in_at ?? null;
      if (data.users.length < 200) break;
    }
    return json(req, { status: out });
  }

  // A new invite link for someone who has never signed in (the first link expired). Sent by email from our mailbox.
  if (body.action === "resend") {
    const userId = String(body.user_id ?? "");
    const { data: u, error: ue } = await admin.auth.admin.getUserById(userId);
    if (ue || !u?.user?.email) return json(req, { error: "Account not found." }, 404);
    const { data: prof } = await admin.from("profiles").select("full_name, role, active").eq("id", userId).single();
    if (!prof?.active) return json(req, { error: "This account is deactivated. Tick “Account active” in Change access first." }, 400);
    if (prof.role === "owner" && caller.role !== "owner") return json(req, { error: "Only an owner can do this for an owner." }, 403);
    const signedIn = !!u.user.last_sign_in_at, email = u.user.email.toLowerCase();
    let r = await admin.auth.admin.generateLink({ type: signedIn ? "recovery" : "invite", email, options: { redirectTo: appUrl } });
    if (r.error) r = await admin.auth.admin.generateLink({ type: "recovery", email, options: { redirectTo: appUrl } });
    const link = r.data?.properties?.action_link;
    if (r.error || !link) return json(req, { error: r.error?.message ?? "Could not create the link." }, 400);
    const first = (prof.full_name || "").split(" ")[0] || "there";
    const html = `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;color:#1C2333">
      <div style="background:#0B2A5C;padding:22px 26px;border-radius:14px 14px 0 0;border-bottom:3px solid #D6A23A"><div style="color:#D6A23A;font-size:12px;font-weight:700;letter-spacing:.08em">GRACEFUL IMMIGRATION CONSULTANT INC.</div>
        <div style="color:#fff;font-size:21px;font-weight:700;margin-top:4px">${signedIn ? "Set a new password" : "Your Practice Hub access"}</div></div>
      <div style="border:1px solid #ECE6DA;border-top:0;border-radius:0 0 14px 14px;padding:24px 26px">
        <p>Hi ${escapeHtml(first)},</p>
        <p>${signedIn ? "Here is a link to set a new password for the Graceful Practice Hub." : `${escapeHtml(caller.full_name || "The office")} has sent you a new link to open your Graceful Practice Hub account and choose your password.`}</p>
        <p style="text-align:center;margin:26px 0"><a href="${link}" style="background:linear-gradient(180deg,#F7D47F,#E2AE45);color:#2A1C04;font-weight:700;text-decoration:none;padding:13px 26px;border-radius:12px;display:inline-block">${signedIn ? "Set my password" : "Open my account"}</a></p>
        <p style="font-size:13px;color:#667085">For security this link works <b>once</b> and only for about <b>one hour</b>. If it has expired, ask the office to send a new one. Sign in with this email address: <b>${escapeHtml(email)}</b>.</p>
        <p style="font-size:13px;color:#667085">After choosing your password you will set up two-step verification with an authenticator app on your phone.</p></div></div>`;
    const sent = await sendEmail(email, signedIn ? "Set your Practice Hub password" : "Your new Practice Hub invitation", html);
    if (!sent) return json(req, { error: "The email could not be sent. Check Microsoft 365 email in Business Settings → Integrations." }, 502);
    await admin.from("audit_log").insert({ actor_id: caller.id, action: "invite_resent", entity: "profile", entity_id: userId, details: { email, kind: signedIn ? "recovery" : "invite" } });
    return json(req, { ok: true, email, kind: signedIn ? "recovery" : "invite" });
  }

  const email = String(body.email ?? "").trim().toLowerCase();
  const fullName = String(body.full_name ?? "").trim().slice(0, 120);
  const jobTitle = String(body.job_title ?? "").trim().slice(0, 80) || null;
  const role = String(body.role ?? "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json(req, { error: "Enter a valid email address." }, 400);
  if (!fullName) return json(req, { error: "Enter the person's name." }, 400);
  if (!ROLES.includes(role)) return json(req, { error: "Choose a role." }, 400);
  if (role !== "client" && !isCompanyEmail(email)) return json(req, { error: `Staff must use a company email address (@${COMPANY_DOMAIN}).` }, 400);
  if (role === "owner" && caller.role !== "owner") return json(req, { error: "Only an owner can invite another owner." }, 403);

  const origin = req.headers.get("origin") ?? "https://gracefulimmigration.ca";
  const redirectTo = `${origin.includes("github.io") ? origin + "/Graceful-Immigration-Consultant" : origin}/app/`;

  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { data: { full_name: fullName }, redirectTo });
  if (error) {
    const msg = /already/i.test(error.message) ? "Someone with this email already has an account." : error.message;
    return json(req, { error: msg }, 400);
  }
  const userId = data.user.id;
  await admin.auth.admin.updateUserById(userId, { app_metadata: { role } });
  await admin.from("profiles").upsert({ id: userId, email, full_name: fullName, job_title: jobTitle, role, active: true });
  await admin.from("audit_log").insert({
    actor_id: caller.id, action: "invited", entity: "profile", entity_id: userId, details: { email, role },
  });
  return json(req, { ok: true, id: userId });
});
