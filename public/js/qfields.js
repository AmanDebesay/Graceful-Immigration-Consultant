// Client questionnaire: the questions, shared by the client's page (public/questionnaire.html) and the dashboard's
// review screen. `to` says where an answer goes in the client file: c.<column> on the contact, p.<key> in its profile.
// Lists (education, work, travel, family, addresses…) are saved as arrays in the profile.
// KITS (bottom) say which sections each person in a spousal or Group of Five file must answer. The wording follows
// IRCC's forms (IMM 0008 + Schedule 2, 1344, 5406, 5532, 5669, 5492, 5373B) in plain language.

export const MARITAL = ['Single', 'Married', 'Common-law', 'Separated', 'Divorced', 'Widowed', 'Annulled marriage'];
const YN = ['No', 'Yes'];
const LVL = ['High', 'Moderate', 'Low', 'None'];
const yn = (k, label, to) => ({ k, label, type: 'select', options: YN, to });

export const SECTIONS = [
  { key: 'personal', title: 'About you', intro: 'Write your names exactly as they appear in your passport.', fields: [
    { k: 'family_name', label: 'Family name (surname)', to: 'p.family_name', req: true },
    { k: 'given_names', label: 'Given name(s)', to: 'p.given_names', req: true },
    { k: 'other_names', label: 'Other names you have used (e.g. maiden name)', to: 'p.other_names' },
    { k: 'native_name', label: 'Your full name in your native language and script (if different)', to: 'p.native_name' },
    { k: 'gender', label: 'Sex', type: 'select', options: ['Female', 'Male', 'Another gender (X)'], to: 'p.gender' },
    { k: 'date_of_birth', label: 'Date of birth', type: 'date', to: 'c.date_of_birth', req: true },
    { k: 'place_of_birth', label: 'City or town of birth', to: 'p.place_of_birth' },
    { k: 'country_of_birth', label: 'Country of birth', to: 'p.country_of_birth' },
    { k: 'citizenship', label: 'Citizenship (country)', to: 'c.citizenship', req: true },
    { k: 'marital_status', label: 'Marital status', type: 'select', options: MARITAL, to: 'p.marital_status' },
    { k: 'marriage_date', label: 'Date of marriage or start of common-law relationship (if any)', type: 'date', to: 'p.marriage_date' },
    { k: 'native_language', label: 'Native language', to: 'c.language' },
    { k: 'eye_colour', label: 'Eye colour', type: 'select', options: ['Brown', 'Black', 'Hazel', 'Green', 'Blue', 'Grey', 'Other'], to: 'p.eye_colour' },
    { k: 'height_cm', label: 'Height (cm)', type: 'number', to: 'p.height_cm' },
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
    { k: 'status', label: 'Your status in that country (citizen, worker, student, refugee…)' },
  ] },
  { key: 'travel', title: 'Travel history', intro: 'Trips outside your country of residence in the last 10 years. Leave empty if you did not travel.', list: true, opt: true, to: 'p.travel', fields: [
    { k: 'city', label: 'City' }, { k: 'country', label: 'Country' }, { k: 'from', label: 'From', type: 'date' }, { k: 'to', label: 'To', type: 'date' }, { k: 'purpose', label: 'Purpose (tourism, work, study, family…)' },
  ] },
  { key: 'family', title: 'Family members', intro: 'Your spouse or partner, children, parents and brothers and sisters.', list: true, to: 'p.family_members', fields: [
    { k: 'name', label: 'Full name' }, { k: 'relationship', label: 'Relationship to you', type: 'select', options: ['Spouse / partner', 'Son', 'Daughter', 'Mother', 'Father', 'Brother', 'Sister', 'Other'] },
    { k: 'dob', label: 'Date of birth', type: 'date' }, { k: 'birth_country', label: 'Country of birth' }, { k: 'marital', label: 'Marital status', type: 'select', options: MARITAL },
    { k: 'address', label: 'Current address (city, country)' }, { k: 'deceased', label: 'Deceased?', type: 'select', options: YN },
    { k: 'birth_city', label: 'City of birth' }, { k: 'death_date', label: 'Date of death (if deceased)', type: 'date' },
    { k: 'email', label: 'Email (if any)' }, { k: 'occupation', label: 'Occupation' },
    { k: 'accompany', label: 'Coming to Canada with you?', type: 'select', options: YN },
  ] },
  // ── More detail for permanent residence files (IMM 0008, 5406, 5669) ──
  { key: 'app_details', title: 'Your application details', fields: [
    { k: 'members', label: 'How many family members, including you, are in this application?', type: 'number', to: 'p.app.members' },
    { k: 'lang_letters', label: 'Language for letters from IRCC', type: 'select', options: ['English', 'French'], to: 'p.app.lang_letters' },
    { k: 'lang_interview', label: 'Language for an interview', to: 'p.app.lang_interview' },
    yn('interpreter', 'Will you need an interpreter?', 'p.app.interpreter'),
    { k: 'province', label: 'Province or territory where you plan to live in Canada', to: 'p.app.province' },
    { k: 'city', label: 'City or town where you plan to live in Canada', to: 'p.app.city' },
    { k: 'occupation', label: 'Your current occupation (or student)', to: 'p.app.occupation' },
    { k: 'intended', label: 'Occupation you intend to have in Canada', to: 'p.app.intended' },
    { k: 'last_entry', label: 'Date and place you last entered Canada (if ever)', to: 'p.app.last_entry' },
  ] },
  { key: 'languages', title: 'Languages', fields: [
    { k: 'most_at_ease', label: 'Language you are most at ease in', to: 'p.languages.most_at_ease' },
    { k: 'other_languages', label: 'Other languages you speak', to: 'p.languages.other' },
    { k: 'en_speak', label: 'English: speaking', type: 'select', options: LVL, to: 'p.languages.en_speak' },
    { k: 'en_read', label: 'English: reading', type: 'select', options: LVL, to: 'p.languages.en_read' },
    { k: 'en_write', label: 'English: writing', type: 'select', options: LVL, to: 'p.languages.en_write' },
    { k: 'en_understand', label: 'English: understanding', type: 'select', options: LVL, to: 'p.languages.en_understand' },
    { k: 'fr_speak', label: 'French: speaking', type: 'select', options: LVL, to: 'p.languages.fr_speak' },
    { k: 'fr_read', label: 'French: reading', type: 'select', options: LVL, to: 'p.languages.fr_read' },
    { k: 'fr_write', label: 'French: writing', type: 'select', options: LVL, to: 'p.languages.fr_write' },
    { k: 'fr_understand', label: 'French: understanding', type: 'select', options: LVL, to: 'p.languages.fr_understand' },
    yn('lang_test', 'Have you taken an approved English or French test?', 'p.languages.test'),
  ] },
  { key: 'residences', title: 'Countries you have lived in', intro: 'Where you live now, and every country where you lived 6 months or more in the last 5 years.', list: true, to: 'p.residences', fields: [
    { k: 'country', label: 'Country' }, { k: 'status', label: 'Your status there (citizen, permanent resident, worker, refugee, no status…)' },
    { k: 'from', label: 'From', type: 'date' }, { k: 'to', label: 'To (blank if now)', type: 'date' },
  ] },
  { key: 'addresses', title: 'Address history', intro: 'Every address since you turned 18 (or the last 10 years), with no gaps. Most recent first.', list: true, to: 'p.addresses', fields: [
    { k: 'from', label: 'From (month/year)', type: 'month' }, { k: 'to', label: 'To (month/year, blank if now)', type: 'month' },
    { k: 'street', label: 'Street and number' }, { k: 'city', label: 'City or town' }, { k: 'province', label: 'Province / state / district' }, { k: 'postal', label: 'Postal code' }, { k: 'country', label: 'Country' },
  ] },
  { key: 'edu_summary', title: 'Years of school', intro: 'Total number of years you studied at each level.', fields: [
    { k: 'highest', label: 'Highest level completed', type: 'select', options: ['None', 'Primary school', 'Secondary (high) school', 'Trade / apprenticeship', 'College diploma', "Bachelor's degree", "Master's degree", 'Doctorate (PhD)'], to: 'p.edu.highest' },
    { k: 'years_elementary', label: 'Years of elementary / primary school', type: 'number', to: 'p.edu.elementary' },
    { k: 'years_secondary', label: 'Years of secondary / high school', type: 'number', to: 'p.edu.secondary' },
    { k: 'years_university', label: 'Years of university or college', type: 'number', to: 'p.edu.university' },
    { k: 'years_trade', label: 'Years of trade school or other', type: 'number', to: 'p.edu.trade' },
  ] },
  { key: 'previous_relationships', opt: true, title: 'Previous marriages and relationships', intro: 'Every earlier marriage or common-law relationship. Leave empty if none.', list: true, to: 'p.previous_relationships', fields: [
    { k: 'name', label: "Partner's full name" }, { k: 'dob', label: 'Their date of birth', type: 'date' },
    { k: 'type', label: 'Type of relationship', type: 'select', options: ['Married', 'Common-law', 'Conjugal'] },
    { k: 'from', label: 'From', type: 'date' }, { k: 'to', label: 'To', type: 'date' }, { k: 'ended', label: 'How it ended (divorce, separation, death, annulment)' },
  ] },
  { key: 'relatives_canada', opt: true, title: 'Relatives in Canada', intro: 'Family members or relatives who live in Canada. Leave empty if none.', list: true, to: 'p.relatives_canada', fields: [
    { k: 'name', label: 'Full name' }, { k: 'relationship', label: 'Relationship to you' }, { k: 'city', label: 'City and province' },
    { k: 'status', label: 'Status in Canada', type: 'select', options: ['Citizen', 'Permanent resident', 'Worker', 'Student', 'Visitor', 'Refugee claimant', "Don't know"] }, { k: 'phone', label: 'Phone (if you know it)' },
  ] },
  { key: 'organizations', opt: true, title: 'Organizations and groups', intro: 'Any political, social, youth, student, religious, professional or union group you belonged to since age 18. Leave empty if none.', list: true, to: 'p.organizations', fields: [
    { k: 'from', label: 'From (month/year)', type: 'month' }, { k: 'to', label: 'To (month/year)', type: 'month' }, { k: 'name', label: 'Name of the organization' },
    { k: 'type', label: 'Type of organization' }, { k: 'role', label: 'Your activities or position' }, { k: 'place', label: 'City and country' },
  ] },
  { key: 'government', opt: true, title: 'Government positions', intro: 'Any government job (civil servant, judge, police, mayor, member of parliament, school administrator, etc.). Leave empty if none.', list: true, to: 'p.government', fields: [
    { k: 'from', label: 'From (month/year)', type: 'month' }, { k: 'to', label: 'To (month/year)', type: 'month' }, { k: 'country', label: 'Country and level (national, regional, city)' },
    { k: 'department', label: 'Department or branch' }, { k: 'position', label: 'Your position' },
  ] },
  { key: 'military', opt: true, title: 'Military, police and national service', intro: 'Any military, militia, civil defence, police or compulsory national service. Leave empty if none.', list: true, to: 'p.military', fields: [
    { k: 'from', label: 'From (month/year)', type: 'month' }, { k: 'to', label: 'To (month/year)', type: 'month' }, { k: 'country', label: 'Country' },
    { k: 'branch', label: 'Branch, unit numbers and names of your commanding officers' }, { k: 'rank', label: 'Rank(s)' }, { k: 'duties', label: 'Duties, and where you served' },
    { k: 'combat', label: 'Dates and places of any active combat' }, { k: 'ended', label: 'Why your service ended' },
  ] },

  // ── Spousal sponsorship (IMM 1344, IMM 5532) ──
  { key: 'sponsor_status', title: 'Your status as the sponsor', fields: [
    { k: 'status', label: 'Your status in Canada', type: 'select', options: ['Canadian citizen', 'Permanent resident', 'Registered under the Indian Act'], to: 'p.sponsor.status', req: true },
    { k: 'since', label: 'Date you became a permanent resident or citizen', type: 'date', to: 'p.sponsor.since' },
    { k: 'pr_how', label: 'How you became a permanent resident (e.g. sponsored by a spouse, refugee, worker)', to: 'p.sponsor.pr_how' },
    { k: 'name_at_pr', label: 'Your full name when you became a permanent resident (if different from now)', to: 'p.sponsor.name_at_pr' },
    yn('cosigner', 'Will your spouse or common-law partner co-sign the sponsorship?', 'p.sponsor.cosigner'),
    { k: 'lives_in_canada', label: 'Do you live in Canada now?', type: 'select', options: YN, to: 'p.sponsor.lives_in_canada', req: true },
    { k: 'return_plan', label: 'If you live outside Canada: your plan to live in Canada when the person you sponsor becomes a permanent resident', type: 'textarea', to: 'p.sponsor.return_plan' },
    { k: 'occupation', label: 'Your current job (or main activity)', to: 'p.sponsor.occupation' },
    { k: 'income', label: 'Your total income last year (line 15000 of your tax return), in dollars', type: 'number', to: 'p.sponsor.income' },
    { k: 'household', label: 'Number of people in your household (including you)', type: 'number', to: 'p.sponsor.household' },
  ] },
  { key: 'eligibility', title: 'Sponsor eligibility questions', intro: 'These are the questions on the sponsorship form (IMM 1344). Answer honestly. A “Yes” does not always stop you from sponsoring; we will explain your options.', fields: [
    yn('q1', '1. Are you 18 years of age or older?', 'p.eligibility.q1'),
    yn('q2', '2. Are you a Canadian citizen or permanent resident?', 'p.eligibility.q2'),
    yn('q3', '3. Are you sponsoring a family member (spouse, partner or dependent child)?', 'p.eligibility.q3'),
    yn('q4', '4. Do you live in Canada and in no other country?', 'p.eligibility.q4'),
    yn('q5', '5. In the last 5 years, did you become a permanent resident after being sponsored as a spouse or partner?', 'p.eligibility.q5'),
    yn('q6', '6. Did you send an earlier application for this same person (or their family) that has not been decided yet?', 'p.eligibility.q6'),
    yn('q7', '7. Do you receive social assistance for a reason other than disability?', 'p.eligibility.q7'),
    yn('q8', '8. Are you an undischarged bankrupt?', 'p.eligibility.q8'),
    yn('q9', '9. Did anyone you sponsored before (or their family) receive social assistance while your undertaking was in effect?', 'p.eligibility.q9'),
    yn('q10', '10. Did you co-sign an undertaking where the sponsored person or their family received social assistance during it?', 'p.eligibility.q10'),
    yn('q11', '11. Have you been ordered to leave Canada?', 'p.eligibility.q11'),
    yn('q12', '12. Are you late on a payment for an immigration loan, a performance bond or other money owed under immigration law?', 'p.eligibility.q12'),
    yn('q13', '13. Are you in jail, prison, a penitentiary or a reformatory now?', 'p.eligibility.q13'),
    yn('q14', '14. Have you been convicted of a sexual offence or a serious violent offence against anyone, or an offence causing bodily harm to a relative (or an attempt)?', 'p.eligibility.q14'),
    yn('q15', '15. Are you behind on court-ordered support payments to a spouse, former spouse, partner or child?', 'p.eligibility.q15'),
    yn('q16', '16. Is there an application to take away your Canadian citizenship?', 'p.eligibility.q16'),
    yn('q17', '17. Are you the subject of a report on inadmissibility?', 'p.eligibility.q17'),
    yn('q18', '18. Have you been charged with an offence that can carry 10 years or more in prison in Canada?', 'p.eligibility.q18'),
    { k: 'details', label: 'If you answered Yes to any of questions 5 to 18, explain (what, where, when)', type: 'textarea', to: 'p.eligibility.details' },
  ] },
  { key: 'past_sponsorships', opt: true, title: 'People you sponsored before', intro: 'Anyone you sponsored (or co-signed for) to come to Canada. Leave empty if none.', list: true, to: 'p.past_sponsorships', fields: [
    { k: 'name', label: 'Their full name' }, { k: 'dob', label: 'Their date of birth', type: 'date' }, { k: 'relationship', label: 'Relationship to you' },
    { k: 'date', label: 'Date they became a permanent resident', type: 'date' }, { k: 'outcome', label: 'Did they receive social assistance? Any problems?' },
  ] },
  { key: 'relationship', title: 'Your relationship', intro: 'Each of you answers this separately, in your own words. The answers should match.', fields: [
    { k: 'first_contact', label: 'Date you first had contact', type: 'date', to: 'p.relationship.first_contact' },
    { k: 'how_met', label: 'How did you first get in touch? (in person, online, through family or friends — who introduced you?)', type: 'textarea', to: 'p.relationship.how_met' },
    { k: 'first_meeting', label: 'Date you first met in person', type: 'date', to: 'p.relationship.first_meeting' },
    { k: 'first_meeting_place', label: 'Where you first met in person (city, country)', to: 'p.relationship.first_meeting_place' },
    { k: 'started', label: 'Date the romantic relationship started', type: 'date', to: 'p.relationship.started' },
    { k: 'engaged', label: 'Date and place of engagement (if any)', to: 'p.relationship.engaged' },
    { k: 'married', label: 'Date and place of marriage (if married)', to: 'p.relationship.married' },
    { k: 'ceremony', label: 'Type of wedding ceremony (civil, religious, traditional) and how many guests attended', to: 'p.relationship.ceremony' },
    { k: 'arranged', label: 'Was the marriage arranged?', type: 'select', options: YN, to: 'p.relationship.arranged' },
    { k: 'lived_together', label: 'Have you lived together? (dates and addresses)', type: 'textarea', to: 'p.relationship.lived_together' },
    { k: 'apart_why', label: 'If you do not live together now, why not?', type: 'textarea', to: 'p.relationship.apart_why' },
    { k: 'contact_how', label: 'How do you keep in touch, and how often? (calls, video, messages, visits)', type: 'textarea', to: 'p.relationship.contact_how' },
    { k: 'language', label: 'Language(s) you speak to each other', to: 'p.relationship.language' },
    { k: 'children', label: 'Children together (names and dates of birth), if any', to: 'p.relationship.children' },
    { k: 'family_know', label: 'Do both families know about and support the relationship? Have you met each other’s family?', type: 'textarea', to: 'p.relationship.family_know' },
    { k: 'plans', label: 'Your plans together in Canada (where you will live, work, study)', type: 'textarea', to: 'p.relationship.plans' },
  ] },
  { key: 'rel_visits', title: 'Times you spent together', intro: 'Each visit or time you were together in person. Most recent first.', list: true, to: 'p.rel_visits', fields: [
    { k: 'from', label: 'From', type: 'date' }, { k: 'to', label: 'To', type: 'date' }, { k: 'place', label: 'Where (city, country)' }, { k: 'what', label: 'What you did (wedding, holiday, family visit…)' },
  ] },

  // ── Dependent child sponsorship (the sponsoring parent answers) ──
  { key: 'child_info', title: 'About the child you are sponsoring', intro: 'Answer for each child you are sponsoring. If more than one child, write each child’s answers.', fields: [
    { k: 'relation', label: 'The child is your…', type: 'select', options: ['Biological child', 'Adopted child', "Spouse's or partner's child"], to: 'p.child.relation', req: true },
    yn('under22', 'Is the child under 22 years old?', 'p.child.under22'),
    yn('single', 'Is the child single (not married and not in a common-law relationship)?', 'p.child.single'),
    { k: 'depends', label: 'If 22 or older: does the child depend on you because of a physical or mental condition? Since when?', type: 'textarea', to: 'p.child.depends' },
    { k: 'lives_with', label: 'Who does the child live with now, and where?', to: 'p.child.lives_with' },
    { k: 'other_parent', label: "Other parent's full name", to: 'p.child.other_parent' },
    { k: 'other_parent_where', label: 'Where the other parent lives (city, country), or deceased', to: 'p.child.other_parent_where' },
    { k: 'custody', label: 'Who has legal custody? Is there a court order or custody agreement?', type: 'textarea', to: 'p.child.custody' },
    yn('consent', 'Will the other parent sign a consent letter for the child to move to Canada (IMM 5604)?', 'p.child.consent'),
    { k: 'consent_why', label: 'If the other parent will not or cannot sign: why? (whereabouts unknown, deceased, sole custody…)', type: 'textarea', to: 'p.child.consent_why' },
    { k: 'school', label: 'School the child goes to now and grade', to: 'p.child.school' },
    { k: 'support', label: 'How you have supported the child (money sent, visits, calls)', type: 'textarea', to: 'p.child.support' },
    { k: 'plan', label: 'Where the child will live and go to school in Canada', type: 'textarea', to: 'p.child.plan' },
  ] },

  // ── Visits and Super Visa (IMM 5257, IMM 5645; host's letter of invitation) ──
  { key: 'visit', title: 'Your visit to Canada', fields: [
    { k: 'purpose', label: 'Purpose of your visit', type: 'select', options: ['Visit my child or grandchild (Super Visa)', 'Visit family', 'Tourism', 'Business', 'Other'], to: 'p.visit.purpose', req: true },
    { k: 'arrive', label: 'Date you plan to arrive', type: 'date', to: 'p.visit.arrive' },
    { k: 'length', label: 'How long you plan to stay', to: 'p.visit.length' },
    { k: 'stay_with', label: 'Who you will stay with in Canada, and their address', to: 'p.visit.stay_with' },
    { k: 'funds', label: 'Money you have for the trip (in Canadian dollars)', type: 'number', to: 'p.visit.funds' },
    { k: 'paid_by', label: 'Who will pay for your stay', to: 'p.visit.paid_by' },
    { k: 'ties', label: 'What will bring you back home? (job, business, house or land, family staying behind)', type: 'textarea', to: 'p.visit.ties', req: true },
    { k: 'job_home', label: 'Your job or pension at home (employer, position, since when)', to: 'p.visit.job_home' },
    yn('visited_before', 'Have you visited Canada before?', 'p.visit.visited_before'),
    { k: 'visited_when', label: 'If yes: when, and how long', to: 'p.visit.visited_when' },
    { k: 'insurer', label: 'Health insurance company (must be Canadian, or approved to sell insurance in Canada)', to: 'p.visit.insurer' },
    { k: 'policy', label: 'Policy number, coverage amount and start date (at least $100,000, 1 year from entry)', to: 'p.visit.policy' },
    yn('medical', 'Have you done the immigration medical exam with an approved doctor?', 'p.visit.medical'),
    { k: 'medical_no', label: 'Medical exam date and number (IME / UMI), if done', to: 'p.visit.medical_no' },
  ] },
  { key: 'host_info', title: 'About you as the host', intro: 'For the person in Canada who invites their parent or grandparent.', fields: [
    { k: 'relation', label: 'The visitor is your…', type: 'select', options: ['Mother', 'Father', 'Grandmother', 'Grandfather'], to: 'p.host.relation', req: true },
    { k: 'status', label: 'Your status in Canada', type: 'select', options: ['Canadian citizen', 'Permanent resident', 'Registered under the Indian Act'], to: 'p.host.status', req: true },
    yn('lives_in_canada', 'Do you live in Canada now?', 'p.host.lives_in_canada'),
    { k: 'occupation', label: 'Your job (employer and position)', to: 'p.host.occupation' },
    { k: 'income', label: 'Your total income last year (line 15000 of your tax return), in dollars', type: 'number', to: 'p.host.income', req: true },
    { k: 'family_size', label: 'Number of people in your family for the income test (you, your spouse, dependent children, people you sponsored before, plus the visitors)', type: 'number', to: 'p.host.family_size' },
    yn('cosigner', 'Will your spouse or common-law partner co-sign the invitation (and add their income)?', 'p.host.cosigner'),
    { k: 'cosigner_info', label: "If yes: your spouse's name, status in Canada and income last year", to: 'p.host.cosigner_info' },
    { k: 'support', label: 'How you will support the visitor (housing, food, insurance, other costs)', type: 'textarea', to: 'p.host.support' },
  ] },
  { key: 'household', title: 'People counted in your family size', intro: 'The invitation letter must list each person, with name and date of birth. Include yourself, your spouse, children and the visitors.', list: true, to: 'p.household', fields: [
    { k: 'name', label: 'Full name' }, { k: 'dob', label: 'Date of birth', type: 'date' }, { k: 'relationship', label: 'Relationship to you' },
  ] },

  // ── Study and work permits ──
  { key: 'study', title: 'Your study plan', fields: [
    { k: 'school', label: 'School name', to: 'p.study.school', req: true },
    { k: 'dli', label: 'DLI number (on the letter of acceptance)', to: 'p.study.dli' },
    { k: 'program', label: 'Program and level', to: 'p.study.program' },
    { k: 'start', label: 'Program start date', type: 'date', to: 'p.study.start' },
    { k: 'end', label: 'Program end date', type: 'date', to: 'p.study.end' },
    { k: 'tuition', label: 'Tuition for the first year, and how much is already paid', to: 'p.study.tuition' },
    { k: 'pal', label: 'Provincial attestation letter (PAL/TAL) number, if needed', to: 'p.study.pal' },
    { k: 'funds', label: 'Money available for your studies and living costs, and who provides it', type: 'textarea', to: 'p.study.funds' },
    { k: 'why', label: 'Why this program, and how it fits your past studies and future plans', type: 'textarea', to: 'p.study.why' },
  ] },
  { key: 'job', title: 'Your job in Canada', fields: [
    { k: 'permit_type', label: 'Type of work permit', type: 'select', options: ['Employer-specific (LMIA)', 'Employer-specific (LMIA-exempt)', 'Open work permit (spouse)', 'Post-graduation work permit', 'Other open work permit', 'Not sure'], to: 'p.job.permit_type' },
    { k: 'employer', label: 'Employer name and address', to: 'p.job.employer' },
    { k: 'title', label: 'Job title', to: 'p.job.title' },
    { k: 'noc', label: 'NOC code (if you know it)', to: 'p.job.noc' },
    { k: 'lmia', label: 'LMIA number or offer of employment number (A + 7 digits)', to: 'p.job.lmia' },
    { k: 'wage', label: 'Wage and hours per week', to: 'p.job.wage' },
    { k: 'start', label: 'Start date', type: 'date', to: 'p.job.start' },
    { k: 'duration', label: 'How long the job lasts', to: 'p.job.duration' },
    { k: 'experience', label: 'Your experience for this job (years, where)', type: 'textarea', to: 'p.job.experience' },
  ] },

  // ── Refugees outside Canada (IMM 0008 Schedule 2) ──
  { key: 'refugee', title: 'Your refugee story and situation', intro: 'Write in your own words. If you need more space, write the most important points and we will ask for the rest.', fields: [
    { k: 'ethnicity', label: 'Ethnic group', to: 'p.refugee.ethnicity' },
    { k: 'religion', label: 'Religion', to: 'p.refugee.religion' },
    { k: 'why_left', label: 'Why did you leave your home country? What happened to you or your family?', type: 'textarea', to: 'p.refugee.why_left', req: true },
    { k: 'route', label: 'When did you leave, and how did you travel to where you live now? (dates, countries passed through)', type: 'textarea', to: 'p.refugee.route' },
    { k: 'return_home', label: 'Can you go back to your home country? If not, why not?', type: 'textarea', to: 'p.refugee.return_home' },
    { k: 'returns', label: 'Have you gone back to your home country since you left? (when and why)', type: 'textarea', to: 'p.refugee.returns' },
    { k: 'stay_here', label: 'Can you stay permanently where you live now? What rights do you have there (work, school, health care)?', type: 'textarea', to: 'p.refugee.stay_here' },
    { k: 'support', label: 'How do you support yourself and your family now?', type: 'textarea', to: 'p.refugee.support' },
    yn('unhcr', 'Are you registered with UNHCR?', 'p.refugee.unhcr'),
    { k: 'unhcr_no', label: 'UNHCR number (and date registered)', to: 'p.refugee.unhcr_no' },
    { k: 'rsd', label: 'Have you been recognized as a refugee by UNHCR or a government? (who, when, document number)', to: 'p.refugee.rsd' },
    yn('resettled', 'Have you been resettled to another country before?', 'p.refugee.resettled'),
    yn('refused', 'Have you ever been refused refugee status or resettlement by any country or UNHCR?', 'p.refugee.refused'),
    yn('pending', 'Do you have any other refugee or immigration application waiting now (any country)?', 'p.refugee.pending'),
    { k: 'app_details', label: 'If you answered Yes above: which country, when, and what happened', type: 'textarea', to: 'p.refugee.app_details' },
    { k: 'skills', label: 'Your skills and work experience that will help you settle in Canada', type: 'textarea', to: 'p.refugee.skills' },
  ] },

  // ── Group of Five members (IMM 5492, IMM 5373B) ──
  { key: 'g5_sponsor', title: 'Group of Five member questions', intro: 'Each member of the group answers for themselves.', fields: [
    { k: 'status', label: 'Your status in Canada', type: 'select', options: ['Canadian citizen', 'Permanent resident', 'Registered under the Indian Act'], to: 'p.g5.status', req: true },
    { k: 'community', label: 'City or town where you live (the refugee will settle here)', to: 'p.g5.community', req: true },
    { k: 'rel_pa', label: 'Your relationship to the refugee you are sponsoring, if any (e.g. cousin, friend, none)', to: 'p.g5.rel_pa' },
    yn('over18', 'Are you 18 years of age or older?', 'p.g5.over18'),
    yn('conv_canada', 'Have you been convicted in Canada of murder, or of an offence in Schedule I or II of the Corrections and Conditional Release Act?', 'p.g5.conv_canada'),
    yn('conv_outside', 'Have you been convicted outside Canada of an offence that would be one of those in Canada?', 'p.g5.conv_outside'),
    yn('support_default', 'Have you failed to pay court-ordered child or spousal support?', 'p.g5.support_default'),
    yn('detained', 'Are you in prison, jail or a penitentiary now?', 'p.g5.detained'),
    yn('removal', 'Are you subject to a removal order (ordered to leave Canada)?', 'p.g5.removal'),
    yn('revocation', 'Is the Government of Canada trying to take away your citizenship?', 'p.g5.revocation'),
    yn('undertaking_default', 'Have you failed to meet a past sponsorship undertaking or repay an immigration loan?', 'p.g5.undertaking_default'),
    { k: 'details', label: 'If you answered Yes to any question, please explain', type: 'textarea', to: 'p.g5.details' },
    { k: 'household', label: 'Number of people in your family (you, your spouse and dependent children)', type: 'number', to: 'p.g5.household' },
    { k: 'work_status', label: 'Your work situation', type: 'select', options: ['Employed', 'Self-employed', 'Unemployed', 'Retired', 'Student'], to: 'p.g5.work_status' },
    { k: 'unemployed_why', label: 'If unemployed or retired: why, and since when', to: 'p.g5.unemployed_why' },
    { k: 'employer', label: 'Employer name', to: 'p.g5.employer' },
    { k: 'job_title', label: 'Your job title', to: 'p.g5.job_title' },
    { k: 'job_start', label: 'Start date with this employer', type: 'date', to: 'p.g5.job_start' },
    { k: 'supervisor', label: "Supervisor's name and phone", to: 'p.g5.supervisor' },
    { k: 'employer_address', label: "Employer's address", to: 'p.g5.employer_address' },
    { k: 'business', label: 'If self-employed: profession, business name, website and start date', to: 'p.g5.business' },
    { k: 'income_sources', label: 'Your income sources in the last 12 months (job, business, pension, benefits, rent…) with amounts', type: 'textarea', to: 'p.g5.income_sources' },
    { k: 'income_total', label: 'Total income in the last 12 months, in dollars', type: 'number', to: 'p.g5.income_total' },
    { k: 'pledge', label: 'Money you will give toward the settlement plan, in dollars', type: 'number', to: 'p.g5.pledge' },
    { k: 'in_kind', label: 'Help you will give in kind (housing, furniture, transport, clothing…) and its value', type: 'textarea', to: 'p.g5.in_kind' },
    { k: 'housing_offer', label: 'Can you host the refugee at your home, at first or as a back-up plan? If yes: the address, the type of home, how many bedrooms and who else lives there', type: 'textarea', to: 'p.g5.housing_offer' },
    { k: 'role', label: 'How you will help the refugee settle (airport pickup, housing, school, doctor, jobs, language classes…)', type: 'textarea', to: 'p.g5.role' },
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

/** Which sections each person answers, per program. `match` is tested on the case's application type and title.
 *  Roles: applicant (the case's client), sponsor (people joined to the file as Sponsor), family (joined as Family, 18+). */
/** Which sections each person answers, per program. A case uses the first kit whose `title` matches its title (e.g. a
 *  dependent child case filed under Spousal Sponsorship), else the kit listing its application type.
 *  Roles: applicant (the case's client), sponsor (people joined to the file as Sponsor: sponsor, host or group member),
 *  family (joined as Family, 18+). A kit without a sponsor role asks only the applicant and family. */
export const KITS = [
  { key: 'child', title: 'Dependent child sponsorship', titleMatch: /dependent child|dependant child|child sponsor/i, types: [], people: {
    applicant: { label: 'Child being sponsored (a parent fills it if under 18)', sections: ['personal', 'passport', 'contact', 'app_details', 'languages', 'residences', 'addresses', 'edu_summary', 'education', 'work', 'travel', 'family', 'organizations', 'government', 'military', 'background'] },
    sponsor: { label: 'Sponsoring parent in Canada', sections: ['personal', 'passport', 'contact', 'sponsor_status', 'eligibility', 'child_info', 'addresses', 'work', 'family', 'previous_relationships', 'past_sponsorships'] },
    family: { label: 'Family member 18 or older', sections: ['personal', 'passport', 'contact', 'residences', 'addresses', 'education', 'work', 'travel', 'organizations', 'government', 'military', 'background'] } } },
  { key: 'spousal', title: 'Spousal / common-law sponsorship', types: ['Spousal Sponsorship'], people: {
    applicant: { label: 'Principal applicant (spouse or partner)', sections: ['personal', 'passport', 'contact', 'app_details', 'languages', 'status', 'residences', 'addresses', 'edu_summary', 'education', 'work', 'travel', 'family', 'previous_relationships', 'relationship', 'rel_visits', 'organizations', 'government', 'military', 'background'] },
    sponsor: { label: 'Sponsor in Canada', sections: ['personal', 'passport', 'contact', 'sponsor_status', 'eligibility', 'addresses', 'work', 'family', 'previous_relationships', 'past_sponsorships', 'relationship', 'rel_visits'] },
    family: { label: 'Family member 18 or older', sections: ['personal', 'passport', 'contact', 'residences', 'addresses', 'education', 'work', 'travel', 'organizations', 'government', 'military', 'background'] } } },
  { key: 'pgp', title: 'Parent and grandparent sponsorship', types: ['Parent/Grandparent Sponsorship'], people: {
    applicant: { label: 'Parent or grandparent (principal applicant)', sections: ['personal', 'passport', 'contact', 'app_details', 'languages', 'status', 'residences', 'addresses', 'edu_summary', 'education', 'work', 'travel', 'family', 'organizations', 'government', 'military', 'background'] },
    sponsor: { label: 'Sponsor in Canada (child or grandchild)', sections: ['personal', 'passport', 'contact', 'sponsor_status', 'eligibility', 'household', 'addresses', 'work', 'family', 'previous_relationships', 'past_sponsorships'] },
    family: { label: 'Family member 18 or older', sections: ['personal', 'passport', 'contact', 'residences', 'addresses', 'education', 'work', 'travel', 'organizations', 'government', 'military', 'background'] } } },
  { key: 'supervisa', title: 'Super Visa (parents and grandparents)', types: ['Super Visa'], people: {
    applicant: { label: 'Parent or grandparent (applicant, outside Canada)', sections: ['personal', 'passport', 'contact', 'visit', 'status', 'residences', 'work', 'education', 'family', 'travel', 'background'] },
    sponsor: { label: 'Host in Canada (child or grandchild)', sections: ['personal', 'contact', 'host_info', 'household', 'work'] } } },
  { key: 'g5', title: 'Group of Five refugee sponsorship', types: ['Private Refugee Sponsorship'], people: {
    applicant: { label: 'Refugee (principal applicant)', sections: ['personal', 'passport', 'contact', 'app_details', 'languages', 'residences', 'addresses', 'edu_summary', 'education', 'work', 'travel', 'family', 'relatives_canada', 'refugee', 'organizations', 'government', 'military', 'background'] },
    sponsor: { label: 'Group of Five member', sections: ['personal', 'contact', 'g5_sponsor', 'family'] },
    family: { label: 'Family member 18 or older', sections: ['personal', 'passport', 'languages', 'residences', 'addresses', 'education', 'work', 'travel', 'organizations', 'government', 'military', 'background'] } } },
  { key: 'economic', title: 'Express Entry / Provincial Nominee', types: ['Express Entry PR', 'Provincial Nominee (AAIP)'], people: {
    applicant: { label: 'Principal applicant', sections: ['personal', 'passport', 'contact', 'app_details', 'languages', 'status', 'residences', 'addresses', 'edu_summary', 'education', 'work', 'travel', 'family', 'previous_relationships', 'relatives_canada', 'organizations', 'government', 'military', 'background'] },
    family: { label: 'Family member 18 or older', sections: ['personal', 'passport', 'contact', 'residences', 'addresses', 'education', 'work', 'travel', 'organizations', 'government', 'military', 'background'] } } },
  { key: 'work', title: 'Work permit', types: ['Work Permit', 'Work Permit Extension'], people: {
    applicant: { label: 'Applicant', sections: ['personal', 'passport', 'contact', 'status', 'job', 'languages', 'education', 'work', 'travel', 'family', 'background'] },
    family: { label: 'Family member 18 or older', sections: ['personal', 'passport', 'contact', 'residences', 'addresses', 'education', 'work', 'travel', 'organizations', 'government', 'military', 'background'] } } },
  { key: 'study', title: 'Study permit', types: ['Study Permit', 'Study Permit Extension'], people: {
    applicant: { label: 'Student', sections: ['personal', 'passport', 'contact', 'status', 'study', 'languages', 'education', 'work', 'travel', 'family', 'background'] },
    family: { label: 'Family member 18 or older', sections: ['personal', 'passport', 'contact', 'residences', 'addresses', 'education', 'work', 'travel', 'organizations', 'government', 'military', 'background'] } } },
  { key: 'visitor', title: 'Visitor visa / visitor record', types: ['Visitor Visa (TRV)', 'Visitor Record'], people: {
    applicant: { label: 'Visitor', sections: ['personal', 'passport', 'contact', 'visit', 'status', 'work', 'education', 'family', 'travel', 'background'] },
    family: { label: 'Family member 18 or older', sections: ['personal', 'passport', 'contact', 'residences', 'addresses', 'education', 'work', 'travel', 'organizations', 'government', 'military', 'background'] } } },
  { key: 'citizenship', title: 'Canadian citizenship', types: ['Citizenship'], people: {
    applicant: { label: 'Applicant', sections: ['personal', 'passport', 'contact', 'status', 'languages', 'addresses', 'work', 'travel', 'background'] } } },
  { key: 'prcard', title: 'PR card renewal', types: ['PR Card Renewal'], people: {
    applicant: { label: 'Permanent resident', sections: ['personal', 'passport', 'contact', 'status', 'addresses', 'work', 'travel'] } } },
];
/** The kit for a case (application type + title), or undefined. */
export const kitFor = (type, title = '') => KITS.find((k) => k.titleMatch?.test(title || '')) || KITS.find((k) => k.types.includes(type || ''));

/** Value on file for a target like c.city, p.passport_number or p.background.refused. */
export const getTo = (c, to) => { const [k, ...path] = to.split('.'); let v = k === 'c' ? c : (c?.profile || {}); for (const p of path) v = v?.[p]; return v; };
/** How much of a section is on file: { done, of, state: 'full' | 'part' | 'none' | 'opt' }. A list counts as full with one row;
 *  an empty optional list (opt: none is a fine answer, e.g. no military service) is 'opt'. */
export function sectionState(c, s) {
  if (s.list) { const n = (getTo(c, s.to) || []).length; return { done: n, of: 0, state: n ? 'full' : s.opt ? 'opt' : 'none' }; }
  const has = (f) => { const v = getTo(c, f.to); return v != null && String(v).trim() !== ''; };
  const done = s.fields.filter(has).length, req = s.fields.filter((f) => f.req), half = done >= Math.ceil(s.fields.length / 2);
  const full = req.length ? req.every(has) && half : half;
  return { done, of: s.fields.length, state: full ? 'full' : done ? 'part' : 'none' };
}
