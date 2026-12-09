// The trip engine: turns a stream of positions into things a child can care about.
// Pure logic, no DOM. It emits events; the UI decides how to show / say them.
import { hav, bearing, angDiff, ptSeg, encodePoly, shuffle } from './geo.js';
import { W, matchRoad, featNear, areaAt, passRadius, addCoverage, alongRoute, regionName, nearestPlace } from './world.js';
import { db, collect, save, levelInfo } from './store.js';

const L = {};
export const on = (ev, fn) => { (L[ev] || (L[ev] = [])).push(fn); };
const emit = (ev, p) => { for (const fn of L[ev] || []) { try { fn(p); } catch (e) { console.error('[engine]', ev, e); } } };

export const T = { active: false };

const STARS = { r: 12, s: 4, i: 10, j: 8, c: 10, v: 6, n: 3, t: 10, w: 6, p: 8, g: 8 };
const norm = s => (s || '').replace(/[-–־"'״׳]/g, ' ').replace(/\s+/g, ' ').trim();

const MISSIONS = [
  { k: 'ij', n: 3, text: 'לגלות 3 מחלפים או צמתים' },
  { k: 'quiz', n: 3, text: 'לענות נכון על 3 שאלות' },
  { k: 'spot', n: 2, text: 'לראות ראשונים 2 שלטים' },
  { k: 'place', n: 4, text: 'לעבור ליד 4 יישובים' },
  { k: 'road', n: 2, text: 'לנסוע על 2 כבישים שונים' },
  { k: 'special', n: 1, text: 'למצוא מקום מיוחד: נחל, מנהרה או אתר' },
  { k: 'km', n: 15, text: 'לנסוע 15 קילומטר' },
];

export function startTrip({ route = null, destName = '', sim = false } = {}) {
  Object.assign(T, {
    active: true, sim, t0: Date.now(), km: 0, pos: null, heading: null, speed: 0, alt: null, lastT: 0, href: null,
    road: null, ent: null, pend: null, lost: 0, snap: null,
    cityName: null, city: null, regionName: null, region: null, areaPos: null, scanPos: null, near: [],
    track: new Map(), sess: new Set(), log: [], newIds: [], upcoming: [], offered: new Set(),
    route: null, prog: 0, trail: [], stars0: db.stars, quizOk: 0, quizAll: 0, spotted: 0, kmStar: 0,
    missions: shuffle(MISSIONS).slice(0, 3).map(m => ({ ...m, v: 0, done: false })),
  });
  if (route) setRoute(route, destName);
  emit('start', T);
}

export function setRoute(pts, name) {
  T.route = { pts, name, ...alongRoute(pts), seg: 0, done: false };
  T.prog = 0;
  emit('route', T.route);
}

export function addStars(n, why = '') {
  const before = levelInfo().lvl;
  db.stars += n;
  save();
  const after = levelInfo();
  emit('stars', { n, why, total: db.stars, levelUp: after.lvl > before ? after : null });
}

export function bump(kind, n = 1) {
  if (!T.active) return;
  for (const m of T.missions) {
    if (m.k !== kind || m.done) continue;
    m.v = Math.min(m.n, m.v + n);
    if (m.v >= m.n) { m.done = true; addStars(15, 'mission'); emit('mission', m); }
  }
}

export function entityOf(road) {
  if (road.ref) {
    const info = W.refs[road.ref] || {};
    return { id: 'r:' + road.ref, kind: 'ref', ref: road.ref, name: info.n || road.name || '', title: 'כביש ' + road.ref };
  }
  return { id: road.id, kind: 'street', name: road.name, town: road.town, title: road.name };
}

// ---------------------------------------------------------------------------- position update
export function update(lat, lon, o = {}) {
  if (!T.active) return;
  const now = o.t || Date.now(), prev = T.pos;
  let d = 0;
  if (prev) {
    d = hav(prev.lat, prev.lon, lat, lon);
    if (d < 2) { T.lastT = now; return; }
    if (d > 3000 && !T.sim) d = 0;                       // GPS jump: do not count it as driving
  }
  if (o.speed != null && o.speed >= 0) T.speed = o.speed;
  else if (prev && now > T.lastT) { const v = d / ((now - T.lastT) / 1000); T.speed = T.speed ? T.speed * 0.6 + v * 0.4 : v; }
  T.lastT = now;
  if (o.heading != null && !isNaN(o.heading)) T.heading = o.heading;
  else if (!T.href) T.href = { lat, lon };
  else if (hav(T.href.lat, T.href.lon, lat, lon) > 18) { T.heading = bearing(T.href.lat, T.href.lon, lat, lon); T.href = { lat, lon }; }
  if (o.alt != null && !isNaN(o.alt)) T.alt = o.alt;
  T.pos = { lat, lon };
  T.km += d / 1000;
  db.stats.km += d / 1000;
  const lt = T.trail[T.trail.length - 1];
  if (!lt || hav(lt[0], lt[1], lat, lon) > 150) T.trail.push([+lat.toFixed(5), +lon.toFixed(5)]);
  if (T.km - T.kmStar >= 5) { T.kmStar = Math.floor(T.km / 5) * 5; addStars(2, 'km'); }
  const kmM = T.missions.find(m => m.k === 'km' && !m.done);
  if (kmM && T.km >= kmM.n) bump('km', kmM.n);
  else if (kmM) kmM.v = Math.floor(T.km);

  stepRoad(lat, lon);
  stepArea(lat, lon);
  stepFeatures(lat, lon, now);
  stepRoute(lat, lon);
  stepUpcoming(lat, lon);
  emit('pos', T);
}

function stepRoad(lat, lon) {
  const m = matchRoad(lat, lon, T.heading, T.ent ? T.ent.id : null);
  T.snap = m;
  if (!m) {
    if (++T.lost > 14 && T.ent) { T.ent = null; T.road = null; T.pend = null; emit('road', { ent: null }); }
    return;
  }
  T.lost = 0;
  const road = m.road;
  if (addCoverage(road, m.lat, m.lon)) emit('paint', road);
  if (T.ent && T.ent.id === road.id) { T.road = road; T.pend = null; return; }
  if (T.pend && T.pend.id === road.id) T.pend.n++;
  else T.pend = { id: road.id, n: 1 };
  if (T.pend.n < 2 && T.ent) return;                    // wait for a second fix before switching roads
  T.pend = null;
  T.road = road;
  const ent = T.ent = entityOf(road);
  const res = collect(ent.id, { t: ent.kind === 'ref' ? 'r' : 's', n: ent.title, a: +lat.toFixed(4), o: +lon.toFixed(4), k: ent.town || '' });
  const first = !T.sess.has(ent.id);
  T.sess.add(ent.id);
  if (res === true) { addStars(STARS[ent.kind === 'ref' ? 'r' : 's'], 'new'); T.newIds.push(ent.id); }
  if (first) {
    T.log.push({ id: ent.id, t: ent.kind === 'ref' ? 'r' : 's', n: ent.title, km: T.km });
    if (ent.kind === 'ref') bump('road');
  }
  emit('road', { ent, road, isNew: res === true, first });
}

function findPlace(name, lat, lon) {
  const want = norm(name);
  let best = null;
  for (const x of featNear(lat, lon, 16000, 'cv')) {
    const n = norm(x.f.n);
    if ((n === want || want.startsWith(n + ' ') || n.startsWith(want + ' ')) && (!best || x.d < best.d)) best = x;
  }
  return best ? best.f : null;
}

function stepArea(lat, lon) {
  if (T.areaPos && hav(T.areaPos.lat, T.areaPos.lon, lat, lon) < 120) return;
  T.areaPos = { lat, lon };
  const a = areaAt(lat, lon);
  const cn = a.city ? a.city.n : null, rn = a.region ? a.region.n : null;
  if (cn !== T.cityName) {
    const from = T.cityName;
    T.cityName = cn; T.city = a.city;
    if (cn) {
      const f = findPlace(cn, lat, lon);
      const id = f ? f.id : 'a:' + cn;
      if (f) { const st = T.track.get(f.i) || { dmin: 0 }; st.fired = true; st.at = Date.now(); T.track.set(f.i, st); }
      const res = collect(id, { t: f ? f.t : 'c', n: cn, a: f ? f.a : +lat.toFixed(4), o: f ? f.o : +lon.toFixed(4), k: (f && f.k) || '' }, 2);
      const first = !T.sess.has(id);
      T.sess.add(id);
      const isNew = res === true || res === 'up';
      if (isNew) { addStars(STARS.c, 'new'); T.newIds.push(id); }
      if (first) { T.log.push({ id, t: 'c', n: cn, km: T.km }); bump('place'); }
      emit('city', { name: cn, f, id, isNew, first, from });
    } else emit('leave', { name: from });
  }
  if (rn !== T.regionName) {
    T.regionName = rn; T.region = a.region;
    if (rn) {
      const id = 'g:' + rn, name = regionName(a.region);
      const res = collect(id, { t: 'g', n: name, a: +lat.toFixed(4), o: +lon.toFixed(4) });
      const first = !T.sess.has(id);
      T.sess.add(id);
      if (res === true) { addStars(STARS.g, 'new'); T.newIds.push(id); }
      if (first) T.log.push({ id, t: 'g', n: name, km: T.km });
      emit('region', { name, full: rn, id, isNew: res === true, first });
    }
  }
}

export const sideOf = (d, rel) => {
  const ar = Math.abs(rel);
  return d <= 200 ? 'here' : ar <= 28 ? 'ahead' : ar >= 152 ? 'behind' : rel > 0 ? 'right' : 'left';
};

function stepFeatures(lat, lon, now) {
  if (T.scanPos && hav(T.scanPos.lat, T.scanPos.lon, lat, lon) < 40) return;
  T.scanPos = { lat, lon };
  const near = T.near = featNear(lat, lon, 6000);
  const ref = T.ent && T.ent.kind === 'ref' ? T.ent.ref : null;
  for (const { f, d } of near) {
    let st = T.track.get(f.i);
    if (!st) T.track.set(f.i, st = { dmin: d, fired: false });
    if (st.fired) continue;
    const was = st.dmin;
    if (d < st.dmin) st.dmin = d;
    if (d > passRadius(f)) continue;
    const rel = T.heading == null ? 0 : angDiff(bearing(lat, lon, f.a, f.o), T.heading), ar = Math.abs(rel);
    let fire = false, level = 2, silent = false;
    switch (f.t) {
      case 'i': case 'j':
        fire = (!f.r || !ref || f.r.includes(ref)) ? true : d <= 110;
        break;
      case 't':
        fire = !!(T.road && T.road.tun) || !!(f.r && ref && f.r.includes(ref)) || d <= 90;
        break;
      case 'w':
        fire = !!(f.r && ref && f.r.includes(ref)) || !!(T.road && f.road && T.road.name === f.road) || d <= 40;
        break;
      case 'c':
        if (T.cityName && norm(T.cityName) === norm(f.n)) { st.fired = true; continue; }
        level = d <= 900 ? 2 : 1;
        fire = d <= 900 || (ar >= 55 && ar <= 125) || d > was + 150;
        break;
      default:
        level = d <= 450 ? 2 : 1;
        fire = d <= 350 || (ar >= 45 && ar <= 135) || d > was + 100;
        if (ar > 150 && d > 350) silent = true;
    }
    if (!fire) continue;
    st.fired = true; st.at = now;
    fireFeature(f, d, rel, level, silent);
  }
}

function fireFeature(f, d, rel, level, silent) {
  const res = collect(f.id, { t: f.t, n: f.n, a: f.a, o: f.o, k: f.k || '' }, level);
  const isNew = res === true, first = !T.sess.has(f.id);
  T.sess.add(f.id);
  if (isNew) { addStars(STARS[f.t] || 5, 'new'); T.newIds.push(f.id); }
  if (first) {
    T.log.push({ id: f.id, t: f.t, n: f.n, km: T.km });
    if (f.t === 'i' || f.t === 'j') bump('ij');
    else if (f.t === 'c' || f.t === 'v') bump('place');
    else if (f.t === 't' || f.t === 'w' || f.t === 'p') bump('special');
  }
  emit('feat', { f, d, rel, side: sideOf(d, rel), level, isNew, up: res === 'up', first, silent });
}

function stepRoute(lat, lon) {
  const r = T.route;
  if (!r) return;
  const p = r.pts, n = p.length / 2;
  let bi = r.seg, bd = 1e9, bt = 0;
  for (let i = Math.max(0, r.seg - 3); i < Math.min(n - 1, r.seg + 60); i++) {
    const s = ptSeg(lat, lon, p[2 * i], p[2 * i + 1], p[2 * i + 2], p[2 * i + 3]);
    if (s.d < bd) { bd = s.d; bi = i; bt = s.t; }
  }
  r.off = bd;
  if (bd < 400) { r.seg = bi; T.prog = r.cum[bi] + (r.cum[bi + 1] - r.cum[bi]) * bt; }
  r.left = Math.max(0, r.total - T.prog);
  if (!r.done && (r.left < 250 || hav(lat, lon, p[2 * n - 2], p[2 * n - 1]) < 250)) { r.done = true; addStars(20, 'arrive'); emit('arrive', { name: r.name }); }
}

const interesting = f => f.m >= 40;
const spotable = f => f.t === 'i' || f.t === 'j' || f.t === 't' || (f.t === 'p' && f.m >= 58) || (f.t === 'c' && f.m >= 76);

function stepUpcoming(lat, lon) {
  let list = [];
  const r = T.route;
  if (r && r.off < 400) {
    for (const v of r.feats) {
      const ds = v.s - T.prog;
      if (ds < 60) continue;
      if (ds > 30000) break;
      const st = T.track.get(v.f.i);
      if ((st && st.fired) || !interesting(v.f)) continue;
      list.push({ f: v.f, d: ds, side: v.side });
      if (list.length >= 6) break;
    }
  } else if (T.heading != null) {
    const ref = T.ent && T.ent.kind === 'ref' ? T.ent.ref : null;
    for (const { f, d } of T.near) {
      const st = T.track.get(f.i);
      if ((st && st.fired) || d < 150 || !interesting(f) || f.t === 'w') continue;
      const onRoad = f.t === 'i' || f.t === 'j' || f.t === 't';
      if (onRoad && (!ref || (f.r && !f.r.includes(ref)))) continue;
      const rel = angDiff(bearing(lat, lon, f.a, f.o), T.heading), ar = Math.abs(rel);
      if (ar > (d < 900 ? 55 : onRoad ? 25 : 35)) continue;
      list.push({ f, d, side: ar < 12 ? 'here' : rel > 0 ? 'right' : 'left' });
    }
    list.sort((a, b) => a.d - b.d);
    list = list.slice(0, 6);
  }
  T.upcoming = list;
  const max = Math.min(2600, Math.max(900, (T.speed || 15) * 50));
  const tgt = list.find(u => spotable(u.f));
  if (tgt && tgt.d <= max && tgt.d >= 250 && !T.offered.has(tgt.f.i)) { T.offered.add(tgt.f.i); emit('approach', tgt); }
  emit('upcoming', list);
}

// what to remember from a trip: interchanges, towns and tunnels first – not the thirtieth office tower
const RANK = { i: 0, c: 1, t: 2, r: 3, j: 4, w: 5, g: 6, v: 7, p: 8 };
function highlights(log) {
  const rank = x => (x.t in RANK ? RANK[x.t] : 9);
  const top = new Set([...log].sort((a, b) => rank(a) - rank(b)).slice(0, 60));
  return log.filter(x => top.has(x));
}

/** the child tapped "I saw it!" – fair if we have not passed it long ago */
export function claimSpot(f) {
  const st = T.track.get(f.i);
  if (st && st.spot) return false;
  if (st && st.fired && Date.now() - (st.at || 0) > 30000) return false;
  if (st) st.spot = true; else T.track.set(f.i, { dmin: 1e9, fired: false, spot: true });
  T.spotted++; db.stats.spotted++;
  addStars(5, 'spot');
  bump('spot');
  return true;
}

export function quizResult(ok) {
  T.quizAll++; db.stats.quizAll++;
  if (ok) { T.quizOk++; db.stats.quizOk++; addStars(5, 'quiz'); bump('quiz'); }
  save();
}

export function endTrip() {
  if (!T.active) return null;
  T.active = false;
  const a = T.trail[0], b = T.trail[T.trail.length - 1];
  const from = a ? nearestPlace(a[0], a[1], 12000, 40) : null, to = b ? nearestPlace(b[0], b[1], 12000, 40) : null;
  const sum = {
    ts: T.t0, dur: Math.round((Date.now() - T.t0) / 1000), km: +T.km.toFixed(1),
    from: from ? from.f.n : '', to: (T.route && T.route.done && T.route.name) || (to ? to.f.n : ''),
    stars: db.stars - T.stars0, fresh: T.newIds.length, quizOk: T.quizOk, quizAll: T.quizAll, spotted: T.spotted,
    log: highlights(T.log).map(x => [x.t, x.n]), path: encodePoly(T.trail.filter((_, i) => i % 2 === 0 || i === T.trail.length - 1)),
    missions: T.missions.map(m => ({ text: m.text, done: m.done })),
  };
  if (T.km >= 0.3) {
    db.trips.unshift(sum);
    if (db.trips.length > 40) db.trips.length = 40;
    db.stats.trips++;
    if (T.km > db.stats.best) db.stats.best = +T.km.toFixed(1);
  }
  save(true);
  emit('end', sum);
  return sum;
}
