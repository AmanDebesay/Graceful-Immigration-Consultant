// IMM 5476 — Use of a Representative: where each answer from the dashboard goes in IRCC's form data.
// Field paths come from the form itself (edition 11-2025). Three Section A fields share the name "office"; they are
// filled in page order: email, contact if no email, type of application. A paid RCIC is "compensated" by the CICC (1)
// with the licence number in ICCRCMember (IRCC kept the old ICCRC name inside the form).
import { at, put } from '../xfa.js';

export const CODE = 'IMM5476';
const A = 'IMM_5476/Page1/SectionA', B = 'IMM_5476/Page1/SectionB';
const digits = (s) => String(s || '').replace(/\D/g, '');
const postal = (s) => { const t = String(s || '').toUpperCase().replace(/\s+/g, ''); return /^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(t) ? `${t.slice(0, 3)} ${t.slice(3)}` : String(s || '').toUpperCase(); };

export function fill(doc, v) {
  const r = doc.documentElement.getElementsByTagName('xfa:data')[0] || doc.documentElement.getElementsByTagNameNS('http://www.xfa.org/schema/xfa-data/1.0/', 'data')[0];
  if (!r || !at(r, 'IMM_5476')) throw new Error('This PDF is not IMM 5476.');
  const set = (p, val) => put(at(r, p), val);
  set('IMM_5476/Page1/RadioButtonList', v.action || '1');
  set(`${A}/familyName`, v.a_family); set(`${A}/givenName`, v.a_given); set(`${A}/DOB`, v.a_dob);
  set(`${A}/office[0]`, v.a_email); set(`${A}/office[1]`, v.a_email ? '' : v.a_contact_alt); set(`${A}/office[2]`, v.a_app_type);
  set(`${A}/application`, v.a_app_no); set(`${A}/UCI`, v.a_uci);
  set(`${B}/familyName`, v.r_family); set(`${B}/givenName`, v.r_given);
  set(`${B}/question6/questionII/compensated`, '1'); set(`${B}/question6/questionII/ICCRCMember`, v.r_cicc);
  const q7 = `${B}/question7`;
  set(`${q7}/organization`, v.r_org); set(`${q7}/unit`, v.r_unit); set(`${q7}/streetNo`, v.r_street_no); set(`${q7}/streetName`, v.r_street);
  set(`${q7}/city`, v.r_city); set(`${q7}/province`, v.r_province); set(`${q7}/country`, v.r_country || 'Canada'); set(`${q7}/postalcode`, postal(v.r_postal));
  set(`${q7}/phoneCountryCode`, digits(v.r_phone_cc) || '1'); set(`${q7}/phoneNumber`, digits(v.r_phone).slice(-10));
  if (digits(v.r_fax)) { set(`${q7}/faxCountryCode`, digits(v.r_fax_cc) || '1'); set(`${q7}/faxNumber`, digits(v.r_fax).slice(-10)); }
  set(`${q7}/email`, v.r_email);
}

/** IRCC-style file name: IMM5476_Given_Family.pdf (letters, digits and underscores only, as the IRCC portal accepts). */
export const fileName = (v) => `${[CODE, v.a_given, v.a_family].map((x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')).filter(Boolean).join('_').slice(0, 80)}.pdf`;
