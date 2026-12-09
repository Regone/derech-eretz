// The offline world: roads, junctions, places, landmarks and municipal areas of Israel,
// loaded once from data/israel.json and indexed for fast "where am I / what is around" queries.
import { hav, bearing, decodePoly, ptSeg, pointInRing, angDiff } from './geo.js';
import { db, save } from './store.js';

export const W = {
  ready: false, v: '', roads: [], refs: {}, byRef: {}, feat: [], areas: [], coast: [],
  demo: null, facts: { roads: {}, feat: {}, names: [] },
};

const RC = 0.01;    // road grid cell (deg)  ~1 km
const FC = 0.05;    // feature grid cell     ~5 km
const CC = 0.005;   // coverage cell         ~500 m
const rgrid = new Map(), fgrid = new Map();
const gk = (ix, iy) => ix * 100000 + iy;

export async function loadWorld(base = 'data/') {
  const get = (f, must) => fetch(base + f, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(f); return r.json(); })
    .catch(e => { if (must) throw e; return null; });
  const [j, facts, demo] = await Promise.all([get('israel.json', true), get('facts.json'), get('demo-routes.json')]);
  return initWorld(j, facts, demo);
}

// Wikipedia openings that describe violence are not read to children: the place keeps its name, without the text
const SENSITIVE = /נרצח|רצח|פיגוע|נהרג|הרוג|טבח|מחבל|התאבד|אונס|נחטף|חטיפ|טרור|תאונ|התנקש|לינץ|הוצא להורג|עינוי/;

export function initWorld(j, facts, demo) {
  W.v = j.v;
  W.refs = j.refs;
  W.coast = j.coast.map(c => decodePoly(c.g));
  W.areas = j.areas;
  W.demo = demo;
  for (const o of [...j.feat, ...Object.values(j.refs)]) if (o.x && SENSITIVE.test(o.x)) delete o.x;
  // memorials are for a conversation with a parent, not for an automatic feed (unless someone wrote a children's fact for one)
  j.feat = j.feat.filter(f => !(f.t === 'p' && f.k === 'memorial' && !W.facts.feat['p:' + f.n]));
  if (facts) W.facts = { roads: {}, feat: {}, names: [], ...facts };

  W.roads = j.roads.map((r, i) => {
    const pts = decodePoly(r[5]), ref = r[1], name = j.names[r[2]], town = j.names[r[4]];
    let a0 = 90, a1 = -90, o0 = 180, o1 = -180;
    for (let k = 0; k < pts.length; k += 2) {
      if (pts[k] < a0) a0 = pts[k]; if (pts[k] > a1) a1 = pts[k];
      if (pts[k + 1] < o0) o0 = pts[k + 1]; if (pts[k + 1] > o1) o1 = pts[k + 1];
    }
    const o = { i, c: r[0], ref, name, tun: !!(r[3] & 1), toll: !!(r[3] & 2), town, pts, a0, a1, o0, o1,
      id: ref ? 'r:' + ref : 's:' + name + '|' + town, cells: null };
    if (ref) (W.byRef[ref] || (W.byRef[ref] = [])).push(i);
    for (let k = 0; k < pts.length - 2; k += 2) {
      const x0 = Math.floor(Math.min(pts[k + 1], pts[k + 3]) / RC), x1 = Math.floor(Math.max(pts[k + 1], pts[k + 3]) / RC);
      const y0 = Math.floor(Math.min(pts[k], pts[k + 2]) / RC), y1 = Math.floor(Math.max(pts[k], pts[k + 2]) / RC);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        const key = gk(x, y);
        let arr = rgrid.get(key);
        if (!arr) rgrid.set(key, arr = []);
        if (arr[arr.length - 1] !== i) arr.push(i);
      }
    }
    return o;
  });

  W.feat = j.feat;
  W.feat.forEach((f, i) => {
    f.i = i;
    f.id = `${f.t}:${f.n || 'מנהרה'}@${Math.round(f.a * 40)},${Math.round(f.o * 40)}`;
    const key = gk(Math.floor(f.o / FC), Math.floor(f.a / FC));
    let arr = fgrid.get(key);
    if (!arr) fgrid.set(key, arr = []);
    arr.push(f);
  });
  W.ready = true;
  return W;
}

// ------------------------------------------------------------------ roads
/** Which road is the car on? Uses distance, road class, heading agreement and stickiness. */
export function matchRoad(lat, lon, heading, prevId) {
  const x0 = Math.floor((lon - 0.0009) / RC), x1 = Math.floor((lon + 0.0009) / RC);
  const y0 = Math.floor((lat - 0.0008) / RC), y1 = Math.floor((lat + 0.0008) / RC);
  let best = null;
  const seen = new Set();
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const arr = rgrid.get(gk(x, y));
    if (!arr) continue;
    for (const i of arr) {
      if (seen.has(i)) continue;
      seen.add(i);
      const r = W.roads[i];
      if (lat < r.a0 - 0.0007 || lat > r.a1 + 0.0007 || lon < r.o0 - 0.0008 || lon > r.o1 + 0.0008) continue;
      const p = r.pts;
      let bd = 1e9, bk = 0, bt = 0;
      for (let k = 0; k < p.length - 2; k += 2) {
        const s = ptSeg(lat, lon, p[k], p[k + 1], p[k + 2], p[k + 3]);
        if (s.d < bd) { bd = s.d; bk = k; bt = s.t; }
      }
      if (bd > 60) continue;
      let pen = r.c * 2.5;
      if (heading != null) {
        let df = Math.abs(angDiff(bearing(p[bk], p[bk + 1], p[bk + 2], p[bk + 3]), heading));
        if (df > 90) df = 180 - df;
        if (df > 30) pen += (df - 30) * 0.7;
      }
      if (r.id === prevId) pen -= 12;
      const sc = bd + pen;
      if (!best || sc < best.sc) {
        best = { sc, d: bd, road: r, lat: p[bk] + (p[bk + 2] - p[bk]) * bt, lon: p[bk + 1] + (p[bk + 3] - p[bk + 1]) * bt };
      }
    }
  }
  return best && best.d <= (best.road.c <= 2 ? 50 : 38) ? best : null;
}

/** roads whose bounding box touches the given box (for drawing) */
export function roadsInBox(a0, o0, a1, o1, maxClass) {
  const out = [];
  const x0 = Math.floor(o0 / RC), x1 = Math.floor(o1 / RC), y0 = Math.floor(a0 / RC), y1 = Math.floor(a1 / RC);
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > 900) {           // big box: scanning all roads is cheaper than the grid
    for (const r of W.roads) if (r.c <= maxClass && r.a1 >= a0 && r.a0 <= a1 && r.o1 >= o0 && r.o0 <= o1) out.push(r);
    return out;
  }
  const seen = new Set();
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const arr = rgrid.get(gk(x, y));
    if (!arr) continue;
    for (const i of arr) {
      if (seen.has(i)) continue;
      seen.add(i);
      const r = W.roads[i];
      if (r.c <= maxClass) out.push(r);
    }
  }
  return out;
}

// ------------------------------------------------------------------ coverage ("painting" the roads you drove)
const covSets = {};
const totals = {};
const cellKey = (lat, lon) => (Math.floor(lat / CC) - 5800) + '.' + (Math.floor(lon / CC) - 6800);
const covSet = ref => covSets[ref] || (covSets[ref] = new Set(db.cov[ref] || []));

export function roadCells(road) {
  if (road.cells) return road.cells;
  const s = new Set(), p = road.pts;
  for (let k = 0; k < p.length - 2; k += 2) {
    const n = Math.max(1, Math.ceil(hav(p[k], p[k + 1], p[k + 2], p[k + 3]) / 120));
    for (let q = 0; q <= n; q++) s.add(cellKey(p[k] + (p[k + 2] - p[k]) * q / n, p[k + 1] + (p[k + 3] - p[k + 1]) * q / n));
  }
  return road.cells = [...s];
}

function refTotal(ref) {
  if (totals[ref]) return totals[ref];
  const s = new Set();
  for (const i of W.byRef[ref] || []) for (const c of roadCells(W.roads[i])) s.add(c);
  return totals[ref] = s;
}

/** mark the stretch of road under the car as driven; true when it is a new stretch */
export function addCoverage(road, lat, lon) {
  if (!road.ref) return false;
  const s = covSet(road.ref), k = cellKey(lat, lon);
  if (s.has(k)) return false;
  s.add(k);
  (db.cov[road.ref] || (db.cov[road.ref] = [])).push(k);
  save();
  return true;
}

export function refCoverage(ref) {
  const tot = refTotal(ref), s = covSet(ref);
  let have = 0;
  for (const k of s) if (tot.has(k)) have++;
  return { have, total: tot.size, pct: tot.size ? Math.min(100, Math.round(have / tot.size * 100)) : 0 };
}

export function isPainted(road) {
  if (!road.ref) return !!db.col[road.id];
  if (!db.cov[road.ref] || !db.cov[road.ref].length) return false;
  const s = covSet(road.ref), cs = roadCells(road);
  let n = 0;
  for (const c of cs) if (s.has(c)) n++;
  return n * 2 >= cs.length;
}

export function forgetCoverage() { for (const k in covSets) delete covSets[k]; }

// ------------------------------------------------------------------ features
export function featNear(lat, lon, R, types) {
  const dLat = R / 110540, dLon = R / (111320 * Math.cos(lat * Math.PI / 180));
  const x0 = Math.floor((lon - dLon) / FC), x1 = Math.floor((lon + dLon) / FC);
  const y0 = Math.floor((lat - dLat) / FC), y1 = Math.floor((lat + dLat) / FC);
  const out = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const arr = fgrid.get(gk(x, y));
    if (!arr) continue;
    for (const f of arr) {
      if (types && !types.includes(f.t)) continue;
      const d = hav(lat, lon, f.a, f.o);
      if (d <= R) out.push({ f, d });
    }
  }
  return out;
}

export function featsInBox(a0, o0, a1, o1) {
  const out = [];
  for (let x = Math.floor(o0 / FC); x <= Math.floor(o1 / FC); x++) for (let y = Math.floor(a0 / FC); y <= Math.floor(a1 / FC); y++) {
    const arr = fgrid.get(gk(x, y));
    if (arr) for (const f of arr) if (f.a >= a0 && f.a <= a1 && f.o >= o0 && f.o <= o1) out.push(f);
  }
  return out;
}

export function nearestPlace(lat, lon, maxR = 9000, minM = 0, types = 'cv') {
  let best = null;
  for (const x of featNear(lat, lon, maxR, types)) if (x.f.m >= minM && (!best || x.d < best.d)) best = x;
  return best;
}

/** how close you must pass for the thing to count as "we were there / we saw it" */
export function passRadius(f) {
  switch (f.t) {
    case 'i': return 380;
    case 'j': return 260;
    case 't': return Math.max(260, (f.l || 0) / 2 + 140);
    case 'w': return 130;
    case 'c': return f.m >= 95 ? 5000 : f.m >= 84 ? 3500 : 2500;
    case 'v': return 1400;
    case 'n': return 450;
    // how far away a child can really see it from the car window
    default: return ({ peak: 3500, power: 2500, airport: 3000, stadium: 900, tower: 350, lighthouse: 2000, castle: 2000,
      zoo: 800, fun: 1200, beach: 600, lake: 1500, nature: 1500, monastery: 900, museum: 350, memorial: 250, bridge: 400,
      spring: 400, cave: 500, view: 500, ruin: 600 })[f.k] || 500;
  }
}

// ------------------------------------------------------------------ areas (cities / regional councils)
export function areaAt(lat, lon) {
  let city = null, region = null;
  for (const a of W.areas) {
    const b = a.b;
    if (lat < b[0] || lat > b[2] || lon < b[1] || lon > b[3]) continue;
    if ((a.k === 'c' && city) || (a.k === 'r' && region)) continue;
    if (!a.rings) a.rings = a.g.map(decodePoly);
    if (a.rings.some(r => pointInRing(lat, lon, r))) { if (a.k === 'c') city = a; else region = a; }
  }
  return { city, region };
}

export const regionName = a => a.n.replace(/^מועצה אזורית\s+/, '');

// ------------------------------------------------------------------ what will we pass on this route?
export function alongRoute(pts) {
  const n = pts.length / 2, cum = new Float64Array(n);
  for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + hav(pts[2 * i - 2], pts[2 * i - 1], pts[2 * i], pts[2 * i + 1]);
  const best = new Map();
  const visit = (lat, lon, s, brg) => {
    for (const { f, d } of featNear(lat, lon, 4200)) {
      const b = best.get(f.i);
      if (!b || d < b.d) {
        const rel = angDiff(bearing(lat, lon, f.a, f.o), brg);
        best.set(f.i, { f, d, s, side: d < 150 ? 'here' : rel > 0 ? 'right' : 'left' });
      }
    }
  };
  let brg = 0;
  for (let i = 0; i < n - 1; i++) {
    const la = pts[2 * i], lo = pts[2 * i + 1], lb = pts[2 * i + 2], lob = pts[2 * i + 3], seg = cum[i + 1] - cum[i];
    if (seg > 1) brg = bearing(la, lo, lb, lob);
    const steps = Math.max(1, Math.ceil(seg / 90));
    for (let k = 0; k < steps; k++) visit(la + (lb - la) * k / steps, lo + (lob - lo) * k / steps, cum[i] + seg * k / steps, brg);
  }
  visit(pts[2 * n - 2], pts[2 * n - 1], cum[n - 1], brg);
  const feats = [];
  for (const v of best.values()) {
    const R = v.f.t === 'i' ? 300 : v.f.t === 'j' ? 200 : passRadius(v.f);
    if (v.d <= R) feats.push(v);
  }
  feats.sort((a, b) => a.s - b.s);
  return { cum, total: cum[n - 1], feats };
}
