// IMM 5670 — Sponsorship Undertaking and Settlement Plan, Groups of Five (G5): where each answer from the dashboard goes
// in IRCC's form data (edition 06-2026). Repeating parts (group members, family members, linked applications) are made
// as many times as needed; Adobe builds one block per data block when the form opens. Totals, member names in the funds
// and signature tables, and the minimum financial requirement are worked out by the form's own scripts in Adobe; they
// are also written here so the numbers are right before Validate is pressed. Signatures are left for the members.
//
// Some IRCC row names don't match the printed labels (the form was relabelled): the mapping below follows the printed
// labels, e.g. the start-up row printed "household items" is stored in the field named "furniture".
import { at, put, kids } from '../xfa.js';

export const CODE = 'IMM5670';

// Section D rows in page order (the form's Row2…Row42 that have a checkbox; row 41 has three items). Labels for reference.
export const NEEDS = [
  'Transportation to and from appointments and activities', 'Interpreter services', 'Child care arrangements', 'Update contact information with IRCC',
  'Review and update the Settlement Plan', 'Contingency plan for One Year Window family members',
  'Review NAT details and special needs', 'Residency requirements continue to be met', 'Plans in place for housing',
  'Meet at the airport and transport to destination', 'Provincial health plan and IFHP', 'SIN, Canada Child Benefit and other programs',
  'Clothing, food staples, linens, household needs and furniture', 'Primary health care referrals', 'Counselling and mental health referrals',
  'Basic household orientation', 'General information and orientation', 'Cell phone or landline and internet', 'School registration',
  'Update contact information with IRCC (addresses)',
  'Detailed orientation (budgeting, services, health care)', 'Connect to settlement services', 'Language assessment', 'Skills and credentials assessment',
  'Family physician and dentist', 'Community programs and activities', 'Follow up on PR card',
  'Employment, language classes and education options',
  'Verify documents (SIN, PR cards, health cards) and benefits', 'Identify unmet service needs',
  'IRCC-funded settlement services', 'Provincial social assistance information', 'Transition to new housing', 'Canadian Dental Care Plan access',
  'Remind to file income taxes', 'Canadian citizenship information',
];

// Minimum financial requirement (12 months + start-up) by family size, as the form computes it
export const MIN_REQ = [0, 21400, 29900, 32000, 34100, 36300, 38100, 41100, 44100, 47100, 50100, 53100, 56100, 59100, 62100, 65100];

const S = (x, n = 300) => String(x ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const date = (x) => (/^\d{4}-\d{2}-\d{2}$/.test(S(x)) ? S(x) : '');
const num = (x) => { const d = S(x).replace(/[^\d.]/g, ''); return d ? String(Math.round(Number(d) || 0)) : ''; };
const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const arr = (x, n) => (Array.isArray(x) ? x.slice(0, n) : []);
const pick = (o, keys, n) => Object.fromEntries(keys.map((k) => [k, S(o[k], n)]));

/** The reviewed answers, cleaned: known keys only, short strings, dates and numbers checked. */
export function clean(raw) {
  const r = obj(raw);
  const person = (p) => ({ ...pick(p, ['family', 'given', 'birthplace', 'marital', 'cit', 'cit2'], 100), dob: date(p.dob), sex: ['F', 'M', 'X'].includes(p.sex) ? p.sex : '' });
  const v = {
    members: arr(r.members, 15).map((m) => { m = obj(m); return { ...pick(m, ['family', 'given', 'uci', 'rel', 'address', 'apt', 'city', 'province', 'postal', 'home', 'cell', 'email'], 120), dob: date(m.dob), amount: num(m.amount) }; }),
    pa: person(obj(r.pa)),
    fam: arr(r.fam, 14).map((f) => { f = obj(f); return { ...person(f), rel: ['1', '2', '3', '4'].includes(String(f.rel)) ? String(f.rel) : '', acc: f.acc === 'no' ? 'no' : 'yes', why: S(f.why, 600) }; }),
    linked: arr(r.linked, 18).map((l) => { l = obj(l); return { name: S(l.name, 100), dob: date(l.dob), app_no: S(l.app_no, 60) }; }),
    needs: NEEDS.map((_, i) => { const n = obj(arr(r.needs, NEEDS.length)[i]); return { on: n.on === true || n.on === 'true' || n.on === '1', who: S(n.who, 600), why_not: S(n.why_not, 600) }; }),
    start: Object.fromEntries(['household', 'furniture', 'linens', 'food', 'clothing', 'utility', 'school'].map((k) => [k, num(obj(r.start)[k])])),
    monthly: Object.fromEntries(['basic', 'shelter', 'transit', 'comms'].map((k) => [k, num(obj(r.monthly)[k])])),
    inkind: Object.fromEntries(['shelter', 'furniture', 'clothing', 'household', 'linens', 'school', 'food'].map((k) => [k, num(obj(r.inkind)[k])])),
    trust: num(r.trust), trust_expl: S(r.trust_expl, 1000),
    // kept with the answers for the RCIC to paste in Adobe: IRCC's PDF does not keep these boxes in its form data
    bvor: r.bvor === true || r.bvor === 'true', bvor_profile: S(r.bvor_profile, 40),
    housing_plan: S(r.housing_plan, 4000), housing_address: S(r.housing_address, 600), housing_backup: S(r.housing_backup, 3000),
  };
  return v;
}

/** Why the answers can't be used yet (or ''). */
export function check(v) {
  if (!v.pa.family) return 'Add the principal applicant’s family name.';
  if (!v.members.some((m) => m.family)) return 'Add at least one group member.';
  return '';
}

/** Totals as the form works them out. */
export function totals(v) {
  const n = (x) => Number(x) || 0;
  const size = (v.pa.family ? 1 : 0) + v.fam.filter((f) => f.family).length;
  const minReq = MIN_REQ[Math.min(size, 15)] || 0;
  const startSum = Object.values(v.start).reduce((a, x) => a + n(x), 0), annual = Object.values(v.monthly).reduce((a, x) => a + n(x) * 12, 0);
  const living = startSum + annual, inkind = Object.values(v.inkind).reduce((a, x) => a + n(x), 0);
  const need = Math.max(living, minReq) - inkind;
  const committed = v.members.reduce((a, m) => a + n(m.amount), 0) + n(v.trust);
  return { size, minReq, startSum, annual, living, inkind, need, committed, balance: committed - (need > 0 ? need : minReq) };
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

export function fill(doc, raw) {
  const v = clean(raw);
  const r = doc.documentElement.getElementsByTagName('xfa:data')[0] || doc.documentElement.getElementsByTagNameNS('http://www.xfa.org/schema/xfa-data/1.0/', 'data')[0];
  const p1 = r && at(r, 'IMM_5670/page1');
  if (!p1) throw new Error('This PDF is not IMM 5670.');
  const set = (base, p, val) => put(base && at(base, p), val);
  const sex = { F: '1', M: '2', X: '3' };

  // A - group members (at least the 5 blocks the form starts with), their funds row and signature row
  const nm = Math.max(5, v.members.length);
  const subA = at(p1, 'SubA'), tabe6 = at(p1, 'SubH/Tabe6'), sign2 = at(p1, 'SunJ/sign2');
  const G = ensure(subA, 'GMemberSub', nm), F6 = tabe6 ? ensure(tabe6, 'Row3', nm) : [];
  if (sign2) ensure(sign2, 'S1', nm);
  v.members.forEach((m, i) => {
    const g = G[i]; if (!g) return;
    set(g, 'g1sub/surname', m.family); set(g, 'g1sub/givenname', m.given); set(g, 'g1sub/DOB1', m.dob);
    set(g, 'sub1b/DOB1', m.uci); set(g, 'sub1b/Relationship', m.rel);
    set(g, 'sub2/address', m.address); set(g, 'sub2/apt', m.apt); set(g, 'sub2/city', m.city); set(g, 'sub2/province', m.province); set(g, 'sub2/postcode', m.postal);
    set(g, 'sub3/homephone', m.home.replace(/\D/g, '').slice(-10)); set(g, 'sub3/businessphone', m.cell.replace(/\D/g, '').slice(-10)); set(g, 'sub3/email', m.email);
    if (F6[i]) { set(F6[i], 'amount', m.amount); set(F6[i], 'Cell1', [m.given, m.family].filter(Boolean).join(' ')); set(F6[i], 'detail', String(i + 1)); }
  });

  // B - principal applicant
  const pa = at(p1, 'SubC');
  set(pa, 'sub1/applicantname', v.pa.family); set(pa, 'sub1/givenname', v.pa.given);
  set(pa, 'sub2/sex/RadioButtonList', sex[v.pa.sex] || ''); set(pa, 'sub2/DOB', v.pa.dob); set(pa, 'sub2/country', v.pa.birthplace);
  set(pa, 'sub3/marital', v.pa.marital); set(pa, 'sub3/citizensub/citizencountry[0]', v.pa.cit); set(pa, 'sub3/citizensub/citizencountry[1]', v.pa.cit2 || (v.pa.cit ? 'N/A' : ''));

  // B - family members (accompanying or not)
  set(p1, 'fm/RadioButtonList', v.fam.length ? '2' : '6');
  const FM = ensure(p1, 'SubC_refugee', Math.max(1, v.fam.length));
  v.fam.forEach((f, i) => {
    const b = FM[i]; if (!b) return;
    set(b, 'rep/sub1/applicantname', f.family); set(b, 'rep/sub1/givenname', f.given);
    set(b, 'sub2/sex/RadioButtonList', sex[f.sex] || ''); set(b, 'sub2/DOB', f.dob); set(b, 'sub2/country', f.birthplace);
    set(b, 'sub3/maritalstat', f.marital); set(b, 'sub3/relation', f.rel); set(b, 'sub3/acnoacSub/RadioButtonList', f.acc === 'no' ? '2' : '1');
    set(b, 'sub3/relatSub/relation2', f.why);
    set(b, 'citizensub/citizencountry[0]', f.cit); set(b, 'citizensub/citizencountry[1]', f.cit2 || (f.cit ? 'N/A' : ''));
  });

  // C - linked sponsorship applications
  const mt = at(p1, 'TableD/MembershipInformationTable');
  if (mt && v.linked.length) {
    const L = ensure(mt, 'Row1', v.linked.length);
    v.linked.forEach((l, i) => { set(L[i], 'MemberCategories', l.name); set(L[i], 'DOB1', l.dob); set(L[i], 'NumberOfMembers', l.app_no); });
  }

  // D - settlement needs: tick, who provides it, and (where the form keeps it) why a need does not apply
  const sn = at(p1, 'SubG/SectionG/BSub/settlementNeeds');
  if (sn) {
    const all = Array.from(sn.childNodes).filter((c) => c.nodeType === 1);
    const rows = all.filter((c) => kids(c, 'Cell2').length);
    v.needs.forEach((n, i) => {
      const row = rows[i]; if (!row) return;
      const c = kids(row, 'Cell2'); put(c[0], n.on ? '1' : '0'); put(c[1], n.who);
      if (!n.on && n.why_not) {   // the "not applicable" box is the next block of the same row
        const why = all.slice(all.indexOf(row) + 1).find((x) => x.localName === row.localName && kids(x, 'ShowHide').length);
        if (why) { const cur = kids(why, 'ShowHide')[0].textContent; put(kids(why, 'ShowHide')[0], cur ? `${cur} ${n.why_not}` : n.why_not); }
      }
    });
  }

  // E - sponsorship cost estimate
  const t = totals(v), H = at(p1, 'SubH');
  set(H, 'minimumfinSub/familisizenum', String(t.size)); set(H, 'minimumfinSub/minfinancreqmnt4family', t.minReq ? String(t.minReq) : '');
  const st = v.start;
  set(H, 'Tabe2/Row2/furniture', st.household); set(H, 'Tabe2/Row3/clothing', st.furniture); set(H, 'Tabe2/Row4/household', st.linens);
  set(H, 'Tabe2/Row4a/linens', st.food); set(H, 'Tabe2/Row5/school', st.clothing); set(H, 'Tabe2/Row6/foodstep', st.utility); set(H, 'Tabe2/Row7/hookupcost', st.school);
  const mo = v.monthly, yr = (x) => (x ? String(Number(x) * 12) : '');
  set(H, 'Table3/Row1/rentM', mo.basic); set(H, 'Table3/Row1/rentA', yr(mo.basic));
  set(H, 'Table3/Row2/foodM', mo.shelter); set(H, 'Table3/Row2/foodA', yr(mo.shelter));
  set(H, 'Table3/Row3/phoneM', mo.transit); set(H, 'Table3/Row3/phoneA', yr(mo.transit));
  set(H, 'Table3/Row4/pocketM', mo.comms); set(H, 'Table3/Row4/pocketA', yr(mo.comms));
  if (t.living) set(H, 'Table3/Row7/TotalAnnualA', String(t.living));
  const ik = v.inkind;
  set(H, 'Tabe4/Row1/shelter', ik.shelter); set(H, 'Tabe4/Row2/furniture', ik.furniture); set(H, 'Tabe4/Row3/clothing', ik.clothing);
  set(H, 'Tabe4/Row4/household', ik.household); set(H, 'Tabe4/Row5/linen', ik.linens); set(H, 'Tabe4/Row6/school', ik.school); set(H, 'Tabe4/Row7/foodstep', ik.food);
  if (t.inkind) set(H, 'Tabe4/Footer/TotalDeductions', String(t.inkind));
  set(H, 'Tabe6/Row2/bank', v.trust); set(H, 'Tabe6/Row2a/expl', v.trust_expl);
  const memSum = v.members.reduce((a, m) => a + (Number(m.amount) || 0), 0);
  if (memSum) set(H, 'Tabe6/Row4/TotCommitted', String(memSum));
}

/** IRCC-style file name: IMM5670_Given_Family.pdf (the principal applicant; letters, digits and underscores only). */
export const fileName = (raw) => { const v = clean(raw); return `${[CODE, v.pa.given, v.pa.family].map((x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')).filter(Boolean).join('_').slice(0, 80)}.pdf`; };
