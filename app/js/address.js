// Address search as you type, with a small map of the address chosen. Uses OpenStreetMap data through the free Photon
// search (photon.komoot.io) and the OpenStreetMap map. Searches Canada first; "Search outside Canada" widens it (street
// addresses outside North America are often missing, so type those by hand). Only what is typed in the address box is sent.
import { esc } from './core.js';

const CANADA = '-141.1,41.6,-52.5,83.2';
const PROV = { Alberta: 'AB', 'British Columbia': 'BC', Manitoba: 'MB', 'New Brunswick': 'NB', 'Newfoundland and Labrador': 'NL', 'Nova Scotia': 'NS', Ontario: 'ON',
  'Prince Edward Island': 'PE', Quebec: 'QC', Saskatchewan: 'SK', 'Northwest Territories': 'NT', Nunavut: 'NU', Yukon: 'YT' };

/** Turns `input` (the street address box) into a search box. f: the other boxes to fill { city, province, postal, country }. */
export function addressSearch(input, f = {}) {
  if (!input || input.dataset.addr) return;
  input.dataset.addr = '1'; input.setAttribute('autocomplete', 'off');
  const wrap = document.createElement('div'); wrap.style.position = 'relative';
  input.parentNode.insertBefore(wrap, input); wrap.appendChild(input);
  wrap.insertAdjacentHTML('beforeend', `<div class="ad-list" hidden></div>
    <label class="ad-world"><input type="checkbox"> Search outside Canada</label><div class="ad-map" hidden></div>`);
  const list = wrap.querySelector('.ad-list'), world = wrap.querySelector('.ad-world input'), map = wrap.querySelector('.ad-map');
  let t, seq = 0, hits = [];
  const show = (lat, lon) => {
    const d = 0.004;
    map.hidden = false;
    map.innerHTML = `<iframe title="Map of the address" loading="lazy" src="https://www.openstreetmap.org/export/embed.html?bbox=${lon - d},${lat - d},${lon + d},${lat + d}&layer=mapnik&marker=${lat},${lon}"></iframe>
      <a href="https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}" target="_blank" rel="noopener">Open the larger map</a>`;
  };
  const search = async () => {
    const q = input.value.trim(), n = ++seq;
    if (q.length < 4) { list.hidden = true; return; }
    try {
      const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6&lang=en${world.checked ? '' : `&bbox=${CANADA}`}`);
      if (n !== seq) return;
      hits = ((await r.json()).features || []).filter((x) => x.properties);
      list.innerHTML = hits.length ? hits.map((x, i) => { const p = x.properties;
        return `<button type="button" data-i="${i}"><b>${esc([p.housenumber, p.street || p.name].filter(Boolean).join(' ') || p.name || '')}</b><small>${esc([p.city || p.town || p.village, p.state, p.postcode, p.country].filter(Boolean).join(', '))}</small></button>`; }).join('')
        : `<div class="ad-none">No match. ${world.checked ? 'Type the address by hand.' : 'Tick “Search outside Canada”, or type it by hand.'}</div>`;
      list.hidden = false;
    } catch { list.hidden = true; }
  };
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(search, 300); });
  world.addEventListener('change', search);
  input.addEventListener('blur', () => setTimeout(() => (list.hidden = true), 200));
  list.addEventListener('mousedown', (e) => {
    const b = e.target.closest('[data-i]'); if (!b) return;
    e.preventDefault();
    const x = hits[+b.dataset.i], p = x.properties, ca = p.countrycode === 'CA';
    const street = [p.housenumber, p.street].filter(Boolean).join(' ') || p.name || '';
    // No separate city / province / postal boxes: the whole address goes in this one box
    input.value = (f.city || f.province || f.postal) ? street || input.value
      : [street, p.city || p.town || p.village, ca ? PROV[p.state] || p.state : p.state, p.postcode, f.country ? '' : p.country].filter(Boolean).join(', ') || input.value;
    const set = (el, v) => { if (el && v) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); } };
    set(f.city, p.city || p.town || p.village || p.county); set(f.province, ca ? PROV[p.state] || p.state : p.state); set(f.postal, p.postcode); set(f.country, p.country);
    input.dispatchEvent(new Event('change', { bubbles: true }));
    list.hidden = true;
    const [lon, lat] = x.geometry?.coordinates || [];
    if (lat != null) show(lat, lon);
  });
}

document.head.insertAdjacentHTML('beforeend', `<style id="ad-css">
.ad-list{position:absolute;z-index:50;left:0;right:0;top:100%;margin-top:2px;background:#fff;border:1px solid #D9CBA8;border-radius:10px;box-shadow:0 10px 24px rgba(11,42,92,.18);overflow:hidden}
.ad-list button{display:block;width:100%;text-align:left;border:0;background:none;padding:8px 12px;cursor:pointer;font-size:13.5px;color:#1C2333}.ad-list button:hover{background:#F6F0E2}
.ad-list small{display:block;color:#667085;font-size:12px}.ad-none{padding:8px 12px;font-size:13px;color:#667085}
.ad-world{display:inline-flex;gap:6px;align-items:center;font-size:12px;color:#667085;margin-top:4px;cursor:pointer}
.ad-map{margin-top:8px}.ad-map iframe{width:100%;height:180px;border:1px solid #E4DAC6;border-radius:10px}.ad-map a{font-size:12px}
</style>`);
