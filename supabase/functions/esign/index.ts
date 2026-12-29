// Graceful Sign: our own e-signature for any PDF (like DocuSign).
// Public (private link token + a 6-digit code sent to the signer's email):
//   open     -> who is signing what (no document yet)
//   code     -> emails a one-time code to the signer
//   verify   -> checks the code, starts a 60-minute signing session
//   doc      -> the PDF to read and this signer's boxes (session)
//   sign     -> saves the signer's signature and boxes; sends to the next signer; completes when everyone signed
//   decline  -> the signer refuses to sign (with a reason)
// Staff (signed in, esign.send):  send | remind | finalize | file
// Daily job (x-alert-secret):     cron  -> reminders and expiry
import { PDFDocument, StandardFonts, rgb } from "npm:pdf-lib@1.17.1";
import { certificatePdf, stampPdf } from "./stamp.ts";
import { adminClient, callerProfile, corsHeaders, escapeHtml, hasPerm, json, rateLimit, sendEmail, sha256 } from "../_shared/common.ts";
import { HUB, graphConfigured, graphSendMail, notifyTeams, type Attachment } from "../_shared/m365.ts";
import { cleanName, clientFolder, putBytes } from "../_shared/drive.ts";

const SITE = "https://gracefulimmigration.ca";
const TZ = "America/Edmonton";
const e = (s: unknown) => escapeHtml(String(s ?? ""));
const when = (d?: string | null) => (d ? new Date(d).toLocaleString("en-CA", { timeZone: TZ, dateStyle: "medium", timeStyle: "short" }) + " (Alberta time)" : "");
const ymd = (d = new Date()) => d.toLocaleDateString("en-CA", { timeZone: TZ });
const mask = (m: string) => m.replace(/^(.)(.*)(@.*)$/, (_, a, b, c) => a + "*".repeat(Math.min(6, Math.max(2, b.length))) + c);
const hex = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n))).map((b) => b.toString(16).padStart(2, "0")).join("");
const pepper = () => Deno.env.get("SUPABASE_URL") ?? "";
const linkFor = (token: string) => `${SITE}/public/esign.html?t=${token}`;

const shell = (title: string, inner: string) => `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:580px;margin:0 auto;color:#1C2333">
  <div style="background:#fff;border:1px solid #ECE6DA;border-bottom:0;border-radius:14px 14px 0 0;padding:18px 26px 14px;text-align:center"><img src="${SITE}/public/img/logo-sig.png" width="104" height="104" alt="Graceful Immigration Consultant Inc." style="display:inline-block;width:104px;height:104px;border:0"></div>
  <div style="background:#0B2A5C;padding:18px 26px;border-bottom:3px solid #D6A23A"><div style="color:#D6A23A;font-size:12px;font-weight:700;letter-spacing:.08em">GRACEFUL SIGN · SECURE DOCUMENT SIGNING</div>
  <div style="color:#fff;font-size:21px;font-weight:700;margin-top:4px">${title}</div></div>
  <div style="border:1px solid #ECE6DA;border-top:0;border-radius:0 0 14px 14px;padding:24px 26px;line-height:1.55">${inner}
  <p style="font-size:12px;color:#8A93A3;margin-top:22px">Questions? Reply to this email or call (403) 915-4230. Graceful Immigration Consultant Inc., Calgary, Alberta.</p></div></div>`;
const button = (href: string, label: string) => `<p style="text-align:center;margin:26px 0"><a href="${href}" style="background:linear-gradient(180deg,#F7D47F,#E2AE45);color:#2A1C04;font-weight:700;text-decoration:none;padding:14px 26px;border-radius:10px;display:inline-block">${label}</a></p>`;

// Base64 of the PDF, in pieces (a whole file at once is too big for one call).
const b64 = (u: Uint8Array) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
// Sends an email with the signed PDF attached, from the office mailbox (Microsoft 365). Returns false when that isn't possible.
async function mailWithFile(to: string, subject: string, html: string, attachments: Attachment[]) {
  if (!graphConfigured()) return false;
  try {
    const { data } = await adminClient().from("integration_settings").select("shared_mailbox").eq("id", 1).single();
    await graphSendMail({ from: data?.shared_mailbox ?? "info@gracefulimmigration.ca", to: [to], subject, html, attachments });
    return true;
  } catch (x) { console.error("attach send", x); return false; }
}

type Env = Record<string, any>;
type Signer = Record<string, any>;
type Field = Record<string, any>;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);
  const admin = adminClient();
  let body: Record<string, any>;
  try { body = await req.json(); } catch { return json(req, { error: "Invalid request" }, 400); }
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  const ua = (req.headers.get("user-agent") ?? "").slice(0, 300);
  const action = String(body.action ?? "");

  const event = (envelope_id: string, kind: string, signer_id: string | null = null, detail: Record<string, unknown> = {}, actor_id: string | null = null, withClient = true) =>
    admin.from("sign_events").insert({ envelope_id, signer_id, kind, detail, actor_id, ip: withClient ? ip : null, user_agent: withClient ? ua : null });

  const load = async (id: string) => {
    const [{ data: env }, { data: signers }, { data: fields }] = await Promise.all([
      admin.from("sign_envelopes").select("*").eq("id", id).maybeSingle(),
      admin.from("sign_signers").select("*").eq("envelope_id", id).order("sign_order").order("created_at"),
      admin.from("sign_fields").select("*").eq("envelope_id", id),
    ]);
    return { env: env as Env | null, signers: (signers ?? []) as Signer[], fields: (fields ?? []) as Field[] };
  };
  // Whose turn it is: everyone not yet signed, or (in order) only the lowest step still open.
  const current = (env: Env, signers: Signer[]) => {
    const open = signers.filter((s) => s.status !== "signed" && s.status !== "declined");
    if (!env.in_order || !open.length) return open;
    const step = Math.min(...open.map((s) => s.sign_order));
    return open.filter((s) => s.sign_order === step);
  };
  const senderName = async (env: Env) => {
    if (!env.created_by) return "Graceful Immigration Consultant Inc.";
    const { data } = await admin.from("profiles").select("full_name").eq("id", env.created_by).maybeSingle();
    return data?.full_name || "Graceful Immigration Consultant Inc.";
  };
  const notifyOwner = async (env: Env, title: string, text: string) => {
    if (env.created_by) await admin.from("user_notifications").insert({ user_id: env.created_by, kind: "signed", title, body: text, link: `#/esign/${env.id}` });
    await notifyTeams(admin, title, text, `${HUB}#/esign/${env.id}`, false, "client").catch(() => {});
  };

  async function invite(env: Env, s: Signer, reminder: boolean, actor: string | null = null) {
    const from = await senderName(env), first = String(s.name).split(" ")[0] || "there";
    const subject = `${reminder ? "Reminder: " : ""}Please sign: ${env.title}`;
    const ok = await sendEmail(s.email, subject, shell(reminder ? "A document is still waiting for your signature" : "A document is ready for you to sign", `
      <p>Hello ${e(first)},</p>
      <p><b>${e(from)}</b> of Graceful Immigration Consultant Inc. asks you to review and sign <b>${e(env.title)}</b>${s.role_label ? ` as <b>${e(s.role_label)}</b>` : ""}.</p>
      ${env.message ? `<p style="background:#FBF6EC;border-left:3px solid #D6A23A;padding:10px 14px;white-space:pre-wrap">${e(env.message)}</p>` : ""}
      ${button(linkFor(s.token), "Review and sign")}
      <p style="font-size:13px;color:#667085">For your security we will email you a 6-digit code when you open the link. This link is only for you: please do not forward it.${env.expires_at ? ` It works until ${e(when(env.expires_at))}.` : ""}</p>`));
    if (!ok) throw new Error(`The email to ${s.email} could not be sent. Check Microsoft 365 email in Business Settings → Integrations.`);
    const now = new Date().toISOString();
    await admin.from("sign_signers").update(reminder ? { last_reminded_at: now } : { status: s.status === "waiting" ? "sent" : s.status, sent_at: s.sent_at ?? now, last_reminded_at: now }).eq("id", s.id);
    await event(env.id, reminder ? "reminded" : "emailed", s.id, { to: s.email }, actor, false);
  }

  // ── Daily job ──
  if (action === "cron") {
    const secret = Deno.env.get("IRCC_ALERT_SECRET");
    if (!secret || req.headers.get("x-alert-secret") !== secret) return json(req, { error: "Not allowed" }, 403);
    const { data: list } = await admin.from("sign_envelopes").select("id").eq("status", "sent").limit(500);
    let reminded = 0, expired = 0;
    for (const { id } of list ?? []) {
      const { env, signers } = await load(id);
      if (!env) continue;
      if (env.expires_at && new Date(env.expires_at).getTime() < Date.now()) {
        await admin.from("sign_envelopes").update({ status: "expired", updated_at: new Date().toISOString() }).eq("id", id);
        await event(id, "expired", null, {}, null, false);
        await notifyOwner(env, "Signing link expired", `${env.title}: not everyone signed before the link expired. Extend it or send it again.`);
        expired++; continue;
      }
      if (!env.remind_days) continue;
      const due = Date.now() - env.remind_days * 864e5;
      for (const s of current(env, signers)) {
        const last = new Date(s.last_reminded_at ?? s.sent_at ?? env.sent_at).getTime();
        if (["sent", "viewed"].includes(s.status) && last < due) { await invite(env, s, true).catch((x) => console.error(x)); reminded++; }
      }
    }
    return json(req, { ok: true, reminded, expired });
  }

  // ── Staff actions ──
  if (["send", "remind", "finalize", "file", "send_copy", "certificate", "remake"].includes(action)) {
    const caller = await callerProfile(req, admin);
    if (!caller || caller.role === "client" || !(await hasPerm(admin, caller.role, "esign.send"))) return json(req, { error: "Not allowed" }, 403);
    const { env, signers, fields } = await load(String(body.id ?? ""));
    if (!env) return json(req, { error: "Document not found." }, 404);
    try {
      if (action === "send") {
        if (env.status !== "draft") throw new Error("This document was already sent.");
        if (!env.original_path) throw new Error("Upload the PDF first.");
        if (env.ircc_esign === "no") throw new Error("You marked this as an IRCC form that IRCC does not accept with an electronic signature. It must be signed by hand.");
        if (!signers.length) throw new Error("Add at least one person to sign.");
        for (const s of signers) {
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(s.email || "").trim())) throw new Error(`The email address for ${s.name} is not valid.`);
          if (!fields.some((f) => f.signer_id === s.id)) throw new Error(`Place at least one box for ${s.name} to sign or fill.`);
        }
        const now = new Date();
        const expires = new Date(now.getTime() + env.expires_days * 864e5).toISOString();
        const { error } = await admin.from("sign_envelopes").update({ status: "sent", sent_at: now.toISOString(), expires_at: expires, updated_at: now.toISOString() }).eq("id", env.id).eq("status", "draft");
        if (error) throw error;
        env.status = "sent"; env.expires_at = expires;
        await event(env.id, "sent", null, { signers: signers.map((s) => ({ name: s.name, email: s.email, order: s.sign_order })), sha256: env.original_sha256 }, caller.id, true);
        for (const s of current(env, signers)) await invite(env, s, false, caller.id);
        return json(req, { ok: true });
      }
      if (action === "remind") {
        if (env.status !== "sent") throw new Error("Only a document waiting for signatures can be reminded.");
        const who = current(env, signers).filter((s) => !body.signer_id || s.id === body.signer_id);
        if (!who.length) throw new Error("No one to remind right now.");
        for (const s of who) await invite(env, s, s.status !== "waiting", caller.id);
        return json(req, { ok: true, count: who.length });
      }
      if (action === "finalize") {
        if (env.status === "completed" && env.final_path) return json(req, { ok: true });
        if (env.status !== "sent" || signers.some((s) => s.status !== "signed")) throw new Error("Not everyone has signed yet.");
        await finalize(env, signers, fields);
        return json(req, { ok: true });
      }
      if (action === "remake") {
        // The owner makes the signed PDF again from the saved signatures (e.g. a file that would not open). The file it
        // replaces is kept as signed-previous.pdf, and both fingerprints go into the audit trail.
        if (caller.role !== "owner") throw new Error("Only the owner can make the signed PDF again.");
        if (env.status !== "completed" || !env.final_path) throw new Error("The document is not complete yet.");
        const { data: old } = await admin.storage.from("esign").download(env.final_path);
        if (old) { const { error } = await admin.storage.from("esign").upload(`${env.id}/signed-previous.pdf`, old, { contentType: "application/pdf", upsert: true }); if (error) throw error; }
        const { out, digest } = await buildSigned(env, signers, fields);
        const { error: ue } = await admin.storage.from("esign").upload(env.final_path, out, { contentType: "application/pdf", upsert: true });
        if (ue) throw ue;
        const { error: de } = await admin.from("sign_envelopes").update({ final_sha256: digest, updated_at: new Date().toISOString() }).eq("id", env.id);
        if (de) throw de;
        await event(env.id, "remade", null, { previous_sha256: env.final_sha256, sha256: digest }, caller.id, false);
        await makeCertificate(env, signers, digest);
        return json(req, { ok: true });
      }
      if (action === "certificate") {
        if (env.status !== "completed" || !env.final_sha256) throw new Error("The document is not complete yet.");
        await makeCertificate(env, signers, env.final_sha256);
        return json(req, { ok: true });
      }
      if (action === "send_copy") {
        // The owner chooses who gets the signed PDF; it is attached to an email from the office mailbox.
        if (env.status !== "completed" || !env.final_path) throw new Error("The document is not complete yet.");
        const to = [...new Set(((body.to ?? []) as unknown[]).map((x) => String(x).trim().toLowerCase()).filter(Boolean))].slice(0, 10);
        if (!to.length) throw new Error("Choose who gets the copy.");
        for (const t of to) if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(t)) throw new Error(`${t} is not a valid email address.`);
        const { data: file } = await admin.storage.from("esign").download(env.final_path);
        if (!file) throw new Error("The signed PDF could not be read.");
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (bytes.length > 3_000_000) throw new Error("The signed PDF is larger than 3 MB, so it can't be attached. Download it and send it from Outlook or the client's portal.");
        const files: Attachment[] = [{ name: `${String(env.title).replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 100) || "Document"} - signed.pdf`, contentType: "application/pdf", contentBytes: b64(bytes) }];
        if (body.certificate === true) {
          const { data: c } = await admin.storage.from("esign").download(`${env.id}/certificate.pdf`);
          if (c) files.push({ name: `${String(env.title).replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 90) || "Document"} - certificate.pdf`, contentType: "application/pdf", contentBytes: b64(new Uint8Array(await c.arrayBuffer())) });
        }
        const note = String(body.message ?? "").trim().slice(0, 1500);
        const html = shell("Your signed document", `<p>Hello,</p><p>Please find attached the signed copy of <b>${e(env.title)}</b>. Please keep it for your records.</p>
          ${note ? `<p style="background:#FBF6EC;border-left:3px solid #D6A23A;padding:10px 14px;white-space:pre-wrap">${e(note)}</p>` : ""}`);
        for (const t of to) {
          if (!(await mailWithFile(t, `Signed copy: ${env.title}`, html, files))) throw new Error("The email could not be sent with the file. Check Microsoft 365 email in Business Settings → Integrations.");
          await event(env.id, "copy_sent", null, { to: t, certificate: body.certificate === true }, caller.id, false);
        }
        return json(req, { ok: true, count: to.length });
      }
      if (action === "file") {
        if (env.status !== "completed" || !env.final_path) throw new Error("The document is not complete yet.");
        if (!env.contact_id) throw new Error("Link the document to a client first.");
        await fileToDrive(env, caller.id);
        return json(req, { ok: true });
      }
    } catch (x) {
      return json(req, { error: (x as Error).message }, 400);
    }
  }

  // ── Public signing ──
  const rl = await rateLimit(req, admin, "esign", 120, 60);
  if (!rl.allowed) return json(req, { error: "Too many attempts. Please try again later." }, 429);
  const token = String(body.t ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(token)) return json(req, { error: "This link is not complete. Please use the full link from your email." }, 400);
  const { data: me } = await admin.from("sign_signers").select("*").eq("token", token).maybeSingle();
  if (!me) return json(req, { error: "This link is not valid. Please use the latest email you received." }, 404);
  const { env, signers, fields } = await load(me.envelope_id);
  if (!env) return json(req, { error: "This document is no longer available." }, 404);
  const closed = { voided: "This document was cancelled by the sender. You do not need to sign it.", expired: "This signing link has expired. Please ask your consultant to send it again.",
    declined: "This document was declined, so signing has stopped. Your consultant has been told.", draft: "This document is not ready yet." } as Record<string, string>;

  const session = async () => {
    const { data: sec } = await admin.from("sign_secrets").select("*").eq("signer_id", me.id).maybeSingle();
    const ok = sec?.session_hash && sec.session_expires_at && new Date(sec.session_expires_at).getTime() > Date.now()
      && sec.session_hash === await sha256(`${String(body.session ?? "")}:${me.id}:${pepper()}`);
    if (!ok) throw new Error("For your security, please confirm your email code again.");
  };

  try {
    if (action === "open") {
      if (closed[env.status]) return json(req, { closed: closed[env.status] });
      if (env.status === "sent" && !me.viewed_at) {
        await admin.from("sign_signers").update({ viewed_at: new Date().toISOString(), status: me.status === "sent" ? "viewed" : me.status }).eq("id", me.id);
        await event(env.id, "opened", me.id);
      }
      const turn = current(env, signers).some((s) => s.id === me.id);
      const before = env.in_order && !turn && me.status !== "signed" ? signers.filter((s) => s.sign_order < me.sign_order && s.status !== "signed").map((s) => s.name) : [];
      return json(req, { title: env.title, message: env.message, from: await senderName(env), name: me.name, role: me.role_label, email: mask(me.email),
        status: env.status, my_status: me.status, signed_at: me.signed_at, waiting_for: before, expires_at: env.expires_at,
        people: signers.map((s) => ({ name: s.name, role: s.role_label, signed: s.status === "signed" })) });
    }

    if (action === "code") {
      if (closed[env.status]) throw new Error(closed[env.status]);
      const { data: sec } = await admin.from("sign_secrets").select("*").eq("signer_id", me.id).maybeSingle();
      const windowStart = sec?.otp_window_start && Date.now() - new Date(sec.otp_window_start).getTime() < 3600e3 ? sec.otp_window_start : new Date().toISOString();
      const count = windowStart === sec?.otp_window_start ? (sec?.otp_sent_count ?? 0) : 0;
      if (count >= 5) throw new Error("Too many codes were sent. Please wait an hour and try again, or call us at (403) 915-4230.");
      const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
      await admin.from("sign_secrets").upsert({ signer_id: me.id, otp_hash: await sha256(`${code}:${me.id}:${pepper()}`), otp_expires_at: new Date(Date.now() + 10 * 60e3).toISOString(),
        otp_tries: 0, otp_sent_count: count + 1, otp_window_start: windowStart });
      const ok = await sendEmail(me.email, `Your signing code: ${code}`, shell("Your signing code", `
        <p>Use this code to open <b>${e(env.title)}</b>:</p>
        <p style="font-size:34px;font-weight:800;letter-spacing:.3em;text-align:center;color:#0B2A5C;margin:18px 0">${code}</p>
        <p style="font-size:13px;color:#667085">The code works for 10 minutes. If you did not ask for it, you can ignore this email.</p>`));
      if (!ok) throw new Error("The code could not be emailed. Please try again in a minute, or call us at (403) 915-4230.");
      await event(env.id, "code_sent", me.id);
      return json(req, { ok: true, email: mask(me.email) });
    }

    if (action === "verify") {
      if (closed[env.status]) throw new Error(closed[env.status]);
      const { data: sec } = await admin.from("sign_secrets").select("*").eq("signer_id", me.id).maybeSingle();
      if (!sec?.otp_hash || !sec.otp_expires_at || new Date(sec.otp_expires_at).getTime() < Date.now()) throw new Error("The code has expired. Ask for a new code.");
      if (sec.otp_tries >= 5) throw new Error("Too many wrong codes. Ask for a new code.");
      const code = String(body.code ?? "").replace(/\D/g, "");
      if (sec.otp_hash !== await sha256(`${code}:${me.id}:${pepper()}`)) {
        await admin.from("sign_secrets").update({ otp_tries: sec.otp_tries + 1 }).eq("signer_id", me.id);
        await event(env.id, "code_wrong", me.id);
        throw new Error(`That code is not right. ${Math.max(0, 4 - sec.otp_tries)} tries left.`);
      }
      const s = hex(24);
      await admin.from("sign_secrets").update({ otp_hash: null, otp_expires_at: null, otp_tries: 0, session_hash: await sha256(`${s}:${me.id}:${pepper()}`), session_expires_at: new Date(Date.now() + 60 * 60e3).toISOString() }).eq("signer_id", me.id);
      await admin.from("sign_signers").update({ verified_at: new Date().toISOString() }).eq("id", me.id);
      await event(env.id, "code_verified", me.id, { email: me.email });
      return json(req, { session: s });
    }

    if (action === "doc") {
      if (closed[env.status]) throw new Error(closed[env.status]);
      await session();
      const done = env.status === "completed";
      if (done) return json(req, { completed: true, signed: true, can_sign: false, fields: [] });
      const { data: url } = await admin.storage.from("esign").createSignedUrl(env.original_path, 15 * 60);
      const turn = env.status === "sent" && me.status !== "signed" && current(env, signers).some((s) => s.id === me.id);
      return json(req, { url: url?.signedUrl, completed: false, can_sign: turn, signed: me.status === "signed",
        fields: turn ? fields.filter((f) => f.signer_id === me.id).map((f) => ({ id: f.id, page: f.page, x: +f.x, y: +f.y, w: +f.w, h: +f.h, kind: f.kind, label: f.label, required: f.required })) : [] });
    }

    if (action === "sign") {
      if (env.status !== "sent") throw new Error(closed[env.status] || "This document can no longer be signed.");
      await session();
      if (me.status === "signed") throw new Error("You have already signed this document.");
      if (!current(env, signers).some((s) => s.id === me.id)) throw new Error("It is not your turn to sign yet.");
      if (body.consent !== true) throw new Error("Please confirm that you agree to sign electronically.");
      const name = String(body.name ?? "").trim().slice(0, 120);
      if (name.length < 2) throw new Error("Type your full legal name.");
      const pic = (v: unknown, max: number) => {
        const s = String(v ?? "");
        if (!s) return "";
        if (s.startsWith("data:image/png;base64,")) { if (s.length > 400_000) throw new Error("The signature picture is too large. Please clear it and sign again."); return s; }
        return s.trim().slice(0, max);
      };
      const signature = pic(body.signature, 80), initials = pic(body.initials, 8);
      const mine = fields.filter((f) => f.signer_id === me.id), values = (body.values ?? {}) as Record<string, unknown>;
      const today = ymd();
      const updates: { id: string; value: string }[] = [];
      for (const f of mine) {
        let v = "";
        if (f.kind === "signature") { if (!signature) throw new Error("Add your signature."); v = "signature"; }
        else if (f.kind === "initials") { if (!initials) throw new Error("Add your initials."); v = "initials"; }
        else if (f.kind === "date") v = today;
        else if (f.kind === "name") v = name;
        else if (f.kind === "checkbox") { v = values[f.id] === true ? "true" : ""; if (f.required && !v) throw new Error(`Tick the box${f.label ? `: ${f.label}` : ""}.`); }
        else { v = String(values[f.id] ?? "").trim().slice(0, 500); if (f.required && !v) throw new Error(`Fill in${f.label ? ` "${f.label}"` : " every required box"}.`); }
        updates.push({ id: f.id, value: v });
      }
      const now = new Date().toISOString();
      const { data: upd, error } = await admin.from("sign_signers").update({ status: "signed", signed_at: now, signed_name: name, signature: signature || null, initials: initials || null, ip, user_agent: ua })
        .eq("id", me.id).neq("status", "signed").select("id");
      if (error) throw error;
      if (!upd?.length) throw new Error("You have already signed this document.");
      for (const u of updates) await admin.from("sign_fields").update({ value: u.value }).eq("id", u.id);
      await admin.from("sign_secrets").update({ session_hash: null, session_expires_at: null }).eq("signer_id", me.id);
      await event(env.id, "signed", me.id, { name, email: me.email, document_sha256: env.original_sha256 });
      const after = await load(env.id);
      if (after.signers.every((s) => s.status === "signed")) {
        await finalize(after.env!, after.signers, after.fields).catch(async (x) => {
          console.error("finalize", x);
          await notifyOwner(env, "Signed, but the final PDF failed", `${env.title}: everyone signed, but the signed PDF could not be made. Open it and press "Make the signed PDF".`);
        });
        return json(req, { ok: true, completed: true });
      }
      await notifyOwner(env, "Document signed by one person", `${name} signed ${env.title}. Waiting for the others.`);
      if (env.in_order) for (const s of current(after.env!, after.signers)) if (s.status === "waiting") await invite(after.env!, s, false).catch((x) => console.error(x));
      return json(req, { ok: true, completed: false });
    }

    if (action === "decline") {
      if (env.status !== "sent") throw new Error(closed[env.status] || "This document can no longer be changed.");
      await session();
      const reason = String(body.reason ?? "").trim().slice(0, 1000);
      if (reason.length < 3) throw new Error("Please tell us why you are declining.");
      await admin.from("sign_signers").update({ status: "declined", decline_reason: reason }).eq("id", me.id);
      await admin.from("sign_envelopes").update({ status: "declined", updated_at: new Date().toISOString() }).eq("id", env.id);
      await event(env.id, "declined", me.id, { reason });
      await notifyOwner(env, "Document declined", `${me.name} declined to sign ${env.title}: ${reason}`);
      const { data: s } = await admin.from("org_settings").select("notify_email").eq("id", 1).single();
      if (s?.notify_email) await sendEmail(s.notify_email, `Declined: ${env.title} (${me.name})`, shell("A document was declined", `<p><b>${e(me.name)}</b> declined to sign <b>${e(env.title)}</b>.</p><p>Reason: ${e(reason)}</p>${button(`${HUB}#/esign/${env.id}`, "Open in dashboard")}`));
      return json(req, { ok: true });
    }
    return json(req, { error: "Unknown action" }, 400);
  } catch (x) {
    return json(req, { error: (x as Error).message }, 400);
  }

  // ── The signed PDF: signatures written onto the pages, a footer on every page, and a certificate at the end ──
  async function buildSigned(env: Env, signers: Signer[], fields: Field[]) {
    const { data: file, error } = await admin.storage.from("esign").download(env.original_path);
    if (error || !file) throw new Error("The original PDF could not be read.");
    const { data: events } = await admin.from("sign_events").select("kind, signer_id, created_at, ip, detail").eq("envelope_id", env.id).order("created_at");
    const out = await stampPdf({ PDFDocument, StandardFonts, rgb }, new Uint8Array(await file.arrayBuffer()), { env, signers, fields, events: events ?? [], from: await senderName(env), when });
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", out))).map((b) => b.toString(16).padStart(2, "0")).join("");
    return { out, digest };
  }

  async function finalize(env: Env, signers: Signer[], fields: Field[]) {
    const { out, digest } = await buildSigned(env, signers, fields);
    const path = `${env.id}/signed.pdf`;
    const { error: ue } = await admin.storage.from("esign").upload(path, out, { contentType: "application/pdf", upsert: true });
    if (ue) throw ue;
    const now = new Date().toISOString();
    await admin.from("sign_envelopes").update({ status: "completed", final_path: path, final_sha256: digest, completed_at: now, updated_at: now }).eq("id", env.id);
    await admin.from("sign_secrets").delete().in("signer_id", signers.map((s) => s.id));
    await event(env.id, "completed", null, { sha256: digest }, null, false);
    env.final_path = path; env.status = "completed";
    // The certificate of completion is a separate file kept in the dashboard. Nothing is emailed: the owner sends copies when they choose.
    await makeCertificate(env, signers, digest).catch((x) => console.error("certificate", x));
    await notifyOwner(env, "Document fully signed", `${env.title} is signed by everyone. Open it to download it or send a copy.`);
    if (env.contact_id) await fileToDrive(env, null).catch((x) => console.error("drive", x));
  }

  async function makeCertificate(env: Env, signers: Signer[], digest: string) {
    const { data: events } = await admin.from("sign_events").select("kind, signer_id, created_at, ip, detail").eq("envelope_id", env.id).order("created_at");
    const cert = await certificatePdf({ PDFDocument, StandardFonts, rgb }, { env, signers, fields: [], events: events ?? [], from: await senderName(env), when, pages: env.page_count || 0, finalSha: digest });
    const { error } = await admin.storage.from("esign").upload(`${env.id}/certificate.pdf`, cert, { contentType: "application/pdf", upsert: true });
    if (error) throw error;
  }

  async function fileToDrive(env: Env, by: string | null) {
    const { data: fresh } = await admin.from("sign_envelopes").select("drive_item_id, final_path, title, contact_id, case_id, ircc_esign").eq("id", env.id).single();
    if (!fresh?.final_path || !fresh.contact_id || fresh.drive_item_id) return;
    const { data: file } = await admin.storage.from("esign").download(fresh.final_path);
    if (!file) throw new Error("The signed PDF could not be read.");
    const category = fresh.ircc_esign === "na" ? "documents" : "forms";
    const f = await clientFolder(admin, fresh.contact_id, category);
    const name = cleanName(`${fresh.title} - signed ${ymd()}`) + ".pdf";
    const item = await putBytes(f.user, f.folderId, name, new Uint8Array(await file.arrayBuffer()), "application/pdf");
    if (!item?.id) throw new Error("OneDrive did not return the file.");
    await admin.from("sign_envelopes").update({ drive_item_id: item.id }).eq("id", env.id);
    await admin.from("client_documents").insert({ contact_id: fresh.contact_id, case_id: fresh.case_id, category, doc_type: "Signed document", name: item.name,
      drive_item_id: item.id, web_url: item.webUrl, size: item.size, mime: "application/pdf", uploaded_by: by });
  }
});

