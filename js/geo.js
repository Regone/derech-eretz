// Geometry helpers. Angles in degrees, distances in metres, coordinates as (lat, lon).
export const rad = d => d * Math.PI / 180;
export const deg = r => r * 180 / Math.PI;

export function hav(a, b, c, d) {
  const x = Math.sin(rad(c - a) / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(rad(d - b) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(x));
}

export function bearing(a, b, c, d) {
  const y = Math.sin(rad(d - b)) * Math.cos(rad(c));
  const x = Math.cos(rad(a)) * Math.sin(rad(c)) - Math.sin(rad(a)) * Math.cos(rad(c)) * Math.cos(rad(d - b));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

/** signed difference a-b in (-180, 180]; positive = a is clockwise (to the right) of b */
export function angDiff(a, b) {
  let d = ((a - b) % 360 + 540) % 360 - 180;
  return d === -180 ? 180 : d;
}

export const DIRS8 = ['צפון', 'צפון־מזרח', 'מזרח', 'דרום־מזרח', 'דרום', 'דרום־מערב', 'מערב', 'צפון־מערב'];
export const DIRS8_TO = ['צפונה', 'לצפון־מזרח', 'מזרחה', 'לדרום־מזרח', 'דרומה', 'לדרום־מערב', 'מערבה', 'לצפון־מערב'];
export const dirIdx = b => Math.round((((b % 360) + 360) % 360) / 45) % 8;
export const dirName = b => DIRS8[dirIdx(b)];
export const dirTo = b => DIRS8_TO[dirIdx(b)];

export function fmtDist(m) {
  if (m < 950) return `${Math.max(50, Math.round(m / 50) * 50)} מטר`;
  if (m < 9500) return `${(m / 1000).toFixed(1).replace('.0', '')} ק״מ`;
  return `${Math.round(m / 1000)} ק״מ`;
}

export function fmtNum(n) {
  return Math.round(n).toLocaleString('he-IL');
}

/** Google polyline (precision 5) -> Float64Array [lat, lon, lat, lon, ...] */
export function decodePoly(s) {
  const out = [];
  let i = 0, lat = 0, lon = 0;
  while (i < s.length) {
    for (let k = 0; k < 2; k++) {
      let r = 0, sh = 0, b;
      do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32);
      const d = (r & 1) ? ~(r >> 1) : (r >> 1);
      if (k === 0) lat += d; else lon += d;
    }
    out.push(lat / 1e5, lon / 1e5);
  }
  return Float64Array.from(out);
}

export function encodePoly(pts) { // pts = [[lat, lon], ...]
  let out = '', pl = 0, po = 0;
  for (const [la, lo] of pts) {
    const a = Math.round(la * 1e5), o = Math.round(lo * 1e5);
    for (let v of [a - pl, o - po]) {
      v = v < 0 ? ~(v << 1) : (v << 1);
      while (v >= 32) { out += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; }
      out += String.fromCharCode(v + 63);
    }
    pl = a; po = o;
  }
  return out;
}

/** distance from point to segment a-b in metres (+ position t along it) */
export function ptSeg(lat, lon, aLat, aLon, bLat, bLon) {
  const kx = 111320 * Math.cos(rad(lat)), ky = 110540;
  const ax = (aLon - lon) * kx, ay = (aLat - lat) * ky, bx = (bLon - lon) * kx, by = (bLat - lat) * ky;
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = l2 ? -(ax * dx + ay * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return { d: Math.hypot(ax + t * dx, ay + t * dy), t };
}

export function pointInRing(lat, lon, r) { // r = Float64Array [lat, lon, ...]
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const yi = r[i], xi = r[i + 1], yj = r[j], xj = r[j + 1];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const pick = arr => arr[Math.floor(Math.random() * arr.length)];
export function shuffle(a) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
