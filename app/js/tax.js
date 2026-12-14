// GST/HST by where the client (or the person paying for them) lives: the place of supply for our services.
// The rates are kept in the tax_places table (Work to Bill → Tax rates); these are the defaults until it is loaded.
import { db } from './core.js';

export const TAX_PLACES = [
  { code: 'AB', name: 'Alberta', rate: 5, label: 'GST' }, { code: 'BC', name: 'British Columbia', rate: 5, label: 'GST' },
  { code: 'MB', name: 'Manitoba', rate: 5, label: 'GST' }, { code: 'NB', name: 'New Brunswick', rate: 15, label: 'HST' },
  { code: 'NL', name: 'Newfoundland and Labrador', rate: 15, label: 'HST' }, { code: 'NS', name: 'Nova Scotia', rate: 14, label: 'HST' },
  { code: 'NT', name: 'Northwest Territories', rate: 5, label: 'GST' }, { code: 'NU', name: 'Nunavut', rate: 5, label: 'GST' },
  { code: 'ON', name: 'Ontario', rate: 13, label: 'HST' }, { code: 'PE', name: 'Prince Edward Island', rate: 15, label: 'HST' },
  { code: 'QC', name: 'Quebec', rate: 5, label: 'GST' }, { code: 'SK', name: 'Saskatchewan', rate: 5, label: 'GST' },
  { code: 'YT', name: 'Yukon', rate: 5, label: 'GST' }, { code: 'OUT', name: 'Outside Canada', rate: 0, label: 'Zero-rated' },
];

let loaded = null;
/** The current rates (from the database when allowed, else the defaults). */
export async function taxPlaces() {
  if (!loaded) loaded = db.from('tax_places').select('code, name, rate, label').order('sort')
    .then(({ data }) => (data?.length ? data.map((p) => ({ ...p, rate: Number(p.rate) })) : TAX_PLACES)).catch(() => TAX_PLACES);
  return loaded;
}

const NAMES = [['AB', /\balberta\b/i], ['BC', /\bbritish\s+columbia\b/i], ['MB', /\bmanitoba\b/i], ['NB', /\bnew\s+brunswick\b/i],
  ['NL', /\bnewfoundland\b|\blabrador\b/i], ['NS', /\bnova\s+scotia\b/i], ['NT', /\bnorthwest\s+territories\b/i], ['NU', /\bnunavut\b/i],
  ['ON', /\bontario\b/i], ['PE', /\bprince\s+edward\s+island\b|\bP\.?E\.?I\.?\b/i], ['QC', /\bqu[eé]bec\b/i], ['SK', /\bsaskatchewan\b/i], ['YT', /\byukon\b/i]];
// Codes only in capitals, next to a comma or a postal code, so "on" in a sentence is not read as Ontario
const CODE = /(?:^|[,\s])(AB|BC|MB|NB|NL|NS|NT|NU|ON|PE|QC|SK|YT)(?=\s*(?:,|$|[A-Z]\d[A-Z]\s?\d[A-Z]\d|\bCanada\b))/;
// First letter of a Canadian postal code → province
const POSTAL = { A: 'NL', B: 'NS', C: 'PE', E: 'NB', G: 'QC', H: 'QC', J: 'QC', K: 'ON', L: 'ON', M: 'ON', N: 'ON', P: 'ON', R: 'MB', S: 'SK', T: 'AB', V: 'BC', Y: 'YT' };
const ABROAD = /\b(usa|united\s+states|u\.s\.a?\.?|eritrea|ethiopia|kenya|uganda|sudan|egypt|israel|uae|united\s+arab\s+emirates|saudi|qatar|uk|united\s+kingdom|england|germany|france|italy|netherlands|sweden|norway|india|pakistan|philippines|china|nigeria|ghana|south\s+africa|australia|mexico|brazil)\b/i;

/** A province code, 'OUT' (outside Canada) or null, from a free-text address. */
export function placeFromText(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  for (const [k, re] of NAMES) if (re.test(s)) return k;
  const c = s.match(CODE); if (c) return c[1];
  const pc = s.toUpperCase().match(/\b([ABCEGHJ-NPRSTVXY])\d[A-Z]\s?\d[A-Z]\d\b/); if (pc) return pc[1] === 'X' ? null : POSTAL[pc[1]] || null;
  if (ABROAD.test(s) && !/\bcanada\b/i.test(s)) return 'OUT';
  return null;
}

/** From a contact record (province, country, location fields). */
export function placeFromContact(c) {
  if (!c) return null;
  if (c.location === 'out' || (c.country && !/^\s*(canada|ca|can)\s*$/i.test(c.country))) return 'OUT';
  return placeFromText(c.province) || placeFromText([c.address, c.city, c.province, c.postal_code].filter(Boolean).join(', '));
}

export const taxWord = (rate, label) => (label && label !== 'Zero-rated' ? label : Number(rate) > 5 ? 'HST' : 'GST');
