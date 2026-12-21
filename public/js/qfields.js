// Client questionnaire: the questions, shared by the client's page (public/questionnaire.html) and the dashboard's
// review screen. `to` says where an answer goes in the client file: c.<column> on the contact, p.<key> in its profile.
// Lists (education, work, travel, family) are saved as arrays in the profile.

export const MARITAL = ['Single', 'Married', 'Common-law', 'Separated', 'Divorced', 'Widowed', 'Annulled marriage'];
const YN = ['No', 'Yes'];

export const SECTIONS = [
  { key: 'personal', title: 'About you', intro: 'Write your names exactly as they appear in your passport.', fields: [
    { k: 'family_name', label: 'Family name (surname)', to: 'p.family_name', req: true },
    { k: 'given_names', label: 'Given name(s)', to: 'p.given_names', req: true },
    { k: 'other_names', label: 'Other names you have used (e.g. maiden name)', to: 'p.other_names' },
    { k: 'gender', label: 'Sex', type: 'select', options: ['Female', 'Male', 'Another gender (X)'], to: 'p.gender' },
    { k: 'date_of_birth', label: 'Date of birth', type: 'date', to: 'c.date_of_birth', req: true },
    { k: 'place_of_birth', label: 'City or town of birth', to: 'p.place_of_birth' },
    { k: 'country_of_birth', label: 'Country of birth', to: 'p.country_of_birth' },
    { k: 'citizenship', label: 'Citizenship (country)', to: 'c.citizenship', req: true },
    { k: 'marital_status', label: 'Marital status', type: 'select', options: MARITAL, to: 'p.marital_status' },
    { k: 'marriage_date', label: 'Date of marriage or start of common-law relationship (if any)', type: 'date', to: 'p.marriage_date' },
    { k: 'native_language', label: 'Native language', to: 'c.language' },
  ] },
  { key: 'passport', title: 'Passport', intro: 'Use the passport you will travel with or apply with.', fields: [
    { k: 'passport_number', label: 'Passport number', to: 'p.passport_number', req: true },
    { k: 'passport_country', label: 'Country that issued it', to: 'p.passport_country' },
    { k: 'passport_issued', label: 'Issue date', type: 'date', to: 'p.passport_issued' },
    { k: 'passport_expiry', label: 'Expiry date', type: 'date', to: 'p.passport_expiry', req: true },
    { k: 'national_id', label: 'National identity card number (if you have one)', to: 'p.national_id' },
  ] },
  { key: 'contact', title: 'Contact & address', intro: 'Where you live now.', fields: [
    { k: 'email', label: 'Email', type: 'email', to: 'c.email', req: true },
    { k: 'phone', label: 'Phone (with country code)', type: 'tel', to: 'c.phone', req: true },
    { k: 'address', label: 'Street address (and apartment number)', to: 'c.address' },
    { k: 'city', label: 'City', to: 'c.city' },
    { k: 'province', label: 'Province / state', to: 'c.province' },
    { k: 'postal_code', label: 'Postal code', to: 'c.postal_code' },
    { k: 'country', label: 'Country', to: 'c.country' },
  ] },
  { key: 'status', title: 'Status & past applications', fields: [
    { k: 'status_in_canada', label: 'Your status in Canada now (if in Canada)', type: 'select', options: ['Not in Canada', 'Visitor', 'Worker', 'Student', 'Permanent resident', 'Refugee claimant', 'Protected person', 'Citizen', 'No status', 'Other'], to: 'c.status_in_canada' },
    { k: 'status_expiry', label: 'Date your status expires (if any)', type: 'date', to: 'p.status_expiry' },
    { k: 'uci', label: 'UCI / client ID from past IRCC letters (if any)', to: 'p.uci' },
    { k: 'previous_applications', label: 'Past applications to Canada (what, when, result)', type: 'textarea', to: 'p.previous_applications' },
  ] },
  { key: 'education', title: 'Education', intro: 'Every school after high school, and your high school. Most recent first.', list: true, to: 'p.education', fields: [
    { k: 'school', label: 'School / institution' }, { k: 'field', label: 'Field of study' }, { k: 'credential', label: 'Diploma or degree' },
    { k: 'from', label: 'From (month/year)', type: 'month' }, { k: 'to', label: 'To (month/year)', type: 'month' }, { k: 'city', label: 'City' }, { k: 'country', label: 'Country' },
  ] },
  { key: 'work', title: 'Work & activities', intro: 'The last 10 years with no gaps (include study, unemployment, travel). Most recent first.', list: true, to: 'p.work', fields: [
    { k: 'activity', label: 'Job title or activity' }, { k: 'employer', label: 'Employer / school / place' },
    { k: 'from', label: 'From (month/year)', type: 'month' }, { k: 'to', label: 'To (month/year, blank if now)', type: 'month' }, { k: 'city', label: 'City' }, { k: 'country', label: 'Country' },
  ] },
  { key: 'travel', title: 'Travel history', intro: 'Trips outside your country of residence in the last 10 years.', list: true, to: 'p.travel', fields: [
    { k: 'country', label: 'Country' }, { k: 'from', label: 'From', type: 'date' }, { k: 'to', label: 'To', type: 'date' }, { k: 'purpose', label: 'Purpose (tourism, work, study, family…)' },
  ] },
  { key: 'family', title: 'Family members', intro: 'Your spouse or partner, children, parents and brothers and sisters.', list: true, to: 'p.family_members', fields: [
    { k: 'name', label: 'Full name' }, { k: 'relationship', label: 'Relationship to you', type: 'select', options: ['Spouse / partner', 'Son', 'Daughter', 'Mother', 'Father', 'Brother', 'Sister', 'Other'] },
    { k: 'dob', label: 'Date of birth', type: 'date' }, { k: 'birth_country', label: 'Country of birth' }, { k: 'marital', label: 'Marital status', type: 'select', options: MARITAL },
    { k: 'address', label: 'Current address (city, country)' }, { k: 'deceased', label: 'Deceased?', type: 'select', options: YN },
  ] },
  { key: 'background', title: 'Background questions', intro: 'Answer honestly. A “Yes” does not mean you cannot apply; we will explain your options.', fields: [
    { k: 'bg_refused', label: 'Have you ever been refused a visa or permit, denied entry, or ordered to leave any country (including Canada)?', type: 'select', options: YN, to: 'p.background.refused' },
    { k: 'bg_criminal', label: 'Have you ever committed, been arrested for, charged with or convicted of any offence in any country?', type: 'select', options: YN, to: 'p.background.criminal' },
    { k: 'bg_medical', label: 'Have you had tuberculosis in the last 2 years, or do you have a serious physical or mental condition needing social or health services?', type: 'select', options: YN, to: 'p.background.medical' },
    { k: 'bg_overstay', label: 'Have you ever stayed beyond the time allowed, studied or worked without permission in Canada?', type: 'select', options: YN, to: 'p.background.overstay' },
    { k: 'bg_military', label: 'Have you served in any military, militia, civil defence unit, or police?', type: 'select', options: YN, to: 'p.background.military' },
    { k: 'bg_details', label: 'If you answered Yes to any question, please explain (what, where, when)', type: 'textarea', to: 'p.background.details' },
  ] },
];

export const SECTION_KEYS = SECTIONS.map((s) => s.key);
export const sectionByKey = (k) => SECTIONS.find((s) => s.key === k);
