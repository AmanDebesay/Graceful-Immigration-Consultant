// Other time zones next to Alberta time: the calendar shows extra hour columns and converted times for the places picked,
// so a time can be agreed with a client in Toronto or Ethiopia while the calendar itself stays in Alberta time.
export const AB = 'America/Edmonton';
export const ZONES = [
  ['America/Toronto', 'Toronto'], ['Africa/Addis_Ababa', 'Ethiopia'], ['Africa/Asmara', 'Eritrea'], ['America/Vancouver', 'Vancouver'],
  ['America/Winnipeg', 'Winnipeg'], ['America/Halifax', 'Halifax'], ['America/St_Johns', 'Newfoundland'], ['Europe/London', 'UK'],
  ['Europe/Berlin', 'Germany'], ['Asia/Dubai', 'Dubai'], ['Asia/Riyadh', 'Saudi Arabia'], ['Africa/Nairobi', 'Kenya'],
  ['Africa/Khartoum', 'Sudan'], ['Africa/Lagos', 'Nigeria'], ['Asia/Kolkata', 'India'], ['Asia/Manila', 'Philippines'],
];
export const zoneName = (tz) => (ZONES.find(([z]) => z === tz) || [tz, tz.split('/').pop().replace(/_/g, ' ')])[1];

const KEY = 'gi_tz';
export function pickedZones() {
  try { const v = JSON.parse(localStorage.getItem(KEY)); if (Array.isArray(v)) return v.filter((z) => ZONES.some(([k]) => k === z)); } catch { /* storage unavailable */ }
  return ['America/Toronto', 'Africa/Addis_Ababa'];
}
export function savePicked(list) { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* storage unavailable */ } }

const fmts = {};
const parts = (date, tz) => {
  const f = (fmts[tz] = fmts[tz] || new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }));
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { ymd: `${p.year}-${p.month}-${p.day}`, h: +p.hour % 24, m: +p.minute };
};
// A wall-clock date and time in a zone ("2026-12-04", "14:30") to the real moment.
export function wallToDate(ymd, hhmm, tz = AB) {
  const [y, mo, d] = ymd.split('-').map(Number), [h, mi] = String(hhmm).split(':').map(Number);
  const want = Date.UTC(y, mo - 1, d, h, mi);
  let t = want;
  for (let i = 0; i < 2; i++) { const p = parts(new Date(t), tz), [py, pm, pd] = p.ymd.split('-').map(Number); t += want - Date.UTC(py, pm - 1, pd, p.h, p.m); }
  return new Date(t);
}
// An Alberta wall-clock string from the calendar ("2026-12-04T14:30:00") to the real moment.
export const abToDate = (s) => wallToDate(String(s).slice(0, 10), String(s).slice(11, 16) || '00:00', AB);
export const wallIn = (date, tz) => parts(date, tz);

const clock = (h, m) => `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}`;
// "7 PM", "7:30 PM", plus a weekday (or "+1 day" with rel, for hour columns shared by every day of a week) when it falls
// on another day than in Alberta.
export function timeIn(date, tz, { full = false, rel = false } = {}) {
  const p = parts(date, tz), a = parts(date, AB);
  const t = full ? `${p.h % 12 || 12}:${String(p.m).padStart(2, '0')} ${p.h < 12 ? 'AM' : 'PM'}` : clock(p.h, p.m);
  if (p.ymd === a.ymd) return t;
  return rel ? `${t} ${p.ymd > a.ymd ? '+1' : '−1'} day` : `${t} ${new Date(p.ymd + 'T12:00').toLocaleDateString('en-CA', { weekday: 'short' })}`;
}
export const awake = (date, tz) => { const h = parts(date, tz).h; return h >= 8 && h < 21; };
