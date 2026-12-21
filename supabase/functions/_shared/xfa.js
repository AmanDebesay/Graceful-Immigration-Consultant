// Fills IRCC's Adobe (XFA) forms without changing anything else in the file.
// IRCC forms are encrypted (AES-128, no password to open) and carry Adobe's usage-rights signature. The answers live in
// one XML stream, "datasets". We read the file's index, find and decrypt that stream, let the caller edit the XML, then
// APPEND the new stream and a new index to the end of the file — exactly what Adobe Reader does when you save a filled
// form — so IRCC's original bytes, its signature and the Validate/barcode scripts stay untouched.
// Some forms (e.g. IMM 5669) ship with no "datasets" stream: then a new one is added and the form's list of XML parts
// (/XFA in the AcroForm dictionary) is written again with it, which is also what Adobe does when it first saves them.
// Plain JavaScript (no types) so it runs in the Supabase functions (Deno) and in a browser for testing.

// ── bytes ⇄ text (one char per byte, so offsets match) ──
const toStr = (b, s = 0, e = b.length) => { let out = ''; for (let i = s; i < e; i += 8192) out += String.fromCharCode.apply(null, b.subarray(i, Math.min(e, i + 8192))); return out; };
const toBytes = (s) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };
const concat = (...parts) => { const n = parts.reduce((t, p) => t + p.length, 0), out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const hexBytes = (h) => { h = h.replace(/[^0-9a-f]/gi, ''); if (h.length % 2) h += '0'; const b = new Uint8Array(h.length / 2); for (let i = 0; i < b.length; i++) b[i] = parseInt(h.substr(i * 2, 2), 16); return b; };
const toHex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');

// ── MD5 (needed for PDF encryption keys; not part of WebCrypto) ──
function md5(bytes) {
  const K = new Uint32Array(64), S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0;
  const n = bytes.length, total = ((n + 8) >> 6) + 1, w = new Uint32Array(total * 16);
  for (let i = 0; i < n; i++) w[i >> 2] |= bytes[i] << ((i % 4) * 8);
  w[n >> 2] |= 0x80 << ((n % 4) * 8);
  w[total * 16 - 2] = (n * 8) >>> 0; w[total * 16 - 1] = Math.floor((n * 8) / 2 ** 32) >>> 0;
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let j = 0; j < total; j++) {
    let a = a0, b = b0, c = c0, d = d0;
    for (let i = 0; i < 64; i++) {
      let f, g;
      if (i < 16) { f = (b & c) | (~b & d); g = i; } else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
      else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; } else { f = c ^ (b | ~d); g = (7 * i) % 16; }
      const t = d; d = c; c = b;
      const x = (a + f + K[i] + w[j * 16 + g]) >>> 0, s = S[(i >> 4) * 4 + (i % 4)];
      b = (b + ((x << s) | (x >>> (32 - s)))) >>> 0; a = t;
    }
    a0 = (a0 + a) >>> 0; b0 = (b0 + b) >>> 0; c0 = (c0 + c) >>> 0; d0 = (d0 + d) >>> 0;
  }
  const out = new Uint8Array(16);
  [a0, b0, c0, d0].forEach((v, i) => { for (let k = 0; k < 4; k++) out[i * 4 + k] = (v >>> (8 * k)) & 255; });
  return out;
}

// ── zlib (FlateDecode) via the built-in compression streams ──
async function pipe(bytes, stream) { const s = new Blob([bytes]).stream().pipeThrough(stream); return new Uint8Array(await new Response(s).arrayBuffer()); }
const inflate = (b) => pipe(b, new DecompressionStream('deflate'));
const deflate = (b) => pipe(b, new CompressionStream('deflate'));

// ── tiny PDF syntax helpers ──
// The text of the dictionary that starts at or after pos ("<< ... >>"), skipping strings so their bytes never confuse us.
function dictAt(s, pos) {
  const start = s.indexOf('<<', pos); if (start < 0) throw new Error('PDF: dictionary not found');
  let depth = 0, i = start;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '(') { i = skipString(s, i); continue; }
    if (ch === '<' && s[i + 1] === '<') { depth++; i += 2; continue; }
    if (ch === '>' && s[i + 1] === '>') { depth--; i += 2; if (!depth) return { text: s.slice(start, i), end: i }; continue; }
    if (ch === '<') { const e = s.indexOf('>', i); i = e + 1; continue; }   // hex string
    i++;
  }
  throw new Error('PDF: unterminated dictionary');
}
function skipString(s, i) {   // i at "(" → index after the matching ")"
  let depth = 0;
  for (; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\') { i++; continue; }
    if (ch === '(') depth++; else if (ch === ')' && !--depth) return i + 1;
  }
  return i;
}
const noStrings = (t) => { let out = '', i = 0; while (i < t.length) { if (t[i] === '(') { const e = skipString(t, i); out += '()'; i = e; } else out += t[i++]; } return out; };
const num = (d, key) => { const m = noStrings(d).match(new RegExp(`/${key}\\s+(-?\\d+)(?!\\s+\\d+\\s+R)`)); return m ? +m[1] : null; };
const ref = (d, key) => { const m = noStrings(d).match(new RegExp(`/${key}\\s+(\\d+)\\s+(\\d+)\\s+R`)); return m ? [+m[1], +m[2]] : null; };
function strVal(d, key) {   // a string value (literal or hex) as bytes
  const i = d.search(new RegExp(`/${key}[\\s(<]`)); if (i < 0) return null;
  let j = i + key.length + 1; while (/\s/.test(d[j])) j++;
  if (d[j] === '<') return hexBytes(d.slice(j + 1, d.indexOf('>', j)));
  if (d[j] !== '(') return null;
  const e = skipString(d, j), raw = d.slice(j + 1, e - 1), out = [];
  for (let k = 0; k < raw.length; k++) {
    const ch = raw[k];
    if (ch !== '\\') { out.push(ch.charCodeAt(0)); continue; }
    const nx = raw[++k];
    const esc = { n: 10, r: 13, t: 9, b: 8, f: 12, '(': 40, ')': 41, '\\': 92 }[nx];
    if (esc !== undefined) out.push(esc);
    else if (/[0-7]/.test(nx)) { let o = nx; while (o.length < 3 && /[0-7]/.test(raw[k + 1])) o += raw[++k]; out.push(parseInt(o, 8) & 255); }
    else if (nx === '\r') { if (raw[k + 1] === '\n') k++; } else if (nx !== '\n') out.push(nx.charCodeAt(0));
  }
  return new Uint8Array(out);
}

// ── the file's index (classic tables and/or xref streams, following /Prev back through earlier updates) ──
async function readIndex(b, s) {
  const start = +[...s.slice(-2048).matchAll(/startxref\s+(\d+)/g)].pop()[1];
  const entries = new Map(); let trailer = null, at = start; const seen = new Set();
  while (at != null && !seen.has(at)) {
    seen.add(at);
    let t;
    if (s.startsWith('xref', at)) {
      let i = at + 4; const tp = s.indexOf('trailer', i);
      const body = s.slice(i, tp).trim().split(/\r\n|\r|\n/); let k = 0;
      while (k < body.length) {
        const [first, count] = body[k++].trim().split(/\s+/).map(Number);
        for (let n = 0; n < count; n++, k++) { const [o, g, f] = body[k].trim().split(/\s+/); const id = first + n; if (!entries.has(id) && f === 'n') entries.set(id, { t: 1, off: +o, gen: +g }); else if (!entries.has(id)) entries.set(id, { t: 0 }); }
      }
      t = dictAt(s, tp).text;
      const xs = num(t, 'XRefStm'); if (xs != null) await readXrefStream(b, s, xs, entries);
    } else t = await readXrefStream(b, s, at, entries);
    trailer = trailer || t;
    at = num(t, 'Prev');
  }
  return { entries, trailer, start };
}
async function readXrefStream(b, s, at, entries) {
  const d = dictAt(s, at), dict = d.text;
  const len = num(dict, 'Length'), ds = streamStart(s, d.end);
  let data = b.subarray(ds, ds + len);
  if (/\/FlateDecode/.test(dict)) data = await inflate(data);
  const W = noStrings(dict).match(/\/W\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s*\]/).slice(1).map(Number), row = W[0] + W[1] + W[2];
  const pred = num(dict, 'Predictor');
  if (pred && pred >= 10) {   // PNG predictors: each row starts with a filter byte
    const cols = num(dict, 'Columns') || row, out = new Uint8Array((data.length / (cols + 1)) * cols); let prev = new Uint8Array(cols);
    for (let r = 0; r * (cols + 1) < data.length; r++) {
      const f = data[r * (cols + 1)], line = data.subarray(r * (cols + 1) + 1, (r + 1) * (cols + 1)), cur = new Uint8Array(cols);
      for (let i = 0; i < cols; i++) { const left = i ? cur[i - 1] : 0, up = prev[i], ul = i ? prev[i - 1] : 0;
        cur[i] = (line[i] + (f === 0 ? 0 : f === 1 ? left : f === 2 ? up : f === 3 ? (left + up) >> 1 : paeth(left, up, ul))) & 255; }
      out.set(cur, r * cols); prev = cur;
    }
    data = out;
  }
  const idx = noStrings(dict).match(/\/Index\s*\[([^\]]*)\]/); const ranges = idx ? idx[1].trim().split(/\s+/).map(Number) : [0, num(dict, 'Size')];
  const field = (o, w, def) => { if (!w) return def; let v = 0; for (let i = 0; i < w; i++) v = v * 256 + data[o + i]; return v; };
  let p = 0;
  for (let r = 0; r < ranges.length; r += 2) for (let n = 0; n < ranges[r + 1]; n++, p += row) {
    const id = ranges[r] + n; if (entries.has(id)) continue;
    const type = field(p, W[0], 1), f2 = field(p + W[0], W[1], 0), f3 = field(p + W[0] + W[1], W[2], 0);
    entries.set(id, type === 1 ? { t: 1, off: f2, gen: f3 } : type === 2 ? { t: 2, stm: f2, idx: f3 } : { t: 0 });
  }
  return dict;
}
const paeth = (a, b, c) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };
const streamStart = (s, after) => { const i = s.indexOf('stream', after); let j = i + 6; if (s[j] === '\r') j++; if (s[j] === '\n') j++; return j; };

// ── encryption (Standard security handler, AES-128 "AESV2", R4 — what IRCC uses) ──
const PAD = hexBytes('28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A');
// The dictionary with its nested dictionaries blanked out, so /Length etc. are read at the top level only
// (the crypt filter inside /CF has its own /Length).
function topLevel(d) {
  const t = noStrings(d); let out = '', depth = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '<' && t[i + 1] === '<') { depth++; out += depth === 1 ? '<<' : ''; i++; continue; }
    if (t[i] === '>' && t[i + 1] === '>') { out += depth === 1 ? '>>' : ''; depth--; i++; continue; }
    if (depth <= 1) out += t[i];
  }
  return out;
}
async function fileKey(encDict, id0) {
  const top = topLevel(encDict), V = num(top, 'V'), R = num(top, 'R');
  if (!/\/Standard/.test(encDict)) throw new Error('This form uses an encryption the dashboard does not support yet.');
  if (V >= 5 || R >= 5) throw new Error('This form uses AES-256 encryption, which the dashboard does not support yet.');
  const n = (num(top, 'Length') || 40) / 8, P = num(top, 'P'), O = strVal(encDict, 'O');
  const p = new Uint8Array(4); new DataView(p.buffer).setInt32(0, P, true);
  const noMeta = R >= 4 && /\/EncryptMetadata\s+false/.test(encDict);
  let k = md5(concat(PAD, O.subarray(0, 32), p, id0, noMeta ? new Uint8Array([255, 255, 255, 255]) : new Uint8Array(0)));
  if (R >= 3) for (let i = 0; i < 50; i++) k = md5(k.subarray(0, n));
  const aes = /\/AESV2/.test(encDict);
  if (!aes) throw new Error('This form uses RC4 encryption, which the dashboard does not support yet.');
  return k.subarray(0, n);
}
const objKey = (key, n, g) => md5(concat(key, new Uint8Array([n & 255, (n >> 8) & 255, (n >> 16) & 255, g & 255, (g >> 8) & 255]), toBytes('sAlT'))).subarray(0, Math.min(key.length + 5, 16));
async function aesDecrypt(key, data) { const k = await crypto.subtle.importKey('raw', key, 'AES-CBC', false, ['decrypt']); return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv: data.subarray(0, 16) }, k, data.subarray(16))); }
async function aesEncrypt(key, data) { const iv = crypto.getRandomValues(new Uint8Array(16)), k = await crypto.subtle.importKey('raw', key, 'AES-CBC', false, ['encrypt']); return concat(iv, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, k, data))); }

// ── objects ──
function makeReader(b, s, idx, key) {
  const cache = new Map();
  async function stream(n) {   // { dict, data (decrypted + inflated) }
    const e = idx.entries.get(n); if (!e || e.t !== 1) throw new Error(`PDF: stream ${n} not found`);
    const d = dictAt(s, e.off), ds = streamStart(s, d.end);
    let len = num(d.text, 'Length');
    if (len == null) { const lr = ref(d.text, 'Length'); len = lr ? +(await obj(lr[0])).trim().match(/^\d+/)[0] : s.indexOf('endstream', ds) - ds; }
    let data = b.subarray(ds, ds + len);
    if (key) data = await aesDecrypt(objKey(key, n, e.gen), data);
    if (/\/FlateDecode/.test(d.text)) data = await inflate(data);
    return { dict: d.text, data, gen: e.gen };
  }
  async function obj(n) {   // the object's text (dicts/arrays/numbers), from the file or from an object stream
    if (cache.has(n)) return cache.get(n);
    const e = idx.entries.get(n); if (!e || !e.t) throw new Error(`PDF: object ${n} not found`);
    let text;
    if (e.t === 1) { const i = s.indexOf('obj', e.off) + 3, end = s.indexOf('endobj', i); text = s.slice(i, end); }
    else {
      const st = await stream(e.stm), first = num(st.dict, 'First'), all = toStr(st.data), head = all.slice(0, first).trim().split(/\s+/).map(Number);
      const ofs = []; for (let k = 0; k < head.length; k += 2) ofs.push([head[k], head[k + 1]]);
      const k = ofs.findIndex(([id]) => id === n), a = first + ofs[k][1], z = k + 1 < ofs.length ? first + ofs[k + 1][1] : all.length;
      text = all.slice(a, z);
    }
    cache.set(n, text); return text;
  }
  return { stream, obj };
}

/** Reads the form's data. → { xml, edition } */
export async function readXfa(bytes) { const st = await open(bytes); return { xml: st.xml, edition: st.edition }; }
/** Reads the form's template (its fields, captions and which answers are required) as XML text, or null. */
export async function readTemplate(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), s = toStr(b);
  const idx = await readIndex(b, s), tr = idx.trailer;
  const encRef = ref(tr, 'Encrypt'), ids = noStrings(tr).match(/\/ID\s*\[\s*<([0-9a-fA-F\s]*)>/);
  const key = encRef ? await fileKey(await makeReader(b, s, idx, null).obj(encRef[0]), hexBytes(ids ? ids[1] : '')) : null;
  const R = makeReader(b, s, idx, key);
  const root = await R.obj(ref(tr, 'Root')[0]);
  let acro = ref(root, 'AcroForm') ? await R.obj(ref(root, 'AcroForm')[0]) : (root.match(/\/AcroForm\s*(<<[\s\S]*)/) || [])[1];
  if (!acro) return null;
  acro = acro.trim().startsWith('<<') ? dictAt(acro.trim(), 0).text : acro;
  const xr = ref(acro, 'XFA'), arr = xr ? await R.obj(xr[0]) : (noStrings(acro).match(/\/XFA\s*(\[[^\]]*\])/) || [])[1];
  if (!arr) return null;
  for (const m of noStrings(arr).matchAll(/(\d+)\s+(\d+)\s+R/g)) {
    try { const xml = new TextDecoder('utf-8').decode((await R.stream(+m[1])).data); if (/<template[^>]*xfa-template/.test(xml)) return xml; } catch { /* not a stream we can read */ }
  }
  return null;
}

async function open(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), s = toStr(b);
  if (!s.startsWith('%PDF-')) throw new Error('This is not a PDF.');
  const idx = await readIndex(b, s), tr = idx.trailer;
  const encRef = ref(tr, 'Encrypt'), ids = noStrings(tr).match(/\/ID\s*\[\s*<([0-9a-fA-F\s]*)>/);
  const key = encRef ? await fileKey(await makeReader(b, s, idx, null).obj(encRef[0]), hexBytes(ids ? ids[1] : '')) : null;
  const R = makeReader(b, s, idx, key);
  const root = await R.obj(ref(tr, 'Root')[0]);
  let acro = ref(root, 'AcroForm') ? await R.obj(ref(root, 'AcroForm')[0]) : (root.match(/\/AcroForm\s*(<<[\s\S]*)/) || [])[1];
  if (!acro) throw new Error('This PDF has no form in it.');
  acro = acro.startsWith('<<') || acro.trim().startsWith('<<') ? dictAt(acro, 0).text : acro;
  const xr = ref(acro, 'XFA');
  let arr = xr ? await R.obj(xr[0]) : (noStrings(acro).match(/\/XFA\s*(\[[^\]]*\])/) || [])[1];
  if (!arr) throw new Error('This form is not an IRCC (Adobe XFA) form.');
  const refs = [...noStrings(arr).matchAll(/(\d+)\s+(\d+)\s+R/g)].map((m) => +m[1]);
  for (const n of refs) {
    const st = await R.stream(n), xml = new TextDecoder('utf-8').decode(st.data);
    if (/<xfa:datasets[\s>]/.test(xml)) {
      const edition = (xml.match(/<FormNumber\s*>\s*([^<]+?)\s*<\/FormNumber/) || [])[1] || null;
      return { b, s, idx, key, n, gen: st.gen, xml, edition, tr, encRef };
    }
  }
  // No datasets yet: only supported when /XFA is written inside an AcroForm dictionary that is its own object
  const aRef = ref(root, 'AcroForm');
  if (!aRef || xr) throw new Error('The form data (datasets) was not found in this PDF.');
  const aEntry = idx.entries.get(aRef[0]);
  return { b, s, idx, key, n: null, gen: 0, tr, encRef, edition: null, xml: '<xfa:datasets xmlns:xfa="http://www.xfa.org/schema/xfa-data/1.0/"><xfa:data/></xfa:datasets>',
    acro: { n: aRef[0], gen: aEntry.t === 1 ? aEntry.gen : 0, text: acro, inStream: aEntry.t !== 1 } };
}

// Literal "( … )" string → its bytes
function unescapeLit(t) {
  const out = []; const E = { n: 10, r: 13, t: 9, b: 8, f: 12 };
  for (let i = 0; i < t.length; i++) {
    let c = t[i];
    if (c !== '\\') { out.push(c.charCodeAt(0) & 255); continue; }
    c = t[++i];
    if (c in E) out.push(E[c]);
    else if (/[0-7]/.test(c)) { let o = c; while (o.length < 3 && /[0-7]/.test(t[i + 1])) o += t[++i]; out.push(parseInt(o, 8) & 255); }
    else if (c === '\r') { if (t[i + 1] === '\n') i++; }
    else if (c !== '\n' && c != null) out.push(c.charCodeAt(0) & 255);
  }
  return new Uint8Array(out);
}
// Every string in an object's text, changed by fn(bytes) → bytes, and written back as <hex>
async function mapStrings(t, fn) {
  let out = '', i = 0;
  while (i < t.length) {
    if (t[i] === '(') { const e = skipString(t, i); out += `<${toHex(await fn(unescapeLit(t.slice(i + 1, e - 1))))}>`; i = e; }
    else if (t[i] === '<' && t[i + 1] === '<') { out += '<<'; i += 2; }
    else if (t[i] === '<') { const e = t.indexOf('>', i); out += `<${toHex(await fn(hexBytes(t.slice(i + 1, e))))}>`; i = e + 1; }
    else out += t[i++];
  }
  return out;
}
// The AcroForm dictionary again, with "(datasets) n 0 R" added before the closing part of /XFA
async function acroWithDatasets(st, dsNum) {
  const k = st.key && objKey(st.key, st.acro.n, st.acro.gen);
  let t = st.acro.text.trim();
  if (k && !st.acro.inStream) t = await mapStrings(t, (x) => aesDecrypt(k, x));   // strings in a top-level object are encrypted
  const plain = (x) => toStr(x);
  // read /XFA [ … ] as (name, ref) pairs
  let at = -1; for (let j = 0; j < t.length; j++) { if (t[j] === '(') { j = skipString(t, j) - 1; continue; } if (/^\/XFA\s*\[/.test(t.slice(j, j + 12))) { at = j; break; } }
  if (at < 0) throw new Error('This form is not an IRCC (Adobe XFA) form.');
  const open = t.indexOf('[', at); let i = open + 1, pairs = [], name = null;
  while (i < t.length && t[i] !== ']') {
    if (t[i] === '(') { const e = skipString(t, i); name = plain(unescapeLit(t.slice(i + 1, e - 1))); i = e; }
    else if (t[i] === '<') { const e = t.indexOf('>', i); name = plain(hexBytes(t.slice(i + 1, e))); i = e + 1; }
    else { const m = t.slice(i).match(/^\s*(\d+)\s+(\d+)\s+R/); if (m) { pairs.push([name, `${m[1]} ${m[2]} R`]); i += m[0].length; } else i++; }
  }
  const close = i;
  const last = pairs.findIndex(([nm]) => nm === 'postamble' || nm === '</xdp:xdp>');
  pairs.splice(last < 0 ? pairs.length : last, 0, ['datasets', `${dsNum} 0 R`]);
  const lit = (x) => `(${x.replace(/[\\()]/g, (c) => '\\' + c)})`;
  t = `${t.slice(0, open + 1)}${pairs.map(([nm, r]) => `${lit(nm)} ${r}`).join(' ')}${t.slice(close)}`;
  if (k) t = await mapStrings(t, (x) => aesEncrypt(k, x));
  return t;
}

/** Fills the form: edit(xmlDocument) changes the data; returns the new PDF bytes (original + appended update). */
export async function fillXfa(bytes, edit, dom = globalThis) {
  const st = await open(bytes);
  const doc = new dom.DOMParser().parseFromString(st.xml, 'text/xml');
  await edit(doc);
  const xml = new dom.XMLSerializer().serializeToString(doc).replace(/^<\?xml[^>]*\?>\s*/, '');
  const { b, tr, idx } = st; let size = num(tr, 'Size');
  const dsNum = st.n ?? size++, dsGen = st.n == null ? 0 : st.gen;
  let data = await deflate(new TextEncoder().encode(xml));
  if (st.key) data = await aesEncrypt(objKey(st.key, dsNum, dsGen), data);
  const objs = [{ n: dsNum, gen: dsGen, bytes: concat(toBytes(`${dsNum} ${dsGen} obj\n<</Length ${data.length}/Filter/FlateDecode>>stream\n`), data, toBytes('\nendstream\nendobj\n')) }];
  if (st.n == null) objs.push({ n: st.acro.n, gen: st.acro.gen, bytes: toBytes(`${st.acro.n} ${st.acro.gen} obj\n${await acroWithDatasets(st, dsNum)}\nendobj\n`) });
  const nl = b[b.length - 1] === 10 || b[b.length - 1] === 13 ? new Uint8Array(0) : toBytes('\n');
  let off = b.length + nl.length;
  for (const o of objs) { o.off = off; off += o.bytes.length; }
  const xnum = size, offX = off;
  const entries = [...objs.map((o) => [o.n, o.off, o.gen]), [xnum, offX, 0]].sort((a, z) => a[0] - z[0]);
  const row = (o, g) => new Uint8Array([1, (o >>> 24) & 255, (o >>> 16) & 255, (o >>> 8) & 255, o & 255, (g >> 8) & 255, g & 255]);
  const rows = concat(...entries.map(([, o, g]) => row(o, g)));
  const runs = []; for (const [n] of entries) { const r = runs[runs.length - 1]; if (r && r[0] + r[1] === n) r[1]++; else runs.push([n, 1]); }
  const rr = (k) => { const r = ref(tr, k); return r ? `/${k} ${r[0]} ${r[1]} R` : ''; };
  const idm = noStrings(tr).match(/\/ID\s*\[[^\]]*\]/);
  const xdict = `<</Type/XRef/Size ${size + 1}${rr('Root')}${rr('Encrypt')}${rr('Info')}${idm ? idm[0] : ''}/Prev ${idx.start}/W[1 4 2]/Index[${runs.map((r) => r.join(' ')).join(' ')}]/Length ${rows.length}>>`;
  const xref = concat(toBytes(`${xnum} 0 obj\n${xdict}stream\n`), rows, toBytes(`\nendstream\nendobj\nstartxref\n${offX}\n%%EOF\n`));
  return concat(b, nl, ...objs.map((o) => o.bytes), xref);
}

// ── DOM helpers for the form mappings ──
export const kids = (el, name) => Array.from(el.childNodes).filter((c) => c.nodeType === 1 && (c.localName || c.nodeName) === name);
export function at(root, path) {   // "IMM_5476/Page1/SectionA/office[2]" → element (or null)
  let el = root;
  for (const part of path.split('/')) { const m = part.match(/^([^[]+)(?:\[(\d+)\])?$/); el = el && kids(el, m[1])[m[2] ? +m[2] : 0]; }
  return el || null;
}
/** Like at(), but makes the missing elements (for forms whose data starts empty). */
export function mk(root, path) {
  let el = root;
  for (const part of path.split('/')) {
    const m = part.match(/^([^[]+)(?:\[(\d+)\])?$/), want = m[2] ? +m[2] : 0;
    let list = kids(el, m[1]);
    while (list.length <= want) { el.appendChild(el.ownerDocument.createElement(m[1])); list = kids(el, m[1]); }
    el = list[want];
  }
  return el;
}
export function put(el, value) {
  if (!el) return;
  while (el.firstChild) el.removeChild(el.firstChild);
  if (value != null && value !== '') el.appendChild(el.ownerDocument.createTextNode(String(value)));
}
export { toHex };
