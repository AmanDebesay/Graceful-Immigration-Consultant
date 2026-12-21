// Which answers IRCC's form requires that are still blank — the part of Adobe's "Validate" we can do on the server.
// IRCC marks always-required fields in the form's template (<validate nullTest="error"/>). Answers that become
// required only after another answer (e.g. "if yes, give details") are switched on by the form's own scripts in
// Adobe, so they are not listed here and Adobe's Validate stays the final check. Signatures are left out: they are
// signed in Adobe. Template fields are matched to the filled data the way Adobe does ("normal" binding): by name,
// the n-th field of a name to the n-th data element of that name; subforms without a name are transparent.
const kidsEl = (e) => Array.from(e.childNodes).filter((c) => c.nodeType === 1);
const nm = (e) => e.localName || String(e.nodeName).replace(/^.*:/, '');
const first = (e, n) => kidsEl(e).find((c) => nm(c) === n);
const dataKids = (e, n) => (e ? kidsEl(e).filter((c) => nm(c) === n) : []);
const clean = (s) => String(s || '').replace(/\s+/g, ' ').replace(/^(Indicate (Yes|No) to\s*)/i, '').replace(/^Sponsor Eligibility Assessment Section\s*/i, 'Eligibility ').replace(/^Application Details Section\s*/i, '').replace(/:\s*\*.*$/, ':').trim();

function label(f) {
  // A yes/no group keeps its question on the buttons inside it
  if (nm(f) === 'exclGroup' && !first(f, 'assist')) { const b = kidsEl(f).find((c) => nm(c) === 'field'); if (b) return label(b).replace(/\s*If you answer.*$/i, ''); }
  const assist = first(f, 'assist');
  const tip = assist && (first(assist, 'speak') || first(assist, 'toolTip'));
  if (tip && clean(tip.textContent)) return clean(tip.textContent).slice(0, 160);
  const cap = first(f, 'caption'), v = cap && first(cap, 'value'), txt = clean(v && v.textContent).replace(/^\*\s*/, '');
  if (txt) return txt.slice(0, 160);
  const b = nm(f) === 'exclGroup' && kidsEl(f).find((c) => nm(c) === 'field');
  return (b ? label(b).replace(/\s*If you answer.*$/i, '') : clean(f.getAttribute('name'))).slice(0, 160);
}
// "SponsorContactInfo" → "Sponsor contact info" (the part of the form a question is in)
const words = (s) => String(s || '').replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
const section = (path) => { const p = path.slice(1).find((x) => !/^(part|page|sub(form)?|section|sf)?\d*$/i.test(x)); return p ? words(p).replace(/^./, (c) => c.toUpperCase()).replace(/(?<=.) ([A-Z])(?=[a-z])/g, (m, c) => ' ' + c.toLowerCase()) : ''; };

/** templateXml: the form's template; doc: the filled datasets document.
 * → { required: how many always-required answers the form marks, missing: [{ path, label }] still blank } */
export function missingRequired(templateXml, doc, dom) {
  if (!templateXml) return { required: 0, missing: [] };
  const t = new dom.DOMParser().parseFromString(templateXml, 'text/xml');
  const tplTop = kidsEl(t.documentElement).find((c) => nm(c) === 'subform');
  const data = doc.getElementsByTagName('xfa:data')[0] || doc.getElementsByTagNameNS('http://www.xfa.org/schema/xfa-data/1.0/', 'data')[0];
  if (!tplTop || !data) return { required: 0, missing: [] };
  const out = []; let required = 0;
  const walk = (e, ctx, path) => {
    for (const c of kidsEl(e)) {
      const n = nm(c);
      if (!['subform', 'subformSet', 'area', 'exclGroup', 'field'].includes(n)) continue;
      const pres = c.getAttribute('presence');
      if (pres === 'hidden' || pres === 'inactive' || pres === 'invisible') continue;
      const name = c.getAttribute('name'), bind = first(c, 'bind'), match = bind && bind.getAttribute('match');
      if (match === 'dataRef' || match === 'global') continue;
      const named = !!name && match !== 'none' && n !== 'area' && n !== 'subformSet';
      let node = null;
      if (named) { const k = ctx.seen.get(name) || 0; ctx.seen.set(name, k + 1); node = dataKids(ctx.el, name)[k] || null; }
      if (n === 'field' || n === 'exclGroup') {
        const v = first(c, 'validate'), access = c.getAttribute('access');
        if (named && v && v.getAttribute('nullTest') === 'error' && !/sig/i.test(name) && !['readOnly', 'protected', 'nonInteractive'].includes(access || '')) {
          required++;
          if (!(node && node.textContent.trim())) out.push({ path: [...path, name].join('/'), section: section(path), label: label(c) });
        }
        continue;
      }
      // A repeating part that starts with no copies only counts when the data has one
      const occur = first(c, 'occur');
      if (occur && occur.getAttribute('initial') === '0' && !node) continue;
      if (named) walk(c, { el: node, seen: new Map() }, [...path, name]);
      else walk(c, ctx, path);
    }
  };
  const top = dataKids(data, tplTop.getAttribute('name'))[0] || null;
  walk(tplTop, { el: top, seen: new Map() }, [tplTop.getAttribute('name')]);
  return { required, missing: out };
}
