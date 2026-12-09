// Everything that is not the drive itself: first meeting, home, the sticker album, the map, the diary, settings.
import { db, save, resetAll, items, levelInfo } from './store.js';
import { W, refCoverage, nearestPlace } from './world.js';
import * as E from './engine.js';
import { roadCard, featCard, cityCard, G, kid, iconOf, shieldOf, TYPE } from './content.js';
import { sfx, speak, stopSpeak, speech } from './audio.js';
import { $, $$, esc, actions, modal, closeModal, confirmBox, confetti, mood, DUKHI, dateStr, durStr } from './ui.js';
import { decodePoly, hav } from './geo.js';

const APP_V = '0.2';
const AVATARS = ['🚗', '🚙', '🚌', '🚐', '🛻', '🏎️', '🚕', '🚓', '🚒', '🚜', '🏍️', '🚲'];
const TIPS = [
  'שלט כחול = כביש מהיר. שלט אדום = כביש ארצי. שלט ירוק = כביש אזורי. שחור = כביש מקומי.',
  'כבישים עם מספר זוגי נוסעים בדרך כלל מצפון לדרום, ואי־זוגיים – ממערב למזרח.',
  'הים התיכון תמיד במערב. אם הים מימין – נוסעים דרומה!',
  'במחלף כביש אחד עובר מעל השני על גשר. בצומת הם נפגשים באותו גובה.',
  'ככל שלכביש יש פחות ספרות – הוא בדרך כלל ראשי וארוך יותר.',
];
let H = {}, cur = null, tab = 'r', ob = null, info = null, exFrom = null, idMap = null;

export function init(hooks) { H = hooks; }
export const current = () => cur;

const R = {};
export function show(name, arg) {
  const s = $('#screen');
  cur = name;
  $('#explore').hidden = true;
  s.className = 'screen s-' + name;
  s.innerHTML = R[name](arg);
  s.hidden = false;
  s.scrollTop = 0;
}
export function hide() { $('#screen').hidden = true; cur = null; }

actions.go = b => { closeModal(); show(b.dataset.to, b.dataset.arg); };
actions.back = b => {
  const to = b.dataset.to;
  if (to) show(to);
  else if (E.T.active) hide();
  else show('home');
};
actions.album = () => show('album');

const head = (title, to = '') => `<header class="top"><button class="round" data-act="back" data-to="${to}" aria-label="חזרה">→</button><h2>${esc(title)}</h2></header>`;
const empty = text => `<div class="empty"><div class="logo-d">${DUKHI}</div>${esc(text)}</div>`;

// ---------------------------------------------------------------- first meeting
R.onboard = arg => {
  const p = db.profile || { name: '', form: 'm', avatar: '🚗' };
  ob = { form: p.form, avatar: p.avatar, edit: !!db.profile };
  return `${ob.edit ? head('מי נוסע?', 'settings') : ''}<div class="ob">
    ${ob.edit ? '' : `<div class="ob-dukhi">${DUKHI}</div><h1>היי, אני דוכי! 👋</h1>
    <p class="lead">אני דוכיפת – הציפור הלאומית של ישראל – ואני מכירה כל כביש, מחלף ויישוב בארץ. ניסע יחד, ואספר מה רואים מהחלון.</p>`}
    <label class="field"><span>איך קוראים לך?</span><input id="obName" maxlength="14" autocomplete="off" enterkeyhint="done" placeholder="השם שלך" value="${esc(p.name)}"></label>
    <div class="field"><span>מי נוסע איתי?</span><div class="seg">
      ${[['m', '👦 אני בן'], ['f', '👧 אני בת'], ['p', '👨‍👩‍👧‍👦 כמה ילדים']].map(([k, l]) => `<button data-act="ob-form" data-v="${k}" class="${p.form === k ? 'on' : ''}">${l}</button>`).join('')}
    </div></div>
    <div class="field"><span>במה נוסעים?</span><div class="avatars">
      ${AVATARS.map(a => `<button data-act="ob-av" data-v="${a}" class="${p.avatar === a ? 'on' : ''}">${a}</button>`).join('')}
    </div></div>
    <button class="btn huge" data-act="ob-done" data-quiet>${ob.edit ? 'שמירה ✓' : 'יאללה, יוצאים! 🚀'}</button>
    <p class="muted" style="text-align:center">שום דבר לא נשלח לשום מקום – הכול נשמר רק במכשיר הזה.</p>
  </div>`;
};
const pickOne = (b, key) => { ob[key] = b.dataset.v; $$('button', b.parentNode).forEach(x => x.classList.toggle('on', x === b)); };
actions['ob-form'] = b => pickOne(b, 'form');
actions['ob-av'] = b => pickOne(b, 'avatar');
actions['ob-done'] = () => {
  const name = $('#obName').value.trim().slice(0, 14);
  db.profile = { name, form: ob.form, avatar: ob.avatar, home: (db.profile && db.profile.home) || null };
  save(true);
  if (ob.edit) { sfx('pop'); show('settings'); return; }
  sfx('levelup'); confetti(1800);
  show('home');
  speak(`נעים מאוד${name ? ', ' + name : ''}! ${G('בוא', 'בואי', 'בואו')} נצא לדרך.`);
};

// ---------------------------------------------------------------- home
R.home = () => {
  const p = db.profile, li = levelInfo(), n = Object.keys(db.col).length;
  return `<div class="home">
    <header class="top"><div class="logo"><div class="logo-d">${DUKHI}</div><div><h1>דרך ארץ</h1><small>מגלים את הארץ מהחלון</small></div></div>
      <button class="round" data-act="go" data-to="settings" aria-label="הגדרות">⚙️</button></header>
    <button class="hello" data-act="go" data-to="album">
      <span class="av">${p.avatar}</span>
      <span class="hello-txt"><b>שלום${p.name ? ', ' + esc(p.name) : ''}!</b><small>רמה ${li.lvl + 1} · ${li.title}</small>
        <span class="xp"><i style="width:${li.pct}%"></i></span><small>⭐ ${db.stars} כוכבים · עוד ${Math.max(0, li.need - li.cur)} לרמה הבאה</small></span>
    </button>
    <button class="btn huge" data-act="start" data-quiet>${p.avatar} יוצאים לדרך!</button>
    <button class="btn mint wide" data-act="go" data-to="demo">🎬 נסיעת הדגמה – בלי לזוז מהספה</button>
    ${voiceMissing() && db.set.voice ? '<button class="note-chip" data-act="voice-help">🔇 אין במכשיר קול עברי – ככה מוסיפים</button>' : ''}
    ${iosInstallable() ? '<button class="note-chip ok" data-act="ios-install">📲 להתקין כאפליקציה על מסך הבית</button>' : ''}
    <div class="tiles">
      <button data-act="go" data-to="album"><i>🎒</i><b>האלבום שלי</b><small>${n} מדבקות</small></button>
      <button data-act="explore"><i>🗺️</i><b>המפה שלי</b><small>${items('r').length} כבישים צבועים</small></button>
      <button data-act="go" data-to="diary"><i>📔</i><b>יומן טיולים</b><small>${db.trips.length} נסיעות</small></button>
      <button data-act="go" data-to="parents"><i>🤝</i><b>הורים וקהילה</b><small>איך זה עובד</small></button>
    </div>
    <p class="tip">💡 ${TIPS[(Math.random() * TIPS.length) | 0]}</p>
  </div>`;
};
actions.start = () => H.startTrip();

R.demo = () => `${head('נסיעת הדגמה')}<p class="lead" style="margin-bottom:12px">בוחרים מסלול, ודוכי מראה איך נראית נסיעה אמיתית – מהר יותר מהחיים.</p>
  <div class="rows">${((W.demo && W.demo.routes) || []).map((r, i) => `<button class="row" data-act="demo-go" data-quiet data-i="${i}"><i>🚗</i><b>${esc(r.a)} ← ${esc(r.b)}</b><small>${Math.round(r.km)} ק״מ</small></button>`).join('')}</div>`;
actions['demo-go'] = b => H.startDemo(+b.dataset.i);

// ---------------------------------------------------------------- album
const TABS = [['r', '🛣️', 'כבישים', 'rs'], ['ij', '🔀', 'מחלפים וצמתים', 'ij'], ['cvn', '🏡', 'יישובים', 'cvn'], ['ptw', '✨', 'מקומות מיוחדים', 'ptw'], ['g', '🗺️', 'אזורים', 'g']];
const byId = id => { if (!idMap) { idMap = new Map(); for (const f of W.feat) idMap.set(f.id, f); } return idMap.get(id); };

R.album = t => {
  if (t) tab = t;
  const li = levelInfo();
  return `${head('האלבום שלי')}
    <div class="album-sum"><b>⭐ ${db.stars}</b><span>רמה ${li.lvl + 1} · ${li.title}</span><span>${Object.keys(db.col).length} מדבקות</span></div>
    <div class="tabs">${TABS.map(([k, e, l, types]) => `<button data-act="tab" data-k="${k}" class="${k === tab ? 'on' : ''}">${e}<small>${l}</small><em>${items(types).length}</em></button>`).join('')}</div>
    <div class="album-body">${albumBody()}</div>`;
};
actions.tab = b => show('album', b.dataset.k);

const stick = x => {
  const f = byId(x.id), far = x.lv === 1 && 'cvnp'.includes(x.t);
  return `<button class="stick${far ? ' far' : ''}" data-act="item" data-id="${esc(x.id)}"><i>${f ? iconOf(f) : (TYPE[x.t] || ['⭐'])[0]}</i><b>${esc(x.n || 'מנהרה')}</b>${far ? '<small>ראינו מרחוק</small>' : ''}${x.c > 1 ? `<em>×${x.c}</em>` : ''}</button>`;
};

function locked() {
  const p = E.T.pos || (db.profile && db.profile.home) || { lat: 32.07, lon: 34.79 };
  const l = W.feat.filter(f => f.t === 'i' && f.m >= 86 && !f.u && !db.col[f.id]).map(f => ({ f, d: hav(p.lat, p.lon, f.a, f.o) })).sort((a, b) => a.d - b.d).slice(0, 12);
  return l.length ? `<h4>🔒 מחכים שיגלו אותם</h4><div class="grid">${l.map(({ f }) => `<button class="stick locked" data-act="feat" data-i="${f.i}"><i>❔</i><b>${esc(f.n)}</b></button>`).join('')}</div>` : '';
}

function albumBody() {
  if (tab === 'r') {
    const rs = items('r').map(x => { const ref = x.id.slice(2); return { x, ref, cov: refCoverage(ref), inf: W.refs[ref] || {} }; }).sort((a, b) => b.cov.have - a.cov.have);
    const ss = items('s');
    if (!rs.length && !ss.length) return empty('עוד אין כאן כבישים. יוצאים לנסיעה (או להדגמה) – והאלבום מתמלא!');
    return `<div class="rows">${rs.map(({ x, ref, cov, inf }) => {
      const sh = shieldOf(ref, inf.c), name = (W.facts.roads[ref] || {}).name || (inf.n && !/^כביש \d/.test(inf.n) ? inf.n : sh.kind);
      return `<button class="road-row" data-act="item" data-id="${esc(x.id)}"><span class="shield ${sh.color}">${esc(ref)}</span>
        <div><b>כביש ${esc(ref)}</b> <small>${esc(name)}</small><div class="xp"><i style="width:${Math.max(3, cov.pct)}%"></i></div>
        <small>🖍️ צבענו ${cov.pct}% מהכביש${inf.km ? ` · אורכו ${Math.round(inf.km)} ק״מ` : ''}</small></div></button>`;
    }).join('')}</div>
    ${ss.length ? `<h4>🚏 רחובות ראשיים (${ss.length})</h4><div class="chips">${ss.map(s => `<span class="chip-s">${esc(s.n)}${s.k ? ` <small>${esc(s.k)}</small>` : ''}</span>`).join('')}</div>` : ''}`;
  }
  const types = TABS.find(t => t[0] === tab)[3], list = items(types);
  if (tab === 'cvn') list.sort((a, b) => ('cvn'.indexOf(a.t) - 'cvn'.indexOf(b.t)) || (b.lv - a.lv) || (b.ts - a.ts));
  const body = list.length ? `<div class="grid">${list.map(stick).join('')}</div>` : empty('עוד אין כאן מדבקות. הן מחכות בדרך!');
  return body + (tab === 'ij' ? locked() : '');
}

actions.item = b => {
  const id = b.dataset.id, it = db.col[id];
  if (!it) return;
  if (it.t === 'r') return showRoad(id.slice(2));
  const f = byId(id);
  if (f) return showFeature(f);
  const ty = TYPE[it.t] || ['⭐', ''];
  infoBox({ emoji: ty[0], title: it.n, badge: ty[1] + (it.k ? ' ב' + it.k : ''), text: '', status: `✅ גילינו ב־${dateStr(it.ts)}${it.c > 1 ? ` · עברנו כאן ${it.c} פעמים` : ''}`, a: it.a, o: it.o });
};
actions.feat = b => showFeature(W.feat[+b.dataset.i]);

/** a numbered road, from the album or from a tap on the map */
export function showRoad(ref) {
  const idx = (W.byRef[ref] || [])[0], road = idx != null ? W.roads[idx] : null, inf = W.refs[ref] || {};
  const c = roadCard({ ent: { id: 'r:' + ref, kind: 'ref', ref, name: inf.n || '', title: 'כביש ' + ref }, road, isNew: false });
  const cov = refCoverage(ref), it = db.col['r:' + ref];
  infoBox({ ...c, quiz: null, status: `🖍️ צבענו ${cov.pct}% מהכביש${it ? ` · גילינו ב־${dateStr(it.ts)}` : ''}`, a: it && it.a, o: it && it.o, z: 11 });
}

/** a place / junction / landmark, from the album or from a tap on the map */
export function showFeature(f) {
  if (!f) return;
  const it = db.col[f.id];
  const c = f.t === 'c' ? cityCard({ f, name: f.n, id: f.id, isNew: false }) : featCard({ f, d: 0, side: 'here', isNew: false, album: true });
  const np = f.t !== 'c' && f.t !== 'v' ? nearestPlace(f.a, f.o, 9000, 44) : null;
  const status = it
    ? `${it.lv === 1 && 'cvnp'.includes(f.t) ? '👀 ראינו מרחוק' : '✅ היינו כאן'} · ${dateStr(it.ts)}${it.c > 1 ? ` · ${it.c} פעמים` : ''}`
    : '🔒 עוד לא גילינו – אולי בנסיעה הבאה?';
  infoBox({ ...c, status, where: np && !f.n.includes(np.f.n) ? `ליד ${np.f.n}` : '', a: f.a, o: f.o });
}

function infoBox(c) {
  info = c;
  modal(`<div class="card-head">${c.shield ? `<span class="shield big ${c.shield.color}">${esc(c.shield.ref)}</span>` : `<span class="card-ico">${c.emoji || '⭐'}</span>`}
      <div class="card-ttl">${c.badge ? `<span class="badge">${esc(c.badge)}</span>` : ''}<h2>${esc(c.title)}</h2>${c.sub ? `<small>${esc(c.sub)}</small>` : ''}</div></div>
    ${c.status ? `<p class="status">${esc(c.status)}</p>` : ''}
    ${c.text ? `<p class="card-text">${esc(c.text)}</p>` : ''}
    ${c.where ? `<p class="muted">📍 ${esc(c.where)}</p>` : ''}
    ${c.src ? `<small class="card-src">${esc(c.src)}</small>` : ''}
    <div class="card-btns">
      ${c.text ? `<button class="chip" data-act="info-say">🔊 ${G('שמע', 'שמעי', 'שמעו')}</button>` : ''}
      ${c.a ? `<button class="chip" data-act="info-map">🗺️ איפה זה במפה?</button>` : ''}
      <button class="chip" data-act="suggest">✏️ הצעה / תיקון</button>
    </div>
    <button class="btn" data-act="modal-close">סגור</button>`, { onClose: stopSpeak });
}
actions['info-say'] = () => { if (info) speak(`${info.title}. ${info.text}`); };
actions['info-map'] = () => { const c = info; closeModal(); explore({ at: [c.a, c.o], title: c.title, emoji: c.emoji, z: c.z }); };

actions.suggest = () => {
  const title = (info && info.title) || '';
  modal(`<h3>✏️ הצעה או תיקון</h3>
    <p class="muted">את העובדות כותבת הקהילה. ${G('יודע', 'יודעת', 'יודעים')} משהו מעניין על המקום? מצאתם טעות? כותבים כאן ושולחים למי שמתחזק את האפליקציה.</p>
    <label class="field"><span>מקום</span><input id="sgPlace" value="${esc(title)}"></label>
    <label class="field"><span>מה כדאי לדעת?</span><textarea id="sgText" rows="4" placeholder="למשל: פעם עברה כאן מסילת הרכבת הישנה…"></textarea></label>
    <div class="row2"><button class="btn mint" data-act="sg-send">📤 שיתוף</button><button class="btn ghost" data-act="modal-close">ביטול</button></div>`);
};
actions['sg-send'] = async () => {
  const text = `הצעה ל"דרך ארץ"\nמקום: ${$('#sgPlace').value.trim()}\n${$('#sgText').value.trim()}`;
  let done = 'נשלח לשיתוף. תודה!';
  try {
    if (navigator.share) await navigator.share({ title: 'דרך ארץ – הצעה', text });
    else { await navigator.clipboard.writeText(text); done = 'הועתק! עכשיו אפשר להדביק ולשלוח.'; }
  } catch (e) { done = ''; }
  closeModal();
  if (done) modal(`<h3>🙏 ${esc(done)}</h3><button class="btn" data-act="modal-close">סגור</button>`);
};

// ---------------------------------------------------------------- free look at the map
export function explore(o = {}) {
  exFrom = cur;
  hide();
  $('#trip').hidden = true;
  $('#explore').hidden = false;
  const m = H.map;
  m.follow(false);
  m.clearExtra(); m.redraw(); m.refreshPaint(); m.resize();
  $('#exTitle').textContent = o.title || 'המפה שלי';
  if (o.path) {
    const p = decodePoly(o.path), ll = [];
    for (let i = 0; i < p.length; i += 2) ll.push([p[i], p[i + 1]]);
    if (ll.length > 1) { m.addPath(ll); m.fit(ll); }
  } else if (o.at) {
    m.map.setView(o.at, o.z || 13);
    m.addSticker(o.at[0], o.at[1], o.emoji || '📍', o.title || '');
  } else {
    const pts = Object.values(db.col).filter(x => x.a).map(x => [x.a, x.o]);
    if (pts.length > 1) m.fit(pts); else m.map.setView([31.6, 34.95], 8);
  }
}
actions.explore = () => explore();
actions['explore-back'] = () => {
  $('#explore').hidden = true;
  H.map.clearExtra();
  if (E.T.active) { $('#trip').hidden = false; H.map.follow(true); if (exFrom) show(exFrom); }
  else show(exFrom && R[exFrom] && exFrom !== 'onboard' ? exFrom : 'home');
};

// ---------------------------------------------------------------- diary + trip summary
const statsRow = s => `<div class="stats"><div><b>${s.km}</b><small>ק״מ</small></div><div><b>⭐ ${s.stars}</b><small>כוכבים</small></div>
  <div><b>${s.fresh}</b><small>מדבקות חדשות</small></div><div><b>${s.quizOk}/${s.quizAll}</b><small>תשובות נכונות</small></div></div>`;
const logChips = log => (log || []).filter(x => x[0] !== 'n' && x[0] !== 's').slice(0, 40).map(([t, n]) => `<span class="chip-s">${(TYPE[t] || ['⭐'])[0]} ${esc(n || 'מנהרה')}</span>`).join('');

R.diary = () => `${head('יומן הטיולים')}${db.trips.length ? `<div class="rows">${db.trips.map((x, i) => `<button class="trip-row" data-act="trip" data-i="${i}">
    <span class="trip-date">${dateStr(x.ts)}</span><b>${esc(x.from || '?')} ← ${esc(x.to || '?')}</b>
    <small>🚗 ${x.km} ק״מ · ⭐ ${x.stars} · 🆕 ${x.fresh} מדבקות</small></button>`).join('')}</div>` : empty('עוד לא נסענו יחד. אחרי הנסיעה הראשונה – היא תופיע כאן.')}`;
actions.trip = b => {
  const x = db.trips[+b.dataset.i];
  if (!x) return;
  info = { path: x.path, title: `${x.from || ''} ← ${x.to || ''}` };
  modal(`<h3>${esc(x.from || '?')} ← ${esc(x.to || '?')}</h3><p class="muted">${dateStr(x.ts)} · ${durStr(x.dur)}</p>${statsRow(x)}
    <div class="chips">${logChips(x.log)}</div>
    <div class="row2"><button class="btn mint" data-act="trip-map">🗺️ המסלול במפה</button><button class="btn ghost" data-act="modal-close">סגור</button></div>`);
};
actions['trip-map'] = () => { const c = info; closeModal(); explore({ path: c.path, title: c.title }); };

export function showSummary(s) {
  show('home');
  if (!s) return;
  info = { path: s.path, title: `${s.from || ''} ← ${s.to || ''}` };
  const short = s.km < 0.3;
  modal(`<div class="sum"><div class="sum-d">${DUKHI}</div>
    <h2>${short ? 'נסיעה קצרצרה!' : s.to ? `הגענו ל${esc(s.to)}!` : 'סיימנו את הנסיעה!'}</h2>
    <p class="lead">${short ? 'בפעם הבאה ניסע רחוק יותר.' : `כל הכבוד${kid() ? ', ' + esc(kid()) : ''}! ${G('היית נווט מצוין', 'היית נווטת מצוינת', 'הייתם נווטים מצוינים')}.`}</p>
    ${statsRow(s)}
    ${s.log && s.log.length ? `<h4>מה ראינו בדרך</h4><div class="chips">${logChips(s.log)}</div>` : ''}
    ${short ? '' : `<ul class="list">${s.missions.map(m => `<li class="${m.done ? 'done' : ''}"><i>${m.done ? '✅' : '⬜'}</i><b>${esc(m.text)}</b></li>`).join('')}</ul>`}
    <div class="row2">${short ? '' : '<button class="btn mint" data-act="trip-map">🗺️ המסלול במפה</button>'}<button class="btn" data-act="modal-close">הביתה</button></div></div>`);
  if (!short) { confetti(2600); mood('wow'); }
}

// ---------------------------------------------------------------- settings, parents
const tog = (k, label, desc) => `<label class="tog"><div><b>${label}</b>${desc ? `<small>${desc}</small>` : ''}</div><input type="checkbox" data-set="${k}" ${db.set[k] ? 'checked' : ''}><i></i></label>`;
const modalOpenNow = () => { const m = $('#modal'); return !!m && !m.hidden; };
// ---- voice: the device does the talking, so say clearly when it cannot, and how to fix that
const UA = navigator.userAgent || '';
const IOS = /iPad|iPhone|iPod/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const ANDROID = /Android/i.test(UA), WINDOWS = /Windows/i.test(UA);
const nativeTTS = () => (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.TextToSpeech) || null;
const noDeviceVoice = () => speech.native ? !speech.hebrew : (!speech.supported || (speech.known && !speech.hebrew));
export const voiceMissing = () => !speech.pack && noDeviceVoice();          // with recordings on board Dukhi talks anyway
const voiceSteps = () => speech.native || ANDROID
  ? ['פותחים את הגדרות הטלפון ← נגישות ← המרת טקסט לדיבור (או מחפשים "טקסט לדיבור").',
    'בוחרים במנוע "שירותי הדיבור של Google" (בסמסונג ברירת המחדל היא מנוע אחר, בלי עברית).',
    'נכנסים להגדרות המנוע ← התקנת נתוני קול ← עברית, ומורידים.', 'חוזרים לאפליקציה ולוחצים "בדיקת קול".']
  : IOS ? ['בודקים שהמתג השקט בצד הטלפון כבוי ושהווליום פתוח.',
    'אם עדיין שקט: הגדרות ← נגישות ← תוכן מוקרא ← קולות ← עברית, ומורידים קול (למשל "כרמית").', 'חוזרים לכאן ולוחצים "בדיקת קול".']
    : WINDOWS ? ['הגדרות של Windows ← שעה ושפה ← דיבור ← "הוספת קולות".', 'בוחרים עברית ומתקינים (הורדה קצרה).', 'סוגרים ופותחים מחדש את האפליקציה, ולוחצים "בדיקת קול".']
      : ['מוסיפים קול בעברית בהגדרות הדיבור של המכשיר.', 'פותחים מחדש את האפליקציה ולוחצים "בדיקת קול".'];
const voiceNote = () => voiceMissing() ? 'במכשיר הזה אין כרגע קול בעברית, אז דוכי כותבת במקום לדבר.'
  : speech.native ? 'הקול מגיע ממנוע הדיבור של המכשיר (עברית).' : speech.known ? 'נמצא קול עברי במכשיר ✔' : 'הקול מגיע ממנוע הדיבור של המכשיר.';
export function voiceHelp() {
  modal(`<h3>🔇 דוכי לא מצליחה לדבר</h3>
    <p class="lead">דוכי מדברת בקול העברי של המכשיר – ובמכשיר הזה הוא עוד לא מותקן. עד אז הכול מופיע בכתב. ככה מוסיפים:</p>
    <ol class="steps">${voiceSteps().map(x => `<li>${esc(x)}</li>`).join('')}</ol>
    <div class="row2">${speech.native && nativeTTS() ? '<button class="btn mint" data-act="voice-install">להתקנת קולות</button>' : ''}
      <button class="btn mint" data-act="voice-test">🔊 בדיקת קול</button><button class="btn ghost" data-act="modal-close">סגור</button></div>`);
}
actions['voice-help'] = voiceHelp;
actions['voice-install'] = () => { try { nativeTTS().openInstall(); } catch (e) { /* no such screen on this phone */ } };
/** once, at the first drive: a trip without Dukhi's voice is half a trip, so tell the grown-up */
export function voiceHint() {
  try {
    if (!db.set.voice || !voiceMissing() || localStorage.getItem('de.voiceHint')) return;
    localStorage.setItem('de.voiceHint', '1');
    voiceHelp();
  } catch (e) { /* ignore */ }
}
const iosInstallable = () => IOS && !navigator.standalone && !(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
actions['ios-install'] = () => modal(`<h3>📲 להתקין באייפון</h3>
  <ol class="steps"><li>פותחים את הדף הזה ב־Safari.</li><li>לוחצים על כפתור השיתוף (ריבוע עם חץ למעלה).</li>
  <li>בוחרים "הוסף למסך הבית".</li><li>פותחים את "דרך ארץ" מהאייקון החדש – מסך מלא, ועובד גם בלי קליטה.</li></ol>
  <button class="btn" data-act="modal-close">הבנתי</button>`);

R.settings = () => {
  const p = db.profile || {};
  return `${head('הגדרות', E.T.active ? '' : 'home')}
    <div class="group"><h4>קול וצלילים</h4>
      ${tog('voice', '🗣️ דוכי מדברת', 'מקריאה בקול כל מה שמגלים')}
      ${tog('sfx', '🔔 צלילים ורטט', '')}
      ${tog('autoQuiz', '❓ שאלות ואתגרים', 'דוכי שואלת שאלות מדי פעם, בעצמו')}
      <p><button class="chip" data-act="voice-test">🔊 בדיקת קול</button></p>
      <p class="muted">${voiceNote()}${voiceMissing() ? ' <button class="link" data-act="voice-help">איך מוסיפים קול?</button>' : ''}</p></div>
    <div class="group"><h4>מפה</h4>
      ${tog('tiles', '🌐 מפת רחובות מפורטת', 'רק בתקריב גדול. דורש אינטרנט, וטוען אריחי מפה מהשרתים של OpenStreetMap.')}</div>
    <div class="group"><h4>מי נוסע</h4>
      <button class="row" style="box-shadow:none;padding:8px 0" data-act="go" data-to="onboard"><i>${p.avatar || '🚗'}</i><b>${esc(p.name || 'בלי שם')}</b><small>שינוי ←</small></button>
      <label class="field"><span>🏠 איפה הבית? <small class="muted">(כדי שדוכי תגיד באיזה כיוון הבית)</small></span>
        <input id="homeQ" placeholder="שם של עיר או יישוב" autocomplete="off" value="${esc((p.home && p.home.name) || '')}"></label>
      <div id="homeRes" class="chips" style="margin-top:8px"></div></div>
    <div class="group"><h4>איפוס</h4><button class="chip danger" data-act="reset">🗑️ מחיקת האלבום וכל ההתקדמות</button></div>
    <p class="muted" style="text-align:center">דרך ארץ ${APP_V} · נתוני מפה ${esc(W.v || '')}</p>`;
};

document.addEventListener('change', e => {
  const k = e.target && e.target.dataset && e.target.dataset.set;
  if (!k) return;
  db.set[k] = e.target.checked;
  save(true);
  sfx('tap');
  if (k === 'tiles') H.map.setTiles(db.set.tiles);
  if (k === 'voice') { if (!db.set.voice) stopSpeak(); if (H.voiceBtn) H.voiceBtn(); }
});
document.addEventListener('input', e => {
  if (!e.target || e.target.id !== 'homeQ') return;
  const q = e.target.value.trim(), box = $('#homeRes');
  if (q.length < 2) { box.innerHTML = ''; return; }
  const res = W.feat.filter(f => (f.t === 'c' || f.t === 'v') && f.n.includes(q)).sort((a, b) => (b.n.startsWith(q) - a.n.startsWith(q)) || (b.m - a.m)).slice(0, 6);
  box.innerHTML = res.map(f => `<button class="chip" data-act="home-pick" data-i="${f.i}">🏠 ${esc(f.n)}</button>`).join('');
});
actions['home-pick'] = b => {
  const f = W.feat[+b.dataset.i];
  db.profile.home = { lat: f.a, lon: f.o, name: f.n };
  save(true);
  H.map.setHome(db.profile.home);
  show('settings');
};
actions['voice-test'] = () => {
  speak(`שלום${kid() ? ' ' + kid() : ''}! אני דוכי הדוכיפת. שומעים אותי?`).then(ok => {
    if (!ok && db.set.voice) voiceHelp();
    else if (ok && modalOpenNow()) closeModal();
  });
};
actions.reset = () => confirmBox('למחוק הכול?', 'כל המדבקות, הכוכבים והיומן יימחקו מהמכשיר. אי אפשר לבטל.', 'כן, למחוק', () => { resetAll(); location.reload(); }, 'לא, להשאיר');

R.parents = () => `${head('הורים וקהילה')}<div class="group prose" style="padding-top:14px">
  <p><b>מה זה?</b> דרך ארץ היא מפה לילדים שיושבים באוטו. תוך כדי נסיעה היא מראה על איזה כביש נוסעים, אילו מחלפים, צמתים ויישובים עוברים – ומספרת עליהם בקצרה. המטרה: שלשמות שכולם מכירים ("מחלף גהה", "צומת גולני") יהיה מקום במפה שבראש.</p>
  <p><b>פרטיות.</b> אין הרשמה, אין פרסומות ואין שרת. המיקום נשאר במכשיר, וכך גם האלבום. המפה וכל המידע ארוזים בתוך האפליקציה ועובדים גם בלי קליטה.</p>
  <p><b>קהילה.</b> אין כאן מודל עסקי. העובדות על המקומות הן קובץ פתוח שכל אחד יכול לתקן ולהוסיף לו. בכל כרטיס של מקום יש כפתור "הצעה / תיקון": כותבים, ושולחים למי שמתחזק את הקובץ.</p>
  <p><b>מאיפה המידע?</b> המפה: © תורמי OpenStreetMap (רישיון ODbL). תיאורי המקומות: ויקיפדיה העברית (CC BY-SA), בקיצור. עובדות שמסומנות "נכתב לילדים" נכתבו במיוחד, ועדיין מחכות לעין בוחנת של הקהילה.</p>
  <p><b>בטיחות.</b> האפליקציה מיועדת לנוסעים בלבד – לא לנהג.</p></div>
  <button class="btn mint wide" data-act="suggest">✏️ יש לי עובדה מעניינת / מצאתי טעות</button>`;
