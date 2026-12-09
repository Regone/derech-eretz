// Sound: synthesised effects (no audio files, works offline) + Hebrew speech.
import { db } from './store.js';
import { forTTS, planSay } from './voicekey.js';

let ctx = null, master = null;

function ac() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
    const comp = ctx.createDynamicsCompressor();
    master = ctx.createGain();
    master.gain.value = 0.85;
    master.connect(comp);
    comp.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

function tone(f, t, d, { type = 'sine', g = 0.2, to = null, a = 0.008 } = {}) {
  const c = ac();
  if (!c) return;
  const t0 = c.currentTime + t, o = c.createOscillator(), gn = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t0);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + d);
  gn.gain.setValueAtTime(0.0001, t0);
  gn.gain.exponentialRampToValueAtTime(g, t0 + a);
  gn.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
  o.connect(gn); gn.connect(master);
  o.start(t0); o.stop(t0 + d + 0.05);
}

function noise(t, d, { g = 0.15, f = 1000, to = null, q = 1, type = 'bandpass' } = {}) {
  const c = ac();
  if (!c) return;
  const t0 = c.currentTime + t, n = Math.floor(c.sampleRate * d), buf = c.createBuffer(1, n, c.sampleRate), ch = buf.getChannelData(0);
  for (let i = 0; i < n; i++) ch[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource(), fl = c.createBiquadFilter(), gn = c.createGain();
  src.buffer = buf; fl.type = type; fl.Q.value = q;
  fl.frequency.setValueAtTime(f, t0);
  if (to) fl.frequency.exponentialRampToValueAtTime(to, t0 + d);
  gn.gain.setValueAtTime(0.0001, t0);
  gn.gain.exponentialRampToValueAtTime(g, t0 + Math.min(0.05, d / 3));
  gn.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
  src.connect(fl); fl.connect(gn); gn.connect(master);
  src.start(t0); src.stop(t0 + d + 0.02);
}

const seq = (notes, step, d, opt) => notes.forEach((f, i) => tone(f, i * step, d, opt));

const SFX = {
  tap: () => tone(700, 0, 0.05, { type: 'triangle', g: 0.1 }),
  pop: () => tone(320, 0, 0.1, { to: 950, g: 0.16 }),
  star: () => { tone(1319, 0, 0.12, { g: 0.14 }); tone(1976, 0.07, 0.25, { g: 0.14 }); },
  discover: () => { seq([523, 659, 784, 1047], 0.085, 0.16, { type: 'triangle', g: 0.17 }); tone(2093, 0.36, 0.45, { g: 0.07 }); tone(2637, 0.44, 0.4, { g: 0.05 }); },
  big: () => {
    seq([392, 523, 659], 0.11, 0.14, { type: 'triangle', g: 0.18 });
    tone(784, 0.33, 0.28, { type: 'triangle', g: 0.2 }); tone(659, 0.62, 0.12, { type: 'triangle', g: 0.16 });
    tone(784, 0.74, 0.55, { type: 'triangle', g: 0.2 }); tone(1047, 0.74, 0.55, { g: 0.1 }); tone(523, 0.74, 0.55, { g: 0.1 });
    noise(0.74, 0.5, { f: 6000, g: 0.03, q: 0.5 });
  },
  levelup: () => { seq([523, 659, 784, 1047, 1319, 1568], 0.08, 0.16, { type: 'triangle', g: 0.17 }); [1047, 1319, 1568, 2093].forEach(f => tone(f, 0.52, 0.8, { g: 0.07 })); },
  correct: () => seq([784, 1047, 1319], 0.09, 0.2, { type: 'triangle', g: 0.17 }),
  wrong: () => { tone(294, 0, 0.2, { type: 'triangle', to: 233, g: 0.2 }); tone(233, 0.17, 0.32, { type: 'triangle', to: 165, g: 0.2 }); },
  ping: () => { tone(1480, 0, 0.6, { g: 0.13 }); tone(1480, 0.24, 0.5, { g: 0.045 }); tone(1480, 0.48, 0.4, { g: 0.02 }); },
  whoosh: () => noise(0, 0.32, { f: 350, to: 2600, g: 0.1, q: 0.8 }),
  horn: () => [0, 0.26].forEach(t => { tone(349, t, 0.17, { type: 'square', g: 0.06 }); tone(440, t, 0.17, { type: 'square', g: 0.06 }); }),
  engine: () => { tone(52, 0, 1.0, { type: 'sawtooth', to: 118, g: 0.1, a: 0.1 }); noise(0, 1.0, { f: 90, to: 260, g: 0.12, type: 'lowpass' }); },
  stamp: () => { tone(150, 0, 0.17, { to: 48, g: 0.4 }); noise(0, 0.05, { f: 2800, g: 0.14 }); },
  tick: () => tone(1100, 0, 0.03, { type: 'square', g: 0.04 }),
  chirp: () => [0, 0.16, 0.32].forEach(t => tone(545, t, 0.12, { to: 500, g: 0.13, a: 0.02 })),   // hoopoe: "oop-oop-oop"
  tunnel: () => { tone(240, 0, 0.8, { to: 62, g: 0.2 }); noise(0, 0.8, { f: 900, to: 140, g: 0.09 }); },
  water: () => { for (let i = 0; i < 7; i++) { const f = 500 + Math.random() * 900; tone(f, i * 0.07, 0.09, { to: f * 1.6, g: 0.07 }); } },
  combo: () => seq([880, 1109, 1319, 1760], 0.055, 0.12, { type: 'triangle', g: 0.14 }),
  arrive: () => { SFX.big(); setTimeout(() => SFX.horn(), 1100); },
};

export function sfx(name) {
  if (!db.set.sfx) return;
  try { (SFX[name] || SFX.tap)(); } catch (e) { /* audio not available */ }
}

export function vibrate(p) {
  try { if (db.set.sfx && navigator.vibrate) navigator.vibrate(p); } catch (e) { /* ignore */ }
}

// ---------------------------------------------------------------- speech
export const speech = { speaking: false, hebrew: false, native: false, supported: false, known: false, pack: 0 };
let voice = null, cur = null, live = null;       // `live` keeps the utterance alive: Safari drops its events otherwise

const nativeTTS = () => (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()
  && window.Capacitor.Plugins && window.Capacitor.Plugins.TextToSpeech) || null;

function pickVoice() {
  if (!('speechSynthesis' in window)) return;
  const vs = speechSynthesis.getVoices() || [];
  const he = vs.filter(v => /^(he|iw)/i.test(v.lang));
  voice = he.find(v => /natural|google|premium|enhanced/i.test(v.name)) || he.find(v => /carmit/i.test(v.name)) || he[0] || null;
  speech.known = vs.length > 0;                  // an empty list means "not loaded yet" (iPhone, Android), not "no Hebrew"
  speech.hebrew = !!voice || !speech.known;
  speech.supported = true;
}

export function initSpeech() {
  initPack();
  const N = nativeTTS();
  if (N) {                                     // the Android app: the phone's own speech engine
    speech.native = speech.hebrew = speech.supported = true;
    // the engine may still be waking up, so one "no" is not final: ask a few times
    const ask = left => N.isLanguageSupported({ lang: 'he-IL' })
      .then(r => { speech.hebrew = !!(r && r.supported); if (!speech.hebrew && left) setTimeout(() => ask(left - 1), 3000); },
        () => { if (left) setTimeout(() => ask(left - 1), 3000); });
    setTimeout(() => ask(3), 1500);
    return;
  }
  if ('speechSynthesis' in window) {
    pickVoice();
    try { speechSynthesis.addEventListener('voiceschanged', pickVoice); } catch (e) { speechSynthesis.onvoiceschanged = pickVoice; }
    [300, 1000, 2500, 6000].forEach(ms => setTimeout(() => { if (!speech.known) pickVoice(); }, ms));   // iPhone fills the list late
  }
}

/** Call from the first tap: browsers only allow sound after a user gesture. */
export function unlock() {
  ac();
  try {
    if (!speech.native && 'speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0; u.lang = 'he-IL';
      speechSynthesis.speak(u);
      pickVoice();
    }
  } catch (e) { /* ignore */ }
}

// ---- the recorded voice: sound files made ahead of time, so Dukhi talks on every device
const pack = { ids: new Set() };
let clipSrc = null;

function initPack() {
  fetch('audio/index.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)).then(j => {
    if (!j || !Array.isArray(j.clips)) return;
    pack.ids = new Set(j.clips);
    speech.pack = pack.ids.size;
    setTimeout(() => warmPack(j.clips), 8000);
  }).catch(() => { /* no recordings in this build */ });
}

/** quietly fetch every recording once, so the service worker keeps it for drives with no reception */
async function warmPack(ids) {
  if (!('caches' in window) || !navigator.serviceWorker || !navigator.serviceWorker.controller) return;
  const net = navigator.connection || {};
  if (net.saveData || net.type === 'cellular') return;     // the whole pack is tens of MB: not on a data-saving or mobile connection
  for (const id of ids) {
    try {
      if (await caches.match('audio/' + id + '.mp3', { ignoreSearch: true })) continue;
      await fetch('audio/' + id + '.mp3');
      await new Promise(r => setTimeout(r, 60));            // stay out of the way of the map and of clips being played
    } catch (e) { return; }                     // offline: try again next time the app opens
  }
}

function playClip(id, me) {
  return new Promise(res => {
    const c = ac();
    if (!c) { res(false); return; }
    fetch('audio/' + id + '.mp3').then(r => (r.ok ? r.arrayBuffer() : Promise.reject()))
      .then(buf => new Promise((ok, no) => c.decodeAudioData(buf, ok, no)))
      .then(async audio => {
        if (c.state !== 'running') await Promise.race([c.resume().catch(() => {}), new Promise(r => setTimeout(r, 700))]);
        if (cur !== me || c.state !== 'running') { res(false); return; }     // sound is blocked (no tap yet, or a phone call)
        const src = c.createBufferSource(), g = c.createGain();
        src.buffer = audio; g.gain.value = 1.5;
        src.connect(g); g.connect(master);
        src.onended = () => { if (clipSrc === src) clipSrc = null; res(cur === me); };
        clipSrc = src;
        src.start();
        setTimeout(() => res(cur === me), audio.duration * 1000 + 1500);      // never leave the card waiting for a lost "ended"
      }).catch(() => res(false));
  });
}

const ttsReady = () => (nativeTTS() ? speech.hebrew : 'speechSynthesis' in window && speech.hebrew);

/** the device's own voice says one piece of text; resolves true when it was spoken to the end */
function tts(text, { rate = 1, pitch = 1.12 }, me, wasBusy) {
  return new Promise(res => {
    const N = nativeTTS();
    if (N) {
      N.speak({ text, lang: 'he-IL', rate, pitch, volume: 1.0, category: 'playback' }).then(() => res(cur === me), () => res(false));
      return;
    }
    if (!ttsReady()) { res(false); return; }
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'he-IL';
      if (voice) u.voice = voice;
      u.rate = rate; u.pitch = pitch;
      let started = false;
      u.onstart = () => { started = true; };
      u.onend = () => res(cur === me);
      u.onerror = () => res(false);
      live = u;
      // right after cancel() some browsers swallow the next sentence, so give them a breath
      setTimeout(() => {
        if (cur !== me) { res(false); return; }
        try { speechSynthesis.resume(); speechSynthesis.speak(u); } catch (e) { res(false); }
      }, wasBusy ? 90 : 0);
      setTimeout(() => { if (!started) res(false); }, 4000);           // nothing came out: the device has no voice for this
      setTimeout(() => res(cur === me), 5000 + text.length * 120);     // some engines never fire onend
    } catch (e) { res(false); }
  });
}

/** Speak Hebrew text: recorded sentences where they exist, the device's voice for the rest.
 *  Resolves true when something was really spoken to the end. */
export function speak(text, opt = {}) {
  const wasBusy = !speech.native && 'speechSynthesis' in window && (speechSynthesis.speaking || speechSynthesis.pending);
  stopSpeak();
  text = forTTS(text || '');
  if (!db.set.voice || !text) return Promise.resolve(false);
  const plan = pack.ids.size ? planSay(text, id => pack.ids.has(id)) : [{ text, id: null }];
  return new Promise(res => {
    const me = { res };
    cur = me;
    speech.speaking = true;
    (async () => {
      let said = false, first = true;
      for (const part of plan) {
        if (cur !== me) return;                  // stopped: stopSpeak() already answered
        const ok = part.id ? await playClip(part.id, me) : await tts(part.text, opt, me, first && wasBusy);
        said = said || ok;
        first = false;
      }
      if (cur === me) { cur = null; speech.speaking = false; res(said); }
    })();
  });
}

export function stopSpeak() {
  const c = cur;
  cur = null;
  speech.speaking = false;
  try { if (clipSrc) { clipSrc.onended = null; clipSrc.stop(); clipSrc = null; } } catch (e) { /* already ended */ }
  try {
    const N = nativeTTS();
    if (N) N.stop().catch(() => {});
    else if ('speechSynthesis' in window && (speechSynthesis.speaking || speechSynthesis.pending)) speechSynthesis.cancel();
  } catch (e) { /* ignore */ }
  if (c) c.res(false);
}

/** how long a child needs to read this (used when there is no voice) */
export const readTime = t => 2200 + (t || '').length * 60;
