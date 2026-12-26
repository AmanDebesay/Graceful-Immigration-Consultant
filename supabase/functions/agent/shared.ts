// Small helpers shared by the agent's parts.
export type Ref = { source: string; label: string; date: string; link: string };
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
