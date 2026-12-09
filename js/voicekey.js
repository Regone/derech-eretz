// Recorded voice: how a spoken text is cut into pieces and how each piece is named.
// Pure functions, shared by the app (audio.js) and by the recording tools (tools/voice_*.mjs),
// so both always agree on which sound file belongs to which sentence.

/** text as it should be SAID: units spelled out, no emoji */
export function forTTS(t) {
  return (t || '').replace(/ק״מ|ק"מ/g, 'קילומטר').replace(/קמ״ש|קמ"ש/g, 'קילומטר לשעה').replace(/מ׳/g, 'מטר')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '').replace(/[“”„]/g, '"').replace(/\s+/g, ' ').trim();
}

/** the part of a piece that names its recording: no punctuation or spaces at the edges */
export const clipKey = t => t.replace(/^[\s.!?,:;–—-]+|[\s.!?,:;–—-]+$/g, '');

/** 53-bit string hash (cyrb53) as 14 hex digits: the recording's file name */
export function hashText(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0, ch; i < str.length; i++) {
    ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507); h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507); h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

export const clipId = text => hashText(clipKey(forTTS(text)));

/** cut after . ! ? : when a space follows (so "2.1" stays whole); nothing is lost: pieces.join('') === text */
export function splitSay(text) {
  const parts = text.split(/([.!?:]+\s+)/), out = [];
  for (let i = 0; i < parts.length; i += 2) {
    const p = parts[i] + (parts[i + 1] || '');
    if (p) out.push(p);
  }
  return out;
}

/**
 * Plan how to say a text: the longest runs of sentences that have a recording become clips,
 * everything in between is left for the device's own voice.
 * @param has  id => boolean, whether a recording exists
 * @returns [{ text, id }]  id is null for a piece with no recording
 */
export function planSay(text, has) {
  const p = splitSay(forTTS(text)), out = [];
  let i = 0;
  while (i < p.length) {
    let hit = 0, id = null;
    for (let j = Math.min(p.length, i + 8); j > i; j--) {
      const k = hashText(clipKey(p.slice(i, j).join('')));
      if (has(k)) { hit = j; id = k; break; }
    }
    if (hit) { out.push({ text: p.slice(i, hit).join(''), id }); i = hit; continue; }
    const last = out[out.length - 1];
    if (last && !last.id) last.text += p[i]; else out.push({ text: p[i], id: null });
    i++;
  }
  return out;
}
