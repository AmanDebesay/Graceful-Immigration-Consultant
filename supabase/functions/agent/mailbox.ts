// Step 6 and email helpers: client folders in Outlook, saving attachments to the client's file, and noticing replies already sent.
import { graph } from "../_shared/m365.ts";
import { cleanName, clientFolder, putFile } from "../_shared/drive.ts";
import { d10 } from "./shared.ts";

const enc = encodeURIComponent, ROOT = "Clients";

async function folder(box: string, parent: string | null, name: string): Promise<string> {
  const at = `/users/${enc(box)}/mailFolders${parent ? `/${enc(parent)}/childFolders` : ""}`;
  const find = async () => (await graph(`${at}?$filter=${enc(`displayName eq '${name.replace(/'/g, "''")}'`)}&$select=id,displayName&$top=5`))?.value?.[0]?.id as string | undefined;
  const have = await find(); if (have) return have;
  try { return (await graph(at, { method: "POST", body: JSON.stringify({ displayName: name }) })).id; }
  catch (e) { const again = await find(); if (again) return again; throw e; }   // made at the same moment by another run
}

/** Moves one email to Clients / <name> (file number) in the same mailbox. The email gets a new id when it moves: every list that knows it is updated. */
export async function moveToClient(admin: any, m: any, contactId: string) {
  const { data: c } = await admin.from("contacts").select("full_name, file_no").eq("id", contactId).maybeSingle();
  if (!c) throw new Error("Client not found.");
  const name = `${cleanName(c.full_name)} (${c.file_no})`;
  const id = await folder(m.mailbox, await folder(m.mailbox, null, ROOT), name);
  const moved = await graph(`/users/${enc(m.mailbox)}/messages/${enc(m.message_id)}/move`, { method: "POST", body: JSON.stringify({ destinationId: id }) });
  if (!moved?.id) throw new Error("Outlook did not confirm the move.");
  await Promise.all([
    admin.from("agent_mail").update({ message_id: moved.id, web_link: moved.webLink ?? m.web_link, moved_to: `${ROOT} / ${name}` }).eq("id", m.id),
    admin.from("ircc_mail").update({ message_id: moved.id }).eq("message_id", m.message_id),
    admin.from("etransfers").update({ message_id: moved.id }).eq("message_id", m.message_id)]);
  return `${ROOT} / ${name}`;
}

const MAX = 25 * 1024 * 1024;
/** The real attachments of an email (not logos inside the text). */
export async function attachmentsOf(m: any): Promise<{ name: string; size: number }[]> {
  const r = await graph(`/users/${enc(m.mailbox)}/messages/${enc(m.message_id)}/attachments?$select=id,name,size,contentType,isInline&$top=50`);
  return ((r?.value ?? []) as any[]).filter((a) => !a.isInline && a["@odata.type"] !== "#microsoft.graph.itemAttachment" && a["@odata.type"] !== "#microsoft.graph.referenceAttachment" && a.size <= MAX && !/^image\d+\.(png|jpe?g|gif)$/i.test(a.name ?? ""))
    .map((a) => ({ name: String(a.name ?? "file"), size: Number(a.size) }));
}

/** Saves the chosen attachments in the client's "02 Client documents" folder in OneDrive and lists them on the file. */
export async function saveAttachments(admin: any, m: any, contactId: string, caseId: string | null, files: { name: string; size: number }[], skip: string[], by: string) {
  const want = files.filter((f) => !skip.includes(f.name));
  if (!want.length) throw new Error("No file is ticked.");
  const list = ((await graph(`/users/${enc(m.mailbox)}/messages/${enc(m.message_id)}/attachments?$select=id,name,size&$top=50`))?.value ?? []) as any[];
  const f = await clientFolder(admin, contactId, "documents");
  const { data: docs } = await admin.from("client_documents").select("name").eq("contact_id", contactId);
  const names = new Set(((docs ?? []) as any[]).map((d) => String(d.name).toLowerCase())), saved: string[] = [];
  for (const w of want) {
    const at = list.find((a) => a.name === w.name && a.size === w.size) ?? list.find((a) => a.name === w.name);
    if (!at) throw new Error(`"${w.name}" is no longer in the email.${saved.length ? ` Saved so far: ${saved.join(", ")}.` : ""}`);
    const a = await graph(`/users/${enc(m.mailbox)}/messages/${enc(m.message_id)}/attachments/${enc(at.id)}`);
    if (!a?.contentBytes) throw new Error(`"${w.name}" could not be read from the email.${saved.length ? ` Saved so far: ${saved.join(", ")}.` : ""}`);
    const clean = cleanName(`${d10(m.received_at)} ${w.name}`), ext = clean.match(/\.[A-Za-z0-9]{1,6}$/)?.[0] ?? "", stem = clean.slice(0, clean.length - ext.length);
    let name = clean; for (let i = 2; names.has(name.toLowerCase()); i++) name = `${stem} (${i})${ext}`;   // never replaces a file already there
    const item = await putFile(f.user, f.folderId, name, Uint8Array.from(atob(a.contentBytes), (ch) => ch.charCodeAt(0)), a.contentType || "application/octet-stream");
    if (!item?.id) throw new Error(`"${w.name}" could not be saved.`);
    const { error } = await admin.from("client_documents").insert({ contact_id: contactId, case_id: caseId, category: "documents", doc_type: "Email attachment", name: item.name,
      drive_item_id: item.id, web_url: item.webUrl, size: item.size, mime: a.contentType || null, uploaded_by: by });
    if (error) throw new Error(error.message);
    names.add(name.toLowerCase()); saved.push(item.name);
  }
  return saved;
}

/** Marks emails that were already answered from Outlook, so the agent never suggests a second reply. */
export async function markAnswered(admin: any, only?: string) {
  let q = admin.from("agent_mail").select("id, mailbox, conversation_id, received_at").is("answered_at", null).neq("status", "skipped").not("conversation_id", "is", null)
    .gte("received_at", new Date(Date.now() - 10 * 86400_000).toISOString()).order("received_at", { ascending: false }).limit(40);
  if (only) q = q.eq("id", only);
  const { data } = await q;
  await Promise.all(((data ?? []) as any[]).map(async (m) => {
    try {
      const r = await graph(`/users/${enc(m.mailbox)}/mailFolders/sentitems/messages?$filter=${enc(`conversationId eq '${String(m.conversation_id).replace(/'/g, "''")}'`)}&$select=id,sentDateTime&$top=20`);
      const at = ((r?.value ?? []) as any[]).map((x) => x.sentDateTime).filter((x) => Date.parse(x) > Date.parse(m.received_at)).sort()[0];
      if (at) await admin.from("agent_mail").update({ answered_at: at }).eq("id", m.id);
    } catch (e) { console.error("markAnswered", String((e as Error).message ?? e).slice(0, 200)); }
  }));
}
