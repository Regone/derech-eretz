// Words. Everything Dukhi (the hoopoe guide) says or shows is assembled here:
// hand-written kid facts first, then a Wikipedia intro, then plain map facts that are always true.
import { W, nearestPlace } from './world.js';
import { db, save } from './store.js';
import { fmtDist, fmtNum, pick, shuffle } from './geo.js';

/** Hebrew needs to know who it is talking to: a boy, a girl or several kids. */
export const G = (m, f, p) => { const form = (db.profile && db.profile.form) || 'p'; return form === 'm' ? m : form === 'f' ? f : p; };
export const kid = () => (db.profile && db.profile.name) || '';

export const SIDE = { right: 'מצד ימין', left: 'מצד שמאל', ahead: 'ממש לפנינו', here: 'ממש כאן', behind: 'מאחורינו' };
export const ARROW = { right: '➡️', left: '⬅️', ahead: '⬆️', here: '📍', behind: '⬇️' };
const LOOK = {
  right: () => G('הסתכל ימינה', 'הסתכלי ימינה', 'הסתכלו ימינה'),
  left: () => G('הסתכל שמאלה', 'הסתכלי שמאלה', 'הסתכלו שמאלה'),
  ahead: () => G('הסתכל קדימה', 'הסתכלי קדימה', 'הסתכלו קדימה'),
  here: () => G('הסתכל מסביב', 'הסתכלי מסביב', 'הסתכלו מסביב'),
};

export const POI = {
  peak: ['⛰️', 'הר'], airport: ['✈️', 'שדה תעופה'], zoo: ['🦁', 'גן חיות'], fun: ['🎢', 'פארק'], stadium: ['🏟️', 'אצטדיון'],
  power: ['🏭', 'תחנת כוח'], castle: ['🏰', 'מבצר'], museum: ['🏛️', 'מוזיאון'], ruin: ['🏺', 'אתר עתיק'], nature: ['🌳', 'שמורת טבע'],
  view: ['🔭', 'תצפית'], memorial: ['🕯️', 'אתר זיכרון'], spring: ['💧', 'מעיין'], cave: ['🦇', 'מערה'], beach: ['🏖️', 'חוף'],
  bridge: ['🌉', 'גשר'], lighthouse: ['🗼', 'מגדלור'], monastery: ['⛪', 'מנזר'], tower: ['🏙️', 'מגדל'], attraction: ['⭐', 'אתר'],
  lake: ['💦', 'מאגר מים'],
};
export const TYPE = {
  r: ['🛣️', 'כביש'], s: ['🚏', 'רחוב'], i: ['🔀', 'מחלף'], j: ['🚦', 'צומת'], c: ['🏙️', 'עיר'], v: ['🏡', 'יישוב'], n: ['🏘️', 'שכונה'],
  t: ['🚇', 'מנהרה'], w: ['🌊', 'נחל'], p: ['⭐', 'מקום מיוחד'], g: ['🗺️', 'אזור'],
};
export const iconOf = f => f.t === 'p' ? (POI[f.k] || POI.attraction)[0] : f.t === 'v' && f.k === 'קיבוץ' ? '🌾' : TYPE[f.t][0];

/** Israeli road signs: blue = freeway, red = national (1-2 digits), green = regional (3), black = local (4). */
export function shieldOf(ref, cls) {
  if (!ref) return { color: 'street', kind: 'רחוב', colorName: '' };
  const color = cls === 0 ? 'blue' : ref.length <= 2 ? 'red' : ref.length === 3 ? 'green' : 'black';
  return {
    color,
    kind: cls === 0 ? 'כביש מהיר' : ref.length <= 2 ? 'כביש ארצי' : ref.length === 3 ? 'כביש אזורי' : 'כביש מקומי',
    colorName: { blue: 'כחול', red: 'אדום', green: 'ירוק', black: 'שחור' }[color],
  };
}

export function fmtPop(p) {
  if (p >= 1e6) return (p / 1e6).toFixed(1).replace('.0', '') + ' מיליון';
  if (p >= 10000) return Math.round(p / 1000) + ' אלף';
  return fmtNum(Math.round(p / 100) * 100);
}

const refList = r => {
  let a = r.filter(x => x.length <= 3);
  if (a.length < 2) a = r.slice();
  a = a.slice(0, 3).map(x => 'כביש ' + x);
  return a.length === 1 ? a[0] : a.slice(0, -1).join(', ') + ' ו' + a[a.length - 1];
};

export function streetTitle(name) {
  return /^(דרך|שדרות|שד'|רחוב|כביש|ציר|מעלה|מנהרת|גשר|סמטת|טיילת|כיכר|נתיבי|עוקף|מבוא|שביל|איילון)(\s|$)/.test(name) ? name : 'רחוב ' + name;
}

// ---------------------------------------------------------------- curated (hand-written) facts
function nextFact(key, list) {
  if (!list || !list.length) return null;
  const i = (db.facts[key] || 0) % list.length;
  db.facts[key] = i + 1;
  save();
  return list[i];
}
const curFeat = f => { const c = W.facts.feat[`${f.t}:${f.n}`]; return c ? nextFact(f.id, c.facts) : null; };
const curRoad = ref => { const c = W.facts.roads[ref]; return c ? nextFact('r:' + ref, c.facts) : null; };
export function nameFact(name) {
  for (const n of W.facts.names || []) if (new RegExp('(^|[\\s־-])' + n.k + '($|[\\s־-])').test(name)) return n;
  return null;
}
export const hasMore = (key, kind) => {
  const c = kind === 'road' ? W.facts.roads[key] : W.facts.feat[key];
  return !!(c && c.facts && c.facts.length > 1);
};

const intro = isNew => isNew ? pick(['יש! ', 'וואו! ', 'גילוי חדש! ', 'מדבקה חדשה! ', 'יופי! ']) : '';

// ---------------------------------------------------------------- cards
export function roadCard(e) {
  const { ent, road, isNew } = e;
  if (ent.kind === 'ref') {
    const info = W.refs[ent.ref] || {}, sh = shieldOf(ent.ref, road ? road.c : info.c), cf = W.facts.roads[ent.ref], cur = curRoad(ent.ref);
    const alt = (cf && cf.name) || (info.n && !/^כביש \d/.test(info.n) && !/כביש .* (תל אביב|ירושלים)/.test(info.n) ? info.n : '');
    let text = cur ? cur.t : info.x || '';
    if (!text) text = `זה ${sh.kind}. ${G('חפש', 'חפשי', 'חפשו')} את השלט ה${sh.colorName} עם המספר ${ent.ref} – כך מזהים את הכביש גם בלי מפה.`;
    if (!cur && info.km >= 8 && !/ק"מ|ק״מ|קילומטר/.test(text)) text += ` אורכו בערך ${Math.round(info.km)} קילומטר.`;
    if (!cur && info.toll && !/אגרה/.test(text)) text += ' זהו כביש אגרה – משלמים כדי לנסוע בו.';
    return {
      key: ent.id, emoji: '🛣️', shield: { ref: ent.ref, color: sh.color }, title: 'כביש ' + ent.ref, sub: alt,
      badge: isNew ? 'כביש חדש באוסף!' : sh.kind, text, quiz: (cur && cur.q) || shieldQuiz(ent.ref, sh),
      say: `${intro(isNew)}עלינו על כביש ${ent.ref}${cf && cf.name ? ', ' + cf.name : ''}. ${text}`,   // aloud: only a nickname we checked
      short: `${isNew ? 'כביש חדש: ' : 'שוב על '}כביש ${ent.ref}`,
      src: cur ? 'נכתב לילדים · דרך ארץ' : info.x ? 'מקור: ויקיפדיה' : '', more: hasMore(ent.ref, 'road') ? { kind: 'road', e } : null,
    };
  }
  const nm = nameFact(ent.name), title = streetTitle(ent.name), where = ent.town ? ` ב${ent.town}` : '';
  return {
    key: ent.id, emoji: nm ? (nm.e || '🧑') : '🚏', title, badge: isNew ? 'רחוב חדש באוסף!' : 'רחוב ראשי' + where,
    text: nm ? nm.t : `אנחנו נוסעים ב${title}${where}. ${G('שאל', 'שאלי', 'שאלו')} את ההורים: על שם מי או מה נקרא הרחוב הזה?`,
    say: nm ? `${title}. ${nm.t}` : `${title}${where}.`, short: title, src: nm ? 'נכתב לילדים · דרך ארץ' : '',
  };
}

function shieldQuiz(ref, sh) {
  const all = ['כחול', 'אדום', 'ירוק', 'שחור'];
  return {
    q: `באיזה צבע השלט עם המספר ${ref}?`, o: all, a: all.indexOf(sh.colorName),
    ex: 'כך זה בישראל: כחול – כביש מהיר, אדום – כביש ארצי, ירוק – כביש אזורי, שחור – כביש מקומי.',
  };
}

function roadsQuiz(f, kind) {
  const r = (f.r || []).filter(x => x.length <= 3).slice(0, 2);
  if (r.length < 2) return null;
  const fake = () => String(Math.max(1, +r[1] + pick([-3, -2, 2, 3, 5, 7])));
  const good = `כביש ${r[0]} וכביש ${r[1]}`;
  const opts = shuffle([good, `כביש ${r[0]} וכביש ${fake()}`, `כביש ${fake()} וכביש ${+r[0] + 10}`].filter((x, i, a) => a.indexOf(x) === i));
  if (opts.length < 3) return null;
  return { q: `אילו כבישים נפגשים ב${f.n}?`, o: opts, a: opts.indexOf(good), ex: `ב${f.n} נפגשים ${good}.` };
}

function kindQuiz(f) {
  const kinds = ['קיבוץ', 'מושב', 'עיר'];
  if (!kinds.includes(f.k)) return null;
  const ex = { 'קיבוץ': 'בקיבוץ החברים חיים ועובדים יחד, כמו משפחה גדולה.', 'מושב': 'במושב לכל משפחה יש בית ומשק משלה, אבל עוזרים זה לזה.', 'עיר': 'עיר היא יישוב גדול, עם הרבה תושבים, רחובות ובניינים.' }[f.k];
  return { q: `מה זה ${f.n}?`, o: kinds, a: kinds.indexOf(f.k), ex };
}

/** card for a junction / place / landmark / tunnel / stream */
/** how a town is called out loud: "העיר חולון", "מושב אחיעזר" */
export function namedOf(f) {
  const kind = f.k || TYPE[f.t][1];
  return f.n.includes(kind) ? f.n : `${kind === 'עיר' ? 'העיר' : kind} ${f.n}`;
}
// spoken lines are built as  "<short fixed phrase>: <name>! <fact>"  so each part can be a recording (see voicekey.js)
const sideSay = (side, d) => (side && side !== 'here' && side !== 'behind' && d > 200 ? SIDE[side] + ': ' : '');

export function featCard(e) {
  const { f, d, side, isNew } = e, cur = curFeat(f), key = `${f.t}:${f.n}`;
  const where = side && side !== 'here' && side !== 'behind' && d > 200 ? `${SIDE[side]}, במרחק ${fmtDist(d)}` : '';
  const more = hasMore(key, 'feat') ? { kind: 'feat', e } : null;
  const base = { key: f.id, f, title: f.n || 'מנהרה', src: cur ? 'נכתב לילדים · דרך ארץ' : f.x ? 'מקור: ויקיפדיה' : '', more,
    look: side && LOOK[side] && d > 200 ? `${ARROW[side]} ${LOOK[side]()}` : '', spot: d > 200 && side !== 'behind' };
  switch (f.t) {
    case 'i': case 'j': {
      const kind = f.t === 'i' ? 'מחלף' : 'צומת', r = f.r || [];
      const body = cur ? cur.t : f.x || '';
      const np = nearestPlace(f.a, f.o, 5000, 44);
      const roads = /כביש \d/.test(body) ? '' : r.length >= 2 ? `כאן נפגשים ${refList(r)}.` : r.length === 1 ? `ה${kind} נמצא על כביש ${r[0]}.` : '';
      const near = !body && np && !f.n.includes(np.f.n) ? `הוא נמצא ליד ${np.f.n} – כך קל לזכור איפה זה.` : '';
      const text = [roads, body, near].filter(Boolean).join(' ') || `${kind} הוא מקום שבו כבישים נפגשים ובוחרים לאן להמשיך.`;
      return { ...base, emoji: TYPE[f.t][0], badge: isNew ? `${kind} חדש באוסף!` : kind, text, spot: false, look: '',
        quiz: (cur && cur.q) || roadsQuiz(f, kind), say: `${intro(isNew)}${f.n}! ${text}`, short: f.n };
    }
    case 't': {
      const body = (cur && cur.t) || f.x || '';
      const text = (e.album ? `מנהרה באורך של בערך ${fmtNum(f.l)} מטר. ${body}`
        : `נכנסים למנהרה! אורכה בערך ${fmtNum(f.l)} מטר. ${body} ${G('נחש', 'נחשי', 'נחשו')} כמה שניות ניסע בפנים – וסופרים יחד!`).replace(/\s+/g, ' ').trim();
      return { ...base, emoji: '🚇', badge: isNew ? 'מנהרה חדשה באוסף!' : 'מנהרה', text, spot: false, look: '', quiz: cur && cur.q,
        say: `מנהרה! ${text}`, short: f.n, sfx: 'tunnel' };
    }
    case 'w': {
      const body = (cur && cur.t) || f.x || 'נחל הוא ערוץ שבו זורמים מים – לפעמים כל השנה, ולפעמים רק אחרי גשם.';
      const text = e.album ? body : `עוברים עכשיו מעל ${f.n}. ${body}`;
      return { ...base, emoji: '🌊', badge: isNew ? 'נחל חדש באוסף!' : 'נחל', text, spot: false, look: e.album ? '' : `👀 ${LOOK.here()} – רואים גשר או ערוץ?`,
        quiz: cur && cur.q, say: text, short: `חוצים את ${f.n}`, sfx: 'water' };
    }
    case 'p': {
      const [emoji, kind] = POI[f.k] || POI.attraction;
      const body = (cur && cur.t) || f.x || '';
      const ele = f.k === 'peak' && f.e > 0 && !/מטר/.test(body) ? ` גובהו ${fmtNum(f.e)} מטר.` : '';
      const text = [where ? where + '.' : '', body + ele].filter(Boolean).join(' ') || `${kind}.`;
      return { ...base, emoji, badge: isNew ? `${kind} – חדש באוסף!` : kind, text, quiz: cur && cur.q,
        say: `${sideSay(side, d)}${f.n}! ${body}${ele}`, short: `${where ? SIDE[side] + ': ' : ''}${f.n}` };
    }
    default: {   // c, v, n
      const kind = f.k || TYPE[f.t][1];
      const named = namedOf(f);
      let body = (cur && cur.t) || f.x || '';
      if (f.p >= 3000 && !/תושבים/.test(body)) body += ` גרים שם בערך ${fmtPop(f.p)} תושבים.`;
      if (f.y && !body.includes(String(f.y))) body += ` ${f.n} נוסד${kind === 'עיר' || kind === 'שכונה' || kind === 'מושבה' ? 'ה' : ''} בשנת ${f.y} – לפני ${new Date().getFullYear() - f.y} שנים.`;
      const text = [where ? where + '.' : '', body.trim()].filter(Boolean).join(' ') || named + '.';
      return { ...base, emoji: iconOf(f), badge: isNew ? `${kind} – חדש באוסף!` : kind, text, quiz: (cur && cur.q) || kindQuiz(f),
        say: `${sideSay(side, d)}${named}! ${body.trim()}`, short: `${where ? SIDE[side] + ': ' : ''}${named}` };
    }
  }
}

export function cityCard(e) {
  const f = e.f, name = e.name, cur = f ? curFeat(f) : null;
  const kind = (f && f.k) || 'יישוב';
  let text = (cur && cur.t) || (f && f.x) || '';
  if (f && f.p >= 3000 && !/תושבים/.test(text)) text += ` גרים כאן בערך ${fmtPop(f.p)} תושבים.`;
  if (!text) text = `עברנו את הגבול של ${name} – עכשיו אנחנו בתוך ה${kind === 'עיר' ? 'עיר' : 'יישוב'}.`;
  const hello = pick(['ברוכים הבאים ל', 'נכנסנו ל', 'הגענו ל']), helloSay = pick(['ברוכים הבאים!', 'נכנסנו!']);
  return { key: e.id, f, emoji: kind === 'עיר' ? '🏙️' : '🏡', title: name, badge: e.isNew ? `${kind} – חדש באוסף!` : `נכנסנו ל${kind === 'עיר' ? 'עיר' : 'יישוב'}`,
    text: text.trim(), quiz: (cur && cur.q) || (f ? kindQuiz(f) : null), say: `${helloSay} ${f ? namedOf(f) : name}! ${text.trim()}`, short: `${hello}${name}`,
    src: cur ? 'נכתב לילדים · דרך ארץ' : f && f.x ? 'מקור: ויקיפדיה' : '', more: f && hasMore(`${f.t}:${f.n}`, 'feat') ? { kind: 'city', e } : null };
}

export function regionCard(e) {
  const first = !db.facts._region;
  db.facts._region = 1;
  const text = first
    ? `נכנסנו לשטח של המועצה האזורית ${e.name}. מועצה אזורית היא קבוצה של יישובים קטנים – מושבים, קיבוצים וכפרים – שמנהלים יחד את האזור שלהם.`
    : `נכנסנו לשטח של המועצה האזורית ${e.name}. ${G('שים', 'שימי', 'שימו')} לב: היישובים מסביב שייכים לאותו אזור.`;
  return { key: e.id, emoji: '🗺️', title: 'אזור ' + e.name, badge: e.isNew ? 'אזור חדש באוסף!' : 'אזור', text,
    say: `נכנסנו לאזור ${e.name}. ${first ? text.split('. ').slice(1).join('. ') : ''}`, short: `נכנסנו לאזור ${e.name}` };
}

/** "where are we?" – one spoken paragraph that places the car on the map of Israel */
export function whereAmI(T, anchors) {
  const p = T.pos;
  if (!p) return 'עוד רגע… אני מחפשת אותנו על המפה.';
  const parts = [];
  if (T.ent) parts.push(T.ent.kind === 'ref' ? `אנחנו נוסעים על כביש ${T.ent.ref}` : `אנחנו נוסעים ב${streetTitle(T.ent.name)}`);
  else parts.push('אנחנו בדרך');
  if (T.cityName) parts.push(`בתוך ${T.cityName}`);
  else if (T.regionName) parts.push(`באזור ${T.regionName.replace(/^מועצה אזורית\s+/, '')}`);
  let s = parts.join(', ') + '.';
  if (anchors.dir) s += ` הכיוון שלנו: ${anchors.dir}.`;
  if (anchors.near && !T.cityName) s += ` היישוב הקרוב ביותר הוא ${anchors.near}.`;
  if (anchors.big) s += ` ${anchors.big}.`;
  if (anchors.home) s += ` ${anchors.home}.`;
  if (anchors.dest) s += ` ${anchors.dest}.`;
  return s;
}

export const CHEER = () => pick([G('כל הכבוד!', 'כל הכבוד!', 'כל הכבוד!'), 'נכון מאוד!', 'בול!', G('אלוף!', 'אלופה!', 'אלופים!'), 'מצוין!', G('יש לך עין חדה!', 'יש לך עין חדה!', 'יש לכם עין חדה!')]);
export const OOPS = () => pick(['כמעט!', 'לא בדיוק…', 'קרוב!', 'אופס, לא הפעם.']);
