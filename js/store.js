// Everything the child earns lives on the device only (localStorage). No accounts, no server.
const KEY = 'derech-eretz-v2';

const fresh = () => ({
  profile: null,            // {name, form:'m'|'f'|'p', avatar:'🚗', home:{lat,lon,name}|null}
  stars: 0,
  col: {},                  // id -> {t, n, ts, c (times), lv (1 seen / 2 visited), a, o, k}
  cov: {},                  // road ref -> [coverage cell keys]
  trips: [],                // newest first
  set: { voice: true, sfx: true, autoQuiz: true, tiles: false },
  stats: { km: 0, quizOk: 0, quizAll: 0, spotted: 0, trips: 0, best: 0 },
  facts: {},                // id -> index of the next curated fact to tell
});

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const d = JSON.parse(raw), f = fresh();
      return { ...f, ...d, set: { ...f.set, ...(d.set || {}) }, stats: { ...f.stats, ...(d.stats || {}) } };
    }
  } catch (e) { /* corrupted or unavailable storage: start fresh */ }
  return fresh();
}

export const db = load();

let timer = null;
export function save(now = false) {
  const write = () => { timer = null; try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* quota */ } };
  if (now) { clearTimeout(timer); write(); return; }
  if (!timer) timer = setTimeout(write, 1500);
}

export function resetAll() {
  try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
  Object.assign(db, fresh());
}

/** Add something to the collection. Returns true when it is brand new. */
export function collect(id, meta, level = 2) {
  const cur = db.col[id];
  if (cur) {
    cur.c = (cur.c || 1) + 1;
    const up = level > (cur.lv || 1);
    if (up) cur.lv = level;
    save();
    return up ? 'up' : false;
  }
  db.col[id] = { ...meta, ts: Date.now(), c: 1, lv: level };
  save();
  return true;
}

export const has = id => !!db.col[id];
export const items = t => Object.entries(db.col).filter(([, v]) => !t || t.includes(v.t)).map(([id, v]) => ({ id, ...v })).sort((a, b) => b.ts - a.ts);

export const LEVELS = ['נוסעים מתחילים', 'מגלי דרכים', 'נווטים צעירים', 'חוקרי הארץ', 'קפטן כבישים', 'מומחי מחלפים',
  'אלופי המפה', 'מדריכי הארץ', 'אגדת הדרכים', 'מלכי המפה'];

export function levelInfo(stars = db.stars) {
  const NEED = [120, 280, 500, 800, 1100, 1400, 1800, 2200, 2800];   // stars to climb from each level to the next
  let lvl = 0, left = stars;
  while (lvl < NEED.length && left >= NEED[lvl]) left -= NEED[lvl++];
  const need = NEED[Math.min(lvl, NEED.length - 1)];
  return { lvl, title: LEVELS[lvl], cur: left, need, pct: Math.min(100, left / need * 100) };
}
