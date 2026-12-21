// System updates (owner only): drafts a plain-language message to the team about what changed in the dashboard since the
// last update, from the change history (the GitHub commits the dashboard is built from). The owner reviews, edits and
// approves it in the dashboard before anything is sent (system_update_send). Owner-only features are never announced.
import Anthropic from "npm:@anthropic-ai/sdk";
import { adminClient, callerProfile, corsHeaders, json } from "../_shared/common.ts";

const MODEL = Deno.env.get("AI_STAFF_MODEL") ?? "claude-opus-5-5";
const REPO = Deno.env.get("GITHUB_REPO") ?? "AmanDebesay/Graceful-Immigration-Consultant";
const ROLES = ["rcic", "case_manager", "bookkeeper", "assistant", "marketing"];

const schema = {
  type: "object", additionalProperties: false, required: ["nothing_new", "title", "body", "audience"],
  properties: {
    nothing_new: { type: "boolean", description: "true if none of the changes matter to the team (only fixes they would not notice, or owner-only features)" },
    title: { type: "string", description: "Short and friendly, e.g. \"New: colour-coded appointments and IMM 5476 from the case\"" },
    body: { type: "string", description: "The message, in simple Markdown (## headings, - bullets, **bold**)" },
    audience: { type: "array", items: { type: "string", enum: ROLES }, description: "Roles the changes matter to; [] when they matter to everyone" },
  },
};

const SYSTEM = `You write the "System updates" message that the owner of Graceful Immigration Consultant Inc. (an RCIC practice in Lethbridge)
sends to the team about new features in their Practice Hub dashboard. You get the developer's change notes since the last update.
Team roles: rcic, case_manager, bookkeeper, assistant, marketing (the marketing and graphics specialist).

Write for busy team members, not developers:
- Start with one friendly sentence, then a section per change that matters to them: ## What's new, then "Where:" (the page or button) and short
  numbered steps "How to use it". Say who it is for when it is not everyone (e.g. "For case managers").
- Plain words, no technical terms (no "migration", "function", "deploy", "commit", file names or code). Canadian English. Keep it short:
  usually 120-350 words. End with: "Questions? Ask in Team Chat."
- NEVER announce owner-only features: AI Intake, AI notes for agreements, Team questions (the owner reading the marketing person's AI questions),
  representative signing and approvals that only the RCIC does, settings, security, keys or billing. Skip fixes the team would not notice.
- The marketing person's AI Assistant is a coach and the owner can read her questions; if you announce it to her, say so plainly.
- If nothing matters to the team, set nothing_new true (title and body can be short).`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);
  const admin = adminClient();
  const caller = await callerProfile(req, admin);
  if (!caller) return json(req, { error: "Your sign-in has expired. Reload the page and sign in again." }, 401);
  if (caller.role !== "owner") return json(req, { error: "Only the owner can prepare system updates." }, 403);
  let body: Record<string, any> = {};
  try { body = await req.json(); } catch { /* empty */ }
  if (body.action !== "draft") return json(req, { error: "Unknown action" }, 400);

  // The change notes since a date, newest first, stopping at a known commit (up to 500, a page of 100 at a time)
  async function commitsSince(since: string, stopSha?: string | null) {
    const out: { sha: string; date: string; note: string }[] = [];
    for (let page = 1; page <= 5; page++) {
      const r = await fetch(`https://api.github.com/repos/${REPO}/commits?since=${encodeURIComponent(since)}&per_page=100&page=${page}`, { headers: { "User-Agent": "Practice Hub", Accept: "application/vnd.github+json" } });
      if (!r.ok) throw new Error("The change history could not be read right now. Try again later.");
      const list = (await r.json()) as any[];
      for (const c of list) {
        if (stopSha && c.sha === stopSha) return out;
        const note = String(c.commit?.message ?? "").split("\n\nCo-Authored-By")[0].replace(/\n+Co-Authored-By:.*$/s, "").trim();
        if (note && !/^Merge /.test(note)) out.push({ sha: c.sha, date: c.commit?.author?.date ?? "", note: note.slice(0, 2000) });
      }
      if (list.length < 100) break;
    }
    return out;
  }

  // Already a draft waiting? Return it instead of writing another, with how many changes came after it was written.
  const { data: open } = await admin.from("system_updates").select("*").eq("status", "draft").order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (open && !body.force) {
    let newer = 0;
    try { newer = (await commitsSince(open.created_at, open.to_sha)).length; } catch { /* the count is a hint only */ }
    return json(req, { draft: open, newer });
  }
  if (open) await admin.from("system_updates").delete().eq("id", open.id);   // "write it again": replace the waiting draft

  // What changed since the last update that was sent (or skipped)
  const { data: last } = await admin.from("system_updates").select("to_sha, created_at").neq("status", "draft").order("created_at", { ascending: false }).limit(1).maybeSingle();
  const since = last?.created_at ?? new Date(Date.now() - 7 * 864e5).toISOString();
  let changes: { sha: string; date: string; note: string }[];
  try { changes = await commitsSince(since, last?.to_sha); } catch (e) { return json(req, { error: (e as Error).message }, 502); }
  if (!changes.length) return json(req, { none: true });
  // Keep the AI's reading to a sensible size when a lot has changed: newest first, each note shortened
  let room = 90000;
  const notes = changes.map((c) => `- (${c.date.slice(0, 10)}) ${c.note.slice(0, 900)}`).filter((t) => (room -= t.length + 2) > 0);

  if (!Deno.env.get("ANTHROPIC_API_KEY")) return json(req, { error: "The AI isn't set up yet." }, 503);
  const client = new Anthropic();
  let msg;
  try {
    msg = await client.beta.messages.create({
      model: MODEL, max_tokens: 6000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      output_config: { effort: "medium", format: { type: "json_schema", schema } }, system: SYSTEM,
      messages: [{ role: "user", content: `Change notes since the last update (newest first${notes.length < changes.length ? `; the ${changes.length - notes.length} oldest are left out` : ""}):\n\n${notes.join("\n\n")}\n\nThere are many changes: pick the ones that matter most to the team (at most 8 sections) and group small ones under "Also new". Write the System update.` }],
    } as any);
  } catch (e) {
    console.error("Claude error", e);
    const auth = e instanceof Anthropic.AuthenticationError;
    return json(req, { error: auth ? "The AI key is not valid any more. A new key must be saved in Supabase (ANTHROPIC_API_KEY)." : "The AI could not write the update. Try again." }, auth ? 503 : 502);
  }
  await admin.from("ai_usage").insert({ kind: "intake", user_id: caller.id, model: MODEL, input_tokens: msg.usage?.input_tokens ?? 0, output_tokens: msg.usage?.output_tokens ?? 0 });
  let out;
  try { out = JSON.parse((msg.content as any[]).find((b) => b.type === "text")?.text ?? ""); } catch { return json(req, { error: "The AI's answer could not be read. Try again." }, 502); }
  const row = { title: String(out.title || "Dashboard update").slice(0, 200), body: String(out.body || ""), audience: (out.audience || []).filter((x: string) => ROLES.includes(x)),
    status: out.nothing_new ? "dismissed" : "draft", from_sha: changes[changes.length - 1].sha, to_sha: changes[0].sha, changes };
  const { data, error } = await admin.from("system_updates").insert(row).select().single();
  if (error) return json(req, { error: error.message }, 500);
  return json(req, out.nothing_new ? { none: true, note: "Nothing the team would notice changed." } : { draft: data });
});
