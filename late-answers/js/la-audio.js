// Lounge music and a few studio effects, on top of the shared synth.
import { registerSongs, audioKit } from "../../js/audio.js?v=20261226155128";
const lounge = busy => ({ bus, s, t, spb, b, chord, bar, noise, tone, hz }) => {
  const sw = s % 4 === 2 ? spb * 0.6 : 0;                       // swing the off-beats
  if (s % 4 === 0) {                                            // walking bass
    const walk = [b, chord[0] - 12, chord[1] - 12, b + (bar % 2 ? 11 : 1)][s / 4];
    tone(bus, t, { type: "triangle", f: hz(walk), d: 0.34, vol: 0.75, filter: 700 });
    noise(bus, t, { d: 0.12, vol: 0.06, f: 7000 });
  }
  if (s % 8 === 6) noise(bus, t + sw, { d: 0.05, vol: 0.03, f: 8000 });
  const hits = busy ? [2, 10] : (bar % 2 ? [6] : [0, 10]);
  if (hits.includes(s)) chord.forEach(m => tone(bus, t + sw, { type: "sine", f: hz(m), d: 0.5, vol: 0.15 }));
};
registerSongs({
  laLobby: { bpm: 116, bars: [[38, [57, 60, 65]], [43, [59, 62, 65]], [36, [59, 64, 67]], [33, [55, 61, 64]]], play: lounge(false) },
  laWrite: { bpm: 132, bars: [[33, [55, 60, 64]], [38, [57, 60, 65]], [40, [56, 62, 64]], [33, [55, 60, 64]]], play: lounge(true) },
});
export function fx(name) {
  const k = audioKit(); if (!k) return;
  const t = k.t(), b = k.sfxBus;
  if (name === "card") k.noise(b, t, { d: 0.16, vol: 0.2, type: "bandpass", f: 900, f2: 3200 });
  if (name === "in") k.tone(b, t, { type: "triangle", f: 660, f2: 880, d: 0.14, vol: 0.14 });
  if (name === "tick") k.tone(b, t, { type: "triangle", f: 988, d: 0.09, vol: 0.22 });
  if (name === "question") [[57, 0], [60, 0.13], [64, 0.26], [69, 0.42]].forEach(([m, d]) => { k.tone(b, t + d, { type: "triangle", f: k.hz(m), d: d > 0.4 ? 0.7 : 0.16, vol: 0.26 }); k.tone(b, t + d, { type: "sawtooth", f: k.hz(m - 12), d: d > 0.4 ? 0.6 : 0.14, vol: 0.12, filter: 1400 }); });
  if (name === "drumroll") { for (let i = 0; i < 44; i++) k.noise(b, t + i * 0.042, { d: 0.05, vol: 0.05 + i * 0.004, type: "bandpass", f: 1700, q: 0.7 }); k.snare(b, t + 1.88, 0.45); }
  if (name === "time") [0, 0.18].forEach(d => k.tone(b, t + d, { type: "triangle", f: 392, d: 0.3, vol: 0.2 }));
  if (name === "rimshot") { k.snare(b, t, 0.4); k.kick(b, t + 0.16, 0.8); k.noise(b, t + 0.4, { d: 0.9, vol: 0.22, f: 5000 }); k.kick(b, t + 0.4, 0.6); }
  if (name === "rimshot" || name === "applause") {
    const from = name === "rimshot" ? 0.8 : 0, len = name === "rimshot" ? 1.8 : 4;
    for (let i = 0; i < len * 45; i++) { const u = Math.random(); k.noise(b, t + from + u * len, { d: 0.035, vol: 0.1 * (1 - u * 0.8), type: "bandpass", f: 900 + Math.random() * 1600 }); }
  }
}
