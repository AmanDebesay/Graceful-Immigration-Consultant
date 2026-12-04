// "What we know" tab on a client: everything known about the client in one place. The profile (with what is still
// unknown), services (each retainer and how it ended), cases with their IRCC numbers, agreements, money, deadlines,
// documents, and every note and logged activity, searchable, with pinned notes first. New notes are added here too.
import { db, state, can, esc, icon, fmtDate, fmtDateTime, staffName, toast, fail } from '../core.js';

const PROFILE = [['full_name', 'Full name'], ['email', 'Email'], ['phone', 'Phone'], ['date_of_birth', 'Date of birth', 'date'], ['citizenship', 'Citizenship'], ['language', 'Language'],
  ['contact_pref', 'Prefers to be contacted by'], ['status_in_canada', 'Status in Canada'], ['address', 'Address'], ['city', 'City'], ['province', 'Province / state'], ['postal_code', 'Postal code'], ['country', 'Country']];
const ACT = { call: 'Call', meeting: 'Meeting', email: 'Email', note: 'Note', sms: 'Text', whatsapp: 'WhatsApp', task: 'Task' };
const CAT = { correspondence: 'Correspondence', decisions: 'IRCC decisions', documents: 'Client documents', forms: 'Forms & submissions', agreements: 'Agreements', representative: 'Representative & consent' };

export async function knownPanel(body, c, { billed = 0, owing = 0, trust = 0, money = (n) => n, openEdit } = {}) {
  const edit = can('crm.edit'), fin = can('finance.view');
  const q = (p) => p.then((r) => r.data || []).catch(() => []);
  const [{ loadJourney, servicesOf, SVC_TYPE }, cases, notes, acts, dls, docs, { AGR_TYPE, agrBadge }] = await Promise.all([
    import('../journey.js'),
    q(db.from('cases').select('id, case_number, title, application_type, status, uci, ircc_file_number, visa_office, submitted_on, decision_on, next_action, next_action_on, description').eq('contact_id', c.id).order('created_at')),
    q(db.from('notes').select('*').eq('contact_id', c.id).order('created_at', { ascending: false })),
    q(db.from('activities').select('id, type, direction, subject, body, outcome, occurred_at, author_id').eq('contact_id', c.id).order('occurred_at', { ascending: false }).limit(500)),
    q(db.from('deadlines').select('title, due_on, owner, done').eq('contact_id', c.id).eq('done', false).order('due_on').limit(20)),
    can('documents.view') ? q(db.from('client_documents').select('category').eq('contact_id', c.id).limit(3000)) : [],
    import('./agreements.js')]);
  const jd = await loadJourney(c.id), svcs = servicesOf(jd), agr = (jd.agr || []).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  if (!body.isConnected) return;

  const unknown = PROFILE.filter(([k]) => !String(c[k] ?? '').trim());
  const val = (k, t) => (t === 'date' ? fmtDate(c[k]) : esc(c[k]));
  const docCount = docs.reduce((m, d) => ((m[d.category] = (m[d.category] || 0) + 1), m), {});
  const feed = [...notes.map((n) => ({ at: n.created_at, kind: 'note', id: n.id, pinned: n.pinned, mine: n.author_id === state.profile.id, who: n.author_id, title: n.pinned ? '📌 Pinned note' : 'Note', text: n.body })),
    ...acts.map((a) => ({ at: a.occurred_at, kind: 'act', who: a.author_id, title: `${ACT[a.type] || a.type}${a.direction ? ' · ' + a.direction : ''}${a.outcome ? ' · ' + a.outcome : ''}`, text: [a.subject, a.body].filter(Boolean).join('\n') }))]
    .filter((x) => String(x.text || '').trim())
    .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || new Date(b.at) - new Date(a.at));

  body.innerHTML = `<style>.kn{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px}.kn h4{margin:0 0 8px;color:var(--navy);display:flex;gap:6px;align-items:center}.kn h4 svg{width:16px;height:16px;color:#B8861F}
      .kn-box{background:#fff;border:1px solid #E6DCC8;border-radius:12px;padding:12px 14px}.kn-kv{display:grid;grid-template-columns:150px 1fr;gap:6px;font-size:13px;padding:3px 0;border-bottom:1px dashed #EEE6D6}.kn-kv span{color:#667085}
      .kn-miss{color:#B54708;font-style:italic}.kn-feed .tl-body .text{white-space:pre-wrap}.kn-wide{grid-column:1/-1}@media (max-width:900px){.kn{grid-template-columns:1fr}}</style>
    <div class="kn">
      <div class="kn-box"><h4>${icon('user')} Profile</h4>
        ${PROFILE.filter(([k]) => String(c[k] ?? '').trim()).map(([k, l, t]) => `<div class="kn-kv"><span>${l}</span><b>${val(k, t)}</b></div>`).join('')}
        ${unknown.length ? `<p class="kn-miss" style="margin:8px 0 0;font-size:12.5px">Not known yet: ${unknown.map(([, l]) => l).join(', ')}.${edit && openEdit ? ' <a href="#" id="knEdit">Add them</a>' : ''}</p>` : ''}</div>
      <div class="kn-box"><h4>${icon('layers')} Services</h4>
        ${svcs.length ? svcs.map((s) => `<div class="kn-kv"><span>Service ${s.n} · ${esc(SVC_TYPE[s.g.type] || s.g.type)}</span><b>${esc(s.g.number)} · ${fmtDate(s.start)} – ${s.end ? `${fmtDate(s.end.on)} <small class="dk-muted">(${esc(s.end.reason)})</small>` : `<span style="color:var(--green)">running</span>${s.g.end_date ? ` · ends ${fmtDate(s.g.end_date)}` : ''}`}</b></div>`).join('')
          : '<p class="dk-muted" style="margin:0">No signed retainer yet.</p>'}
        ${agr.length ? `<h4 style="margin-top:12px">${icon('pen')} Agreements</h4>${agr.map((g) => `<div class="kn-kv"><span>${esc(AGR_TYPE[g.type] || g.type)}</span><b><a href="#/agreements/${g.id}">${esc(g.number)}</a> ${agrBadge(g.status)} ${g.client_signed_at ? 'signed ' + fmtDate(g.client_signed_at) : ''}</b></div>`).join('')}` : ''}</div>
      <div class="kn-box"><h4>${icon('briefcase')} Cases & IRCC numbers</h4>
        ${cases.length ? cases.map((k) => `<div style="margin-bottom:10px"><a href="#/cases/${k.id}"><b>${esc(k.case_number)}</b></a> · ${esc(k.title || k.application_type || '')} · <b>${esc(String(k.status || '').replace(/_/g, ' '))}</b>
          ${[['UCI', k.uci], ['Application no.', k.ircc_file_number], ['Visa office', k.visa_office], ['Submitted', k.submitted_on && fmtDate(k.submitted_on)], ['Decision', k.decision_on && fmtDate(k.decision_on)], ['Next', k.next_action && `${k.next_action}${k.next_action_on ? ' · ' + fmtDate(k.next_action_on) : ''}`]]
            .filter(([, v]) => v).map(([l, v]) => `<div class="kn-kv"><span>${l}</span><b>${esc(v)}</b></div>`).join('')}
          ${k.description ? `<div class="dk-muted" style="font-size:12.5px;margin-top:4px;white-space:pre-wrap">${esc(k.description)}</div>` : ''}</div>`).join('') : '<p class="dk-muted" style="margin:0">No case yet.</p>'}</div>
      <div class="kn-box">
        ${fin ? `<h4>${icon('coins')} Money</h4><div class="kn-kv"><span>Total billed</span><b>${money(billed)}</b></div><div class="kn-kv"><span>Balance owing</span><b ${owing > 0 ? 'style="color:var(--red)"' : ''}>${money(owing)}</b></div><div class="kn-kv"><span>Held in the client account</span><b>${money(trust)}</b></div>` : ''}
        <h4 style="margin-top:${fin ? 12 : 0}px">${icon('calendar')} Open deadlines</h4>
        ${dls.length ? dls.map((x) => `<div class="kn-kv"><span>${fmtDate(x.due_on)}</span><b>${esc(x.title)} <small class="dk-muted">(${x.owner === 'client' ? 'client acts' : x.owner === 'ircc' ? 'waiting for IRCC' : 'we act'})</small></b></div>`).join('') : '<p class="dk-muted" style="margin:0">None.</p>'}
        ${can('documents.view') ? `<h4 style="margin-top:12px">${icon('folder')} Documents</h4>${Object.keys(docCount).length ? Object.entries(docCount).map(([k, n]) => `<div class="kn-kv"><span>${esc(CAT[k] || k)}</span><b>${n}</b></div>`).join('') : '<p class="dk-muted" style="margin:0">None yet.</p>'}` : ''}</div>
      <div class="kn-box kn-wide"><h4>${icon('note')} Notes & history <small class="dk-muted" style="font-weight:400">${feed.length} entr${feed.length === 1 ? 'y' : 'ies'} · pinned first</small></h4>
        ${edit ? `<textarea class="input" id="knNote" rows="3" placeholder="Add what we know: facts, advice given, what the client told you, family details…"></textarea>
          <div class="row" style="justify-content:space-between;margin:8px 0 12px"><label class="check" style="margin:0"><input type="checkbox" id="knPin"><span>Pin it to the top</span></label><button class="btn btn-primary btn-sm" id="knSave">Save note</button></div>` : ''}
        <input class="input" id="knQ" placeholder="Search the notes and history…" style="margin-bottom:10px">
        <div class="timeline kn-feed" id="knFeed"></div></div>
    </div>`;
  const $ = (s) => body.querySelector(s);
  const draw = () => {
    const words = $('#knQ').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = feed.filter((x) => words.every((w) => `${x.title} ${x.text}`.toLowerCase().includes(w)));
    $('#knFeed').innerHTML = list.map((x) => `<div class="tl"><div class="tl-dot">${icon(x.kind === 'note' ? 'note' : 'pulse')}</div><div class="tl-body">
      <div class="meta">${esc(x.title)} · ${esc(staffName(x.who))} · ${fmtDateTime(x.at)}${x.kind === 'note' && (x.mine || state.profile.role === 'owner') ? ` · <a href="#" data-pin="${x.id}">${x.pinned ? 'Unpin' : 'Pin'}</a>` : ''}</div>
      <div class="text">${esc(x.text)}</div></div></div>`).join('') || `<div class="empty">${words.length ? 'Nothing matches.' : 'No notes yet.'}</div>`;
  };
  draw();
  $('#knQ').oninput = draw;
  $('#knEdit')?.addEventListener('click', (e) => { e.preventDefault(); openEdit(); });
  $('#knFeed').onclick = async (e) => {
    const a = e.target.closest('[data-pin]'); if (!a) return; e.preventDefault();
    const n = feed.find((x) => x.id === a.dataset.pin);
    const { error } = await db.from('notes').update({ pinned: !n.pinned }).eq('id', n.id);
    if (error) return fail(error);
    knownPanel(body, c, { billed, owing, trust, money, openEdit });
  };
  $('#knSave')?.addEventListener('click', async () => {
    const text = $('#knNote').value.trim(); if (!text) return;
    const { error } = await db.from('notes').insert({ contact_id: c.id, author_id: state.profile.id, body: text, pinned: $('#knPin').checked });
    if (error) return fail(error);
    toast('Saved to What we know'); knownPanel(body, c, { billed, owing, trust, money, openEdit });
  });
}
