// Movable cards: drag a card by its grip to put it anywhere in the grid. The order is remembered for each person (on
// this computer). Cards that are new or not in the saved order keep their place after the saved ones.
import { state, icon } from './core.js';

const CSS = `
.sc-item{position:relative;transition:transform .18s ease,opacity .18s ease;min-width:0}
.sc-item>section{height:100%}
.sc-grip{position:absolute;left:-12px;top:14px;z-index:5;width:24px;height:30px;border:1px solid var(--line,#E4E7EC);background:var(--surface,#fff);cursor:grab;color:#98A2B3;padding:0;border-radius:8px;
  display:grid;place-items:center;touch-action:none;box-shadow:0 4px 12px -4px rgba(16,24,40,.25);opacity:0;transition:opacity .15s,color .15s}
.sc-item:hover>.sc-grip,.sc-grip:focus-visible{opacity:1}.sc-grip:hover{color:var(--accent,#3D68C4)}.sc-grip:active{cursor:grabbing}.sc-grip svg{width:15px;height:15px}
@media (hover:none){.sc-grip{opacity:.85}}
.sc-item.sc-drag{opacity:.45;transform:scale(.98)}
.sc-item.sc-over{outline:3px dashed var(--accent,#3D68C4);outline-offset:4px;border-radius:18px}
.sc-bar{display:flex;justify-content:flex-end;gap:8px;align-items:center;font-size:12.5px;color:var(--muted,#667085);margin:-4px 0 8px}
.sc-bar button{border:0;background:none;color:var(--accent,#3D68C4);font:inherit;font-weight:600;cursor:pointer;padding:2px 4px}
`;
const css = () => { if (!document.getElementById('scCss')) document.head.insertAdjacentHTML('beforeend', `<style id="scCss">${CSS}</style>`); };
const storeKey = (name) => `gi-order-${name}-${state.profile?.id || ''}`;
const load = (name) => { try { return JSON.parse(localStorage.getItem(storeKey(name)) || '[]'); } catch { return []; } };

/**
 * grid: the container; items: its direct children that have data-card="key" (a frame around each card, so cards that
 * redraw their own content keep the grip). bar: element for the hint and the "Reset order" button (optional).
 */
export function sortableCards(grid, name, { bar } = {}) {
  if (!grid) return;
  css();
  const items = () => [...grid.children].filter((x) => x.dataset.card);
  // put the saved order back
  const saved = load(name);
  if (saved.length) {
    const byKey = new Map(items().map((x) => [x.dataset.card, x]));
    const ordered = saved.map((k) => byKey.get(k)).filter(Boolean);
    const rest = items().filter((x) => !saved.includes(x.dataset.card));
    [...ordered, ...rest].forEach((x) => grid.appendChild(x));
  }
  const save = () => localStorage.setItem(storeKey(name), JSON.stringify(items().map((x) => x.dataset.card)));
  let dragging = null;
  for (const it of items()) {
    if (it.querySelector(':scope > .sc-grip')) continue;
    it.classList.add('sc-item');
    const g = document.createElement('button');
    g.type = 'button'; g.className = 'sc-grip'; g.title = 'Drag to move this card'; g.setAttribute('aria-label', 'Move card');
    g.innerHTML = icon('grip');
    it.prepend(g);
    // only the grip starts a drag, so text in the card can still be selected and buttons clicked
    g.addEventListener('pointerdown', () => { it.draggable = true; });
    g.addEventListener('pointerup', () => { it.draggable = false; });
    it.addEventListener('dragstart', (e) => { if (!it.draggable) return; dragging = it; it.classList.add('sc-drag'); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', it.dataset.card); } catch { /* old browsers */ } });
    it.addEventListener('dragend', () => { it.draggable = false; it.classList.remove('sc-drag'); grid.querySelectorAll('.sc-over').forEach((x) => x.classList.remove('sc-over')); if (dragging) save(); dragging = null; });
    it.addEventListener('dragover', (e) => {
      if (!dragging || dragging === it) return;
      e.preventDefault();
      grid.querySelectorAll('.sc-over').forEach((x) => x !== it && x.classList.remove('sc-over'));
      it.classList.add('sc-over');
    });
    it.addEventListener('dragleave', (e) => { if (!it.contains(e.relatedTarget)) it.classList.remove('sc-over'); });
    it.addEventListener('drop', (e) => {
      if (!dragging || dragging === it) return;
      e.preventDefault(); it.classList.remove('sc-over');
      const list = items(), from = list.indexOf(dragging), to = list.indexOf(it);
      grid.insertBefore(dragging, from < to ? it.nextSibling : it);
      save();
    });
    // keyboard: grip focused + arrow keys move the card
    g.addEventListener('keydown', (e) => {
      const k = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key]; if (!k) return;
      e.preventDefault(); const list = items(), i = list.indexOf(it), j = i + k; if (j < 0 || j >= list.length) return;
      grid.insertBefore(it, k < 0 ? list[j] : list[j].nextSibling); save(); g.focus();
    });
  }
  if (bar) {
    bar.className = 'sc-bar';
    bar.innerHTML = `<span>Drag ${icon('grip').replace('<svg', '<svg style="width:13px;height:13px;vertical-align:-2px"')} to move cards</span>${saved.length ? '<button type="button" data-reset>Reset order</button>' : ''}`;
    bar.querySelector('[data-reset]')?.addEventListener('click', () => { localStorage.removeItem(storeKey(name)); window.dispatchEvent(new HashChangeEvent('hashchange')); });
  }
}
