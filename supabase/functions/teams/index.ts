// Microsoft Teams chats in the Practice Hub. Each staff member connects their own Microsoft account once (Microsoft's
// sign-in page; the Hub never sees the password). The Hub then shows that person's own Teams chats and sends
// messages as them. Messages stay in Microsoft 365: the Hub stores only the person's sign-in (encrypted), never messages.
// The Microsoft account must be the same company email the staff member signs in to the Hub with.
// Entra app (same app as email): delegated permissions User.Read, Chat.ReadWrite, offline_access, and the redirect URI
// https://<project>.supabase.co/functions/v1/teams (Web platform).
//   GET  ?code&state           Microsoft's sign-in comes back here
//   POST {action:"status"}     connected? which account
//   POST {action:"connect"}    the Microsoft sign-in address
//   POST {action:"chats"}      the person's chats, most recent first
//   POST {action:"messages", chat_id}
//   POST {action:"send", chat_id, text}
//   POST {action:"disconnect"}
import { adminClient, callerProfile, corsHeaders, json } from "../_shared/common.ts";

const TENANT = Deno.env.get("MS_TENANT_ID") ?? "", CLIENT = Deno.env.get("MS_CLIENT_ID") ?? "", SECRET = Deno.env.get("MS_CLIENT_SECRET") ?? "";
const REDIRECT = `${Deno.env.get("SUPABASE_URL")}/functions/v1/teams`;
const SCOPE = "offline_access User.Read Chat.ReadWrite";
const APP = "https://gracefulimmigration.ca/app/#/teams";
const te = new TextEncoder(), td = new TextDecoder();
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

// Keys come from the server's own secret, so no new secret is needed and nothing readable is stored
async function keyBytes(purpose: string) { return new Uint8Array(await crypto.subtle.digest("SHA-256", te.encode(`${purpose}:${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`))); }
async function seal(text: string) {
  const k = await crypto.subtle.importKey("raw", await keyBytes("teams-token"), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, te.encode(text)));
  return `${b64u(iv)}.${b64u(ct)}`;
}
async function open(s: string) {
  const [iv, ct] = s.split(".");
  const k = await crypto.subtle.importKey("raw", await keyBytes("teams-token"), "AES-GCM", false, ["decrypt"]);
  return td.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64u(iv) }, k, unb64u(ct)));
}
async function hmac(text: string) {
  const k = await crypto.subtle.importKey("raw", await keyBytes("teams-state"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(new Uint8Array(await crypto.subtle.sign("HMAC", k, te.encode(text))));
}
// state = userId.time.signature (valid 15 minutes)
const makeState = async (uid: string) => { const v = `${uid}.${Date.now()}`; return `${v}.${await hmac(v)}`; };
async function readState(s: string): Promise<string | null> {
  const [uid, t, sig] = String(s ?? "").split(".");
  if (!uid || !t || !sig || Date.now() - Number(t) > 15 * 60_000) return null;
  return sig === await hmac(`${uid}.${t}`) ? uid : null;
}

async function tokenCall(params: Record<string, string>) {
  const r = await fetch(`https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: CLIENT, client_secret: SECRET, redirect_uri: REDIRECT, scope: SCOPE, ...params }) });
  const d = await r.json();
  if (!r.ok || !d.access_token) throw Object.assign(new Error(d.error_description?.split("\r\n")[0] ?? d.error ?? `Microsoft sign-in failed (${r.status})`), { ended: d.error === "invalid_grant" || d.error === "interaction_required" });
  return d as { access_token: string; refresh_token?: string; expires_in: number };
}
async function save(admin: any, uid: string, tok: { access_token: string; refresh_token?: string; expires_in: number }, email?: string, oldRefresh?: string, msId?: string) {
  const row: Record<string, unknown> = { user_id: uid, access_enc: await seal(tok.access_token), expires_at: new Date(Date.now() + (tok.expires_in - 120) * 1000).toISOString(), updated_at: new Date().toISOString(), problem: null };
  if (tok.refresh_token || oldRefresh) row.refresh_enc = await seal(tok.refresh_token ?? oldRefresh!);
  if (email) row.ms_email = email;
  if (msId) row.ms_id = msId;
  // A renewal updates the existing row only, so it can never undo a Disconnect made meanwhile
  const { error } = email ? await admin.from("teams_tokens").upsert(row) : await admin.from("teams_tokens").update(row).eq("user_id", uid);
  if (error) throw new Error(`The Teams sign-in could not be saved: ${error.message}`);
}
type Session = { token: string; me: string };
/** The person's Microsoft session, renewed when needed. null = they must connect (again). A passing problem throws and
 *  keeps the connection; only Microsoft ending the sign-in does not, and then the reason is kept. */
async function session(admin: any, uid: string): Promise<Session | null> {
  const read = async () => (await admin.from("teams_tokens").select("*").eq("user_id", uid).maybeSingle()).data;
  let t = await read();
  if (!t || t.problem) return null;
  let token = "";
  if (Date.parse(t.expires_at) > Date.now()) token = await open(t.access_enc);
  else {
    const refresh = await open(t.refresh_enc);
    try {
      const tok = await tokenCall({ grant_type: "refresh_token", refresh_token: refresh });
      await save(admin, uid, tok, undefined, refresh);
      token = tok.access_token;
    } catch (e) {
      console.error("teams refresh", e);
      const now = await read();   // another request may have renewed it at the same moment
      if (now && !now.problem && Date.parse(now.expires_at) > Date.now()) { t = now; token = await open(now.access_enc); }
      else if ((e as any).ended) { await admin.from("teams_tokens").update({ problem: String((e as Error).message).slice(0, 400) }).eq("user_id", uid); return null; }
      else throw new Error("Microsoft could not be reached for a moment. Still connected; trying again.");
    }
  }
  if (!t.ms_id) { t.ms_id = (await g(token, "/me?$select=id")).id; await admin.from("teams_tokens").update({ ms_id: t.ms_id }).eq("user_id", uid); }
  return { token, me: t.ms_id };
}
async function g(token: string, path: string, init: RequestInit = {}) {
  const url = path.startsWith("https://graph.microsoft.com/v1.0/") ? path : `https://graph.microsoft.com/v1.0${path}`;
  const call = () => fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
  let r = await call();
  // "Too many requests": wait as asked and try once more (429 means it was not carried out, so a message is never sent twice)
  if (r.status === 429 || (r.status === 503 && !init.method)) { await new Promise((ok) => setTimeout(ok, Math.min(6000, (Number(r.headers.get("Retry-After")) || 2) * 1000))); r = await call(); }
  if (!r.ok) { let m = `${r.status}`; try { m = (await r.json()).error?.message ?? m; } catch { /* none */ } throw new Error(`Microsoft Teams: ${m}`); }
  return r.status === 204 ? null : r.json();
}
const htmlToText = (h: string) => String(h ?? "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li)>/gi, "\n").replace(/<attachment[^>]*><\/attachment>/gi, "")
  .replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\n{3,}/g, "\n\n").trim();
const redirect = (q: string) => new Response(null, { status: 302, headers: { Location: `${APP}?${q}` } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  const admin = adminClient();

  // ---- Microsoft's sign-in comes back
  if (req.method === "GET") {
    const u = new URL(req.url);
    if (u.searchParams.get("error")) return redirect(`error=${encodeURIComponent(u.searchParams.get("error_description")?.slice(0, 300) ?? "Microsoft sign-in was cancelled")}`);
    const uid = await readState(u.searchParams.get("state") ?? "");
    if (!uid) return redirect("error=" + encodeURIComponent("The sign-in link expired. Click Connect again."));
    try {
      const tok = await tokenCall({ grant_type: "authorization_code", code: u.searchParams.get("code") ?? "" });
      const me = await g(tok.access_token, "/me?$select=id,mail,userPrincipalName");
      const { data: p } = await admin.from("profiles").select("email, role, active").eq("id", uid).maybeSingle();
      const ms = String(me?.mail || me?.userPrincipalName || "").toLowerCase();
      if (!p?.active || p.role === "client") return redirect("error=" + encodeURIComponent("Only staff can connect Teams."));
      if (ms !== String(p.email).toLowerCase()) return redirect("error=" + encodeURIComponent(`That Microsoft account (${ms}) is not your Hub email. Sign in to Microsoft as ${p.email}.`));
      if (!tok.refresh_token) return redirect("error=" + encodeURIComponent("Microsoft did not allow staying connected (offline_access). Ask the administrator to grant it."));
      await save(admin, uid, tok, ms, undefined, me.id);
      return redirect("connected=1");
    } catch (e) { return redirect("error=" + encodeURIComponent(String((e as Error).message ?? e).slice(0, 300))); }
  }
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);

  const caller = await callerProfile(req, admin);
  if (!caller || caller.role === "client") return json(req, { error: "Your sign-in has expired. Reload the page and sign in again." }, 401);
  const body = await req.json().catch(() => ({}));
  const configured = !!(TENANT && CLIENT && SECRET);
  try {
    switch (body.action) {
      case "status": {
        const { data: t } = await admin.from("teams_tokens").select("ms_email, problem").eq("user_id", caller.id).maybeSingle();
        return json(req, { configured, connected: !!t && !t.problem, email: t?.ms_email ?? null, problem: t?.problem ?? null });
      }
      case "connect": {
        if (!configured) return json(req, { error: "Microsoft 365 isn't connected to the Hub yet." }, 503);
        const q = new URLSearchParams({ client_id: CLIENT, response_type: "code", redirect_uri: REDIRECT, response_mode: "query", scope: SCOPE,
          state: await makeState(caller.id), login_hint: caller.email, prompt: "select_account" });
        return json(req, { url: `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/authorize?${q}` });
      }
      case "disconnect":
        await admin.from("teams_tokens").delete().eq("user_id", caller.id);
        return json(req, { ok: true });
    }
    const ses = await session(admin, caller.id);
    if (!ses) return json(req, { error: "Teams is not connected. Click Connect Microsoft Teams.", reconnect: true }, 409);
    const { token, me } = ses;
    if (body.action === "chats") {
      // Newest first; Microsoft may split the list over several pages
      const all: any[] = [];
      let next: string | null = `/me/chats?$expand=members,lastMessagePreview&$top=50&$orderby=${encodeURIComponent("lastMessagePreview/createdDateTime desc")}`;
      for (let i = 0; i < 4 && next; i++) { const d: any = await g(token, next); all.push(...(d?.value ?? [])); next = d?.["@odata.nextLink"] ?? null; }
      const chats = all.map((c) => ({
        id: c.id, type: c.chatType, topic: c.topic,
        members: ((c.members ?? []) as any[]).filter((m) => m.userId !== me).map((m) => ({ name: m.displayName, email: m.email })),
        last: c.lastMessagePreview ? { at: c.lastMessagePreview.createdDateTime, from: c.lastMessagePreview.from?.user?.displayName ?? "", mine: c.lastMessagePreview.from?.user?.id === me,
          text: htmlToText(c.lastMessagePreview.body?.content ?? "").slice(0, 120) } : null,
        web: c.webUrl,
      })).sort((a, b) => String(b.last?.at ?? "").localeCompare(String(a.last?.at ?? "")));
      return json(req, { chats });
    }
    if (body.action === "messages") {
      const id = String(body.chat_id ?? "");
      if (!id) return json(req, { error: "Choose a chat." }, 400);
      // By time written (Microsoft's own default is "last changed", which brings old messages back). "older" = the next page,
      // accepted only for this same chat.
      const base = `/me/chats/${encodeURIComponent(id)}/messages?$top=50&$orderby=${encodeURIComponent("createdDateTime desc")}`;
      const d = await g(token, body.older ? `${base}&$skiptoken=${encodeURIComponent(String(body.older).slice(0, 4000))}` : base);
      const link = d?.["@odata.nextLink"] ? new URL(d["@odata.nextLink"]).searchParams.get("$skiptoken") : null;
      const msgs = ((d?.value ?? []) as any[]).filter((m) => m.messageType === "message" && !m.deletedDateTime).map((m) => ({
        id: m.id, at: m.createdDateTime, edited: !!m.lastEditedDateTime, from: m.from?.user?.displayName ?? m.from?.application?.displayName ?? "", mine: m.from?.user?.id === me,
        text: m.body?.contentType === "html" ? htmlToText(m.body.content) : String(m.body?.content ?? ""),
        files: ((m.attachments ?? []) as any[]).filter((a) => a.contentType === "reference").map((a) => ({ name: a.name, url: a.contentUrl })),
      })).sort((a, b) => String(a.at).localeCompare(String(b.at)));
      return json(req, { messages: msgs, older: link });
    }
    if (body.action === "send") {
      const id = String(body.chat_id ?? ""), text = String(body.text ?? "").trim().slice(0, 4000);
      if (!id || !text) return json(req, { error: "Write a message." }, 400);
      await g(token, `/me/chats/${encodeURIComponent(id)}/messages`, { method: "POST", body: JSON.stringify({ body: { contentType: "text", content: text } }) });
      return json(req, { ok: true });
    }
    return json(req, { error: "Unknown action" }, 400);
  } catch (e) {
    const msg = String((e as Error).message ?? e).slice(0, 300);
    return json(req, { error: /Forbidden|Authorization|consent|403/i.test(msg) ? `${msg} (The administrator may still need to grant the Chat.ReadWrite permission in Microsoft Entra.)` : msg }, 502);
  }
});
