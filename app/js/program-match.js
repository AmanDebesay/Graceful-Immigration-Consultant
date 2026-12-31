// Links the pathway assessment to the program library: what each answer means for each requirement of a program, and which programs
// fit the person best. Fixed rules, no AI. A rule finds its requirement by the wording, so when the RCIC or an IRCC change rewrites a
// requirement, the rule stops applying and the question is simply asked. Nothing here is saved: people accept each answer.
const has = (a, ...v) => Array.isArray(a) && v.some((x) => a.includes(x));
const Y = (why) => ({ v: 'y', why }), N = (why) => ({ v: 'n', why }), U = (why) => ({ v: 'u', why });
const TEMP = ['visitor', 'worker', 'student', 'trp'], CLB = { low: 0, 5: 5, 7: 7, 9: 9 };
const daysTo = (d) => (d ? Math.round((new Date(`${d}T00:00:00`) - new Date(new Date().setHours(0, 0, 0, 0))) / 864e5) : null);
const skilled = (A) => +A.fwork >= 1 || (A.caWork === '1y' && ['01', '23'].includes(A.teer));
// a sponsor problem from the list: only when that question was answered
const sp = (A, keys, bad, good) => (!A.spFlags ? null : has(A.spFlags, ...keys) ? N(bad) : Y(good));
const eeOk = (A) => (skilled(A) && CLB[A.clb] >= 7) || (A.caWork === '1y' && ((A.teer === '01' && CLB[A.clb] >= 7) || (A.teer === '23' && CLB[A.clb] >= 5))) || (A.trade === 'yes' && CLB[A.clb] >= 5);
const valid = (A) => {
  if (A.loc === 'out') return N('The client is outside Canada.');
  if (['nostatus', 'removal'].includes(A.status) || (TEMP.includes(A.status) && daysTo(A.expiry) < 0 && A.expiry)) return N('The status has expired or was lost.');
  return A.status === 'maintained' ? U('An extension is waiting (maintained status).') : TEMP.includes(A.status) ? (A.expiry ? Y(`Status is valid until ${A.expiry}.`) : U('Holds a permit. Enter the expiry date to be sure.')) : null;
};

const ELIG = [
  // sponsors
  [/^Sponsor is 18 or older and is/i, (A) => (has(A.spFlags, 'under18') ? N('The sponsor is under 18.') : A.spStatus && A.spFlags ? Y(`The sponsor is a ${A.spStatus === 'pr' ? 'permanent resident' : 'Canadian citizen'}, 18 or older.`) : null)],
  [/^Sponsor lives in Canada, or is a citizen/i, (A) => (A.spIn === 'yes' ? Y('The sponsor lives in Canada.') : A.spIn !== 'no' ? null : A.spStatus === 'pr' ? N('A permanent resident sponsor must live in Canada.') : U('The citizen sponsor lives abroad: show the plan to return.'))],
  [/^Sponsor is not on social assistance/i, (A) => sp(A, ['sa'], 'The sponsor is on social assistance.', 'No social assistance.')],
  [/^Sponsor has no unpaid immigration loan/i, (A) => sp(A, ['default'], 'The sponsor defaulted on a sponsorship, support order or loan.', 'No default reported.')],
  [/^Sponsor is not bankrupt, in prison/i, (A) => sp(A, ['bankrupt', 'removal', 'offence', 'prison'], 'Bankruptcy, prison, removal order or a violent or sexual offence was reported.', 'None of these reported.')],
  [/^Sponsor was not sponsored as a spouse in the last 5 years/i, (A) => sp(A, ['sponsored5', 'prev3'], 'The sponsor was sponsored less than 5 years ago, or sponsored a former partner less than 3 years ago.', 'No earlier sponsorship problem reported.')],
  [/^Applicant is a spouse, common-law or conjugal partner/i, (A) => (!A.rel ? null : !['married', 'commonlaw', 'conjugal'].includes(A.rel) ? N('The client is not the sponsor’s spouse or partner.') : +A.age && +A.age < 18 ? N('The client is under 18.') : Y('The client is the sponsor’s spouse or partner.'))],
  [/relationship is genuine/i, (A) => (has(A.relRisk, 'sep5', 'nocohab', 'prevmarriage', 'short', 'proxy', 'inconsistent', 'nocomm') ? U('The assessment lists relationship risk factors. Prepare strong proof.') : null)],
  [/^(The couple live together in Canada|Lives with the sponsor in Canada)/i, (A) => (!A.cohab ? null : A.cohab === 'incanada' ? Y('The couple live together in Canada.') : N('The couple do not live together in Canada.'))],
  [/^Applicant has temporary status, or qualifies under/i, (A) => (TEMP.includes(A.status) || A.status === 'maintained' ? Y('The client has temporary status.') : ['nostatus', 'removal'].includes(A.status) ? U('No status now: confirm that the public policy covers this client.') : null)],
  [/^Has valid status, or qualifies under/i, (A) => (['nostatus', 'removal'].includes(A.status) ? U('No status now: confirm that the public policy covers this client.') : valid(A)?.v === 'y' ? valid(A) : null)],
  [/^Child is under 22/i, (A) => (A.childAge === 'u22' ? Y('Under 22 and single.') : A.childAge === 'dis' ? Y('Depends on the parents because of a condition from before 22. Medical proof is needed.') : A.childAge === 'over' ? N('22 or older and not dependent for a medical reason.') : null)],
  [/child was declared on the sponsor/i, (A) => ({ declared: Y('Declared and examined.'), undeclared: N('Not declared or not examined: excluded family member. Look at H&C.'), after: Y('The relationship began after the sponsor became a permanent resident.'), na: Y('The sponsor is Canadian-born.'), unk: U('Not sure if the child was declared. Get the sponsor’s old application.') }[A.landing] || null)],
  // parents and visitors
  [/^Is the parent or grandparent of a citizen/i, (A) => (!A.rel ? null : A.rel !== 'parent' ? N('The client is not the parent or grandparent of a citizen or permanent resident.') : A.spIn === 'no' ? N('The child or grandchild does not live in Canada.') : A.spIn ? Y('Parent or grandparent of a citizen or permanent resident in Canada.') : U('Confirm that the child or grandchild lives in Canada.'))],
  [/^Applies from outside Canada/i, (A) => (A.loc === 'out' ? Y('The client is outside Canada.') : A.loc ? N('The client is in Canada now.') : null)],
  [/^Comes from a country whose citizens need a visa/i, (A) => ({ visa: Y('A visa is required.'), exempt: N('Visa-exempt: look at an eTA.'), unk: U('Check the nationality on the IRCC page.') }[A.visaReq] || null)],
  [/^Is a citizen of a visa-exempt country/i, (A) => ({ exempt: Y('Visa-exempt.'), visa: U('A visa is required, unless the country is on the special eTA list.'), unk: U('Check the nationality on the IRCC page.') }[A.visaReq] || null)],
  [/^Is in Canada (and still has|with) valid status/i, valid],
  [/^Lost temporary status less than 90 days ago/i, (A) => { const d = daysTo(A.expiry); return A.loc === 'out' ? N('The client is outside Canada.') : d === null ? null : d >= 0 ? N('The status has not ended yet: extend it instead.') : d >= -90 ? Y(`Status ended ${-d} day${d === -1 ? '' : 's'} ago: ${90 + d} left to apply.`) : N(`Status ended ${-d} days ago.`); }],
  // study and work
  [/^Has a letter of acceptance/i, (A) => ({ yes: Y('Has an acceptance letter.'), soon: U('Still applying to schools.'), no: N('No acceptance letter yet.') }[A.studyAccept] || null)],
  [/^Finished an eligible program/i, (A) => (A.pgwp === 'yes' ? Y('Finished a PGWP-eligible program.') : A.pgwp === 'no' ? N('Has not finished a PGWP-eligible program.') : null)],
  [/^Employer has a positive LMIA/i, (A) => ({ lmia: Y('The offer has a positive LMIA.'), exempt: N('The offer is LMIA-exempt.'), ab: U('LMIA status is unclear: ask the employer.'), none: N('No job offer yet.') }[A.job] || null)],
  [/^The job fits an exemption/i, (A) => ({ exempt: Y('The offer is LMIA-exempt. Confirm the code.'), ab: U('LMIA status is unclear: ask the employer.'), none: N('No job offer yet.') }[A.job] || null)],
  [/^Has a valid work permit, or kept status/i, (A) => (A.status === 'worker' && valid(A)?.v === 'y' ? Y('Has a valid work permit.') : null)],
  [/^Job offer from a designated employer/i, (A) => (A.job === 'none' ? N('No job offer yet.') : A.job ? U('There is a job offer. Check that the employer is designated.') : null)],
  // Express Entry
  [/^At least 1 year of continuous full-time skilled work/i, (A) => (skilled(A) ? Y('Has a year or more of skilled work. Confirm it was continuous and in one occupation.') : A.fwork === '0' && (A.caWork === 'none' || A.teer === '45') ? N('Less than 1 year of skilled work.') : null)],
  [/^Language level of at least CLB 7/i, (A) => (A.clb === undefined ? null : CLB[A.clb] >= 7 ? Y('CLB 7 or higher.') : A.clb === 'low' ? U('No test yet, or below CLB 5: book a test.') : N('CLB 5 to 6.'))],
  [/^At least 1 year of skilled work in Canada/i, (A) => (A.caWork === 'none' ? N('Less than 1 year of skilled work in Canada.') : A.caWork !== '1y' ? null : A.teer === '45' ? N('The Canadian job is TEER 4 or 5.') : A.teer ? Y('1 year or more in Canada, TEER 0 to 3.') : U('Enter the TEER level of the job.'))],
  [/^CLB 7 for TEER 0 or 1 jobs/i, (A) => (A.clb === undefined || !['01', '23'].includes(A.teer) ? null : CLB[A.clb] >= (A.teer === '01' ? 7 : 5) ? Y('The language level is high enough for the job’s TEER.') : A.clb === 'low' ? U('No test yet, or below CLB 5: book a test.') : N('The language level is too low for the job’s TEER.'))],
  [/^At least 2 years of full-time work in an eligible skilled trade/i, (A) => (A.trade === 'yes' ? Y('2 years of skilled trade work.') : A.trade === 'no' ? N('No 2 years of skilled trade work in the last 5 years.') : null)],
  [/^CLB 5 for speaking and listening/i, (A) => (A.clb === undefined ? null : CLB[A.clb] >= 5 ? Y('CLB 5 or higher.') : U('No test yet, or below CLB 5: book a test.'))],
  [/^A job offer of at least 1 year, or a Canadian certificate/i, (A) => (A.job === 'none' ? U('No job offer: a Canadian certificate of qualification is needed.') : null)],
  [/^(Already qualifies|Qualifies) for one of the/i, (A) => (eeOk(A) ? Y('Meets the basic work and language level of an Express Entry program.') : A.clb !== undefined && A.fwork !== undefined ? N('Does not meet an Express Entry program yet.') : null)],
  [/^Plans to live outside Quebec/i, (A) => (A.alberta === 'yes' ? Y('Plans to live in Alberta.') : null)],
  // protection and humanitarian
  [/^Is in Canada and is not under a removal order/i, (A) => (A.loc === 'out' ? N('The client is outside Canada.') : A.status === 'removal' || A.decision === 'removal' ? N('A removal order was issued.') : A.status ? Y('In Canada, no removal order reported.') : null)],
  [/^Claim is made within 1 year of the first entry/i, (A) => ({ lt1: U('Last arrived less than 1 year ago. The rule counts from the FIRST entry: check earlier trips.'), ge1: U('In Canada for 1 year or more: likely past the limit. Check the first entry date and exceptions now.') }[A.arrival] || null)],
  [/^If they crossed between land ports/i, (A) => (A.entry === 'irregular' ? U('Crossed between ports: find the date and any exception.') : A.entry ? Y('Did not cross between ports of entry.') : null)],
  [/^Is not caught by the Safe Third Country/i, (A) => (['poe', 'irregular'].includes(A.entry) ? U('Came by land from the United States: check the exceptions.') : A.entry === 'air' ? Y('Flew in.') : null)],
  [/^Has no serious criminality or security issue/i, (A) => (has(A.inad, 'security', 'crim_ca', 'crim_abroad') ? U('Criminal or security history reported: review it first.') : null)],
  [/^Has a positive decision from the IRB/i, (A) => (A.status === 'protected' ? Y('Protected person or recognized refugee.') : A.status ? N('No positive protection decision.') : null)],
  [/^(Is outside their home country and outside Canada|Is outside Canada and has no lasting solution)/i, (A) => (A.loc === 'in' ? N('The client is in Canada.') : A.loc === 'out' ? U('Outside Canada. Confirm they are also outside their home country, with no lasting solution.') : null)],
  [/^Faces a risk of persecution/i, (A) => (A.fear === 'yes' ? Y('Fears serious harm if returned.') : A.fear === 'no' ? N('No fear of return reported.') : null)],
  [/^Is in Canada and cannot qualify under another class/i, (A) => (A.loc === 'out' ? N('The client is outside Canada.') : A.loc ? U('In Canada. Rule out the other classes first.') : null)],
  [/^Has no pending refugee claim/i, (A) => (A.status === 'claimant' ? N('A refugee claim is pending.') : A.status ? Y('No pending claim reported.') : null)],
  [/^Is not barred: usually 12 months after a negative refugee decision/i, (A) => (['rpd_neg', 'rad_neg'].includes(A.decision) ? (daysTo(A.decisionDate) !== null && daysTo(A.decisionDate) < -365 ? U('The refusal is more than 12 months old. Confirm the date of the last decision.') : U('Recent negative refugee decision: check the 12-month bar and its exceptions.')) : null)],
  [/^Has strong factors: establishment/i, (A) => { const l = (A.hcTies || []).filter((x) => x !== 'none').length; return !A.hcTies ? null : l >= 2 ? Y(`${l} kinds of ties or hardship reported.`) : l ? U('Only one kind of tie or hardship reported.') : N('No ties or hardship reported.'); }],
  [/^Is inadmissible or does not meet a requirement/i, (A) => (has(A.inad, 'security', 'crim_ca', 'crim_abroad', 'misrep', 'medical', 'prevremoval', 'overstay') ? Y('A possible inadmissibility was reported.') : null)],
  [/^Has a deportation order, or an exclusion order/i, (A) => (has(A.inad, 'prevremoval') ? U('Removed before: find the type of order and its date.') : null)],
  // citizenship and PR status
  [/^Is a permanent resident with no removal order/i, (A) => (A.status === 'pr' ? (A.decision === 'removal' ? N('A removal order was issued.') : Y('Permanent resident.')) : A.status || A.loc === 'out' ? N('Not recorded as a permanent resident in Canada.') : null)],
  [/^Was in Canada at least 1,095 days/i, (A) => (!A.daysCanada ? null : +A.daysCanada >= 1095 ? U(`${A.daysCanada} days in 5 years. Confirm that 730 or more were as a permanent resident.`) : N(`Only ${A.daysCanada} days in the last 5 years. Days before permanent residence count as half.`))],
  [/^Age 18 to 54:/i, (A) => (+A.age >= 55 ? Y('55 or older: not required.') : null)],
  [/^Has no prohibition, such as recent criminal charges/i, (A) => (has(A.inad, 'crim_ca', 'crim_abroad') ? U('Criminal history reported: check the dates.') : null)],
  [/^Is a permanent resident and is in Canada/i, (A) => (A.status === 'pr' ? Y('Permanent resident in Canada.') : A.status || A.loc === 'out' ? N('Not recorded as a permanent resident in Canada.') : null)],
  [/^Was in Canada at least 730 days/i, (A) => (!A.daysCanada ? null : +A.daysCanada >= 730 ? Y(`${A.daysCanada} days in the last 5 years.`) : U(`${A.daysCanada} days. Allowed only if a PR for less than 5 years who can still reach 730, or with an exception.`))],
];
// Admissibility: "yes" is a concern. "None of these" is only a hint: the check asks more than the assessment did.
const ADM = [[/^Security/i, ['security'], 'Security ties were reported.'], [/^Human or international/i, ['security'], 'Military, national service or government ties were reported.', 1], [/^Criminality/i, ['crim_ca', 'crim_abroad'], 'A criminal record was reported.'],
  [/^Medical/i, ['medical'], 'A medical condition was reported.'], [/^Misrepresentation/i, ['misrep'], 'Misrepresentation, or a concern about it, was reported.'], [/^Not following/i, ['overstay', 'prevremoval'], 'An overstay, unauthorized work or study, or an earlier removal was reported.']];

/** What the assessment says about one requirement: { v: 'y' | 'n' | 'u', why } or null when it doesn't say. */
export function suggest(item, A) {
  if (!A) return null;
  if (item.h) { const r = ADM.find(([re]) => re.test(item.h)); if (!r || !A.inad?.length) return null; return has(A.inad, ...r[1]) ? (r[3] ? U(r[2]) : Y(r[2])) : A.inad.includes('none') ? { v: 'n', why: 'None reported in the assessment. Ask again in detail.', soft: true } : null; }
  return ELIG.find(([re]) => re.test(item.t))?.[1](A) || null;
}
/** The answers for a program's requirements: the case's own answer first, then what the assessment says. */
export const review = (p, A, answers = {}) => p.content.elig.map((i) => { const own = answers[i.id]?.value, s = suggest(i, A); return { i, own: own || null, s, v: own || s?.v || null }; });

// The assessment's routes and the programs that carry them out
const ROUTE = { sclpc: ['spi'], fcout: ['spo'], fcchild: ['chi'], pgp: ['pgp'], ee: ['cec', 'fsw', 'fst'], aaip: ['pnpee', 'pnp'], extend: (A) => ({ visitor: ['vr'], student: ['spx'], worker: ['wpl', 'wpi'], trp: ['trp'] }[A.status] || []), restore: ['rest'], sowp: ['sowpi'], pgwp: ['pgwp'],
  wp: (A) => (A.job === 'lmia' ? ['wpl'] : A.job === 'exempt' ? ['wpi'] : ['wpl', 'wpi']), study: (A) => (A.status === 'student' && A.loc === 'in' ? ['spx'] : ['sp']), visit: (A) => (A.visaReq === 'exempt' ? ['eta'] : A.visaReq === 'visa' ? ['trv'] : ['trv', 'eta']), trp: ['trp'], claim: ['claim'], prra: ['prra'], resettle: ['sah', 'gar', 'g5'], hc: ['hc'], citizen: ['cita'], prres: ['prc'] };
// Programs the assessment has no route for: a starting score when its answers point there
const EXTRA = [['sv', (A) => A.rel === 'parent' && A.loc !== 'in' && (A.goal === 'visit' ? 88 : 60)], ['ppr', (A) => A.status === 'protected' && 90], ['orp', (A) => A.rel === 'other' && 35], ['prc', (A) => A.status === 'pr' && A.goal !== 'citizen' && 55],
  ['rehab', (A) => has(A.inad, 'crim_ca', 'crim_abroad') && 45], ['arc', (A) => has(A.inad, 'prevremoval') && A.loc === 'out' && 50]];
// Programs worth a question, because the assessment doesn't ask enough about them
const ASK = { pr: ['aip', 'rcip', 'fcip', 'qsw', 'eecat'], work: ['iec', 'sowp', 'bowp'], stay: ['bowp', 'vr'], study: [], visit: [], protect: ['oyw'], citizen: ['proof', 'citm', 'resume'] };
export const FIT = { best: ['Best fit', 'ok'], maybe: ['Possible', 'blue'], weak: ['Less likely', 'na'], no: ['Does not fit now', 'hi'] };

/** Ranks the programs for one person. pa: the pathway assessment (answers, result). own: { programId: { itemId: answer } } from the case. */
export function rankPrograms(progs, pa, own = {}) {
  const A = pa?.answers || {}, by = new Map(progs.map((p) => [p.id, p])), ranked = pa?.result?.ranked || [], out = new Map(), actions = [];
  const add = (id, score, r) => { const p = by.get(id); if (!p) return; const had = out.get(id); if (had && (had.score >= score || !had.r?.block)) return; out.set(id, { p, score, r }); };
  for (const r of ranked) { const m = ROUTE[r.id]; if (!m) { if (r.tier !== 'block') actions.push(r); continue; } (typeof m === 'function' ? m(A) : m).forEach((id) => add(id, r.score, r)); }
  for (const [id, f] of EXTRA) { const s = f(A); if (s) add(id, s, null); }
  for (const id of Object.keys(own)) if (!out.has(id) && Object.values(own[id]).some((a) => a.value && by.get(id)?.content.elig.some((i) => i.id === a.item))) add(id, 40, null);   // walked through on this case
  const fits = [...out.values()].map(({ p, score, r }) => {
    const rows = review(p, A, own[p.id]), no = rows.filter((x) => x.v === 'n'), met = rows.filter((x) => x.v === 'y'), ask = rows.filter((x) => !x.v || x.v === 'u'), shut = ['paused', 'closed'].includes(p.status);
    const s = Math.round(score * 0.75 + (rows.length ? met.length / rows.length : 0) * 25);
    const fit = shut || r?.block || no.length ? 'no' : (r ? r.tier === 'rec' : score >= 70) || (rows.length && met.length === rows.length) ? 'best' : r?.tier === 'poss' || score >= 45 ? 'maybe' : 'weak';
    return { p, r, rows, no, met, ask, shut, score: s, fit };
  }).filter((f) => f.fit !== 'weak' || f.met.length);   // nothing known in favour yet: not worth showing
  const O = { best: 0, maybe: 1, weak: 2, no: 3 };
  fits.sort((a, b) => O[a.fit] - O[b.fit] || (a.fit === 'no' ? a.no.length + a.shut * 9 - (b.no.length + b.shut * 9) : 0) || b.score - a.score);
  const more = (ASK[A.goal] || []).map((id) => by.get(id)).filter((p) => p && !out.has(p.id) && !['paused', 'closed'].includes(p.status));
  return { fits, actions, more, flags: (pa?.result?.flags || []).filter((f) => f.sev === 'urgent' || (f.sev === 'check' && /\bdays?\b/.test(f.title || f.t || ''))) };
}
