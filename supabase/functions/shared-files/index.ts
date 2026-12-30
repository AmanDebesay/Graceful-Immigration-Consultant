// Shared Files: one SharePoint document library (or a folder in it) that all staff use from the dashboard.
// Staff only (company email, two-step verified). The app signs in to Microsoft itself, so every action first checks that the
// item is inside the connected folder: nothing else in SharePoint or OneDrive can be reached from here.
//   connect  → the owner pastes the library's or folder's link
//   list     → every folder and file in it
//   folder / rename / move / copy / delete (documents.delete; goes to the SharePoint recycle bin) · open → download link
//   upload_session / uploaded → the browser uploads straight to Microsoft
import { adminClient, callerProfile, corsHeaders, hasPerm, json } from "../_shared/common.ts";
import { graph, graphConfigured } from "../_shared/m365.ts";
import { cleanName, copyFile, copyName } from "../_shared/drive.ts";

const enc = encodeURIComponent, V1 = "https://graph.microsoft.com/v1.0";
const MAX = 2 * 1024 * 1024 * 1024;
const BLOCKED = /\.(exe|bat|cmd|com|msi|scr|ps1|vbs|js|jar|sh|dll|lnk|reg|hta)$/i;
const ext = (n: string) => (/\.[A-Za-z0-9]{1,8}$/.exec(n) || [""])[0];
const plain = (s: unknown) => { try { return decodeURIComponent(String(s ?? "")); } catch { return String(s ?? ""); } };

/** The addresses to try for a pasted SharePoint link: the browser's address bar, "Copy link", or just the site. */
export function addresses(link: string): string[] {
  let u: URL; try { u = new URL(link.trim()); } catch { throw new Error("Paste the whole link, starting with https://"); }
  if (u.protocol !== "https:" || !/^[a-z0-9-]+\.sharepoint\.com$/i.test(u.hostname)) throw new Error("That isn't a SharePoint link. In Teams or SharePoint, open the folder in the browser and copy the address (it has “sharepoint.com” in it).");
  if (/-my\.sharepoint\.com$/i.test(u.hostname)) throw new Error("That is someone's own OneDrive. Choose a folder in a SharePoint team site.");
  const full = (p: string) => u.origin + p.split("/").map((x) => enc(plain(x))).join("/");
  const inside = u.searchParams.get("id") || u.searchParams.get("RootFolder");
  if (inside?.startsWith("/")) return [full(inside)];
  if (/^\/:[a-z]:\//i.test(u.pathname)) return [u.origin + u.pathname + u.search];
  const site = /^\/(?:sites|teams)\/[^/]+/i.exec(u.pathname)?.[0] ?? "";
  const rest = plain(u.pathname.slice(site.length)).replace(/\/Forms\/[^/]+\.aspx$/i, "").replace(/\/$/, "");
  if (!rest || /^\/(SitePages|_layouts)(\/|$)/i.test(rest) || /\.aspx$/i.test(rest)) return [full(`${site}/Shared Documents`), full(`${site}/Documents`)];
  return [full(site + rest)];
}
const shareId = (url: string) => "u!" + btoa(String.fromCharCode(...new TextEncoder().encode(url))).replace(/=+$/, "").replace(/\//g, "_").replace(/\+/g, "-");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);
  const admin = adminClient();
  const caller = await callerProfile(req, admin);
  if (!caller || caller.role === "client") return json(req, { error: "Not allowed" }, 403);
  if (!graphConfigured()) return json(req, { error: "Microsoft 365 isn't connected yet." }, 503);
  let body: Record<string, any>;
  try { body = await req.json(); } catch { return json(req, { error: "Invalid request" }, 400); }
  const log = (action: string, details: Record<string, unknown>) => admin.from("audit_log").insert({ actor_id: caller.id, action, entity: "shared_files", entity_id: null, details });

  try {
    if (body.action === "connect") {
      if (caller.role !== "owner") return json(req, { error: "Only the owner can connect SharePoint." }, 403);
      let item: any = null, why = "";
      for (const url of addresses(String(body.link ?? ""))) {
        try { item = await graph(`/shares/${shareId(url)}/driveItem?$select=id,name,webUrl,folder,root,parentReference`); break; } catch (e) { why = (e as Error).message; }
      }
      if (!item) return json(req, { error: `Microsoft couldn't open that folder. Check the link, and that the folder still exists. (${why})` }, 400);
      if (!item.folder && !item.root) return json(req, { error: "That is a link to a file. Paste the link of the folder or library." }, 400);
      const drive = await graph(`/drives/${enc(item.parentReference.driveId)}?$select=id,name,driveType,webUrl`);
      if (drive.driveType !== "documentLibrary") return json(req, { error: "That is someone's own OneDrive. Choose a folder in a SharePoint team site." }, 400);
      const name = item.root ? drive.name : item.name;
      const { error } = await admin.from("integration_settings").update({ shared_drive_id: drive.id, shared_folder_id: item.id, shared_name: name, shared_url: item.webUrl ?? drive.webUrl }).eq("id", 1);
      if (error) throw error;
      await log("shared_connected", { name, url: item.webUrl ?? drive.webUrl });
      return json(req, { ok: true, name });
    }

    const { data: cfg, error: ce } = await admin.from("integration_settings").select("shared_drive_id, shared_folder_id, shared_name, shared_url").eq("id", 1).single();
    if (ce) throw ce;
    if (!cfg?.shared_drive_id || !cfg.shared_folder_id) return json(req, { connected: false });
    const D = `/drives/${enc(cfg.shared_drive_id)}`, ROOT = cfg.shared_folder_id;

    if (body.action === "list") {
      const items = new Map<string, any>(); let next: string | null = `${D}/root/delta?$select=id,name,size,folder,file,package,parentReference,webUrl,lastModifiedDateTime,createdBy,deleted,root&$top=500`, pages = 0;
      while (next && pages++ < 40) {
        const r: any = await graph(next);
        for (const x of r.value ?? []) { if (x.deleted) items.delete(x.id); else items.set(x.id, x); }
        next = r["@odata.nextLink"] ? String(r["@odata.nextLink"]).replace(V1, "") : null;
      }
      const kids = new Map<string, any[]>();
      for (const x of items.values()) if (!x.root && x.id !== ROOT) { const p = x.parentReference?.id; kids.set(p, [...(kids.get(p) ?? []), x]); }
      const folders: any[] = [], files: any[] = [];
      for (const q = [ROOT]; q.length;) { const p = q.pop()!; for (const x of kids.get(p) ?? []) {
        const parent = p === ROOT ? null : p;
        if (x.folder) { if (p === ROOT && x.name === "Forms" && !x.folder.childCount) continue; folders.push({ id: x.id, parent, name: x.name }); q.push(x.id); }
        else if (!/^~\$/.test(x.name)) files.push({ id: x.id, parent, name: x.name, size: x.size, mime: x.file?.mimeType ?? null, date: x.lastModifiedDateTime, url: x.webUrl, by: x.createdBy?.user?.displayName ?? null });
      } }
      // Files added from the dashboard: who did it is in the audit log
      const { data: ups } = await admin.from("audit_log").select("actor_id, details").eq("entity", "shared_files").in("action", ["shared_uploaded", "shared_copied"]).order("created_at", { ascending: false }).limit(1000);
      const who = new Map((ups ?? []).map((u) => [u.details?.item_id, u.actor_id]));
      for (const f of files) if (who.has(f.id)) f.by_id = who.get(f.id);
      return json(req, { connected: true, name: cfg.shared_name, url: cfg.shared_url, folders, files, partial: !!next, can_delete: await hasPerm(admin, caller.role, "documents.delete") });
    }

    // Everything below works on one item, which must be inside the connected folder
    const get = (id: unknown) => graph(`${D}/items/${enc(String(id ?? ""))}`);
    const root = await get(ROOT), whole = !!root.root, top = `${plain(root.parentReference?.path)}/${plain(root.name)}`;
    const inside = async (id: unknown, folder = false) => {
      if (!id) throw new Error("Choose a file or folder.");
      const x = await get(id), p = plain(x.parentReference?.path);
      if (x.root || x.id === ROOT || x.parentReference?.driveId !== root.parentReference?.driveId || !(whole || p === top || p.startsWith(top + "/"))) throw new Error("That item isn't in the shared folder.");
      if (folder && !x.folder) throw new Error("Choose a folder.");
      return x;
    };
    const dest = async (id: unknown): Promise<any> => (id ? inside(id, true) : root);
    const out = (x: any, parent: string) => ({ id: x.id, parent: parent === ROOT ? null : parent, name: x.name, ...(x.folder ? {} : { size: x.size, mime: x.file?.mimeType ?? null, date: x.lastModifiedDateTime, url: x.webUrl, by_id: caller.id }) });
    const named = (v: unknown) => { const n = cleanName(String(v ?? "")).replace(/^[. ]+/, ""); if (!n) throw new Error("Type a name."); if (BLOCKED.test(n)) throw new Error("This type of file can't be stored."); return n; };

    switch (body.action) {
      case "folder": {
        const p = await dest(body.parent), name = named(body.name);
        let x: any;
        try { x = await graph(`${D}/items/${enc(p.id)}/children`, { method: "POST", body: JSON.stringify({ name, folder: {}, "@microsoft.graph.conflictBehavior": "fail" }) }); }
        catch (e) { if (/already exists/i.test((e as Error).message)) throw new Error(`There is already something named “${name}” here.`); throw e; }
        await log("shared_folder", { name, item_id: x.id });
        return json(req, out(x, p.id));
      }
      case "upload_session": {
        const p = await dest(body.parent), name = named(body.file_name), size = Number(body.size ?? 0);
        if (!(size > 0) || size > MAX) return json(req, { error: "Files must be between 1 byte and 2 GB." }, 400);
        const s = await graph(`${D}/items/${enc(p.id)}:/${enc(name)}:/createUploadSession`, { method: "POST", body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": "rename" } }) });
        return json(req, { upload_url: s.uploadUrl });
      }
      case "uploaded": {
        const x = await inside(body.id);
        await log("shared_uploaded", { name: x.name, item_id: x.id });
        return json(req, out(x, x.parentReference.id));
      }
      case "rename": {
        const x = await inside(body.id), name = named(body.name);
        if (!x.folder && ext(name).toLowerCase() !== ext(x.name).toLowerCase()) return json(req, { error: "The end of the file name (like .docx) has to stay the same." }, 400);
        let r: any;
        try { r = await graph(`${D}/items/${enc(x.id)}`, { method: "PATCH", body: JSON.stringify({ name }) }); }
        catch (e) { if (/already exists/i.test((e as Error).message)) throw new Error(`There is already something named “${name}” here.`); throw e; }
        await log("shared_renamed", { name: r.name, old_name: x.name, item_id: x.id });
        return json(req, { name: r.name, url: r.webUrl });
      }
      case "move": {
        const x = await inside(body.id), p = await dest(body.parent);
        if (x.folder && (p.id === x.id || `${plain(p.parentReference?.path)}/${plain(p.name)}/`.startsWith(`${plain(x.parentReference.path)}/${plain(x.name)}/`))) return json(req, { error: "A folder can't be moved into itself." }, 400);
        let r: any;
        try { r = await graph(`${D}/items/${enc(x.id)}`, { method: "PATCH", body: JSON.stringify({ parentReference: { id: p.id } }) }); }
        catch (e) { if (/already exists/i.test((e as Error).message)) throw new Error(`There is already something named “${x.name}” in that folder.`); throw e; }
        await log("shared_moved", { name: r.name, moved_to: p.id === ROOT ? cfg.shared_name : p.name, item_id: x.id });
        return json(req, { name: r.name, url: r.webUrl, parent: p.id === ROOT ? null : p.id });
      }
      case "copy": {
        const x = await inside(body.id), p = await dest(body.parent);
        if (x.folder) return json(req, { error: "Copy the files one by one." }, 400);
        const id = await copyFile(D, x.id, { driveId: root.parentReference.driveId, folderId: p.id }, x.parentReference.id === p.id ? copyName(x.name) : x.name);
        const r = await get(id);
        await log("shared_copied", { name: r.name, from: x.name, item_id: id });
        return json(req, out(r, p.id));
      }
      case "delete": {
        if (!(await hasPerm(admin, caller.role, "documents.delete"))) return json(req, { error: "You don't have permission to delete files. Ask the owner." }, 403);
        const x = await inside(body.id);
        await graph(`${D}/items/${enc(x.id)}`, { method: "DELETE" });
        await log("shared_deleted", { name: x.name, ...(x.folder ? { items_inside: x.folder.childCount } : {}), item_id: x.id });
        return json(req, { ok: true });
      }
      case "open": {
        const x = await inside(body.id);
        if (!x["@microsoft.graph.downloadUrl"]) return json(req, { error: "This item can only be opened in SharePoint." }, 400);
        return json(req, { url: x["@microsoft.graph.downloadUrl"], web_url: x.webUrl });
      }
    }
    return json(req, { error: "Unknown action" }, 400);
  } catch (e) {
    console.error("shared-files", body.action, e);
    const m = (e as Error).message;
    return json(req, { error: /access denied|accessDenied|Authorization_RequestDenied|Either scp or roles/i.test(m) ? "Microsoft hasn't given the Practice Hub access to this SharePoint folder." : m }, 400);
  }
});
