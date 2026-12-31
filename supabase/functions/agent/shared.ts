// Small helpers shared by the agent's parts.
export type Ref = { source: string; label: string; date: string; link: string; id?: string };
export type AskAI = (admin: any, userId: string | null, system: string, content: any, schema: unknown, effort: string) => Promise<{ out?: any; thrown?: unknown; error?: string }>;
export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Edmonton" });
export const cut = (x: unknown, n: number) => String(x ?? "").replace(/\s+\n/g, "\n").slice(0, n);
export const d10 = (x: unknown) => String(x ?? "").slice(0, 10);
export const S = (description: string) => ({ type: "string", description });
export const isDate = (x: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(x ?? "")) && !isNaN(Date.parse(String(x)));
export const cad = (n: unknown) => `$${Number(n ?? 0).toFixed(2)}`;
export const words = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
export const APP_TYPES = ["Spousal Sponsorship", "Parent/Grandparent Sponsorship", "Express Entry PR", "Provincial Nominee (AAIP)", "Work Permit", "Work Permit Extension",
  "Study Permit", "Study Permit Extension", "Visitor Visa (TRV)", "Super Visa", "Visitor Record", "PR Card Renewal", "Citizenship", "Refugee Claim", "PRRA / H&C",
  "Restoration of Status", "LMIA (Employer)", "Private Refugee Sponsorship", "Refusal / Reconsideration", "IRB Appeal (IAD/RAD)", "Other"];

// ID numbers and email addresses are taken out before anything goes to the AI (application numbers, UCI, passport, SIN,
// phone). Dates, year ranges, money and our own numbers (GI-…, INV-…) stay.
export const hideIds = (t: string) => t
  .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]")
  .replace(/\b[A-Z]{1,2}\d{6,10}\b/g, "[ID]")
  .replace(/(?<![A-Za-z\d-])(\d{2}-?\d{4}-?\d{4}|\d{4}-\d{4}|\d{3}[ -]\d{3}[ -]\d{3})(?![\d-])/g, (m) => /^(19|20)\d{2}-(19|20)\d{2}$/.test(m) ? m : "[ID]")
  .replace(/(?<![\d.,$-])\d{8,}(?![\d.,-]*\d)/g, "[number]")
  .replace(/\+?\d(?:[\s().-]{0,2}\d){9,}/g, (m) => /^(19|20)\d{2}-\d{2}-\d{2}/.test(m) ? m : "[number]");

/** Turns the AI's evidence tags into records with their source, date and link; a tag that isn't in the file is marked. */
export const evidenceOf = (list: unknown, refs: Record<string, Ref>, max = 20) => (Array.isArray(list) ? list : []).slice(0, max).map((e: any) => {
  const k = String(e.ref ?? "").replace(/[\[\]\s]/g, ""), r = refs[k];
  return { ref: k, source: r?.source ?? "Record", label: r?.label ?? "", date: r?.date ?? "", link: r?.link ?? "", detail: cut(e.detail, 800), unknown: !r };
});

/** What the owner taught the agent (Teach the agent tab): the general rules, plus those about the clients in this request.
 *  `about` gives each client's tag or name. Added to the system prompt; it changes what is proposed, never what is allowed. */
export async function lessons(admin: any, about: Record<string, string>) {
  const ids = Object.keys(about);
  const [g, c] = await Promise.all([admin.from("agent_lessons").select("body").eq("active", true).is("contact_id", null).order("created_at").limit(200),
    ids.length ? admin.from("agent_lessons").select("body, contact_id").eq("active", true).in("contact_id", ids).order("created_at").limit(200) : { data: [] }]);
  if (g.error || c.error) throw new Error("What you taught the agent could not be loaded, so nothing was sent to the AI. It will try again.");
  const line = (x: unknown) => hideIds(cut(x, 1000)).replace(/\s*\n\s*/g, " ");
  const rows = [...((g.data ?? []) as any[]).map((x) => `- ${line(x.body)}`), ...((c.data ?? []) as any[]).map((x) => `- About ${about[x.contact_id]} only: ${line(x.body)}`)];
  return rows.length ? `\n\nWHAT THE RCIC TAUGHT YOU
The RCIC wrote these corrections and rules. Follow them. Where one disagrees with a record or with your own reading, the RCIC is right; the newest one wins.
A correction about one client applies to that client only. When one of these changed your answer, say so in a few words ("as you told me: …").
They never allow you to act without approval, and never replace evidence for a date, an amount or a point of law.
${rows.join("\n")}` : "";
}
