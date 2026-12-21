// IMM 5669 — Schedule A, Background/Declaration: where each answer from the dashboard goes in IRCC's form data
// (edition 05-2021). IRCC ships this PDF with no data in it, so every element is made here (xfa.js adds the data part).
// Its tables have a fixed number of rows; anything beyond them goes on a separate sheet, as the form says.
// Signatures, the interpreter declaration and the commissioner's part are left for signing.
import { mk, put } from '../xfa.js';

export const CODE = 'IMM5669';
export const QUESTIONS = 'abcdefghijk'.split('');
export const ROWS = { education: 5, history: 5, memberships: 4, government: 4, military: 6, addresses: 10 };

const S = (x, n = 200) => String(x ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const T = (x, n = 2000) => String(x ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, n);
const date = (x) => (/^\d{4}-\d{2}-\d{2}$/.test(S(x)) ? S(x) : '');
const ym = (x) => { const m = S(x).match(/^(\d{4})-(\d{2})/); return m ? `${m[1]}-${m[2]}` : ''; };
const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const arr = (x, n) => (Array.isArray(x) ? x.slice(0, n) : []);
const rows = (x, n, keys) => arr(x, 40).map((r) => { r = obj(r); return { from: ym(r.from), to: ym(r.to), ...Object.fromEntries(keys.map((k) => [k, S(r[k], 200)])) }; })
  .filter((r) => Object.values(r).some(Boolean));

/** The reviewed answers, cleaned: known keys only, short strings, dates checked. */
export function clean(raw) {
  const r = obj(raw);
  const parent = (p) => { p = obj(p); return { family: S(p.family, 100), given: S(p.given, 100), dob: date(p.dob), city: S(p.city, 100), country: S(p.country, 100), death: date(p.death) }; };
  const bg = obj(r.bg);
  return {
    who: r.who === 'spouse' ? 'spouse' : 'pa', uci: S(r.uci, 30),
    family: S(r.family, 100), given: S(r.given, 100), native_name: S(r.native_name, 200), dob: date(r.dob),
    father: parent(r.father), mother: parent(r.mother),
    bg: Object.fromEntries(QUESTIONS.map((q) => [q, bg[q] === 'yes' || bg[q] === 'no' ? bg[q] : ''])), bg_details: T(r.bg_details, 3000),
    years: Object.fromEntries(['elementary', 'secondary', 'university', 'trade'].map((k) => [k, S(obj(r.years)[k], 3).replace(/[^\d]/g, '')])),
    education: rows(r.education, ROWS.education, ['school', 'city', 'cert', 'field']),
    history: rows(r.history, ROWS.history, ['activity', 'city', 'status', 'employer']),
    memberships: rows(r.memberships, ROWS.memberships, ['org', 'type', 'position', 'city']),
    government: rows(r.government, ROWS.government, ['jurisdiction', 'dept', 'position']),
    military: [0, 1].map((i) => { const m = obj(arr(r.military, 2)[i]); return { country: S(m.country, 100), rows: rows(m.rows, ROWS.military, ['branch', 'rank', 'combat', 'reason']) }; }),
    addresses: rows(r.addresses, ROWS.addresses, ['street', 'city', 'province', 'postal', 'country']),
  };
}

/** Why the answers can't be used yet (or ''). */
export function check(v) {
  if (!v.family) return 'Add the applicant’s family name.';
  if (!v.dob) return 'Add the applicant’s date of birth.';
  const open = QUESTIONS.filter((q) => !v.bg[q]);
  if (open.length) return `Answer every background question (6 ${open.join(', ')}).`;
  return '';
}

export function fill(doc, raw) {
  const v = clean(raw);
  const data = doc.documentElement.getElementsByTagName('xfa:data')[0] || doc.documentElement.getElementsByTagNameNS('http://www.xfa.org/schema/xfa-data/1.0/', 'data')[0];
  if (!data) throw new Error('This PDF is not IMM 5669.');
  const root = mk(data, 'IMM_5669');
  const set = (p, val) => { if (val != null && val !== '') put(mk(root, p), val); };

  // Page 1: who, names, parents, background questions
  set('page1/cicUse/FOSSID', v.uci);
  set('page1/applicantChoice', v.who === 'spouse' ? '2' : '1');
  set('page1/familyName', v.family); set('page1/givenName', v.given); set('page1/OriginalLanguage2', v.native_name); set('page1/birthDate3', v.dob);
  const f = v.father, m = v.mother;
  set('page1/fathersFamilyName', f.family); set('page1/fathersGivenName', f.given); set('page1/fathersBirthDate', f.dob);
  set('page1/FathersBirthCity', f.city); set('page1/fathersBirthCountry', f.country); set('page1/fathersDeathDate', f.death);
  set('page1/mothersBirthFamilyName', m.family); set('page1/mothersGivenName', m.given); set('page1/mothersBirthDate', m.dob);
  set('page1/mothersBirthCity', m.city); set('page1/mothersBirthCountry', m.country); set('page1/mothersDeathDate', m.death);
  for (const q of QUESTIONS) set(`page1/${q}YesNo`, v.bg[q] === 'yes' ? '1' : v.bg[q] === 'no' ? '2' : '');
  set('page1/ifYestoExplain', v.bg_details);

  // Page 2: education, personal history, memberships, government positions
  const y = v.years;
  set('page2/elementary', y.elementary); set('page2/secondary', y.secondary); set('page2/university', y.university); set('page2/trade', y.trade);
  const table = (t, list, n, cells) => list.slice(0, n).forEach((r, i) => {
    set(`${t}/Row${i + 1}/fromDate`, r.from); set(`${t}/Row${i + 1}/toDate`, r.to);
    cells.forEach((k, j) => set(`${t}/Row${i + 1}/Cell${j + 3}`, r[k]));
  });
  table('page2/educationTable', v.education, ROWS.education, ['school', 'city', 'cert', 'field']);
  table('page2/personalHistoryTable', v.history, ROWS.history, ['activity', 'city', 'status', 'employer']);
  table('page2/membershipTable', v.memberships, ROWS.memberships, ['org', 'type', 'position', 'city']);
  table('page2/governmentPositionsTable', v.government, ROWS.government, ['jurisdiction', 'dept', 'position']);

  // Page 3: military service (two countries), addresses
  v.military.forEach((ms, i) => { set(`page3/country${i + 1}`, ms.country); table(`page3/militaryServiceTable${i + 1}`, ms.rows, ROWS.military, ['branch', 'rank', 'combat', 'reason']); });
  table('page3/addressTable', v.addresses, ROWS.addresses, ['street', 'city', 'province', 'postal', 'country']);
}

/** IRCC-style file name: IMM5669_Given_Family.pdf (letters, digits and underscores only). */
export const fileName = (raw) => { const v = clean(raw); return `${[CODE, v.given, v.family].map((x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')).filter(Boolean).join('_').slice(0, 80)}.pdf`; };
