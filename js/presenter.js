// The presenter decides what the child sees and hears, and when.
// The engine reports things in bursts, but a child takes in one thing at a time. So: important things
// become cards (queued by importance, dropped when they go stale), small things become one-line notes.
import * as E from './engine.js';
import { sfx, speak, stopSpeak, readTime, vibrate } from './audio.js';
import { roadCard, featCard, cityCard, regionCard, nameFact, whereAmI, shieldOf, streetTitle, iconOf, G, kid, CHEER, OOPS } from './content.js';
import { makeChallenge } from './challenges.js';
import { db, save, levelInfo } from './store.js';
import { W, nearestPlace } from './world.js';
import { hav, bearing, angDiff, dirName, dirTo, fmtDist } from './geo.js';
import { $, $$, esc, actions, toast, starBurst, mood, bubble, hideBubble, confetti, modal, closeModal, DUKHI } from './ui.js';

const T = E.T;
const queue = [];
let cur = null, timer = null, pumpT = null, token = 0, lastHide = 0, lastQuiz = 0, lastQuizKm = 0;
let spot = null, tun = null, hooks = {}, map = null, hudAt = 0;

/** true while there is something on screen or waiting – the demo drive slows down to real speed */
export const busy = () => !!cur || queue.length > 0;

export function init(mapApi, h = {}) {
  map = mapApi; hooks = h;
  $('#mascot').innerHTML = DUKHI;
  E.on('start', reset);
  E.on('road', onRoad); E.on('city', onCity); E.on('leave', onLeave); E.on('region', onRegion); E.on('feat', onFeat);
  E.on('approach', onApproach); E.on('upcoming', onUpcoming); E.on('arrive', onArrive); E.on('mission', onMission);
  E.on('stars', onStars); E.on('pos', onPos);
  $('#card').addEventListener('pointerdown', () => { if (cur && !cur.quizOpen) { cur.touched = true; after(12000, hide); } });
  setInterval(tick, 2500);
  voiceBtn();
}

let kindAt = {}, spotKm = null;
function reset() {
  queue.length = 0;
  clearTimeout(timer); clearTimeout(pumpT);
  token++; cur = null; spot = null; tun = null; kindAt = {}; spotKm = null;
  lastHide = Date.now(); lastQuiz = Date.now() - 30000; lastQuizKm = 0;
  const c = $('#card');
  c.hidden = true; c.classList.remove('on'); $('#mascot').classList.remove('away'); $('#trip').classList.remove('carded');
  document.body.classList.remove('card-on');
  $('#spot').hidden = true; $('#next').hidden = true; $('#tunnel').hidden = true;
  $('#toasts').innerHTML = '';
  hud(); stars(); missions();
}

export function stop() {
  queue.length = 0;
  if (cur) { cur.onHide = null; hide(); }
  stopSpeak();
  $('#spot').hidden = true;
}

// ---------------------------------------------------------------- queue
const later = (ms, my, fn) => setTimeout(() => { if (my === token) fn(); }, ms);
function after(ms, fn) { clearTimeout(timer); const my = token; timer = setTimeout(() => { if (my === token) fn(); }, ms); }
const ttl = q => q.pri >= 85 ? 45000 : q.pri >= 60 ? 30000 : 18000;

function enqueue(card, pri, o = {}) {
  queue.push({ card, pri, t: Date.now(), ...o });
  pump();
}

function pump() {
  const now = Date.now();
  for (let i = queue.length - 1; i >= 0; i--) {
    const q = queue[i];
    if (!q.keep && now - q.t > ttl(q)) { queue.splice(i, 1); note(q.card, false); }
  }
  if (!queue.length) return;
  queue.sort((a, b) => b.pri - a.pri || a.t - b.t);
  if (cur) {
    if (queue[0].pri >= 95 && cur.pri < 95 && !cur.quizOpen) { hide(); lastHide = 0; }   // a tunnel, or the child asked for something
    else return;
  }
  const gap = (queue[0].pri >= 85 ? 900 : 4500) - (now - lastHide);   // let the child look out of the window between stories
  clearTimeout(pumpT);
  if (gap > 0) { pumpT = setTimeout(pump, gap + 20); return; }
  show(queue.shift());
}

function note(card, isNew, sound) {
  toast(`<i>${card.emoji || '⭐'}</i>${esc(card.short || card.title)}${isNew ? ' <b>חדש!</b>' : ''}`);
  if (sound) sfx(sound); else if (isNew) sfx('pop');
}

// ---------------------------------------------------------------- the card
function render(c, q) {
  const el = $('#card');
  el.className = 'sheet' + (q.isNew ? ' new' : '') + (q.kind ? ' ' + q.kind : '') + (el.classList.contains('on') ? ' on' : '');
  el.innerHTML = `<div class="card-dukhi">${DUKHI}</div>
    <button class="x" data-act="card-close" aria-label="סגירה">✕</button>
    <div class="card-head">
      ${c.shield ? `<span class="shield big ${c.shield.color}">${esc(c.shield.ref)}</span>` : `<span class="card-ico">${c.emoji || '⭐'}</span>`}
      <div class="card-ttl">${c.badge ? `<span class="badge">${esc(c.badge)}</span>` : ''}<h2>${esc(c.title)}</h2>${c.sub ? `<small>${esc(c.sub)}</small>` : ''}</div>
    </div>
    ${c.look ? `<p class="card-look">${esc(c.look)}</p>` : ''}
    <div class="card-body"><p class="card-text">${esc(c.text)}</p>${c.src ? `<small class="card-src">${esc(c.src)}</small>` : ''}</div>
    <div class="card-btns">
      ${c.say ? `<button class="chip" data-act="card-say">🔊 ${G('שמע', 'שמעי', 'שמעו')} שוב</button>` : ''}
      ${c.quiz && !q.direct ? `<button class="chip hot" data-act="card-quiz">❓ שאלה <b>+5⭐</b></button>` : ''}
      ${c.more ? `<button class="chip" data-act="card-more">💡 עוד עובדה</button>` : ''}
    </div>`;
}

function show(q) {
  cur = q;
  const c = q.card, my = ++token, brief = q.brief || queue.length >= 2;
  render(c, q);
  const el = $('#card');
  el.hidden = false; void el.offsetWidth; el.classList.add('on'); $('#mascot').classList.add('away'); $('#trip').classList.add('carded');
  document.body.classList.add('card-on');
  hideBubble();
  sfx(c.sfx || q.sound || (q.isNew ? 'discover' : 'ping'));
  if (q.isNew) vibrate(35);
  if (q.fx) confetti(2600);
  if (map) {
    map.setTarget(c.f && q.pin !== false ? c.f : null);
    if (c.f && q.isNew) map.addSticker(c.f.a, c.f.o, c.emoji, c.title);
  }
  if (q.direct) { openQuiz(c.quiz, true); return; }
  mood('talk');
  const t0 = Date.now();
  later(q.isNew ? (q.sound === 'big' || q.sound === 'arrive' ? 1150 : 600) : 300, my, () => speak(brief ? c.short : c.say).then(spoken => {
    if (my !== token) return;
    mood('idle');
    if (cur.touched) { after(9000, hide); return; }
    const wait = spoken ? 2400 : Math.max(1800, (brief ? 3600 : readTime(c.text)) - (Date.now() - t0));
    after(wait, () => {
      const ask = c.quiz && db.set.autoQuiz && !q.noQuiz && queue.length === 0 && Date.now() - lastQuiz > 55000 && (q.brief || Math.random() < 0.6);
      if (ask) openQuiz(c.quiz); else hide();
    });
  }));
}

function hide() {
  if (!cur) return;
  const q = cur;
  clearTimeout(timer);
  token++;
  stopSpeak();
  mood('idle');
  cur = null;
  lastHide = Date.now();
  const el = $('#card');
  el.classList.remove('on'); $('#mascot').classList.remove('away'); $('#trip').classList.remove('carded');
  document.body.classList.remove('card-on');
  setTimeout(() => { if (!cur) el.hidden = true; }, 280);
  if (map) map.setTarget(null);
  if (q.onHide) q.onHide();
  clearTimeout(pumpT);
  pumpT = setTimeout(pump, 950);
}

actions['card-close'] = () => hide();
actions['card-say'] = () => {
  if (!cur) return;
  const my = ++token;
  clearTimeout(timer);
  mood('talk');
  speak(cur.card.say).then(() => { if (my !== token) return; mood('idle'); after(9000, hide); });
};
actions['card-quiz'] = () => { if (cur && cur.card.quiz) openQuiz(cur.card.quiz); };
actions['card-more'] = () => {
  if (!cur || !cur.card.more) return;
  const m = cur.card.more, c = m.kind === 'road' ? roadCard(m.e) : m.kind === 'city' ? cityCard(m.e) : featCard(m.e);
  const my = ++token;
  clearTimeout(timer);
  cur.card = c; cur.touched = true;
  render(c, cur);
  mood('talk');
  speak(c.text).then(() => { if (my !== token) return; mood('idle'); after(10000, hide); });
};

// ---------------------------------------------------------------- questions
function openQuiz(quiz, direct) {
  if (!cur || !quiz) return;
  clearTimeout(timer);
  const my = ++token;
  cur.quizOpen = true; cur.quiz = quiz; cur.answered = false;
  lastQuiz = Date.now(); lastQuizKm = T.km || 0;
  const look = $('#card .card-look');
  if (look) look.remove();
  $('#card .card-body').innerHTML = `<p class="quiz-q">${esc(quiz.q)}</p>${quiz.hint ? `<small class="quiz-hint">${esc(quiz.hint)}</small>` : ''}
    <div class="quiz-opts n${quiz.o.length}">${quiz.o.map((o, i) => `<button class="opt" data-act="quiz-pick" data-quiet data-i="${i}">${esc(o)}</button>`).join('')}</div>`;
  $('#card .card-btns').innerHTML = '';
  if (!direct) sfx('pop');
  mood('talk');
  const opts = quiz.o.length > 1 ? `${quiz.o.slice(0, -1).join(', ')}, או ${quiz.o[quiz.o.length - 1]}?` : '';
  later(direct ? 500 : 150, my, () => speak(`${quiz.q} ${opts}`).then(() => { if (my === token) mood('idle'); }));
  after(50000, hide);
}

actions['quiz-pick'] = b => {
  if (!cur || !cur.quiz || cur.answered) return;
  cur.answered = true;
  const quiz = cur.quiz, i = +b.dataset.i, ok = i === quiz.a, my = ++token;
  clearTimeout(timer);
  $$('#card .opt').forEach((x, k) => { x.disabled = true; if (k === quiz.a) x.classList.add('good'); else if (k === i) x.classList.add('bad'); });
  sfx(ok ? 'correct' : 'wrong');
  vibrate(ok ? [30, 40, 30] : 140);
  E.quizResult(ok);
  mood(ok ? 'wow' : 'idle');
  if (ok && Math.random() < 0.5) confetti(1300);
  const head = ok ? CHEER() : OOPS();
  const ex = ok ? (quiz.ex || '') : `התשובה היא ${quiz.o[quiz.a]}. ${quiz.ex || ''}`;
  $('#card .card-body').insertAdjacentHTML('beforeend', `<p class="quiz-res ${ok ? 'ok' : 'no'}"><b>${esc(head)}</b> ${esc(ex)}</p>`);
  const body = $('#card .card-body');
  body.scrollTop = body.scrollHeight;
  later(650, my, () => speak(`${head} ${ex}`).then(sp => { if (my !== token) return; after(sp ? 2200 : Math.max(2600, readTime(ex) - 1500), hide); }));
};

export function challenge(manual) {
  if (!T.active || (cur && cur.quizOpen)) return;
  const c = makeChallenge(T);
  if (!c) { if (manual) bubble(`צריך לנסוע עוד קצת – ואז יהיה לי אתגר ${G('בשבילך', 'בשבילך', 'בשבילכם')}!`); return; }
  const card = { key: 'ch', emoji: c.emoji || '🎲', title: 'אתגר!', badge: 'דוכי שואלת', text: '', say: '', short: 'אתגר', quiz: c };
  enqueue(card, manual ? 96 : 22, { kind: 'challenge', direct: true, sound: 'combo', keep: manual });
}
actions.challenge = () => challenge(true);

// ---------------------------------------------------------------- "where are we?"
const relWord = (lat, lon) => {
  const b = bearing(T.pos.lat, T.pos.lon, lat, lon);
  if (T.heading != null && T.speed > 2) {
    const r = angDiff(b, T.heading), ar = Math.abs(r);
    return ar <= 40 ? 'לפנינו' : ar >= 140 ? 'מאחורינו' : r > 0 ? 'מימין לנו' : 'משמאל לנו';
  }
  return 'מכאן, לכיוון ' + dirName(b);
};

function anchors() {
  const p = T.pos, a = {};
  if (T.heading != null && T.speed > 2) a.dir = dirName(T.heading);
  const np = nearestPlace(p.lat, p.lon, 12000, 40);
  if (np && np.f.n !== T.cityName && np.d > 300) a.near = `${np.f.n}, ${fmtDist(np.d)} מכאן`;
  let big = null;
  for (const f of W.feat) {
    if (f.t !== 'c' || f.m < 90 || f.n === T.cityName) continue;
    const d = hav(p.lat, p.lon, f.a, f.o);
    if (d > 3500 && (!big || d < big.d)) big = { f, d };
  }
  if (big) a.big = `${big.f.n} נמצאת ${fmtDist(big.d)} ${relWord(big.f.a, big.f.o)}`;
  const h = db.profile && db.profile.home;
  if (h) { const d = hav(p.lat, p.lon, h.lat, h.lon); if (d > 2500) a.home = `הבית נמצא ${fmtDist(d)} ${relWord(h.lat, h.lon)}`; }
  if (T.route && T.route.left > 1500 && !T.route.done) a.dest = `נשארו לנו בערך ${fmtDist(T.route.left)} עד ${T.route.name}`;
  if (T.alt != null && !T.sim) { const m = Math.round((T.alt - 18) / 10) * 10; a.dest = (a.dest ? a.dest + '. ' : '') + (m < 0 ? `אנחנו ${-m} מטר מתחת לגובה פני הים` : `אנחנו בגובה של בערך ${m} מטר מעל פני הים`); }
  return a;
}

actions.where = () => {
  if (!T.active || (cur && cur.quizOpen)) return;
  if (!T.pos) { bubble('עוד רגע… אני מחפשת אותנו על המפה.'); return; }
  const text = whereAmI(T, anchors());
  enqueue({ key: 'where', emoji: '📍', title: 'איפה אנחנו?', badge: 'דוכי מסבירה', text, say: text, short: text }, 96, { sound: 'chirp', noQuiz: true, keep: true, pin: false });
  if (map) map.peek(9, 10000);
};

// ---------------------------------------------------------------- engine events
function onRoad(e) {
  hud(true);
  if (!e.ent) return;
  if (e.ent.kind === 'ref') {
    if (!e.first) { sfx('whoosh'); return; }
    const c = roadCard(e);
    enqueue(c, e.isNew ? 82 : 56, { isNew: e.isNew, brief: !e.isNew && !/נכתב/.test(c.src) });
  } else if (e.first && nameFact(e.ent.name)) {
    enqueue(roadCard(e), e.isNew ? 46 : 30, { isNew: e.isNew, sound: 'pop' });
  } else if (e.isNew) note(roadCard(e), true);
}

function onCity(e) {
  hud(true);
  if (!e.first) return;
  const c = cityCard(e);
  enqueue(c, e.isNew ? 88 : 62, { isNew: e.isNew, sound: e.isNew ? 'big' : 'ping', brief: !e.isNew && !/נכתב/.test(c.src) });
}

function onLeave(e) { hud(true); if (e.name) toast(`<i>👋</i>יצאנו מ${esc(e.name)}`); }

function onRegion(e) {
  hud(true);
  if (!e.first) return;
  const firstEver = !db.facts._region, c = regionCard(e);
  if (firstEver) enqueue(c, 42, { isNew: e.isNew, sound: 'stamp' });
  else note(c, e.isNew, e.isNew ? 'stamp' : null);
}

function onFeat(e) {
  const f = e.f;
  if (spot && spot.f === f && !spot.passed) { spot.passed = true; setTimeout(() => { if (spot && spot.f === f) endSpot(); }, 6000); }
  if (e.silent || !e.first) return;
  const c = featCard(e), rich = !!(f.x || /נכתב/.test(c.src));
  let pri = 0;
  switch (f.t) {
    case 't': pri = 100; break;
    case 'i': pri = 90; break;
    case 'j': pri = f.m >= 58 ? 76 : 58; break;
    case 'p': {                                              // a city full of towers: one card per kind every few km
      const far = kindAt[f.k] == null || T.km - kindAt[f.k] > (f.m >= 84 ? 2 : 7);
      pri = f.m >= 58 && far ? 50 + f.m / 5 : 0;
      if (pri) kindAt[f.k] = T.km;
      break;
    }
    case 'c': pri = 64; break;
    case 'v': pri = e.isNew && rich ? 44 : 0; break;
    case 'w': pri = e.isNew && rich ? 36 : 0; break;
    default: pri = 0;
  }
  if (pri) enqueue(c, pri, { isNew: e.isNew, brief: !e.isNew && !/נכתב/.test(c.src) && f.t !== 't' });
  else note(c, e.isNew, f.t === 'w' ? 'water' : null);
}

function onArrive(e) {
  const n = T.newIds.length;
  const text = `כל הכבוד! נסענו ${Math.round(T.km)} קילומטרים${n ? ` וגילינו ${n} דברים חדשים` : ''}.`;
  enqueue({ key: 'arrive', emoji: '🏁', title: `הגענו ל${e.name}!`, badge: 'סוף המסלול', text, say: `הגענו ל${e.name}! ${text}`, short: `הגענו ל${e.name}!` },
    99, { isNew: true, sound: 'arrive', fx: true, noQuiz: true, keep: true, onHide: () => hooks.arrived && hooks.arrived() });
}

function onMission(m) {
  setTimeout(() => { sfx('combo'); toast(`<i>🎯</i>משימה הושלמה: ${esc(m.text)} <b>+15⭐</b>`, { cls: 'gold', ms: 6000 }); }, 700);
  missions();
}

function onStars(s) {
  stars();
  starBurst(s.n);
  if (s.levelUp) levelUp(s.levelUp);
}

function levelUp(li) {          // a celebration that never covers a question or stops the drive
  setTimeout(() => {
    sfx('levelup'); confetti(3000); vibrate([40, 60, 40, 60, 90]); mood('wow');
    toast(`🏆 <b>${G('עלית', 'עלית', 'עליתם')} רמה!</b> רמה ${li.lvl + 1}: ${esc(li.title)}`, { ms: 8000, cls: 'lvl' });
    if (!cur) speak(`${G('עלית', 'עלית', 'עליתם')} רמה! רמה ${li.lvl + 1}: ${li.title}.`);
    setTimeout(() => mood('idle'), 2600);
  }, 1200);
}

// ---------------------------------------------------------------- "who sees it first?"
function onApproach(u) {
  const f = u.f, sign = f.t === 'i' || f.t === 'j';
  if (spot || (spotKm != null && T.km - spotKm < (sign || f.t === 't' ? 0.8 : 2.5))) return;   // leave room to breathe between rounds
  spotKm = T.km;
  spot = { f, t: Date.now(), seen: Date.now() };
  const el = $('#spot');
  el.innerHTML = `<div class="spot-txt"><small>👀 מי רואה ראשון${sign ? ' את השלט' : ''}?</small><b>${esc(f.n || 'מנהרה')}</b><span id="spotD">בעוד ${fmtDist(u.d)}</span></div>
    <button class="btn mint" data-act="spot" data-quiet>ראיתי!</button>`;
  el.hidden = false;
  sfx('ping');
  if (!cur) speak(`מי רואה ראשון${sign ? ' את השלט' : ''}? ${f.n || 'מנהרה'}!`);
}

function endSpot() { spot = null; $('#spot').hidden = true; }

actions.spot = () => {
  if (!spot) return;
  const ok = E.claimSpot(spot.f);
  if (ok) { sfx('star'); vibrate(30); mood('wow'); toast(`<i>👀</i>${esc(CHEER())} <b>+5⭐</b>`, { cls: 'gold' }); }
  endSpot();
};

const UP = { right: '↗️', left: '↖️', here: '⬆️' };
function onUpcoming(list) {
  const el = $('#next'), u = list[0];
  if (!u) el.hidden = true;
  else {
    const html = `<small>בהמשך</small><i>${iconOf(u.f)}</i><b>${esc(u.f.n || 'מנהרה')}</b><span>${fmtDist(u.d)}</span>`;
    if (el._h !== html) { el._h = html; el.innerHTML = html; }
    el.hidden = false;
  }
  if (spot && !spot.passed) {
    const s = list.find(x => x.f === spot.f);
    if (s) { spot.seen = Date.now(); const d = $('#spotD'); if (d) d.textContent = 'בעוד ' + fmtDist(s.d); }
    else if (Date.now() - spot.seen > 8000) endSpot();
  }
}

actions.next = () => {
  const l = T.upcoming || [];
  if (!l.length) return;
  modal(`<h3>מה מחכה לנו בדרך?</h3><ul class="list">${l.map(u => `<li><i>${iconOf(u.f)}</i><b>${esc(u.f.n || 'מנהרה')}</b><span>${UP[u.side] || ''} ${fmtDist(u.d)}</span></li>`).join('')}</ul>
    <button class="btn" data-act="modal-close">סגור</button>`);
};

// ---------------------------------------------------------------- heads-up display
export function hud(force) {
  const now = Date.now();
  if (!force && now - hudAt < 700) return;
  hudAt = now;
  const t = $('#hudTitle'), s = $('#hudSub'), sh = $('#hudShield');
  if (!T.pos) {
    sh.className = 'shield street'; sh.textContent = '🧭';
    t.textContent = T.sim ? 'מתניעים…' : 'מחפשים לוויינים…';
    s.textContent = T.sim ? '' : 'הכי טוב ליד החלון';
    return;
  }
  const ent = T.ent;
  if (ent && ent.kind === 'ref') {
    const c = shieldOf(ent.ref, T.road ? T.road.c : 2), alt = ent.name && !/^כביש \d/.test(ent.name) ? ' · ' + ent.name : '';
    sh.className = 'shield ' + c.color; sh.textContent = ent.ref;
    t.textContent = 'כביש ' + ent.ref + alt;
  } else if (ent) {
    sh.className = 'shield street'; sh.textContent = '🚏';
    t.textContent = streetTitle(ent.name);
  } else {
    sh.className = 'shield street'; sh.textContent = '🧭';
    t.textContent = 'בדרך…';
  }
  const where = T.cityName || (T.regionName ? 'אזור ' + T.regionName.replace(/^מועצה אזורית\s+/, '') : '');
  const dir = T.heading != null && T.speed > 2 ? 'נוסעים ' + dirTo(T.heading) : '';
  s.textContent = [where, dir].filter(Boolean).join(' · ');
}

function stars() {
  $('#hudStars').textContent = db.stars;
  $('#hudLvl').textContent = levelInfo().lvl + 1;
}

const MI = { ij: '🔀', quiz: '❓', spot: '👀', place: '🏡', road: '🛣️', special: '✨', km: '🚗' };
function missions() {
  const el = $('#missions');
  if (!T.missions) { el.innerHTML = ''; return; }
  const html = T.missions.map(m => `<span class="mis${m.done ? ' done' : ''}">${MI[m.k] || '🎯'} ${m.done ? '✓' : `${m.v}/${m.n}`}</span>`).join('');
  if (el._h !== html) { el._h = html; el.innerHTML = html; }
}
actions.missions = () => {
  if (!T.missions) return;
  modal(`<h3>🎯 המשימות של הנסיעה</h3><ul class="list">${T.missions.map(m => `<li class="${m.done ? 'done' : ''}"><i>${m.done ? '✅' : MI[m.k] || '🎯'}</i><b>${esc(m.text)}</b><span>${m.v}/${m.n}</span></li>`).join('')}</ul>
    <p class="muted">כל משימה שמשלימים שווה 15 כוכבים!</p><button class="btn" data-act="modal-close">יאללה!</button>`);
};

function onPos() {
  hud();
  const inT = !!(T.road && T.road.tun), el = $('#tunnel');
  if (inT && !tun) { tun = { t0: T.lastT, s: -1, out: 0 }; el.hidden = false; }
  if (!tun) return;
  if (inT) {
    tun.out = 0;
    const s = Math.max(0, Math.round((T.lastT - tun.t0) / 1000));
    if (s !== tun.s) { tun.s = s; el.textContent = `🚇 ${s} שניות במנהרה`; sfx('tick'); }
  } else if (++tun.out > 3) {
    el.hidden = true;
    if (tun.s >= 4) toast(`<i>🚇</i>היינו במנהרה ${tun.s} שניות!`, { cls: 'gold' });
    tun = null;
  }
}

function tick() {
  if (!T.active) return;
  missions();
  pump();
  const now = Date.now();
  if (db.set.autoQuiz && !cur && !queue.length && T.pos && T.speed > 3 && now - lastQuiz > 70000
    && (now - lastHide > 35000 || (T.km - lastQuizKm > 9 && now - lastHide > 5000))) challenge(false);
}

// ---------------------------------------------------------------- Dukhi himself
export function greet() {
  const n = kid();
  const text = `היי${n ? ' ' + n : ''}! ${G('מוכן', 'מוכנה', 'מוכנים')} לגלות מה מסתתר בדרך? ${G('הסתכל', 'הסתכלי', 'הסתכלו')} מהחלון, ואני אספר מה רואים.`;
  sfx('engine');
  setTimeout(() => sfx('chirp'), 800);
  bubble(text, 9000);
  setTimeout(() => { if (!cur && T.active) { mood('talk'); speak(text).then(() => mood('idle')); } }, 1300);
}

actions.mascot = () => {
  sfx('chirp');
  mood('wow');
  const u = (T.upcoming || [])[0];
  const lines = [
    'אופ, אופ, אופ! ככה שרה דוכיפת.',
    `${G('ידעת', 'ידעת', 'ידעתם')}? הדוכיפת נבחרה לציפור הלאומית של ישראל.`,
    `${G('רוצה', 'רוצה', 'רוצים')} אתגר? ${G('לחץ', 'לחצי', 'לחצו')} על הקובייה!`,
    'שלט כחול – כביש מהיר. שלט אדום – כביש ארצי. שלט ירוק – כביש אזורי.',
    'הים התיכון תמיד במערב. זה עוזר לדעת לאן נוסעים!',
    'כבישים עם מספר זוגי נוסעים בדרך כלל מצפון לדרום. אי־זוגי – ממערב למזרח.',
  ];
  if (u) lines.push(`בהמשך הדרך: ${u.f.n || 'מנהרה'}, בעוד ${fmtDist(u.d)}. ${G('תהיה מוכן', 'תהיי מוכנה', 'תהיו מוכנים')}!`);
  const t = lines[(Math.random() * lines.length) | 0];
  bubble(t, 6500);
  if (!cur) speak(t);
};

export function voiceBtn() {
  const b = $('#btnVoice');
  b.querySelector('i').textContent = db.set.voice ? '🔊' : '🔇';
  b.classList.toggle('off', !db.set.voice);
}
actions.voice = () => {
  db.set.voice = !db.set.voice;
  save(true);
  if (!db.set.voice) stopSpeak();
  voiceBtn();
  bubble(db.set.voice ? 'חזרתי לדבר!' : 'ששש… עכשיו אני רק כותבת.', 2600);
};
