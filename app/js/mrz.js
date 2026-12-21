// Passport reading without AI: the two coded lines at the bottom of a passport's photo page (the "MRZ") are read
// in this browser by Tesseract (kept on our own site, app/vendor/tesseract), then decoded and checked with the
// check digits printed in the lines themselves. No picture or text leaves the computer.
// Also reads ID cards and visas with 3×30 / 2×36 lines.

const V = '/app/vendor/tesseract/';
let worker = null;

/** Loads Tesseract once (about 7 MB the first time, then the browser keeps it). */
async function getWorker(progress) {
  if (worker) return worker;
  if (!window.Tesseract) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = V + 'tesseract.min.js'; s.onload = ok; s.onerror = () => no(new Error('Could not load the passport reader.')); document.head.append(s); });
  worker = await window.Tesseract.createWorker('eng', 1, { workerPath: V + 'worker.min.js', corePath: V, langPath: V, workerBlobURL: false,
    logger: (m) => progress?.(m.status, m.progress) });
  await worker.setParameters({ tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<', tessedit_pageseg_mode: '6' });
  return worker;
}

/** Draws part of the picture larger, grey and high-contrast (what the reader likes). from/to: share of the height. */
async function prep(file, from = 0, to = 1, rotate = 0) {
  const img = await createImageBitmap(file);
  const w0 = rotate % 180 ? img.height : img.width, h0 = rotate % 180 ? img.width : img.height;
  const full = document.createElement('canvas'); full.width = w0; full.height = h0;
  const fx = full.getContext('2d'); fx.translate(w0 / 2, h0 / 2); fx.rotate(rotate * Math.PI / 180); fx.drawImage(img, -img.width / 2, -img.height / 2);
  const sy = Math.round(h0 * from), sh = Math.round(h0 * (to - from)), scale = Math.min(3, Math.max(1, 2000 / w0));
  const c = document.createElement('canvas'); c.width = Math.round(w0 * scale); c.height = Math.round(sh * scale);
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(full, 0, sy, w0, sh, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height), p = d.data;
  let sum = 0; for (let i = 0; i < p.length; i += 4) sum += (p[i] = p[i + 1] = p[i + 2] = 0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2]);
  const mean = sum / (p.length / 4);
  for (let i = 0; i < p.length; i += 4) { const v = p[i] < mean * 0.72 ? 0 : 255; p[i] = p[i + 1] = p[i + 2] = v; }
  x.putImageData(d, 0, 0);
  return c;
}

/** Finds MRZ-looking lines in OCR text. */
// The reader sometimes sees the filler "<" as K or L, or adds a character. Names: drop an added K/L after "<" and
// turn the trailing filler back into "<". Data lines: the check digits printed in the line decide which extra
// character to drop.
function fixName(l, len) {
  while (l.length > len && /<[KL](?=<)/.test(l)) l = l.replace(/<[KL](?=<)/, '<');
  while (l.length > len && /<[KL]/.test(l)) l = l.replace(/<[KL]/, '<');
  l = l.replace(/<[<KL]*$/, (m) => '<'.repeat(m.length));
  return l.length > len ? l.slice(0, len) : l.padEnd(len, '<');
}
function fixData(lines, idx, len) {
  const l = lines[idx].replace(/(?<=<)[KL](?=[<\d])/g, '<');
  const extra = l.length - len;
  if (extra <= 0) { const ls = [...lines]; ls[idx] = l.padEnd(len, '<'); return ls; }
  let best = null;
  const tryL = (cand) => { const ls = [...lines]; ls[idx] = cand; const p = parse(ls.join('\n')); if (!p) return;
    // Check digits first; then a real country code, and the nationality matching the issuing country.
    const v = p.valid * 10 + (CODES[p.nationality] ? 2 : 0) + (p.nationality === p.issuer ? 1 : 0); if (!best || v > best.v) best = { v, ls }; };
  if (extra === 1) for (let i = 0; i < l.length; i++) tryL(l.slice(0, i) + l.slice(i + 1));
  else if (extra === 2) for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) tryL(l.slice(0, i) + l.slice(i + 1, j) + l.slice(j + 1));
  else tryL(l.slice(0, len));
  return best.ls;
}

/** Finds MRZ-looking lines in OCR text and repairs them. */
export function findLines(text) {
  const lines = String(text || '').toUpperCase().split(/\n+/).map((l) => l.replace(/[^A-Z0-9<]/g, '')).filter((l) => l.length >= 26 && /<[<KL]/.test(l));
  for (const [n, len] of [[2, 44], [3, 30], [2, 36]]) {
    for (let i = 0; i + n <= lines.length; i++) {
      const g = lines.slice(i, i + n);
      const nameAt = n === 3 ? 2 : 0, fits = (l, k) => k === nameAt ? l.length >= len - 8 && l.length <= len + 10 : l.length >= len - 3 && l.length <= len + 3;
      if (!g.every(fits)) continue;
      if (n === 3) { let ls = [g[0], g[1], fixName(g[2], len)]; ls = fixData(ls, 0, len); return fixData(ls, 1, len); }
      return fixData([fixName(g[0], len), g[1]], 1, len);
    }
  }
  return null;
}

/** Reads the picture: the bottom of the page first, then the whole page, then turned around. */
export async function readPhoto(file, progress) {
  const w = await getWorker(progress);
  const tries = [[0.55, 1, 0], [0, 1, 0], [0, 0.45, 180], [0, 1, 90], [0, 1, 270]];
  const texts = []; let best = null;
  for (const [a, b, r] of tries) {
    progress?.('reading', null);
    const { data } = await w.recognize(await prep(file, a, b, r));
    texts.push(data.text);
    const lines = findLines(data.text);
    if (lines) { const p = parse(lines.join('\n')); if (p && p.valid >= p.checks - 1) return { lines, parsed: p }; if (p && (!best || p.valid > best.parsed.valid)) best = { lines, parsed: p }; }
  }
  return best || { lines: null, parsed: null, texts };
}

// ── Decoding ──
const VAL = (ch) => ch === '<' ? 0 : /\d/.test(ch) ? +ch : ch.charCodeAt(0) - 55;
const check = (s) => [...s].reduce((n, ch, i) => n + VAL(ch) * [7, 3, 1][i % 3], 0) % 10;
// Where only digits belong, the reader's look-alike letters are turned back into digits (and the other way round for names).
const digits = (s) => s.replace(/O|Q|D/g, '0').replace(/[IL]/g, '1').replace(/Z/g, '2').replace(/S/g, '5').replace(/B/g, '8').replace(/G/g, '6');
const letters = (s) => s.replace(/0/g, 'O').replace(/1/g, 'I').replace(/5/g, 'S').replace(/8/g, 'B').replace(/2/g, 'Z');
const ok = (field, digit) => /^\d$/.test(digit) && check(field) === +digit;
const date = (yymmdd, future) => {
  if (!/^\d{6}$/.test(yymmdd)) return '';
  const yy = +yymmdd.slice(0, 2), now = new Date().getFullYear() % 100;
  const year = future ? 2000 + yy : (yy > now ? 1900 + yy : 2000 + yy);
  const m = yymmdd.slice(2, 4), d = yymmdd.slice(4, 6);
  return +m >= 1 && +m <= 12 && +d >= 1 && +d <= 31 ? `${year}-${m}-${d}` : '';
};
const name = (s) => {
  const [fam, giv = ''] = letters(s).replace(/<+$/, '').split('<<');
  const nice = (x) => x.replace(/<+/g, ' ').trim().toLowerCase().replace(/(^|[\s'-])\p{L}/gu, (c) => c.toUpperCase());
  return { family: nice(fam), given: nice(giv.replace(/<<+/g, '<')) };
};
const SEX = { M: 'Male', F: 'Female', X: 'Another gender (X)', '<': '' };

/** Decodes MRZ text (2×44 passport, 3×30 ID card, 2×36). Returns fields, a list of failed checks, and how many checks passed. */
export function parse(raw) {
  const L = String(raw || '').toUpperCase().split(/\n+/).map((l) => l.replace(/[^A-Z0-9<]/g, '')).filter(Boolean);
  let f, checks = [];
  if (L.length >= 2 && L[0].length >= 40 && L[1].length >= 40) { // passport (TD3)
    const [a, b] = [L[0].padEnd(44, '<').slice(0, 44), L[1].padEnd(44, '<').slice(0, 44)];
    const num = b.slice(0, 9), dob = digits(b.slice(13, 19)), exp = digits(b.slice(21, 27));
    f = { kind: a[0] === 'P' ? 'Passport' : 'Travel document', issuer: letters(a.slice(2, 5)).replace(/</g, ''), ...name(a.slice(5)), number: num.replace(/</g, ''),
      nationality: letters(b.slice(10, 13)).replace(/</g, ''), dob: date(dob, false), sex: SEX[b[20]] ?? '', expiry: date(exp, true), personal: b.slice(28, 42).replace(/</g, '') };
    checks = [['Passport number', ok(num, digits(b[9]))], ['Date of birth', ok(dob, digits(b[19]))], ['Expiry date', ok(exp, digits(b[27]))],
      ['Whole line', ok(b.slice(0, 10) + digits(b.slice(13, 20)) + digits(b.slice(21, 28)) + b.slice(28, 43), digits(b[43]))]];
  } else if (L.length >= 3 && L[0].length >= 28) { // ID card (TD1)
    const [a, b, c] = L.slice(0, 3).map((l) => l.padEnd(30, '<').slice(0, 30));
    const num = a.slice(5, 14), dob = digits(b.slice(0, 6)), exp = digits(b.slice(8, 14));
    f = { kind: 'Identity card', issuer: letters(a.slice(2, 5)).replace(/</g, ''), ...name(c), number: num.replace(/</g, ''), nationality: letters(b.slice(15, 18)).replace(/</g, ''),
      dob: date(dob, false), sex: SEX[b[7]] ?? '', expiry: date(exp, true), personal: '' };
    checks = [['Document number', ok(num, digits(a[14]))], ['Date of birth', ok(dob, digits(b[6]))], ['Expiry date', ok(exp, digits(b[14]))]];
  } else if (L.length >= 2 && L[0].length >= 34) { // TD2
    const [a, b] = [L[0].padEnd(36, '<').slice(0, 36), L[1].padEnd(36, '<').slice(0, 36)];
    const num = b.slice(0, 9), dob = digits(b.slice(13, 19)), exp = digits(b.slice(21, 27));
    f = { kind: a[0] === 'V' ? 'Visa' : 'Travel document', issuer: letters(a.slice(2, 5)).replace(/</g, ''), ...name(a.slice(5)), number: num.replace(/</g, ''),
      nationality: letters(b.slice(10, 13)).replace(/</g, ''), dob: date(dob, false), sex: SEX[b[20]] ?? '', expiry: date(exp, true), personal: '' };
    checks = [['Document number', ok(num, digits(b[9]))], ['Date of birth', ok(dob, digits(b[19]))], ['Expiry date', ok(exp, digits(b[27]))]];
  } else return null;
  f.issuerName = country(f.issuer); f.nationalityName = country(f.nationality);
  return { ...f, failed: checks.filter(([, v]) => !v).map(([k]) => k), valid: checks.filter(([, v]) => v).length, checks: checks.length };
}

// ISO 3166 three-letter codes used in passports (plus the special ones).
const C = `AFG Afghanistan|ALB Albania|DZA Algeria|AND Andorra|AGO Angola|ATG Antigua and Barbuda|ARG Argentina|ARM Armenia|AUS Australia|AUT Austria|AZE Azerbaijan|BHS Bahamas|BHR Bahrain|BGD Bangladesh|BRB Barbados|BLR Belarus|BEL Belgium|BLZ Belize|BEN Benin|BTN Bhutan|BOL Bolivia|BIH Bosnia and Herzegovina|BWA Botswana|BRA Brazil|BRN Brunei|BGR Bulgaria|BFA Burkina Faso|BDI Burundi|CPV Cabo Verde|KHM Cambodia|CMR Cameroon|CAN Canada|CAF Central African Republic|TCD Chad|CHL Chile|CHN China|COL Colombia|COM Comoros|COG Congo|COD Congo (Democratic Republic)|CRI Costa Rica|CIV Côte d'Ivoire|HRV Croatia|CUB Cuba|CYP Cyprus|CZE Czechia|DNK Denmark|DJI Djibouti|DMA Dominica|DOM Dominican Republic|ECU Ecuador|EGY Egypt|SLV El Salvador|GNQ Equatorial Guinea|ERI Eritrea|EST Estonia|SWZ Eswatini|ETH Ethiopia|FJI Fiji|FIN Finland|FRA France|GAB Gabon|GMB Gambia|GEO Georgia|D Germany|DEU Germany|GHA Ghana|GRC Greece|GRD Grenada|GTM Guatemala|GIN Guinea|GNB Guinea-Bissau|GUY Guyana|HTI Haiti|HND Honduras|HKG Hong Kong|HUN Hungary|ISL Iceland|IND India|IDN Indonesia|IRN Iran|IRQ Iraq|IRL Ireland|ISR Israel|ITA Italy|JAM Jamaica|JPN Japan|JOR Jordan|KAZ Kazakhstan|KEN Kenya|KIR Kiribati|PRK Korea (North)|KOR Korea (South)|RKS Kosovo|KWT Kuwait|KGZ Kyrgyzstan|LAO Laos|LVA Latvia|LBN Lebanon|LSO Lesotho|LBR Liberia|LBY Libya|LIE Liechtenstein|LTU Lithuania|LUX Luxembourg|MAC Macao|MDG Madagascar|MWI Malawi|MYS Malaysia|MDV Maldives|MLI Mali|MLT Malta|MHL Marshall Islands|MRT Mauritania|MUS Mauritius|MEX Mexico|FSM Micronesia|MDA Moldova|MCO Monaco|MNG Mongolia|MNE Montenegro|MAR Morocco|MOZ Mozambique|MMR Myanmar|NAM Namibia|NRU Nauru|NPL Nepal|NLD Netherlands|NZL New Zealand|NIC Nicaragua|NER Niger|NGA Nigeria|MKD North Macedonia|NOR Norway|OMN Oman|PAK Pakistan|PLW Palau|PSE Palestine|PAN Panama|PNG Papua New Guinea|PRY Paraguay|PER Peru|PHL Philippines|POL Poland|PRT Portugal|QAT Qatar|ROU Romania|RUS Russia|RWA Rwanda|KNA Saint Kitts and Nevis|LCA Saint Lucia|VCT Saint Vincent and the Grenadines|WSM Samoa|SMR San Marino|STP Sao Tome and Principe|SAU Saudi Arabia|SEN Senegal|SRB Serbia|SYC Seychelles|SLE Sierra Leone|SGP Singapore|SVK Slovakia|SVN Slovenia|SLB Solomon Islands|SOM Somalia|ZAF South Africa|SSD South Sudan|ESP Spain|LKA Sri Lanka|SDN Sudan|SUR Suriname|SWE Sweden|CHE Switzerland|SYR Syria|TWN Taiwan|TJK Tajikistan|TZA Tanzania|THA Thailand|TLS Timor-Leste|TGO Togo|TON Tonga|TTO Trinidad and Tobago|TUN Tunisia|TUR Türkiye|TKM Turkmenistan|TUV Tuvalu|UGA Uganda|UKR Ukraine|ARE United Arab Emirates|GBR United Kingdom|GBD United Kingdom (overseas territories)|GBN United Kingdom (overseas national)|GBO United Kingdom (overseas citizen)|USA United States|URY Uruguay|UZB Uzbekistan|VUT Vanuatu|VAT Vatican City|VEN Venezuela|VNM Viet Nam|YEM Yemen|ZMB Zambia|ZWE Zimbabwe|UNO United Nations|XXA Stateless|XXB Refugee (1951 Convention)|XXC Refugee (other)|XXX Nationality not stated`;
const CODES = Object.fromEntries(C.split('|').map((x) => [x.slice(0, x.indexOf(' ')), x.slice(x.indexOf(' ') + 1)]));
export const country = (code) => CODES[code] || code || '';
