// "Read passport" on a client's What we know tab: a photo of the passport's photo page is read in this browser
// (no AI, nothing sent anywhere), the coded lines are checked with their check digits, and staff tick what to copy
// into the client file. The coded lines can also be typed or corrected by hand.
import { db, state, esc, icon, modal, toast } from './core.js';

const iso = (d) => (d ? String(d).slice(0, 10) : '');
const fmt = (d) => (d ? new Date(d + 'T12:00:00').toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' }) : '');

export async function readPassport(c, again) {
  const M = await import('./mrz.js');
  const pf = c.profile || {};
  let parsed = null;
  modal({ title: 'Read Passport', icon: 'idcard', wide: true, sub: 'Read the passport photo page on this computer: nothing is uploaded or sent to AI.',
    body: `<div class="nf"><div class="pp-grid">
        <div><label class="pp-drop" id="ppDrop"><input type="file" id="ppFile" accept="image/*" capture="environment">
          <span id="ppPrev">${icon('camera')}<b>Choose or take a photo</b><small>The page with the photo. Flat, bright, and the two lines of &lt;&lt;&lt; at the bottom sharp and fully in the picture.</small></span></label>
          <div id="ppStat" class="pp-stat" hidden></div></div>
        <div><div class="field"><label>${icon('hash')}<span>Coded lines at the bottom of the page <small>Filled in from the photo; you can type or correct them.</small></span></label>
          <textarea class="input pp-mrz" id="ppMrz" rows="3" spellcheck="false" placeholder="P&lt;CANSURNAME&lt;&lt;GIVEN&lt;NAMES&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;
AB1234567&lt;8CAN9001017F3001017&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;06"></textarea></div>
          <div id="ppChk"></div></div></div>
      <div id="ppRes"></div></div>`,
    onOpen: (m) => {
      const $ = (q) => m.querySelector(q);
      const stat = (html, cls = '') => { $('#ppStat').hidden = !html; $('#ppStat').className = `pp-stat ${cls}`; $('#ppStat').innerHTML = html; };
      const show = () => {
        parsed = M.parse($('#ppMrz').value);
        if (!parsed) { $('#ppChk').innerHTML = ''; $('#ppRes').innerHTML = ''; return; }
        const good = !parsed.failed.length;
        $('#ppChk').innerHTML = `<div class="pp-ok ${good ? 'y' : 'n'}">${icon(good ? 'check' : 'alert')}<span>${good ? `<b>All ${parsed.checks} check digits match.</b> The numbers and dates were read correctly.`
          : `<b>Check failed: ${esc(parsed.failed.join(', '))}.</b> Compare those with the passport and correct the coded lines (often 0/O, 1/I, 5/S or 8/B).`}</span></div>`;
        const p = parsed, rows = [
          ['family_name', 'Family name', pf.family_name, p.family], ['given_names', 'Given name(s)', pf.given_names, p.given],
          ['full_name', 'Name on the file', c.full_name, [p.given, p.family].filter(Boolean).join(' ')],
          ['date_of_birth', 'Date of birth', iso(c.date_of_birth), p.dob, fmt], ['gender', 'Sex', pf.gender, p.sex],
          ['citizenship', 'Citizenship', c.citizenship, p.nationalityName], ['passport_number', `${p.kind} number`, pf.passport_number, p.number],
          ['passport_country', 'Issued by', pf.passport_country, p.issuerName], ['passport_expiry', 'Expiry date', iso(pf.passport_expiry), p.expiry, fmt]];
        $('#ppRes').innerHTML = `<table class="table pp-t"><thead><tr><th style="width:30px"></th><th>Field</th><th>On file now</th><th>From the passport</th></tr></thead><tbody>
          ${rows.filter((r) => r[3]).map(([k, l, cur, nv, f = (x) => x]) => { const same = String(cur || '').trim().toLowerCase() === String(nv).toLowerCase();
            return `<tr><td>${same ? '' : `<input type="checkbox" data-k="${k}" data-v="${esc(nv)}" ${!cur || (k !== 'full_name' && good) ? 'checked' : ''}>`}</td><td>${esc(l)}</td><td>${cur ? esc(f(cur)) : '<span class="dk-muted">—</span>'}</td>
              <td ${same ? 'class="dk-muted"' : 'style="font-weight:700"'}>${esc(f(nv))}${same ? ' <small>(same)</small>' : ''}</td></tr>`; }).join('')}</tbody></table>
          ${p.expiry && p.expiry < new Date().toISOString().slice(0, 10) ? `<div class="pp-ok n">${icon('alert')}<span><b>This passport has expired.</b></span></div>` : ''}`;
      };
      $('#ppMrz').addEventListener('input', show);
      $('#ppFile').onchange = async () => {
        const f = $('#ppFile').files[0]; if (!f) return;
        const url = URL.createObjectURL(f);
        $('#ppPrev').innerHTML = `<img src="${url}" alt="Passport photo page">`;
        stat(`${icon('clock')} Getting the reader ready… (the first time takes a little while)`);
        try {
          const r = await M.readPhoto(f, (s) => { if (/recogniz/.test(s)) stat(`${icon('search')} Reading the coded lines…`); });
          if (r.lines) { $('#ppMrz').value = r.lines.join('\n'); show(); stat(r.parsed.failed.length ? `${icon('alert')} Read, but please check the highlighted fields.` : `${icon('check')} Read successfully.`, r.parsed.failed.length ? 'warn' : 'ok'); }
          else stat(`${icon('alert')} The coded lines could not be found. Take a sharper, straight photo of the whole photo page in good light, or type the two lines on the right.`, 'warn');
        } catch (e) { stat(`${icon('alert')} ${esc(e.message || 'The reader could not start.')} You can type the two lines on the right.`, 'warn'); }
      };
    },
    actions: [{ label: 'Cancel' }, { label: 'Apply to client file', cls: 'btn-primary', onClick: async (m) => {
      if (!parsed) throw new Error('Read a photo or type the coded lines first.');
      const picks = [...m.querySelectorAll('[data-k]:checked')]; if (!picks.length) throw new Error('Nothing is ticked.');
      const contact = {}, profile = { ...(c.profile || {}) };
      picks.forEach((x) => { const k = x.dataset.k, v = x.dataset.v; if (['full_name', 'date_of_birth', 'citizenship'].includes(k)) contact[k] = v; else profile[k] = v; });
      const { error } = await db.from('contacts').update({ ...contact, profile }).eq('id', c.id);
      if (error) throw error;
      await db.from('activities').insert({ type: 'note', contact_id: c.id, author_id: state.profile.id, body: `Passport details read from the passport page and saved (${picks.length} field${picks.length === 1 ? '' : 's'}).` });
      Object.assign(c, contact, { profile }); toast('Passport details saved'); window.dispatchEvent(new Event('crm-changed')); again?.();
    } }] });
}
