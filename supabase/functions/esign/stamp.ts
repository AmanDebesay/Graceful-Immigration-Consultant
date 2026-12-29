// Writes the signatures and boxes onto the PDF pages (nothing else is added: these are often IRCC forms), and makes the
// certificate of completion as a separate PDF that stays in the dashboard as the record.
// Kept apart from the server code (the pdf-lib library is passed in) so it can be tested in a browser.
type Lib = { PDFDocument: any; StandardFonts: any; rgb: any };
type PDFFont = any; type PDFPage = any;
type Data = { env: Record<string, any>; signers: Record<string, any>[]; fields: Record<string, any>[]; events: Record<string, any>[]; from: string; when: (d?: string | null) => string };

export async function stampPdf(lib: Lib, bytes: Uint8Array, d: Data): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = lib;
  const { env, signers, fields, events, from, when } = d;
  let pdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
  try { pdf.getForm().flatten(); } catch { /* no form */ }
  // A PDF that was updated after it was made can hold objects with a generation number other than 0 (e.g. files with
  // "Content Credentials"). pdf-lib then writes an index that is one place off, and Adobe's reader refuses the file:
  // copy the pages into a clean document first.
  if (pdf.context.enumerateIndirectObjects().some(([ref]: any) => ref.generationNumber !== 0)) {
    const clean = await PDFDocument.create();
    for (const p of await clean.copyPages(pdf, pdf.getPageIndices())) clean.addPage(p);
    const title = pdf.getTitle(); if (title) clean.setTitle(title);
    pdf = clean;
  }
  const helv = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold), ital = await pdf.embedFont(StandardFonts.TimesRomanItalic);
  const navy = rgb(0.04, 0.16, 0.36), ink = rgb(0.1, 0.12, 0.17), grey = rgb(0.4, 0.44, 0.5);
  const pages: PDFPage[] = pdf.getPages();
  const pngs = new Map<string, any>();
  const png = async (data: string) => { if (!pngs.has(data)) pngs.set(data, await pdf.embedPng(data)); return pngs.get(data); };
  const fit = (font: PDFFont, text: string, w: number, max: number) => { let size = max; while (size > 5 && font.widthOfTextAtSize(text, size) > w) size -= 0.5; return size; };
  for (const f of fields) {
    const page = pages[f.page - 1]; if (!page || !f.value) continue;
    const s = signers.find((x) => x.id === f.signer_id); if (!s) continue;
    const box = page.getCropBox();
    const w = +f.w * box.width, h = +f.h * box.height, x = box.x + +f.x * box.width, y = box.y + box.height - +f.y * box.height - h;
    if (f.kind === "signature" || f.kind === "initials") {
      const v = f.kind === "signature" ? s.signature : s.initials;
      if (!v) continue;
      if (String(v).startsWith("data:image/png")) {
        const img = await png(v); const r = Math.min(w / img.width, h / img.height);
        page.drawImage(img, { x, y: y + (h - img.height * r) / 2, width: img.width * r, height: img.height * r });
      } else {
        const t = safe(v); const size = fit(ital, t, w, Math.min(h * 0.8, 26));
        page.drawText(t, { x, y: y + (h - size) / 2 + size * 0.2, size, font: ital, color: navy });
      }
    } else if (f.kind === "checkbox") {
      if (f.value === "true") { const size = Math.min(w, h) * 0.9; page.drawText("X", { x: x + (w - bold.widthOfTextAtSize("X", size)) / 2, y: y + (h - size) / 2 + size * 0.15, size, font: bold, color: ink }); }
    } else {
      const t = safe(f.value); const size = fit(helv, t, w, Math.min(h * 0.75, 11));
      page.drawText(t, { x: x + 1, y: y + (h - size) / 2 + size * 0.2, size, font: helv, color: ink });
    }
  }
  return await pdf.save();
}

export async function certificatePdf(lib: Lib, d: Data & { pages: number; finalSha?: string }): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = lib;
  const { env, signers, events, from, when } = d;
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Certificate of completion - ${env.title}`);
  const helv = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold), ital = await pdf.embedFont(StandardFonts.TimesRomanItalic);
  const navy = rgb(0.04, 0.16, 0.36), ink = rgb(0.1, 0.12, 0.17), grey = rgb(0.4, 0.44, 0.5);
  const pngs = new Map<string, any>();
  const png = async (data: string) => { if (!pngs.has(data)) pngs.set(data, await pdf.embedPng(data)); return pngs.get(data); };
  let page: PDFPage = pdf.addPage([612, 792]); let yy = 740;
  const need = (hh: number) => { if (yy - hh < 50) { page = pdf.addPage([612, 792]); yy = 740; } };
  const line = (text: string, o: { size?: number; font?: PDFFont; color?: any; x?: number } = {}) => {
    const size = o.size ?? 9.5, font = o.font ?? helv, x = o.x ?? 50, maxW = 562 - x;
    for (const part of wrap(safe(text), font, size, maxW)) { need(size + 4); page.drawText(part, { x, y: yy, size, font, color: o.color ?? ink }); yy -= size + 4; }
  };
  const kv = (k: string, v: string) => { need(14); page.drawText(safe(k), { x: 50, y: yy, size: 9, font: bold, color: grey }); const parts = wrap(safe(v), helv, 9.5, 390); parts.forEach((p, i) => { if (i) need(13); page.drawText(p, { x: 172, y: yy, size: 9.5, font: helv, color: ink }); yy -= 13.5; }); };
  page.drawRectangle({ x: 0, y: 762, width: 612, height: 30, color: navy });
  page.drawText("GRACEFUL IMMIGRATION CONSULTANT INC.", { x: 50, y: 773, size: 9, font: bold, color: rgb(0.84, 0.64, 0.23) });
  line("Certificate of completion", { size: 20, font: bold, color: navy }); yy -= 6;
  line("This record is kept by Graceful Immigration Consultant Inc. It is not part of the signed document. It shows who signed, when, and how each person's identity was checked.", { color: grey }); yy -= 8;
  kv("Document", env.title); kv("Document ID", env.id); kv("Original file", env.original_name || "document.pdf");
  kv("Pages", String(d.pages)); kv("Sent by", `${from}, Graceful Immigration Consultant Inc.`);
  kv("Sent", when(env.sent_at)); kv("Completed", when(new Date().toISOString()));
  kv("Original fingerprint", `SHA-256 ${env.original_sha256 || "not recorded"}`); if (d.finalSha) kv("Signed fingerprint", `SHA-256 ${d.finalSha}`);
  kv("Signing order", env.in_order ? "In order, one step after another" : "Any order");
  yy -= 10; line("Signers", { size: 13, font: bold, color: navy }); yy -= 2;
  for (const s of signers) {
    need(120);
    page.drawLine({ start: { x: 50, y: yy + 6 }, end: { x: 562, y: yy + 6 }, thickness: 0.5, color: rgb(0.85, 0.82, 0.75) }); yy -= 8;
    kv("Name", `${s.signed_name || s.name}${s.role_label ? ` (${s.role_label})` : ""}`); kv("Email", s.email);
    kv("Identity check", s.verified_at ? `6-digit code sent to the email above, confirmed ${when(s.verified_at)}` : "Email code");
    kv("Signed", when(s.signed_at)); kv("IP address", s.ip || ""); kv("Device", s.user_agent || "");
    kv("Agreed", "To sign electronically; an electronic signature is legally binding, the same as a handwritten one");
    if (s.signature && String(s.signature).startsWith("data:image/png")) {
      const img = await png(s.signature); const r = Math.min(160 / img.width, 40 / img.height); need(52); yy -= 4;
      page.drawImage(img, { x: 172, y: yy - img.height * r + 8, width: img.width * r, height: img.height * r }); yy -= img.height * r + 6;
    } else if (s.signature) { yy -= 8; line(String(s.signature), { size: 16, font: ital, color: navy, x: 172 }); }
  }
  yy -= 10; line("Audit trail", { size: 13, font: bold, color: navy }); yy -= 2;
  const LABEL: Record<string, string> = { sent: "Sent for signature", emailed: "Signing link emailed", reminded: "Reminder emailed", opened: "Link opened", code_sent: "Email code sent",
    code_verified: "Email code confirmed", code_wrong: "Wrong code entered", signed: "Signed", declined: "Declined", extended: "Expiry extended", completed: "Completed" };
  for (const v of events ?? []) {
    const who = signers.find((s) => s.id === v.signer_id)?.name ?? "";
    line(`${when(v.created_at)}   ${LABEL[v.kind] ?? v.kind}${who ? ` · ${who}` : ""}${v.ip ? ` · IP ${v.ip}` : ""}`, { size: 8.5 });
  }
  yy -= 8; line("The signed fingerprint above identifies the exact signed file: if the file is changed in any way, its fingerprint no longer matches.", { size: 8.5, color: grey });

  return await pdf.save();
}

// Standard PDF fonts only know Western European letters: keep accents' base letters and replace the rest.
function safe(s: unknown) {
  return String(s ?? "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/→/g, "->")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, (c) => c.normalize("NFKD").replace(/[^\x20-\x7E]/g, "") || "?");
}
function wrap(text: string, font: PDFFont, size: number, maxW: number) {
  const out: string[] = []; let cur = "";
  for (const word of text.split(/\s+/)) {
    let w = word;
    while (font.widthOfTextAtSize(w, size) > maxW) { let i = w.length; while (i > 1 && font.widthOfTextAtSize(w.slice(0, i), size) > maxW) i--; if (cur) { out.push(cur); cur = ""; } out.push(w.slice(0, i)); w = w.slice(i); }
    const t = cur ? `${cur} ${w}` : w;
    if (font.widthOfTextAtSize(t, size) > maxW) { out.push(cur); cur = w; } else cur = t;
  }
  if (cur) out.push(cur);
  return out.length ? out : [""];
}
