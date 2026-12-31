// Step 5: the public library. Every night the agent reads a fixed list of laws and IRCC pages, notices changes and explains them in
// plain words. Only public addresses from the list below are opened: nothing about the practice or any client is ever sent.
//   Laws: the Department of Justice's open-data copy (github.com/justicecanada/laws-lois-xml), section by section
//   IRCC: pages on canada.ca
import { AskAI, S } from "./shared.ts";

const XML = "https://raw.githubusercontent.com/justicecanada/laws-lois-xml/main/eng/";
const LAWS = [
  { code: "IRPA", url: `${XML}acts/I-2.5.xml`, page: "https://laws-lois.justice.gc.ca/eng/acts/I-2.5/section-", name: "Immigration and Refugee Protection Act",
    list: { "11": "Applications and visas", "16": "Duty to be truthful", "20": "Entry requirements", "22": "Temporary residents, dual intent", "24": "Temporary resident permit", "25": "Humanitarian and compassionate", "25.2": "Public policy", "28": "PR residency obligation", "36": "Criminality", "39": "Financial reasons", "40": "Misrepresentation", "41": "Non-compliance", "47": "Loss of temporary status", "52": "Return after removal", "63": "Appeals to the IAD", "72": "Judicial review" } },
  { code: "IRPR", url: `${XML}regulations/SOR-2002-227.xml`, page: "https://laws-lois.justice.gc.ca/eng/regulations/SOR-2002-227/section-", name: "Immigration and Refugee Protection Regulations",
    list: { "4": "Bad-faith relationships", "10": "What an application must contain", "66": "H&C request", "68": "H&C criteria in Canada", "117": "Family class", "124": "Spouse or common-law partner in Canada", "125": "Excluded relationships", "130": "Who can sponsor", "131": "Sponsorship undertaking", "133": "Requirements for sponsor", "139": "Refugee: general requirements", "144": "Convention refugees abroad", "145": "Convention refugee abroad class", "147": "Country of asylum class", "153": "Sponsorship of refugees", "154": "Approval of refugee sponsorship", "179": "Visitor visa", "181": "Extending visitor status", "182": "Restoration of status", "183": "Conditions on temporary residents", "186": "Work without a permit", "200": "Work permits", "201": "Work permit renewal", "203": "Job offer assessment (LMIA)", "204": "International agreements", "205": "Canadian interests", "216": "Study permits", "217": "Study permit renewal", "220": "Financial resources for study" } }];
const IR = "https://www.canada.ca/en/immigration-refugees-citizenship/";
const PAGES: [string, string, string, string][] = [
  ["fees", "IRCC fee list", "https://ircc.canada.ca/english/information/fees/fees.asp", "Fees"],
  ["notices", "IRCC notices", `${IR}news/notices.html`, "Notices"],
  ["ee-rounds", "Express Entry rounds of invitations", `${IR}corporate/mandate/policies-operational-instructions-agreements/ministerial-instructions/express-entry-rounds.html`, "Express Entry"],
  ["mi", "Ministerial instructions", `${IR}corporate/mandate/policies-operational-instructions-agreements/ministerial-instructions.html`, "Policy"],
  ["pdi", "Officer instructions: full list", `${IR}corporate/publications-manuals/operational-bulletins-manuals.html`, "Officer instructions"],
  ["pdi-hc", "Officer instructions: H&C", `${IR}corporate/publications-manuals/operational-bulletins-manuals/permanent-residence/humanitarian-compassionate-consideration.html`, "Officer instructions"],
  ["pdi-trp", "Officer instructions: temporary resident permits", `${IR}corporate/publications-manuals/operational-bulletins-manuals/temporary-residents/permits.html`, "Officer instructions"],
  ["pdi-study", "Officer instructions: students", `${IR}corporate/publications-manuals/operational-bulletins-manuals/temporary-residents/study-permits.html`, "Officer instructions"]];

/** Which sections belong with each letter type (given to the AI when it drafts). */
export const LAW_FOR: Record<string, string[]> = {
  hc: ["IRPA 25", "IRPR 66", "IRPR 68", "IRPA 24", "pdi-hc"], recon: ["IRPA 11", "IRPA 16", "IRPR 179", "IRPR 200", "IRPR 216"], ee_pr: ["IRPA 11", "IRPA 16", "IRPR 10"],
  work_permit: ["IRPR 200", "IRPR 201", "IRPR 182", "IRPR 203", "IRPR 205", "IRPR 186"], study_permit: ["IRPR 216", "IRPR 217", "IRPR 220", "IRPA 22", "IRPR 182"], visitor: ["IRPR 179", "IRPR 181", "IRPA 22", "IRPR 182"],
  spousal: ["IRPR 4", "IRPR 117", "IRPR 124", "IRPR 125", "IRPR 130", "IRPR 131", "IRPR 133"], trp: ["IRPA 24", "pdi-trp"], extension: ["IRPR 181", "IRPR 183"], status: [], atip: [], general: ["IRPA 11", "IRPA 16"] };

export const plain = (h: string) => h.replace(/<(script|style|nav|HistoricalNote)\b[\s\S]*?<\/\1>/gi, " ").replace(/<\/(p|li|tr|h\d|td|th|div|Text|Label|Definition|Paragraph|Subsection|Subparagraph)>/gi, "$&\n").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;|\u00a0/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/[ \t\r]+/g, " ").replace(/ ?\n[ \n]*/g, "\n").trim();
export const sha = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))).map((b) => b.toString(16).padStart(2, "0")).join("");
export async function read(url: string) {
  const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (public page reader)" }, signal: AbortSignal.timeout(40000) });
  if (!r.ok) throw new Error(`The page answered ${r.status}`);
  return r.text();
}
/** One section of an Act or regulation from the open-data XML. */
export function lawSection(xml: string, no: string) {
  let at = -1;
  while ((at = xml.indexOf("<Section", at + 1)) >= 0) {
    if (!/[\s>]/.test(xml[at + 8])) continue;
    const end = xml.indexOf("</Section>", at), label = xml.slice(at, end).match(/<Label>([^<]*)<\/Label>/)?.[1]?.trim();
    if (label === no) return plain(xml.slice(at, end)).slice(0, 30000);
  }
  return "";
}

export const NOTE_SCHEMA = { type: "object", additionalProperties: false, required: ["matters", "note"], properties: {
  matters: { type: "boolean", description: "false when only layout, dates of update, menus or wording without effect changed" }, note: S("What changed and who it affects, in at most 3 short plain sentences") } };

export async function readLibrary(admin: any, userId: string | null, askAI: AskAI) {
  const { data: old } = await admin.from("agent_library").select("key, hash, body");
  const was = new Map(((old ?? []) as any[]).map((x) => [x.key, x])), now = new Date().toISOString();
  type Row = { key: string; title: string; url: string; topic: string; body: string; as_of: string | null };
  const rows: Row[] = [], bad: { key: string; title: string; url: string; topic: string; error: string }[] = [];
  await Promise.all([
    ...LAWS.map(async (l) => {
      const mk = (no: string) => ({ key: `${l.code} ${no}`, title: `${l.code} s. ${no}: ${(l.list as Record<string, string>)[no]}`, url: `${l.page}${no}.html`, topic: l.name });
      try {
        const xml = await read(l.url), as_of = xml.slice(0, 1500).match(/lims:current-date="([\d-]+)"/)?.[1] ?? null;
        for (const no of Object.keys(l.list)) { const body = lawSection(xml, no); body.length > 40 ? rows.push({ ...mk(no), body, as_of }) : bad.push({ ...mk(no), error: "This section was not found. It may have been repealed or renumbered." }); }
      } catch (e) { for (const no of Object.keys(l.list)) bad.push({ ...mk(no), error: String((e as Error).message ?? e).slice(0, 200) }); }
    }),
    ...PAGES.map(async ([key, title, url, topic]) => {
      try {
        const h = await read(url), main = h.match(/<main\b[\s\S]*?<\/main>/i)?.[0] ?? "", body = plain(main).replace(/Date modified:[\s\S]*$/i, "").slice(0, 60000);
        if (body.length < 200) throw new Error("The page had no readable text");
        rows.push({ key, title, url, topic, body, as_of: h.match(/<time[^>]*property="dateModified"[^>]*>\s*([\d-]+)/i)?.[1] ?? null });
      } catch (e) { bad.push({ key, title, url, topic, error: String((e as Error).message ?? e).slice(0, 200) }); }
    })]);
  let changed = 0;
  for (const r of rows) {
    const hash = await sha(r.body), before = was.get(r.key) as any;
    const row: Record<string, unknown> = { ...r, hash, checked_at: now, error: null };
    if (before?.hash && before.hash !== hash) {
      const a = new Set(String(before.body).split("\n")), b = new Set(r.body.split("\n"));
      const added = [...b].filter((x) => !a.has(x)).join("\n").slice(0, 8000), gone = [...a].filter((x) => !b.has(x)).join("\n").slice(0, 8000);
      if (added || gone) {
        const x = await askAI(admin, userId, "You tell a Canadian immigration consultant what changed on a public government page. Be exact and brief. Use only the text given.", `Page: ${r.title}\n\nREMOVED LINES:\n${gone || "(none)"}\n\nNEW LINES:\n${added || "(none)"}`, NOTE_SCHEMA, "low");
        if (!x.out || x.out.matters) { row.changed_at = now; row.change_note = x.out ? String(x.out.note).slice(0, 1000) : "The text changed. Open the page to see what is new."; changed++; }
      }
    }
    const { error } = await admin.from("agent_library").upsert(row); if (error) console.error("library", r.key, error.message);
  }
  for (const b of bad) await admin.from("agent_library").upsert({ ...b, checked_at: now });   // keeps the last good text
  await admin.from("agent_log").insert({ actor: "agent", action: "run", detail: `Public library: ${rows.length} pages read, ${changed} changed${bad.length ? `, ${bad.length} could not be read` : ""}`, user_id: userId });
  return { read: rows.length, changed, failed: bad.length };
}
