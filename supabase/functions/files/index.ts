// Client documents in OneDrive. Staff only (company email, two-step verified).
//   status          → is storage connected
//   test            → create/find the root folder (settings.manage)
//   upload_session  → OneDrive upload URL for one file in the client's folder; the browser uploads straight to Microsoft
//   register        → after upload: check the file is in that folder, then add it to the client's documents
//   open            → short-lived download link
//   update          → change a document's name, type or folder (the file is renamed/moved in OneDrive too)
//   replace_session / replace_done → upload a new version of a file (OneDrive keeps the old one in version history)
//   folder_create / folder_rename / folder_delete → folders staff make in a client's documents (with_contents: the documents in it too)
//   folder_move     → put a folder staff made in another folder of the same client, with everything in it
//   copy            → a copy of a document, in a folder of the same client
//   move            → put a document in another folder of the same client
//   delete          → move to the OneDrive recycle bin and remove from the list
//   save_agreement  → save a signed agreement's signed copy to "01 Agreements"
//   save_ircc_form  → copy IRCC's current official PDF of a form into the client's "03 Forms & submissions"
//   check_ircc_form → fill a prepared form in memory (nothing saved) and list the answers IRCC's form requires that are blank
//   fill_ircc_form  → approve a prepared form (IMM 5476): fill IRCC's official PDF with the reviewed answers and save it
//                     there under its IRCC-style name (IMM5476_Given_Family.pdf)
import { adminClient, callerProfile, corsHeaders, hasPerm, json } from "../_shared/common.ts";
import { graphConfigured } from "../_shared/m365.ts";
import { cleanName, clientFolder, copyFile, copyName, deleteItem, driveConfig, ensureFolder, getItem, replaceSession, rootFolder, saveAgreementToDrive, SUBFOLDER, updateItem, uploadSession, uploadSessionReplace, userDrive } from "../_shared/drive.ts";
import { fillXfa, readTemplate } from "../_shared/xfa.js";
import { missingRequired } from "../_shared/xfa-check.js";
import * as IMM5476 from "../_shared/forms/imm5476.js";
import * as IMM5670 from "../_shared/forms/imm5670.js";
import * as IMM5406 from "../_shared/forms/imm5406.js";
import * as IMM5669 from "../_shared/forms/imm5669.js";
import * as IMM5532 from "../_shared/forms/imm5532.js";
import * as IMM1344 from "../_shared/forms/imm1344.js";
import { DOMParser, XMLSerializer } from "npm:@xmldom/xmldom@0.8.10";

const FILLABLE: Record<string, any> = { IMM5476, IMM5670, IMM5406, IMM5669, IMM5532, IMM1344 };
// The reviewed answers: a form with its own clean/check (nested answers), or short plain strings only (IMM 5476)
function reviewed(mod: any, body: any, dr: any): { v: Record<string, any>; error?: string } {
  if (mod.clean) { const v = mod.clean(body.values ?? dr.values ?? {}); const why = mod.check?.(v); return why ? { v, error: why } : { v }; }
  const v: Record<string, any> = {};
  for (const [k, x] of Object.entries(body.values ?? dr.values ?? {})) if (/^[a-z_]{2,20}$/.test(k) && x != null) v[k] = String(x).trim().slice(0, 200);
  if (!v.a_family || !v.r_family || !v.r_cicc) return { v, error: "The applicant's family name, your name and your CICC number are required." };
  if (v.a_dob && !/^\d{4}-\d{2}-\d{2}$/.test(v.a_dob)) return { v, error: "Write the date of birth as YYYY-MM-DD." };
  return { v };
}
// IRCC's current official PDF of a form (from the forms library, canada.ca only)
async function officialPdf(admin: any, code: string) {
  const { data: form } = await admin.from("ircc_forms").select("code, title, edition, pdf_url").eq("code", code).maybeSingle();
  if (!form?.pdf_url) throw new Error("This form has no PDF on file yet. Run “Check for updates now” on IRCC Forms.");
  const src = new URL(form.pdf_url);
  if (src.protocol !== "https:" || src.hostname !== "www.canada.ca") throw new Error("Only official canada.ca forms can be used.");
  const r = await fetch(src, { headers: { "User-Agent": "Mozilla/5.0 (Practice Hub)" }, signal: AbortSignal.timeout(30000) });
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (!r.ok || bytes.length < 1000 || String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") throw new Error("IRCC didn't return the PDF. Try again in a minute.");
  if (bytes.length > 60 * 1024 * 1024) throw new Error("The form is too large.");
  return { form, bytes };
}

const ext = (n: string) => (/\.[A-Za-z0-9]{1,8}$/.exec(n) || [""])[0];
const stem = (n: string) => n.slice(0, n.length - ext(n).length);

const MAX_DEPTH = 6;   // folders inside folders
const MAX = 250 * 1024 * 1024;
const BLOCKED = /\.(exe|bat|cmd|com|msi|scr|ps1|vbs|js|jar|sh|dll)$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);
  const admin = adminClient();
  const caller = await callerProfile(req, admin);
  if (!caller || caller.role === "client") return json(req, { error: "Not allowed" }, 403);
  let body: Record<string, any>;
  try { body = await req.json(); } catch { return json(req, { error: "Invalid request" }, 400); }
  const can = (p: string) => hasPerm(admin, caller.role, p);
  const canUpload = () => can("documents.upload");

  // The case / checklist item / agreement must belong to the same client.
  async function links(contactId: string) {
    const out: Record<string, string | null> = { case_id: null, checklist_item_id: null, agreement_id: null };
    if (body.case_id) {
      const { data } = await admin.from("cases").select("contact_id").eq("id", body.case_id).maybeSingle();
      if (data?.contact_id !== contactId) throw new Error("That case belongs to another client.");
      out.case_id = body.case_id;
    }
    if (body.checklist_item_id) {
      const { data } = await admin.from("case_checklist_items").select("id, case_checklists(case_id, cases(contact_id))").eq("id", body.checklist_item_id).maybeSingle();
      if ((data as any)?.case_checklists?.cases?.contact_id !== contactId) throw new Error("That checklist belongs to another client.");
      out.checklist_item_id = body.checklist_item_id; out.case_id = out.case_id ?? (data as any).case_checklists.case_id;
    }
    if (body.agreement_id) {
      const { data } = await admin.from("agreements").select("contact_id").eq("id", body.agreement_id).maybeSingle();
      if (data?.contact_id !== contactId) throw new Error("That agreement belongs to another client.");
      out.agreement_id = body.agreement_id;
    }
    return out;
  }

  // Folders staff made. The row must belong to this client; a folder removed in OneDrive is made again when it is needed.
  async function folderRow(contactId: string, id: unknown) {
    const { data } = await admin.from("client_folders").select("*").eq("id", String(id)).maybeSingle();
    if (!data || data.contact_id !== contactId) throw new Error("That folder was not found. Reload the page.");
    return data;
  }
  async function customFolder(contactId: string, id: unknown, depth = 0): Promise<{ user: string; folderId: string }> {
    if (depth > MAX_DEPTH) throw new Error("That folder is too deep.");
    const row = await folderRow(contactId, id), { user } = await driveConfig(admin);
    if ((await getItem(user, row.drive_item_id))?.folder) return { user, folderId: row.drive_item_id };
    const up = row.parent_id ? await customFolder(contactId, row.parent_id, depth + 1) : await place(contactId, row.category);
    const made = await ensureFolder(user, up.folderId, row.name);
    const { error } = await admin.from("client_folders").update({ drive_item_id: made }).eq("id", row.id);
    if (error) throw error;
    return { user, folderId: made };
  }
  // A standard folder, or the client's own folder when no category is given
  async function place(contactId: string, category: string | null) {
    const f = await clientFolder(admin, contactId, category ?? "documents");
    return { user: f.user, folderId: category ? f.folderId : f.clientId };
  }
  const target = (contactId: string, category: string) => (body.folder_id ? customFolder(contactId, body.folder_id) : place(contactId, category));
  const folderName = (x: unknown) => {
    const n = cleanName(String(x ?? "")).replace(/^[. ]+/, "").slice(0, 80).trim();
    if (!n) throw new Error("Type a folder name.");
    return n;
  };
  // No two folders with the same name in the same place, and no copy of a standard folder
  async function nameFree(contactId: string, parentId: string | null, category: string | null, name: string, except?: string) {
    if (!parentId && !category && Object.values(SUBFOLDER).some((s) => s.toLowerCase() === name.toLowerCase())) throw new Error("That is the name of a standard folder. Choose another name.");
    const { data, error } = await admin.from("client_folders").select("id, name, parent_id, category").eq("contact_id", contactId);
    if (error) throw error;
    if ((data ?? []).some((f) => f.id !== except && f.parent_id === parentId && f.category === category && f.name.toLowerCase() === name.toLowerCase())) throw new Error(`There is already a folder named “${name}” here.`);
    return data ?? [];
  }

  try {
    switch (body.action) {
      case "folder_create": {
        if (!(await canUpload())) return json(req, { error: "You don't have permission to add folders to client documents." }, 403);
        const contactId = String(body.contact_id ?? ""), name = folderName(body.name);
        const parentId = body.parent_id ? String(body.parent_id) : null, category = !parentId && body.category ? String(body.category) : null;
        if (category && !SUBFOLDER[category]) return json(req, { error: "Folder not found." }, 400);
        if (parentId) await folderRow(contactId, parentId);
        const all = await nameFree(contactId, parentId, category, name);
        let depth = 1; for (let p = parentId; p; p = all.find((f) => f.id === p)?.parent_id ?? null) if (++depth > MAX_DEPTH) return json(req, { error: `Folders can go ${MAX_DEPTH} levels deep.` }, 400);
        const up = parentId ? await customFolder(contactId, parentId) : await place(contactId, category);
        const made = await ensureFolder(up.user, up.folderId, name);
        const { data, error } = await admin.from("client_folders").insert({ contact_id: contactId, parent_id: parentId, category, name, drive_item_id: made, created_by: caller.id }).select().single();
        if (error) throw error.code === "23505" ? new Error(`There is already a folder named “${name}” here.`) : error;
        await admin.from("audit_log").insert({ actor_id: caller.id, action: "folder_created", entity: "contact", entity_id: contactId, details: { name } });
        return json(req, data);
      }
      case "folder_rename": {
        if (!(await canUpload())) return json(req, { error: "You don't have permission to change client folders." }, 403);
        const contactId = String(body.contact_id ?? ""), row = await folderRow(contactId, body.id), name = folderName(body.name);
        if (name === row.name) return json(req, row);
        await nameFree(contactId, row.parent_id, row.category, name, row.id);
        const f = await customFolder(contactId, row.id);
        const item = await updateItem(f.user, f.folderId, { name });
        const { data, error } = await admin.from("client_folders").update({ name: item.name }).eq("id", row.id).select().single();
        if (error) throw error;
        await admin.from("audit_log").insert({ actor_id: caller.id, action: "folder_renamed", entity: "contact", entity_id: contactId, details: { name: data.name, old_name: row.name } });
        return json(req, data);
      }
      case "folder_move": {
        if (!(await canUpload())) return json(req, { error: "You don't have permission to move client folders." }, 403);
        const contactId = String(body.contact_id ?? ""), row = await folderRow(contactId, body.id);
        const parentId = body.parent_id ? String(body.parent_id) : null, category = !parentId && body.category ? String(body.category) : null;
        if (category && !SUBFOLDER[category]) return json(req, { error: "Folder not found." }, 400);
        if (parentId) await folderRow(contactId, parentId);
        if (parentId === row.parent_id && category === row.category) return json(req, row);
        const all = await nameFree(contactId, parentId, category, row.name, row.id);
        let above = 0;
        for (let p = parentId; p; p = all.find((f) => f.id === p)?.parent_id ?? null) {
          if (p === row.id) return json(req, { error: "A folder can't be moved into itself." }, 400);
          if (++above > MAX_DEPTH) break;
        }
        const height = (id: string, n = 0): number => n > MAX_DEPTH ? n : 1 + Math.max(0, ...all.filter((f) => f.parent_id === id).map((f) => height(f.id, n + 1)));
        if (above + height(row.id) > MAX_DEPTH) return json(req, { error: `Folders can go ${MAX_DEPTH} levels deep.` }, 400);
        const f = await customFolder(contactId, row.id), to = parentId ? await customFolder(contactId, parentId) : await place(contactId, category);
        const item = await updateItem(f.user, f.folderId, { folderId: to.folderId });
        const { data, error } = await admin.from("client_folders").update({ parent_id: parentId, category, name: item.name }).eq("id", row.id).select().single();
        if (error) throw error;
        const into = parentId ? all.find((x) => x.id === parentId)?.name : category ? SUBFOLDER[category] : "the client's main folder";
        await admin.from("audit_log").insert({ actor_id: caller.id, action: "folder_moved", entity: "contact", entity_id: contactId, details: { name: data.name, moved_to: into } });
        return json(req, data);
      }
      case "folder_delete": {
        if (!(await can("documents.delete"))) return json(req, { error: "You don't have permission to delete client folders." }, 403);
        const contactId = String(body.contact_id ?? ""), row = await folderRow(contactId, body.id);
        const all = await admin.from("client_folders").select("id, name, parent_id, drive_item_id").eq("contact_id", contactId);
        if (all.error) throw all.error;
        const tree = [row]; for (let i = 0; i < tree.length; i++) tree.push(...(all.data ?? []).filter((f) => f.parent_id === tree[i].id));
        const { data: docs, error: de } = await admin.from("client_documents").select("id, name, folder_id").in("folder_id", tree.map((f) => f.id)).limit(1000);
        if (de) throw de;
        if ((docs!.length || tree.length > 1) && body.with_contents !== true) return json(req, { error: "This folder isn't empty. Move or delete what is in it first." }, 400);
        if (docs!.length >= 1000) return json(req, { error: "There are too many files in this folder. Delete them in parts." }, 400);
        // Nothing the dashboard doesn't know about may go with it
        const { user } = await driveConfig(admin), items = await Promise.all(tree.map((f) => getItem(user, f.drive_item_id))), item = items[0];
        const stray = tree.find((f, i) => items[i] && items[i].folder?.childCount > docs!.filter((d) => d.folder_id === f.id).length + tree.filter((c) => c.parent_id === f.id).length);
        if (stray) return json(req, { error: `“${stray.name}” has files in OneDrive that aren't listed here. Look at it in OneDrive first.` }, 400);
        if (item) await deleteItem(user, row.drive_item_id);
        if (docs!.length) { const { error } = await admin.from("client_documents").delete().in("id", docs!.map((d) => d.id)); if (error) throw error; }
        const { error } = await admin.from("client_folders").delete().in("id", tree.map((f) => f.id));
        if (error) throw error;
        await admin.from("audit_log").insert({ actor_id: caller.id, action: "folder_deleted", entity: "contact", entity_id: contactId, details: { name: row.name, ...(docs!.length ? { documents: docs!.map((d) => d.name).slice(0, 200) } : {}) } });
        return json(req, { ok: true, documents: docs!.map((d) => d.id) });
      }
      case "copy": {
        if (!(await canUpload()) || !(await can("documents.view"))) return json(req, { error: "You don't have permission to copy client documents." }, 403);
        const { data: d } = await admin.from("client_documents").select("*").eq("id", body.id).maybeSingle();
        if (!d) return json(req, { error: "Document not found." }, 404);
        const category = body.folder_id ? d.category : String(body.category ?? "");
        if (!SUBFOLDER[category]) return json(req, { error: "Choose a folder." }, 400);
        const to = await target(d.contact_id, category), src = await getItem(to.user, d.drive_item_id);
        if (!src) return json(req, { error: "This file is no longer in OneDrive." }, 404);
        const newId = await copyFile(userDrive(to.user), src.id, { driveId: src.parentReference.driveId, folderId: to.folderId }, src.parentReference.id === to.folderId ? copyName(src.name) : src.name);
        const item = await getItem(to.user, newId); if (!item) throw new Error("The copy wasn't found in OneDrive.");
        const { data, error } = await admin.from("client_documents").insert({ contact_id: d.contact_id, case_id: d.case_id, category, folder_id: body.folder_id ?? null, doc_type: d.doc_type,
          name: item.name, drive_item_id: item.id, web_url: item.webUrl, size: item.size, mime: item.file?.mimeType ?? d.mime, uploaded_by: caller.id }).select().single();
        if (error) throw error;
        await admin.from("audit_log").insert({ actor_id: caller.id, action: "document_copied", entity: "contact", entity_id: d.contact_id, details: { name: data.name, from: d.name } });
        return json(req, data);
      }
      case "move": {
        if (!(await canUpload())) return json(req, { error: "You don't have permission to move client documents." }, 403);
        const { data: d } = await admin.from("client_documents").select("*").eq("id", body.id).maybeSingle();
        if (!d) return json(req, { error: "Document not found." }, 404);
        const category = body.folder_id ? d.category : String(body.category ?? "");
        if (!SUBFOLDER[category]) return json(req, { error: "Choose a folder." }, 400);
        const to = await target(d.contact_id, category);
        const item = await updateItem(to.user, d.drive_item_id, { folderId: to.folderId });
        const { data, error } = await admin.from("client_documents").update({ category, folder_id: body.folder_id ?? null, name: item.name, web_url: item.webUrl }).eq("id", d.id).select().single();
        if (error) throw error;
        const into = body.folder_id ? (await folderRow(d.contact_id, body.folder_id)).name : SUBFOLDER[category];
        await admin.from("audit_log").insert({ actor_id: caller.id, action: "document_updated", entity: "contact", entity_id: d.contact_id, details: { name: data.name, moved_to: into } });
        return json(req, data);
      }
      case "status": {
        const { data } = await admin.from("integration_settings").select("files_drive_user, files_root").eq("id", 1).single();
        return json(req, { configured: graphConfigured() && !!data?.files_drive_user, user: data?.files_drive_user ?? null, root: data?.files_root ?? null });
      }
      case "test": {
        if (!(await can("settings.manage"))) return json(req, { error: "Not allowed" }, 403);
        const r = await rootFolder(admin);
        return json(req, { ok: true, name: r?.name, web_url: r?.webUrl });
      }
      case "upload_session": {
        if (!(await canUpload())) return json(req, { error: "You don't have permission to upload client documents." }, 403);
        const contactId = String(body.contact_id ?? ""), category = String(body.category ?? "documents");
        const name = cleanName(String(body.file_name ?? ""));
        const size = Number(body.size ?? 0);
        if (!name || BLOCKED.test(name)) return json(req, { error: "This type of file can't be uploaded." }, 400);
        if (!(size > 0) || size > MAX) return json(req, { error: "Files must be between 1 byte and 250 MB." }, 400);
        if (!SUBFOLDER[category]) return json(req, { error: "Choose a document type." }, 400);
        await links(contactId);
        const f = await target(contactId, category);
        const s = await uploadSession(f.user, f.folderId, name);
        return json(req, { upload_url: s.uploadUrl });
      }
      case "save_ircc_form": {
        if (!(await canUpload())) return json(req, { error: "You don't have permission to save client documents." }, 403);
        const contactId = String(body.contact_id ?? "");
        const l = await links(contactId);
        const { data: form } = await admin.from("ircc_forms").select("code, title, edition, pdf_url").eq("code", String(body.code ?? "")).maybeSingle();
        if (!form?.pdf_url) return json(req, { error: "This form has no PDF on file yet. Run “Check for updates now” on IRCC Forms." }, 400);
        const src = new URL(form.pdf_url);
        if (src.protocol !== "https:" || src.hostname !== "www.canada.ca") return json(req, { error: "Only official canada.ca forms can be saved." }, 400);
        const r = await fetch(src, { headers: { "User-Agent": "Mozilla/5.0 (Practice Hub)" }, signal: AbortSignal.timeout(30000) });
        const bytes = new Uint8Array(await r.arrayBuffer());
        if (!r.ok || bytes.length < 1000 || String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") return json(req, { error: "IRCC didn't return the PDF. Try again, or download it from the form page." }, 502);
        if (bytes.length > 60 * 1024 * 1024) return json(req, { error: "The form is too large to copy." }, 400);
        const code = form.code.replace(/^(IMM|CIT)(\d)/, "$1 $2");
        const name = cleanName(`${code} - ${form.title}${form.edition ? ` (edition ${form.edition})` : ""}`) + ".pdf";
        const f = await clientFolder(admin, contactId, "forms");
        const sess = await uploadSession(f.user, f.folderId, name);
        const up = await fetch(sess.uploadUrl, { method: "PUT", headers: { "Content-Length": String(bytes.length), "Content-Range": `bytes 0-${bytes.length - 1}/${bytes.length}` }, body: bytes });
        const item = await up.json().catch(() => null);
        if (!up.ok || !item?.id) return json(req, { error: "OneDrive didn't accept the file. Try again." }, 502);
        const { data, error } = await admin.from("client_documents").insert({
          contact_id: contactId, ...l, category: "forms", doc_type: `IRCC form ${code}${form.edition ? ` (${form.edition})` : ""}`, name: item.name, drive_item_id: item.id,
          web_url: item.webUrl, size: item.size, mime: "application/pdf", uploaded_by: caller.id,
        }).select().single();
        if (error) throw error;
        await admin.from("audit_log").insert({ actor_id: caller.id, action: "ircc_form_saved", entity: "contact", entity_id: contactId, details: { code: form.code, edition: form.edition } });
        return json(req, data);
      }
      case "check_ircc_form": {
        // Fill the form in memory (nothing is saved) and list the answers IRCC's form requires that are still blank
        if (!(await canUpload())) return json(req, { error: "You don't have permission to save client documents." }, 403);
        const { data: dr } = await admin.from("ircc_form_drafts").select("*").eq("id", String(body.draft_id ?? "")).maybeSingle();
        if (!dr) return json(req, { error: "This form was not found." }, 404);
        const mod = FILLABLE[dr.code]; if (!mod) return json(req, { error: "This form can't be filled automatically yet." }, 400);
        const { v, error: bad } = reviewed(mod, body, dr); if (bad) return json(req, { error: bad }, 400);
        const { bytes } = await officialPdf(admin, dr.code);
        const tpl = await readTemplate(bytes);
        let res: any = { required: 0, missing: [] };
        await fillXfa(bytes, (doc: any) => { mod.fill(doc, v); res = missingRequired(tpl, doc, { DOMParser, XMLSerializer }); }, { DOMParser, XMLSerializer });
        return json(req, { required: res.required, missing: res.missing.slice(0, 200) });
      }
      case "fill_ircc_form": {
        if (!(await canUpload())) return json(req, { error: "You don't have permission to save client documents." }, 403);
        const { data: dr } = await admin.from("ircc_form_drafts").select("*").eq("id", String(body.draft_id ?? "")).maybeSingle();
        if (!dr) return json(req, { error: "This form was not found." }, 404);
        if (dr.status === "approved") return json(req, { error: "This form is already approved and saved." }, 400);
        const mod = FILLABLE[dr.code]; if (!mod) return json(req, { error: "This form can't be filled automatically yet." }, 400);
        const { v, error: bad } = reviewed(mod, body, dr); if (bad) return json(req, { error: bad }, 400);
        const { form, bytes } = await officialPdf(admin, dr.code);
        const filled = await fillXfa(bytes, (doc: any) => mod.fill(doc, v), { DOMParser, XMLSerializer });
        const name = mod.fileName(v);
        const f = await clientFolder(admin, dr.contact_id, "forms");
        const sess = await uploadSessionReplace(f.user, f.folderId, name);
        const up = await fetch(sess.uploadUrl, { method: "PUT", headers: { "Content-Length": String(filled.length), "Content-Range": `bytes 0-${filled.length - 1}/${filled.length}` }, body: filled });
        const item = await up.json().catch(() => null);
        if (!up.ok || !item?.id) return json(req, { error: "OneDrive didn't accept the file. Try again." }, 502);
        const code = dr.code.replace(/^(IMM|CIT)(\d)/, "$1 $2");
        const docRow = { contact_id: dr.contact_id, case_id: dr.case_id, category: "forms", doc_type: `IRCC form ${code}${form.edition ? ` (${form.edition})` : ""}`, name: item.name,
          drive_item_id: item.id, web_url: item.webUrl, size: item.size, mime: "application/pdf", uploaded_by: caller.id };
        const { data: old } = await admin.from("client_documents").select("id").eq("drive_item_id", item.id).maybeSingle();
        const { data: doc, error } = old ? await admin.from("client_documents").update(docRow).eq("id", old.id).select().single() : await admin.from("client_documents").insert(docRow).select().single();
        if (error) throw error;
        await admin.from("ircc_form_drafts").update({ status: "approved", values: v, document_id: doc.id, file_name: item.name, edition: form.edition, approved_by: caller.id, approved_at: new Date().toISOString() }).eq("id", dr.id);
        if (dr.task_id) await admin.from("tasks").update({ done: true, done_at: new Date().toISOString() }).eq("id", dr.task_id);
        // Remember the representative's address parts for the next form (IMM 5476 only)
        if (dr.code === "IMM5476") {
          const rep: Record<string, string> = {};
          for (const k of ["unit", "street_no", "street", "city", "province", "postal", "country", "phone_cc", "fax", "fax_cc"]) if (v[`r_${k}`]) rep[k] = v[`r_${k}`];
          await admin.from("org_settings").update({ ircc_rep: rep }).eq("id", 1);
        }
        await admin.from("audit_log").insert({ actor_id: caller.id, action: "ircc_form_filled", entity: "contact", entity_id: dr.contact_id, details: { code: dr.code, edition: form.edition, file: item.name } });
        return json(req, { document: doc, web_url: item.webUrl, name: item.name, edition: form.edition });
      }
      case "register": {
        if (!(await canUpload())) return json(req, { error: "You don't have permission to upload client documents." }, 403);
        const contactId = String(body.contact_id ?? ""), category = String(body.category ?? "documents");
        const l = await links(contactId);
        if (!SUBFOLDER[category]) return json(req, { error: "Choose a document type." }, 400);
        const f = await target(contactId, category);
        const item = await getItem(f.user, String(body.item_id ?? ""));
        if (!item || item.parentReference?.id !== f.folderId) return json(req, { error: "The uploaded file wasn't found in the client's folder." }, 400);
        const { data, error } = await admin.from("client_documents").insert({
          contact_id: contactId, ...l, category, folder_id: body.folder_id ?? null, doc_type: String(body.doc_type ?? "").trim().slice(0, 120) || null, name: item.name, drive_item_id: item.id, web_url: item.webUrl,
          size: item.size, mime: item.file?.mimeType ?? null, uploaded_by: caller.id,
        }).select().single();
        if (error) throw error;
        return json(req, data);
      }
      case "open": {
        if (!(await can("documents.view"))) return json(req, { error: "You don't have access to client documents. Ask the owner." }, 403);
        const { data: d } = await admin.from("client_documents").select("drive_item_id, name, contact_id").eq("id", body.id).maybeSingle();
        if (!d) return json(req, { error: "Document not found." }, 404);
        const { user } = await driveConfig(admin);
        const item = await getItem(user, d.drive_item_id);
        if (!item) return json(req, { error: "This file is no longer in OneDrive (it may have been moved or deleted there)." }, 404);
        await admin.from("audit_log").insert({ actor_id: caller.id, action: "document_opened", entity: "contact", entity_id: d.contact_id, details: { name: d.name } });
        return json(req, { url: item["@microsoft.graph.downloadUrl"], web_url: item.webUrl, name: item.name, mime: item.file?.mimeType });
      }
      case "update": {
        if (!(await can("documents.upload"))) return json(req, { error: "You don't have permission to change client documents." }, 403);
        const { data: d } = await admin.from("client_documents").select("*").eq("id", body.id).maybeSingle();
        if (!d) return json(req, { error: "Document not found." }, 404);
        const category = String(body.category ?? d.category);
        if (!SUBFOLDER[category]) return json(req, { error: "Choose a document type." }, 400);
        const docType = String(body.doc_type ?? d.doc_type ?? "").trim().slice(0, 120) || null;
        const wanted = body.name != null ? cleanName(stem(cleanName(String(body.name))) || stem(d.name)) + ext(d.name) : d.name;
        if (BLOCKED.test(wanted)) return json(req, { error: "This type of file can't be stored." }, 400);
        const change: { name?: string; folderId?: string } = {};
        if (wanted !== d.name) change.name = wanted;
        // In a folder staff made, a document stays there whatever its type
        const moves = category !== d.category && !d.folder_id;
        if (moves) change.folderId = (await clientFolder(admin, d.contact_id, category)).folderId;
        let item: any = null;
        if (change.name || change.folderId) item = await updateItem((await driveConfig(admin)).user, d.drive_item_id, change);
        const { data, error } = await admin.from("client_documents").update({ category, doc_type: docType, ...(item ? { name: item.name, web_url: item.webUrl } : {}) }).eq("id", d.id).select().single();
        if (error) throw error;
        await admin.from("audit_log").insert({ actor_id: caller.id, action: "document_updated", entity: "contact", entity_id: d.contact_id,
          details: { name: data.name, ...(d.name !== data.name ? { old_name: d.name } : {}), ...(d.doc_type !== docType ? { old_type: d.doc_type, type: docType } : {}), ...(moves ? { moved_to: SUBFOLDER[category] } : {}) } });
        return json(req, data);
      }
      case "replace_session": {
        if (!(await can("documents.upload"))) return json(req, { error: "You don't have permission to change client documents." }, 403);
        const { data: d } = await admin.from("client_documents").select("drive_item_id").eq("id", body.id).maybeSingle();
        if (!d) return json(req, { error: "Document not found." }, 404);
        const name = cleanName(String(body.file_name ?? "")), size = Number(body.size ?? 0);
        if (!name || BLOCKED.test(name)) return json(req, { error: "This type of file can't be uploaded." }, 400);
        if (!(size > 0) || size > MAX) return json(req, { error: "Files must be between 1 byte and 250 MB." }, 400);
        const s = await replaceSession((await driveConfig(admin)).user, d.drive_item_id);
        return json(req, { upload_url: s.uploadUrl });
      }
      case "replace_done": {
        if (!(await can("documents.upload"))) return json(req, { error: "You don't have permission to change client documents." }, 403);
        const { data: d } = await admin.from("client_documents").select("*").eq("id", body.id).maybeSingle();
        if (!d) return json(req, { error: "Document not found." }, 404);
        const { user } = await driveConfig(admin);
        let item = await getItem(user, d.drive_item_id);
        if (!item) return json(req, { error: "This file is no longer in OneDrive." }, 404);
        // A PDF replaced by a JPG (for example) keeps its name but gets the new file's extension.
        const newExt = ext(cleanName(String(body.file_name ?? "")));
        if (newExt && newExt.toLowerCase() !== ext(item.name).toLowerCase()) item = await updateItem(user, item.id, { name: stem(item.name) + newExt });
        const { data, error } = await admin.from("client_documents").update({ name: item.name, web_url: item.webUrl, size: item.size, mime: item.file?.mimeType ?? null }).eq("id", d.id).select().single();
        if (error) throw error;
        await admin.from("audit_log").insert({ actor_id: caller.id, action: "document_replaced", entity: "contact", entity_id: d.contact_id, details: { name: item.name, uploaded: body.file_name ?? null } });
        return json(req, data);
      }
      case "delete": {
        if (!(await can("documents.delete"))) return json(req, { error: "You don't have permission to delete client documents." }, 403);
        const { data: d } = await admin.from("client_documents").select("id, drive_item_id, name, contact_id").eq("id", body.id).maybeSingle();
        if (!d) return json(req, { error: "Document not found." }, 404);
        const { user } = await driveConfig(admin);
        await deleteItem(user, d.drive_item_id);
        await admin.from("client_documents").delete().eq("id", d.id);
        await admin.from("audit_log").insert({ actor_id: caller.id, action: "document_deleted", entity: "contact", entity_id: d.contact_id, details: { name: d.name } });
        return json(req, { ok: true });
      }
      case "save_agreement": {
        if (!(await can("agreements.manage"))) return json(req, { error: "Not allowed" }, 403);
        const doc = await saveAgreementToDrive(admin, String(body.agreement_id ?? ""), caller.id);
        return json(req, doc ?? { error: "Only signed agreements are saved." }, doc ? 200 : 400);
      }
    }
    return json(req, { error: "Unknown action" }, 400);
  } catch (e) {
    console.error("files", body.action, e);
    return json(req, { error: (e as Error).message }, 400);
  }
});
