// Boot, and the drive loop: the real GPS, or a simulated drive along one of the bundled routes.
import { loadWorld, W } from './world.js';
import * as E from './engine.js';
import { db } from './store.js';
import { initSpeech, unlock, sfx } from './audio.js';
import { createMap } from './mapview.js';
import * as P from './presenter.js';
import * as S from './screens.js';
import { $, actions, modal, closeModal, modalOpen, confirmBox, bubble, DUKHI } from './ui.js';
import { decodePoly, hav, bearing } from './geo.js';

const T = E.T;
let map = null, watchId = null, sim = null, wake = null, trailN = 0, gotFix = false, gpsT = null;

async function boot() {
  $('#splashD').innerHTML = DUKHI;
  initSpeech();
  document.addEventListener('pointerdown', () => { unlock(); history.pushState({ de: 1 }, ''); }, { once: true });
  try { await loadWorld(); } catch (e) {
    console.error(e);
    $('#splashMsg').textContent = 'אוי, המפה לא נטענה. נסו לסגור ולפתוח שוב.';
    return;
  }
  map = createMap($('#map'), { onTap: f => { sfx('pop'); S.showFeature(f); }, onTapRoad: ref => { sfx('pop'); S.showRoad(ref); }, tiles: !!db.set.tiles });
  map.onFollow = v => { $('#btnCenter').hidden = v; };
  map.refreshPaint();
  if (db.profile && db.profile.home) map.setHome(db.profile.home);
  E.on('paint', r => map.paintRoad(r));
  E.on('route', r => map.setRoute(r.pts, r.name));
  P.init(map, { arrived: finish });
  S.init({ map, startTrip, startDemo, voiceBtn: P.voiceBtn });
  layout();
  addEventListener('resize', layout);
  S.show(db.profile ? 'home' : 'onboard');
  const sp = $('#splash');
  sp.classList.add('out');
  setTimeout(() => sp.remove(), 600);
  serviceWorker();
  window.__de = { E, P, S, map, W, db , get sim() { return sim; } };          // handy when poking around in the console
}

/** keep the car where the child can see it: above the card (phone upright) or beside it (on its side) */
function layout() {
  const wide = innerWidth >= 640 && innerWidth > innerHeight;
  map.setOffset(wide ? -0.2 : 0, wide ? 0 : -0.14);
  map.resize();
}

// ---------------------------------------------------------------- starting and ending a drive
function enterTrip() {
  S.hide();
  closeModal();
  $('#explore').hidden = true;
  $('#trip').hidden = false;
  map.clearExtra(); map.setTrail([]); map.setTarget(null);
  trailN = 0;
  map.resize();
  map.follow(true);
  keepAwake(true);
  P.greet();
  setTimeout(() => S.voiceHint(), 5000);
}

function startTrip() {
  unlock();
  if (!('geolocation' in navigator)) {
    modal(`<h3>אין GPS במכשיר הזה</h3><p class="lead">אפשר לנסות נסיעת הדגמה.</p><button class="btn" data-act="modal-close">סגור</button>`);
    return;
  }
  sfx('pop');
  stopSources();
  map.setRoute([], '');
  E.startTrip({});
  $('#btnSpeed').hidden = true;
  enterTrip();
  gotFix = false;
  watchId = navigator.geolocation.watchPosition(onFix, onGpsErr, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
  gpsT = setTimeout(() => { if (!gotFix && T.active) bubble('אני עדיין מחפשת לוויינים… הכי טוב ליד החלון.', 9000); }, 12000);
}

function onFix(p) {
  if (!T.active || sim) return;
  const c = p.coords;
  if (c.accuracy > 100 && gotFix) return;                 // a poor fix: wait for a better one
  gotFix = true;
  const moving = c.speed != null && c.speed > 1.5;
  E.update(c.latitude, c.longitude, {
    t: p.timestamp, speed: c.speed != null && c.speed >= 0 ? c.speed : null,
    heading: moving && c.heading != null && !isNaN(c.heading) ? c.heading : null, alt: c.altitude,
  });
  draw();
}

function onGpsErr(err) {
  if (err.code !== 1) return;                              // timeouts: keep waiting
  stopSources();
  P.stop();
  E.endTrip();
  keepAwake(false);
  $('#trip').hidden = true;
  S.show('home');
  modal(`<h3>📍 צריך אישור למיקום</h3><p class="lead">כדי לדעת איפה אנחנו בדרך, צריך לאשר לאפליקציה להשתמש במיקום. המיקום נשאר רק במכשיר הזה.</p>
    <div class="row2"><button class="btn mint" data-act="go" data-to="demo">🎬 נסיעת הדגמה</button><button class="btn ghost" data-act="modal-close">סגור</button></div>`);
}

function startDemo(i) {
  const r = W.demo && W.demo.routes[i];
  if (!r) return;
  unlock();
  sfx('pop');
  stopSources();
  const pts = decodePoly(r.g);
  E.startTrip({ route: pts, destName: r.b, sim: true });
  sim = { pts, seg: 0, f: 0, clock: Date.now(), last: performance.now(), hold: performance.now() + 2600, mult: 6 };
  speedBtn();
  $('#btnSpeed').hidden = false;
  enterTrip();
  E.update(pts[0], pts[1], { heading: bearing(pts[0], pts[1], pts[2], pts[3]), speed: 0, t: sim.clock });
  draw();
  sim.timer = setInterval(simStep, 100);
}

/** The demo runs fast while nothing is happening and drops to real speed whenever Dukhi has something to say. */
function simStep() {
  const now = performance.now(), dt = Math.min(0.3, (now - sim.last) / 1000);
  sim.last = now;
  if (!T.active || now < sim.hold || !$('#screen').hidden || modalOpen()) return;
  const p = sim.pts, n = p.length / 2;
  if (sim.seg >= n - 1) return;
  const k = sim.warp || (P.busy() ? (sim.mult === 20 ? 4 : 1) : sim.mult);   // real pace while Dukhi talks (fast mode only slows a little)
  const c = T.road ? T.road.c : 4, v = c <= 1 ? 27 : c === 2 ? 23 : c === 3 ? 17 : 12;      // metres per second
  let left = v * dt * k;
  while (left > 0.01 && sim.seg < n - 1) {
    const a = 2 * sim.seg, len = hav(p[a], p[a + 1], p[a + 2], p[a + 3]);
    if (len < 0.5) { sim.seg++; sim.f = 0; continue; }
    const step = Math.min(left, len * (1 - sim.f), 30);
    sim.f += step / len;
    left -= step;
    const lat = p[a] + (p[a + 2] - p[a]) * sim.f, lon = p[a + 1] + (p[a + 3] - p[a + 1]) * sim.f;
    const brg = bearing(p[a], p[a + 1], p[a + 2], p[a + 3]);
    if (sim.f >= 0.999) { sim.seg++; sim.f = 0; }
    sim.clock += step / v * 1000;
    E.update(lat, lon, { heading: brg, speed: v, t: sim.clock });
    if (!sim.warp && k > 1 && k === sim.mult && P.busy()) break;                           // something came up: back to real speed at once
  }
  draw();
}

function draw() {
  if (!T.pos) return;
  const s = T.snap && T.snap.d < 45 ? T.snap : T.pos;       // sit the car on the road, not beside it
  map.autoZoom(T.speed);
  map.setCar(s.lat, s.lon, T.heading, (db.profile && db.profile.avatar) || '🚗');
  if (T.trail.length !== trailN) { trailN = T.trail.length; map.setTrail(T.trail); }
}

function stopSources() {
  if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
  if (sim) { clearInterval(sim.timer); sim = null; }
  clearTimeout(gpsT);
}

function finish() {
  if (!T.active) return;
  stopSources();
  P.stop();
  const sum = E.endTrip();
  keepAwake(false);
  $('#trip').hidden = true;
  map.setTarget(null); map.setRoute([], ''); map.setTrail([]);
  S.showSummary(sum);
}

// ---------------------------------------------------------------- buttons on the drive screen
actions.end = () => confirmBox('לסיים את הנסיעה?', 'היא תישמר ביומן הטיולים.', 'כן, סיימנו 🏁', finish, 'ממשיכים לנסוע');
actions.zoom = () => { $('#btnZoom small').textContent = map.nextZoom().l; };
actions.center = () => map.follow(true);
const speedBtn = () => { $('#btnSpeed small').textContent = '×' + sim.mult; };
actions.speed = () => { if (!sim) return; sim.mult = sim.mult === 6 ? 20 : sim.mult === 20 ? 1 : 6; speedBtn(); };

// ---------------------------------------------------------------- phone plumbing
async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator) { if (!wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } }
    else if (!on && wake) { await wake.release(); wake = null; }
  } catch (e) { /* not allowed right now: the native app keeps the screen on by itself */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && T.active) keepAwake(true); });

// the phone's Back button: close what is open instead of leaving the app in the middle of a drive
addEventListener('popstate', () => {
  history.pushState({ de: 1 }, '');
  if (modalOpen()) closeModal();
  else if (!$('#explore').hidden) actions['explore-back']();
  else if (!$('#screen').hidden && S.current() !== 'home' && S.current() !== 'onboard') actions.back({ dataset: {} });
  else if (T.active) actions.end();
});

function serviceWorker() {
  const native = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const local = /^(localhost$|127\.|\[::1\])/.test(location.hostname);
  if (native || !('serviceWorker' in navigator) || (local && !/[?&]sw=1/.test(location.search))) return;
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

boot();
