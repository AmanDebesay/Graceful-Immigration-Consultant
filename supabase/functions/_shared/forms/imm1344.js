// IMM 1344 — Application to Sponsor, Sponsorship Agreement and Undertaking (edition 09-2024): where each answer from
// the dashboard goes in IRCC's form data (form1/Part1/…). Choices are stored as IRCC codes (country 511 = Canada,
// marital 01 = married …), Yes/No as Y/N. Dates the form shows as separate boxes are written both ways (the date field
// and its year/month/day boxes), as the form's own scripts do. Signatures are left for the sponsor, co-signer and applicant.
import { at, put } from '../xfa.js';

export const CODE = 'IMM1344';
export const EA = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q8', 'q9', 'q10', 'q11', 'q12', 'q13', 'q14', 'q15', 'q16', 'q17', 'q18'];
const EA_NAME = { q1: 'Over18Ind', q2: 'CanCitzInd', q3: 'SpouseCLInd', q4: 'ResideCanInd', q5: 'PrevSponsored', q6: 'PrevAppInd', q7: 'SocialAssistInd', q8: 'BankruptInd',
  q9: 'PrevSocialInd', q10: 'UndertakeInd', q11: 'LeaveCanInd', q12: 'LatePayInd', q13: 'JailInd', q14: 'SexOffInd', q15: 'SupportPayInd', q16: 'RevokeCitzInd', q17: 'InadmissibleInd', q18: 'ActParlimentInd' };
// The co-signer answers every question except 3, 5 and 6
export const EA_COSIGN = EA.filter((q) => !['q3', 'q5', 'q6'].includes(q));

const S = (x, n = 200) => String(x ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const date = (x) => (/^\d{4}-\d{2}-\d{2}$/.test(S(x)) ? S(x) : '');
const code = (x, re = /^[0-9A-Za-z]{1,12}$/) => (re.test(S(x)) ? S(x) : '');
const yn = (x) => (x === 'Y' || x === 'N' ? x : '');
const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const digits = (x) => S(x).replace(/\D/g, '').slice(0, 20);

const person = (o) => { o = obj(o); return { family: S(o.family, 100), given: S(o.given, 100), dob: date(o.dob) }; };
const addr = (o) => { o = obj(o); return { pobox: S(o.pobox, 20), apt: S(o.apt, 20), num: S(o.num, 20), street: S(o.street, 100), city: S(o.city, 100), country: code(o.country), province: code(o.province), postal: S(o.postal, 20), district: S(o.district, 60) }; };
const phone = (o) => { o = obj(o); return { na: o.na !== false && o.na !== 'false', number: digits(o.number), type: code(o.type), ext: S(o.ext, 10), cc: digits(o.cc).slice(0, 4) }; };

/** The reviewed answers, cleaned: known keys only, short strings, dates and codes checked. */
export function clean(raw) {
  const r = obj(raw), sp = obj(r.sp), co = obj(r.co), ea = obj(r.ea), cea = obj(r.cea);
  return {
    lang: code(r.lang), proceed: yn(r.proceed), cosigner: yn(r.cosigner),
    pa: { ...person(r.pa), rel: code(obj(r.pa).rel), relOther: S(obj(r.pa).relOther, 100), conjugalFrom: date(obj(r.pa).conjugalFrom) },
    sp: { ...person(sp), alias: yn(sp.alias), aliasFamily: S(sp.aliasFamily, 100), aliasGiven: S(sp.aliasGiven, 100), sex: code(sp.sex), birthCity: S(sp.birthCity, 100), birthCountry: code(sp.birthCountry),
      status: code(sp.status), uci: S(sp.uci, 30), statusDate: date(sp.statusDate), sameName: yn(sp.sameName), prFamily: S(sp.prFamily, 100), prGiven: S(sp.prGiven, 100),
      marital: code(sp.marital), marriageDate: date(sp.marriageDate), spouseFamily: S(sp.spouseFamily, 100), spouseGiven: S(sp.spouseGiven, 100),
      prev: yn(sp.prev), prevFamily: S(sp.prevFamily, 100), prevGiven: S(sp.prevGiven, 100), prevDob: date(sp.prevDob), prevType: code(sp.prevType), prevFrom: date(sp.prevFrom), prevTo: date(sp.prevTo) },
    mail: addr(r.mail), sameAddr: yn(r.sameAddr), home: addr(r.home), phone: phone(r.phone), alt: phone(r.alt), email: S(r.email, 120),
    outsideCan: yn(r.outsideCan), liveQC: yn(r.liveQC),
    ea: Object.fromEntries(EA.map((q) => [q, yn(ea[q])])), eaDetails: S(r.eaDetails, 2000),
    co: { ...person(co), sex: code(co.sex), birthCity: S(co.birthCity, 100), birthCountry: code(co.birthCountry), status: code(co.status), uci: S(co.uci, 30), statusDate: date(co.statusDate),
      rel: code(co.rel), marital: code(co.marital), email: S(co.email, 120), phone: phone(co.phone), liveQC: yn(co.liveQC), outsideCan: yn(co.outsideCan) },
    cea: Object.fromEntries(EA_COSIGN.map((q) => [q, yn(cea[q])])), ceaDetails: S(r.ceaDetails, 2000),
  };
}

/** Why the answers can't be used yet (or ''). */
export function check(v) {
  if (!v.sp.family) return 'Add the sponsor’s family name.';
  if (!v.pa.family) return 'Add the family name of the person being sponsored.';
  return '';
}

export function fill(doc, raw) {
  const v = clean(raw);
  const data = doc.documentElement.getElementsByTagName('xfa:data')[0] || doc.documentElement.getElementsByTagNameNS('http://www.xfa.org/schema/xfa-data/1.0/', 'data')[0];
  const P = data && at(data, 'form1/Part1');
  if (!P) throw new Error('This PDF is not IMM 1344.');
  const set = (base, p, val) => put(base && at(base, p), val);
  const ymd = (d) => (d ? d.split('-') : ['', '', '']);
  const split = (base, p, d, [y, m, dd] = ['DOBYear', 'DOBMonth', 'DOBDay']) => { const [a, b, c] = ymd(d); set(base, `${p}/${y}`, a); set(base, `${p}/${m}`, b); set(base, `${p}/${dd}`, c); };
  const from = ['FromYr', 'FromMM', 'FromDD'], to = ['ToYr', 'ToMM', 'ToDD'];
  const phoneTo = (base, p, ph) => {
    if (!ph.number) return;
    set(base, `${p}/CanadaUS`, ph.na ? '1' : '0'); set(base, `${p}/Other`, ph.na ? '0' : '1'); set(base, `${p}/Type`, ph.type); set(base, `${p}/NumberExt`, ph.ext);
    if (ph.na) { const n = ph.number.slice(-10); set(base, `${p}/NumberCountry`, '1'); set(base, `${p}/NANumber/AreaCode`, n.slice(0, 3)); set(base, `${p}/NANumber/FirstThree`, n.slice(3, 6)); set(base, `${p}/NANumber/LastFive`, n.slice(6)); set(base, `${p}/ActualNumber`, n); }
    else { set(base, `${p}/NumberCountry`, ph.cc); set(base, `${p}/IntlNumber/IntlNumber`, ph.number); set(base, `${p}/ActualNumber`, ph.number); }
  };

  // General details and the person being sponsored
  const G = at(P, 'SponsorDetails/genDetails');
  set(G, 'q1/Proceed', v.proceed); set(G, 'q2/LangPref', v.lang); set(G, 'q3/CoSignerInd', v.cosigner);
  set(G, 'q4/PAFamilyName', v.pa.family); set(G, 'q4/PAGivenName', v.pa.given); split(G, 'PADOB', v.pa.dob);
  set(G, 'q5New/Relationship', v.pa.rel); set(G, 'q5New/Other', v.pa.relOther); set(G, 'q5New/RelationFrom', v.pa.conjugalFrom);

  // Sponsor's personal details
  const D = at(P, 'SponsorDetails'), s = v.sp;
  set(D, 'q1/FamilyName', s.family); set(D, 'q1/GivenName', s.given);
  set(D, 'q2/AliasName/AliasNameIndicator/AliasNameIndicator', s.alias); set(D, 'q2/AliasName/AliasFamilyName', s.aliasFamily); set(D, 'q2/AliasName/AliasGivenName', s.aliasGiven);
  set(D, 'q3-4-5/sex/Sex', s.sex); split(D, 'q3-4-5/dob', s.dob); set(D, 'q3-4-5/pob/PlaceBirthCity', s.birthCity); set(D, 'q3-4-5/pob/PlaceBirthCountry', s.birthCountry);
  set(D, 'q6New/StatusInCan', s.status); set(D, 'q7New/UCI', s.uci); set(D, 'q7New/DateStatInCan', s.statusDate); split(D, 'q7New/StatusDates', s.statusDate, from);
  set(D, 'q7cNew/SameNameInd', s.sameName); set(D, 'q7cNew/FamilyName', s.prFamily); set(D, 'q7cNew/GivenName', s.prGiven);
  set(D, 'q8New/a-b/MaritalStatus', s.marital); set(D, 'q8New/a-b/DateOfMarriage', s.marriageDate); split(D, 'q8New/a-b/MarriageDate', s.marriageDate, from);
  set(D, 'q8New/c/FamilyName', s.spouseFamily); set(D, 'q8New/c/GivenName', s.spouseGiven);
  set(D, 'q9New/fullname/PrevMarriedIndicator', s.prev); set(D, 'q9New/fullname/PMFamilyName', s.prevFamily); set(D, 'q9New/fullname/PMGivenName', s.prevGiven);
  split(D, 'PrevSpouseDOB', s.prevDob); set(D, 'q9bNew/TypeOfRelationship', s.prevType); set(D, 'q9bNew/FromDate', s.prevFrom); set(D, 'q9bNew/ToDate', s.prevTo);
  split(D, 'q9bNew/PreviouslyMarriedDates', s.prevFrom, from); split(D, 'q9bNew/PreviouslyMarriedDates', s.prevTo, to);

  // Contact information
  const C = at(P, 'SponsorContactInfo'), m = v.mail, h = v.home;
  set(C, 'q1/AddressRow1/POBox', m.pobox); set(C, 'q1/AddressRow1/AptUnit', m.apt); set(C, 'q1/AddressRow1/StreetNum', m.num); set(C, 'q1/AddressRow1/Streetname', m.street);
  set(C, 'q1/AddressRow2/CityTown', m.city); set(C, 'q1/AddressRow2/Country', m.country); set(C, 'q1/AddressRow2/ProvinceState', m.province); set(C, 'q1/AddressRow2/PostalCode', m.postal); set(C, 'q1/AddressRow2/District', m.district);
  set(C, 'q2/SameAsMailingIndicator', v.sameAddr);
  if (v.sameAddr === 'N') {
    set(C, 'q2/ResidentialAddressRow1/AptUnit', h.apt); set(C, 'q2/ResidentialAddressRow1/StreetNum', h.num); set(C, 'q2/ResidentialAddressRow1/Streetname', h.street); set(C, 'q2/ResidentialAddressRow1/CityTown', h.city);
    set(C, 'q2/ResidentialAddressRow2/Country', h.country); set(C, 'q2/ResidentialAddressRow2/ProvinceState', h.province); set(C, 'q2/ResidentialAddressRow2/PostalCode', h.postal); set(C, 'q2/ResidentialAddressRow2/District', h.district);
  }
  phoneTo(C, 'q3-4/Phone', v.phone); phoneTo(C, 'q3-4/AltPhone', v.alt); set(C, 'q5-6/Email/Email', v.email);

  // Residency and eligibility
  set(P, 'SponsorResidency/question/LiveOutsideCan', v.outsideCan); set(P, 'SponsorResidency/question/LiveQC', v.liveQC);
  for (const q of EA) set(P, `SponsorEA/${q}/${EA_NAME[q]}`, v.ea[q]);
  set(P, 'SponsorEA/IfYesDetails/Details', v.eaDetails);

  // Co-signer (only when there is one)
  if (v.cosigner === 'Y') {
    const K = at(P, 'CoSigner/CosignDetails'), c = v.co;
    set(K, 'q1/FamilyName', c.family); set(K, 'q1/GivenName', c.given); set(K, 'q3-4-5/sex/Sex', c.sex); split(K, 'q3-4-5/dob', c.dob);
    set(K, 'q3-4-5/pob/PlaceBirthCity', c.birthCity); set(K, 'q3-4-5/pob/PlaceBirthCountry', c.birthCountry);
    set(K, 'q6New/StatusInCan', c.status); set(K, 'q7New/UCI', c.uci); set(K, 'q7New/DateStatInCan', c.statusDate); split(K, 'q7New/StatusDates', c.statusDate, from);
    set(K, 'q8New/a-b-c/Rel2Sponsor', c.rel); set(K, 'q8New/a-b-c/MaritalStatusNew', c.marital);
    set(K, 'q8New/d/DateOfMarriage', s.marriageDate); split(K, 'q8New/d/MarriageDate', s.marriageDate, from);
    set(K, 'q8New/e/FamilyName', s.family); set(K, 'q8New/e/GivenName', s.given);
    const KC = at(P, 'CoSigner/CosignContactInfo'); phoneTo(KC, 'q1-2/Phone', c.phone); set(KC, 'q3-4/Email/Email', c.email);
    set(P, 'CoSigner/CosignResidency/question/LiveQC', c.liveQC); set(P, 'CoSigner/CosignResidency/question/LiveOutsideCan', c.outsideCan);
    for (const q of EA_COSIGN) set(P, `CoSigner/CosignEA/${q}/${EA_NAME[q]}`, v.cea[q]);
    set(P, 'CoSigner/CosignEA/IfYesDetails/Details', v.ceaDetails);
  }
}

/** IRCC-style file name: IMM1344_Given_Family.pdf (the sponsor; letters, digits and underscores only). */
export const fileName = (raw) => { const v = clean(raw); return `${[CODE, v.sp.given, v.sp.family].map((x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')).filter(Boolean).join('_').slice(0, 80)}.pdf`; };
