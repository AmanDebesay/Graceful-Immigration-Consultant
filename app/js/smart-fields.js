// Smart fields on every form in the dashboard (windows and pages), found by their label:
// - Country / citizenship / nationality boxes: a list to pick from; anything that is not a country is refused
//   (a common other spelling such as "USA" or "UK" is changed to the name in the list).
// - Phone boxes: a country picker in front that puts in the country code (+1, +291 …); a number typed without a code
//   gets the chosen country's code. A country chosen in the same form sets the phone country.
// - Address / location boxes: address search as you type (address.js), filling city, province, postal code and country
//   when the form has those boxes.
// A form's save button will not go ahead while a country box holds something that is not a country.
// To leave a box as it is, put data-nosmart on it (or on a parent).
import { toast } from './core.js';
import { COUNTRY_LIST, findCountry, PROVINCES } from './countries.js';

const SKIP = '[data-nosmart], .ad-list, .cmdk, #gsearch, .topbar';
const RX = {
  phone: /\b(phone|mobile|cell|cellphone|telephone|tel|whatsapp|contact number)\b/i,
  phoneNot: /\b(type|method|prefer|extension|ext|consult|call log|minutes)\b/i,
  country: /\b(country|citizenship|nationality|citizen of)\b/i,
  countryNot: /\b(countries|province|office|code|phone|visited|travel history|in which)\b/i,
  address: /\b(address|street|location)\b/i,
  placeCountryNot: /\b(countries|province|office|code|phone|visited|travel history|in which|citizen|citizenship|nationality|birth|passport|issued)\b/i,
  addressNot: /\b(e-?mail|ip|web|url|link|website|countries|office location|file location|drive|meeting|appointment|event|zoom|video|online)\b/i,
};

function labelOf(el) {
  const f = el.closest('.field, label, td, .row');
  const lab = (el.id && el.ownerDocument.querySelector(`label[for="${CSS.escape(el.id)}"]`)) || f?.querySelector('label');
  return [lab && lab !== el ? lab.textContent : '', el.getAttribute('aria-label'), el.placeholder, el.name].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}
const formOf = (el) => el.closest('.modal-b, form, .card-b, .card, .modal') || el.ownerDocument.body;
function findIn(form, rx, not) {
  return [...form.querySelectorAll('input.input, input:not([type]), input[type="text"], select')].find((x) => { const l = labelOf(x); return rx.test(l) && !(not && not.test(l)); });
}

// ───────── Countries ─────────
function datalist() {
  let dl = document.getElementById('gi-countries');
  if (!dl) {
    dl = document.createElement('datalist'); dl.id = 'gi-countries';
    dl.innerHTML = COUNTRY_LIST.map((c) => `<option value="${c[1].replace(/"/g, '&quot;')}">`).join('');
    document.body.appendChild(dl);
  }
  return dl;
}
function countryBox(el) {
  el.dataset.smart = 'country'; datalist();
  el.setAttribute('list', 'gi-countries'); el.setAttribute('autocomplete', 'off');
  if (!el.placeholder) el.placeholder = 'Start typing, then pick from the list';
  const msg = document.createElement('small'); msg.className = 'sf-msg'; msg.hidden = true; el.insertAdjacentElement('afterend', msg);
  const check = (fix) => {
    const v = el.value.trim();
    if (!v) { el.classList.remove('sf-bad'); delete el.dataset.bad; msg.hidden = true; return; }
    const c = findCountry(v);
    if (c) {
      if (fix && el.value !== c[1]) { el.value = c[1]; el.dispatchEvent(new Event('input', { bubbles: true })); }
      el.classList.remove('sf-bad'); delete el.dataset.bad; msg.hidden = true;
      linkPhones(el, c);
    } else if (fix) {
      el.classList.add('sf-bad'); el.dataset.bad = '1'; msg.hidden = false; msg.textContent = `“${v}” is not in the country list. Pick a country from the list.`;
    }
  };
  el.addEventListener('input', () => check(false));
  el.addEventListener('change', () => check(true));
  el.addEventListener('blur', () => check(true));
  if (el.value) check(true);
}
// A country picked in the form sets the phone country of empty phone boxes in the same form
function linkPhones(countryEl, c) {
  if (!c[2]) return;
  formOf(countryEl).querySelectorAll('select.sf-cc').forEach((s) => {
    const ph = s.nextElementSibling;
    if (ph && !ph.value.replace(/[^\d]/g, '').length) { s.value = c[0]; ph.dataset.cc = c[2]; }
  });
}

// ───────── Phones ─────────
const DIAL = COUNTRY_LIST.filter((c) => c[2]).sort((a, b) => b[2].length - a[2].length);   // longest code first
function codeOf(v) { const d = String(v).replace(/[^\d+]/g, ''); if (!d.startsWith('+')) return null; return DIAL.find((c) => d.slice(1).startsWith(c[2])) || null; }
function phoneBox(el) {
  el.dataset.smart = 'phone';
  if (el.type !== 'tel') try { el.type = 'tel'; } catch { /* keep */ }
  const wrap = document.createElement('div'); wrap.className = 'sf-ph';
  el.parentNode.insertBefore(wrap, el);
  const sel = document.createElement('select'); sel.className = 'input sf-cc'; sel.setAttribute('aria-label', 'Phone country');
  const ordered = [...COUNTRY_LIST.filter((c) => c[2] && ['CA', 'US'].includes(c[0])), ...COUNTRY_LIST.filter((c) => c[2] && !['CA', 'US'].includes(c[0]))];
  sel.innerHTML = ordered.map((c) => `<option value="${c[0]}">${c[1]} (+${c[2]})</option>`).join('');
  wrap.appendChild(sel); wrap.appendChild(el);
  // +1 is shared by Canada and the United States (the +1xxx islands have their own codes): keep whichever of the two is chosen
  const fromValue = () => { const c = codeOf(el.value); return c && c[2] === '1' ? COUNTRY_LIST.find((x) => x[0] === (sel.value === 'US' ? 'US' : 'CA')) : c; };
  const init = fromValue() || (() => { const ce = findIn(formOf(el), RX.country, RX.countryNot); return (ce && findCountry(ce.value)) || null; })() || COUNTRY_LIST.find((c) => c[0] === 'CA');
  sel.value = init[0];
  const code = () => (COUNTRY_LIST.find((c) => c[0] === sel.value) || [])[2] || '1';
  // The number without its country code (spaces and dashes inside the code are ignored)
  const stripCode = (v) => {
    const c = codeOf(v); if (!c) return v.trim();
    let i = v.indexOf('+') + 1, need = c[2].length;
    while (i < v.length && need > 0) { if (/\d/.test(v[i])) need--; i++; }
    return v.slice(i).trim();
  };
  sel.addEventListener('change', () => {
    const rest = stripCode(el.value);
    el.value = `+${code()} ${rest}`.trim();
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.focus();
  });
  el.addEventListener('focus', () => { if (!el.value.trim()) el.value = `+${code()} `; });
  el.addEventListener('blur', () => {
    const v = el.value.trim();
    if (!v || /^\+\d{1,4}$/.test(v)) { if (el.value) { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); } return; }
    if (!v.startsWith('+')) {
      let n = v.replace(/^00/, '');
      if (n !== v) { el.value = `+${n}`; } else { if (code() !== '1') n = n.replace(/^0+/, ''); el.value = `+${code()} ${n}`; }
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const c = fromValue(); if (c) sel.value = c[0];
  });
  el.addEventListener('input', () => { const c = codeOf(el.value); if (c && c[2] !== code() && !(c[2] === '1' && code().startsWith('1'))) sel.value = c[0]; });
}

// ───────── Provinces / states ─────────
// With Canada or the United States (or no country box) the province box offers the list and keeps the two-letter code.
function provinceBox(el) {
  el.dataset.smart = 'province';
  const form = formOf(el), cEl = findIn(form, /\bcountry\b/i, RX.placeCountryNot);
  const listFor = () => { const c = cEl ? findCountry(cEl.value) : null; return c ? PROVINCES[c[1]] || null : PROVINCES.Canada; };
  const msg = document.createElement('small'); msg.className = 'sf-msg'; msg.hidden = true; el.insertAdjacentElement('afterend', msg);
  const id = 'gi-prov-' + Math.random().toString(36).slice(2, 8);
  const dl = document.createElement('datalist'); dl.id = id; document.body.appendChild(dl);
  const setList = () => {
    const L = listFor();
    if (L) { dl.innerHTML = L.map(([k, n]) => `<option value="${k}">${n}</option>`).join(''); el.setAttribute('list', id); el.setAttribute('autocomplete', 'off'); }
    else { el.removeAttribute('list'); el.classList.remove('sf-bad'); delete el.dataset.bad; msg.hidden = true; }
    return L;
  };
  const check = (fix) => {
    const L = setList(), v = el.value.trim();
    if (!L || !v) { el.classList.remove('sf-bad'); delete el.dataset.bad; msg.hidden = true; return; }
    const hit = L.find(([k, n]) => k.toLowerCase() === v.toLowerCase() || n.toLowerCase() === v.toLowerCase() || n.toLowerCase().replace(/\s/g, '') === v.toLowerCase().replace(/[\s.]/g, ''));
    if (hit) { if (fix && el.value !== hit[0]) { el.value = hit[0]; el.dispatchEvent(new Event('input', { bubbles: true })); } el.classList.remove('sf-bad'); delete el.dataset.bad; msg.hidden = true; }
    else if (fix && cEl) { el.classList.add('sf-bad'); el.dataset.bad = '1'; msg.hidden = false; msg.textContent = `“${v}” is not a ${cEl && /united states/i.test(cEl.value) ? 'U.S. state' : 'Canadian province or territory'}. Pick one from the list.`; }
  };
  el.addEventListener('focus', setList);
  el.addEventListener('change', () => check(true));
  el.addEventListener('blur', () => check(true));
  cEl?.addEventListener('change', () => check(true));
  cEl?.addEventListener('input', () => setList());
  if (el.value) check(true); else setList();
}

// ───────── Addresses ─────────
function addressBox(el) {
  el.dataset.smart = 'address';
  const form = formOf(el);
  const f = { city: findIn(form, /\b(city|town)\b/i), province: findIn(form, /\b(province|state|territory)\b/i, /\bstatus\b/i),
    postal: findIn(form, /\b(postal|zip|post code|postcode)\b/i), country: findIn(form, /\bcountry\b/i, RX.placeCountryNot) };
  Object.keys(f).forEach((k) => { if (!f[k] || f[k] === el || f[k].tagName === 'SELECT' && k !== 'country') delete f[k]; });
  import('./address.js').then(({ addressSearch }) => addressSearch(el, f)).catch(() => {});
}

// ───────── Scan ─────────
function enhance(root) {
  if (!root || root.nodeType !== 1) return;
  const els = root.matches?.('input, textarea') ? [root] : root.querySelectorAll('input, textarea');
  els.forEach((el) => {
    if (el.dataset.smart || el.dataset.addr || el.closest(SKIP)) return;
    const t = (el.getAttribute('type') || 'text').toLowerCase();
    if (!['text', 'tel', ''].includes(t) && el.tagName !== 'TEXTAREA') return;
    const l = labelOf(el); if (!l || /search|filter|find/i.test(l)) return;
    if (el.tagName === 'INPUT' && (t === 'tel' || RX.phone.test(l)) && !RX.phoneNot.test(l)) return phoneBox(el);
    if (el.tagName === 'INPUT' && RX.country.test(l) && !RX.countryNot.test(l)) return countryBox(el);
    if (el.tagName === 'INPUT' && /\b(province|state|territory)\b/i.test(l) && !/\b(status|statement|estate)\b/i.test(l)) return provinceBox(el);
    if (RX.address.test(l) && !RX.addressNot.test(l) && (el.tagName === 'INPUT' || +el.rows <= 3)) return addressBox(el);
    el.dataset.smart = 'none';
  });
}

let started = false;
export function initSmartFields() {
  if (started) return; started = true;
  document.head.insertAdjacentHTML('beforeend', `<style id="sf-css">
.sf-ph{display:flex;gap:6px;align-items:stretch}.sf-ph .sf-cc{flex:0 0 132px;width:132px;min-width:0;padding-right:4px;text-overflow:ellipsis}.sf-ph>input{flex:1;min-width:0}
.sf-bad{border-color:#D92D20 !important;box-shadow:0 0 0 3px rgba(217,45,32,.12) !important}.sf-msg{display:block;color:#B42318;font-size:12px;margin-top:3px}
</style>`);
  let q = new Set(), t;
  new MutationObserver((recs) => {
    recs.forEach((r) => r.addedNodes.forEach((n) => { if (n.nodeType === 1) q.add(n); }));
    clearTimeout(t); t = setTimeout(() => { const list = [...q]; q = new Set(); list.forEach((n) => n.isConnected && enhance(n)); }, 60);
  }).observe(document.body, { childList: true, subtree: true });
  enhance(document.body);
  // Do not save while a country box holds something that is not a country
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.modal-f .btn-primary, .modal-f .btn-gold, button[type="submit"], [data-save]');
    if (!b) return;
    const scope = b.closest('.modal, form, .card') || document.body;
    const bad = scope.querySelector('input[data-bad]');
    if (bad) { e.preventDefault(); e.stopImmediatePropagation(); bad.focus(); toast(bad.dataset.smart === 'province' ? 'Pick the province or state from the list before saving.' : 'Pick the country from the list before saving.', true); }
  }, true);
}
