// Video script files in OneDrive: <Graceful Marketing>/Video Scripts/<VS-number> <title>/
//   folder          → create/find the script's folder (returns its OneDrive link)
//   upload_session  → OneDrive upload URL for one image/video; the browser uploads straight to Microsoft (large videos in pieces)
//   register        → after upload: check the file is in the script's folder, add it to the script
//   open            → short-lived download link + OneDrive link
//   delete          → move to the OneDrive recycle bin and remove from the script (writers only)
//   save_pdf        → save the script PDF (made in the browser) into the folder, replacing the previous copy
// Writers (marketing.approve: owner, RCIC) can do everything; the marketing role can upload and open files of published scripts.
import { adminClient, callerProfile, corsHeaders, hasPerm, json } from "../_shared/common.ts";
import { graphConfigured, graphToken } from "../_shared/m365.ts";
import { cleanName, deleteItem, driveConfig, ensureFolder, getItem, uploadSession } from "../_shared/drive.ts";

const ROOT = "Graceful Marketing", SUB = "Video Scripts";
const MAX = 2 * 1024 * 1024 * 1024;
const OK_TYPE = /\.(jpe?g|png|gif|webp|heic|heif|svg|mp4|mov|m4v|avi|webm|mkv|mp3|wav|m4a|aac|pdf|docx?|pptx?|txt|psd|ai|prproj|aep|zip|srt)$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);
  const admin = adminClient();
  const caller = await callerProfile(req, admin);
  if (!caller || caller.role === "client") return json(req, { error: "Not allowed" }, 403);
  const writer = await hasPerm(admin, caller.role, "marketing.approve");
  const helper = writer || (await hasPerm(admin, caller.role, "marketing.edit"));
  if (!helper) return json(req, { error: "Not allowed" }, 403);
  if (!graphConfigured()) return json(req, { error: "Microsoft 365 isn't connected yet." }, 503);
  let body: Record<string, any>;
  try { body = await req.json(); } catch { return json(req, { error: "Invalid request" }, 400); }

  const script = async () => {
    const { data: s } = await admin.from("video_scripts").select("id, number, title, status, drive_folder_id").eq("id", String(body.script_id ?? "")).maybeSingle();
    if (!s) throw new Error("Script not found.");
    if (!writer && s.status === "draft") throw new Error("This script isn't published yet.");
    return s;
  };
  // The script's folder (made the first time; the id is kept so renaming the script never splits its files).
  const folder = async (s: any) => {
    const { user } = await driveConfig(admin);
    let id = s.drive_folder_id && (await getItem(user, s.drive_folder_id))?.id;
    let url = null;
    if (!id) {
      const root = await ensureFolder(user, null, ROOT), sub = await ensureFolder(user, root, SUB);
      id = await ensureFolder(user, sub, cleanName(`${s.number} ${s.title}`) || s.number);
      const it = await getItem(user, id); url = it?.webUrl ?? null;
      await admin.from("video_scripts").update({ drive_folder_id: id, drive_folder_url: url }).eq("id", s.id);
    }
    return { user, id, url };
  };

  try {
    switch (body.action) {
      case "folder": {
        const s = await script(), f = await folder(s), it = await getItem(f.user, f.id);
        return json(req, { id: f.id, web_url: it?.webUrl ?? f.url });
      }
      case "upload_session": {
        const s = await script();
        const name = cleanName(String(body.file_name ?? "")), size = Number(body.size ?? 0);
        if (!name || !OK_TYPE.test(name)) return json(req, { error: "Upload images, videos, audio or documents only." }, 400);
        if (!(size > 0) || size > MAX) return json(req, { error: "Files must be between 1 byte and 2 GB." }, 400);
        const f = await folder(s);
        const sess = await uploadSession(f.user, f.id, name);
        return json(req, { upload_url: sess.uploadUrl });
      }
      case "register": {
        const s = await script(), f = await folder(s);
        const item = await getItem(f.user, String(body.item_id ?? ""));
        if (!item || item.parentReference?.id !== f.id) return json(req, { error: "The uploaded file wasn't found in the script's folder." }, 400);
        const { data, error } = await admin.from("video_script_media").insert({ script_id: s.id, name: item.name, mime: item.file?.mimeType ?? null, size: item.size,
          drive_item_id: item.id, web_url: item.webUrl, note: String(body.note ?? "").slice(0, 300) || null, uploaded_by: caller.id }).select().single();
        if (error) throw error;
        return json(req, data);
      }
      case "open": {
        const { data: m } = await admin.from("video_script_media").select("drive_item_id, script_id").eq("id", String(body.id ?? "")).maybeSingle();
        if (!m) return json(req, { error: "File not found." }, 404);
        body.script_id = m.script_id; await script();
        const { user } = await driveConfig(admin);
        const item = await getItem(user, m.drive_item_id);
        if (!item) return json(req, { error: "This file is no longer in OneDrive (it may have been moved or deleted there)." }, 404);
        return json(req, { url: item["@microsoft.graph.downloadUrl"], web_url: item.webUrl, name: item.name, mime: item.file?.mimeType });
      }
      case "delete": {
        if (!writer) return json(req, { error: "Only the owner can delete files." }, 403);
        const { data: m } = await admin.from("video_script_media").select("id, drive_item_id").eq("id", String(body.id ?? "")).maybeSingle();
        if (!m) return json(req, { error: "File not found." }, 404);
        const { user } = await driveConfig(admin);
        await deleteItem(user, m.drive_item_id);
        await admin.from("video_script_media").delete().eq("id", m.id);
        return json(req, { ok: true });
      }
      case "save_pdf": {
        if (!writer) return json(req, { error: "Only the owner can save the script PDF." }, 403);
        const s = await script(), f = await folder(s);
        const b64 = String(body.pdf ?? "").replace(/^data:[^,]+,/, "");
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        if (bytes.length < 500 || String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") return json(req, { error: "The PDF is not valid." }, 400);
        if (bytes.length > 30 * 1024 * 1024) return json(req, { error: "The PDF is too large." }, 400);
        const name = cleanName(`${s.number} ${s.title} - Script`) + ".pdf";
        // Same name each time: OneDrive keeps earlier copies in the file's version history.
        const up = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(f.user)}/drive/items/${f.id}:/${encodeURIComponent(name)}:/createUploadSession`, {
          method: "POST", headers: { Authorization: `Bearer ${await graphToken()}`, "Content-Type": "application/json" }, body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": "replace" } }) });
        const sess = await up.json();
        if (!up.ok || !sess.uploadUrl) return json(req, { error: sess?.error?.message ?? "OneDrive didn't accept the PDF." }, 502);
        const put = await fetch(sess.uploadUrl, { method: "PUT", headers: { "Content-Length": String(bytes.length), "Content-Range": `bytes 0-${bytes.length - 1}/${bytes.length}` }, body: bytes });
        const item = await put.json().catch(() => null);
        if (!put.ok || !item?.id) return json(req, { error: "OneDrive didn't accept the PDF. Try again." }, 502);
        await admin.from("video_scripts").update({ pdf_item_id: item.id, pdf_url: item.webUrl, pdf_saved_at: new Date().toISOString() }).eq("id", s.id);
        return json(req, { ok: true, web_url: item.webUrl, folder_url: f.url });
      }
    }
    return json(req, { error: "Unknown action" }, 400);
  } catch (e) {
    return json(req, { error: (e as Error).message }, 400);
  }
});
