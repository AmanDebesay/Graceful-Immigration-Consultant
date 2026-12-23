// Application information panel on a case (sponsorships, Super Visa, Group of Five, economic PR, permits, visits, citizenship): who must answer what, what is
// already on each person's file, and a button that sends that person a private link with only what is missing.
// People: the case's client is the applicant; people joined to the file as Sponsor or Family fill their own parts.
import { db, can, esc, fmtDate, fail } from './core.js';

const CHIP = { full: ['✓', '#067647', '#ECFDF3', 'On file'], part: ['◐', '#B54708', '#FFFAEB', 'Partly on file'], none: ['✗', '#B42318', '#FEF3F2', 'Missing'], opt: ['–', '#667085', '#F2F4F7', 'Empty (fine if none)'] };
const FORMS = { child: 'IMM 0008, 5669, 5406, 5562, 1344, 5604', spousal: 'IMM 0008, 5669, 5406, 5562, 1344, 5532', pgp: 'IMM 0008, 5669, 5406, 5562, 1344, 5768',
  supervisa: 'IMM 5257, 5645, letter of invitation', g5: 'IMM 0008 + Schedule 2, 5669, 5406, 5670, 5492, 5373B', economic: 'IMM 0008, 5669, 5406, 5562', work: 'IMM 1295 / 5710', study: 'IMM 1294 / 5709',
  visitor: 'IMM 5257 / 5708, 5645', citizenship: 'CIT 0002', prcard: 'IMM 5444' };
const QSTATE = { sent: 'Link sent', in_progress: 'Client is filling it', submitted: 'Answers received: review them', applied: 'Answers applied', cancelled: 'Replaced' };

export async function appInfoPanel(box, cs) {
  const Q = await import('/public/js/qfields.js?v=3');
  const kit = Q.kitFor(cs.application_type, cs.title);
  if (!kit || !cs.contact_id) return;
  const draw = async () => {
    const [{ data: main }, { data: cf }, { data: joined }] = await Promise.all([
      db.from('contacts').select('*').eq('id', cs.contact_id).single(),
      db.from('client_files').select('sponsor_contact_id').eq('contact_id', cs.contact_id).maybeSingle(),
      db.from('contacts').select('*').eq('file_of', cs.contact_id).in('file_role', ['sponsor', 'family']).order('full_name'),
    ]);
    if (!main) return;
    let sponsors = (joined || []).filter((j) => j.file_role === 'sponsor');
    if (cf?.sponsor_contact_id && !sponsors.some((s) => s.id === cf.sponsor_contact_id)) {
      const { data: sp } = await db.from('contacts').select('*').eq('id', cf.sponsor_contact_id).maybeSingle();
      if (sp) sponsors = [sp, ...sponsors];
    }
    const people = [{ c: main, role: 'applicant' }, ...sponsors.map((c) => ({ c, role: 'sponsor' })), ...(joined || []).filter((j) => j.file_role === 'family').map((c) => ({ c, role: 'family' }))].filter((p) => kit.people[p.role]);
    const ids = people.map((p) => p.c.id);
    const { data: qs } = await db.from('client_questionnaires').select('contact_id, status, sent_at, submitted_at, expires_at').in('contact_id', ids).neq('status', 'cancelled').order('sent_at', { ascending: false });
    const lastQ = (id) => (qs || []).find((q) => q.contact_id === id);
    let total = 0, have = 0;
    const rows = people.map(({ c, role }) => {
      const spec = kit.people[role];
      const st = spec.sections.map((k) => { const s = Q.sectionByKey(k); return s && { s, ...Q.sectionState(c, s) }; }).filter(Boolean);
      const missing = st.filter((x) => x.state === 'none' || x.state === 'part');
      total += st.filter((x) => x.state !== 'opt').length; have += st.filter((x) => x.state === 'full').length;
      const q = lastQ(c.id), qOld = q && ['sent', 'in_progress'].includes(q.status) && Date.parse(q.expires_at) < Date.now();
      return `<div style="border:1px solid var(--line,#E4E7EC);border-radius:12px;padding:12px 14px;margin-top:10px">
        <div class="row" style="justify-content:space-between;gap:10px;flex-wrap:wrap"><div><b><a href="#/contacts/${c.id}?tab=known">${esc(c.full_name)}</a></b> <small class="dk-muted">· ${esc(spec.label)}</small><br>
          <small class="dk-muted">${missing.length ? `${missing.length} of ${st.length} sections still missing` : 'Everything asked is on file'}${q ? ` · ${qOld ? 'Link expired' : esc(QSTATE[q.status] || q.status)} (${fmtDate(q.submitted_at || q.sent_at)})` : ''}</small></div>
          <div class="row" style="gap:6px">${q?.status === 'submitted' ? `<a class="btn btn-sm btn-primary" href="#/contacts/${c.id}?tab=known">Review answers</a>` : ''}
          ${can('crm.edit') && missing.length ? `<button class="btn btn-sm btn-gold" data-ask="${c.id}">Ask for what's missing</button>` : ''}</div></div>
        <div class="row" style="gap:5px;flex-wrap:wrap;margin-top:8px">${st.map((x) => { const [i, col, bg, t] = CHIP[x.state];
          return `<span title="${t}${x.of ? ` · ${x.done} of ${x.of} answers` : x.done ? ` · ${x.done} row${x.done === 1 ? '' : 's'}` : ''}" style="font-size:12px;font-weight:600;color:${col};background:${bg};border-radius:99px;padding:2px 9px">${i} ${esc(x.s.title)}</span>`; }).join('')}</div></div>`;
    });
    const noSponsor = !!kit.people.sponsor && !sponsors.length, who = { g5: 'Group of Five member', supervisa: 'host (the child or grandchild in Canada)' }[kit.key] || 'sponsor';
    box.hidden = false;
    box.innerHTML = `<div class="card-h"><h3>Application information · ${esc(kit.title)}</h3><small class="dk-muted">${have} of ${total} sections on file</small></div>
      <div class="card-b" style="padding-top:2px">
        <p class="dk-muted" style="margin:0">What each person must give for the forms${FORMS[kit.key] ? ` (${FORMS[kit.key]})` : ''}. Each person gets their own private link with only what is missing; nothing goes into the file until you review and apply it. Documents to collect are on the case checklist.</p>
        ${rows.join('')}
        ${noSponsor ? `<div class="alert info" style="margin-top:10px">No ${who} is joined to this file yet. Open the client, press <b>Join file</b> and choose the role <b>Sponsor</b>${kit.key === 'g5' ? ' for each member of the group' : ''} (family members 18+: role <b>Family</b>).</div>` : ''}
      </div>`;
    box.querySelectorAll('[data-ask]').forEach((b) => (b.onclick = async () => {
      const p = people.find((x) => x.c.id === b.dataset.ask), spec = kit.people[p.role];
      const pre = spec.sections.filter((k) => { const s = Q.sectionByKey(k); return s && ['none', 'part'].includes(Q.sectionState(p.c, s).state); });
      const { sendQuestionnaire } = await import('./questionnaires.js');
      sendQuestionnaire(p.c, () => draw().catch(fail), { pre, caseId: cs.id, who: spec.label }).catch(fail);
    }));
  };
  await draw();
}
