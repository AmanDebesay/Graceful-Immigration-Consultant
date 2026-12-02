// Consultation reminders by text: 24 hours and 1 hour before, from the practice's Twilio line. Run every 15 minutes by the
// scheduled job (shared x-alert-secret). Only Canadian/US mobile numbers (+1); the owner can turn it off (org_settings.sms_reminders).
import { adminClient, corsHeaders, json } from "../_shared/common.ts";

const SID = Deno.env.get("TWILIO_ACCOUNT_SID") ?? "", TOKEN = Deno.env.get("TWILIO_AUTH_TOKEN") ?? "";
const BOOK = "https://gracefulimmigration.ca/public/book.html";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  const secret = Deno.env.get("IRCC_ALERT_SECRET");
  if (!secret || req.headers.get("x-alert-secret") !== secret) return json(req, { error: "Not allowed" }, 403);
  if (!SID || !TOKEN) return json(req, { error: "Twilio isn't set up." }, 503);
  const admin = adminClient();
  const { data: s } = await admin.from("org_settings").select("sms_reminders, business_name").eq("id", 1).single();
  if (s && s.sms_reminders === false) return json(req, { off: true });
  const { data: line } = await admin.from("phone_lines").select("number").eq("active", true).order("created_at").limit(1).maybeSingle();
  if (!line?.number) return json(req, { error: "No active phone line to send from." }, 503);

  const now = Date.now();
  const { data: appts } = await admin.from("appointments").select("id, title, kind, starts_at, location, meeting_link, reminders_sent, contacts(full_name, phone)")
    .gte("starts_at", new Date(now + 40 * 60e3).toISOString()).lte("starts_at", new Date(now + 25 * 3600e3).toISOString());
  let sent = 0;
  for (const a of appts ?? []) {
    const mins = (Date.parse(a.starts_at) - now) / 60e3, done: number[] = a.reminders_sent ?? [];
    const which = mins <= 75 ? 1 : mins >= 22 * 60 ? 24 : 0;
    if (!which || done.includes(which)) continue;
    const digits = String((a as any).contacts?.phone ?? "").replace(/\D/g, "");
    const to = digits.length === 10 ? `+1${digits}` : digits.length === 11 && digits[0] === "1" ? `+${digits}` : "";
    if (!to) { await admin.from("appointments").update({ reminders_sent: [...done, which] }).eq("id", a.id); continue; }   // no +1 mobile: skip quietly
    const when = new Date(a.starts_at).toLocaleString("en-CA", { timeZone: "America/Edmonton", weekday: "long", hour: "numeric", minute: "2-digit" });
    const first = String((a as any).contacts?.full_name ?? "").split(" ")[0] || "there";
    const what = a.kind === "consultation" ? "consultation" : "appointment";
    const body = `Hi ${first}, this is a reminder of your ${what} with Graceful Immigration ${which === 1 ? "in about an hour" : "tomorrow"}, ${when} (Alberta time).`
      + (a.meeting_link ? ` Join here: ${a.meeting_link}` : a.location && a.location !== "Zoom" ? ` Where: ${a.location}.` : "")
      + ` Need to change it? Reply to this text or rebook: ${BOOK}`;
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${SID}/Messages.json`, {
      method: "POST", headers: { Authorization: "Basic " + btoa(`${SID}:${TOKEN}`), "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ From: line.number, To: to, Body: body.slice(0, 600) }),
    });
    if (!r.ok) console.error("sms", r.status, (await r.text()).slice(0, 200));
    await admin.from("appointments").update({ reminders_sent: [...done, which] }).eq("id", a.id);
    if (r.ok) sent++;
  }
  return json(req, { sent });
});
