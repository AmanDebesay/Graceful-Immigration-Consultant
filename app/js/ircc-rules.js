// IRCC rules that guide the case form: case titles per application type, what the application number looks like,
// the UCI format, and which visa office handles the country where the applicant lives now.
// Sources (checked Dec 2026): IRCC Help Centre — the UCI / client ID is 8 or 10 digits, written 0000-0000 or 00-0000-0000;
// IRCC private sponsorship guides — the sponsorship file number is a "G" followed by 9 digits, assigned by the
// Resettlement Operations Centre in Ottawa (ROC-O) once the application is complete; canada.ca "Visa offices outside
// Canada" (modified 2026-07-17) — the country → office table below. Other letter prefixes (E, F, V, S, W, C) are how
// IRCC numbers are commonly seen but are not published as rules, so they only produce a gentle warning.

// prefix: expected first letter of the IRCC application number (sure: true when IRCC publishes it); pr: permanent
// residence (some countries have a different office for permanent residents); where: who processes it.
export const RULES = {
  'Spousal Sponsorship': { prefix: 'F', pr: true, titles: ['Outland spousal sponsorship', 'Inland spousal sponsorship (with open work permit)', 'Common-law partner sponsorship', 'Conjugal partner sponsorship', 'Dependent child sponsorship'] },
  'Parent/Grandparent Sponsorship': { prefix: 'F', pr: true, titles: ['Parents sponsorship', 'Grandparents sponsorship', 'Parents and grandparents sponsorship'] },
  'Express Entry PR': { prefix: 'E', pr: true, titles: ['Express Entry: Canadian Experience Class', 'Express Entry: Federal Skilled Worker', 'Express Entry: Federal Skilled Trades', 'Express Entry: Provincial nomination (Express Entry stream)', 'Express Entry: category-based selection'] },
  'Provincial Nominee (AAIP)': { prefix: 'E', pr: true, note: 'The AAIP gives its own file number for the nomination. The IRCC number for the permanent residence application usually starts with E.', titles: ['AAIP: Alberta Opportunity Stream', 'AAIP: Alberta Express Entry Stream', 'AAIP: Rural Renewal Stream', 'AAIP: Tourism and Hospitality Stream', 'AAIP nomination: permanent residence application to IRCC'] },
  'Work Permit': { prefix: 'W', titles: ['LMIA-based work permit', 'Open work permit: spouse or common-law partner', 'Post-graduation work permit (PGWP)', 'International Experience Canada (IEC)', 'Vulnerable worker open work permit', 'Employer-specific work permit (LMIA-exempt)'] },
  'Work Permit Extension': { prefix: 'W', titles: ['Work permit extension (same employer)', 'Work permit extension (new employer)', 'Bridging open work permit (BOWP)', 'Open work permit extension: spouse'] },
  'Study Permit': { prefix: 'S', titles: ['Study permit: college', 'Study permit: university', 'Study permit: minor child (K-12)', 'Study permit: change of school or program'] },
  'Study Permit Extension': { prefix: 'S', titles: ['Study permit extension', 'Study permit extension with change of program'] },
  'Visitor Visa (TRV)': { prefix: 'V', titles: ['Visitor visa: visit family', 'Visitor visa: tourism', 'Visitor visa: business', 'Visitor visa: attend an event or ceremony', 'Transit visa'] },
  'Super Visa': { prefix: 'V', titles: ['Super visa: parent', 'Super visa: grandparent'] },
  'Visitor Record': { prefix: 'V', titles: ['Visitor record: extend stay', 'Visitor record: change of status to visitor'] },
  'PR Card Renewal': { titles: ['PR card renewal', 'PR card replacement (lost, stolen or damaged)', 'Permanent resident travel document (PRTD)'] },
  'Citizenship': { prefix: 'C', titles: ['Citizenship grant: adult', 'Citizenship grant: minor', 'Citizenship certificate (proof of citizenship)', 'Search of citizenship records'] },
  'Refugee Claim': { noIrcc: 'Refugee claims made in Canada use the IRB file number and the client ID on the Acknowledgement of Claim letter.', titles: ['Refugee claim: inland (made in Canada)', 'Refugee claim: at a port of entry', 'Refugee Protection Division hearing'] },
  'PRRA / H&C': { titles: ['Pre-removal risk assessment (PRRA)', 'Humanitarian and compassionate (H&C) application', 'Temporary resident permit (TRP)'] },
  'Restoration of Status': { titles: ['Restoration: visitor', 'Restoration: worker', 'Restoration: student'], note: 'The number usually starts with the letter of the status restored: V visitor, W worker, S student.' },
  'LMIA (Employer)': { noIrcc: 'An LMIA is filed with ESDC / Service Canada, not IRCC. Use the LMIA number ESDC gives you.', titles: ['LMIA: high-wage position', 'LMIA: low-wage position', 'LMIA: Agricultural stream', 'LMIA: Global Talent Stream'] },
  'Private Refugee Sponsorship': { prefix: 'G', sure: true, pr: true, where: 'ROC-O', titles: ['Group of Five (G5) sponsorship', 'Community Sponsor sponsorship', 'Sponsorship Agreement Holder (SAH) sponsorship', 'Blended Visa Office-Referred (BVOR) sponsorship', 'Joint Assistance Sponsorship (JAS)'],
    note: 'ROC-O (Resettlement Operations Centre, Ottawa) checks the sponsorship and gives the G number. The refugee’s interview and visa are then handled by the visa office for the country where the refugee lives now.' },
  'Refusal / Reconsideration': { titles: ['Request for reconsideration', 'New application after refusal', 'ATIP / GCMS notes request'] },
  'IRB Appeal (IAD/RAD)': { noIrcc: 'Appeals use the IRB file number on the IRB’s letters.', titles: ['Sponsorship appeal (IAD)', 'Residency obligation appeal (IAD)', 'Removal order appeal (IAD)', 'Refugee appeal (RAD)'] },
};

/** Application number: cleaned (capitals, no spaces) and checked against the type. → { value, ok, msg } */
const an = (letter) => (/^[AEFHILMNORSX]/.test(letter) ? 'an' : 'a');   // "an F", "a G"
export function checkAppNo(raw, type) {
  const value = String(raw || '').toUpperCase().replace(/[\s-]+/g, ''), r = RULES[type] || {};
  if (!value) return { value, ok: true, msg: r.noIrcc || (r.prefix ? `Usually ${an(r.prefix)} ${r.prefix} followed by 9 digits, e.g. ${r.prefix}123456789.` : '') };
  if (r.prefix && !new RegExp(`^${r.prefix}\\d{9}$`).test(value)) {
    const want = `${an(r.prefix)} ${r.prefix} followed by 9 digits (e.g. ${r.prefix}123456789)`;
    return { value, ok: !r.sure, msg: r.sure ? `IRCC numbers for this type are ${want}. Please check the number.` : `This type is usually ${want}. Check it against IRCC's letter.` };
  }
  if (!r.prefix && !r.noIrcc && !/^[A-Z]{1,2}\d{6,10}$/.test(value)) return { value, ok: true, msg: 'IRCC application numbers are usually one letter followed by 9 digits.' };
  return { value, ok: true, msg: '' };
}

/** UCI: digits only, 8 or 10 of them, written the IRCC way. → { value, ok, msg } */
export function checkUci(raw) {
  const d = String(raw || '').replace(/\D/g, '');
  if (!d) return { value: '', ok: true, msg: '8 or 10 digits, on every IRCC letter and document (0000-0000 or 00-0000-0000).' };
  if (d.length === 8) return { value: `${d.slice(0, 4)}-${d.slice(4)}`, ok: true, msg: '' };
  if (d.length === 10) return { value: `${d.slice(0, 2)}-${d.slice(2, 6)}-${d.slice(6)}`, ok: true, msg: '' };
  return { value: d.slice(0, 10), ok: false, msg: `A UCI has 8 or 10 digits. This one has ${d.length}${d.length > 10 ? ': the extra digits were removed, please check it' : ''}.` };
}

// canada.ca "Visa offices outside Canada": country → office (T: temporary residents, P: permanent residents when they differ)
const OFFICES = `Afghanistan=Abu Dhabi, UAE|Albania=Rome, Italy|Algeria=Paris, France|Andorra=Paris, France|Angola=Pretoria, South Africa|Anguilla=Port of Spain, Trinidad and Tobago|Antigua and Barbuda=Port of Spain, Trinidad and Tobago|Argentina=Buenos Aires, Argentina|Armenia=Warsaw, Poland|Aruba=Port of Spain, Trinidad and Tobago|Australia=Sydney, Australia|Austria=Vienna, Austria|Azerbaijan=Ankara, Türkiye|Bahamas=Kingston, Jamaica|Bahrain=Abu Dhabi, UAE|Bangladesh=Singapore|Barbados=Port of Spain, Trinidad and Tobago|Belarus=Warsaw, Poland|Belgium=Paris, France|Belize=Mexico City, Mexico|Benin=Accra, Ghana|Bermuda=New York, United States|Bhutan=T:Bangkok, Thailand;P:Singapore|Bolivia=Lima, Peru|Bosnia and Herzegovina=Vienna, Austria|Botswana=Pretoria, South Africa|Brazil=Sao Paulo, Brazil|Brunei=Singapore|Bulgaria=Bucharest, Romania|Burkina Faso=Dakar, Senegal|Burma (Myanmar)=Bangkok, Thailand|Burundi=Dar es Salaam, Tanzania|Cambodia=Bangkok, Thailand|Cameroon=Dakar, Senegal|Cape Verde=Dakar, Senegal|Cayman Islands=Kingston, Jamaica|Central African Republic=Dakar, Senegal|Chad=Dakar, Senegal|Chile=Buenos Aires, Argentina|China=Beijing, Shanghai, Guangzhou or Hong Kong|Colombia=Bogota, Colombia|Comoros=Dar es Salaam, Tanzania|Costa Rica=Mexico City, Mexico|Côte d'Ivoire=Dakar, Senegal|Croatia=Vienna, Austria|Cuba=Mexico City, Mexico|Cyprus=Rome, Italy|Czech Republic=Vienna, Austria|Democratic Republic of the Congo=Dakar, Senegal or Nairobi, Kenya|Denmark=London, United Kingdom|Djibouti=Nairobi, Kenya|Dominica=Port of Spain, Trinidad and Tobago|Dominican Republic=Mexico City, Mexico|East Timor=Jakarta, Indonesia|Ecuador=Bogota, Colombia|Egypt=Cairo, Egypt|El Salvador=Mexico City, Mexico|Equatorial Guinea=Accra, Ghana|Eritrea=Nairobi, Kenya|Estonia=Warsaw, Poland|Eswatini=Pretoria, South Africa|Ethiopia=Nairobi, Kenya|Fiji=Sydney, Australia|Finland=London, United Kingdom|France=Paris, France|Gabon=Dakar, Senegal|Gambia=Dakar, Senegal|Georgia=Ankara, Türkiye|Germany=Vienna, Austria|Ghana=Accra, Ghana|Greece=Rome, Italy|Grenada=Port of Spain, Trinidad and Tobago|Guatemala=Mexico City, Mexico|Guinea=Dakar, Senegal|Guinea-Bissau=Dakar, Senegal|Guyana=Port of Spain, Trinidad and Tobago|Haiti=Port-au-Prince, Haiti|Honduras=Mexico City, Mexico|Hong Kong=Hong Kong|Hungary=Vienna, Austria|Iceland=London, United Kingdom|India=New Delhi, India|Indonesia=Jakarta, Indonesia|Iran=Ankara, Türkiye|Iraq=Amman, Jordan|Ireland=London, United Kingdom|Israel=Tel Aviv, Israel|Italy=Rome, Italy|Jamaica=Kingston, Jamaica|Japan=Manila, Philippines|Jordan=Amman, Jordan|Kazakhstan=Warsaw, Poland|Kenya=Nairobi, Kenya|Kosovo=Vienna, Austria|Kuwait=Abu Dhabi, UAE|Kyrgyzstan=Warsaw, Poland|Laos=Bangkok, Thailand|Latvia=Warsaw, Poland|Lebanon=Beirut, Lebanon|Lesotho=Pretoria, South Africa|Liberia=Accra, Ghana|Libya=Tunis, Tunisia|Lithuania=Warsaw, Poland|Luxembourg=Paris, France|Macao=Hong Kong|Madagascar=Pretoria, South Africa|Malawi=Pretoria, South Africa|Malaysia=Singapore|Maldives=Colombo, Sri Lanka|Mali=Dakar, Senegal|Malta=Rome, Italy|Mauritania=Dakar, Senegal|Mauritius=Pretoria, South Africa|Mexico=Mexico City, Mexico|Moldova=Bucharest, Romania|Mongolia=Hong Kong|Montenegro=Vienna, Austria|Morocco=Rabat, Morocco|Mozambique=Pretoria, South Africa|Namibia=Pretoria, South Africa|Nepal=T:Bangkok, Thailand;P:Singapore|Netherlands=London, United Kingdom|New Zealand=Sydney, Australia|Nicaragua=Mexico City, Mexico|Niger=Dakar, Senegal|Nigeria=T:Nairobi, Kenya;P:Accra, Ghana|North Korea=Beijing, China|North Macedonia=Vienna, Austria|Norway=London, United Kingdom|Oman=Abu Dhabi, UAE|Pakistan=Islamabad, Pakistan|Palestine (Gaza)=Amman, Jordan|Palestine (West Bank)=Amman, Jordan|Panama=Bogota, Colombia|Papua New Guinea=Sydney, Australia|Paraguay=Buenos Aires, Argentina|Peru=Lima, Peru|Philippines=Manila, Philippines|Poland=Warsaw, Poland|Portugal=Paris, France|Qatar=Abu Dhabi, UAE|Republic of Congo=Dakar, Senegal or Nairobi, Kenya|Republic of Korea=Manila, Philippines|Romania=Bucharest, Romania|Russia=Warsaw, Poland|Rwanda=Dar es Salaam, Tanzania|Samoa=Sydney, Australia|Sao Tome and Principe=Accra, Ghana|Saudi Arabia=Riyadh, Saudi Arabia|Senegal=Dakar, Senegal|Serbia=Vienna, Austria|Seychelles=Dar es Salaam, Tanzania|Sierra Leone=Accra, Ghana|Singapore=Singapore|Slovakia=Vienna, Austria|Slovenia=Vienna, Austria|Solomon Islands=Sydney, Australia|Somalia=Nairobi, Kenya|South Africa=Pretoria, South Africa|South Sudan=Nairobi, Kenya|Spain=Paris, France|Sri Lanka=Colombo, Sri Lanka|St. Kitts and Nevis=Port of Spain, Trinidad and Tobago|St. Lucia=Port of Spain, Trinidad and Tobago|St. Vincent and the Grenadines=Port of Spain, Trinidad and Tobago|Sudan=Cairo, Egypt|Suriname=Port of Spain, Trinidad and Tobago|Sweden=London, United Kingdom|Switzerland=Paris, France|Syria=Amman, Jordan or Beirut, Lebanon|Taiwan=Manila, Philippines|Tajikistan=Warsaw, Poland|Tanzania=Dar es Salaam, Tanzania|Thailand=Bangkok, Thailand|Togo=Accra, Ghana|Tonga=Sydney, Australia|Trinidad and Tobago=Port of Spain, Trinidad and Tobago|Tunisia=Tunis, Tunisia|Türkiye=Ankara, Türkiye|Turkmenistan=Ankara, Türkiye|Turks and Caicos Islands=Kingston, Jamaica|Uganda=Dar es Salaam, Tanzania|Ukraine=Warsaw, Poland|United Arab Emirates=Abu Dhabi, UAE|United Kingdom=London, United Kingdom|United States=Los Angeles or New York, United States|Uruguay=Buenos Aires, Argentina|Uzbekistan=Warsaw, Poland|Vanuatu=Sydney, Australia|Venezuela=Bogota, Colombia|Vietnam=Ho Chi Minh City, Vietnam|Yemen=Abu Dhabi, UAE|Zambia=Pretoria, South Africa|Zimbabwe=Pretoria, South Africa`;
export const COUNTRY_OFFICE = Object.fromEntries(OFFICES.split('|').map((x) => x.split('=')));
export const COUNTRIES = Object.keys(COUNTRY_OFFICE);
export const IN_CANADA = 'Canada (applying from inside Canada)';
const office = (country, pr) => { const o = COUNTRY_OFFICE[country]; if (!o) return null; if (!o.includes(';')) return o; const [t, p] = o.split(';').map((x) => x.slice(2)); return pr ? p : t; };
/** Visa office suggestion for the type and the country where the applicant is now. → text or null */
export function suggestOffice(type, country) {
  const r = RULES[type] || {};
  if (!country) return null;
  if (country === IN_CANADA) return r.where === 'ROC-O' ? 'ROC-O (Resettlement Operations Centre, Ottawa)' : 'IRCC in Canada (domestic processing)';
  const o = office(country, !!r.pr);
  if (!o) return null;
  return r.where === 'ROC-O' ? `ROC-O (Resettlement Operations Centre, Ottawa) · then ${o}` : o;
}
export const ALL_OFFICES = [...new Set(['ROC-O (Resettlement Operations Centre, Ottawa)', 'IRCC in Canada (domestic processing)',
  ...Object.values(COUNTRY_OFFICE).flatMap((o) => o.split(';').map((x) => x.replace(/^[TP]:/, '')).flatMap((x) => (x.includes(' or ') ? [] : [x])))])].sort((a, b) => (a.startsWith('ROC') || a.startsWith('IRCC') ? -1 : b.startsWith('ROC') || b.startsWith('IRCC') ? 1 : a.localeCompare(b)));
