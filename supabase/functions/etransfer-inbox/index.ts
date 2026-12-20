// Finds Interac e-Transfer auto-deposit emails in the firm's mailboxes and lists each e-Transfer in `etransfers`:
// who sent it, how much, the reference and message, and which account it went into. The bank names the account in the
// email ("Account ending in 1234"), matched against the last 4 digits in Business settings; only when it doesn't is the
// account taken from the address the money was sent to (payments@ = operating, clientfunds@ = client trust). The mailbox
// the notice arrived in says nothing: notices for both accounts may be delivered to the same mailbox. It suggests the client (invoice number in the message, or the sender's name) and
// marks it done by itself when a receipt for the same amount already exists. Nothing is posted to the books here.
// Called every 15 minutes by cron (x-alert-secret) and by finance staff from Client Receipts ("Check now").
import { adminClient, callerProfile, corsHeaders, hasPerm, isCompanyEmail, json, notifyStaff } from "../_shared/common.ts";
import { graph, graphConfigured } from "../_shared/m365.ts";

const htmlToText = (h: string) => h.replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<script[\s\S]*?<\/script>/gi, "")
  .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|tr|li|h\d|td)>/gi, "\n").replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&#36;/g, "$")
  .replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
const isInterac = (from: string) => /@([a-z0-9-]+\.)*interac\.ca$/i.test(from);
const clean = (s?: string | null) => (s ?? "").replace(/\s+/g, " ").trim();

/** Reads amount, sender, reference and message from an Interac notification (English or French). */
export function parseInterac(subject: string, text: string) {
  const all = `${subject}\n${text}`;
  let amount: number | null = null;
  const en = all.match(/\$\s?([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{2})?|[0-9]+(?:\.[0-9]{2})?)\s*(?:\(?CAD\)?)?/);
  const fr = all.match(/([0-9]{1,3}(?:[   ][0-9]{3})*,[0-9]{2})\s?\$/);
  if (en) amount = Number(en[1].replace(/,/g, ""));
  else if (fr) amount = Number(fr[1].replace(/[   ]/g, "").replace(",", "."));
  let sender = "";
  const s1 = all.match(/received\s+\$?\s?[0-9][0-9,.\s]*\s*(?:\(?CAD\)?\s*)?from\s+([^\n]{2,80}?)(?=\s+and\b|[.,]?[ \t]*$)/im)
    || all.match(/re[çc]u\s+[0-9][0-9\s.,]*\s*\$\s*(?:\(?CAD\)?\s*)?de\s+([^\n]{2,80}?)(?=\s+et\b|[.,]?[ \t]*$)/im)
    || all.match(/(?:^|[\n,:])\s*([^\n,:$]{2,80}?)\s+(?:has\s+)?sent\s+you/i)
    || all.match(/(?:^|[\n,:])\s*([^\n,:$]{2,80}?)\s+vous\s+a\s+envoy/i);
  if (s1) sender = clean(s1[1]).replace(/^(INTERAC e-Transfer|Interac e-Transfer|Virement INTERAC)\s*[:-]?\s*/i, "");
  const ref = all.match(/(?:Reference\s*(?:Number|No\.?|#)?|Num[ée]ro\s+de\s+r[ée]f[ée]rence)\s*:?\s*([A-Za-z0-9]{6,})/i);
  const msg = all.match(/(?:\bMessage|\bMemo)\s*:\s*([^\n]{1,300})/i);
  const last4 = all.match(/(?:account|compte)\b[^\n\d]{0,40}?(?:ending (?:in|with)|se terminant par|finissant par)\s*[*xX•.\s]*(\d{3,4})\b/i);
  return { amount: amount && amount > 0 ? amount : null, sender: sender.slice(0, 120) || null, reference: ref?.[1] ?? null, message: msg ? clean(msg[1]).slice(0, 300) : null,
    last4: last4?.[1] ?? null };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);
  const admin = adminClient();
  const secret = Deno.env.get("IRCC_ALERT_SECRET");
  const byCron = !!secret && req.headers.get("x-alert-secret") === secret;
  if (!byCron) {
    const caller = await callerProfile(req, admin);
    if (!caller || !(await hasPerm(admin, caller.role, "finance.manage"))) return json(req, { error: "Not allowed" }, 403);
  }
  if (!graphConfigured()) return json(req, { error: "Microsoft 365 isn't connected yet." }, 503);

  const { data: integ } = await admin.from("integration_settings").select("etransfer_mailboxes").eq("id", 1).single();
  const { data: org } = await admin.from("org_settings").select("pay_email, trust_email, business_name, operating_last4, trust_last4").eq("id", 1).single();
  const sameDigits = (a?: string | null, b?: string | null) => !!a && !!b && (a.endsWith(b) || b.endsWith(a));
  const opAddr = (org?.pay_email || "payments@gracefulimmigration.ca").toLowerCase();
  const trAddr = (org?.trust_email || "clientfunds@gracefulimmigration.ca").toLowerCase();
  const boxes: string[] = [...new Set(((integ?.etransfer_mailboxes ?? [opAddr, trAddr]) as string[]).map((b) => b.toLowerCase()).filter(isCompanyEmail))];
  // e-Transfers from the business itself (moving money between your own accounts) are not client payments.
  const norm = (x?: string | null) => (x ?? "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").replace(/(INC|LTD|CORP|CORPORATION|LIMITED)/g, "").replace(/s+/g, " ").trim();
  const own = norm(org?.business_name || "Graceful Immigration Consultant Inc.");
  const isOwn = (name?: string | null) => { const n = norm(name); return !!n && n.length >= 6 && (own.startsWith(n) || n.startsWith(own)); };
  const since = Date.now() - 60 * 86400_000;   // look back 60 days
  const errors: Record<string, string> = {};
  let added = 0, matched = 0, read = 0;
  // Interac emails that were read but not listed, with the reason, so a missed payment is never silent.
  const skipped: { received: string; subject: string; reason: string; mailbox: string }[] = [];
  const skip = (m: any, box: string, reason: string) => skipped.push({ received: String(m.receivedDateTime ?? ""), subject: String(m.subject ?? "").slice(0, 120), reason, mailbox: box });
  const fresh: { sender: string | null; amount: number; account: string | null }[] = [];

  for (const box of boxes) {
    let list: any[] = [];
    try {
      const sel = "$select=id,subject,from,toRecipients,receivedDateTime,body";
      const data = await graph(`/users/${encodeURIComponent(box)}/messages?$search=${encodeURIComponent('"interac"')}&$top=50&${sel}`);
      list = (data?.value ?? []) as any[];
    } catch (e) {
      const m = String((e as Error).message ?? e);
      // A missing mailbox (e.g. payments@ is only an alias) is normal: its emails arrive in another mailbox on the list.
      errors[box] = /invalid|not found|MailboxNotEnabled|ResourceNotFound/i.test(m) ? "not a mailbox (an alias is fine)" : m.slice(0, 200);
      continue;
    }
    list = list.filter((m) => isInterac(m.from?.emailAddress?.address ?? "") && Date.parse(m.receivedDateTime) >= since);
    if (!list.length) continue;
    const { data: seen } = await admin.from("etransfers").select("message_id").in("message_id", list.map((m) => m.id));
    const done = new Set((seen ?? []).map((s) => s.message_id));
    for (const m of list) {
      if (done.has(m.id)) continue;
      read++;
      const subject = String(m.subject ?? "");
      const raw = String(m.body?.content ?? "");
      const text = m.body?.contentType === "html" ? htmlToText(raw) : raw;
      // Only money received (not "you sent", "request", "cancelled" or "declined" notices).
      // Money YOU sent (a refund or payment out): "X has accepted your transfer", "Your transfer to X was deposited".
      // Refunds are recorded on the invoice (Refund), so these notices are not money received.
      if (/accepted your (?:money |interac )?(?:e-)?transfer|your (?:money |interac )?(?:e-)?transfer (?:to|of|was|has)|transfer you sent|a accept[ée] (?:votre|ton) virement|votre virement (?:à|a|de)\b/i.test(subject)) { skip(m, box, "Money you sent (a refund or payment out): record it with Refund on the invoice, not as a receipt"); continue; }
      if (/(you sent|request|cancel|declin|expired|reminder|demande|annul)/i.test(subject) && !/received|sent you|deposited|d[ée]pos[ée]|re[çc]u/i.test(subject)) { skip(m, box, "Not money received (sent, request, cancelled or reminder notice)"); continue; }
      const p = parseInterac(subject, text);
      if (!p.amount) { skip(m, box, "No dollar amount found in the email"); continue; }
      const to = ((m.toRecipients ?? []) as any[]).map((r) => String(r.emailAddress?.address ?? "").toLowerCase());
      const lower = `${text}`.toLowerCase();
      // The address the money was sent to: named in the email body ("deposited … at clientfunds@…"), else the recipient.
      const sentTo = lower.includes(trAddr) ? trAddr : lower.includes(opAddr) ? opAddr : to.includes(trAddr) ? trAddr : to.includes(opAddr) ? opAddr
        : box === trAddr ? trAddr : box === opAddr ? opAddr : (to[0] ?? null);
      const byDigits = sameDigits(p.last4, org?.trust_last4) ? "trust" : sameDigits(p.last4, org?.operating_last4) ? "operating" : null;
      const account = byDigits ?? (sentTo === trAddr ? "trust" : sentTo === opAddr ? "operating" : null);
      if (p.reference) {
        const { data: dup } = await admin.from("etransfers").select("id").eq("reference", p.reference).maybeSingle();
        if (dup) { skip(m, box, `Already listed (same reference ${p.reference}, from another mailbox)`); continue; }
      }

      // Suggest the client: an invoice number in the message, else the sender's name.
      let contact_id: string | null = null, invoice_id: string | null = null;
      const invNo = `${p.message ?? ""} ${subject}`.match(/INV[-\s#]?\s?(\d{1,7})/i);
      if (invNo) {
        const { data: inv } = await admin.from("invoices").select("id, contact_id").eq("number", `INV-${invNo[1]}`).maybeSingle();
        if (inv) { invoice_id = inv.id; contact_id = inv.contact_id; }
      }
      if (!contact_id && p.sender) {
        const { data: cs } = await admin.from("contacts").select("id").ilike("full_name", p.sender.replace(/[%_]/g, "")).limit(2);
        if (cs?.length === 1) contact_id = cs[0].id;
      }

      // Already recorded by hand? Same amount, e-Transfer, within 4 days (and the same client when known).
      const day = m.receivedDateTime.slice(0, 10);
      const lo = new Date(Date.parse(day) - 4 * 86400_000).toISOString().slice(0, 10), hi = new Date(Date.parse(day) + 4 * 86400_000).toISOString().slice(0, 10);
      let payment_id: string | null = null, trust_id: string | null = null;
      const { data: used } = await admin.from("etransfers").select("payment_id, trust_id").or("payment_id.not.is.null,trust_id.not.is.null");
      const usedP = new Set((used ?? []).map((u) => u.payment_id).filter(Boolean)), usedT = new Set((used ?? []).map((u) => u.trust_id).filter(Boolean));
      if (account !== "trust") {
        let q = admin.from("payments").select("id, contact_id").eq("amount", p.amount).eq("method", "etransfer").eq("voided", false).gte("payment_date", lo).lte("payment_date", hi);
        if (contact_id) q = q.eq("contact_id", contact_id);
        const { data: ps } = await q.limit(5);
        payment_id = (ps ?? []).find((x) => !usedP.has(x.id))?.id ?? null;
      }
      if (!payment_id && account !== "operating") {
        let q = admin.from("trust_transactions").select("id, contact_id").eq("type", "deposit").eq("amount", p.amount).gte("txn_date", lo).lte("txn_date", hi);
        if (contact_id) q = q.eq("contact_id", contact_id);
        const { data: ts } = await q.limit(5);
        trust_id = (ts ?? []).find((x) => !usedT.has(x.id))?.id ?? null;
      }
      const self = isOwn(p.sender);
      const auto = !!(payment_id || trust_id);
      const { error } = await admin.from("etransfers").insert({
        message_id: m.id, mailbox: box, sent_to: sentTo, account, account_last4: p.last4, sender_name: p.sender, amount: p.amount, received_at: m.receivedDateTime,
        reference: p.reference, message: p.message, subject: subject.slice(0, 300), contact_id, invoice_id,
        status: auto ? "receipted" : self ? "ignored" : "new", payment_id, trust_id,
        note: auto ? "Matched to a receipt already recorded." : self ? "From your own business (a transfer between your accounts)." : null,
      });
      if (error) { if (!/duplicate/i.test(error.message)) errors[box] = error.message.slice(0, 200); continue; }
      if (auto) matched++; else if (!self) { added++; fresh.push({ sender: p.sender, amount: p.amount, account }); }
    }
  }
  await admin.from("integration_settings").update({ etransfer_checked_at: new Date().toISOString(), etransfer_errors: Object.keys(errors).length ? errors : null }).eq("id", 1);
  // A new e-Transfer waiting for a receipt: bell + phone for the owner and finance staff, within seconds of being found.
  for (const f of fresh) await notifyStaff(admin, "finance.view", "invoice", `e-Transfer received: ${f.sender || "unknown sender"}`,
    `$${f.amount.toFixed(2)} into ${f.account === "trust" ? "client trust" : f.account === "operating" ? "operating" : "an account to choose"} · issue the receipt in Client Receipts`, "#/client-receipts");
  skipped.sort((a, b) => b.received.localeCompare(a.received));
  return json(req, { mailboxes: boxes, read, added, matched, errors, skipped: skipped.slice(0, 60) });
});
