// Fill with AI (owner only): on any form window, read documents and pasted text and propose values for the form's own
// fields (labels, drop-down choices, dates). The owner ticks what to use; nothing is saved until the form's own Save.
// The documents go to the AI (Anthropic) as they are, by the owner's choice (AI with client data is owner-only).
import { state, esc, icon, modal, toast, fail, callFn } from './core.js';

const SKIP_TYPES = new Set(['hidden', 'file', 'button', 'submit', 'reset', 'password', 'image', 'range', 'color']);

/** The fields a person can fill in this form, with the label they see. */
function fieldsOf(root) {
  const out = [];
  const labelOf = (el) => {
    if (el.id) { const l = root.querySelector(`label[for="${CSS.escape(el.id)}"]`); if (l) return l.innerText; }
    const f = el.closest('.field'), l = f?.querySelector('label');
    if (l && !l.contains(el)) return l.innerText;
    const wrap = el.closest('label'); if (wrap) return wrap.innerText;
    return el.getAttribute('aria-label') || el.placeholder || '';
  };
  root.querySelectorAll('input, select, textarea').forEach((el) => {
    if (el.closest('[data-noai]') || el.disabled || el.readOnly || SKIP_TYPES.has(el.type) || (el.type === 'radio' && !el.name)) return;
    if (el.offsetParent === null && el.type !== 'radio') return;   // hidden parts of the form
    const label = String(labelOf(el) || '').replace(/\s+/g, ' ').trim().slice(0, 140);
    if (!label) return;
    if (el.type === 'radio') {   // one field per radio group
      if (out.some((x) => x.radio === el.name)) return;
      const group = [...root.querySelectorAll(`input[type=radio][name="${CSS.escape(el.name)}"]`)];
      const q = el.closest('.field')?.querySelector('label:not(:has(input))')?.innerText || el.closest('fieldset')?.querySelector('legend')?.innerText || el.name;
      out.push({ el: group, radio: el.name, label: String(q).replace(/\s+/g, ' ').trim().slice(0, 140), type: 'choice',
        options: group.map((r) => ({ value: r.value, label: String(r.closest('label')?.innerText || r.value).replace(/\s+/g, ' ').trim().slice(0, 100) })), current: group.find((r) => r.checked)?.value || '' });
      return;
    }
    out.push({ el, label, type: el.tagName === 'SELECT' ? 'choice' : el.type === 'checkbox' ? 'yes/no' : el.tagName === 'TEXTAREA' ? 'long text' : el.type || 'text',
      options: el.tagName === 'SELECT' ? [...el.options].filter((o) => o.value !== '').slice(0, 300).map((o) => ({ value: o.value, label: o.text.trim().slice(0, 100) })) : undefined,
      current: el.type === 'checkbox' ? (el.checked ? 'yes' : 'no') : String(el.value || '').slice(0, 2000) });
  });
  return out;
}

function setValue(f, v) {
  if (f.radio) { const r = f.el.find((x) => x.value === v); if (!r) return false; r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); return true; }
  const el = f.el;
  if (el.type === 'checkbox') el.checked = /^(yes|true|1|on)$/i.test(v);
  else if (el.tagName === 'SELECT') { const o = [...el.options].find((x) => x.value === v) || [...el.options].find((x) => x.text.trim().toLowerCase() === String(v).toLowerCase()); if (!o) return false; el.value = o.value; }
  else el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

/** Opens the Fill with AI window for a form (a modal, or any element holding the fields). */
/** opts.text: text to start with in the paste box (e.g. the client's intake answers). */
export function fillWithAi(root, title = '', opts = {}) {
  const fields = fieldsOf(root);
  if (!fields.length) return fail(new Error('This form has no fields the AI can fill.'));
  let files = [], result = null;
  const mm = modal({ title: `Fill with AI${title ? ' · ' + title : ''}`, wide: true,
    body: `<div data-noai><p class="dk-muted" style="margin:0 0 8px;font-size:12.5px">Add the documents and any text. The AI proposes a value for each of the ${fields.length} fields it can support from them; you choose what to use. Nothing is saved until you press the form's own Save. Documents are sent to the AI (Anthropic) as they are; check every value.</p>
      <div class="ld-drop" id="afDrop" style="border:2px dashed #D9CBA8;border-radius:12px;padding:12px;text-align:center;cursor:pointer;background:#FFFCF4;color:#0B2A5C">${icon('upload')} <b>Drop documents here, or click to choose</b><br><small class="dk-muted">Passport, IRCC letters, forms, receipts, emails, notes: PDF, Word, photos, text. Up to 20.</small><input type="file" id="afIn" multiple hidden></div>
      <div id="afFiles" style="display:flex;flex-wrap:wrap;gap:6px;margin:8px 0"></div>
      <textarea class="input" id="afText" rows="4" placeholder="Or paste text (an email, the client's answers, your notes). Pictures and screenshots can be pasted too (Ctrl+V)."></textarea>
      <div id="afOut" style="margin-top:10px"></div></div>`,
    actions: [{ label: 'Close' }, { label: 'Read & suggest', cls: 'btn-primary', onClick: () => { run(); return false; } }, { label: 'Apply ticked values', cls: 'btn-gold', onClick: () => apply() }] });
  const m = mm.el, $ = (q) => m.querySelector(q), applyBtn = [...m.querySelectorAll('.modal-f .btn')].pop();
  applyBtn.disabled = true;
  if (opts.text) $('#afText').value = opts.text;
  const drawFiles = () => { $('#afFiles').innerHTML = files.map((f, i) => `<span style="background:#fff;border:1px solid #E4DAC6;border-radius:99px;padding:3px 10px;font-size:12px">${esc(f.name)} <button type="button" data-x="${i}" style="border:0;background:none;color:#98A2B3;cursor:pointer" aria-label="Remove">×</button></span>`).join(''); };
  const add = (list) => { files.push(...list); files = files.slice(0, 20); drawFiles(); };
  $('#afDrop').onclick = () => $('#afIn').click();
  $('#afIn').onchange = (e) => { add([...e.target.files]); e.target.value = ''; };
  $('#afDrop').ondragover = (e) => e.preventDefault();
  $('#afDrop').ondrop = (e) => { e.preventDefault(); add([...e.dataTransfer.files]); };
  // Ctrl+V: pasted screenshots, pictures and copied files are added as documents (pasted text goes into the box as usual).
  m.addEventListener('paste', (e) => {
    const list = [...(e.clipboardData?.items || [])].filter((it) => it.kind === 'file').map((it) => it.getAsFile()).filter(Boolean)
      .map((f, i) => (f.name && f.name !== 'image.png' ? f : new File([f], `Pasted ${new Date().toLocaleTimeString('en-CA').replace(/[: ]/g, '')}-${i + 1}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: f.type })));
    if (list.length) { e.preventDefault(); add(list); toast(`${list.length} pasted file${list.length > 1 ? 's' : ''} added`); }
  });
  $('#afFiles').onclick = (e) => { const b = e.target.closest('[data-x]'); if (b) { files.splice(+b.dataset.x, 1); drawFiles(); } };

  async function run() {
    const text = $('#afText').value.trim();
    if (!files.length && !text) return toast('Add a document or paste some text first.');
    const btns = [...m.querySelectorAll('.modal-f .btn')]; btns.forEach((b) => (b.disabled = true));
    $('#afOut').innerHTML = `<div class="loading" style="min-height:60px"><div class="spin"></div>Reading ${files.length ? `${files.length} document${files.length > 1 ? 's' : ''}` : 'the text'}…</div>`;
    try {
      const { prepare } = await import('./views/intake.js');
      const prepared = [];
      for (const f of files) prepared.push(await prepare(f));
      const r = await callFn('ai-intake', { mode: 'fill', title: title || document.title, page: location.hash.split('?')[0], text, files: prepared,
        fields: fields.map((f, i) => ({ key: 'f' + i, label: f.label, type: f.type, options: f.options, current: f.current })) });
      result = (r.fields || []).map((x) => ({ ...x, f: fields[+String(x.key).slice(1)] })).filter((x) => x.f && String(x.value ?? '').trim() !== '' && String(x.value) !== String(x.f.current));
      const label = (f, v) => f.options ? (f.options.find((o) => o.value === v)?.label || v) : v;
      $('#afOut').innerHTML = `${r.summary ? `<div class="alert info" style="display:block">${esc(r.summary)}</div>` : ''}
        ${result.length ? `<table class="t"><thead><tr><th style="width:32px"></th><th>Field</th><th>Now</th><th>AI suggestion</th></tr></thead><tbody>${result.map((x, i) => `<tr><td><input type="checkbox" data-use="${i}" ${String(x.f.current || '').trim() && x.f.current !== 'no' ? '' : 'checked'}></td>
          <td><b>${esc(x.f.label)}</b>${x.why ? `<br><small class="dk-muted">${esc(x.why)}</small>` : ''}</td><td><small>${esc(label(x.f, x.f.current) || '—')}</small></td><td>${esc(label(x.f, String(x.value)))}</td></tr>`).join('')}</tbody></table>
          <small class="dk-muted">Fields already filled are not ticked; tick them to replace.</small>` : '<div class="empty" style="padding:14px">Nothing new to fill from these documents.</div>'}
        ${(r.missing || []).length ? `<p style="margin:10px 0 0"><b>Not in the documents:</b> ${r.missing.map(esc).join(' · ')}</p>` : ''}`;
      applyBtn.disabled = !result.length;
    } catch (e) { $('#afOut').innerHTML = ''; fail(e); }
    btns.forEach((b) => (b.disabled = false)); applyBtn.disabled = !result?.length;
  }
  function apply() {
    if (!result?.length) throw new Error('Press "Read & suggest" first.');
    let n = 0, miss = 0;
    m.querySelectorAll('[data-use]:checked').forEach((c) => { const x = result[+c.dataset.use]; setValue(x.f, String(x.value)) ? n++ : miss++; });
    toast(`${n} field${n === 1 ? '' : 's'} filled${miss ? `, ${miss} could not be set` : ''}. Check them, then save the form.`);
  }
  drawFiles();
}

/** Adds the "Fill with AI" button to form windows (owner only). Called for every window that opens. */
export function offerAiFill(overlay) {
  if (state.profile?.role !== 'owner') return;
  const modalEl = overlay.querySelector('.modal'), head = overlay.querySelector('.modal-h');
  if (!modalEl || !head || head.querySelector('.ai-fill-btn')) return;
  const title = head.querySelector('h3')?.textContent || '';
  if (/AI|Check before recording|Confirm|Delete|Remove/i.test(title) || modalEl.querySelector('[data-noai]')) return;
  if (fieldsOf(modalEl.querySelector('.modal-b') || modalEl).length < 3) return;
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'btn btn-sm ai-fill-btn'; b.style.marginLeft = 'auto'; b.style.marginRight = '6px';
  b.innerHTML = `${icon('sparkle')} Fill with AI`;
  b.onclick = () => fillWithAi(modalEl.querySelector('.modal-b') || modalEl, title);
  head.insertBefore(b, head.querySelector('[data-x]'));
}
