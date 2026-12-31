// Shared look of the case pages (case overview, checklist): header, tabs, cards, chips, menus.
// Case page: a header with the main actions, tabs, and an overview laid out as cards (progress, case information, people,
// document checklist, recent activity, quick actions, open tasks, billing, time on the case).
export const TABS = [['overview', 'Overview'], ['check', 'Program check'], ['people', 'Clients & Family'], ['forms', 'Forms & Documents'], ['checklists', 'Checklists'], ['comms', 'Communication'],
  ['tasks', 'Tasks'], ['notes', 'Notes'], ['billing', 'Billing'], ['history', 'History']];
export const CSS = `
.cv-head{display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap;margin-bottom:6px}
.cv-ic{width:56px;height:56px;border-radius:14px;background:#F6C453;color:#fff;display:flex;align-items:center;justify-content:center;flex:none}.cv-ic .svg{width:28px;height:28px}
.cv-head h2{font-size:22px;color:var(--navy);margin:0;line-height:1.25}.cv-head .sub{color:#344054;font-size:14px;margin-top:2px}
.cv-acts{display:flex;flex-direction:column;align-items:flex-end;gap:8px;margin-left:auto}.cv-acts .row{gap:8px;flex-wrap:wrap;justify-content:flex-end}
.cv-tabs{display:flex;gap:4px;border-bottom:1px solid var(--line,#E4E7EC);margin:10px 0 18px;overflow-x:auto}
.cv-tabs button{border:0;background:none;padding:10px 16px;font:inherit;font-size:14.5px;font-weight:600;color:#344054;cursor:pointer;border-radius:8px 8px 0 0;white-space:nowrap}
.cv-tabs button:hover{background:#F2F4F7}.cv-tabs button.on{background:var(--navy);color:#fff}
.cv-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px;align-items:start}.cv-col{display:flex;flex-direction:column;gap:18px;min-width:0}
@media (max-width:1200px){.cv-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media (max-width:800px){.cv-grid{grid-template-columns:1fr}}
.cv .card{margin:0}.cv .card-h h3{display:flex;align-items:center;gap:8px;font-size:16px}.cv .card-h h3 .svg{width:18px;height:18px;color:var(--navy)}
.cv-kv{width:100%;border-collapse:collapse;font-size:13.5px}.cv-kv td{padding:6px 4px;border-bottom:1px solid #F2F4F7;vertical-align:top}.cv-kv td:first-child{color:#344054;width:44%}
.cv-chip{display:inline-block;font-size:12px;font-weight:600;border-radius:99px;padding:2px 10px;background:#F4EBFF;color:#6941C6}
.cv-chip.ok{background:#ECFDF3;color:#067647}.cv-chip.wait{background:#FFFAEB;color:#B54708}.cv-chip.na{background:#F2F4F7;color:#667085}.cv-chip.hi{background:#FEF3F2;color:#B42318}.cv-chip.blue{background:#EFF8FF;color:#175CD3}
.cv-person{display:flex;align-items:center;gap:12px;padding:9px 0;border-bottom:1px solid #F2F4F7}.cv-person:last-child{border:0}
.cv-av{width:38px;height:38px;border-radius:50%;background:#EFF4FF;color:#1849A9;font-weight:700;font-size:13px;display:flex;align-items:center;justify-content:center;flex:none}
.cv-qa{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.cv-qa button{border:1px solid var(--line,#E4E7EC);background:#fff;border-radius:12px;padding:12px 6px;font:inherit;font-size:12.5px;font-weight:600;color:#1D2939;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:6px;text-align:center}
.cv-qa button:hover{border-color:var(--gold);background:#FFFBF0}.cv-qa .svg{width:22px;height:22px;color:#1849A9}.cv-qa button:nth-child(3n+1) .svg{color:#DC6803}
.cv-li{display:flex;align-items:center;gap:10px;padding:7px 0;border-bottom:1px solid #F2F4F7;font-size:13.5px}.cv-li:last-child{border:0}.cv-li input{width:17px;height:17px;accent-color:#067647;flex:none}
.cv-box{width:17px;height:17px;border:1.5px solid #D0D5DD;border-radius:4px;display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;color:#fff;flex:none}.cv-box.on{background:#16A34A;border-color:#16A34A}
.cv-bar{height:8px;border-radius:99px;background:#EAECF0;overflow:hidden;margin:4px 0 10px}.cv-bar i{display:block;height:100%;background:#16A34A;border-radius:99px}
.cv-tl{position:relative;padding-left:18px}.cv-tl .cv-li{position:relative}.cv-tl .cv-li::before{content:'';position:absolute;left:-14px;top:13px;width:8px;height:8px;border-radius:50%;background:#F5A524}
.cv-tl::before{content:'';position:absolute;left:7px;top:10px;bottom:10px;width:2px;background:#FDE7B0}
.cv-more{font-size:13px;font-weight:600;text-align:right;margin-top:8px}.cv-more a,.cv-more button{color:#1849A9;background:none;border:0;font:inherit;cursor:pointer}
.cv-time{display:flex;align-items:center;gap:22px;flex-wrap:wrap}.cv-time .sep{width:1px;height:34px;background:var(--line,#E4E7EC)}.cv-time b{font-variant-numeric:tabular-nums}
.cv-menu{position:absolute;z-index:50;background:#fff;border:1px solid var(--line,#E4E7EC);border-radius:12px;box-shadow:0 12px 30px rgba(16,24,40,.16);padding:6px;min-width:250px}
.cv-menu button{display:flex;gap:8px;align-items:center;width:100%;border:0;background:none;font:inherit;font-size:13.5px;padding:8px 10px;border-radius:8px;cursor:pointer;text-align:left;color:#1D2939}.cv-menu button:hover{background:#F2F4F7}
.cv-menu hr{border:0;border-top:1px solid #F2F4F7;margin:4px 0}
.cv .stepper .st i{border-color:#D0D5DD;color:#667085}.cv .stepper .st.done i{background:#F5A524;border-color:#F5A524;color:#fff}
.cv .stepper .st.done::before,.cv .stepper .st.cur::before{background:#F5A524}.cv .stepper .st.cur i{background:#fff;border-color:#1849A9;color:#1849A9;border-width:3px}
.cv .stepper .st.cur span{color:#101828}.cv .stepper .st{font-size:13px}
`;
export const initials = (n) => String(n || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

/** A small dropdown under a button: list of [html label, action] or '-' for a line. */
export function menu(btn, list) {
  document.querySelector('.cv-menu')?.remove();
  const m = document.createElement('div'); m.className = 'cv-menu';
  m.innerHTML = list.map((x, i) => (x === '-' ? '<hr>' : `<button data-i="${i}">${x[0]}</button>`)).join('');
  const r = btn.getBoundingClientRect();
  m.style.top = `${r.bottom + window.scrollY + 6}px`; document.body.appendChild(m);
  m.style.left = `${Math.max(8, r.right + window.scrollX - m.offsetWidth)}px`;
  m.querySelectorAll('[data-i]').forEach((b) => (b.onclick = () => { m.remove(); list[+b.dataset.i][1](); }));
  setTimeout(() => document.addEventListener('mousedown', function off(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('mousedown', off); } }), 0);
}
