// Little celebrations: confetti in the practice colours (respects "reduce motion").
export function confetti({ message = '', ms = 2600 } = {}) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = document.createElement('canvas');
  c.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:400';
  document.body.appendChild(c);
  const x = c.getContext('2d'), W = (c.width = innerWidth * devicePixelRatio), H = (c.height = innerHeight * devicePixelRatio);
  const cols = ['#F2C462', '#D6A23A', '#0B2A5C', '#2F6FDE', '#12B76A', '#E5484D', '#FFFFFF'];
  const bits = Array.from({ length: 180 }, () => ({ x: W / 2 + (Math.random() - 0.5) * W * 0.3, y: H * 0.35, vx: (Math.random() - 0.5) * 22 * devicePixelRatio,
    vy: (-Math.random() * 18 - 6) * devicePixelRatio, s: (5 + Math.random() * 7) * devicePixelRatio, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, c: cols[(Math.random() * cols.length) | 0] }));
  const t0 = performance.now();
  if (message) {
    const m = document.createElement('div');
    m.textContent = message;
    m.style.cssText = 'position:fixed;left:50%;top:30%;transform:translate(-50%,-50%);z-index:401;pointer-events:none;font:700 30px "Playfair Display",Georgia,serif;color:#fff;text-shadow:0 4px 24px rgba(0,0,0,.6);text-align:center;transition:opacity .6s';
    document.body.appendChild(m); setTimeout(() => (m.style.opacity = '0'), ms - 600); setTimeout(() => m.remove(), ms);
  }
  (function frame(t) {
    x.clearRect(0, 0, W, H);
    for (const b of bits) { b.vy += 0.5 * devicePixelRatio; b.vx *= 0.99; b.x += b.vx; b.y += b.vy; b.r += b.vr; x.save(); x.translate(b.x, b.y); x.rotate(b.r); x.fillStyle = b.c; x.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2); x.restore(); }
    if (t - t0 < ms) requestAnimationFrame(frame); else c.remove();
  })(t0);
}
