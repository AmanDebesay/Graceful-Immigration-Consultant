// Participant picker for calendar events: one-click team members (with photos), search clients and colleagues
// by name or email, or type any email address. Selected people show as chips.
import { state, esc, avatarHtml, clientAvatar, icon } from './core.js';

const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/;
const first = (n) => String(n || '').split(' ')[0];

export function peoplePicker(host, { initial = [], contacts = [], exclude = [], onChange } = {}) {
  const ex = exclude.map((e) => String(e || '').toLowerCase());
  const staff = state.staff.filter((s) => s.active && s.email && /@gracefulimmigration\.ca$/i.test(s.email) && !ex.includes(s.email.toLowerCase()));
  const people = [...staff.map((s) => ({ email: s.email.toLowerCase(), name: s.full_name || s.email, sub: s.job_title || 'Team', kind: 'staff', p: s })),
    ...contacts.filter((c) => c.email).map((c) => ({ email: String(c.email).toLowerCase(), name: c.full_name || c.email, sub: 'Client', kind: 'client', p: c }))];
  const who = (e) => people.find((x) => x.email === e) || { email: e, name: e, sub: 'Guest', kind: 'guest' };
  const sel = new Map();
  initial.map((e) => String(e).toLowerCase()).filter((e) => EMAIL.test(e) && !ex.includes(e)).forEach((e) => sel.set(e, who(e)));

  host.innerHTML = `<div class="pp">
    ${staff.length ? `<div class="pp-team"><div class="pp-staff">${staff.map((s) => `<button type="button" class="pp-s" data-e="${esc(s.email.toLowerCase())}" title="${esc(s.full_name || s.email)}${s.job_title ? ' · ' + esc(s.job_title) : ''}">
        <span class="pp-av">${avatarHtml(s, 'avatar')}<i>${icon('check')}</i></span><span class="pp-n">${esc(first(s.full_name) || s.email)}</span></button>`).join('')}</div>
      <button type="button" class="pp-all">${icon('users')} Whole team</button></div>` : ''}
    <div class="pp-box"><div class="pp-chips"></div><input class="pp-in" autocomplete="off" placeholder="Search a client or colleague, or type any email…"><div class="pp-sug" hidden></div></div></div>`;
  const $ = (s) => host.querySelector(s), input = $('.pp-in'), sug = $('.pp-sug');
  const chip = (x) => `<span class="pp-chip ${x.kind}" data-e="${esc(x.email)}">${x.kind === 'staff' ? avatarHtml(x.p, 'avatar') : x.kind === 'client' ? clientAvatar(x.p, 'avatar') : `<span class="avatar">${icon('mail')}</span>`}
    <span><b>${esc(x.name)}</b>${x.name !== x.email ? `<small>${esc(x.email)}</small>` : ''}</span><button type="button" aria-label="Remove ${esc(x.name)}">×</button></span>`;
  function draw() {
    $('.pp-chips').innerHTML = [...sel.values()].map(chip).join('');
    host.querySelectorAll('.pp-s').forEach((b) => b.classList.toggle('on', sel.has(b.dataset.e)));
    const all = host.querySelector('.pp-all'); if (all) all.classList.toggle('on', staff.every((s) => sel.has(s.email.toLowerCase())));
    input.placeholder = sel.size ? 'Add more people…' : 'Search a client or colleague, or type any email…';
    onChange?.([...sel.keys()], [...sel.values()]);
  }
  const add = (e) => { e = String(e).trim().toLowerCase(); if (!EMAIL.test(e) || ex.includes(e)) return false; sel.set(e, who(e)); return true; };
  const toggle = (e) => { sel.has(e) ? sel.delete(e) : sel.set(e, who(e)); draw(); };
  host.querySelectorAll('.pp-s').forEach((b) => (b.onclick = () => toggle(b.dataset.e)));
  host.querySelector('.pp-all')?.addEventListener('click', () => {
    const allOn = staff.every((s) => sel.has(s.email.toLowerCase()));
    staff.forEach((s) => (allOn ? sel.delete(s.email.toLowerCase()) : sel.set(s.email.toLowerCase(), who(s.email.toLowerCase())))); draw();
  });
  $('.pp-chips').onclick = (e) => { const c = e.target.closest('button')?.closest('.pp-chip'); if (c) { sel.delete(c.dataset.e); draw(); } };
  $('.pp-box').onclick = (e) => { if (e.target === $('.pp-box') || e.target === $('.pp-chips')) input.focus(); };

  let hits = [], at = 0;
  const showSug = () => {
    const q = input.value.trim().toLowerCase();
    if (!q) { sug.hidden = true; return; }
    hits = people.filter((x) => !sel.has(x.email) && (x.name.toLowerCase().includes(q) || x.email.includes(q))).slice(0, 8);
    const raw = EMAIL.test(q) && !sel.has(q) && !hits.some((h) => h.email === q);
    if (raw) hits.push({ email: q, name: q, sub: 'Invite this email address', kind: 'guest' });
    at = 0;
    sug.innerHTML = hits.length ? hits.map((x, i) => `<button type="button" class="pp-o${i === at ? ' on' : ''}" data-i="${i}">${x.kind === 'staff' ? avatarHtml(x.p, 'avatar') : x.kind === 'client' ? clientAvatar(x.p, 'avatar') : `<span class="avatar">${icon('mail')}</span>`}
      <span><b>${esc(x.name)}</b><small>${esc(x.name !== x.email ? x.email + ' · ' : '')}${esc(x.sub)}</small></span><em class="pp-k ${x.kind}">${x.kind === 'staff' ? 'Team' : x.kind === 'client' ? 'Client' : 'Email'}</em></button>`).join('')
      : `<div class="pp-none">No match. Type a full email address to invite someone else.</div>`;
    sug.hidden = false;
  };
  const pick = (i) => { const x = hits[i]; if (!x) return; sel.set(x.email, x.kind === 'guest' ? who(x.email) : x); input.value = ''; sug.hidden = true; draw(); input.focus(); };
  input.oninput = () => {
    const v = input.value;
    if (/[,;\s]$/.test(v) && EMAIL.test(v.trim().replace(/[,;]$/, ''))) { add(v.trim().replace(/[,;]$/, '')); input.value = ''; sug.hidden = true; draw(); return; }
    showSug();
  };
  input.onkeydown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!hits.length) return; at = (at + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length; sug.querySelectorAll('.pp-o').forEach((b, i) => b.classList.toggle('on', i === at)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (!sug.hidden && hits.length) pick(at); else if (add(input.value)) { input.value = ''; draw(); } }
    else if (e.key === 'Backspace' && !input.value && sel.size) { sel.delete([...sel.keys()].pop()); draw(); }
    else if (e.key === 'Escape' && !sug.hidden) { e.stopPropagation(); sug.hidden = true; }
  };
  input.onblur = () => setTimeout(() => { sug.hidden = true; if (add(input.value)) { input.value = ''; draw(); } }, 150);
  sug.onmousedown = (e) => { e.preventDefault(); const b = e.target.closest('[data-i]'); if (b) pick(+b.dataset.i); };
  draw();
  return { emails: () => [...sel.keys()] };
}
