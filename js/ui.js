// Small DOM helpers and the "juice": notes, flying stars, confetti, pop-ups and Dukhi the hoopoe.
import { sfx } from './audio.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** every name that comes from map data goes through this before it becomes HTML */
export const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ESC[c]);

// One click listener for the whole app: <button data-act="name"> calls actions.name(button, event).
export const actions = {};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  const fn = actions[b.dataset.act];
  if (!fn) return;
  if (!('quiet' in b.dataset)) sfx('tap');
  fn(b, e);
});

// ---------------------------------------------------------------- Dukhi (דוכי) – a hoopoe, Israel's national bird
const CREST = [-58, -34, -10, 14, 38].map(a =>
  `<g transform="rotate(${a} 62 56)"><ellipse cx="62" cy="21" rx="6" ry="17" fill="#f4a259"/><ellipse cx="62" cy="8" rx="5.6" ry="5.6" fill="#2b2b2b"/></g>`).join('');
export const DUKHI = `<svg class="dukhi" viewBox="-4 -12 150 158" aria-hidden="true"><g class="d-all">
<path d="M104 106l34 20-8-30z" fill="#2b2b2b"/><path d="M117 108l13 7" stroke="#fff" stroke-width="5" stroke-linecap="round"/>
<ellipse cx="82" cy="100" rx="35" ry="30" fill="#f4a259"/><ellipse cx="73" cy="108" rx="21" ry="17" fill="#fbdcb3"/>
<path d="M86 78q36 4 30 40-22 2-34-18z" fill="#2b2b2b"/>
<path d="M92 89q14 1 20 9M89 99q13 2 20 10" stroke="#fff" stroke-width="4.5" fill="none" stroke-linecap="round"/>
<path d="M72 128v12m-7 0h13M92 128v12m-7 0h13" stroke="#8a6642" stroke-width="3.5" stroke-linecap="round" fill="none"/>
<g class="d-head"><g class="d-crest">${CREST}</g>
<circle cx="62" cy="58" r="25" fill="#f4a259"/>
<path class="d-beak2" d="M41 63q-20 4-35 14 19-3 37-7z" fill="#33291f"/>
<path d="M39 54q-22 5-34 22 17-9 36-13z" fill="#4a3b32"/>
<circle cx="53" cy="51" r="8.4" fill="#fff"/><circle cx="51" cy="52" r="4.2" fill="#1b2a49"/><circle cx="49.5" cy="50.3" r="1.5" fill="#fff"/>
<ellipse class="d-lid" cx="53" cy="51" rx="9" ry="9" fill="#f4a259"/>
<circle cx="67" cy="67" r="5" fill="#ff8fa3" opacity=".55"/></g></g></svg>`;

let moodT = null;
export function mood(m) {
  clearTimeout(moodT);
  for (const d of $$('.dukhi')) { d.classList.toggle('talk', m === 'talk'); d.classList.toggle('wow', m === 'wow'); }
  if (m === 'wow') moodT = setTimeout(() => mood('idle'), 1500);
}

let bubbleT = null;
export function bubble(text, ms = 5500) {
  const b = $('#bubble');
  if (!b) return;
  b.textContent = text;
  b.hidden = false;
  b.classList.remove('in'); void b.offsetWidth; b.classList.add('in');
  clearTimeout(bubbleT);
  bubbleT = setTimeout(() => { b.hidden = true; }, ms);
}
export const hideBubble = () => { clearTimeout(bubbleT); const b = $('#bubble'); if (b) b.hidden = true; };

// ---------------------------------------------------------------- one-line notes
export function toast(html, { ms = 4600, cls = '' } = {}) {
  const box = $('#toasts');
  if (!box) return;
  const t = document.createElement('div');
  t.className = 'toast ' + cls;
  t.innerHTML = html;
  box.prepend(t);
  while (box.children.length > 3) box.lastChild.remove();
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 320); }, ms);
}

export function starBurst(n) {
  const host = $('.hud-stars');
  if (!host || $('#trip').hidden) return;
  const r = host.getBoundingClientRect(), s = document.createElement('div');
  s.className = 'fly';
  s.textContent = `+${n}⭐`;
  s.style.left = (r.left + r.width / 2) + 'px';
  s.style.top = (r.bottom + 4) + 'px';
  document.body.appendChild(s);
  setTimeout(() => s.remove(), 1300);
  host.classList.remove('bump'); void host.offsetWidth; host.classList.add('bump');
}

export function confetti(ms = 2400) {
  const c = $('#fx');
  if (!c || !c.getContext) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1), w = c.width = innerWidth * dpr, h = c.height = innerHeight * dpr, x = c.getContext('2d');
  const cols = ['#ffc400', '#ff5d73', '#2ec4b6', '#4dabf7', '#845ef7', '#37b24d'];
  const ps = Array.from({ length: 120 }, () => ({
    x: w / 2 + (Math.random() - .5) * w * .5, y: h * .36, vx: (Math.random() - .5) * 15 * dpr, vy: (-5 - Math.random() * 13) * dpr,
    s: (5 + Math.random() * 7) * dpr, c: cols[(Math.random() * cols.length) | 0], r: Math.random() * 6.3, vr: (Math.random() - .5) * .4,
  }));
  const t0 = performance.now();
  const frame = t => {
    const k = (t - t0) / ms;
    x.clearRect(0, 0, w, h);
    if (k >= 1) return;
    for (const p of ps) {
      p.vy += .45 * dpr; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      x.save(); x.translate(p.x, p.y); x.rotate(p.r);
      x.globalAlpha = Math.max(0, 1 - k * k); x.fillStyle = p.c;
      x.fillRect(-p.s / 2, -p.s / 3, p.s, p.s * .66);
      x.restore();
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- pop-up window
export function modal(html, { cls = '', onClose = null } = {}) {
  const m = $('#modal');
  const prev = m._onClose;
  m._onClose = null;
  if (prev) prev();
  m.innerHTML = `<div class="modal-box ${cls}">${html}</div>`;
  m.hidden = false;
  m._onClose = onClose;
}
export function closeModal() {
  const m = $('#modal');
  if (m.hidden) return;
  m.hidden = true;
  m.innerHTML = '';
  const f = m._onClose;
  m._onClose = null;
  if (f) f();
}
export const modalOpen = () => !$('#modal').hidden;
actions['modal-close'] = closeModal;
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });

export function confirmBox(title, text, yes, onYes, no = 'לא עכשיו') {
  modal(`<h3>${esc(title)}</h3>${text ? `<p class="lead">${esc(text)}</p>` : ''}
    <div class="row2"><button class="btn coral" data-act="confirm-yes">${esc(yes)}</button><button class="btn ghost" data-act="modal-close">${esc(no)}</button></div>`);
  actions['confirm-yes'] = () => { closeModal(); onYes(); };
}

export const dateStr = ts => { try { return new Date(ts).toLocaleDateString('he-IL', { day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) { return ''; } };
export const durStr = s => s >= 3600 ? `${Math.floor(s / 3600)} ש׳ ${Math.round((s % 3600) / 60)} ד׳` : `${Math.max(1, Math.round(s / 60))} דקות`;
