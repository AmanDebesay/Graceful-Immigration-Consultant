// Phone app notifications (web push). Called by the database for every new dashboard notification (user_notifications)
// with the shared x-alert-secret; sends it to each device the person turned notifications on for, and forgets devices
// that are gone. Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (and IRCC_ALERT_SECRET, shared with the other jobs).
import webpush from "npm:web-push@3.6.7";
import { adminClient, corsHeaders, json } from "../_shared/common.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  const secret = Deno.env.get("IRCC_ALERT_SECRET");
  if (!secret || req.headers.get("x-alert-secret") !== secret) return json(req, { error: "Not allowed" }, 403);
  const pub = Deno.env.get("VAPID_PUBLIC_KEY"), priv = Deno.env.get("VAPID_PRIVATE_KEY");
  if (!pub || !priv) return json(req, { error: "Push isn't set up." }, 503);
  webpush.setVapidDetails("mailto:info@gracefulimmigration.ca", pub, priv);

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { /* empty */ }
  const admin = adminClient();
  const { data: subs } = await admin.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", String(body.user_id ?? ""));
  const payload = JSON.stringify({ title: String(body.title ?? "Graceful Practice Hub").slice(0, 120), body: String(body.body ?? "").slice(0, 300), link: String(body.link ?? "#/") });
  let sent = 0;
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400 });
      sent++;
    } catch (e) {
      const code = (e as any)?.statusCode;
      if (code === 404 || code === 410) await admin.from("push_subscriptions").delete().eq("id", s.id);   // device gone
      else console.error("push failed", code, String((e as Error)?.message ?? e).slice(0, 200));
    }
  }
  return json(req, { sent });
});
