// Challenges made on the spot from where the car really is – so every answer is true,
// and every question teaches where things are relative to the child.
import { hav, bearing, angDiff, dirIdx, dirName, dirTo, fmtDist, pick, shuffle } from './geo.js';
import { W, featNear } from './world.js';
import { db } from './store.js';
import { G, shieldOf, fmtPop } from './content.js';

let majors = null;
const bigCities = () => majors || (majors = W.feat.filter(f => f.t === 'c' && f.m >= 84 && !f.u));
let last = [];

const CARD4 = ['צפון', 'מזרח', 'דרום', 'מערב'];

function dirQ(T) {
  if (T.heading == null || T.speed < 3) return null;
  const off = ((T.heading % 90) + 90) % 90;
  if (off > 28 && off < 62) return null;                       // diagonal: no clear answer
  const ans = CARD4[Math.round(T.heading / 90) % 4];
  return { type: 'dir', emoji: '🧭', q: 'לאיזה כיוון אנחנו נוסעים עכשיו?', o: CARD4, a: CARD4.indexOf(ans),
    hint: 'רמז: הים התיכון תמיד במערב, וירושלים בהרים שבמזרח.', ex: `אנחנו נוסעים ${dirTo(T.heading)}.` };
}

function seaQ(T) {
  if (T.heading == null || T.speed < 3 || !T.pos || T.pos.lat < 30.8) return null;
  const rel = angDiff(270, T.heading), ar = Math.abs(rel);
  const opts = ['מצד ימין', 'מצד שמאל', 'לפנינו', 'מאחורינו'];
  const ans = ar <= 25 ? 2 : ar >= 155 ? 3 : (ar >= 50 && ar <= 130) ? (rel > 0 ? 0 : 1) : -1;
  if (ans < 0) return null;
  return { type: 'sea', emoji: '🌊', q: 'באיזה צד שלנו נמצא עכשיו הים התיכון?', o: opts, a: ans,
    hint: 'רמז: הים התיכון תמיד במערב.', ex: `הים התיכון תמיד במערב. אנחנו נוסעים ${dirTo(T.heading)}, ולכן הים ${opts[ans]}.` };
}

function closerQ(T) {
  const p = T.pos, c = shuffle(bigCities()).slice(0, 12).map(f => ({ f, d: hav(p.lat, p.lon, f.a, f.o) })).filter(x => x.d > 4000);
  for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) {
    const [a, b] = c[i].d < c[j].d ? [c[i], c[j]] : [c[j], c[i]];
    if (b.d / a.d >= 1.5 && b.d < 250000) {
      const o = shuffle([a.f.n, b.f.n]);
      return { type: 'closer', emoji: '📏', q: 'איזו עיר קרובה אלינו יותר עכשיו?', o, a: o.indexOf(a.f.n),
        ex: `${a.f.n} במרחק ${fmtDist(a.d)} מכאן, ו${b.f.n} במרחק ${fmtDist(b.d)}.` };
    }
  }
  return null;
}

function northQ() {
  const mine = Object.values(db.col).filter(x => x.t === 'c' && x.a);
  const pool = mine.length >= 4 && Math.random() < 0.6 ? mine.map(x => ({ n: x.n, a: x.a })) : bigCities().map(f => ({ n: f.n, a: f.a }));
  for (let k = 0; k < 12; k++) {
    const a = pick(pool), b = pick(pool);
    if (a.n === b.n || Math.abs(a.a - b.a) < 0.22) continue;
    const south = Math.random() < 0.5, o = shuffle([a.n, b.n]);
    const win = (a.a > b.a) !== south ? a : b, lose = win === a ? b : a;
    return { type: 'north', emoji: '🧭', q: `מי נמצאת ${south ? 'דרומית' : 'צפונית'} יותר?`, o, a: o.indexOf(win.n),
      hint: 'רמז: במפה הצפון למעלה והדרום למטה.', ex: `${win.n} נמצאת ${south ? 'דרומית' : 'צפונית'} ל${lose.n}.` };
  }
  return null;
}

function roadQ(T) {
  if (!T.ent || T.ent.kind !== 'ref') return null;
  const ref = T.ent.ref, pool = Object.keys(W.refs).filter(r => r.length === ref.length && r !== ref);
  if (pool.length < 2) return null;
  const o = shuffle([ref, ...shuffle(pool).slice(0, 2)]).map(r => 'כביש ' + r);
  return { type: 'road', emoji: '🛣️', q: 'בלי להציץ בשלט – על איזה כביש אנחנו נוסעים עכשיו?', o, a: o.indexOf('כביש ' + ref), ex: `אנחנו על כביש ${ref}.` };
}

function seqQ(T) {
  const l = T.log.filter(x => 'ijct'.includes(x.t) && x.n);
  if (l.length < 2) return null;
  for (let k = 0; k < 8; k++) {
    const a = pick(l), b = pick(l);
    if (a === b || a.n === b.n || Math.abs(a.km - b.km) < 3) continue;
    const first = a.km < b.km ? a : b, o = shuffle([a.n, b.n]);
    return { type: 'seq', emoji: '🧠', q: 'מה עברנו קודם בדרך?', o, a: o.indexOf(first.n), ex: `קודם עברנו את ${first.n}, ורק אחר כך את ${first === a ? b.n : a.n}.` };
  }
  return null;
}

function bigQ() {
  const c = bigCities().filter(f => f.p > 20000);
  for (let k = 0; k < 12; k++) {
    const a = pick(c), b = pick(c);
    if (a === b) continue;
    const [big, small] = a.p > b.p ? [a, b] : [b, a];
    if (big.p / small.p < 1.6) continue;
    const o = shuffle([a.n, b.n]);
    return { type: 'big', emoji: '👨‍👩‍👧‍👦', q: 'באיזו עיר גרים יותר אנשים?', o, a: o.indexOf(big.n),
      ex: `ב${big.n} גרים בערך ${fmtPop(big.p)} תושבים, וב${small.n} בערך ${fmtPop(small.p)}.` };
  }
  return null;
}

function numQ(value, q, ex, type, emoji) {
  const v = Math.max(1, Math.round(value));
  const set = new Set([v, Math.max(1, Math.round(v * 0.45)), Math.round(v * 1.9) + 1]);
  if (set.size < 3) return null;
  const o = shuffle([...set]).map(x => x + ' ק״מ');
  return { type, emoji, q, o, a: o.indexOf(v + ' ק״מ'), ex };
}
const kmQ = T => T.km < 4 ? null : numQ(T.km, 'כמה קילומטרים נסענו מאז שיצאנו?', `נסענו כבר ${Math.round(T.km)} קילומטרים.`, 'km', '🚗');
const leftQ = T => !T.route || !(T.route.left > 4000) ? null
  : numQ(T.route.left / 1000, `כמה קילומטרים נשארו לנו עד ${T.route.name}?`, `נשארו בערך ${Math.round(T.route.left / 1000)} קילומטרים עד ${T.route.name}.`, 'left', '🏁');

function shieldQ(T) {
  if (!T.ent || T.ent.kind !== 'ref' || !T.road) return null;
  const sh = shieldOf(T.ent.ref, T.road.c), o = ['כחול', 'אדום', 'ירוק', 'שחור'];
  return { type: 'shield', emoji: '🪧', q: `${G('הסתכל', 'הסתכלי', 'הסתכלו')} על השלטים: באיזה צבע מסומן המספר של הכביש שלנו?`, o, a: o.indexOf(sh.colorName),
    ex: `כביש ${T.ent.ref} הוא ${sh.kind}, ולכן המספר שלו על רקע ${sh.colorName}.` };
}

function nearQ(T) {
  const p = T.pos, all = featNear(p.lat, p.lon, 16000, 'cv').filter(x => x.f.m >= 44 && !x.f.u).sort((a, b) => a.d - b.d);
  if (all.length < 5 || all[0].d > 3500) return null;
  const far = all.filter(x => x.d > Math.max(6000, all[0].d * 2.5));
  if (far.length < 2) return null;
  const o = shuffle([all[0].f.n, ...shuffle(far).slice(0, 2).map(x => x.f.n)]);
  return { type: 'near', emoji: '📍', q: 'איזה יישוב הכי קרוב אלינו ברגע זה?', o, a: o.indexOf(all[0].f.n), ex: `${all[0].f.n} נמצא רק ${fmtDist(all[0].d)} מכאן.` };
}

function homeQ(T) {
  const h = db.profile && db.profile.home;
  if (!h || !T.pos) return null;
  const d = hav(T.pos.lat, T.pos.lon, h.lat, h.lon);
  if (d < 3000) return null;
  const i = dirIdx(bearing(T.pos.lat, T.pos.lon, h.lat, h.lon));
  const names = ['צפון', 'צפון־מזרח', 'מזרח', 'דרום־מזרח', 'דרום', 'דרום־מערב', 'מערב', 'צפון־מערב'];
  const o = shuffle([names[i], names[(i + 4) % 8], names[(i + 2) % 8], names[(i + 6) % 8]]);
  return { type: 'home', emoji: '🏠', q: 'באיזה כיוון נמצא עכשיו הבית?', o, a: o.indexOf(names[i]), ex: `הבית נמצא ${fmtDist(d)} מכאן, לכיוון ${dirName(bearing(T.pos.lat, T.pos.lon, h.lat, h.lon))}.` };
}

const GENS = [dirQ, seaQ, closerQ, northQ, roadQ, seqQ, bigQ, kmQ, leftQ, shieldQ, nearQ, homeQ];

export function makeChallenge(T) {
  if (!T.pos) return null;
  for (const g of shuffle(GENS)) {
    let c = null;
    try { c = g(T); } catch (e) { c = null; }
    if (!c || c.a < 0 || last.includes(c.type)) continue;
    last = [c.type, ...last].slice(0, 3);
    return c;
  }
  last = [];
  return null;
}
