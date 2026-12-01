// Team Inspiration: a dashboard card where anyone on the team shares something inspiring (a quote, a verse, a
// thought, a client win). The newest posts rotate in a large, styled card; ❤ to like, ‹ › to browse, + Share to post.
import { db, state, esc, icon, modal, toast, fail, rpc, timeAgo, avatarHtml, confirmBox } from './core.js';

const THEMES = { navy: 'Navy & gold', sunrise: 'Sunrise', forest: 'Rocky Mountain', maple: 'Maple', plum: 'Evening' };

export async function mountInspire(box) {
  if (!box) return;
  let posts = [], i = 0, timer = null;
  const load = async () => {
    const { data, error } = await db.from('inspirations').select('*').order('created_at', { ascending: false }).limit(30);
    if (error) { box.innerHTML = ''; return; }   // not set up yet: show nothing rather than an error
    posts = data || []; i = Math.min(i, Math.max(0, posts.length - 1)); draw();
  };
  const person = (id) => state.staff.find((x) => x.id === id) || (id === state.profile.id ? state.profile : null);

  function draw() {
    clearInterval(timer);
    const x = posts[i], me = state.profile.id;
    box.innerHTML = `${CSS}<div class="ins ${x ? x.theme : 'navy'}">
      <div class="ins-top"><span class="ins-tag">${icon('sparkle')} Team Inspiration</span><div class="grow"></div>
        ${posts.length > 1 ? `<button class="ins-nav" data-go="-1" title="Previous">‹</button><span class="ins-n">${i + 1} / ${posts.length}</span><button class="ins-nav" data-go="1" title="Next">›</button>` : ''}
        <button class="ins-share" id="insNew">${icon('plus')} Share something</button></div>
      ${x ? `<div class="ins-body"><span class="ins-q">“</span><blockquote>${esc(x.body)}</blockquote>${x.source ? `<cite>— ${esc(x.source)}</cite>` : ''}</div>
        <div class="ins-foot">${avatarHtml(person(x.author_id) || { full_name: '?' }, 'avatar ins-av')}<span>Shared by <b>${esc(person(x.author_id)?.full_name || 'a team member')}</b> · ${timeAgo(x.created_at)}</span>
          <div class="grow"></div>
          ${x.author_id === me || state.profile.role === 'owner' ? `<button class="ins-ic" id="insDel" title="Remove this post">${icon('trash')}</button>` : ''}
          <button class="ins-like${(x.liked_by || []).includes(me) ? ' on' : ''}" id="insLike" title="${(x.liked_by || []).map((u) => person(u)?.full_name).filter(Boolean).join(', ') || 'Like'}">${(x.liked_by || []).includes(me) ? '❤' : '♡'} ${(x.liked_by || []).length || ''}</button></div>
        ${posts.length > 1 ? `<div class="ins-dots">${posts.slice(0, 12).map((_, k) => `<i class="${k === i ? 'on' : ''}" data-dot="${k}"></i>`).join('')}</div>` : ''}`
      : `<div class="ins-body"><span class="ins-q">“</span><blockquote>Share a quote, a verse, a thought or a win that lifts the team.</blockquote><cite>— Be the first to post</cite></div>`}
    </div>`;
    box.querySelector('#insNew').onclick = share;
    box.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(+b.dataset.go)));
    box.querySelectorAll('[data-dot]').forEach((d) => (d.onclick = () => { i = +d.dataset.dot; draw(); }));
    box.querySelector('#insLike')?.addEventListener('click', async () => {
      try { x.liked_by = await rpc('inspiration_like', { p_id: x.id }); draw(); } catch (e) { fail(e); } });
    box.querySelector('#insDel')?.addEventListener('click', async () => {
      if (!(await confirmBox('Remove post', 'Remove this post from Team Inspiration?', 'Remove', true))) return;
      const { error } = await db.from('inspirations').delete().eq('id', x.id); if (error) return fail(error); toast('Removed'); load(); });
    // Turn to the next post every 12 seconds, but not while someone is reading (mouse over the card)
    const card = box.querySelector('.ins');
    if (posts.length > 1) { timer = setInterval(() => { if (!box.isConnected) return clearInterval(timer); if (!card.matches(':hover')) go(1); }, 12000); }
  }
  const go = (d) => { i = (i + d + posts.length) % posts.length; draw(); };

  function share() {
    const pv = (m) => { const t = m.querySelector('#iT').value.trim(), s = m.querySelector('#iS').value.trim(), th = m.querySelector('[name=iTh]:checked')?.value || 'navy';
      m.querySelector('#iPrev').className = `ins ins-mini ${th}`;
      m.querySelector('#iPrev').innerHTML = `<div class="ins-body"><span class="ins-q">“</span><blockquote>${esc(t || 'Your words appear here…')}</blockquote>${s ? `<cite>— ${esc(s)}</cite>` : ''}</div>`;
      m.querySelector('#iC').textContent = `${t.length} / 400`; };
    modal({ title: 'Share something inspiring', wide: true,
      body: `${CSS}<div class="field"><label>What would you like to share?</label><textarea class="input" id="iT" rows="4" maxlength="400" placeholder="A quote, a verse, a thought, or a win from today…"></textarea><small class="dk-muted" id="iC">0 / 400</small></div>
        <div class="field"><label>Who said it? <small class="dk-muted">optional, e.g. Nelson Mandela, Psalm 23:1, or leave empty if it is your own words</small></label><input class="input" id="iS" maxlength="120"></div>
        <div class="field"><label>Style</label><div class="ins-th">${Object.entries(THEMES).map(([k, l], n) => `<label class="ins-sw ${k}"><input type="radio" name="iTh" value="${k}" ${n === 0 ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div></div>
        <div class="field"><label>Preview</label><div id="iPrev"></div></div>
        <p class="dk-muted" style="font-size:12.5px;margin:0">Everyone on the team sees it on their dashboard. Please keep it kind and free of client names or details.</p>`,
      onOpen: (m) => { m.addEventListener('input', () => pv(m)); m.addEventListener('change', () => pv(m)); pv(m); },
      actions: [{ label: 'Cancel' }, { label: 'Share', cls: 'btn-gold', onClick: async (m) => {
        const body = m.querySelector('#iT').value.trim(), source = m.querySelector('#iS').value.trim() || null, theme = m.querySelector('[name=iTh]:checked')?.value || 'navy';
        if (body.length < 3) { fail(new Error('Write a few words first.')); return false; }
        const { error } = await db.from('inspirations').insert({ body, source, theme }); if (error) throw error;
        toast('Shared with the team'); i = 0; load();
      } }] });
  }
  await load();
}

const CSS = `<style>
.ins{position:relative;border-radius:20px;padding:20px 26px 18px;color:#fff;overflow:hidden;box-shadow:0 18px 40px rgba(0,0,0,.3);border:1px solid rgba(242,196,98,.35);margin-bottom:18px}
.ins::after{content:'';position:absolute;right:-40px;bottom:-60px;width:260px;height:260px;border-radius:50%;background:radial-gradient(circle,rgba(255,255,255,.14),transparent 70%);pointer-events:none}
.ins.navy{background:linear-gradient(120deg,#0B2A5C 0%,#163B7A 55%,#5A4A1E 130%)}
.ins.sunrise{background:linear-gradient(120deg,#7A2E0E 0%,#C2410C 45%,#F2B544 110%)}
.ins.forest{background:linear-gradient(120deg,#0F3D33 0%,#1F6F5C 55%,#7FB8A4 130%)}
.ins.maple{background:linear-gradient(120deg,#5B0F12 0%,#B42318 55%,#F2C462 130%)}
.ins.plum{background:linear-gradient(120deg,#2A1B4A 0%,#5B3A8C 55%,#C9932E 130%)}
.ins-top{display:flex;gap:8px;align-items:center;position:relative;z-index:1}.ins-top .grow{flex:1}
.ins-tag{display:inline-flex;gap:6px;align-items:center;font-size:12px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#F7D47F}.ins-tag svg{width:15px;height:15px}
.ins-nav{width:30px;height:30px;border-radius:50%;border:1px solid rgba(255,255,255,.3);background:rgba(255,255,255,.1);color:#fff;font-size:18px;line-height:1;cursor:pointer}.ins-nav:hover{background:rgba(255,255,255,.22)}
.ins-n{font-size:12px;color:rgba(255,255,255,.75);min-width:42px;text-align:center}
.ins-share{display:inline-flex;gap:6px;align-items:center;border:0;border-radius:99px;padding:7px 14px;background:linear-gradient(180deg,#F7D47F,#E2AE45);color:#2A1C04;font:inherit;font-size:13px;font-weight:700;cursor:pointer;margin-left:6px}.ins-share svg{width:14px;height:14px}
.ins-body{position:relative;z-index:1;padding:14px 4px 6px 46px;animation:insIn .5s ease}
.ins-q{position:absolute;left:0;top:-2px;font-family:var(--serif);font-size:84px;line-height:1;color:rgba(247,212,127,.55)}
.ins blockquote{margin:0;font-family:var(--serif);font-size:24px;line-height:1.4;font-weight:600;color:#fff !important;text-shadow:0 2px 10px rgba(0,0,0,.25);white-space:pre-line}
.ins cite{display:block;margin-top:10px;font-style:normal;font-weight:700;font-size:14px;color:#F7D47F !important;letter-spacing:.02em}
.ins-foot{display:flex;gap:10px;align-items:center;margin-top:14px;position:relative;z-index:1;font-size:13px;color:rgba(255,255,255,.85)}.ins-foot .grow{flex:1}.ins-foot b{color:#fff}
.ins-av{width:30px !important;height:30px !important;font-size:11px !important;border:2px solid rgba(255,255,255,.5);background:#F7D47F !important;color:#0B2A5C !important;display:inline-grid !important;place-items:center;border-radius:50%;font-weight:800;flex:none}.ins-av img{width:100%;height:100%;border-radius:50%;object-fit:cover}
.ins-like{border:1px solid rgba(255,255,255,.35);background:rgba(255,255,255,.1);color:#fff;border-radius:99px;padding:5px 12px;font:inherit;font-size:14px;cursor:pointer}.ins-like.on{background:rgba(255,255,255,.95);color:#B42318}
.ins-ic{border:0;background:none;color:rgba(255,255,255,.7);cursor:pointer;padding:4px}.ins-ic svg{width:15px;height:15px}.ins-ic:hover{color:#fff}
.ins-dots{display:flex;gap:6px;justify-content:center;margin-top:10px;position:relative;z-index:1}.ins-dots i{width:7px;height:7px;border-radius:50%;background:rgba(255,255,255,.35);cursor:pointer}.ins-dots i.on{background:#F7D47F;width:18px;border-radius:99px}
@keyframes insIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.ins-mini{margin:0;padding:14px 18px}.ins-mini blockquote{font-size:19px}.ins-mini .ins-q{font-size:60px}.ins-mini .ins-body{padding-left:36px}
.ins-th{display:flex;flex-wrap:wrap;gap:8px}.ins-sw{display:flex;gap:6px;align-items:center;border-radius:99px;padding:6px 12px;color:#fff;font-size:13px;font-weight:600;cursor:pointer;border:2px solid transparent}
.ins-sw input{accent-color:#F2C462}.ins-sw:has(input:checked){border-color:#F2C462;box-shadow:0 0 0 2px rgba(242,196,98,.35)}
.ins-sw.navy{background:linear-gradient(120deg,#0B2A5C,#163B7A)}.ins-sw.sunrise{background:linear-gradient(120deg,#C2410C,#F2B544)}.ins-sw.forest{background:linear-gradient(120deg,#0F3D33,#1F6F5C)}
.ins-sw.maple{background:linear-gradient(120deg,#5B0F12,#B42318)}.ins-sw.plum{background:linear-gradient(120deg,#2A1B4A,#5B3A8C)}
@media (max-width:700px){.ins{padding:16px}.ins blockquote{font-size:19px}.ins-body{padding-left:34px}.ins-q{font-size:60px}}
</style>`;
