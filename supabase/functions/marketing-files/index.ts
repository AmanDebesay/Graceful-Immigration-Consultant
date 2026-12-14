// Video script files in OneDrive: <Graceful Marketing>/Video Scripts/<VS-number> <title>/<1 From the office | 2 Raw footage & drafts | 3 Final video>/
//   folder          → create/find the script's folder (returns its OneDrive link)
//   upload_session  → OneDrive upload URL for one image/video in a section; the browser uploads straight to Microsoft (large videos in pieces)
//   register        → after upload: check the file is in the script's folder, add it to the script
//                     (a file in "Final video" sends the script's Marketing item for RCIC approval)
//   move            → move a file to another section (and its OneDrive sub-folder)
//   thumbs          → preview pictures (and video length) for the script's files
//   open            → short-lived download link + OneDrive link
//   delete          → move to the OneDrive recycle bin and remove from the script (writers; or the person who uploaded it,
//                     unless it is in a version the owner approved)
//   save_pdf        → save the script PDF (made in the browser) into the folder, replacing the previous copy
// Writers (marketing.approve: owner, RCIC) can do everything; the marketing role can upload and open files of published scripts.
import { adminClient, callerProfile, corsHeaders, hasPerm, json } from "../_shared/common.ts";
import { graphConfigured, graphToken } from "../_shared/m365.ts";
import { cleanName, deleteItem, driveConfig, ensureFolder, getItem, updateItem, uploadSession } from "../_shared/drive.ts";

const ROOT = "Graceful Marketing", SUB = "Video Scripts";
const MAX = 2 * 1024 * 1024 * 1024;
const SECTION: Record<string, string> = { brief: "1 From the office", work: "2 Raw footage & drafts", final: "3 Final video" };
const OK_TYPE = /\.(jpe?g|png|gif|webp|heic|heif|svg|mp4|mov|m4v|avi|webm|mkv|mp3|wav|m4a|aac|pdf|docx?|pptx?|txt|psd|ai|prproj|aep|zip|srt)$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);
  const admin = adminClient();
  const caller = await callerProfile(req, admin);
  if (!caller) return json(req, { error: "Your sign-in has expired. Reload the page and sign in again." }, 401);
  if (caller.role === "client") return json(req, { error: "Not allowed" }, 403);
  const writer = await hasPerm(admin, caller.role, "marketing.approve");
  const helper = writer || (await hasPerm(admin, caller.role, "marketing.edit"));
  if (!helper) return json(req, { error: "Not allowed" }, 403);
  if (!graphConfigured()) return json(req, { error: "Microsoft 365 isn't connected yet." }, 503);
  let body: Record<string, any>;
  try { body = await req.json(); } catch { return json(req, { error: "Invalid request" }, 400); }

  const script = async () => {
    const { data: s } = await admin.from("video_scripts").select("id, number, title, status, drive_folder_id, content_post_id, created_by, assignee_id").eq("id", String(body.script_id ?? "")).maybeSingle();
    if (!s) throw new Error("Script not found.");
    if (!writer && s.status === "draft" && s.created_by !== caller.id) throw new Error("This script isn't published yet.");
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
  // Who may put files where: the office anywhere; the marketing person in her own two sections.
  const section = (v: unknown) => {
    const k = String(v ?? "") || (writer ? "brief" : "work");
    if (!SECTION[k]) throw new Error("Unknown section.");
    if (!writer && k === "brief") throw new Error("“From the office” is for the office's files. Put yours in Raw footage & drafts or Final video.");
    return k;
  };

  // Marketing library (folders the team makes): Graceful Marketing/Library/<path>
  const cleanPath = (v: unknown) => String(v ?? "").split("/").map((x) => cleanName(x)).filter(Boolean).slice(0, 5).join("/");
  const libFolder = async (path: string) => {
    const { user } = await driveConfig(admin);
    let id = await ensureFolder(user, await ensureFolder(user, null, ROOT), "Library");
    for (const part of path.split("/")) id = await ensureFolder(user, id, part);
    return { user, id };
  };

  try {
    switch (body.action) {
      case "lib_folder": {
        const path = cleanPath(body.path);
        if (!path) return json(req, { error: "Name the folder." }, 400);
        const parts = path.split("/");
        for (let i = 1; i <= parts.length; i++) await admin.from("marketing_folders").upsert({ path: parts.slice(0, i).join("/"), created_by: caller.id }, { onConflict: "path", ignoreDuplicates: true });
        await libFolder(path);
        return json(req, { path });
      }
      case "lib_upload_session": {
        const path = cleanPath(body.path), name = cleanName(String(body.file_name ?? "")), size = Number(body.size ?? 0);
        const { data: f } = await admin.from("marketing_folders").select("path").eq("path", path).maybeSingle();
        if (!f) return json(req, { error: "Folder not found." }, 404);
        if (!name || !OK_TYPE.test(name)) return json(req, { error: "Upload images, videos, audio or documents only." }, 400);
        if (!(size > 0) || size > MAX) return json(req, { error: "Files must be between 1 byte and 2 GB." }, 400);
        const lf = await libFolder(path), sess = await uploadSession(lf.user, lf.id, name);
        return json(req, { upload_url: sess.uploadUrl });
      }
      case "lib_register": {
        const path = cleanPath(body.path), lf = await libFolder(path), item = await getItem(lf.user, String(body.item_id ?? ""));
        if (!item || item.parentReference?.id !== lf.id) return json(req, { error: "The uploaded file wasn't found in the folder." }, 400);
        const { data, error } = await admin.from("marketing_library").insert({ folder_path: path, name: item.name, mime: item.file?.mimeType ?? null, size: item.size,
          drive_item_id: item.id, web_url: item.webUrl, uploaded_by: caller.id }).select().single();
        if (error) throw error;
        return json(req, data);
      }
      case "lib_open": {
        const { data: m } = await admin.from("marketing_library").select("drive_item_id").eq("id", String(body.id ?? "")).maybeSingle();
        if (!m) return json(req, { error: "File not found." }, 404);
        const { user } = await driveConfig(admin), item = await getItem(user, m.drive_item_id);
        if (!item) return json(req, { error: "This file is no longer in OneDrive." }, 404);
        return json(req, { url: item["@microsoft.graph.downloadUrl"], web_url: item.webUrl, name: item.name, mime: item.file?.mimeType });
      }
      case "lib_delete": {
        const { data: m } = await admin.from("marketing_library").select("id, drive_item_id, uploaded_by").eq("id", String(body.id ?? "")).maybeSingle();
        if (!m) return json(req, { error: "File not found." }, 404);
        if (!writer && m.uploaded_by !== caller.id) return json(req, { error: "You can delete only the files you uploaded." }, 403);
        const { user } = await driveConfig(admin);
        await deleteItem(user, m.drive_item_id);
        await admin.from("marketing_library").delete().eq("id", m.id);
        return json(req, { ok: true });
      }
      case "folder": {
        const s = await script(), f = await folder(s), it = await getItem(f.user, f.id);
        return json(req, { id: f.id, web_url: it?.webUrl ?? f.url });
      }
      case "upload_session": {
        const s = await script();
        const name = cleanName(String(body.file_name ?? "")), size = Number(body.size ?? 0);
        if (!name || !OK_TYPE.test(name)) return json(req, { error: "Upload images, videos, audio or documents only." }, 400);
        if (!(size > 0) || size > MAX) return json(req, { error: "Files must be between 1 byte and 2 GB." }, 400);
        const f = await folder(s), sub = await ensureFolder(f.user, f.id, SECTION[section(body.section)]);
        const sess = await uploadSession(f.user, sub, name);
        return json(req, { upload_url: sess.uploadUrl });
      }
      case "register": {
        const s = await script(), f = await folder(s);
        const sec = section(body.section), sub = await ensureFolder(f.user, f.id, SECTION[sec]);
        const item = await getItem(f.user, String(body.item_id ?? ""));
        if (!item || item.parentReference?.id !== sub) return json(req, { error: "The uploaded file wasn't found in the script's folder." }, 400);
        const { data, error } = await admin.from("video_script_media").insert({ script_id: s.id, section: sec, name: item.name, mime: item.file?.mimeType ?? null, size: item.size,
          drive_item_id: item.id, web_url: item.webUrl, note: String(body.note ?? "").slice(0, 300) || null, uploaded_by: caller.id }).select().single();
        if (error) throw error;
        // Approval is asked with "Send for approval" on the script (a numbered version), not by uploading.
        const sent = false;
        return json(req, { ...data, sent_for_approval: sent });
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
      case "move": {
        const { data: m } = await admin.from("video_script_media").select("id, script_id, drive_item_id, uploaded_by").eq("id", String(body.id ?? "")).maybeSingle();
        if (!m) return json(req, { error: "File not found." }, 404);
        if (!writer && m.uploaded_by !== caller.id) return json(req, { error: "You can move only the files you uploaded." }, 403);
        body.script_id = m.script_id;
        const s = await script(), f = await folder(s), sec = section(body.section);
        const item = await updateItem(f.user, m.drive_item_id, { folderId: await ensureFolder(f.user, f.id, SECTION[sec]) });
        const { data, error } = await admin.from("video_script_media").update({ section: sec, name: item?.name ?? undefined, web_url: item?.webUrl ?? undefined }).eq("id", m.id).select().single();
        if (error) throw error;
        return json(req, data);
      }
      case "thumbs": {
        const s = await script();
        const { data: ms } = await admin.from("video_script_media").select("id, drive_item_id, mime").eq("script_id", s.id);
        const pics = (ms ?? []).filter((m) => /^(image|video)\//.test(m.mime ?? "")).slice(0, 60);
        if (!pics.length) return json(req, {});
        const { user } = await driveConfig(admin), token = await graphToken(), out: Record<string, { t: string | null; d: number | null }> = {};
        // Graph answers up to 20 requests in one call.
        for (let i = 0; i < pics.length; i += 20) {
          const part = pics.slice(i, i + 20);
          const r = await fetch("https://graph.microsoft.com/v1.0/$batch", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ requests: part.map((m, j) => ({ id: String(j), method: "GET", url: `/users/${encodeURIComponent(user)}/drive/items/${encodeURIComponent(m.drive_item_id)}?$select=id,video&$expand=thumbnails` })) }) });
          const res = await r.json().catch(() => null);
          for (const x of res?.responses ?? []) {
            if (x.status !== 200) continue;
            const th = x.body?.thumbnails?.[0], t = th?.large?.url || th?.medium?.url, d = x.body?.video?.duration;
            if (t || d) out[part[+x.id].id] = { t: t ?? null, d: d ?? null };
          }
        }
        return json(req, out);
      }
      case "delete": {
        const { data: m } = await admin.from("video_script_media").select("id, drive_item_id, uploaded_by, script_id").eq("id", String(body.id ?? "")).maybeSingle();
        if (!m) return json(req, { error: "File not found." }, 404);
        if (!writer) {
          if (m.uploaded_by !== caller.id) return json(req, { error: "You can delete only the files you uploaded." }, 403);
          const { data: ok } = await admin.from("video_script_versions").select("id").eq("script_id", m.script_id).eq("decision", "approved").contains("media_ids", [m.id]).limit(1);
          if (ok?.length) return json(req, { error: "This file is in a version the owner approved. Ask the owner to delete it." }, 403);
        }
        const { user } = await driveConfig(admin);
        await deleteItem(user, m.drive_item_id);
        await admin.from("video_script_media").delete().eq("id", m.id);
        return json(req, { ok: true });
      }
      case "save_pdf": {
        const s = await script();
        // the office, or the marketing person on a script she wrote or makes
        if (!writer && s.created_by !== caller.id && s.assignee_id !== caller.id) return json(req, { error: "Only the owner or the script's writer can save the script PDF." }, 403);
        const f = await folder(s);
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
