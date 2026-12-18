// See-Saw's own soundtrack, played through the site's shared music engine (so the 🎵 and volume controls work).
// The bass rocks up and down an octave like a see-saw.
import { registerSongs } from "../../js/audio.js?v=20261218101133";

registerSongs({
  // Lobby and team draw: bouncy and playful.
  ssLobby: {
    bpm: 108,
    bars: [[36, [60, 64, 67]], [33, [57, 60, 64]], [29, [53, 57, 60]], [31, [55, 59, 62]]],
    play(k) {
      const { bus, s, t, spb, b, chord } = k;
      if (s === 0 || s === 8) k.kick(bus, t, 0.5);
      if (s === 4 || s === 12) k.snare(bus, t, 0.1);
      if (s % 2 === 0) k.hat(bus, t, s % 4 === 2 ? 0.035 : 0.02, s === 14);
      if (s % 4 === 0) k.bass(bus, t, b + (s % 8 === 4 ? 12 : 0), spb * 3.2, 0.24);
      const mel = [0, 1, 2, 3, 2, 1, 0, 1], i = s / 2;
      if (s % 2 === 0) { const n = mel[i]; k.pluck(bus, t, (n === 3 ? chord[0] + 12 : chord[n]) + 12, s === 0 ? 0.07 : 0.05, 0.22); }
      if (s === 0) k.pad(bus, t, chord, spb * 16, 0.018);
    },
  },
  // Questions: a ticking, tense groove; it drives harder in the last few seconds (intensity 1).
  ssQuestion: {
    bpm: 118,
    bars: [[33, [57, 60, 64]], [29, [57, 60, 65]], [36, [55, 60, 64]], [31, [55, 59, 62]]],
    play(k) {
      const { bus, s, t, spb, b, chord, intensity } = k;
      k.hat(bus, t, intensity ? 0.05 : (s % 2 ? 0.015 : 0.03));
      if (s % 2 === 0) k.bass(bus, t, b + (s % 8 === 6 ? 12 : 0), spb * 1.5, 0.2);
      if (intensity ? s % 4 === 0 : s === 0 || s === 10) k.kick(bus, t, intensity ? 0.5 : 0.38);
      if (intensity && (s === 4 || s === 12)) k.snare(bus, t, 0.12);
      if ([0, 3, 6, 10, 13].includes(s)) k.pluck(bus, t, chord[[0, 2, 1, 2, 1][[0, 3, 6, 10, 13].indexOf(s)]] + (intensity ? 24 : 12), 0.05, 0.18);
      if (s === 0) k.pad(bus, t, chord, spb * 16, intensity ? 0.025 : 0.016);
    },
  },
  // Answers revealed and pieces dropping: bright and bouncy, with brassy stabs.
  ssVolley: {
    bpm: 126,
    bars: [[41, [65, 69, 72]], [36, [64, 67, 72]], [38, [62, 65, 69]], [31, [62, 67, 71]]],
    play(k) {
      const { bus, s, t, spb, b, chord } = k;
      if ([0, 6, 8, 14].includes(s)) k.kick(bus, t, 0.5);
      if (s === 4 || s === 12) k.snare(bus, t, 0.16);
      if (s % 2 === 1) k.hat(bus, t, 0.04, s === 7 || s === 15);
      if ([0, 3, 6, 8, 11, 14].includes(s)) k.bass(bus, t, b + ([3, 11].includes(s) ? 12 : 0), spb * 1.6, 0.24);
      if (s === 2 || s === 10) chord.forEach(m => k.tone(bus, t, { type: "square", f: k.hz(m + 12), d: spb * 1.4, vol: 0.022, filter: 1800 }));
      if (s === 6 || s === 14) k.pluck(bus, t, chord[2] + 12, 0.05, 0.2);
    },
  },
});
