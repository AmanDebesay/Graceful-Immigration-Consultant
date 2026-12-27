// Video Scripts: the owner writes what the marketing team member's video is about: the MAIN MESSAGE, the QUESTIONS
// the video must answer (any number), and one free text body she organizes into the video herself.
// The dashboard shows it as a formal document on the letterhead, makes the PDF (the same page you preview, so
// Tigrinya, Amharic and Arabic text print correctly) and saves it, with any images and videos, in OneDrive:
// Graceful Marketing / Video Scripts / <VS-number> <title>. Publishing gives her a task and adds it to the content plan.
// The marketing person (marketing.edit) also writes her own scripts, edits and deletes them, and posts them for approval;
// the owner or the office admin (marketing.approve) clicks Approve and she is notified (bell, pop-up, banner on the script).
import { db, state, can, esc, icon, fmtDate, modal, confirmBox, toast, fail, callFn, rpc, timeAgo } from '../core.js';
import { thread as dcThread, counts as dcCounts, badge as dcBadge } from '../discussion.js';

const TYPES = [['short', 'Short video (TikTok / Reels / Shorts)'], ['reel', 'Reel'], ['long', 'Long video (YouTube)'], ['story', 'Story'], ['live', 'Live'], ['ad', 'Ad']];
const TYPE = Object.fromEntries(TYPES);
const PLATFORMS = ['TikTok', 'Instagram', 'Facebook', 'YouTube', 'WhatsApp status', 'LinkedIn'];
const LANGS = ['English', 'Tigrinya', 'Amharic', 'Arabic', 'English + Tigrinya', 'English + Amharic'];
const ST = { draft: ['Draft', 'b-gold'], review: ['Waiting for approval', 'b-red'], ready: ['With marketing', 'b-navy'], filming: ['Filming', 'b-blue'], editing: ['Editing', 'b-blue'], done: ['Done', 'b-GREEN'] };
const LOGO = '../public/img/logo-emblem.png';
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const staffName = (id) => state.staff.find((x) => x.id === id)?.full_name || '';
const writer = () => can('marketing.approve');   // approves, publishes to marketing, manages the office's files
const author = () => writer() || can('marketing.edit');   // can write a script
// Files are kept in three sections (each its own OneDrive sub-folder); files from before the sections follow who uploaded them.
const SEC = {
  brief: { t: 'From the office', d: 'Reference images, logos and examples for this video', ic: 'briefcase' },
  work: { t: 'Raw footage & drafts', d: 'Clips, voice-overs and rough cuts while the video is being made', ic: 'camera' },
  final: { t: 'Marketing’s version', d: 'The video, PDF or text you send for approval. When it is ready, click “Send for approval” at the top', ic: 'award' },
};
const secOf = (m) => m.section || (state.staff.find((x) => x.id === m.uploaded_by)?.role === 'marketing' ? 'work' : 'brief');
const canPut = (k) => writer() || k !== 'brief';
const fsize = (n) => (n ? (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB') : '');
const initials = (id) => (staffName(id) || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
let orgCache = null;
const org = async () => (orgCache = orgCache || (await db.from('org_settings').select('business_name, rcic_name, licence_number, phone, email, address').eq('id', 1).single()).data || {});

/** The formal script document (letterhead). Used for the preview and, as is, for the PDF. */
export function scriptDoc(s, o, media = []) {
  const e = esc, nl = (t) => e(t || '').replace(/\n/g, '<br>');
  const qs = (s.questions || []).map((q) => String(q || '').trim()).filter(Boolean);
  return `<div class="vs-doc">
    <style>
      .vs-doc{font-family:Georgia,'Times New Roman',serif;color:#1C2333;font-size:13.5px;line-height:1.6;background:#fff}
      .vs-doc *{box-sizing:border-box}
      .vs-lh{display:flex;gap:16px;align-items:center;padding-bottom:12px;border-bottom:3px solid #D6A23A}
      .vs-lh img{width:74px;height:74px;object-fit:contain}
      .vs-lh h1{margin:0;font-size:24px;color:#0B2A5C;letter-spacing:.02em}.vs-lh .sub{font-size:11px;letter-spacing:.2em;color:#B8861F;font-family:Arial,sans-serif;font-weight:700;text-transform:uppercase}
      .vs-lh .ct{margin-left:auto;text-align:right;font-family:Arial,sans-serif;font-size:11px;color:#475467;line-height:1.55}
      .vs-title{margin:18px 0 12px;display:flex;align-items:flex-end;gap:12px}
      .vs-title .k{font-family:Arial,sans-serif;font-size:11px;font-weight:700;letter-spacing:.22em;color:#B8861F}
      .vs-title h2{margin:2px 0 0;font-size:26px;color:#0B2A5C;line-height:1.2}
      .vs-title .no{margin-left:auto;text-align:right;font-family:Arial,sans-serif;font-size:11.5px;color:#475467;white-space:nowrap}
      .vs-grid{display:grid;grid-template-columns:repeat(4,1fr);border:1px solid #E3DCCD;border-radius:8px;overflow:hidden;margin-bottom:16px;font-family:Arial,sans-serif}
      .vs-grid div{padding:8px 12px;border-right:1px solid #EFE6D2}.vs-grid div:last-child{border-right:0}
      .vs-grid span{display:block;font-size:9.5px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#9A7420}.vs-grid b{font-size:13px;color:#0B2A5C}
      .vs-main{border:2px solid #D6A23A;border-radius:12px;background:linear-gradient(180deg,#FFF8E8,#FFF3D6);padding:16px 20px;margin:0 0 16px;page-break-inside:avoid;break-inside:avoid}
      .vs-main .vs-l{color:#93370D}.vs-main .vs-b{font-size:18px;font-weight:700;color:#0B2A5C;line-height:1.45}
      .vs-l{font-family:Arial,sans-serif;font-size:10.5px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:#9A7420;margin-bottom:6px}
      .vs-q{border:1px solid #D9E1EE;border-left:4px solid #0B2A5C;border-radius:10px;background:#F6F8FC;padding:12px 18px;margin:0 0 16px;page-break-inside:avoid;break-inside:avoid}
      .vs-q .vs-l{color:#0B2A5C}.vs-q ol{margin:0;padding-left:22px}.vs-q li{margin:0 0 6px;font-size:14px;font-weight:600;color:#1C2333}
      .vs-h{font-family:Arial,sans-serif;font-size:11px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:#0B2A5C;margin:18px 0 8px;border-bottom:1px solid #E3DCCD;padding-bottom:4px}
      .vs-body{white-space:normal;font-size:13.5px}.vs-body p{margin:0 0 10px}
      .vs-box{border:1px solid #E3DCCD;border-left:4px solid #8A94A6;border-radius:8px;background:#FBFAF7;padding:10px 14px;margin:16px 0 12px;font-size:12px;page-break-inside:avoid;break-inside:avoid}
      .vs-law li{margin:0 0 3px 16px}
      .vs-media{font-family:Arial,sans-serif;font-size:12px}.vs-media li{margin:0 0 3px 16px}
      .vs-sign{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:22px;font-family:Arial,sans-serif;font-size:11px;color:#475467;page-break-inside:avoid}
      .vs-sign div{border-top:1px solid #9AA3B2;padding-top:5px}
    </style>
    <div class="vs-lh"><img src="${LOGO}" alt="" crossorigin="anonymous"><div><h1>${e(o.business_name || 'Graceful Immigration Consultant Inc.')}</h1><div class="sub">Guide · Support · Belong</div></div>
      <div class="ct">${e(o.address || '')}<br>${e(o.phone || '')} · ${e(o.email || '')}<br>gracefulimmigration.ca<br>${e(o.rcic_name || '')}, RCIC-IRB · CICC Licence ${e(o.licence_number || '')}</div></div>
    <div class="vs-title"><div><div class="k">Video script</div><h2>${e(s.title || 'Untitled')}</h2></div><div class="no"><b>${e(s.number || '')}</b><br>${fmtDate(s.created_at || new Date())}</div></div>
    <div class="vs-grid"><div><span>Platforms</span><b>${e((s.platforms || []).join(', ') || '—')}</b></div><div><span>Language</span><b>${e(s.language || '—')}</b></div>
      <div><span>For</span><b>${e(staffName(s.assignee_id) || '—')}</b></div><div><span>Due</span><b>${s.due_date ? fmtDate(s.due_date) : '—'}</b></div></div>
    <div class="vs-main"><div class="vs-l">Main message · the one thing viewers must remember</div><div class="vs-b">${nl(s.main_message) || '<span style="color:#9AA3B2">Write the main message</span>'}</div></div>
    ${qs.length ? `<div class="vs-q"><div class="vs-l">Questions the video must answer</div><ol>${qs.map((q) => `<li>${e(q)}</li>`).join('')}</ol></div>` : ''}
    ${String(s.body || '').trim() ? `<div class="vs-h">Content: everything to use (organize it into the video)</div><div class="vs-body">${String(s.body).trim().split(/\n{2,}/).map((pp) => `<p>${nl(pp)}</p>`).join('')}</div>` : ''}
    ${media.length ? `<div class="vs-h">Files for this video (in OneDrive)</div><ul class="vs-media">${media.map((m) => `<li>${e(m.name)}${m.note ? ` — ${e(m.note)}` : ''}</li>`).join('')}</ul>` : ''}
    <div class="vs-box"><div class="vs-l">Before posting · CICC advertising rules</div><ul class="vs-law">
      <li>No promises or guarantees of approval, visas, jobs or outcomes.</li><li>Information must be accurate and current; no misleading “limited time” claims.</li>
      <li>Show the consultant’s name, “RCIC” and CICC licence number where required.</li><li>No client stories, photos or testimonials without the client’s written consent.</li>
      <li>End with how to reach us: gracefulimmigration.ca or (403) 915-4230.</li>
      <li>Review and translate the script, put your video or PDF in “Marketing’s version” (or type your text), then click “Send for approval”. Post only after it is approved.</li></ul></div>
    <div class="vs-sign"><div>Approved by ${e(o.rcic_name || 'RCIC')}, RCIC-IRB</div><div>Received by ${e(staffName(s.assignee_id) || 'marketing')}</div></div>
  </div>`;
}

let libP = null;
const loadLib = () => (libP = libP || new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
  sc.onload = () => ok(window.html2pdf); sc.onerror = () => { libP = null; no(new Error('Could not load the PDF maker. Check your connection.')); }; document.head.appendChild(sc); }));
const fileName = (s) => `${s.number} ${String(s.title || 'Script').replace(/[\\/:*?"<>|]+/g, ' ').trim()} - Script.pdf`;
/** The PDF of the script (jsPDF document), made from the letterhead page with page numbers and company footer. */
export async function makePdf(s, media = []) {
  const [h2p, o] = await Promise.all([loadLib(), org()]);
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:740px;background:#fff;padding:0';
  host.innerHTML = scriptDoc(s, o, media);
  document.body.appendChild(host);
  try {
    await Promise.all([...host.querySelectorAll('img')].map((im) => (im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = r; }))));
    const pdf = await h2p().set({ margin: [12, 12, 16, 12], image: { type: 'jpeg', quality: 0.95 }, html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' },
      jsPDF: { unit: 'mm', format: 'letter', orientation: 'portrait' }, pagebreak: { mode: ['css', 'legacy'], avoid: ['.vs-box', '.vs-main', '.vs-q', '.vs-sign', '.vs-grid', '.vs-body p'] } }).from(host.firstElementChild).toPdf().get('pdf');
    const n = pdf.internal.getNumberOfPages(), W = pdf.internal.pageSize.getWidth(), H = pdf.internal.pageSize.getHeight();
    for (let i = 1; i <= n; i++) {
      pdf.setPage(i); pdf.setDrawColor(214, 162, 58); pdf.line(12, H - 11, W - 12, H - 11);
      pdf.setFontSize(7.5); pdf.setTextColor(102, 112, 133);
      pdf.text(`${o.business_name || 'Graceful Immigration Consultant Inc.'} · ${o.phone || ''} · gracefulimmigration.ca · Internal production document`, 12, H - 7);
      pdf.text(`${s.number} · Page ${i} of ${n}`, W - 12, H - 7, { align: 'right' });
    }
    pdf.setProperties({ title: `${s.number} ${s.title}`, author: o.business_name || 'Graceful Immigration Consultant Inc.', subject: 'Video script' });
    return pdf;
  } finally { host.remove(); }
}

export async function render(el, [id] = []) {
  if (id) return editor(el, id);
  let filter = sessionStorage.getItem('gi_vs_f') || 'all';
  el.innerHTML = `<div class="toolbar"><div class="seg" id="f">${[['all', 'All'], ['draft', 'Drafts'], ['review', 'Waiting for approval'], ['active', 'With marketing'], ['done', 'Done']].filter(([k]) => author() || k !== 'draft').map(([k, l]) => `<button data-k="${k}">${l}</button>`).join('')}</div>
    <div class="grow"></div>${author() ? `<button class="btn btn-gold" id="new">${icon('plus')} New video script</button>` : ''}</div>
    <div class="alert info">${writer() ? 'Write a script, attach images or videos, and publish it to your marketing person. Each script is a formal PDF on the letterhead, saved with its files in OneDrive (Graceful Marketing › Video Scripts).' : (author() ? 'Write your own scripts with “New video script”, or open one from the office. When yours is ready, click “Post for approval”: the office approves it and you are notified. Open a script to edit it, download the PDF, add your files and update your progress.' : 'Scripts from the office for your videos. Open one to read it, download the PDF, add your files and update your progress.')}</div>
    <div id="list"><div class="loading"><div class="spin"></div></div></div>${CSS}`;
  el.querySelector('#new')?.addEventListener('click', async () => {
    const mk = writer() ? state.staff.find((x) => x.active && x.role === 'marketing') : state.profile;
    const { data, error } = await db.from('video_scripts').insert({ scenes: [], questions: [''], assignee_id: mk?.id || null, due_date: new Date(Date.now() + 3 * 864e5).toLocaleDateString('en-CA') }).select('id').single();
    if (error) return fail(error); location.hash = `#/scripts/${data.id}`;
  });
  let dcPaint = null, rows = [], postSt = {};
  const draw = async () => {
    el.querySelectorAll('#f button').forEach((b) => b.classList.toggle('on', b.dataset.k === filter));
    let q = db.from('video_scripts').select('id, number, title, platforms, due_date, assignee_id, status, main_message, questions, pdf_saved_at, updated_at, approved_at, posted_at, posted_on, created_by, content_post_id, video_script_media(*)').order('created_at', { ascending: false }).limit(300);
    if (filter === 'draft') q = q.eq('status', 'draft'); else if (filter === 'review') q = q.eq('status', 'review'); else if (filter === 'active') q = q.in('status', ['ready', 'filming', 'editing']); else if (filter === 'done') q = q.eq('status', 'done');
    const { data, error } = await q;
    const box = el.querySelector('#list');
    if (error) { box.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
    const pids = data.map((s) => s.content_post_id).filter(Boolean);
    const { data: cps } = pids.length ? await db.from('content_posts').select('id, status').in('id', pids) : { data: [] };
    const cpSt = Object.fromEntries((cps || []).map((c) => [c.id, c.status]));
    rows = data; postSt = cpSt;
    box.innerHTML = data.length ? `<div class="vs-cards">${data.map((s) => { const nq = (s.questions || []).filter((x) => String(x || '').trim()).length, late = s.due_date && s.status !== 'done' && s.due_date < new Date().toLocaleDateString('en-CA');
      const posted = isPosted(s, cpSt), mayPost = writer() || (can('marketing.edit') && (s.created_by === state.profile.id || s.assignee_id === state.profile.id));
      return `<a class="card vs-card${posted ? ' posted' : ''}${s.status === 'done' ? ' done' : ''}" href="#/scripts/${s.id}"><div class="card-b"><div class="vs-ct"><span class="vs-no">${esc(s.number)}</span><span class="badge ${s.status === 'done' ? 'vs-done-b' : ST[s.status][1]}">${s.status === 'done' ? '✅ ' : ''}${ST[s.status][0]}</span>${posted ? '<span class="badge b-GREEN">✅ Posted</span>' : postedCount(s) ? `<span class="badge b-AMBER">Posted on ${postedCount(s)} of ${(s.platforms || []).length}</span>` : s.approved_at ? '<span class="badge b-GREEN">✅ Script approved</span>' : ''}</div>
        <h4>${esc(s.title)}</h4>${s.main_message ? `<p class="vs-mm">${esc(s.main_message.length > 140 ? s.main_message.slice(0, 140) + '…' : s.main_message)}</p>` : ''}
        <div class="vs-meta"><span>${icon('note')} ${nq} question${nq === 1 ? '' : 's'}</span><span class="vs-dc" data-dc="${s.id}"></span>${(() => { const ms = s.video_script_media || [], n = (k) => ms.filter((m) => secOf(m) === k).length;
          return `<span title="From the office · Raw footage & drafts · Marketing’s version">${icon('folder')} ${ms.length ? `${n('brief')} · ${n('work')} · ${n('final')}` : '0 files'}</span>${n('final') ? `<span style="color:#067647;font-weight:700">${icon('award')} Version in</span>` : ''}`; })()}</div>
        <div class="vs-meta"><span>${icon('user')} ${esc(staffName(s.assignee_id) || 'Unassigned')}</span><span style="${late ? 'color:#B42318;font-weight:700' : ''}">${icon('calendar')} ${s.due_date ? 'Due ' + fmtDate(s.due_date, { month: 'short', day: 'numeric' }) : 'No due date'}</span>${s.pdf_saved_at ? `<span style="color:#067647">${icon('check')} PDF in OneDrive</span>` : ''}</div>
        ${(s.platforms || []).length ? postedBlock(s, mayPost)
          : mayPost ? `<div class="vs-post" data-post="${s.id}"><button type="button" data-v="0" class="${posted ? '' : 'on'}">Not posted</button><button type="button" data-v="1" class="${posted ? 'on' : ''}">✓ Posted</button></div>`
          : `<div class="vs-post ro"><span class="${posted ? 'on' : ''}">${posted ? '✓ Posted' : 'Not posted'}</span></div>`}</div></a>`; }).join('')}</div>`
      : `<div class="card"><div class="empty">${icon('video')}<div>${filter === 'all' ? 'No video scripts yet.' : 'Nothing here.'}</div></div></div>`;
    dcPaint?.();
  };
  dcPaint = async () => { const ids = [...el.querySelectorAll('[data-dc]')].map((x) => x.dataset.dc); const cs = await dcCounts('script', ids).catch(() => ({}));
    el.querySelectorAll('[data-dc]').forEach((x) => { const c = cs[x.dataset.dc]; x.innerHTML = c?.total ? dcBadge(c) : ''; }); };
  el.querySelector('#list').addEventListener('click', async (e) => {
    const chip = e.target.closest('[data-pf]');
    if (chip || e.target.closest('.vs-where')) {
      e.preventDefault(); e.stopPropagation(); if (!chip) return;
      if (e.target.closest('[data-open]')) return window.open(e.target.closest('[data-open]').dataset.open, '_blank', 'noopener');
      const s = rows.find((x) => x.id === chip.closest('[data-where]').dataset.where);
      if (chip.dataset.may !== '1') { const u = s.posted_on?.[chip.dataset.pf]?.url; if (u) window.open(u, '_blank', 'noopener'); return; }
      return editPosted(s, chip.dataset.pf, postSt[s.content_post_id], draw);
    }
    const b = e.target.closest('[data-post] button'); if (!b && !e.target.closest('.vs-post')) return;
    e.preventDefault(); e.stopPropagation(); if (!b || b.disabled || b.classList.contains('on')) return;
    const s = rows.find((x) => x.id === b.closest('[data-post]').dataset.post), on = b.dataset.v === '1', cp = postSt[s.content_post_id];
    b.closest('[data-post]').querySelectorAll('button').forEach((x) => (x.disabled = true));
    const { error } = await db.from('video_scripts').update({ posted_at: on ? new Date().toISOString() : null }).eq('id', s.id);
    if (error) { fail(error); return draw(); }
    // Keep the Marketing content plan in step (posted once approved; back to approved if the owner undoes it)
    if (s.content_post_id && on && cp === 'approved') await db.from('content_posts').update({ status: 'posted' }).eq('id', s.content_post_id);
    if (s.content_post_id && !on && cp === 'posted' && writer()) await db.from('content_posts').update({ status: 'approved' }).eq('id', s.content_post_id);
    toast(on ? 'Marked as posted' : 'Marked as not posted'); draw();
  });
  el.querySelector('#f').onclick = (e) => { const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return; filter = k; sessionStorage.setItem('gi_vs_f', k); draw(); };
  draw();
}

// Approval status on top of a script, so it is clear to everyone.
function reviewBanner(s, A, me) {
  const by = staffName(s.approved_by) || 'the office', who = staffName(s.created_by) || 'Your marketing person', note = s.review_note ? `<div style="margin-top:4px">“${esc(s.review_note)}”</div>` : '';
  if (s.approved_at) return `<div class="alert" style="background:#ECFDF3;border:1px solid #ABEFC6;color:#067647;font-size:14.5px;margin-bottom:12px"><b>✅ Script approved by ${esc(by)}</b> on ${fmtDate(s.approved_at)}.${A ? '' : ' Go ahead: make it, then send your version (video, text or PDF) for approval with <b>Send for approval</b>. Post it only after it is approved.'}${note}</div>`;
  if (s.status === 'review') return A
    ? `<div class="alert" style="background:#FFF6E0;border:1px solid #F5D78E;color:#7A4D00;font-size:14.5px;margin-bottom:12px"><b>${esc(who)} posted this script for your approval.</b> Read it, then click <b>Approve</b> (they are notified at once) or <b>Ask for changes</b>.</div>`
    : `<div class="alert" style="background:#FFF6E0;border:1px solid #F5D78E;color:#7A4D00;font-size:14.5px;margin-bottom:12px"><b>⏳ Waiting for approval.</b> You will be notified as soon as the office approves it.</div>`;
  if (s.status === 'draft' && s.review_note && s.review_at) return `<div class="alert" style="background:#FEF3F2;border:1px solid #FECDCA;color:#B42318;font-size:14.5px;margin-bottom:12px"><b>✏️ Changes asked</b> ${timeAgo(s.review_at)}.${note}${!A && s.created_by === me ? '<div style="margin-top:4px">Make the changes, then click “Post for approval” again.</div>' : ''}</div>`;
  return '';
}

// Where the video stands, on top of the script. Marketing sends numbered versions (video, text or PDF);
// the RCIC approves one or comments what to change, and marketing sends the next version.
function videoBanner(s, P, A, M, V, mayS, unsent = []) {
  const box = (bg, bd, c, html) => `<div class="alert" style="background:${bg};border:1px solid ${bd};color:${c};font-size:14.5px;margin-bottom:12px">${html}</div>`;
  const last = V[V.length - 1], who = esc(staffName(s.assignee_id) || 'Your marketing person');
  const sendBtn = (label) => mayS ? `<button class="btn btn-sm btn-gold" data-send>${icon('bell')} ${label}</button>` : '';
  const row = (html, btns = '') => `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><div style="flex:1;min-width:220px">${html}</div>${btns}</div>`;
  if (P?.status === 'posted' || s.posted_at) return box('#ECFDF3', '#ABEFC6', '#067647', `<b>✅ Approved and posted.</b>${last ? ` Version ${last.version}.` : ''}`);
  if (last && !last.decision) return A
    ? box('#FFF6E0', '#F5D78E', '#7A4D00', `${row(`<b>📨 ${esc(staffName(last.submitted_by) || 'Marketing')} sent version ${last.version} for your approval</b> ${timeAgo(last.submitted_at)}. Check it below, then approve it or comment what to change. They are notified at once.`,
        `<button class="btn btn-sm btn-gold" id="vok">${icon('check')} Approve</button><button class="btn btn-sm" id="vno">${icon('pen')} Comment &amp; ask for changes</button>`)}${versionBody(last, M)}`)
    : box('#FFF6E0', '#F5D78E', '#7A4D00', `<b>⏳ Version ${last.version} is waiting for the RCIC’s approval.</b> Do not post it yet: you are notified as soon as it is approved or a change is asked.${versionBody(last, M)}`);
  if (unsent.length) {
    const up = staffName(unsent[0].uploaded_by) || 'Marketing', chips = `<div class="vs-vfiles" style="margin-top:8px">${unsent.map((m) => `<button type="button" class="vs-vf" data-vpv="${m.id}">${icon(/^video/.test(m.mime || '') ? 'video' : 'file')} ${esc(m.name)}</button>`).join('')}</div>`;
    return A
      ? box('#FFF6E0', '#F5D78E', '#7A4D00', `${row(`<b>📥 ${esc(up)} put ${unsent.length === 1 ? 'a file' : unsent.length + ' files'} in Marketing’s version</b> ${timeAgo(unsent[unsent.length - 1].created_at)}, without clicking Send for approval. Watch ${unsent.length === 1 ? 'it' : 'them'}, then approve or comment: it is recorded as version ${(last?.version || 0) + 1} and ${esc(up)} is notified.`,
          `<button class="btn btn-sm btn-gold" data-rv>${icon('check')} Approve or comment</button>`)}${chips}`)
      : box('#EEF2F8', '#C9D4E6', '#0B2A5C', `${row(`<b>📤 You put ${unsent.length === 1 ? 'a file' : unsent.length + ' files'} in Marketing’s version but haven’t sent ${unsent.length === 1 ? 'it' : 'them'}.</b> When your version is ready, click <b>Send for approval</b>.`, sendBtn('Send for approval'))}${chips}`);
  }
  if (last?.decision === 'approved') return box('#ECFDF3', '#ABEFC6', '#067647', row(`<b>✅ Version ${last.version} approved</b>${last.decided_by ? ` by ${esc(staffName(last.decided_by))}` : ''} ${timeAgo(last.decided_at)}.${A ? '' : ' You can post it now, then switch the card to <b>Posted</b>.'}${last.decision_note ? `<div style="margin-top:4px">“${esc(last.decision_note)}”</div>` : ''}`, sendBtn('Send a new version')));
  if (last?.decision === 'changes') return box('#FEF3F2', '#FECDCA', '#B42318', row(`<b>✏️ Changes asked on version ${last.version}</b> ${timeAgo(last.decided_at)}.<div style="margin-top:4px;white-space:pre-wrap">“${esc(last.decision_note || '')}”</div>${A ? `<div style="margin-top:4px">${who} is fixing it and will send version ${last.version + 1}.</div>` : `<div style="margin-top:4px">Fix it, then send version ${last.version + 1}.</div>`}`, sendBtn(`Send version ${last.version + 1}`)));
  // Before the first version (a video put in the old "Final video" may already be waiting)
  if (P?.status === 'for_approval') return A
    ? box('#FFF6E0', '#F5D78E', '#7A4D00', row(`<b>🎬 The finished video is waiting for your approval.</b> Watch it in <b>Marketing’s version</b> below, then approve it or comment what to change.`,
        `<button class="btn btn-sm btn-gold" id="lok">${icon('check')} Approve</button><button class="btn btn-sm" id="lno">${icon('pen')} Comment &amp; ask for changes</button>`))
    : box('#FFF6E0', '#F5D78E', '#7A4D00', '<b>⏳ Your video is waiting for the RCIC’s approval.</b> Do not post it yet.');
  if (P?.status === 'approved') return box('#ECFDF3', '#ABEFC6', '#067647', `<b>✅ Video approved.</b>${A ? '' : ' You can post it now.'}`);
  return A
    ? box('#EEF2F8', '#C9D4E6', '#0B2A5C', `<b>📤 Published to ${who}${s.published_at ? ` on ${fmtDate(s.published_at)}` : ''}.</b> They review and translate it and send their version (video, text or PDF). You are notified to approve it or comment.`)
    : box('#EEF2F8', '#C9D4E6', '#0B2A5C', row(`<b>🎬 Your turn.</b><ol style="margin:6px 0 0 18px;padding:0"><li>Read the script and ask anything in <b>Comments</b>.</li><li>Translate it and make the video.</li><li>Put the video or PDF in <b>Marketing’s version</b> (Files), and/or type your text.</li><li>Click <b>Send for approval</b>. Post only after it is approved.</li></ol>`, sendBtn('Send for approval')));
}
// One version: the text, the files and the note sent with it.
function versionBody(v, M) {
  const files = (v.media_ids || []).map((mid) => M.find((m) => m.id === mid)).filter(Boolean);
  return `<div class="vs-ver">${v.note ? `<div class="vs-vnote">💬 ${esc(v.note)}</div>` : ''}
    ${files.length ? `<div class="vs-vfiles">${files.map((m) => `<button type="button" class="vs-vf" data-vpv="${m.id}">${icon(/^video/.test(m.mime || '') ? 'video' : 'file')} ${esc(m.name)}</button>`).join('')}</div>` : ''}
    ${v.text ? `<div class="vs-vtext">${esc(v.text)}</div>` : ''}</div>`;
}
function versionsCard(V, M) {
  if (!V.length) return '';
  const badge = (v) => v.decision === 'approved' ? '<span class="badge b-GREEN">Approved</span>' : v.decision === 'changes' ? '<span class="badge b-red">Changes asked</span>' : '<span class="badge b-gold">Waiting for approval</span>';
  return `<details class="card vs-vers" style="margin-bottom:14px"><summary class="card-h"><h3>${icon('layers')} Versions sent (${V.length})</h3><small class="dk-muted">every version, with the RCIC’s comments</small></summary><div class="card-b">
    ${[...V].reverse().map((v) => `<div class="vs-vrow"><div class="row" style="gap:8px;align-items:center;flex-wrap:wrap"><b>Version ${v.version}</b>${badge(v)}<small class="dk-muted">sent by ${esc(staffName(v.submitted_by) || '?')} ${fmtDate(v.submitted_at)}</small></div>
      ${versionBody(v, M)}${v.decision ? `<div class="vs-vdec ${v.decision}"><b>${v.decision === 'approved' ? '✅ Approved' : '✏️ Changes asked'}</b> by ${esc(staffName(v.decided_by) || '?')} ${fmtDate(v.decided_at)}${v.decision_note ? `<div style="white-space:pre-wrap">“${esc(v.decision_note)}”</div>` : ''}</div>` : ''}</div>`).join('')}</div></details>`;
}

const isPosted = (s, cpSt) => !!s.posted_at || cpSt[s.content_post_id] === 'posted';
const postedCount = (s) => (s.platforms || []).filter((p) => s.posted_on?.[p]).length;
const PF_COLOR = { TikTok: '#111111', Instagram: '#C13584', Facebook: '#1877F2', YouTube: '#FF0000' };
const safeUrl = (u) => /^https?:\/\//i.test(String(u || '')) ? String(u) : '';

/** "Where it's posted": one chip per platform, ticked and linked once posted. */
function postedBlock(s, may) {
  const pl = s.platforms || [], n = postedCount(s);
  return `<div class="vs-where" data-where="${s.id}"><div class="vs-wh"><span>Where it's posted</span><b class="${n === pl.length ? 'all' : n ? 'some' : ''}">${n === pl.length ? '✓ Everywhere' : `${n} of ${pl.length}`}</b></div>
    <div class="vs-wc">${pl.map((p) => { const d = s.posted_on?.[p], url = safeUrl(d?.url);
      return `<button type="button" class="vs-pfc${d ? ' on' : ''}" style="--pc:${PF_COLOR[p] || '#0B2A5C'}" data-pf="${esc(p)}" data-may="${may ? 1 : 0}" title="${d ? `Posted on ${esc(p)}${d.at ? ' · ' + fmtDate(d.at.slice(0, 10), { month: 'short', day: 'numeric' }) : ''}${url ? ' · click the arrow to open the post' : ''}` : `Not posted on ${esc(p)} yet`}${may ? ' · click to change' : ''}">
        ${d ? '✓' : '○'} ${esc(p)}${url ? `<span class="vs-go" data-open="${esc(url)}" title="Open the post">↗</span>` : ''}</button>`; }).join('')}</div></div>`;
}

/** Mark one platform posted (with the link) or not posted. Keeps posted_at and the Marketing plan in step. */
function editPosted(s, p, cp, after) {
  const d = s.posted_on?.[p];
  modal({ title: `${s.number} · ${p}`, icon: 'video', body: `<p style="margin:0 0 10px">Is <b>“${esc(s.title)}”</b> posted on <b>${esc(p)}</b>?</p>
      <div class="field"><label>Link to the post on ${esc(p)} (optional)</label><input class="input" id="pfUrl" type="url" placeholder="https://…" value="${esc(d?.url || '')}"></div>
      <div class="field"><label>Posted on</label><input class="input" id="pfAt" type="date" value="${esc((d?.at || new Date().toISOString()).slice(0, 10))}"></div>`,
    actions: [{ label: 'Cancel' }, ...(d ? [{ label: 'Not posted', cls: 'btn-danger', onClick: () => save(null) }] : []), { label: d ? 'Save' : `✓ Posted on ${p}`, cls: 'btn-gold', onClick: (m) => {
      const url = m.querySelector('#pfUrl').value.trim(); if (url && !safeUrl(url)) { toast('The link must start with https://', true); return false; }
      return save({ at: new Date(m.querySelector('#pfAt').value + 'T12:00:00').toISOString(), url: url || null, by: state.profile.id }); } }] });
  async function save(v) {
    const next = { ...(s.posted_on || {}) }; if (v) next[p] = v; else delete next[p];
    const pl = s.platforms || [], all = pl.length > 0 && pl.every((x) => next[x]), was = !!s.posted_at;
    const { error } = await db.from('video_scripts').update({ posted_on: next, posted_at: all ? (s.posted_at || new Date().toISOString()) : null }).eq('id', s.id);
    if (error) { fail(error); return false; }
    if (s.content_post_id) {
      const urls = pl.filter((x) => next[x]?.url).map((x) => `${x}: ${next[x].url}`).join('\n') || null, up = { post_urls: urls };
      if (all && !was && cp === 'approved') up.status = 'posted';
      if (!all && was && cp === 'posted' && writer()) up.status = 'approved';
      await db.from('content_posts').update(up).eq('id', s.content_post_id);
    }
    toast(v ? `Marked posted on ${p}` : `Marked not posted on ${p}`); after();
  }
}

async function editor(el, id) {
  const [{ data: s, error }, { data: media }, o] = await Promise.all([db.from('video_scripts').select('*').eq('id', id).single(), db.from('video_script_media').select('*').eq('script_id', id).order('created_at'), org()]);
  const [P, V] = s ? await Promise.all([s.content_post_id ? db.from('content_posts').select('id, status, review_note, approved_at, approved_by').eq('id', s.content_post_id).maybeSingle().then((r) => r.data) : null,
    db.from('video_script_versions').select('*').eq('script_id', id).order('version').then((r) => r.data || [])]) : [null, []];
  if (error) { el.innerHTML = `<div class="card"><div class="empty">${icon('video')}<div><b>This script isn't ready for you yet</b><br>The office is still writing it. You'll get a notification and an email as soon as it is published to you.</div><a class="btn btn-sm" href="#/scripts" style="margin-top:10px">${icon('arrowL')} Back to Video Scripts</a></div></div>`; return; }
  const me = state.profile.id, A = writer(), M = media || [];
  APPR = {}; for (const v of V) for (const mid of v.media_ids || []) APPR[mid] = { st: v.decision || 'waiting', v: v.version };
  const unsent = M.filter((m) => secOf(m) === 'final' && !APPR[m.id]).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const W = A || (can('marketing.edit') && (s.created_by === me || s.assignee_id === me)), mayS = W && (!A || s.assignee_id === me), canDel = A || (can('marketing.edit') && s.created_by === me);
  let timer = null, saved = JSON.stringify(s), dirtyPdf = false;
  const reload = () => editor(el, id);
  el.innerHTML = `${CSS}<div class="toolbar"><a class="btn btn-sm" href="#/scripts">${icon('arrowL')} Scripts</a><span class="badge ${ST[s.status][1]}">${ST[s.status][0]}</span><span id="st" class="dk-muted" style="font-size:13px">${W ? 'Saves automatically' : ''}</span><div class="grow"></div>
      <button class="btn" id="dl">${icon('file')} Download PDF</button>
      ${s.drive_folder_url ? `<a class="btn" href="${esc(s.drive_folder_url)}" target="_blank" rel="noopener">${icon('folder')} OneDrive folder</a>` : ''}
      ${W ? `<button class="btn" id="save">${icon('external')} Save PDF to OneDrive</button>` : ''}
      ${A && s.status === 'draft' && s.created_by !== me && state.staff.find((x) => x.id === s.created_by)?.role === 'marketing' ? '' : A && s.status === 'draft' ? `<button class="btn btn-gold" id="pub">${icon('bell')} Publish to marketing</button>` : ''}
      ${!A && W && s.status === 'draft' ? `<button class="btn btn-gold" id="post">${icon('bell')} Post for approval</button>` : ''}
      ${A && s.status === 'review' ? `<button class="btn btn-gold" id="approve">${icon('check')} Approve</button>` : ''}
      ${A && s.status === 'review' ? `<button class="btn" id="changes">${icon('pen')} Ask for changes</button>` : ''}
      ${canDel ? `<button class="btn btn-danger" id="del" title="Delete">${icon('trash')}</button>` : ''}</div>
    ${s.status !== 'draft' && s.status !== 'review' ? videoBanner(s, P, A, M, V, mayS, unsent) + versionsCard(V, M) : reviewBanner(s, A, me)}
    ${s.status !== 'draft' && s.status !== 'review' && (s.platforms || []).length ? `<div id="whereBox" style="margin-bottom:14px">${postedBlock(s, W)}</div>` : ''}
    <div id="ban">${s.pdf_saved_at ? `<div class="alert info">${icon('check')} PDF saved in OneDrive ${timeAgo(s.pdf_saved_at)}${s.pdf_url ? ` · <a href="${esc(s.pdf_url)}" target="_blank" rel="noopener">open it</a>` : ''}. <span id="pdfOld" hidden><b>You changed the script since:</b> click “Save PDF to OneDrive” to update it.</span></div>` : ''}</div>
    ${s.status !== 'draft' && s.status !== 'review' ? `<div class="card" style="margin-bottom:14px"><div class="card-b" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><b style="color:#0B2A5C">Progress</b>
      <div class="seg" id="prog">${['ready', 'filming', 'editing', 'done'].map((k) => `<button data-k="${k}" class="${s.status === k ? 'on' : ''}">${ST[k][0]}</button>`).join('')}</div>
      <small class="dk-muted">When your version is ready (video, text or PDF), click <b>Send for approval</b>. Post it only after it is approved.</small></div></div>` : ''}
    <div class="vs-cq"><div class="vs-wrap${W ? '' : ' ro'}">
      ${W ? `<div class="vs-form" id="form">
        ${state.profile?.role === 'owner' ? `<div class="vs-ai"><button type="button" class="btn btn-gold" id="aiDraft">✨ Draft with AI</button><small>Title, main message, questions and content. You check before publishing.</small></div>` : ''}
        <div class="field"><label>Video title</label><input class="input vs-big" data-k="title" value="${esc(s.title)}" maxlength="160"></div>
        <div class="field"><label>Main message <b style="color:#B42318">*</b> <small class="dk-muted">the one thing viewers must remember</small></label><textarea class="input vs-hook" rows="3" data-k="main_message" placeholder="e.g. You can sponsor your spouse from inside Canada, and they can work while you wait.">${esc(s.main_message || '')}</textarea></div>
        <div class="vs-sh"><b>${icon('note')} Questions to answer</b><span id="qn"></span></div><div id="qs"></div><button type="button" class="btn btn-sm" id="addQ">${icon('plus')} Add question</button>
        <div class="field" style="margin-top:14px"><label>Content <small class="dk-muted">paste everything here: notes, facts, examples, links, wording. She organizes it into the video.</small></label>
          <textarea class="input vs-body-in" rows="14" data-k="body" placeholder="Dump all the text here…">${esc(s.body || '')}</textarea></div>
        <div class="field"><label>Platforms</label><div class="vs-chips" id="plat">${PLATFORMS.map((p) => `<label><input type="checkbox" value="${p}" ${(s.platforms || []).includes(p) ? 'checked' : ''}> ${p}</label>`).join('')}</div></div>
        <div class="pf-g3"><div class="field"><label>Language</label><input class="input" data-k="language" list="vsLangs" value="${esc(s.language || '')}"><datalist id="vsLangs">${LANGS.map((l) => `<option value="${l}">`).join('')}</datalist></div>
          <div class="field"><label>Due date</label><input class="input" type="date" data-k="due_date" value="${s.due_date || ''}"></div>
          <div class="field"><label>For</label><select class="input" data-k="assignee_id"><option value="">Nobody</option>${state.staff.filter((x) => x.active).map((x) => `<option value="${x.id}" ${x.id === s.assignee_id ? 'selected' : ''}>${esc(x.full_name || x.email)}</option>`).join('')}</select></div></div>
      </div>` : ''}
      <div class="vs-mid"><div class="vs-sheet" id="prev"></div></div>
      <div class="vs-side">
        <div class="card"><div class="card-h"><h3>${icon('chat')} Comments &amp; questions</h3><small class="dk-muted">${W ? 'Your marketing person can ask here; you are notified' : 'Ask anything about this video; the owner is notified'}</small></div><div class="card-b" id="dcBox"></div></div>
        <div class="card" style="margin-top:14px"><div class="card-h" style="flex-wrap:wrap;gap:8px"><h3>${icon('folder')} Files</h3>
          <div class="seg vs-view" title="How to show the files"><button data-view="sec">${icon('layers')} Sections</button><button data-view="who">${icon('folder')} Folders</button></div>
          <div class="vs-sum">${Object.entries(SEC).map(([k, x]) => `<a href="javascript:void 0" data-go="${k}"><i class="vs-dot ${k}"></i>${x.t} <b>${M.filter((m) => secOf(m) === k).length}</b></a>`).join('')}</div></div>
          <div class="card-b vs-secs" id="fbox"></div></div></div></div></div>`;
  const $ = (q) => el.querySelector(q), prev = $('#prev');
  $('#whereBox')?.addEventListener('click', (e) => { const chip = e.target.closest('[data-pf]'); if (!chip) return; e.preventDefault();
    const o = e.target.closest('[data-open]'); if (o) return window.open(o.dataset.open, '_blank', 'noopener');
    if (chip.dataset.may === '1') editPosted(s, chip.dataset.pf, P?.status, reload); else { const u = s.posted_on?.[chip.dataset.pf]?.url; if (u) window.open(u, '_blank', 'noopener'); } });
  dcThread($('#dcBox'), 'script', id);
  const paint = () => {
    prev.innerHTML = scriptDoc(s, o, M);
    const n = (s.questions || []).filter((x) => String(x || '').trim()).length;
    if ($('#qn')) $('#qn').textContent = n ? `${n} question${n === 1 ? '' : 's'}` : '';
  };
  if (!Array.isArray(s.questions)) s.questions = [];
  const drawQs = () => {
    if (!s.questions.length) s.questions = [''];
    $('#qs').innerHTML = s.questions.map((q, i) => `<div class="vs-qrow" data-i="${i}"><span>${i + 1}</span><input class="input" data-q value="${esc(q || '')}" placeholder="e.g. Who can sponsor a spouse?" maxlength="300">
      <button type="button" class="btn btn-sm btn-ghost" data-rmq title="Remove">${icon('trash')}</button></div>`).join('');
  };
  async function save() {
    clearTimeout(timer); timer = null;
    const now = JSON.stringify(s); if (now === saved) return;
    $('#st').textContent = 'Saving…';
    const { error: e } = await db.from('video_scripts').update({ title: s.title, main_message: s.main_message || null, questions: (s.questions || []).map((q) => String(q || '').trim()).filter(Boolean),
      body: s.body || null, platforms: s.platforms, language: s.language, due_date: s.due_date || null, assignee_id: s.assignee_id || null }).eq('id', id);
    if (e) { $('#st').textContent = 'Not saved'; return fail(e); }
    saved = now; dirtyPdf = true; if ($('#pdfOld')) $('#pdfOld').hidden = false;
    $('#st').textContent = `Saved ${new Date().toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' })}`;
  }
  const schedule = () => { $('#st').textContent = 'Unsaved changes…'; clearTimeout(timer); timer = setTimeout(save, 900); paint(); };
  const onLeave = () => { if (timer) save(); window.removeEventListener('hashchange', onLeave); };
  window.addEventListener('hashchange', onLeave);
  if (W) {
    drawQs();
    $('#form').addEventListener('input', (ev) => {
      const k = ev.target.dataset.k;
      if (k) s[k] = ev.target.value;
      else if (ev.target.matches('[data-q]')) s.questions[+ev.target.closest('.vs-qrow').dataset.i] = ev.target.value;
      else if (ev.target.closest('#plat')) s.platforms = [...el.querySelectorAll('#plat input:checked')].map((x) => x.value);
      else return;
      schedule();
    });
    $('#qs').addEventListener('click', (ev) => { if (!ev.target.closest('[data-rmq]')) return; s.questions.splice(+ev.target.closest('.vs-qrow').dataset.i, 1); drawQs(); schedule(); });
    $('#qs').addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.matches('[data-q]')) { ev.preventDefault(); $('#addQ').click(); } });
    $('#addQ').onclick = () => { s.questions = [...s.questions, '']; drawQs(); schedule(); el.querySelector('.vs-qrow:last-child input').focus(); };
  }
  paint();

  // AI draft (owner only): from the owner's idea, fills the title, main message, questions and content
  $('#aiDraft')?.addEventListener('click', () => {
    const had = [s.main_message, s.body, ...(s.questions || [])].some((x) => String(x || '').trim());
    modal({
      title: '✨ Draft this video with AI', wide: true,
      body: `<div class="field"><label>What is the video about? <small class="dk-muted">your idea, the points to make, facts, links. Rough notes are fine.</small></label>
          <textarea class="input" id="ai_idea" rows="7" placeholder="e.g. Spousal sponsorship from inside Canada: who can sponsor, open work permit while waiting, common mistakes, book a consultation.">${esc(String(s.title || '') === 'New video script' ? '' : s.title || '')}</textarea></div>
        <div class="pf-g3"><div class="field"><label>Length</label><select class="input" id="ai_len"><option>about 30 seconds</option><option selected>about 60 seconds</option><option>2 to 3 minutes</option><option>5 minutes or more</option></select></div>
          <div class="field" style="grid-column:span 2"><label>Who is it for? <small class="dk-muted">optional</small></label><input class="input" id="ai_aud" placeholder="e.g. international students in Alberta"></div></div>
        ${had ? '<div class="alert info" style="margin-top:6px">The AI uses what is already in the script and replaces the title, main message, questions and content with its draft.</div>' : ''}
        <small class="dk-muted" id="ai_st"></small>`,
      actions: [{ label: 'Cancel' }, { label: '✨ Draft it', cls: 'btn-gold', onClick: async (md) => {
        const idea = md.querySelector('#ai_idea').value.trim();
        if (idea.length < 10) throw new Error('Say what the video is about first.');
        md.querySelector('#ai_st').textContent = 'The AI is writing the script… (about 20 seconds)';
        const r = await callFn('ai-intake', { mode: 'video_script', idea, length: md.querySelector('#ai_len').value, audience: md.querySelector('#ai_aud').value.trim(),
          script: { title: s.title === 'New video script' ? '' : s.title, main_message: s.main_message, questions: s.questions, body: s.body, platforms: s.platforms, language: s.language } });
        if (r.title) s.title = String(r.title).slice(0, 160);
        s.main_message = r.main_message || s.main_message;
        if (Array.isArray(r.questions) && r.questions.length) s.questions = r.questions.map((q) => String(q).slice(0, 300));
        s.body = r.body || s.body;
        $('[data-k="title"]').value = s.title || ''; $('[data-k="main_message"]').value = s.main_message || ''; $('[data-k="body"]').value = s.body || '';
        drawQs(); schedule();
        const chk = (r.check || []).filter(Boolean);
        $('#aiNote')?.remove();
        $('#form').insertAdjacentHTML('afterbegin', `<div class="alert ${chk.length ? 'warn' : 'info'}" id="aiNote" style="margin-bottom:12px"><b>✨ AI draft in.</b> Read it and change anything before publishing.${chk.length ? `<br><b>Check these facts first:</b><ul style="margin:4px 0 0 18px;padding:0">${chk.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}</div>`);
        toast('Draft written. Check it before publishing.');
      } }],
    });
  });

  // PDF: download, save to OneDrive, publish
  const pdfNow = async () => { await save(); return makePdf(s, M); };
  $('#dl').onclick = async (e) => { const b = e.currentTarget, old = b.innerHTML; b.disabled = true; b.innerHTML = 'Making PDF…'; try { (await pdfNow()).save(fileName(s)); } catch (err) { fail(err); } b.disabled = false; b.innerHTML = old; };
  const toDrive = async () => { const pdf = await pdfNow(); return callFn('marketing-files', { action: 'save_pdf', script_id: id, pdf: pdf.output('datauristring') }); };
  $('#save')?.addEventListener('click', async (e) => { const b = e.currentTarget, old = b.innerHTML; b.disabled = true; b.innerHTML = 'Saving to OneDrive…';
    try { await toDrive(); toast('PDF saved in OneDrive'); reload(); } catch (err) { fail(err); b.disabled = false; b.innerHTML = old; } });
  $('#pub')?.addEventListener('click', async (e) => {
    const b = e.currentTarget, old = b.innerHTML;   // read it now: the browser clears currentTarget once the click is over
    await save();
    if (!String(s.title || '').trim() || s.title === 'New video script') return fail(new Error('Give the video a title first.'));
    if (!String(s.main_message || '').trim()) return fail(new Error('Write the main message.'));
    if (!s.assignee_id) return fail(new Error('Choose who makes the video (For).'));
    if (!(await confirmBox('Publish to marketing', `Send “${s.title}” to ${staffName(s.assignee_id)}? The PDF is saved in OneDrive, they get a task${s.due_date ? ` due ${fmtDate(s.due_date)}` : ''}, and the video is added to the Marketing content plan.`, 'Publish'))) return;
    b.disabled = true; b.innerHTML = 'Publishing…';
    try {
      // The OneDrive PDF is a copy for the records: if it can't be made or saved, the script is still published
      // (she reads it in the dashboard and can download the PDF there), and the reason is shown so you can save it later.
      let pdfErr = null;
      b.innerHTML = 'Saving the PDF to OneDrive…';
      try { await Promise.race([toDrive(), new Promise((_, no) => setTimeout(() => no(new Error('it took too long')), 60000))]); } catch (err) { pdfErr = err; console.warn('script pdf', err); }
      b.innerHTML = 'Publishing…';
      const { data: task } = await db.from('tasks').insert({ title: `Make video: ${s.title} (${s.number})`, details: `Script ${s.number}: open Video Scripts in the dashboard (#/scripts/${id}). Review and translate the script, make your version (video, text or PDF) and click Send for approval on the script. Post it only after it is approved.`,
        due_date: s.due_date || null, assigned_to: s.assignee_id, created_by: state.profile.id, priority: 'high' }).select('id').single();
      const { data: post } = await db.from('content_posts').insert({ title: s.title, kind: 'video',
        platforms: s.platforms, status: 'editing', planned_on: s.due_date || null, caption: s.caption || null, notes: `From script ${s.number}`, assignee_id: s.assignee_id }).select('id').single();
      const { error: e2 } = await db.from('video_scripts').update({ status: 'ready', published_at: new Date().toISOString(), task_id: task?.id || null, content_post_id: post?.id || null }).eq('id', id);
      if (e2) throw e2;
      import('../notifications.js').then((n) => n.emailAssignee(s.assignee_id, `New video script for you: ${s.title}`,
        [`${s.number} · ${s.title}`, ...(s.main_message ? [`Main message: ${s.main_message}`] : []), ...(s.due_date ? [`Due ${fmtDate(s.due_date)}`] : [])], `#/scripts/${id}`));
      toast(`Published to ${staffName(s.assignee_id)}. They get a notification and an email.`);
      if (pdfErr) fail(new Error(`Published, but the PDF copy wasn't saved in OneDrive (${pdfErr.message || pdfErr}). Click “Save PDF to OneDrive” on the script to try again.`));
      reload();
    } catch (err) { fail(err); b.disabled = false; b.innerHTML = old; }
  });
  // The marketing person posts her own script for approval: everyone who approves is notified.
  $('#post')?.addEventListener('click', async (e) => {
    const b = e.currentTarget, old = b.innerHTML;
    await save();
    if (!String(s.title || '').trim() || s.title === 'New video script') return fail(new Error('Give the video a title first.'));
    if (!String(s.main_message || '').trim()) return fail(new Error('Write the main message.'));
    if (!(await confirmBox('Post for approval', `Send “${s.title}” to the office for approval? You are notified as soon as it is approved, or if changes are asked.`, 'Post for approval'))) return;
    b.disabled = true; b.innerHTML = 'Posting…';
    try {
      if (!s.assignee_id) await db.from('video_scripts').update({ assignee_id: me }).eq('id', id);
      b.innerHTML = 'Saving the PDF to OneDrive…';
      await Promise.race([toDrive(), new Promise((_, no) => setTimeout(() => no(new Error('it took too long')), 60000))]).catch((err) => console.warn('script pdf', err));
      const { error: e2 } = await db.from('video_scripts').update({ status: 'review' }).eq('id', id); if (e2) throw e2;
      toast('Posted for approval. The office is notified, and you will be notified when it is approved.'); reload();
    } catch (err) { fail(err); b.disabled = false; b.innerHTML = old; }
  });
  // Approve (owner or office admin): the writer and the person making the video are notified.
  const videoDecide = async (ok, note) => {
    const { error: e } = await db.from('content_posts').update(ok ? { status: 'approved', approved_by: me, approved_at: new Date().toISOString(), review_note: note || null }
      : { status: 'rejected', review_note: note, approved_by: null, approved_at: null }).eq('id', s.content_post_id);
    if (e) throw e;
    toast(ok ? 'Video approved. They are notified and can post it.' : 'Changes asked. They are notified.'); reload();
  };
  $('#lok')?.addEventListener('click', () => modal({ title: `Approve the video “${s.title}”`,
    body: `<p>${esc(staffName(s.assignee_id) || 'Your marketing person')} is notified at once that they can post it.</p><div class="field"><label>Note <small class="dk-muted">optional</small></label><textarea class="input" id="vn" rows="3"></textarea></div>`,
    actions: [{ label: 'Cancel' }, { label: 'Approve video', cls: 'btn-gold', onClick: (md) => videoDecide(true, md.querySelector('#vn').value.trim()) }] }));
  $('#lno')?.addEventListener('click', () => modal({ title: 'Ask for changes on the video',
    body: `<div class="field"><label>What should be changed?</label><textarea class="input" id="vn" rows="4"></textarea></div>`,
    actions: [{ label: 'Cancel' }, { label: 'Ask for changes', cls: 'btn-gold', onClick: (md) => { const n = md.querySelector('#vn').value.trim(); if (!n) throw new Error('Say what to change.'); return videoDecide(false, n); } }] }));
  // Versions: marketing sends one; the RCIC approves it or comments what to change
  const pend = V.length && !V[V.length - 1].decision ? V[V.length - 1] : null;
  const decide = async (ok, note) => { await rpc('video_version_decide', { p_version: pend.id, p_ok: ok, p_note: note || null }); toast(ok ? 'Approved. They are notified and can post it.' : 'Sent. They are notified to fix it and send the next version.'); reload(); };
  $('#vok')?.addEventListener('click', () => modal({ title: `Approve version ${pend.version} of “${s.title}”`,
    body: `<p>${esc(staffName(pend.submitted_by) || 'Your marketing person')} is notified at once that they can post it.</p><div class="field"><label>Comment <small class="dk-muted">optional</small></label><textarea class="input" id="vn" rows="3" maxlength="4000"></textarea></div>`,
    actions: [{ label: 'Cancel' }, { label: 'Approve', cls: 'btn-gold', onClick: (md) => decide(true, md.querySelector('#vn').value.trim()) }] }));
  $('#vno')?.addEventListener('click', () => modal({ title: `Comment on version ${pend.version}`,
    body: `<div class="field"><label>What should be changed? <small class="dk-muted">be specific: the time in the video, the line of text, the word</small></label><textarea class="input" id="vn" rows="6" maxlength="4000" placeholder="e.g. At 0:20 say “may be eligible”, not “will qualify”. Translate the closing line too."></textarea></div><p class="dk-muted">They are notified, fix it and send version ${pend.version + 1}.</p>`,
    actions: [{ label: 'Cancel' }, { label: 'Ask for changes', cls: 'btn-gold', onClick: (md) => { const n = md.querySelector('#vn').value.trim(); if (!n) throw new Error('Say what to change.'); return decide(false, n); } }] }));
  // Files put in Marketing's version but never sent: the RCIC approves or comments on them directly (recorded as a version)
  const reviewFiles = (only) => {
    if (pend) { window.scrollTo({ top: 0, behavior: 'smooth' }); return toast(`Version ${pend.version} is waiting: approve it or comment at the top.`); }
    if (!unsent.length) return;
    const go = async (md, ok) => {
      const ids = [...md.querySelectorAll('.vs-pick input:checked')].map((x) => x.value), n = md.querySelector('#rv_n').value.trim();
      if (!ids.length) throw new Error('Choose the files.');
      if (!ok && !n) throw new Error('Say what to change.');
      await rpc('video_version_review_files', { p_script: id, p_media: ids, p_ok: ok, p_note: n || null });
      toast(ok ? 'Approved and recorded. They are notified and can post it.' : 'Sent. They are notified to fix it and send the next version.'); reload();
    };
    modal({ title: `Approve or comment: version ${(V[V.length - 1]?.version || 0) + 1}`, wide: true,
      body: `<div class="field"><label>Files</label><div class="vs-pick">${unsent.map((m) => `<label><input type="checkbox" value="${m.id}" ${!only || only === m.id ? 'checked' : ''}> ${icon(/^video/.test(m.mime || '') ? 'video' : 'file')} ${esc(m.name)} <small class="dk-muted">${fsize(m.size)} · ${esc(staffName(m.uploaded_by) || '')} · ${timeAgo(m.created_at)}</small></label>`).join('')}</div></div>
        <div class="field"><label>Comment <small class="dk-muted">needed to ask for changes; optional to approve</small></label><textarea class="input" id="rv_n" rows="5" maxlength="4000" placeholder="e.g. Good. Or: At 0:20 say “may be eligible”, not “will qualify”."></textarea></div>
        <p class="dk-muted" style="margin:0">It is recorded as a version on the script, the files get an approval label, and ${esc(staffName(unsent[0].uploaded_by) || 'your marketing person')} is notified.</p>`,
      actions: [{ label: 'Cancel' }, { label: 'Ask for changes', onClick: (md) => go(md, false) }, { label: 'Approve', cls: 'btn-gold', onClick: (md) => go(md, true) }] });
  };
  el.querySelectorAll('[data-rv]').forEach((b) => (b.onclick = () => reviewFiles(null)));
  el.querySelectorAll('[data-send]').forEach((b) => (b.onclick = () => {
    const fin = M.filter((m) => secOf(m) === 'final'), prev = V[V.length - 1], used = new Set(V.flatMap((v) => v.media_ids || []));
    modal({ title: `Send version ${(prev?.version || 0) + 1} for approval`, wide: true,
      body: `<p class="dk-muted" style="margin:0 0 10px">Send your version of “${esc(s.title)}”: the video, a PDF and/or the text (for example your translation). The RCIC approves it or comments what to change.</p>
        <div class="field"><label>Files in your version <small class="dk-muted">from Marketing’s version</small></label>${fin.length
          ? `<div class="vs-pick">${fin.map((m) => `<label><input type="checkbox" value="${m.id}" ${!used.has(m.id) ? 'checked' : ''}> ${icon(/^video/.test(m.mime || '') ? 'video' : 'file')} ${esc(m.name)} <small class="dk-muted">${fsize(m.size)} · ${fmtDate(m.created_at)}${used.has(m.id) ? ' · sent before' : ''}</small></label>`).join('')}</div>`
          : `<div class="alert info" style="margin:0">No files yet. To send a video or PDF, close this, put it in <b>Marketing’s version</b> under Files, then click Send for approval again. Or just type your text below.</div>`}</div>
        <div class="field"><label>Text <small class="dk-muted">optional: your translated script, captions or the post text</small></label><textarea class="input" id="sv_t" rows="9" maxlength="60000" dir="auto">${esc(prev?.text || '')}</textarea></div>
        <div class="field"><label>Message to the RCIC <small class="dk-muted">optional: what you changed</small></label><textarea class="input" id="sv_n" rows="2" maxlength="4000" placeholder="${prev?.decision === 'changes' ? 'e.g. Fixed the line at 0:20 and translated the closing.' : ''}"></textarea></div>`,
      actions: [{ label: 'Cancel' }, { label: 'Send for approval', cls: 'btn-gold', onClick: async (md) => {
        const ids = [...md.querySelectorAll('.vs-pick input:checked')].map((x) => x.value), t = md.querySelector('#sv_t').value.trim();
        if (!ids.length && !t) throw new Error('Choose a file or type your text.');
        await rpc('video_version_submit', { p_script: id, p_text: t || null, p_note: md.querySelector('#sv_n').value.trim() || null, p_media: ids });
        toast('Sent for approval. The RCIC is notified, and you are notified when it is approved or a change is asked.'); reload();
      } }] });
  }));
  $('#approve')?.addEventListener('click', () => modal({
    title: `Approve “${s.title}”`,
    body: `<p>${esc(staffName(s.created_by) || staffName(s.assignee_id) || 'Your marketing person')} is notified at once (bell, pop-up and a green banner on the script) that it is approved and they can go ahead.</p>
      <div class="field"><label>Message <small class="dk-muted">(optional)</small></label><textarea class="input" id="ap_n" rows="3" maxlength="2000" placeholder="e.g. Great script. Keep it under 60 seconds and add captions."></textarea></div>`,
    actions: [{ label: 'Cancel' }, { label: 'Approve', cls: 'btn-gold', onClick: async (md) => {
      await save();
      await rpc('video_script_review', { p_id: id, p_ok: true, p_note: md.querySelector('#ap_n').value.trim() || null });
      if (!s.content_post_id) {   // approved: it goes into the Marketing content plan
        const { data: post } = await db.from('content_posts').insert({ title: s.title, kind: 'video', platforms: s.platforms, status: 'editing', planned_on: s.due_date || null, notes: `From script ${s.number}`, assignee_id: s.assignee_id || s.created_by }).select('id').single();
        if (post?.id) await db.from('video_scripts').update({ content_post_id: post.id }).eq('id', id);
      }
      toast(`Approved. ${staffName(s.created_by) || staffName(s.assignee_id) || 'They'} ${staffName(s.created_by) || staffName(s.assignee_id) ? 'is' : 'are'} notified.`); reload();
    } }],
  }));
  $('#changes')?.addEventListener('click', () => modal({
    title: 'Ask for changes',
    body: `<div class="field"><label>What should change?</label><textarea class="input" id="ch_n" rows="4" maxlength="2000" placeholder="e.g. Make the main message shorter and add a question about processing times."></textarea></div><p class="dk-muted">The script goes back to draft and the writer is notified.</p>`,
    actions: [{ label: 'Cancel' }, { label: 'Send', cls: 'btn-gold', onClick: async (md) => {
      const n = md.querySelector('#ch_n').value.trim(); if (!n) throw new Error('Say what should change.');
      await rpc('video_script_review', { p_id: id, p_ok: false, p_note: n }); toast('Sent. They are notified.'); reload();
    } }],
  }));
  $('#del')?.addEventListener('click', async () => {
    if (!(await confirmBox('Delete script', `Delete ${s.number}? Its files stay in the OneDrive folder.`, 'Delete', true))) return;
    clearTimeout(timer); timer = null;
    const { error: e } = await db.from('video_scripts').delete().eq('id', id); if (e) return fail(e); toast('Script deleted'); location.hash = '#/scripts';
  });
  $('#prog')?.addEventListener('click', async (e) => { const k = e.target.closest('[data-k]')?.dataset.k; if (!k || k === s.status) return; try { await rpc('video_script_progress', { p_id: id, p_status: k }); toast(`Marked: ${ST[k][0]}`); reload(); } catch (err) { fail(err); } });

  // Media → OneDrive, into the section's sub-folder
  const up = async (files, sec) => {
    const { putChunks } = await import('../files.js'), box = el.querySelector(`[data-prog="${sec}"]`);
    let sentOk = false;
    for (const f of files) {
      const row = document.createElement('div'); row.className = 'vs-up'; row.innerHTML = `<span>${esc(f.name)}</span><i><b style="width:0%"></b></i><small>0%</small>`; box.appendChild(row);
      try {
        const { upload_url } = await callFn('marketing-files', { action: 'upload_session', script_id: id, section: sec, file_name: f.name, size: f.size });
        const item = await putChunks(upload_url, f, (p) => { row.querySelector('b').style.width = `${Math.round(p * 100)}%`; row.querySelector('small').textContent = `${Math.round(p * 100)}%`; });
        const r = await callFn('marketing-files', { action: 'register', script_id: id, section: sec, item_id: item.id });
        if (r?.sent_for_approval) sentOk = true;
        row.querySelector('small').textContent = '✓ in OneDrive';
      } catch (err) { row.querySelector('small').textContent = 'Failed'; fail(err); }
    }
    toast(sentOk ? 'Saved and sent to the RCIC for approval' : sec === 'final' && !A ? `Saved in ${SEC[sec].t}. When your version is ready, click “Send for approval”.` : `Saved in ${SEC[sec].t}`); reload();
  };
  // The files card: by section (where uploads go) or as folders, one per person who uploaded
  let view = (() => { try { return localStorage.getItem('gi_vs_view') || 'sec'; } catch (e) { return 'sec'; } })(), who = null;
  const drawFiles = () => {
    const box = $('#fbox');
    el.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
    $('.vs-sum').hidden = view !== 'sec';
    box.innerHTML = view === 'sec' ? sectionsHtml(M, W) : who === null ? foldersHtml(M) : folderHtml(M, who);
    box.querySelectorAll('[data-up]').forEach((inp) => (inp.onchange = (e) => { if (e.target.files.length) up([...e.target.files], inp.dataset.up); }));
    box.querySelectorAll('.vs-sec').forEach((sec) => {
      if (!canPut(sec.dataset.sec)) return;
      sec.addEventListener('dragover', (e) => { e.preventDefault(); sec.classList.add('on'); });
      sec.addEventListener('dragleave', (e) => { if (!sec.contains(e.relatedTarget)) sec.classList.remove('on'); });
      sec.addEventListener('drop', (e) => { e.preventDefault(); sec.classList.remove('on'); if (e.dataTransfer.files.length) up([...e.dataTransfer.files], sec.dataset.sec); });
    });
    paintThumbs();
  };
  el.querySelectorAll('[data-view]').forEach((b) => (b.onclick = () => { view = b.dataset.view; who = null; try { localStorage.setItem('gi_vs_view', view); } catch (e) { /* private window */ } drawFiles(); }));
  el.querySelectorAll('[data-go]').forEach((a) => (a.onclick = () => $(`#sec-${a.dataset.go}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })));
  const { link, download } = mkLinks();
  const byId = (mid) => M.find((m) => m.id === mid);
  el.querySelectorAll('[data-vpv]').forEach((b) => (b.onclick = (e) => { e.preventDefault(); const m = byId(b.dataset.vpv); if (m) viewer([m], 0, { link, download, thumbs }); }));
  $('#fbox').addEventListener('click', async (e) => {
    const f = e.target.closest('[data-fo],[data-back]');
    if (f) { who = f.dataset.back !== undefined ? null : f.dataset.fo; drawFiles(); return; }
    const rv = e.target.closest('[data-rvf]'); if (rv) return reviewFiles(rv.dataset.rvf);
    const b = e.target.closest('[data-pv],[data-dl],[data-od],[data-to],[data-rm]'); if (!b) return;
    b.closest('details')?.removeAttribute('open');
    const m = byId(b.dataset.pv || b.dataset.dl || b.dataset.od || b.dataset.mvid || b.dataset.rm); if (!m) return;
    if (b.dataset.pv) { const order = [...$('#fbox').querySelectorAll('.vs-th[data-pv]')].map((x) => byId(x.dataset.pv)); return viewer(order, order.indexOf(m), { link, download, thumbs }); }
    if (b.dataset.dl) { b.disabled = true; try { await download(m); } catch (err) { fail(err); } b.disabled = false; return; }
    if (b.dataset.od) { const w = window.open('about:blank', '_blank'); try { const r = await link(m.id); if (w) w.location = r.web_url || r.url; } catch (err) { w?.close(); fail(err); } return; }
    if (b.dataset.to) { try { await callFn('marketing-files', { action: 'move', id: m.id, section: b.dataset.to }); toast(`Moved to ${SEC[b.dataset.to].t}`); reload(); } catch (err) { fail(err); } return; }
    if (!(await confirmBox('Delete file', `Move “${m.name}” to the OneDrive recycle bin and remove it from the script?`, 'Delete', true))) return;
    try { await callFn('marketing-files', { action: 'delete', id: m.id }); toast('File deleted'); reload(); } catch (err) { fail(err); }
  });
  // Close an open ⋯ menu when clicking anywhere else
  el.addEventListener('click', (e) => el.querySelectorAll('details.vs-more[open]').forEach((d) => { if (!d.contains(e.target)) d.removeAttribute('open'); }));
  // Preview pictures and video length from OneDrive (the icon stays if there is none)
  let thumbs = {};
  function paintThumbs() {
    el.querySelectorAll('[data-thumb]').forEach((b) => { const x = thumbs[b.dataset.thumb]; if (!x) return;
      if (x.t) { b.style.backgroundImage = `url("${x.t}")`; b.classList.add('has'); }
      const d = b.querySelector('.vs-dur'); if (d && x.d) { d.textContent = dur(x.d / 1000); d.hidden = false; } });
    el.querySelectorAll('[data-fthumb]').forEach((b) => { const x = thumbs[b.dataset.fthumb]; if (x?.t) b.style.backgroundImage = `url("${x.t}")`; });
  }
  drawFiles();
  if (M.some((m) => /^(image|video)/.test(m.mime))) callFn('marketing-files', { action: 'thumbs', script_id: id }).then((t) => {
    thumbs = Object.fromEntries(Object.entries(t || {}).map(([k, v]) => [k, typeof v === 'string' ? { t: v } : v]));
    paintThumbs();
  }).catch(() => {});
}

const SVG = {
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  dl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0-5-5m5 5 5-5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 4 12l7 7M20 5l-7 7 7 7"/></svg>',
  fwd: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m13 5 7 7-7 7M4 5l7 7-7 7"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>',
  prev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m15 5-7 7 7 7"/></svg>',
  next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg>',
};
// Short-lived OneDrive links (about an hour), asked for once per file while the page is open
function mkLinks() {
  const links = {}, link = (mid) => (links[mid] ||= callFn('marketing-files', { action: 'open', id: mid }).catch((err) => { delete links[mid]; throw err; }));
  const download = async (m) => { const r = await link(m.id); const a = document.createElement('a'); a.href = r.url; a.download = m.name; a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); };
  return { link, download };
}
/** Opens script files in the full-screen viewer from another page (the Marketing page's final videos). */
export function openFiles(list, at = 0) { if (list.length) viewer(list, at, { ...mkLinks(), thumbs: {} }); }
const kindOf = (m) => (/^image/.test(m.mime) ? 'img' : /^video/.test(m.mime) ? 'vid' : /^audio/.test(m.mime) ? 'aud' : /pdf$/.test(m.mime || '') || /\.pdf$/i.test(m.name) ? 'pdf' : 'doc');
const ext = (m) => (String(m.name).match(/\.([a-z0-9]{1,5})$/i)?.[1] || '').toUpperCase();
const dur = (t) => { t = Math.max(0, Math.round(t || 0)); const h = Math.floor(t / 3600), mm = Math.floor((t % 3600) / 60), ss = String(t % 60).padStart(2, '0'); return h ? `${h}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`; };

// Full-screen viewer: pictures, video and audio play here (back/forward 10 s, speed, full screen); arrows move through the files.
function viewer(list, at, { link, download, thumbs }) {
  const ov = document.createElement('div'); ov.className = 'vs-lb'; document.body.appendChild(ov);
  let i = at, media = null;
  const close = () => { media?.pause?.(); ov.remove(); document.removeEventListener('keydown', key); };
  const show = async () => {
    const m = list[i], k = kindOf(m), sec = SEC[secOf(m)];
    media = null;
    ov.innerHTML = `<div class="vs-lb-top"><div><b>${esc(m.name)}</b><small><i class="vs-dot ${secOf(m)}"></i>${sec.t} · ${ext(m) || 'File'} · ${fsize(m.size)} · ${esc(staffName(m.uploaded_by))} · ${timeAgo(m.created_at)}</small></div>
        <span class="vs-lb-n">${i + 1} / ${list.length}</span><button class="btn btn-sm" data-l="dl">${SVG.dl} Download</button><button class="btn btn-sm" data-l="od">${icon('external')} OneDrive</button><button class="btn btn-sm btn-ghost vs-lb-x" data-l="x" title="Close (Esc)">${icon('x')}</button></div>
      <div class="vs-lb-main"><button class="vs-lb-arr" data-l="prev" ${list.length < 2 ? 'hidden' : ''} title="Previous file">${SVG.prev}</button>
        <div class="vs-lb-stage">${thumbs[m.id]?.t ? `<img class="vs-lb-ph" src="${esc(thumbs[m.id].t)}" alt="">` : ''}<div class="loading"><div class="spin"></div></div></div>
        <button class="vs-lb-arr" data-l="next" ${list.length < 2 ? 'hidden' : ''} title="Next file">${SVG.next}</button></div>
      ${k === 'vid' || k === 'aud' ? `<div class="vs-lb-ctl"><button data-l="b10" title="Back 10 seconds (←)">${SVG.back}<small>10</small></button><button class="vs-lb-pp" data-l="pp" title="Play / pause (space)">${SVG.play}</button><button data-l="f10" title="Forward 10 seconds (→)">${SVG.fwd}<small>10</small></button>
        <span class="vs-lb-t">0:00 / 0:00</span><label>Speed <select data-l="rate">${[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => `<option value="${r}" ${r === 1 ? 'selected' : ''}>${r}×</option>`).join('')}</select></label></div>` : ''}`;
    const stage = ov.querySelector('.vs-lb-stage');
    let r;
    try { r = await link(m.id); } catch (err) { stage.innerHTML = `<div class="vs-lb-doc">${icon('alert')}<b>Couldn't open this file</b><small>${esc(err.message || err)}</small></div>`; return; }
    if (list[i] !== m) return;   // moved on while loading
    if (k === 'img') stage.innerHTML = `<img src="${esc(r.url)}" alt="${esc(m.name)}">`;
    else if (k === 'vid') stage.innerHTML = `<video src="${esc(r.url)}" controls autoplay playsinline preload="metadata"${thumbs[m.id]?.t ? ` poster="${esc(thumbs[m.id].t)}"` : ''}></video>`;
    else if (k === 'aud') stage.innerHTML = `<div class="vs-lb-doc">${icon('pulse')}<b>${esc(m.name)}</b><audio src="${esc(r.url)}" controls autoplay></audio></div>`;
    else stage.innerHTML = `<div class="vs-lb-doc">${icon('file')}<b>${esc(m.name)}</b><small>${ext(m) || 'This'} files open in OneDrive.</small>
      <div style="display:flex;gap:8px"><button class="btn btn-gold" data-l="od">${icon('external')} Open in OneDrive</button><button class="btn" data-l="dl">${SVG.dl} Download</button></div></div>`;
    media = stage.querySelector('video,audio');
    if (media) {
      const t = ov.querySelector('.vs-lb-t'), pp = ov.querySelector('.vs-lb-pp');
      const tick = () => { if (t) t.textContent = `${dur(media.currentTime)} / ${dur(media.duration)}`; };
      media.addEventListener('timeupdate', tick); media.addEventListener('loadedmetadata', tick);
      media.addEventListener('play', () => { if (pp) pp.innerHTML = SVG.pause; });
      media.addEventListener('pause', () => { if (pp) pp.innerHTML = SVG.play; });
    }
  };
  const seek = (d) => { if (media) media.currentTime = Math.min(Math.max(0, media.currentTime + d), media.duration || 1e9); };
  const go = (d) => { if (list.length < 2) return; media?.pause?.(); i = (i + d + list.length) % list.length; show(); };
  ov.addEventListener('click', async (e) => {
    if (e.target === ov || e.target.classList.contains('vs-lb-main')) return close();
    const a = e.target.closest('[data-l]')?.dataset.l; if (!a || a === 'rate') return;
    const m = list[i];
    if (a === 'x') close(); else if (a === 'prev') go(-1); else if (a === 'next') go(1);
    else if (a === 'b10') seek(-10); else if (a === 'f10') seek(10);
    else if (a === 'pp' && media) media.paused ? media.play() : media.pause();
    else if (a === 'dl') { try { await download(m); } catch (err) { fail(err); } }
    else if (a === 'od') { const w = window.open('about:blank', '_blank'); try { const r = await link(m.id); if (w) w.location = r.web_url || r.url; } catch (err) { w?.close(); fail(err); } }
  });
  ov.addEventListener('change', (e) => { if (e.target.dataset.l === 'rate' && media) media.playbackRate = +e.target.value; });
  // Keys: Esc closes; with a video ← → jump 10 s and space plays/pauses, otherwise ← → change file
  const key = (e) => {
    if (e.target.closest?.('select,input,textarea')) return;
    if (e.key === 'Escape') return close();
    if (media && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); return seek(e.key === 'ArrowLeft' ? -10 : 10); }
    if (media && e.key === ' ') { e.preventDefault(); return media.paused ? media.play() : media.pause(); }
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(-1); else if (e.key === 'ArrowRight' || e.key === 'PageDown') go(1);
  };
  document.addEventListener('keydown', key);
  show();
}

// Approval label on files in Marketing's version (set when a script opens): media id → { st, v }
let APPR = {};
function apprPill(m) {
  const a = APPR[m.id];
  if (!a) return `<div class="vs-ap none">Not sent for approval${writer() ? `<button type="button" data-rvf="${m.id}">Approve or comment</button>` : ''}</div>`;
  if (a.st === 'approved') return `<div class="vs-ap ok">✅ Approved · version ${a.v}</div>`;
  if (a.st === 'changes') return `<div class="vs-ap ch">✏️ Changes asked · version ${a.v}</div>`;
  return `<div class="vs-ap wt">⏳ Waiting for approval · version ${a.v}${writer() ? '<button type="button" data-rvf="top">Review</button>' : ''}</div>`;
}
const UPL = 'image/*,video/*,audio/*,.pdf,.doc,.docx,.ppt,.pptx,.zip,.srt,.psd,.ai';
function sectionsHtml(M, W) {
  return Object.entries(SEC).map(([k, x]) => { const fs = M.filter((m) => secOf(m) === k);
    return `<section class="vs-sec ${k}" id="sec-${k}" data-sec="${k}"><div class="vs-sec-h"><span class="vs-sec-i">${icon(x.ic)}</span><div><b>${x.t}</b><small>${x.d}</small></div><em>${fs.length} file${fs.length === 1 ? '' : 's'}</em>
        ${canPut(k) ? `<label class="btn btn-sm btn-gold">${icon('plus')} Add files<input type="file" data-up="${k}" multiple hidden accept="${UPL}"></label>` : ''}</div>
      <div class="vs-upl" data-prog="${k}"></div>
      ${fs.length ? `<div class="vf-grid">${fs.map((m) => tile(m, k)).join('')}</div>`
        : `<div class="vs-empty">${canPut(k) ? `${icon('upload')}<b>Drag &amp; drop files here, or use Add files</b><small>${k === 'final' && !W ? 'Put the finished video here · ' : ''}up to 2 GB per file · videos, pictures, audio, PDF</small>` : 'Nothing here yet.'}</div>`}</section>`; }).join('');
}
// One folder per person who uploaded, newest activity first
const people = (M) => [...new Set(M.map((m) => m.uploaded_by || ''))].map((u) => { const fs = M.filter((m) => (m.uploaded_by || '') === u).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return { u, fs, last: fs[0]?.created_at, size: fs.reduce((t, m) => t + (+m.size || 0), 0) }; }).sort((a, b) => String(b.last).localeCompare(String(a.last)));
const roleName = (u) => { const r = state.staff.find((x) => x.id === u)?.role; return r ? r[0].toUpperCase() + r.slice(1).replace(/_/g, ' ') : ''; };
function foldersHtml(M) {
  const ps = people(M);
  if (!ps.length) return `<div class="vs-empty">${icon('folder')}<b>No files yet</b><small>Each person who adds files gets a folder here.</small></div>`;
  return `<div class="vf-folders">${ps.map(({ u, fs, last, size }) => { const pic = fs.find((m) => /^(image|video)/.test(m.mime));
    return `<button class="vf-folder" data-fo="${esc(u)}"><span class="vf-fic">${pic ? `<i class="vf-peek" data-fthumb="${pic.id}"></i>` : ''}<span class="vs-av">${u ? initials(u) : '?'}</span></span>
      <span class="vf-fb"><b>${esc(staffName(u) || 'Someone')}</b><small>${esc(roleName(u))}${roleName(u) ? ' · ' : ''}${fs.length} file${fs.length === 1 ? '' : 's'} · ${fsize(size) || '0 KB'}</small>
        <small>Last added ${timeAgo(last)}</small>
        <span class="vf-fs">${Object.keys(SEC).map((k) => { const n = fs.filter((m) => secOf(m) === k).length; return n ? `<span title="${SEC[k].t}"><i class="vs-dot ${k}"></i>${n}</span>` : ''; }).join('')}</span></span></button>`; }).join('')}</div>`;
}
function folderHtml(M, u) {
  const p = people(M).find((x) => x.u === u) || { fs: [], size: 0 };
  return `<div class="vf-crumb"><button class="btn btn-sm" data-back>${icon('arrowL')} All folders</button><span>${icon('folder')} <b>${esc(staffName(u) || 'Someone')}</b></span><em>${p.fs.length} file${p.fs.length === 1 ? '' : 's'} · ${fsize(p.size) || '0 KB'}</em></div>
    ${p.fs.length ? `<div class="vf-grid">${p.fs.map((m) => tile(m, secOf(m), true)).join('')}</div>` : '<div class="vs-empty">Nothing here.</div>'}
    <small class="dk-muted" style="display:block;margin-top:10px">To add files, switch to <b>Sections</b> and choose where they go.</small>`;
}

function tile(m, k, chip = false) {
  const kind = kindOf(m), mine = m.uploaded_by === state.profile.id, moves = Object.keys(SEC).filter((x) => x !== k && canPut(x) && (writer() || mine));
  return `<div class="vs-tile"><button class="vs-th ${kind}" data-pv="${m.id}" data-thumb="${m.id}" title="Preview">${icon(kind === 'vid' ? 'video' : kind === 'img' ? 'camera' : kind === 'aud' ? 'pulse' : 'file')}
      ${kind === 'vid' || kind === 'aud' ? `<i class="vs-play">${SVG.play}</i>` : ''}<span class="vs-dur" hidden></span>${chip ? `<span class="vf-chip ${k}">${SEC[k].t}</span>` : ''}</button>
    <div class="vs-tb"><b title="${esc(m.name)}">${esc(m.name)}</b><small><span class="vs-av" title="${esc(staffName(m.uploaded_by))}">${initials(m.uploaded_by)}</span>${ext(m) ? `<span class="vs-ext">${ext(m)}</span>` : ''}${fsize(m.size)} · ${timeAgo(m.created_at)}</small>${k === 'final' ? apprPill(m) : ''}</div>
    <div class="vs-ta"><button data-pv="${m.id}">${SVG.eye}<span>Preview</span></button><button data-dl="${m.id}">${SVG.dl}<span>Download</span></button>
      <details class="vs-more"><summary title="More">${SVG.more}</summary><div>
        <button data-od="${m.id}">${icon('external')} Open in OneDrive</button>
        ${moves.map((x) => `<button data-to="${x}" data-mvid="${m.id}">${icon(SEC[x].ic)} Move to ${SEC[x].t}</button>`).join('')}
        ${writer() || (mine && APPR[m.id]?.st !== 'approved') ? `<button class="danger" data-rm="${m.id}">${icon('trash')} Delete</button>` : ''}</div></details></div></div>`;
}

const CSS = `<style>
.vs-ver{margin-top:10px;display:flex;flex-direction:column;gap:8px;color:#1C2333}.vs-vnote{font-size:13.5px}
.vs-vfiles{display:flex;flex-wrap:wrap;gap:6px}.vs-vf{display:inline-flex;align-items:center;gap:6px;border:1px solid #E4DAC6;background:#fff;border-radius:99px;padding:4px 12px;font:inherit;font-size:13px;cursor:pointer;color:#0B2A5C}.vs-vf:hover{border-color:#C9A24A}
.vs-vtext{white-space:pre-wrap;background:#fff;border:1px solid #EADFC4;border-radius:10px;padding:10px 12px;font-size:14px;line-height:1.55;max-height:320px;overflow:auto;unicode-bidi:plaintext}
.vs-vers>summary{cursor:pointer;list-style:none}.vs-vers>summary::-webkit-details-marker{display:none}.vs-vrow{padding:10px 0;border-top:1px dashed var(--line)}.vs-vrow:first-child{border-top:0;padding-top:0}
.vs-vdec{margin-top:8px;padding:8px 10px;border-radius:8px;font-size:13.5px}.vs-vdec.approved{background:#ECFDF3;color:#067647}.vs-vdec.changes{background:#FEF3F2;color:#B42318}
.vs-ap{margin-top:6px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:12px;font-weight:700;border-radius:8px;padding:4px 8px}.vs-ap.ok{background:#ECFDF3;color:#067647}.vs-ap.ch{background:#FEF3F2;color:#B42318}.vs-ap.wt{background:#FFF6E0;color:#7A4D00}.vs-ap.none{background:#F2F4F7;color:#475467}
.vs-ap button{margin-left:auto;border:1px solid #C9A24A;background:#FDF6E3;color:#7A4D00;border-radius:99px;padding:2px 10px;font:inherit;font-size:11.5px;cursor:pointer}.vs-ap button:hover{background:#C9A24A;color:#fff}
.vs-pick{display:flex;flex-direction:column;gap:6px;max-height:200px;overflow:auto;border:1px solid var(--line);border-radius:10px;padding:8px 10px}.vs-pick label{display:flex;gap:8px;align-items:center;font-size:13.5px}
.vs-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:14px}
.vs-card{color:inherit;transition:transform .15s,box-shadow .15s}.vs-card:hover{transform:translateY(-2px);box-shadow:0 18px 40px rgba(0,0,0,.3)}
.vs-card .card-b{display:flex;flex-direction:column;gap:8px}.vs-card h4{margin:0;color:#0B2A5C;font-size:16px;font-family:var(--serif)}
.vs-where{margin-top:10px;padding:10px 12px;border:1px solid #E6EAF2;border-radius:12px;background:#F8FAFD}
.vs-wh{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px}.vs-wh span{font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#667085}
.vs-wh b{font-size:12.5px;color:#667085}.vs-wh b.some{color:#B54708}.vs-wh b.all{color:#067647}
.vs-wc{display:flex;flex-wrap:wrap;gap:6px}
.vs-pfc{display:inline-flex;align-items:center;gap:5px;font:inherit;font-size:12.5px;font-weight:600;padding:5px 10px;border-radius:99px;border:1px dashed #C4CCDA;background:#fff;color:#98A2B3;cursor:pointer}
.vs-pfc.on{border:1px solid var(--pc);background:var(--pc);color:#fff;font-weight:700}
.vs-pfc[data-may="0"]{cursor:default}.vs-pfc:hover{filter:brightness(.96)}
.vs-go{margin-left:2px;padding:0 5px;border-radius:6px;background:rgba(255,255,255,.25);cursor:pointer}.vs-go:hover{background:rgba(255,255,255,.45)}
.vs-card.posted{background:linear-gradient(180deg,#ECFDF3,#DCFAE6) !important;border:2px solid #12B76A !important;box-shadow:0 6px 18px rgba(18,183,106,.18)}
.vs-card.posted h4{color:#05603A}
.vs-card.done{background:linear-gradient(180deg,#E3F6EA,#C2EBD3) !important;border:2px solid #12B76A !important;border-left:8px solid #039855 !important;box-shadow:0 6px 18px rgba(18,183,106,.25)}.vs-card.done h4{color:#05603A}
.vs-card .vs-done-b{background:#039855;color:#fff;font-weight:700}
.vs-card .vs-ct{flex-wrap:wrap;gap:6px}.vs-card .vs-no{white-space:nowrap;margin-right:auto}
.vs-post{display:flex;margin-top:10px;border:1px solid #D0D5DD;border-radius:10px;overflow:hidden;background:#fff;width:max-content}
.vs-post button,.vs-post span{border:0;background:none;padding:6px 14px;font:inherit;font-size:12.5px;font-weight:700;color:#475467;cursor:pointer}
.vs-post button+button{border-left:1px solid #D0D5DD}.vs-post button.on[data-v="0"]{background:#F2F4F7;color:#344054}
.vs-post button.on[data-v="1"],.vs-post span.on{background:#12B76A;color:#fff}.vs-post button:disabled:not(.on){opacity:.45;cursor:not-allowed}
.vs-post.ro{border-style:dashed}.vs-post.ro span{cursor:default}
.vs-ai{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:14px;padding:10px 12px;border-radius:12px;background:linear-gradient(135deg,#FFF8E6,#FDF1D2);border:1px solid #F1D58A}.vs-ai small{flex:1;min-width:160px;color:#7A5A12;font-size:12px}
.vs-ct{display:flex;justify-content:space-between;align-items:center}.vs-no{font-size:12px;font-weight:700;color:#B8861F;letter-spacing:.06em}
.vs-pl{display:flex;flex-wrap:wrap;gap:4px}.vs-pl span{font-size:11px;font-weight:600;background:#EEF2F8;color:#0B2A5C;border-radius:99px;padding:2px 8px}
.vs-meta{display:flex;flex-wrap:wrap;gap:12px;font-size:12.5px;color:#475467}.vs-meta span{display:inline-flex;gap:4px;align-items:center}.vs-meta svg{width:14px;height:14px}
.vs-wrap{display:grid;grid-template-columns:minmax(340px,440px) minmax(0,1fr);grid-template-areas:"form mid" "form side";gap:16px;align-items:start}
.vs-wrap.ro{grid-template-columns:minmax(0,1fr);grid-template-areas:"mid" "side"}
.vs-form{grid-area:form}.vs-mid{grid-area:mid;min-width:0}.vs-side{grid-area:side;min-width:0}
/* Wide screens: comments and files get their own column on the right, which stays in view and scrolls by itself.
   Sized by the room the page has (container query), so the script never gets squeezed. */
.content:has(.vs-cq){max-width:none}.vs-cq{container-type:inline-size}
@container (min-width:1150px){.vs-wrap.ro{grid-template-columns:minmax(0,1fr) minmax(380px,560px);grid-template-areas:"mid side"}
  .vs-wrap.ro .vs-side{position:sticky;top:12px;max-height:calc(100vh - var(--tabh,0px) - 110px);overflow:auto}}
@container (min-width:1500px){.vs-wrap{grid-template-columns:minmax(300px,380px) minmax(0,1fr) minmax(380px,520px);grid-template-areas:"form mid side"}
  .vs-wrap.ro{grid-template-columns:minmax(0,1fr) minmax(420px,620px)}
  .vs-side{position:sticky;top:12px;max-height:calc(100vh - var(--tabh,0px) - 150px);overflow:auto;padding-right:2px}}
.vs-form{background:#FFFDF8;border:1px solid #E7DFCC;border-radius:14px;padding:16px;max-height:calc(100vh - var(--tabh,0px) - 150px);overflow:auto;color:#1C2333}
.vs-big{font-size:17px !important;font-weight:600}.vs-hook{background:#FFF8E8 !important;font-weight:600;font-size:15px !important;border:1.5px solid #E2AE45 !important}
.vs-body-in{font-size:13.5px !important;line-height:1.55}
.vs-qrow{display:flex;gap:6px;align-items:center;margin-bottom:6px}.vs-qrow>span{width:24px;height:24px;border-radius:50%;background:#0B2A5C;color:#fff;display:grid;place-items:center;font-size:11.5px;font-weight:700;flex:none}
.vs-mm{margin:0;font-size:13px;color:#344054;font-weight:600;line-height:1.4;border-left:3px solid #E2AE45;padding-left:8px}
.vs-chips{display:flex;flex-wrap:wrap;gap:6px}.vs-chips label{display:flex;gap:5px;align-items:center;font-size:13px;border:1px solid #E4DAC6;border-radius:99px;padding:5px 10px;background:#fff;cursor:pointer}
.vs-sh{display:flex;justify-content:space-between;align-items:center;margin:6px 0 8px;color:#0B2A5C}.vs-sh b{display:flex;gap:6px;align-items:center}.vs-sh svg{width:16px;height:16px;color:#B8861F}.vs-sh span{font-size:12.5px;color:#475467}
.vs-sc{background:#fff;border:1px solid #EADFC8;border-radius:12px;padding:10px;margin-bottom:10px}
.vs-sc-h{display:flex;gap:6px;align-items:center;margin-bottom:8px}.vs-sc-h>span{width:26px;height:26px;border-radius:50%;background:#0B2A5C;color:#fff;display:grid;place-items:center;font-size:12px;font-weight:700;flex:none}
.vs-sc-h small{color:#667085}
.vs-sheet{background:#fff;border-radius:12px;padding:34px 38px;box-shadow:0 10px 30px rgba(3,12,32,.25);max-height:calc(100vh - var(--tabh,0px) - 150px);overflow:auto}
.vs-wrap.ro .vs-sheet{max-height:none}
.vs-drop{display:flex;flex-direction:column;align-items:center;gap:4px;border:2px dashed #D9CBA8;border-radius:14px;padding:18px;cursor:pointer;background:#FFFCF4;color:#0B2A5C;text-align:center}
.vs-drop.on{border-color:#0B2A5C;background:#EEF2F8}.vs-drop svg{width:22px;height:22px;color:#B8861F}.vs-drop small{color:#667085}
.vs-up{display:grid;grid-template-columns:minmax(0,1fr) 120px 80px;gap:8px;align-items:center;font-size:12.5px;margin-top:8px}.vs-up span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.vs-up i{display:block;height:7px;border-radius:99px;background:#ECE4D3;overflow:hidden}.vs-up i b{display:block;height:100%;background:linear-gradient(90deg,#F2C462,#C9932E);transition:width .2s}
.vs-view{margin-left:auto}.vs-view button{display:inline-flex;gap:5px;align-items:center}.vs-view svg{width:14px;height:14px}.vs-sum[hidden]{display:none}
.vf-folders{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px}
.vf-folder{display:flex;gap:12px;align-items:center;text-align:left;border:1px solid #EFE6D3;border-radius:14px;background:#fff;padding:12px;cursor:pointer;font:inherit;color:inherit;transition:box-shadow .15s,transform .15s}
.vf-folder:hover{box-shadow:0 10px 24px rgba(16,24,40,.12);transform:translateY(-2px)}
.vf-fic{position:relative;flex:none;width:74px;height:58px;border-radius:6px 10px 10px 10px;background:linear-gradient(180deg,#F6CF73,#E2AE45);box-shadow:inset 0 -6px 0 rgba(0,0,0,.06)}
.vf-fic::before{content:'';position:absolute;left:0;top:-7px;width:30px;height:10px;border-radius:5px 5px 0 0;background:#E9B850}
.vf-peek{position:absolute;inset:7px 7px 12px;border-radius:5px;background:#FFF8E8 center/cover no-repeat;box-shadow:0 1px 3px rgba(0,0,0,.15)}
.vf-fic .vs-av{position:absolute;right:-6px;bottom:-6px;width:26px;height:26px;font-size:10.5px;border:2px solid #fff}
.vf-fb{min-width:0;display:flex;flex-direction:column;gap:2px}.vf-fb b{color:#0B2A5C;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.vf-fb small{color:#667085;font-size:12px}
.vf-fs{display:flex;gap:8px;margin-top:3px;font-size:12px;font-weight:700;color:#344054}.vf-fs span{display:inline-flex;gap:4px;align-items:center}
.vf-crumb{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:2px}.vf-crumb>span{display:inline-flex;gap:6px;align-items:center;color:#0B2A5C}.vf-crumb>span svg{width:16px;height:16px;color:#B8861F}
.vf-crumb em{font-style:normal;font-size:12px;font-weight:700;color:#475467;background:#F2F4F7;border-radius:99px;padding:2px 9px}
.vf-chip{position:absolute;left:7px;top:7px;font-size:10.5px;font-weight:700;border-radius:6px;padding:2px 7px;background:#0B2A5C;color:#fff}.vf-chip.work{background:#E2AE45;color:#3A2A05}.vf-chip.final{background:#12B76A}
.vs-sum{display:flex;flex-wrap:wrap;gap:6px}.vs-sum a{display:inline-flex;gap:6px;align-items:center;font-size:12.5px;color:#344054;border:1px solid #E4DAC6;border-radius:99px;padding:4px 10px;background:#fff}.vs-sum b{color:#0B2A5C}
.vs-dot{width:8px;height:8px;border-radius:50%;background:#0B2A5C}.vs-dot.work{background:#E2AE45}.vs-dot.final{background:#12B76A}
.vs-secs{display:flex;flex-direction:column;gap:12px}
.vs-sec{border:1px solid #EFE6D3;border-left:4px solid #0B2A5C;border-radius:12px;padding:12px;background:#FFFEFB;transition:background .15s,border-color .15s}
.vs-sec.work{border-left-color:#E2AE45}.vs-sec.final{border-left-color:#12B76A;background:#F6FEF9}.vs-sec.on{background:#EEF2F8;border-color:#0B2A5C}
.vs-sec-h{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.vs-sec-h>div{flex:1;min-width:160px}.vs-sec-h b{display:block;color:#0B2A5C;font-size:14.5px}.vs-sec-h small{color:#667085;font-size:12px}
.vs-sec-h em{font-style:normal;font-size:12px;font-weight:700;color:#475467;background:#F2F4F7;border-radius:99px;padding:2px 9px}
.vs-sec-i{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;background:#EEF2F8;color:#0B2A5C;flex:none}.vs-sec.work .vs-sec-i{background:#FFF1D6;color:#B54708}.vs-sec.final .vs-sec-i{background:#D1FADF;color:#067647}.vs-sec-i svg{width:18px;height:18px}
.vs-sec-h label.btn{cursor:pointer}
.vs-empty{margin-top:10px;border:2px dashed #E4DAC6;border-radius:12px;padding:18px;text-align:center;color:#667085;font-size:12.5px;display:flex;flex-direction:column;align-items:center;gap:3px}
.vs-empty svg{width:24px;height:24px;color:#B8861F}.vs-empty b{color:#0B2A5C;font-size:13.5px}
.vf-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(205px,1fr));gap:12px;margin-top:12px}
.vs-tile{border:1px solid #EFE6D3;border-radius:14px;background:#fff;display:flex;flex-direction:column;box-shadow:0 2px 6px rgba(16,24,40,.05);transition:box-shadow .15s,transform .15s}
.vs-tile:hover{box-shadow:0 10px 24px rgba(16,24,40,.12);transform:translateY(-2px)}
.vs-th{position:relative;aspect-ratio:16/10;border:0;border-radius:13px 13px 0 0;display:grid;place-items:center;background:#EEF2F8 center/cover no-repeat;color:#0B2A5C;cursor:zoom-in;overflow:hidden}
.vs-th.img{background-color:#FCE7F6;color:#C11574}.vs-th.vid{background-color:#1C2333;color:#F2C462;cursor:pointer}.vs-th.aud{background-color:#F4EBFF;color:#6941C6;cursor:pointer}.vs-th.pdf{background-color:#FEE4E2;color:#B42318}
.vs-th>svg{width:30px;height:30px}.vs-th.has>svg{display:none}
.vs-play{position:absolute;width:46px;height:46px;border-radius:50%;background:rgba(11,42,92,.78);color:#fff;display:grid;place-items:center;box-shadow:0 4px 14px rgba(0,0,0,.3);transition:transform .15s}
.vs-play svg{width:20px;height:20px;margin-left:3px}.vs-th:not(.has) .vs-play{display:none}.vs-tile:hover .vs-play{transform:scale(1.1)}
.vs-dur{position:absolute;right:7px;bottom:7px;background:rgba(0,0,0,.72);color:#fff;font-size:11px;font-weight:700;border-radius:6px;padding:1px 6px}
.vs-tb{padding:9px 11px 4px;min-width:0}.vs-tb b{display:block;font-size:13px;color:#0B2A5C;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.vs-tb small{display:flex;gap:6px;align-items:center;color:#667085;font-size:11.5px;margin-top:4px;white-space:nowrap;overflow:hidden}
.vs-av{width:20px;height:20px;border-radius:50%;background:#0B2A5C;color:#fff;font-size:9.5px;font-weight:700;display:grid;place-items:center;flex:none}
.vs-ext{font-size:10px;font-weight:800;letter-spacing:.04em;color:#0B2A5C;background:#EEF2F8;border-radius:5px;padding:1px 5px}
.vs-ta{display:flex;align-items:center;border-top:1px solid #F2ECDF;margin-top:6px}
.vs-ta>button,.vs-more>summary{flex:1;display:flex;flex-direction:column;align-items:center;gap:2px;border:0;background:none;padding:7px 4px;font:inherit;font-size:11.5px;font-weight:600;color:#344054;cursor:pointer;list-style:none}
.vs-ta>button:hover,.vs-more>summary:hover{color:#0B2A5C;background:#FAF6EC}.vs-ta>button:first-child{border-bottom-left-radius:13px}.vs-ta>button:disabled{opacity:.5}
.vs-ta svg{width:17px;height:17px}.vs-more{position:relative;flex:0 0 44px}.vs-more>summary{height:100%;justify-content:center;border-bottom-right-radius:13px}.vs-more>summary::-webkit-details-marker{display:none}
.vs-more>div{position:absolute;right:4px;bottom:calc(100% + 4px);z-index:20;background:#fff;border:1px solid #E4DAC6;border-radius:12px;box-shadow:0 14px 34px rgba(16,24,40,.18);padding:5px;min-width:220px;display:flex;flex-direction:column}
.vs-more>div button{display:flex;gap:8px;align-items:center;border:0;background:none;text-align:left;padding:8px 10px;border-radius:8px;font:inherit;font-size:13px;color:#1C2333;cursor:pointer}
.vs-more>div button:hover{background:#F6F1E6}.vs-more>div button.danger{color:#B42318}.vs-more>div svg{width:15px;height:15px}
.vs-lb{position:fixed;inset:0;z-index:1000;background:rgba(5,12,28,.97);display:flex;flex-direction:column;color:#fff}
.vs-lb-top{display:flex;gap:10px;align-items:center;padding:12px 18px;border-bottom:1px solid rgba(255,255,255,.08)}.vs-lb-top>div{flex:1;min-width:0}
.vs-lb-top b{display:block;font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.vs-lb-top small{display:flex;gap:6px;align-items:center;color:#B9C2D3;font-size:12px}
.vs-lb-top .btn{background:rgba(255,255,255,.1);color:#fff;border-color:rgba(255,255,255,.18)}.vs-lb-top .btn svg{width:15px;height:15px}.vs-lb-n{font-size:12.5px;color:#B9C2D3;white-space:nowrap}
.vs-lb-main{flex:1;min-height:0;display:flex;align-items:center;gap:10px;padding:14px}
.vs-lb-stage{flex:1;min-width:0;height:100%;min-height:0;display:flex;align-items:center;justify-content:center;position:relative}
.vs-lb-stage>img,.vs-lb-stage>video{max-width:100%;max-height:100%;object-fit:contain;min-width:0;min-height:0;border-radius:10px;box-shadow:0 20px 60px rgba(0,0,0,.5);background:#000}
.vs-lb-stage>.vs-lb-ph{position:absolute;filter:blur(2px) brightness(.6)}.vs-lb-stage .loading{position:absolute}
.vs-lb-arr{flex:none;width:46px;height:46px;border-radius:50%;border:0;background:rgba(255,255,255,.12);color:#fff;display:grid;place-items:center;cursor:pointer}.vs-lb-arr:hover{background:rgba(255,255,255,.24)}.vs-lb-arr svg{width:22px;height:22px}
.vs-lb-doc{display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center;background:rgba(255,255,255,.06);border-radius:16px;padding:34px 40px;max-width:520px}
.vs-lb-doc>svg{width:44px;height:44px;color:#F2C462}.vs-lb-doc b{font-size:16px;word-break:break-word}.vs-lb-doc small{color:#B9C2D3}
.vs-lb-ctl{display:flex;gap:10px;align-items:center;justify-content:center;padding:10px 18px 16px;flex-wrap:wrap}
.vs-lb-ctl>button{position:relative;width:44px;height:44px;border-radius:50%;border:0;background:rgba(255,255,255,.12);color:#fff;display:grid;place-items:center;cursor:pointer}
.vs-lb-ctl>button:hover{background:rgba(255,255,255,.24)}.vs-lb-ctl>button svg{width:20px;height:20px}
.vs-lb-ctl>button small{position:absolute;bottom:3px;font-size:9px;font-weight:800}.vs-lb-ctl .vs-lb-pp{width:56px;height:56px;background:linear-gradient(135deg,#F2C462,#C9932E);color:#0B2A5C}
.vs-lb-t{font-variant-numeric:tabular-nums;font-size:13px;color:#DDE3EE;min-width:96px;text-align:center}
.vs-lb-ctl label{display:flex;gap:6px;align-items:center;font-size:12.5px;color:#B9C2D3}.vs-lb-ctl select{background:#1C2333;color:#fff;border:1px solid rgba(255,255,255,.2);border-radius:8px;padding:4px 6px}
@media (max-width:700px){.vs-lb-top{flex-wrap:wrap}.vs-lb-arr{width:36px;height:36px}.vs-lb-main{padding:8px;gap:4px}}
.vs-files{display:flex;flex-direction:column;gap:8px;margin-top:12px}
.vs-file{display:flex;gap:10px;align-items:center;border:1px solid #EFE6D3;border-radius:12px;padding:8px 10px;background:#fff}.vs-file>div{flex:1;min-width:0}
.vs-file b{display:block;font-size:13px;color:#0B2A5C;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.vs-file small{color:#667085;font-size:11.5px}
.vs-fi{width:36px;height:36px;border-radius:10px;display:grid;place-items:center;background:#EEF2F8;color:#0B2A5C;flex:none}.vs-fi.img{background:#FCE7F6;color:#C11574}.vs-fi.vid{background:#FFF1D6;color:#B54708}.vs-fi svg{width:18px;height:18px}
@media (max-width:1100px){.vs-wrap,.vs-wrap.ro{grid-template-columns:1fr;grid-template-areas:"form" "mid" "side"}.vs-form,.vs-sheet{max-height:none}.vs-sheet{padding:18px}}
</style>`;
