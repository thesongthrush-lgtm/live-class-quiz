// Typeset music and sound effects: wooden clicks, press thunks and a typewriter bell,
// all synthesised in the browser. Builds on the shared audio engine without changing it.
import { registerSongs, audioKit, sfx as base } from "../../js/audio.js?v=20261210105715";

const rnd = (a, b) => a + Math.random() * (b - a);

registerSongs({
  // Lobby: an unhurried, warm shuffle.
  tsLobby: {
    bpm: 92,
    bars: [[48, [64, 67, 71]], [45, [64, 67, 72]], [41, [64, 69, 72]], [43, [62, 67, 71]]],
    play(k) {
      const { bus, s, t, spb, b, chord } = k;
      if (s === 0 || s === 10) k.kick(bus, t, 0.32);
      if (s === 4 || s === 12) k.tone(bus, t, { type: "triangle", f: 1800, f2: 900, d: 0.03, vol: 0.05 });   // wood block
      if (s % 2 === 0) k.hat(bus, t, 0.014);
      if ([0, 6, 8, 14].includes(s)) k.tone(bus, t, { type: "triangle", f: k.hz(b), d: spb * 2.4, vol: 0.2 });
      if ([2, 5, 9, 12].includes(s)) k.tone(bus, t, { type: "sine", f: k.hz(chord[[0, 1, 2, 1][[2, 5, 9, 12].indexOf(s)]] + 12), d: 0.5, vol: 0.05 });
      if (s === 0) k.pad(bus, t, chord, spb * 16, 0.016);
    },
  },
  // Play: a busy workshop groove that tightens as time runs out (intensity 0–1).
  tsWork: {
    bpm: 108,
    bars: [[45, [60, 64, 69]], [41, [60, 65, 69]], [43, [59, 62, 67]], [40, [59, 64, 68]]],
    play(k) {
      const { bus, s, t, spb, b, chord, intensity: I } = k;
      if (s === 0 || s === 8) k.kick(bus, t, 0.42);
      if (I > 0.5 && (s === 6 || s === 14)) k.kick(bus, t, 0.25);
      if (s === 4 || s === 12) k.tone(bus, t, { type: "triangle", f: 1500, f2: 800, d: 0.04, vol: 0.06 + I * 0.03 });
      if (s % 2 === 1) k.tone(bus, t, { type: "square", f: 2600, d: 0.012, vol: 0.012 + I * 0.01, filter: 4000 });   // ticking type
      if ([0, 3, 8, 11].includes(s)) k.bass(bus, t, b, spb * 1.6, 0.18 + I * 0.05);
      const pat = [0, 1, 2, 1];
      if (s % 4 === 2) k.pluck(bus, t, chord[pat[(s / 4 | 0) % 4]] + 12 + (I > 0.7 ? 12 : 0), 0.045, 0.2);
      if (s === 0) k.pad(bus, t, chord, spb * 16, 0.014 + I * 0.008);
    },
  },
});

function click(k, t, f = 1700, vol = 0.16) {
  k.noise(k.sfxBus, t, { d: 0.025, vol, type: "bandpass", f, q: 2.5 });
  k.tone(k.sfxBus, t, { type: "triangle", f: f * 0.18, f2: f * 0.1, d: 0.05, vol: vol * 0.8 });
}
function thunk(k, t, vol = 0.6) {
  k.tone(k.sfxBus, t, { f: 140, f2: 48, d: 0.3, vol });
  k.noise(k.sfxBus, t, { d: 0.08, vol: vol * 0.3, type: "lowpass", f: 700 });
}
function bell(k, t, f = 2093, vol = 0.12) {
  [1, 2.76, 5.4].forEach((m, i) => k.tone(k.sfxBus, t, { f: f * m, a: 0.002, d: 1.4 / (i + 1), vol: vol / (i * 1.6 + 1) }));
}

export const tsSfx = {
  // A tile dropped into the composing stick.
  place(quiet) { const k = audioKit(); if (!k) return; click(k, k.t(), rnd(1500, 2000), quiet ? 0.07 : 0.16); },
  undo() { const k = audioKit(); if (!k) return; const t = k.t(); click(k, t, 2400, 0.1); click(k, t + 0.06, 1900, 0.07); },
  // Wrong order: the line is broken up.
  wrong() {
    const k = audioKit(); if (!k) return; const t = k.t();
    thunk(k, t, 0.35);
    [98, 104].forEach(f => k.tone(k.sfxBus, t + 0.04, { type: "sawtooth", f, a: 0.01, d: 0.35, vol: 0.08, filter: 800 }));
    for (let i = 0; i < 6; i++) click(k, t + 0.1 + i * rnd(0.03, 0.06), rnd(1200, 2400), 0.06);
  },
  // A team finished: the press comes down, then a chime (bigger for first place).
  done(rank) {
    const k = audioKit(); if (!k) return; const t = k.t();
    thunk(k, t, 0.75);
    const r = rank === 1 ? [72, 76, 79, 84] : rank === 2 ? [72, 76, 79] : [72, 76];
    r.forEach((m, i) => k.tone(k.sfxBus, t + 0.12 + i * 0.07, { type: "triangle", f: k.hz(m), d: 0.45, vol: 0.13 }));
    if (rank === 1) bell(k, t + 0.4, 2093, 0.08);
  },
  stamp() { const k = audioKit(); if (!k) return; thunk(k, k.t(), 0.7); },
  // New sentence: the type is set (a run of clicks), then the typewriter bell.
  start() {
    const k = audioKit(); if (!k) return; const t = k.t();
    for (let i = 0; i < 7; i++) click(k, t + i * 0.07, rnd(1500, 2200), 0.1);
    bell(k, t + 0.6, 2093, 0.14);
  },
  bell() { const k = audioKit(); if (!k) return; bell(k, k.t(), 2093, 0.14); },
  tick(last) { base.tick(last); },
  timeUp() { const k = audioKit(); if (!k) return; const t = k.t(); bell(k, t, 1568, 0.12); thunk(k, t + 0.15, 0.6); base.buzzer(); },
  revealTile() { const k = audioKit(); if (!k) return; click(k, k.t(), rnd(1600, 2100), 0.12); },
  pause() { base.pause(); },
  pop() { base.pop(); },
  fanfare() { base.fanfare(true); },
  applause() { base.applause(3.5); },
  drumroll(d) { return base.drumroll(d); },
  cymbal() { base.cymbal(); },
};
