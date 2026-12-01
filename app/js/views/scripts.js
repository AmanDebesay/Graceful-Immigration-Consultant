// Video Scripts: the owner writes what the marketing team member's video is about: the MAIN MESSAGE, the QUESTIONS
// the video must answer (any number), and one free text body she organizes into the video herself.
// The dashboard shows it as a formal document on the letterhead, makes the PDF (the same page you preview, so
// Tigrinya, Amharic and Arabic text print correctly) and saves it, with any images and videos, in OneDrive:
// Graceful Marketing / Video Scripts / <VS-number> <title>. Publishing gives her a task and adds it to the content plan.
import { db, state, can, esc, icon, fmtDate, modal, confirmBox, toast, fail, callFn, rpc, timeAgo } from '../core.js';
import { thread as dcThread, counts as dcCounts, badge as dcBadge } from '../discussion.js';

const TYPES = [['short', 'Short video (TikTok / Reels / Shorts)'], ['reel', 'Reel'], ['long', 'Long video (YouTube)'], ['story', 'Story'], ['live', 'Live'], ['ad', 'Ad']];
const TYPE = Object.fromEntries(TYPES);
const PLATFORMS = ['TikTok', 'Instagram', 'Facebook', 'YouTube', 'WhatsApp status', 'LinkedIn'];
const LANGS = ['English', 'Tigrinya', 'Amharic', 'Arabic', 'English + Tigrinya', 'English + Amharic'];
const ST = { draft: ['Draft', 'b-gold'], ready: ['With marketing', 'b-navy'], filming: ['Filming', 'b-blue'], editing: ['Editing', 'b-blue'], done: ['Done', 'b-GREEN'] };
const LOGO = '../public/img/logo-emblem.png';
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const staffName = (id) => state.staff.find((x) => x.id === id)?.full_name || '';
const writer = () => can('marketing.approve');
// Files are kept in three sections (each its own OneDrive sub-folder); files from before the sections follow who uploaded them.
const SEC = {
  brief: { t: 'From the office', d: 'Reference images, logos and examples for this video', ic: 'briefcase' },
  work: { t: 'Raw footage & drafts', d: 'Clips, voice-overs and rough cuts while the video is being made', ic: 'camera' },
  final: { t: 'Final video', d: 'The finished cut, ready for RCIC approval', ic: 'award' },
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
      <li>Upload the finished video to the Marketing page and wait for RCIC approval before posting.</li></ul></div>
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
  el.innerHTML = `<div class="toolbar"><div class="seg" id="f">${[['all', 'All'], ['draft', 'Drafts'], ['active', 'With marketing'], ['done', 'Done']].filter(([k]) => writer() || k !== 'draft').map(([k, l]) => `<button data-k="${k}">${l}</button>`).join('')}</div>
    <div class="grow"></div>${writer() ? `<button class="btn btn-gold" id="new">${icon('plus')} New video script</button>` : ''}</div>
    <div class="alert info">${writer() ? 'Write a script, attach images or videos, and publish it to your marketing person. Each script is a formal PDF on the letterhead, saved with its files in OneDrive (Graceful Marketing › Video Scripts).' : 'Scripts from the office for your videos. Open one to read it, download the PDF, add your files and update your progress.'}</div>
    <div id="list"><div class="loading"><div class="spin"></div></div></div>${CSS}`;
  el.querySelector('#new')?.addEventListener('click', async () => {
    const mk = state.staff.find((x) => x.active && x.role === 'marketing');
    const { data, error } = await db.from('video_scripts').insert({ scenes: [], questions: [''], assignee_id: mk?.id || null, due_date: new Date(Date.now() + 3 * 864e5).toLocaleDateString('en-CA') }).select('id').single();
    if (error) return fail(error); location.hash = `#/scripts/${data.id}`;
  });
  let dcPaint = null;
  const draw = async () => {
    el.querySelectorAll('#f button').forEach((b) => b.classList.toggle('on', b.dataset.k === filter));
    let q = db.from('video_scripts').select('id, number, title, platforms, due_date, assignee_id, status, main_message, questions, pdf_saved_at, updated_at, video_script_media(*)').order('created_at', { ascending: false }).limit(300);
    if (filter === 'draft') q = q.eq('status', 'draft'); else if (filter === 'active') q = q.in('status', ['ready', 'filming', 'editing']); else if (filter === 'done') q = q.eq('status', 'done');
    const { data, error } = await q;
    const box = el.querySelector('#list');
    if (error) { box.innerHTML = `<div class="alert err">${esc(error.message)}</div>`; return; }
    box.innerHTML = data.length ? `<div class="vs-cards">${data.map((s) => { const nq = (s.questions || []).filter((x) => String(x || '').trim()).length, late = s.due_date && s.status !== 'done' && s.due_date < new Date().toLocaleDateString('en-CA');
      return `<a class="card vs-card" href="#/scripts/${s.id}"><div class="card-b"><div class="vs-ct"><span class="vs-no">${esc(s.number)}</span><span class="badge ${ST[s.status][1]}">${ST[s.status][0]}</span></div>
        <h4>${esc(s.title)}</h4>${s.main_message ? `<p class="vs-mm">${esc(s.main_message.length > 140 ? s.main_message.slice(0, 140) + '…' : s.main_message)}</p>` : ''}<div class="vs-pl">${(s.platforms || []).map((p) => `<span>${esc(p)}</span>`).join('')}</div>
        <div class="vs-meta"><span>${icon('note')} ${nq} question${nq === 1 ? '' : 's'}</span><span class="vs-dc" data-dc="${s.id}"></span>${(() => { const ms = s.video_script_media || [], n = (k) => ms.filter((m) => secOf(m) === k).length;
          return `<span title="From the office · Raw footage & drafts · Final video">${icon('folder')} ${ms.length ? `${n('brief')} · ${n('work')} · ${n('final')}` : '0 files'}</span>${n('final') ? `<span style="color:#067647;font-weight:700">${icon('award')} Final video in</span>` : ''}`; })()}</div>
        <div class="vs-meta"><span>${icon('user')} ${esc(staffName(s.assignee_id) || 'Unassigned')}</span><span style="${late ? 'color:#B42318;font-weight:700' : ''}">${icon('calendar')} ${s.due_date ? 'Due ' + fmtDate(s.due_date, { month: 'short', day: 'numeric' }) : 'No due date'}</span>${s.pdf_saved_at ? `<span style="color:#067647">${icon('check')} PDF in OneDrive</span>` : ''}</div></div></a>`; }).join('')}</div>`
      : `<div class="card"><div class="empty">${icon('video')}<div>${filter === 'all' ? 'No video scripts yet.' : 'Nothing here.'}</div></div></div>`;
    dcPaint?.();
  };
  dcPaint = async () => { const ids = [...el.querySelectorAll('[data-dc]')].map((x) => x.dataset.dc); const cs = await dcCounts('script', ids).catch(() => ({}));
    el.querySelectorAll('[data-dc]').forEach((x) => { const c = cs[x.dataset.dc]; x.innerHTML = c?.total ? dcBadge(c) : ''; }); };
  el.querySelector('#f').onclick = (e) => { const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return; filter = k; sessionStorage.setItem('gi_vs_f', k); draw(); };
  draw();
}

async function editor(el, id) {
  const [{ data: s, error }, { data: media }, o] = await Promise.all([db.from('video_scripts').select('*').eq('id', id).single(), db.from('video_script_media').select('*').eq('script_id', id).order('created_at'), org()]);
  if (error) { el.innerHTML = `<div class="card"><div class="empty">${icon('video')}<div><b>This script isn't ready for you yet</b><br>The office is still writing it. You'll get a notification and an email as soon as it is published to you.</div><a class="btn btn-sm" href="#/scripts" style="margin-top:10px">${icon('arrowL')} Back to Video Scripts</a></div></div>`; return; }
  const W = writer(), M = media || [];
  let timer = null, saved = JSON.stringify(s), dirtyPdf = false;
  const reload = () => editor(el, id);
  el.innerHTML = `${CSS}<div class="toolbar"><a class="btn btn-sm" href="#/scripts">${icon('arrowL')} Scripts</a><span class="badge ${ST[s.status][1]}">${ST[s.status][0]}</span><span id="st" class="dk-muted" style="font-size:13px">${W ? 'Saves automatically' : ''}</span><div class="grow"></div>
      <button class="btn" id="dl">${icon('file')} Download PDF</button>
      ${s.drive_folder_url ? `<a class="btn" href="${esc(s.drive_folder_url)}" target="_blank" rel="noopener">${icon('folder')} OneDrive folder</a>` : ''}
      ${W ? `<button class="btn" id="save">${icon('external')} Save PDF to OneDrive</button>${s.status === 'draft' ? `<button class="btn btn-gold" id="pub">${icon('bell')} Publish to marketing</button>` : ''}<button class="btn btn-danger" id="del" title="Delete">${icon('trash')}</button>` : ''}</div>
    <div id="ban">${s.pdf_saved_at ? `<div class="alert info">${icon('check')} PDF saved in OneDrive ${timeAgo(s.pdf_saved_at)}${s.pdf_url ? ` · <a href="${esc(s.pdf_url)}" target="_blank" rel="noopener">open it</a>` : ''}. <span id="pdfOld" hidden><b>You changed the script since:</b> click “Save PDF to OneDrive” to update it.</span></div>` : ''}</div>
    ${s.status !== 'draft' ? `<div class="card" style="margin-bottom:14px"><div class="card-b" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><b style="color:#0B2A5C">Progress</b>
      <div class="seg" id="prog">${['ready', 'filming', 'editing', 'done'].map((k) => `<button data-k="${k}" class="${s.status === k ? 'on' : ''}">${ST[k][0]}</button>`).join('')}</div>
      <small class="dk-muted">When the video is finished, upload it on the Marketing page for RCIC approval before posting.</small></div></div>` : ''}
    <div class="vs-wrap${W ? '' : ' ro'}">
      ${W ? `<div class="vs-form" id="form">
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
      <div><div class="vs-sheet" id="prev"></div>
        <div class="card" style="margin-top:14px"><div class="card-h"><h3>${icon('chat')} Comments &amp; questions</h3><small class="dk-muted">${W ? 'Your marketing person can ask here; you are notified' : 'Ask anything about this video; the owner is notified'}</small></div><div class="card-b" id="dcBox"></div></div>
        <div class="card" style="margin-top:14px"><div class="card-h"><h3>${icon('folder')} Files</h3>
          <div class="vs-sum">${Object.entries(SEC).map(([k, x]) => `<a href="javascript:void 0" data-go="${k}"><i class="vs-dot ${k}"></i>${x.t} <b>${M.filter((m) => secOf(m) === k).length}</b></a>`).join('')}</div></div>
          <div class="card-b vs-secs">${Object.entries(SEC).map(([k, x]) => { const fs = M.filter((m) => secOf(m) === k);
            return `<section class="vs-sec ${k}" id="sec-${k}" data-sec="${k}"><div class="vs-sec-h"><span class="vs-sec-i">${icon(x.ic)}</span><div><b>${x.t}</b><small>${x.d}</small></div><em>${fs.length} file${fs.length === 1 ? '' : 's'}</em>
                ${canPut(k) ? `<label class="btn btn-sm">${icon('upload')} Add files<input type="file" data-up="${k}" multiple hidden accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.ppt,.pptx,.zip,.srt,.psd,.ai"></label>` : ''}</div>
              <div class="vs-upl" data-prog="${k}"></div>
              ${fs.length ? `<div class="vs-grid">${fs.map((m) => tile(m, k)).join('')}</div>`
                : `<div class="vs-empty">${canPut(k) ? `Drop files here${k === 'final' && !W ? ' when the video is finished' : ''} · up to 2 GB each` : 'Nothing here yet.'}</div>`}</section>`; }).join('')}</div></div></div></div>`;
  const $ = (q) => el.querySelector(q), prev = $('#prev');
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
      const { data: task } = await db.from('tasks').insert({ title: `Make video: ${s.title} (${s.number})`, details: `Script ${s.number}: open Video Scripts in the dashboard (#/scripts/${id}). Upload the finished video on the Marketing page for RCIC approval before posting.`,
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
  $('#del')?.addEventListener('click', async () => {
    if (!(await confirmBox('Delete script', `Delete ${s.number}? Its files stay in the OneDrive folder.`, 'Delete', true))) return;
    clearTimeout(timer); timer = null;
    const { error: e } = await db.from('video_scripts').delete().eq('id', id); if (e) return fail(e); toast('Script deleted'); location.hash = '#/scripts';
  });
  $('#prog')?.addEventListener('click', async (e) => { const k = e.target.closest('[data-k]')?.dataset.k; if (!k || k === s.status) return; try { await rpc('video_script_progress', { p_id: id, p_status: k }); toast(`Marked: ${ST[k][0]}`); reload(); } catch (err) { fail(err); } });

  // Media → OneDrive, into the section's sub-folder
  const up = async (files, sec) => {
    const { putChunks } = await import('../files.js'), box = el.querySelector(`[data-prog="${sec}"]`);
    for (const f of files) {
      const row = document.createElement('div'); row.className = 'vs-up'; row.innerHTML = `<span>${esc(f.name)}</span><i><b style="width:0%"></b></i><small>0%</small>`; box.appendChild(row);
      try {
        const { upload_url } = await callFn('marketing-files', { action: 'upload_session', script_id: id, section: sec, file_name: f.name, size: f.size });
        const item = await putChunks(upload_url, f, (p) => { row.querySelector('b').style.width = `${Math.round(p * 100)}%`; row.querySelector('small').textContent = `${Math.round(p * 100)}%`; });
        await callFn('marketing-files', { action: 'register', script_id: id, section: sec, item_id: item.id });
        row.querySelector('small').textContent = '✓ in OneDrive';
      } catch (err) { row.querySelector('small').textContent = 'Failed'; fail(err); }
    }
    toast(`Saved in ${SEC[sec].t}`); reload();
  };
  el.querySelectorAll('[data-up]').forEach((inp) => (inp.onchange = (e) => { if (e.target.files.length) up([...e.target.files], inp.dataset.up); }));
  el.querySelectorAll('.vs-sec').forEach((sec) => {
    if (!canPut(sec.dataset.sec)) return;
    sec.addEventListener('dragover', (e) => { e.preventDefault(); sec.classList.add('on'); });
    sec.addEventListener('dragleave', (e) => { if (!sec.contains(e.relatedTarget)) sec.classList.remove('on'); });
    sec.addEventListener('drop', (e) => { e.preventDefault(); sec.classList.remove('on'); if (e.dataTransfer.files.length) up([...e.dataTransfer.files], sec.dataset.sec); });
  });
  el.querySelectorAll('[data-go]').forEach((a) => (a.onclick = () => $(`#sec-${a.dataset.go}`).scrollIntoView({ behavior: 'smooth', block: 'center' })));
  el.querySelectorAll('[data-mv]').forEach((sel) => (sel.onchange = async () => { const to = sel.value; if (!to) return; sel.disabled = true;
    try { await callFn('marketing-files', { action: 'move', id: sel.dataset.mv, section: to }); toast(`Moved to ${SEC[to].t}`); reload(); } catch (err) { fail(err); sel.disabled = false; sel.value = ''; } }));
  // Previews of pictures and videos (short-lived links from OneDrive; the icon stays if there is none)
  if (M.some((m) => /^(image|video)/.test(m.mime))) callFn('marketing-files', { action: 'thumbs', script_id: id }).then((t) => {
    el.querySelectorAll('[data-thumb]').forEach((b) => { const u = t?.[b.dataset.thumb]; if (u) { b.style.backgroundImage = `url("${u}")`; b.classList.add('has'); } });
  }).catch(() => {});
  el.querySelectorAll('[data-open]').forEach((b) => (b.onclick = async () => { const w = window.open('about:blank', '_blank'); try { const r = await callFn('marketing-files', { action: 'open', id: b.dataset.open }); if (w) w.location = r.web_url || r.url; } catch (err) { w?.close(); fail(err); } }));
  el.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = async () => { if (!(await confirmBox('Delete file', 'Move this file to the OneDrive recycle bin and remove it from the script?', 'Delete', true))) return; try { await callFn('marketing-files', { action: 'delete', id: b.dataset.rm }); toast('File deleted'); reload(); } catch (err) { fail(err); } }));
}

function tile(m, k) {
  const kind = /^image/.test(m.mime) ? 'img' : /^video/.test(m.mime) ? 'vid' : /^audio/.test(m.mime) ? 'aud' : 'doc';
  const mine = m.uploaded_by === state.profile.id, moves = Object.keys(SEC).filter((x) => x !== k && canPut(x) && (writer() || mine));
  return `<div class="vs-tile"><button class="vs-th ${kind}" data-open="${m.id}" data-thumb="${m.id}" title="Open">${icon(kind === 'vid' ? 'video' : kind === 'img' ? 'camera' : kind === 'aud' ? 'pulse' : 'file')}${kind === 'vid' ? '<i class="vs-play"></i>' : ''}</button>
    <div class="vs-tb"><b title="${esc(m.name)}">${esc(m.name)}</b><small><span class="vs-av" title="${esc(staffName(m.uploaded_by))}">${initials(m.uploaded_by)}</span>${fsize(m.size)} · ${timeAgo(m.created_at)}</small></div>
    <div class="vs-ta">${moves.length ? `<select class="input" data-mv="${m.id}" title="Move to another section"><option value="">Move to…</option>${moves.map((x) => `<option value="${x}">${SEC[x].t}</option>`).join('')}</select>` : ''}
      ${writer() ? `<button class="btn btn-sm btn-ghost" data-rm="${m.id}" title="Delete">${icon('trash')}</button>` : ''}</div></div>`;
}

const CSS = `<style>
.vs-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:14px}
.vs-card{color:inherit;transition:transform .15s,box-shadow .15s}.vs-card:hover{transform:translateY(-2px);box-shadow:0 18px 40px rgba(0,0,0,.3)}
.vs-card .card-b{display:flex;flex-direction:column;gap:8px}.vs-card h4{margin:0;color:#0B2A5C;font-size:16px;font-family:var(--serif)}
.vs-ct{display:flex;justify-content:space-between;align-items:center}.vs-no{font-size:12px;font-weight:700;color:#B8861F;letter-spacing:.06em}
.vs-pl{display:flex;flex-wrap:wrap;gap:4px}.vs-pl span{font-size:11px;font-weight:600;background:#EEF2F8;color:#0B2A5C;border-radius:99px;padding:2px 8px}
.vs-meta{display:flex;flex-wrap:wrap;gap:12px;font-size:12.5px;color:#475467}.vs-meta span{display:inline-flex;gap:4px;align-items:center}.vs-meta svg{width:14px;height:14px}
.vs-wrap{display:grid;grid-template-columns:minmax(340px,440px) minmax(0,1fr);gap:16px;align-items:start}.vs-wrap.ro{grid-template-columns:minmax(0,1fr)}
.vs-form{background:#FFFDF8;border:1px solid #E7DFCC;border-radius:14px;padding:16px;max-height:calc(100vh - 150px);overflow:auto;color:#1C2333}
.vs-big{font-size:17px !important;font-weight:600}.vs-hook{background:#FFF8E8 !important;font-weight:600;font-size:15px !important;border:1.5px solid #E2AE45 !important}
.vs-body-in{font-size:13.5px !important;line-height:1.55}
.vs-qrow{display:flex;gap:6px;align-items:center;margin-bottom:6px}.vs-qrow>span{width:24px;height:24px;border-radius:50%;background:#0B2A5C;color:#fff;display:grid;place-items:center;font-size:11.5px;font-weight:700;flex:none}
.vs-mm{margin:0;font-size:13px;color:#344054;font-weight:600;line-height:1.4;border-left:3px solid #E2AE45;padding-left:8px}
.vs-chips{display:flex;flex-wrap:wrap;gap:6px}.vs-chips label{display:flex;gap:5px;align-items:center;font-size:13px;border:1px solid #E4DAC6;border-radius:99px;padding:5px 10px;background:#fff;cursor:pointer}
.vs-sh{display:flex;justify-content:space-between;align-items:center;margin:6px 0 8px;color:#0B2A5C}.vs-sh b{display:flex;gap:6px;align-items:center}.vs-sh svg{width:16px;height:16px;color:#B8861F}.vs-sh span{font-size:12.5px;color:#475467}
.vs-sc{background:#fff;border:1px solid #EADFC8;border-radius:12px;padding:10px;margin-bottom:10px}
.vs-sc-h{display:flex;gap:6px;align-items:center;margin-bottom:8px}.vs-sc-h>span{width:26px;height:26px;border-radius:50%;background:#0B2A5C;color:#fff;display:grid;place-items:center;font-size:12px;font-weight:700;flex:none}
.vs-sc-h small{color:#667085}
.vs-sheet{background:#fff;border-radius:12px;padding:34px 38px;box-shadow:0 10px 30px rgba(3,12,32,.25);max-height:calc(100vh - 150px);overflow:auto}
.vs-wrap.ro .vs-sheet{max-height:none}
.vs-drop{display:flex;flex-direction:column;align-items:center;gap:4px;border:2px dashed #D9CBA8;border-radius:14px;padding:18px;cursor:pointer;background:#FFFCF4;color:#0B2A5C;text-align:center}
.vs-drop.on{border-color:#0B2A5C;background:#EEF2F8}.vs-drop svg{width:22px;height:22px;color:#B8861F}.vs-drop small{color:#667085}
.vs-up{display:grid;grid-template-columns:minmax(0,1fr) 120px 80px;gap:8px;align-items:center;font-size:12.5px;margin-top:8px}.vs-up span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.vs-up i{display:block;height:7px;border-radius:99px;background:#ECE4D3;overflow:hidden}.vs-up i b{display:block;height:100%;background:linear-gradient(90deg,#F2C462,#C9932E);transition:width .2s}
.vs-sum{display:flex;flex-wrap:wrap;gap:6px}.vs-sum a{display:inline-flex;gap:6px;align-items:center;font-size:12.5px;color:#344054;border:1px solid #E4DAC6;border-radius:99px;padding:4px 10px;background:#fff}.vs-sum b{color:#0B2A5C}
.vs-dot{width:8px;height:8px;border-radius:50%;background:#0B2A5C}.vs-dot.work{background:#E2AE45}.vs-dot.final{background:#12B76A}
.vs-secs{display:flex;flex-direction:column;gap:12px}
.vs-sec{border:1px solid #EFE6D3;border-left:4px solid #0B2A5C;border-radius:12px;padding:12px;background:#FFFEFB;transition:background .15s,border-color .15s}
.vs-sec.work{border-left-color:#E2AE45}.vs-sec.final{border-left-color:#12B76A;background:#F6FEF9}.vs-sec.on{background:#EEF2F8;border-color:#0B2A5C}
.vs-sec-h{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.vs-sec-h>div{flex:1;min-width:160px}.vs-sec-h b{display:block;color:#0B2A5C;font-size:14.5px}.vs-sec-h small{color:#667085;font-size:12px}
.vs-sec-h em{font-style:normal;font-size:12px;font-weight:700;color:#475467;background:#F2F4F7;border-radius:99px;padding:2px 9px}
.vs-sec-i{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;background:#EEF2F8;color:#0B2A5C;flex:none}.vs-sec.work .vs-sec-i{background:#FFF1D6;color:#B54708}.vs-sec.final .vs-sec-i{background:#D1FADF;color:#067647}.vs-sec-i svg{width:18px;height:18px}
.vs-sec-h label.btn{cursor:pointer}
.vs-empty{margin-top:10px;border:2px dashed #E4DAC6;border-radius:10px;padding:14px;text-align:center;color:#667085;font-size:12.5px}
.vs-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px;margin-top:10px}
.vs-tile{border:1px solid #EFE6D3;border-radius:12px;background:#fff;overflow:hidden;display:flex;flex-direction:column}
.vs-th{position:relative;height:110px;border:0;display:grid;place-items:center;background:#EEF2F8 center/cover no-repeat;color:#0B2A5C;cursor:pointer}
.vs-th.img{background-color:#FCE7F6;color:#C11574}.vs-th.vid{background-color:#FFF1D6;color:#B54708}.vs-th.aud{background-color:#F4EBFF;color:#6941C6}.vs-th svg{width:26px;height:26px}
.vs-th.has svg{display:none}.vs-th:hover{filter:brightness(.96)}
.vs-play{position:absolute;width:34px;height:34px;border-radius:50%;background:rgba(11,42,92,.75);display:grid;place-items:center}.vs-play::after{content:'';border-left:11px solid #fff;border-top:7px solid transparent;border-bottom:7px solid transparent;margin-left:3px}
.vs-th:not(.has) .vs-play{display:none}
.vs-tb{padding:8px 10px 4px;min-width:0}.vs-tb b{display:block;font-size:12.5px;color:#0B2A5C;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.vs-tb small{display:flex;gap:6px;align-items:center;color:#667085;font-size:11.5px;margin-top:3px}
.vs-av{width:20px;height:20px;border-radius:50%;background:#0B2A5C;color:#fff;font-size:9.5px;font-weight:700;display:grid;place-items:center;flex:none}
.vs-ta{display:flex;gap:4px;align-items:center;padding:4px 8px 8px}.vs-ta select{flex:1;min-width:0;height:30px;padding:2px 6px;font-size:12px}
.vs-files{display:flex;flex-direction:column;gap:8px;margin-top:12px}
.vs-file{display:flex;gap:10px;align-items:center;border:1px solid #EFE6D3;border-radius:12px;padding:8px 10px;background:#fff}.vs-file>div{flex:1;min-width:0}
.vs-file b{display:block;font-size:13px;color:#0B2A5C;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.vs-file small{color:#667085;font-size:11.5px}
.vs-fi{width:36px;height:36px;border-radius:10px;display:grid;place-items:center;background:#EEF2F8;color:#0B2A5C;flex:none}.vs-fi.img{background:#FCE7F6;color:#C11574}.vs-fi.vid{background:#FFF1D6;color:#B54708}.vs-fi svg{width:18px;height:18px}
@media (max-width:1100px){.vs-wrap{grid-template-columns:1fr}.vs-form,.vs-sheet{max-height:none}.vs-sheet{padding:18px}}
</style>`;
