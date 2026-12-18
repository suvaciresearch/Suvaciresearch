// Cards that open a panel under their row. Markup:
// <div data-reveal> <button class="rv-card" aria-controls="p1" aria-expanded="false" data-id="x">…</button>
//   <section class="rv-panel" id="p1" hidden>… <button class="rv-close">Close</button></section> … </div>
// The open panel is moved right after the last card on the clicked card's row.
const sets = [...document.querySelectorAll<HTMLElement>('[data-reveal]')].map((grid) => ({
  grid,
  items: [...grid.querySelectorAll<HTMLButtonElement>('.rv-card')].map((card) => ({
    card,
    panel: document.getElementById(card.getAttribute('aria-controls')!)!,
  })),
}));
const flat = sets.flatMap((s) => s.items.map((i) => ({ ...i, grid: s.grid })));

function place(card: HTMLElement, panel: HTMLElement, grid: HTMLElement) {
  let last = card;
  for (const c of grid.querySelectorAll<HTMLElement>('.rv-card')) if (c.offsetTop === card.offsetTop) last = c;
  last.after(panel);
}
function closeAll() {
  flat.forEach(({ card, panel }) => { card.setAttribute('aria-expanded', 'false'); panel.hidden = true; });
}
export function openReveal(id: string, scroll = false) {
  const hit = flat.find((x) => x.card.dataset.id === id);
  if (!hit) return;
  closeAll();
  place(hit.card, hit.panel, hit.grid);
  hit.panel.hidden = false;
  hit.card.setAttribute('aria-expanded', 'true');
  if (scroll) hit.card.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  document.dispatchEvent(new CustomEvent('reveal', { detail: id }));
}
export function closeReveal() { closeAll(); document.dispatchEvent(new CustomEvent('reveal', { detail: null })); }

flat.forEach(({ card, panel }) => {
  card.addEventListener('click', () => {
    if (card.getAttribute('aria-expanded') === 'true') { closeReveal(); history.replaceState(null, '', location.pathname); return; }
    openReveal(card.dataset.id!);
    history.replaceState(null, '', '#' + card.dataset.id);
  });
  panel.querySelector('.rv-close')?.addEventListener('click', () => { closeReveal(); history.replaceState(null, '', location.pathname); card.focus(); });
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const o = flat.find((x) => !x.panel.hidden);
  if (o) { closeReveal(); history.replaceState(null, '', location.pathname); o.card.focus(); }
});
let t = 0;
window.addEventListener('resize', () => {
  clearTimeout(t);
  t = window.setTimeout(() => { const o = flat.find((x) => !x.panel.hidden); if (o) place(o.card, o.panel, o.grid); }, 120);
});
if (location.hash.length > 1) openReveal(decodeURIComponent(location.hash.slice(1)), true);
