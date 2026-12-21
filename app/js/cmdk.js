// Command bar (Ctrl+K, or "/" when not typing): jump to any page, client, case, invoice or agreement, or run an action
// ("new invoice Maria", "IMM 5476 Ahmed", "call John", "dark mode"). Arrow keys to move, Enter to run, Esc to close.
import { db, can, canDraftAgreements, esc, icon, fail } from './core.js';
import { searchContacts } from './contact-search.js';

const CSS = `<style>
.ck-ov{position:fixed;inset:0;z-index:300;background:rgba(7,27,58,.55);backdrop-filter:blur(3px);display:flex;justify-content:center;align-items:flex-start;padding-top:12vh;animation:ckIn .15s ease}
.ck{width:min(640px,calc(100vw - 32px));background:#FFFEFB;border-radius:16px;box-shadow:0 30px 80px rgba(0,0,0,.45);overflow:hidden;border:1px solid #EBD39A}
.ck-in{display:flex;gap:10px;align-items:center;padding:14px 16px;border-bottom:1px solid #EFE6D3}.ck-in svg{width:20px;height:20px;color:#B8861F}
.ck-in input{flex:1;border:0;outline:0;font:500 17px var(--sans);background:transparent;color:#1C2333}.ck-in kbd,.ck-ft kbd{font:600 11px var(--sans);border:1px solid #D0D5DD;border-bottom-width:2px;border-radius:5px;padding:1px 5px;color:#475467;background:#fff}
.ck-list{max-height:min(420px,55vh);overflow:auto;padding:6px}.ck-g{font:800 10.5px var(--sans);letter-spacing:.1em;text-transform:uppercase;color:#98A2B3;padding:8px 10px 4px}
.ck-i{display:flex;gap:10px;align-items:center;padding:9px 10px;border-radius:10px;cursor:pointer;color:#1C2333}.ck-i svg{width:17px;height:17px;color:#0B2A5C;flex:none}.ck-i small{margin-left:auto;color:#98A2B3;font-size:12px;white-space:nowrap}
.ck-i.on{background:linear-gradient(90deg,#0B2A5C,#123B7A);color:#fff}.ck-i.on svg{color:#F2C462}.ck-i.on small{color:#C9D3E6}
.ck-ft{display:flex;gap:14px;padding:8px 14px;border-top:1px solid #EFE6D3;font-size:12px;color:#667085}
@keyframes ckIn{from{opacity:0}to{opacity:1}}
</style>`;

let pages = [], open = false;
const GO = { t: ['/today', 'Today'], d: ['/', 'Dashboard'], k: ['/contacts', 'Contacts'], c: ['/cases', 'Cases'], b: ['/board', 'Case board'], e: ['/email', 'Email'], l: ['/calls', 'Call Log'],
  a: ['/calendar', 'Calendar'], s: ['/tasks', 'Tasks'], h: ['/health', 'Practice Health'], i: ['/intake', 'AI Intake'], m: ['/trust', 'Trust (client funds)'], p: ['/pathways', 'Pathway assessments'] };
export function initCmdk(navItems) {
  pages = navItems;
  let g = 0;
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
    if (typing || e.ctrlKey || e.metaKey || e.altKey || open || document.querySelector('.overlay')) return;
    if (e.key === '?') { e.preventDefault(); return help(); }
    if (e.key === 'g') { g = Date.now(); return; }
    if (g && Date.now() - g < 1200 && GO[e.key]) { e.preventDefault(); g = 0; location.hash = '#' + GO[e.key][0]; }
  });
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
    if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey)) { e.preventDefault(); if (!open) show(); }
  });
}

function help() {
  import('./core.js').then(({ modal }) => modal({ title: 'Keyboard shortcuts',
    body: `<table class="t"><tbody><tr><td><kbd>Ctrl</kbd> + <kbd>K</kbd> or <kbd>/</kbd></td><td>Command bar: search anything or run an action</td></tr>
      ${Object.entries(GO).map(([k, [, l]]) => `<tr><td><kbd>G</kbd> then <kbd>${k.toUpperCase()}</kbd></td><td>${l}</td></tr>`).join('')}<tr><td><kbd>?</kbd></td><td>This list</td></tr></tbody></table>`,
    actions: [{ label: 'Close' }] }));
}

const ACTIONS = () => [
  [can('crm.edit'), 'New client', 'plus', () => (location.hash = '#/contacts?new=1'), 'add client contact'],
  [can('crm.edit'), 'Book a consultation', 'calendar', async (c) => (await import('./staff-booking.js')).bookConsultation({ contact: c || null }), 'appointment meeting consult', true],
  [can('finance.manage'), 'New invoice', 'dollar', async (c) => (await import('./fin.js')).newInvoice(c?.id), 'bill', true],
  [can('finance.manage'), 'Receive payment', 'coins', async (c) => (await import('./fin.js')).receivePayment(c?.id), 'paid money', true],
  [canDraftAgreements(), 'Generate agreement', 'pen', async (c) => (await import('./views/agreements.js')).newAgreement({ contactId: c?.id }), 'retainer consultation', true],
  [can('pathway.edit'), 'Pathway assessment', 'route', async (c) => (await import('./views/pathways.js')).startPathway(c ? { contactId: c.id } : {}), 'assess', true],
  [can('crm.edit'), 'IMM 5476 (use of representative)', 'file', async (c) => { if (!c) return (location.hash = '#/forms'); (await import('./views/ircc-fill.js')).startImm5476(c.id); }, 'form 5476 representative', true],
  [can('documents.upload'), 'IMM 5670 (G5 sponsorship undertaking and settlement plan)', 'file', async (c) => { if (!c) return (location.hash = '#/forms'); (await import('./views/ircc-fill.js')).startForm(c.id, null, 'IMM5670'); }, 'form 5670 g5 group of five refugee sponsorship settlement plan', true],
  [can('documents.upload'), 'IMM 5532 (relationship information and sponsorship evaluation)', 'file', async (c) => { if (!c) return (location.hash = '#/forms'); (await import('./views/ircc-fill.js')).startForm(c.id, null, 'IMM5532'); }, 'form 5532 spouse partner sponsorship relationship', true],
  [can('documents.upload'), 'IMM 1344 (application to sponsor and undertaking)', 'file', async (c) => { if (!c) return (location.hash = '#/forms'); (await import('./views/ircc-fill.js')).startForm(c.id, null, 'IMM1344'); }, 'form 1344 sponsor sponsorship undertaking agreement spouse parent', true],
  [can('documents.upload'), 'IMM 5669 (Schedule A, background/declaration)', 'file', async (c) => { if (!c) return (location.hash = '#/forms'); (await import('./views/ircc-fill.js')).startForm(c.id, null, 'IMM5669'); }, 'form 5669 schedule a background declaration history addresses', true],
  [can('documents.upload'), 'IMM 5406 (additional family information)', 'file', async (c) => { if (!c) return (location.hash = '#/forms'); (await import('./views/ircc-fill.js')).startForm(c.id, null, 'IMM5406'); }, 'form 5406 family parents children siblings brothers sisters', true],
  [can('crm.edit'), 'Call', 'phone', (c) => { if (c?.phone) location.href = `tel:${c.phone}`; else location.hash = '#/calls'; }, 'phone ring', true],
  [can('crm.edit'), 'Email', 'mail', async (c) => (c ? (await import('./crm.js')).composeEmail({ contact: c }) : (location.hash = '#/email')), 'message write', true],
  [can('crm.edit'), 'Log a call or note', 'phone', async (c) => (await import('./crm.js')).logActivity({ contactId: c?.id }), 'activity note', true],
  [true, 'Add a task', 'checksq', () => (location.hash = '#/tasks'), 'todo reminder'],
  [can('crm.view'), 'Missed calls to return', 'phone', () => (location.hash = '#/calls'), 'call back missed'],
  [true, 'Today', 'sun', () => (location.hash = '#/today'), 'my day focus'],
  [true, document.documentElement.dataset.theme === 'dark' ? 'Light mode' : 'Dark mode', 'moon', () => window.dispatchEvent(new Event('toggle-theme')), 'theme night dark light'],
];

function show() {
  open = true;
  const ov = document.createElement('div'); ov.className = 'ck-ov';
  ov.innerHTML = `${CSS}<div class="ck" role="dialog" aria-label="Command bar"><div class="ck-in">${icon('search')}<input id="ckq" placeholder="Type a page, a client, or an action: “new invoice Maria”" autocomplete="off"><kbd>Esc</kbd></div>
    <div class="ck-list" id="ckl"></div><div class="ck-ft"><span><kbd>↑</kbd> <kbd>↓</kbd> move</span><span><kbd>Enter</kbd> run</span><span><kbd>Ctrl</kbd>+<kbd>K</kbd> anywhere</span></div></div>`;
  document.body.appendChild(ov);
  const input = ov.querySelector('#ckq'), list = ov.querySelector('#ckl');
  let items = [], at = 0, seq = 0, t;
  const close = () => { open = false; ov.remove(); };
  ov.addEventListener('mousedown', (e) => { if (e.target === ov) close(); });
  const draw = () => {
    let g = '';
    list.innerHTML = items.map((x, i) => `${x.group !== g ? `<div class="ck-g">${esc((g = x.group))}</div>` : ''}<div class="ck-i${i === at ? ' on' : ''}" data-i="${i}">${icon(x.icon)}<span>${esc(x.label)}</span><small>${esc(x.hint || '')}</small></div>`).join('')
      || '<div class="ck-g" style="padding:16px">No matches</div>';
    list.querySelector('.ck-i.on')?.scrollIntoView({ block: 'nearest' });
  };
  const run = async (x) => { if (!x) return; close(); try { await x.run(); } catch (e) { fail(e); } };
  const score = (hay, words) => words.every((w) => hay.includes(w));
  async function search() {
    const raw = input.value.trim(), lower = raw.toLowerCase(), my = ++seq;
    const acts = ACTIONS().filter((a) => a[0]);
    // "action + name": e.g. "invoice maria", "5476 ahmed", "call john"
    const act = acts.filter((a) => a[5]).find((a) => { const keys = `${a[1]} ${a[4]}`.toLowerCase().split(/\s+/).filter((k) => k.length > 2 && !/^(new|the|use|of|a|or)$/.test(k)); return keys.some((k) => lower.startsWith(k) || lower.startsWith('new ' + k)); });
    const rest = act ? lower.replace(/^new\s+/, '').split(/\s+/).slice(1).join(' ') : '';
    const words = lower.split(/\s+/).filter(Boolean);
    const out = [];
    if (!raw) {
      pages.slice(0, 8).forEach((p) => out.push({ group: 'Go to', label: p.label, icon: p.icon, run: () => (location.hash = '#' + p.path) }));
      acts.slice(0, 6).forEach((a) => out.push({ group: 'Actions', label: a[1], icon: a[2], run: () => a[3]() }));
    } else {
      pages.filter((p) => score(p.label.toLowerCase(), words)).slice(0, 6).forEach((p) => out.push({ group: 'Go to', label: p.label, icon: p.icon, run: () => (location.hash = '#' + p.path) }));
      acts.filter((a) => score(`${a[1]} ${a[4]}`.toLowerCase(), words)).slice(0, 5).forEach((a) => out.push({ group: 'Actions', label: a[1], icon: a[2], run: () => a[3]() }));
    }
    items = out; at = 0; draw();
    const term = (act ? rest : raw).replace(/[%_,()]/g, ' ').trim();
    if (term.length < 2 || !can('crm.view')) return;
    const w = `%${term}%`;
    const [con, cas, inv, agr] = await Promise.all([
      searchContacts(db.from('contacts').select('id, file_no, full_name, email, phone'), term).limit(6),
      act ? { data: [] } : db.from('cases').select('id, case_number, title, contacts(full_name)').or(`case_number.ilike.${w},title.ilike.${w}`).limit(4),
      act || !can('finance.view') ? { data: [] } : db.from('invoices').select('id, number, contacts(full_name)').ilike('number', w).limit(3),
      act ? { data: [] } : db.from('agreements').select('id, number, title').or(`number.ilike.${w},title.ilike.${w}`).limit(3)]);
    if (my !== seq) return;
    const found = [];
    (con.data || []).forEach((c) => found.push(act ? { group: `${act[1]} for…`, label: c.full_name, icon: act[2], hint: c.phone || c.email, run: () => act[3](c) }
      : { group: 'Clients', label: c.full_name, icon: 'user', hint: [c.file_no, c.phone || c.email].filter(Boolean).join(' · '), run: () => (location.hash = `#/contacts/${c.id}`) }));
    (cas.data || []).forEach((k) => found.push({ group: 'Cases', label: `${k.case_number} · ${k.title || ''}`, icon: 'folder', hint: k.contacts?.full_name, run: () => (location.hash = `#/cases/${k.id}`) }));
    (inv.data || []).forEach((i) => found.push({ group: 'Invoices', label: i.number, icon: 'dollar', hint: i.contacts?.full_name, run: () => (location.hash = `#/invoices/${i.id}`) }));
    (agr.data || []).forEach((a) => found.push({ group: 'Agreements', label: a.number, icon: 'pen', hint: a.title, run: () => (location.hash = `#/agreements/${a.id}`) }));
    items = act ? [...found, ...items] : [...items, ...found]; draw();
  }
  input.oninput = () => { clearTimeout(t); t = setTimeout(search, 120); };
  input.onkeydown = (e) => {
    if (e.key === 'Escape') return close();
    if (e.key === 'ArrowDown') { e.preventDefault(); at = Math.min(items.length - 1, at + 1); draw(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); at = Math.max(0, at - 1); draw(); }
    if (e.key === 'Enter') { e.preventDefault(); run(items[at]); }
  };
  list.onclick = (e) => { const i = e.target.closest('[data-i]'); if (i) run(items[+i.dataset.i]); };
  list.onmousemove = (e) => { const i = e.target.closest('[data-i]'); if (i && +i.dataset.i !== at) { at = +i.dataset.i; draw(); } };
  search(); input.focus();
}
