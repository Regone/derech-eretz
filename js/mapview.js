// The map. A hand-drawn "kid map" of Israel rendered from our own data, so it works with no internet.
// Road colours match the real road-sign colours (blue freeway, red national, green regional).
// Optionally, real OpenStreetMap street tiles appear on top when zoomed in close (needs a connection).
import { hav, ptSeg } from './geo.js';
import { W, roadsInBox, featsInBox, featNear, isPainted } from './world.js';
import { db } from './store.js';
import { iconOf } from './content.js';

const L = window.L;
const LAND = '#f7f1dd', SEA = '#a8d8f4', SEA_EDGE = '#6fb6e0', CITY = '#eadcb9', FONT = 'Rubik, Arial, sans-serif';
export const ROADCOL = { blue: '#2f6fde', red: '#e5483b', green: '#2f9e5b', black: '#5d6877', street: '#ffffff' };
const roadColor = r => !r.ref ? 'street' : r.c === 0 ? 'blue' : r.ref.length <= 2 ? 'red' : r.ref.length === 3 ? 'green' : 'black';

// rough outlines: Sea of Galilee, Dead Sea (north basin), Dead Sea evaporation ponds
const LAKES = [
  [[32.886, 35.575], [32.870, 35.615], [32.845, 35.640], [32.810, 35.650], [32.770, 35.645], [32.735, 35.630], [32.708, 35.605], [32.705, 35.580], [32.725, 35.560], [32.760, 35.545], [32.790, 35.535], [32.820, 35.525], [32.850, 35.530], [32.875, 35.550]],
  [[31.765, 35.50], [31.74, 35.47], [31.71, 35.455], [31.65, 35.435], [31.57, 35.415], [31.50, 35.395], [31.45, 35.39], [31.38, 35.385], [31.32, 35.395], [31.27, 35.40], [31.25, 35.43], [31.27, 35.47], [31.33, 35.50], [31.38, 35.54], [31.45, 35.56], [31.55, 35.575], [31.65, 35.585], [31.72, 35.585], [31.765, 35.555]],
  [[31.24, 35.37], [31.15, 35.355], [31.05, 35.355], [30.97, 35.37], [30.95, 35.41], [31.02, 35.45], [31.12, 35.46], [31.22, 35.44]],
];
const WATER = [[32.80, 35.59, 'הכנרת', 9], [31.52, 35.485, 'ים המלח', 8], [32.25, 34.3, 'הים התיכון', 7], [29.42, 34.92, 'מפרץ אילת', 9]];
const LANDS = [[33.72, 35.75, 'לבנון'], [33.05, 36.3, 'סוריה'], [31.3, 36.15, 'ירדן'], [30.3, 34.0, 'מצרים']];

let seaRings = null, shieldPts = null, mctx = null;
const labelCache = new Map(), streetCache = new Map();
const pairs = f => { const a = []; for (let i = 0; i < f.length; i += 2) a.push([f[i], f[i + 1]]); return a; };

function prepare() {
  if (seaRings) return;
  seaRings = [];
  for (const c of W.coast) {
    const p = pairs(c);
    if (p.length < 2) continue;
    const a = p[0], b = p[p.length - 1];
    if (Math.max(a[0], b[0]) > 31) {                       // the Mediterranean: close the ring far out at sea
      if (a[0] > b[0]) p.reverse();                         // run south -> north
      seaRings.push([...p, [33.27, 35.19], [33.56, 35.36], [33.9, 35.47], [34.6, 35.7], [34.6, 31.5], [30.9, 31.5], [31.05, 33.2], [31.12, 33.8]]);
    } else {                                                // the gulf of Eilat
      if (a[1] > b[1]) p.reverse();                         // run west -> east
      const w = p[0], e = p[p.length - 1];
      seaRings.push([...p, [29.1, e[1] - 0.03], [29.1, w[1] - 0.17]]);
    }
  }
  // candidate spots for road-number badges, at four densities
  shieldPts = [40000, 15000, 6000, 2500].map((dist, lv) => {
    const kept = [], by = {};
    for (const r of W.roads) {
      if (!r.ref || (lv === 0 && (r.c > 2 || r.ref.length > 2)) || (lv === 1 && r.c > 2) || (lv === 2 && r.c > 3)) continue;
      const k = ((r.pts.length / 2) >> 1) * 2, k0 = Math.max(0, k - 2);
      const a = (r.pts[k] + r.pts[k0]) / 2, o = (r.pts[k + 1] + r.pts[k0 + 1]) / 2;
      const arr = by[r.ref] || (by[r.ref] = []);
      if (arr.every(p => hav(p[0], p[1], a, o) >= dist)) { arr.push([a, o]); kept.push({ a, o, ref: r.ref, color: roadColor(r) }); }
    }
    return kept;
  });
}

const textW = (t, size, weight) => {
  mctx = mctx || document.createElement('canvas').getContext('2d');
  mctx.font = `${weight} ${size}px ${FONT}`;
  return mctx.measureText(t).width;
};
const minM = z => z <= 7 ? 95 : z === 8 ? 88 : z === 9 ? 76 : z === 10 ? 68 : 30;
const proj = z => {
  const n = 256 * 2 ** z;
  return [lon => (lon + 180) / 360 * n, lat => { const s = Math.sin(lat * Math.PI / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n; }];
};

/** Decide once per zoom level which names fit on the map without covering each other (important things win). */
function labelsFor(z) {
  let tiles = labelCache.get(z);
  if (tiles) return tiles;
  const [PX, PY] = proj(z), c = [], mm = minM(z);
  for (const f of W.feat) {
    if (f.t === 'c' || f.t === 'v' || (f.t === 'n' && z >= 14)) {
      if (f.m < mm && f.t !== 'n') continue;
      const x = PX(f.o), y = PY(f.a), big = f.t === 'c', size = f.m >= 95 ? 16 : f.m >= 84 ? 14 : big ? 12.5 : 11, weight = big ? 800 : 600, w = textW(f.n, size, weight);
      c.push({ k: 0, f, x, y, size, weight, pr: f.m + (big ? 6 : 0) + (f.p ? Math.min(5, f.p / 200000) : 0), box: [x - w / 2 - 3, y - size * 1.55, x + w / 2 + 3, y + 5] });
    } else if ((f.t === 'i' || f.t === 'j') && f.n && (z >= 14 || (z === 13 && f.m >= 80))) {
      const x = PX(f.o), y = PY(f.a), w = textW(f.n, 11, 600);
      c.push({ k: 1, f, x, y, size: 11, weight: 600, pr: f.m - 28, box: [x - w / 2 - 3, y + 7, x + w / 2 + 3, y + 23] });
    } else if (f.t === 'p' && z >= 14) {
      const x = PX(f.o), y = PY(f.a), w = textW(f.n, 11, 600);
      c.push({ k: 1, f, x, y, size: 11, weight: 600, pr: f.m - 34, box: [x - w / 2 - 3, y + 10, x + w / 2 + 3, y + 26], dy: 3 });
    }
  }
  const lv = z <= 8 ? 0 : z <= 10 ? 1 : z <= 12 ? 2 : 3, fs = z <= 8 ? 10 : z <= 12 ? 11 : 13;
  for (const s of shieldPts[lv]) {
    const x = PX(s.o), y = PY(s.a), w = fs * 0.62 * s.ref.length + 9, h = fs + 5;
    c.push({ k: 3, s, x, y, fs, w, h, pr: s.ref.length <= 2 ? 89 : 72, box: [x - w / 2 - 2, y - h / 2 - 2, x + w / 2 + 2, y + h / 2 + 2] });
  }
  c.sort((a, b) => b.pr - a.pr);
  const G = 96, hash = new Map();
  tiles = new Map();
  for (const l of c) {
    const b = l.box, gx0 = Math.floor(b[0] / G), gx1 = Math.floor(b[2] / G), gy0 = Math.floor(b[1] / G), gy1 = Math.floor(b[3] / G);
    let hit = false;
    for (let gx = gx0; gx <= gx1 && !hit; gx++) for (let gy = gy0; gy <= gy1 && !hit; gy++) {
      const arr = hash.get(gx * 1e6 + gy);
      if (arr) for (const o of arr) if (b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]) { hit = true; break; }
    }
    if (hit) continue;
    for (let gx = gx0; gx <= gx1; gx++) for (let gy = gy0; gy <= gy1; gy++) {
      const key = gx * 1e6 + gy;
      let arr = hash.get(key);
      if (!arr) hash.set(key, arr = []);
      arr.push(b);
    }
    for (let tx = Math.floor((b[0] - 8) / 256); tx <= Math.floor((b[2] + 8) / 256); tx++) for (let ty = Math.floor((b[1] - 26) / 256); ty <= Math.floor((b[3] + 10) / 256); ty++) {
      const key = tx + '/' + ty;
      let arr = tiles.get(key);
      if (!arr) tiles.set(key, arr = []);
      arr.push(l);
    }
  }
  labelCache.set(z, tiles);
  return tiles;
}

/** street names, written along the street (close zooms only) */
function streetsFor(z) {
  let tiles = streetCache.get(z);
  if (tiles) return tiles;
  tiles = new Map();
  const [PX, PY] = proj(z), seen = new Map();
  for (const r of W.roads) {
    const name = r.name;
    if (!name || (r.ref && r.c <= 1) || /^כביש \d+$/.test(name)) continue;
    const p = r.pts, m = p.length / 2, xs = new Float64Array(m), ys = new Float64Array(m), cum = new Float64Array(m);
    for (let i = 0; i < m; i++) {
      xs[i] = PX(p[2 * i + 1]); ys[i] = PY(p[2 * i]);
      if (i) cum[i] = cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]);
    }
    const len = cum[m - 1], w = name.length * 6.6 + 12;
    if (len < w + 24) continue;
    const count = Math.max(1, Math.floor(len / 560));
    for (let k = 0; k < count; k++) {
      const s = len * (k + 0.5) / count;
      let i = 1;
      while (i < m - 1 && cum[i] < s) i++;
      const t = (s - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1), x = xs[i - 1] + (xs[i] - xs[i - 1]) * t, y = ys[i - 1] + (ys[i] - ys[i - 1]) * t;
      let ang = Math.atan2(ys[i] - ys[i - 1], xs[i] - xs[i - 1]);
      if (ang > Math.PI / 2) ang -= Math.PI; else if (ang < -Math.PI / 2) ang += Math.PI;
      const arr = seen.get(name) || [];
      if (arr.some(q => Math.hypot(q[0] - x, q[1] - y) < 430)) continue;
      arr.push([x, y]);
      seen.set(name, arr);
      const lab = { x, y, ang, name }, h = w / 2 + 4;
      for (let tx = Math.floor((x - h) / 256); tx <= Math.floor((x + h) / 256); tx++) for (let ty = Math.floor((y - h) / 256); ty <= Math.floor((y + h) / 256); ty++) {
        const key = tx + '/' + ty;
        let a2 = tiles.get(key);
        if (!a2) tiles.set(key, a2 = []);
        a2.push(lab);
      }
    }
  }
  streetCache.set(z, tiles);
  return tiles;
}

function halo(ctx, text, x, y, size, color, weight) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.lineWidth = 3.4; ctx.strokeStyle = 'rgba(255,253,245,.94)'; ctx.lineJoin = 'round';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function decode(s) {   // same polyline decoder as geo.js
  const out = [];
  let i = 0, lat = 0, lon = 0;
  while (i < s.length) for (let k = 0; k < 2; k++) {
    let r = 0, sh = 0, b;
    do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32);
    const d = (r & 1) ? ~(r >> 1) : (r >> 1);
    if (k === 0) lat += d; else { lon += d; out.push(lat / 1e5, lon / 1e5); }
  }
  return Float64Array.from(out);
}

function drawTile(ctx, coords, S) {
  const z = coords.z, n = 2 ** z, ox = coords.x * 256, oy = coords.y * 256, [PX, PY] = proj(z);
  const X = lon => PX(lon) - ox, Y = lat => PY(lat) - oy;
  const y2lat = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI;
  const lonW = coords.x / n * 360 - 180, lonE = (coords.x + 1) / n * 360 - 180, latN = y2lat(coords.y), latS = y2lat(coords.y + 1);
  const dLon = lonE - lonW, dLat = latN - latS;
  const ring = pts => { ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(X(p[1]), Y(p[0])) : ctx.moveTo(X(p[1]), Y(p[0])))); ctx.closePath(); };

  ctx.fillStyle = LAND;
  ctx.fillRect(0, 0, S, S);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.direction = 'rtl';

  if (z >= 9) {                                             // towns and cities as soft patches
    ctx.fillStyle = CITY;
    for (const a of W.areas) {
      if (a.k !== 'c' || a.b[2] < latS || a.b[0] > latN || a.b[3] < lonW || a.b[1] > lonE) continue;
      if (!a.rings) a.rings = a.g.map(decode);
      for (const r of a.rings) {
        ctx.beginPath();
        for (let i = 0; i < r.length; i += 2) (i ? ctx.lineTo(X(r[i + 1]), Y(r[i])) : ctx.moveTo(X(r[i + 1]), Y(r[i])));
        ctx.closePath(); ctx.fill();
      }
    }
  }
  ctx.fillStyle = SEA; ctx.strokeStyle = SEA_EDGE; ctx.lineWidth = 1.5; ctx.lineJoin = 'round';
  for (const r of seaRings) { ring(r); ctx.fill(); ctx.stroke(); }
  for (const r of LAKES) { ring(r); ctx.fill(); ctx.stroke(); }

  // ---- roads: casing first, colour on top, small roads under big ones
  const maxC = z <= 8 ? 1 : z <= 10 ? 2 : z <= 12 ? 3 : 4;
  const sc = z <= 8 ? 0.5 : z <= 10 ? 0.7 : z <= 12 ? 1 : z <= 14 ? 1.6 : 2.4;
  const mLat = dLat * 0.07, mLon = dLon * 0.07;
  const groups = new Map();
  for (const r of roadsInBox(latS - mLat, lonW - mLon, latN + mLat, lonE + mLon, maxC)) {
    if (r.a1 < latS - mLat || r.a0 > latN + mLat || r.o1 < lonW - mLon || r.o0 > lonE + mLon) continue;
    const key = r.c + roadColor(r) + (r.tun ? 't' : '');
    let g = groups.get(key);
    if (!g) groups.set(key, g = { c: r.c, col: roadColor(r), tun: r.tun, list: [] });
    g.list.push(r);
  }
  const order = [...groups.values()].sort((a, b) => b.c - a.c);
  const path = g => { ctx.beginPath(); for (const r of g.list) { const p = r.pts; ctx.moveTo(X(p[1]), Y(p[0])); for (let i = 2; i < p.length; i += 2) ctx.lineTo(X(p[i + 1]), Y(p[i])); } };
  const WID = [5.6, 4.8, 4.2, 3.2, 2.4];
  ctx.lineCap = 'round';
  for (const pass of [0, 1]) for (const g of order) {
    const w = WID[g.c] * sc;
    path(g);
    ctx.setLineDash(g.tun && pass ? [6, 6] : []);
    if (pass === 0) { ctx.strokeStyle = g.col === 'street' ? '#cdbf9c' : 'rgba(27,42,73,.55)'; ctx.lineWidth = w + (z >= 11 ? 2.4 : 1.4); }
    else { ctx.strokeStyle = ROADCOL[g.col]; ctx.lineWidth = w; }
    ctx.stroke();
  }
  ctx.setLineDash([]);

  const key = coords.x + '/' + coords.y;
  if (z >= 14) {
    for (const s of streetsFor(z).get(key) || []) {
      ctx.save();
      ctx.translate(s.x - ox, s.y - oy);
      ctx.rotate(s.ang);
      halo(ctx, s.name, 0, 0, 11.5, '#55607a', 600);
      ctx.restore();
    }
  }

  // ---- junction dots and landmark icons (always), then the names that won a place
  if (z >= 12) {
    const pad = 12 / S;
    const feats = featsInBox(latS - dLat * pad, lonW - dLon * pad, latN + dLat * pad, lonE + dLon * pad);
    for (const f of feats) {
      if (f.t !== 'i' && f.t !== 'j') continue;
      if (z === 12 && f.m < 58) continue;
      ctx.beginPath(); ctx.arc(X(f.o), Y(f.a), z >= 14 ? 6 : 4.5, 0, 7);
      ctx.fillStyle = db.col[f.id] ? '#ffc400' : '#fff'; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = '#1b2a49'; ctx.stroke();
    }
    ctx.font = `${z >= 14 ? 20 : 16}px sans-serif`;
    ctx.fillStyle = '#000';
    const minP = z <= 12 ? 74 : z === 13 ? 66 : z === 14 ? 58 : 0, gap = z >= 15 ? 20 : 26, put = [];
    for (const f of feats.filter(f => f.t === 't' || (f.t === 'p' && f.m >= minP)).sort((a, b) => (b.m - a.m) || (a.i - b.i))) {
      const x = X(f.o), y = Y(f.a);
      if (put.some(q => Math.abs(q[0] - x) < gap && Math.abs(q[1] - y) < gap)) continue;   // no piles of icons
      put.push([x, y]);
      ctx.fillText(iconOf(f), x, y);
    }
  }
  for (const l of labelsFor(z).get(key) || []) {
    const x = l.x - ox, y = l.y - oy;
    if (l.k === 3) {
      ctx.font = `800 ${l.fs}px ${FONT}`;
      ctx.fillStyle = ROADCOL[l.s.color]; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6;
      rr(ctx, x - l.w / 2, y - l.h / 2, l.w, l.h, 4); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.fillText(l.s.ref, x, y + 0.5);
    } else if (l.k === 1) {
      halo(ctx, l.f.n, x, y + 15 + (l.dy || 0), l.size, '#1b2a49', l.weight);
    } else {
      const big = l.f.t === 'c';
      ctx.beginPath(); ctx.arc(x, y, big ? 4 : 3, 0, 7);
      ctx.fillStyle = db.col[l.f.id] ? '#ffc400' : big ? '#1b2a49' : '#7a6f55'; ctx.fill();
      if (big || db.col[l.f.id]) { ctx.lineWidth = 1.5; ctx.strokeStyle = big ? '#fff' : '#1b2a49'; ctx.stroke(); }
      halo(ctx, l.f.n, x, y - l.size * 0.95, l.size, big ? '#1b2a49' : '#5a513c', l.weight);
    }
  }
  for (const [a, o, name, minZ] of WATER) {
    if (z < minZ || a < latS - dLat || a > latN + dLat || o < lonW - dLon || o > lonE + dLon) continue;
    ctx.font = `italic 700 ${z <= 8 ? 12 : 15}px ${FONT}`;
    ctx.fillStyle = '#3c7fb0';
    ctx.fillText(name, X(o), Y(a));
  }
  if (z <= 10) for (const [a, o, name] of LANDS) {
    if (a < latS - dLat || a > latN + dLat || o < lonW - dLon || o > lonE + dLon) continue;
    ctx.font = `700 ${z <= 8 ? 13 : 17}px ${FONT}`;
    ctx.fillStyle = 'rgba(122,111,85,.55)';
    ctx.fillText(name, X(o), Y(a));
  }
}

const KidLayer = L.GridLayer.extend({
  createTile(coords) {
    const S = this.getTileSize().x, dpr = Math.min(2, window.devicePixelRatio || 1), c = document.createElement('canvas');
    c.width = c.height = S * dpr;
    c.style.width = c.style.height = S + 'px';
    const ctx = c.getContext('2d');
    ctx.scale(dpr, dpr);
    try { drawTile(ctx, coords, S); } catch (e) { console.error('tile', coords, e); }
    return c;
  },
});

export const ZOOMS = [{ k: 'auto', l: 'אוטומטי' }, { k: 'country', l: 'כל הארץ', z: 8 }, { k: 'region', l: 'האזור', z: 11 }, { k: 'close', l: 'קרוב', z: 15 }];

export function createMap(el, { onTap = null, onTapRoad = null, tiles = false } = {}) {
  prepare();
  const map = L.map(el, { zoomControl: false, attributionControl: false, minZoom: 7, maxZoom: 17, maxBounds: [[28.4, 32.6], [34.3, 37.2]], maxBoundsViscosity: 0.8, zoomSnap: 1 });
  map.setView([31.6, 34.95], 8);
  L.control.attribution({ prefix: false, position: 'bottomleft' }).addAttribution('© OpenStreetMap').addTo(map);
  const kid = new KidLayer({ maxZoom: 17, updateWhenZooming: false, keepBuffer: 1 }).addTo(map);
  let tileL = null;
  const setTiles = on => {
    if (on && !tileL) tileL = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { minZoom: 15, maxZoom: 17, className: 'osm-tiles' }).addTo(map);
    else if (!on && tileL) { map.removeLayer(tileL); tileL = null; }
  };
  setTiles(tiles);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { labelCache.clear(); kid.redraw(); });

  map.createPane('paint').style.zIndex = 350;
  const canvas = L.canvas({ pane: 'paint', padding: 0.4 });
  const wOf = () => { const z = map.getZoom(); return z <= 9 ? 3 : z <= 12 ? 5 : z <= 14 ? 8 : 11; };
  const paint = L.polyline([], { pane: 'paint', renderer: canvas, color: '#ffc400', weight: wOf(), opacity: 0.9, lineCap: 'round', interactive: false }).addTo(map);
  const routeL = L.polyline([], { pane: 'paint', renderer: canvas, color: '#ff5d8f', weight: 5, opacity: 0.85, dashArray: '2 10', lineCap: 'round', interactive: false }).addTo(map);
  const trail = L.polyline([], { pane: 'paint', renderer: canvas, color: '#ff9f1c', weight: 4, opacity: 0.9, interactive: false }).addTo(map);
  map.on('zoomend', () => paint.setStyle({ weight: wOf() }));

  const painted = new Map();
  let paintTimer = null;
  const flush = () => { paintTimer = null; paint.setLatLngs([...painted.values()]); };
  const toLL = r => pairs(r.pts);

  let car = null, carAt = null, target = null, home = null, flag = null, following = true, mode = 0, autoZ = 13, autoAt = 0, peekZ = null, peekT = null;
  const off = { x: 0, y: 0 };
  const extra = L.layerGroup().addTo(map);
  const zoomNow = () => (peekZ != null ? peekZ : mode === 0 ? autoZ : ZOOMS[mode].z);
  const centreFor = (lat, lon, z) => { const s = map.getSize(); return map.unproject(map.project([lat, lon], z).subtract([off.x * s.x, off.y * s.y]), z); };
  const recentre = hard => {
    if (!carAt || !following) return;
    const z = zoomNow(), c = centreFor(carAt[0], carAt[1], z);
    if (map.getZoom() !== z || hard) map.setView(c, z, { animate: true });
    else map.panTo(c, { animate: true, duration: 0.3, easeLinearity: 1, noMoveStart: true });
  };
  map.on('dragstart', () => { if (following) { following = false; if (api.onFollow) api.onFollow(false); } });

  map.on('click', ev => {
    const { lat, lng } = ev.latlng, z = map.getZoom();
    const mpp = 156543 * Math.cos(lat * Math.PI / 180) / 2 ** z, mm = minM(z);
    const hit = featNear(lat, lng, mpp * 30).filter(({ f }) => (f.t === 'c' || f.t === 'v' ? f.m >= mm : f.t === 'n' ? z >= 14 : f.t === 'w' ? false : z >= 12))
      .sort((a, b) => a.d - b.d)[0];
    if (hit) { if (onTap) onTap(hit.f); return; }
    if (!onTapRoad) return;
    const R = mpp * 16, dLat = R / 110540, dLon = R / (111320 * Math.cos(lat * Math.PI / 180));
    let best = null;
    for (const r of roadsInBox(lat - dLat, lng - dLon, lat + dLat, lng + dLon, z <= 8 ? 1 : z <= 10 ? 2 : 3)) {
      if (!r.ref) continue;
      const p = r.pts;
      for (let k = 0; k < p.length - 2; k += 2) { const s = ptSeg(lat, lng, p[k], p[k + 1], p[k + 2], p[k + 3]); if (s.d <= R && (!best || s.d < best.d)) best = { d: s.d, ref: r.ref }; }
    }
    if (best) onTapRoad(best.ref);
  });

  const api = {
    map, onFollow: null, setTiles,
    setOffset(fx, fy) { off.x = fx; off.y = fy; },
    setCar(lat, lon, heading, avatar) {
      carAt = [lat, lon];
      if (!car) {
        car = L.marker(carAt, { zIndexOffset: 1000, interactive: false, icon: L.divIcon({ className: '', iconSize: [54, 54], iconAnchor: [27, 27], html: '<div class="car"><i class="car-dir"></i><span></span></div>' }) }).addTo(map);
      } else car.setLatLng(carAt);
      const e = car.getElement();
      if (e) {
        const dir = e.querySelector('.car-dir'), sp = e.querySelector('span');
        if (sp.textContent !== avatar) sp.textContent = avatar || '🚗';
        dir.style.display = heading == null ? 'none' : 'block';
        if (heading != null) { dir.style.transform = `rotate(${heading}deg)`; sp.style.transform = heading > 0 && heading < 180 ? 'scaleX(-1)' : ''; }
      }
      recentre(false);
    },
    autoZoom(speed) {                                        // faster -> see further ahead
      const want = speed > 22 ? 12 : speed > 12 ? 13 : speed > 5 ? 14 : 15;
      if (want !== autoZ && Date.now() - autoAt > 9000) { autoZ = want; autoAt = Date.now(); }
    },
    /** zoom out (or in) for a moment, e.g. to show where in the country we are, then come back */
    peek(z, ms) {
      peekZ = z;
      clearTimeout(peekT);
      peekT = setTimeout(() => { peekZ = null; recentre(true); }, ms);
      following = true;
      if (api.onFollow) api.onFollow(true);
      recentre(true);
    },
    follow(v = true) { following = v; if (v) recentre(true); if (api.onFollow) api.onFollow(v); },
    isFollowing: () => following,
    nextZoom() { mode = (mode + 1) % ZOOMS.length; api.follow(true); return ZOOMS[mode]; },
    setRoute(pts) {
      const ll = pairs(pts || []);
      routeL.setLatLngs(ll);
      if (flag) { map.removeLayer(flag); flag = null; }
      if (ll.length) flag = L.marker(ll[ll.length - 1], { interactive: false, icon: L.divIcon({ className: '', iconSize: [40, 40], iconAnchor: [8, 36], html: '<div class="flag">🏁</div>' }) }).addTo(map);
    },
    setTrail(ll) { trail.setLatLngs(ll); },
    setTarget(f) {
      if (target) { map.removeLayer(target); target = null; }
      if (f) target = L.marker([f.a, f.o], { interactive: false, icon: L.divIcon({ className: '', iconSize: [60, 60], iconAnchor: [30, 30], html: '<div class="target"><i></i><i></i></div>' }) }).addTo(map);
    },
    setHome(h) {
      if (home) { map.removeLayer(home); home = null; }
      if (h) home = L.marker([h.lat, h.lon], { interactive: false, icon: L.divIcon({ className: '', iconSize: [36, 36], iconAnchor: [18, 30], html: '<div class="flag">🏠</div>' }) }).addTo(map);
    },
    paintRoad(road) { if (!painted.has(road.i) && isPainted(road)) { painted.set(road.i, toLL(road)); if (!paintTimer) paintTimer = setTimeout(flush, 1200); } },
    refreshPaint() {
      painted.clear();
      for (const ref of Object.keys(db.cov)) for (const i of W.byRef[ref] || []) if (isPainted(W.roads[i])) painted.set(i, toLL(W.roads[i]));
      const streets = new Set(Object.keys(db.col).filter(k => k.startsWith('s:')));
      if (streets.size) for (const r of W.roads) if (!r.ref && streets.has(r.id)) painted.set(r.i, toLL(r));
      flush();
    },
    redraw() { kid.redraw(); },
    clearExtra() { extra.clearLayers(); },
    addPath(ll, color = '#ff5d8f') { return L.polyline(ll, { pane: 'paint', renderer: canvas, color, weight: 5, opacity: 0.9, interactive: false }).addTo(extra); },
    addSticker(lat, lon, emoji, title) {
      const tip = document.createElement('span'), pin = document.createElement('div');
      tip.textContent = title || '';
      pin.className = 'sticker-pin';
      pin.textContent = emoji || '⭐';
      return L.marker([lat, lon], { interactive: false, icon: L.divIcon({ className: '', iconSize: [30, 30], iconAnchor: [15, 15], html: pin }) }).addTo(extra).bindTooltip(tip, { direction: 'top', offset: [0, -12] });
    },
    fit(ll) { map.fitBounds(ll, { padding: [40, 40], maxZoom: 14 }); },
    resize() { map.invalidateSize(); },
  };
  return api;
}
