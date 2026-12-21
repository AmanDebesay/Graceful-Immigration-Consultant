// IMM 5406 — Additional Family Information: where each answer from the dashboard goes in IRCC's form data
// (edition 05-2026). Section A: the applicant, spouse or partner, and both parents. Section B: children. Section C:
// brothers and sisters. Children and siblings repeat as many times as needed (Adobe builds one block per data block when
// the form opens). The signature and its date are left for the person who signs it.
import { at, put, kids } from '../xfa.js';

export const CODE = 'IMM5406';

// Choice codes as the form stores them
export const MARITAL = { 'Annulled marriage': '4', 'Common-law': '1', Conjugal: '10', Divorced: '3', 'Legally separated': '7', Married: '5', Single: '2', Unknown: '9', Widowed: '8' };
export const CHILD_REL = { Son: '1', Daughter: '2', 'Step-daughter': '3', 'Step-son': '4', 'Adopted son': '5', 'Adopted daughter': '6' };
export const SIB_REL = { Brother: '1', Sister: '2', 'Half brother': '5', 'Half sister': '6', 'Step-brother': '3', 'Step-sister': '4' };

const S = (x, n = 200) => String(x ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const date = (x) => (/^\d{4}-\d{2}-\d{2}$/.test(S(x)) ? S(x) : '');
const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const arr = (x, n) => (Array.isArray(x) ? x.slice(0, n) : []);
const oneOf = (x, map) => (Object.prototype.hasOwnProperty.call(map, S(x)) ? S(x) : '');

/** The reviewed answers, cleaned: known keys only, short strings, dates and choices checked. */
export function clean(raw) {
  const r = obj(raw);
  const person = (p, rels) => {
    p = obj(p);
    const o = { family: S(p.family, 100), given: S(p.given, 100), dob: date(p.dob), cob: S(p.cob, 100), address: S(p.address, 300),
      marital: oneOf(p.marital, MARITAL), email: S(p.email, 120), deceased: p.deceased === true || p.deceased === 'true' };
    if (rels) o.rel = oneOf(p.rel, rels);
    return o;
  };
  const inPerson = (x) => (x === 'yes' || x === 'no' ? x : '');
  return {
    app: { ...person(r.app), in_person: inPerson(obj(r.app).in_person) },
    spouse: { ...person(r.spouse), in_person: inPerson(obj(r.spouse).in_person) },
    parents: [0, 1].map((i) => person(arr(r.parents, 2)[i])),
    children: arr(r.children, 20).map((c) => person(c, CHILD_REL)).filter((c) => c.family || c.given),
    siblings: arr(r.siblings, 20).map((c) => person(c, SIB_REL)).filter((c) => c.family || c.given),
  };
}

/** Why the answers can't be used yet (or ''). */
export function check(v) {
  if (!v.app.family) return 'Add the applicant’s family name.';
  if (!v.app.dob) return 'Add the applicant’s date of birth.';
  return '';
}

// Makes sure `parent` has `n` children named `name` (copies of the first one, emptied); returns them in order.
function ensure(parent, name, n) {
  let list = kids(parent, name);
  if (!list.length) return list;
  while (list.length < n) {
    const copy = list[0].cloneNode(true);
    const blank = (el) => { for (const c of Array.from(el.childNodes)) { if (c.nodeType === 3) el.removeChild(c); else if (c.nodeType === 1) blank(c); } };
    blank(copy);
    const last = list[list.length - 1];
    parent.insertBefore(copy, last.nextSibling);
    list = kids(parent, name);
  }
  return list;
}

// A person's address: "Deceased" (with the city if known) is what IRCC asks for when someone has died
const addr = (p) => (p.deceased ? (p.address ? `Deceased - ${p.address}` : 'Deceased') : p.address);

export function fill(doc, raw) {
  const v = clean(raw);
  const r = doc.documentElement.getElementsByTagName('xfa:data')[0] || doc.documentElement.getElementsByTagNameNS('http://www.xfa.org/schema/xfa-data/1.0/', 'data')[0];
  const p1 = r && at(r, 'IMM_5406/page1');
  if (!p1) throw new Error('This PDF is not IMM 5406.');
  const set = (base, p, val) => put(base && at(base, p), val);
  const person = (entry, p, rels) => {   // entry = the PaddedEntry block
    if (!entry) return;
    if (rels) set(entry, 'PersonalData[0]/Row/Relationship', rels[p.rel] || '');
    set(entry, 'PersonalData[0]/Row/FamilyName', p.family); set(entry, 'PersonalData[0]/Row/GivenNames', p.given); set(entry, 'PersonalData[0]/Row/DOB', p.dob);
    set(entry, 'PersonalData[1]/Row/COB', p.cob); set(entry, 'PersonalData[1]/Row/Address', addr(p));
    set(entry, 'PersonalData[1]/Row/MaritalStatus', MARITAL[p.marital] || ''); set(entry, 'PersonalData[1]/Row/Email', p.email);
  };

  // A - applicant, spouse or partner, parents
  const A = at(p1, 'SectionA/SectionAinfo');
  person(at(A, 'Applicant/PaddedEntry'), v.app);
  set(A, 'Applicant/PaddedEntry/MarriageInPerson/MarriageInPerson/yesno', v.app.in_person === 'yes' ? '1' : v.app.in_person === 'no' ? '2' : '');
  person(at(A, 'Spouse/PaddedEntry'), v.spouse);
  set(A, 'Spouse/PaddedEntry/MarriageInPerson/MarriageInPerson/yesno', v.spouse.in_person === 'yes' ? '1' : v.spouse.in_person === 'no' ? '2' : '');
  person(at(A, 'Parent1/PaddedEntry'), v.parents[0]);
  person(at(A, 'Parent2/PaddedEntry'), v.parents[1]);

  // B - children, C - brothers and sisters (the blank form has 3 blocks of each; more are added as needed)
  const B = at(p1, 'SectionB/SectionBinfo');
  if (B) { const list = ensure(B, 'Child', Math.max(3, v.children.length)); v.children.forEach((c, i) => person(list[i] && at(list[i], 'PaddedEntry'), c, CHILD_REL)); }
  const C = at(p1, 'SectionC/SectionCinfo');
  if (C) { const list = ensure(C, 'Sibling', Math.max(3, v.siblings.length)); v.siblings.forEach((c, i) => person(list[i] && at(list[i], 'PaddedEntry'), c, SIB_REL)); }
}

/** IRCC-style file name: IMM5406_Given_Family.pdf (letters, digits and underscores only). */
export const fileName = (raw) => { const v = clean(raw); return `${[CODE, v.app.given, v.app.family].map((x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')).filter(Boolean).join('_').slice(0, 80)}.pdf`; };
