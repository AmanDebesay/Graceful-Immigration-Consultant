// IMM 5532 — Relationship Information and Sponsorship Evaluation (edition 02-2021): where each answer from the dashboard
// goes in IRCC's form data. This form reuses the same names many times (Table1, yesNo, lastLive …); Adobe matches them to
// the data in page order, so the n-th "Table1" on the page is the n-th Table1 block in the data. The positions below
// were read from IRCC's own template. Month fields are stored as YYYYMM (the form shows YYYY-MM).
// Yes/No codes are not the same in every question: each one is taken from the form. Signatures are left for signing.
import { at, put } from '../xfa.js';

export const CODE = 'IMM5532';

// yesNo[n]: [code for yes, code for no]
const YN = { pastUndertaking: [0, '1', '2'], inCanada: [1, '1', '2'], prevRelA: [2, '1', '2'], consentA: [3, '2', '1'], relatedB: [4, '2', '1'],
  prevRelB: [5, '1', '2'], consentB: [6, '2', '1'], introduced: [7, '1', '2'], contactBefore: [8, '2', '1'], together: [9, '2', '1'], visited: [10, '2', '1'],
  know: [11, '2', '1'], arranged: [12, '2', '1'], ceremony: [13, '2', '1'], attA: [14, '2', '1'], attB: [15, '2', '1'], attC: [16, '2', '1'],
  attD: [17, '2', '1'], attE: [18, '2', '1'], attF: [19, '3', '1'], pregnant: [20, '2', '1'] };
export const YN_KEYS = Object.keys(YN);
// lastLive[n]
const LL = { lastLive: 0, metWhere: 1, metHow: 2, introducedBy: 3, contactDetails: 4, togetherSince: 5, notTogetherWhy: 6, notVisitedWhy: 7,
  languages: 8, communication: 9, knowNotWhy: 10, arrangedHow: 11, ceremonyNoWhy: 12, notAttendedWhy: 13, more: 14 };
export const TEXT_KEYS = Object.keys(LL);
export const ROWS = { employment: 5, undertakings: 5, dependants: 4, addresses: 5, prevA: 3, relatedB: 4, relativesB: 4, prevB: 3, visits: 5, knowers: 5, ceremonies: 5 };

const S = (x, n = 200) => String(x ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const T = (x, n = 3000) => String(x ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, n);
const date = (x) => (/^\d{4}-\d{2}-\d{2}$/.test(S(x)) ? S(x) : '');
const ym = (x) => { const m = S(x).match(/^(\d{4})-?(\d{2})/); return m ? `${m[1]}-${m[2]}` : ''; };
const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const yn = (x) => (x === 'yes' || x === 'no' ? x : '');
const list = (x, spec) => (Array.isArray(x) ? x.slice(0, 40) : []).map((r) => { r = obj(r);
  return Object.fromEntries(Object.entries(spec).map(([k, t]) => [k, t === 'ym' ? ym(r[k]) : t === 'd' ? date(r[k]) : t === 'yn' ? yn(r[k]) : S(r[k], t === 'long' ? 400 : 200)])); })
  .filter((r) => Object.values(r).some(Boolean));
const PERSON = { family: 's', given: 's', dob: 'd' };
const PREV = { dob: 'd', family: 's', given: 's', from: 'ym', to: 'ym', end: 'ym' };

/** The reviewed answers, cleaned: known keys only, short strings, dates checked. */
export function clean(raw) {
  const r = obj(raw), p = (o) => { o = obj(o); return { family: S(o.family, 100), given: S(o.given, 100), dob: date(o.dob), uci: S(o.uci, 30) }; };
  const yv = obj(r.yn), tv = obj(r.text);
  return {
    sponsor: p(r.sponsor), pa: p(r.pa),
    yn: Object.fromEntries(YN_KEYS.map((k) => [k, yn(yv[k])])),
    text: Object.fromEntries(TEXT_KEYS.map((k) => [k, T(tv[k], k === 'more' ? 4000 : 1500)])),
    employment: list(r.employment, { from: 'ym', to: 'ym', employer: 'long', occupation: 's', income: 's' }),
    undertakings: list(r.undertakings, { ...PERSON, role: 's' }),
    dependants: list(r.dependants, PERSON),
    edu: { level: ['elementary', 'secondary', 'college', 'post'].includes(obj(r.edu).level) ? obj(r.edu).level : '', years: S(obj(r.edu).years, 3).replace(/\D/g, '') },
    addresses: list(r.addresses, { from: 'ym', to: 'ym', street: 's', city: 's', province: 's', postal: 's', country: 's' }),
    planReturn: S(r.planReturn, 200), planLive: S(r.planLive, 200),
    prevA: list(r.prevA, PREV), prevB: list(r.prevB, PREV),
    relatedB: list(r.relatedB, { ...PERSON, rel: 's' }),
    relativesB: list(r.relativesB, { ...PERSON, pob: 's', marital: 's', rel: 's', address: 'long' }),
    visits: list(r.visits, { from: 'd', to: 'd', who: 's', same: 'yn', where: 's' }),
    knowers: list(r.knowers, { family: 's', given: 's', related: 's', rel: 's', met: 'd' }),
    ceremonies: list(r.ceremonies, { date: 'd', desc: 'long', location: 's', guests: 's', officiant: 's' }),
    dueDate: date(r.dueDate),
  };
}

/** Why the answers can't be used yet (or ''). */
export function check(v) {
  if (!v.sponsor.family) return 'Add the sponsor’s family name.';
  if (!v.pa.family) return 'Add the spouse or partner’s family name.';
  return '';
}

export function fill(doc, raw) {
  const v = clean(raw);
  const data = doc.documentElement.getElementsByTagName('xfa:data')[0] || doc.documentElement.getElementsByTagNameNS('http://www.xfa.org/schema/xfa-data/1.0/', 'data')[0];
  const p1 = data && at(data, 'IMM_5532/page1');
  if (!p1) throw new Error('This PDF is not IMM 5532.');
  const set = (p, val) => put(at(p1, p), val);
  const mo = (x) => String(x || '').replace('-', '');   // YYYY-MM → YYYYMM, as the form stores months

  set('familyNameSponsor', v.sponsor.family); set('givenNameSponsor', v.sponsor.given); set('DOBSponsor', v.sponsor.dob); set('clientIDSponsor', v.sponsor.uci);
  set('familyNamePartner', v.pa.family); set('givenNamePartner', v.pa.given); set('DOBPartner', v.pa.dob); set('clientIDPartner', v.pa.uci);
  for (const [k, [i, yes, no]] of Object.entries(YN)) set(`yesNo[${i}]`, v.yn[k] === 'yes' ? yes : v.yn[k] === 'no' ? no : '');
  for (const [k, i] of Object.entries(LL)) set(`lastLive[${i}]`, v.text[k]);
  set('planToReturn', v.planReturn); set('planToLive', v.planLive);
  set('DOBSponsor[1]', v.dueDate);

  // Tables: rows start at Row2 (Table1) or Row1 (Table2)
  const rows = (t, list, max, first, cells) => list.slice(0, max).forEach((r, i) => { for (const [cell, val] of cells(r)) set(`${t}/Row${i + first}/${cell}`, val); });
  rows('Table1[0]', v.employment, ROWS.employment, 2, (r) => [['Cell2', mo(r.from)], ['Cell4', mo(r.to)], ['Cell5', r.employer], ['Cell6[0]', r.occupation], ['Cell6[1]', String(r.income).replace(/[^\d.]/g, '')]]);
  rows('Table1[1]', v.undertakings, ROWS.undertakings, 2, (r) => [['Cell4[0]', r.family], ['Cell4[1]', r.given], ['Cell6[0]', r.dob], ['Cell6[1]', r.role]]);
  rows('Table1[2]', v.dependants, ROWS.dependants, 2, (r) => [['Cell4[0]', r.family], ['Cell4[1]', r.given], ['Cell6[0]', r.dob]]);
  const lv = { elementary: ['elementary', 'years1'], secondary: ['secondary', 'years2'], college: ['college', 'years3'], post: ['postGraduate', 'years4'] };
  for (const [k, [box, yrs]] of Object.entries(lv)) { set(box, v.edu.level === k ? '1' : '0'); set(yrs, v.edu.level === k ? v.edu.years : ''); }
  rows('Table1[3]', v.addresses, ROWS.addresses, 2, (r) => [['Cell2', mo(r.from)], ['Cell4', mo(r.to)], ['Cell6[0]', r.street], ['Cell6[1]', r.city], ['Cell6[2]', r.province], ['Cell6[3]', r.postal], ['Cell6[4]', r.country]]);
  const prev = (r) => [['Cell2', r.dob], ['Cell3', r.family], ['Cell4', r.given], ['Cell5', mo(r.from)], ['Cell6', mo(r.to)], ['Cell7', mo(r.end)]];
  rows('Table2[0]', v.prevA, ROWS.prevA, 1, prev);
  rows('Table1[4]', v.relatedB, ROWS.relatedB, 2, (r) => [['Cell4[0]', r.family], ['Cell4[1]', r.given], ['Cell6[0]', r.dob], ['Cell4[2]', r.rel]]);
  rows('Table1[5]', v.relativesB, ROWS.relativesB, 2, (r) => [['Cell4[0]', r.family], ['Cell4[1]', r.given], ['Cell6[0]', r.dob], ['Cell4[2]', r.pob], ['Cell4[3]', r.marital], ['Cell4[4]', r.rel], ['Cell4[5]', r.address]]);
  rows('Table2[1]', v.prevB, ROWS.prevB, 1, prev);
  rows('Table1[6]', v.visits, ROWS.visits, 2, (r) => [['Cell2', r.from], ['Cell4', r.to], ['Cell6[0]', r.who], ['yesNo', r.same === 'yes' ? '2' : r.same === 'no' ? '3' : ''], ['Cell6[1]', r.where]]);
  rows('Table1[7]', v.knowers, ROWS.knowers, 2, (r) => [['Cell6[0]', r.family], ['Cell6[1]', r.given], ['Cell6[2]', r.related], ['Cell6[3]', r.rel], ['Cell6[4]', r.met]]);
  rows('Table1[8]', v.ceremonies, ROWS.ceremonies, 2, (r) => [['Cell6[0]', r.date], ['Cell6[1]', r.desc], ['Cell6[2]', r.location], ['Cell6[3]', r.guests], ['Cell6[4]', r.officiant]]);
}

/** IRCC-style file name: IMM5532_Given_Family.pdf (the sponsor; letters, digits and underscores only). */
export const fileName = (raw) => { const v = clean(raw); return `${[CODE, v.sponsor.given, v.sponsor.family].map((x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')).filter(Boolean).join('_').slice(0, 80)}.pdf`; };
