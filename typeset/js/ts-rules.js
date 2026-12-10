// Typeset: the rules. Everything here is plain logic (no screens, no network) so it can be tested on its own.

export const MAX_TEAM = 4;
export const MIN_WORDS = 4;           // at least one tile for every student in a full team
export const MAX_WORDS = 16;
export const MAX_TEAMS = 8;
export const POINTS = { correct: 100, bonus: [50, 30, 20] };
export const DEFAULTS = { count: 0, baseSecs: 30, perWord: 4, theme: "" };

// Team inks: a colour and a symbol each, so colour-blind students can tell them apart.
export const TEAMS = [
  { id: "red", name: "Red", ink: "#d2462f", sym: "◆" },
  { id: "blue", name: "Blue", ink: "#2c56b8", sym: "●" },
  { id: "green", name: "Green", ink: "#2f8a4c", sym: "▲" },
  { id: "yellow", name: "Yellow", ink: "#d79b12", sym: "■" },
  { id: "purple", name: "Purple", ink: "#7a3fa6", sym: "★" },
  { id: "orange", name: "Orange", ink: "#e0701c", sym: "✚" },
  { id: "teal", name: "Teal", ink: "#138583", sym: "⬟" },
  { id: "pink", name: "Pink", ink: "#cf3f86", sym: "♥" },
];
export const teamInfo = tid => TEAMS.find(t => t.id === tid) || TEAMS[0];

// ---------------------------------------------------------------- words
// A sentence becomes tiles: one word per tile. Punctuation at the edges of a word is dropped
// (so a full stop can't give away the last word); apostrophes and hyphens inside words stay.
export function tokenise(text) {
  return String(text || "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').trim().split(/\s+/)
    .map(w => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter(Boolean);
}
export const norm = w => String(w).toLowerCase().replace(/[‘’]/g, "'");
const bag = words => words.map(norm).sort().join(" ");

// Prepare a sentence for play: tiles, plus every accepted order as lists of lower-case words.
// Alternatives only count if they use exactly the same words and keep the same first word.
export function prepare(s) {
  const tiles = tokenise(s.text);
  const key = bag(tiles), first = norm(tiles[0] || "");
  const accepted = [tiles.map(norm)];
  const alts = [];
  for (const a of s.alts || []) {
    const w = tokenise(a);
    if (w.length !== tiles.length || bag(w) !== key || norm(w[0]) !== first) continue;
    const n = w.map(norm);
    if (accepted.some(x => x.join(" ") === n.join(" "))) continue;
    accepted.push(n); alts.push(a.trim());
  }
  return { text: String(s.text).trim(), tiles, accepted, alts, focus: s.focus || "" };
}

export function sentenceProblems(s) {
  const p = [];
  const tiles = tokenise(s.text);
  if (!tiles.length) return ["Missing sentence"];
  if (tiles.length < MIN_WORDS) p.push(`Needs at least ${MIN_WORDS} words`);
  if (tiles.length > MAX_WORDS) p.push(`No more than ${MAX_WORDS} words`);
  if (new Set(tiles.map(norm)).size === 1) p.push("All the words are the same");
  return p;
}

// Alternatives that won't be used, with the reason (shown in the builder).
export function altProblems(text, alt) {
  const tiles = tokenise(text), w = tokenise(alt);
  if (!w.length) return "";
  if (w.length !== tiles.length || bag(w) !== bag(tiles)) return "uses different words";
  if (norm(w[0]) !== norm(tiles[0])) return "starts with a different word";
  if (w.map(norm).join(" ") === tiles.map(norm).join(" ")) return "same as the main sentence";
  return "";
}

export function validateGame(g) {
  if (!g || !Array.isArray(g.sentences) || !g.sentences.length) return ["The game has no sentences."];
  const errs = [];
  g.sentences.forEach((s, i) => { const p = sentenceProblems(s); if (p.length) errs.push(`Sentence ${i + 1}: ${p[0]}`); });
  return errs;
}

// Choose n sentences from a set that runs easy → hard, keeping the spread of difficulty.
export function pickSentences(list, n) {
  if (!n || n >= list.length) return list.slice();
  if (n === 1) return [list[0]];
  const out = [];
  for (let i = 0; i < n; i++) out.push(list[Math.round(i * (list.length - 1) / (n - 1))]);
  return out;
}

export const timeFor = (nWords, s) => Math.round((s.baseSecs ?? DEFAULTS.baseSecs) + nWords * (s.perWord ?? DEFAULTS.perWord));

// ---------------------------------------------------------------- teams
// Split players into the fewest teams of up to four, as evenly as possible.
export function makeTeams(uids) {
  const n = Math.min(MAX_TEAMS, Math.max(1, Math.ceil(uids.length / MAX_TEAM)));
  const out = Array.from({ length: n }, () => []);
  uids.forEach((u, i) => out[i % n].push(u));
  return out;
}

// Deal a sentence's tiles to a team: shuffled, round-robin, so everyone gets at least one.
export function deal(tiles, members, shuffle) {
  const ids = shuffle(tiles.map((w, i) => ({ id: "t" + i, w })));
  const order = shuffle(members.slice());
  const hands = Object.fromEntries(order.map(u => [u, []]));
  ids.forEach((t, i) => hands[order[i % order.length]].push(t));
  for (const u of order) hands[u] = shuffle(hands[u]);
  return hands;
}

// ---------------------------------------------------------------- checking
const words = answer => answer.map(t => norm(t.w));
export function isCorrect(answer, accepted) {
  const w = words(answer).join(" ");
  return accepted.some(a => a.join(" ") === w);
}
// Longest start of the team's answer that matches the start of some accepted order.
export function goodPrefix(answer, accepted) {
  const w = words(answer);
  let best = 0;
  for (const a of accepted) { let i = 0; while (i < w.length && w[i] === a[i]) i++; best = Math.max(best, i); }
  return best;
}
// The next correct word after a good prefix of length n.
export function nextWord(answer, n, accepted) {
  const w = words(answer).slice(0, n).join(" ");
  const a = accepted.find(x => x.slice(0, n).join(" ") === w);
  return a ? a[n] : null;
}

// A hint is due when a team is falling behind (at least half the teams have finished)
// or running out of time (a quarter of the time left).
export function hintDue({ teams, finished, leftMs, totalMs }) {
  const behind = teams > 1 && finished * 2 >= teams;
  const late = leftMs <= totalMs * 0.25;
  return behind ? "behind" : late ? "time" : null;
}

export const pointsFor = rank => POINTS.correct + (POINTS.bonus[rank - 1] || 0);
export const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
