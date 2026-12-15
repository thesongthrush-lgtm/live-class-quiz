// See-Saw rules (no DOM, no network), shared by the TV and the phones.

export const TEAMS = { L: { name: "Red", col: "#e8384f", dark: "#b81f34" }, R: { name: "Blue", col: "#2f7ff0", dark: "#1b5fc4" } };
export const other = s => (s === "L" ? "R" : "L");
// Options are colour-coded and numbered the same way on the TV and the phones.
export const OPT_COLOURS = ["#7c5cff", "#f5a524", "#13b5a6", "#e0559b"];

export const DEFAULTS = {
  nQ: 12, answerSecs: 20, tip: 0 /* 0 = automatic, from the class size */, theme: "random", cycle: false,
  heavyFinal: true, golden: true, sudden: false, autoNext: true, lite: false,
};
export const BASE = [1, 2, 3]; // small, medium, heavy

// Pieces by theme: what the phones call the piece a student sent.
export const THEME_META = {
  penguins: { label: "Penguins", pieces: ["penguin chick", "penguin", "emperor penguin"], gold: "king penguin with a crown" },
  teddies: { label: "Teddies", pieces: ["pocket teddy", "teddy bear", "giant teddy"], gold: "teddy with a golden bow" },
  ducks: { label: "Rubber ducks", pieces: ["mini duck", "rubber duck", "giant duck"], gold: "golden duck" },
  animals: { label: "Animals", pieces: ["mouse", "cat", "elephant"], gold: "golden elephant" },
  presents: { label: "Christmas presents", pieces: ["small present", "present", "huge present"], gold: "golden present" },
  snowmen: { label: "Snowmen", pieces: ["snowball", "snowman", "giant snowman"], gold: "snowman in a golden hat" },
  baubles: { label: "Baubles", pieces: ["small bauble", "bauble", "giant bauble"], gold: "golden bauble" },
  blocks: { label: "Blocks", pieces: ["small block", "block", "heavy block"], gold: "gold block" },
  books: { label: "Books", pieces: ["paperback", "hardback", "encyclopaedia"], gold: "golden dictionary" },
  fruit: { label: "Fruit", pieces: ["pair of cherries", "apple", "watermelon"], gold: "golden pineapple" },
  cakes: { label: "Cakes", pieces: ["cupcake", "slice of cake", "wedding cake"], gold: "golden cake" },
  luggage: { label: "Luggage", pieces: ["backpack", "suitcase", "trunk"], gold: "gold-trimmed trunk" },
  gym: { label: "Gym weights", pieces: ["dumbbell", "kettlebell", "barbell"], gold: "golden barbell" },
  treasure: { label: "Treasure", pieces: ["bag of coins", "treasure chest", "huge treasure chest"], gold: "gold bar" },
  space: { label: "Space", pieces: ["asteroid", "moon", "planet"], gold: "shooting star" },
  gems: { label: "Gems", pieces: ["gem", "crystal", "crystal cluster"], gold: "gold nugget" },
  sports: { label: "Sports balls", pieces: ["ping-pong ball", "football", "bowling ball"], gold: "golden football" },
  cogs: { label: "Cogs", pieces: ["small cog", "cog", "giant cog"], gold: "golden cog" },
};
export const THEME_GROUPS = [
  ["Animals and toys", ["penguins", "teddies", "ducks", "animals"]],
  ["Seasonal", ["presents", "snowmen", "baubles"]],
  ["Everyday", ["blocks", "books", "fruit", "cakes", "luggage", "gym"]],
  ["Adventure", ["treasure", "space", "gems", "sports", "cogs"]],
];
export const THEME_ORDER = THEME_GROUPS.flatMap(g => g[1]);
export const aOrAn = w => (/^[aeiou]/i.test(w) && !/^(uni|eu|one)/i.test(w) ? "an " : "a ") + w;
export function pieceName(theme, tier, golden) {
  const m = THEME_META[theme] || THEME_META.blocks;
  return golden ? m.gold : m.pieces[tier] || m.pieces[1];
}

// Tip point: how much heavier one side must be before it tips. Grows with the class so a bout lasts a few questions.
export function autoTip(nL, nR) {
  const avg = Math.max(1, (nL + nR) / 2);
  return Math.max(6, Math.round(avg * 1.7));
}

// Accept Last One Standing / Weakest Link Builder sets (3 options) and Rapidiom multiple-choice questions (2–4 options).
export function normaliseQuestion(q) {
  if (!q || typeof q !== "object") return null;
  if (q.format && q.format !== "choice") return null;
  const options = Array.isArray(q.options) ? q.options.map(o => String(o == null ? "" : o).trim()) : [];
  if (!q.prompt || options.length < 2 || options.length > 4 || options.some(o => !o)) return null;
  const answer = Number(q.answer);
  if (!(answer >= 0 && answer < options.length)) return null;
  return { qtype: q.qtype || "mc", prompt: String(q.prompt).trim(), sub: q.sub ? String(q.sub).trim() : "", options, answer, explanation: q.explanation ? String(q.explanation).trim() : "" };
}
export function usableQuestions(g) { return (g && Array.isArray(g.questions) ? g.questions : []).map(normaliseQuestion).filter(Boolean); }
export function validateGame(g) {
  if (!g || !Array.isArray(g.questions) || !g.questions.length) return ["The game has no questions."];
  const n = usableQuestions(g).length;
  if (!n) return ["None of these questions are multiple choice, so See-Saw can't use them."];
  return [];
}

const shuffle = a => { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
export { shuffle };

// Shuffle the options for play; the answer key stays on the teacher's computer. Answers are 1-based.
export function prepare(q) {
  const opts = q.options.map((text, i) => ({ text, correct: i === q.answer }));
  const order = shuffle(opts);
  return Object.assign({}, q, { _options: order.map(o => o.text), _answer: order.findIndex(o => o.correct) + 1 });
}

// Pick the questions for one game, without repeats, in a random order.
export function pickQuestions(qs, n) { return shuffle(qs).slice(0, Math.max(1, Math.min(n, qs.length))); }

// The golden question: one random question, not the first and not one of the heavy final questions.
export function goldenIndex(n, heavyFinal) {
  const last = heavyFinal ? n - 4 : n - 1;
  if (last < 1) return n > 1 ? 1 + Math.floor(Math.random() * (n - 1)) : -1;
  return 1 + Math.floor(Math.random() * last);
}
export const isHeavy = (i, n, heavyFinal) => heavyFinal && n >= 6 && i >= n - 3;

// Random, balanced teams.
export function drawTeams(uids) {
  const order = shuffle(uids), out = { L: [], R: [] };
  const first = Math.random() < 0.5 ? "L" : "R";
  order.forEach((u, i) => out[i % 2 === 0 ? first : other(first)].push(u));
  return out;
}
// A late arrival joins the smaller team (a random one if they're level).
export function teamForLateJoiner(nL, nR) { return nL < nR ? "L" : nR < nL ? "R" : (Math.random() < 0.5 ? "L" : "R"); }

// Uneven teams: as many random players from the smaller team as the size gap have their answer count double.
export function pickDoubles(teamUids) {
  const gap = teamUids.L.length - teamUids.R.length;
  if (!gap) return [];
  const small = gap > 0 ? teamUids.R : teamUids.L;
  return shuffle(small).slice(0, Math.min(Math.abs(gap), small.length));
}

// Within each team, the fastest third of correct answers send heavy pieces, the middle third medium, the rest small.
export function tierFor(rank, count) { return 2 - Math.min(2, Math.floor(rank * 3 / Math.max(1, count))); }
export function weightOf(tier, { golden, heavy, dbl } = {}) { return BASE[tier] * (golden ? 3 : 1) * (heavy ? 2 : 1) * (dbl ? 2 : 1); }

// answers: { uid: {v, t} } ; team: uid -> 'L'|'R' ; correct: 1-based answer
// Returns the drops (in the order they were answered) and each player's result.
export function scoreQuestion(answers, team, correct, mods) {
  const res = {}, byTeam = { L: [], R: [] };
  for (const [uid, a] of Object.entries(answers || {})) {
    const t = team[uid]; if (!t) continue;
    const ok = Number(a && a.v) === correct;
    res[uid] = { v: Number(a.v), ok, t: a.t };
    if (ok) byTeam[t].push(uid);
  }
  const drops = [];
  for (const side of ["L", "R"]) {
    const list = byTeam[side].sort((a, b) => res[a].t - res[b].t);
    list.forEach((uid, rank) => {
      const tier = tierFor(rank, list.length), dbl = !!(mods.dbl && mods.dbl[uid]);
      const w = weightOf(tier, { golden: mods.golden, heavy: mods.heavy, dbl });
      Object.assign(res[uid], { tier, w, dbl });
      drops.push({ uid, from: side, onto: other(side), tier, w, dbl, t: res[uid].t });
    });
  }
  drops.sort((a, b) => a.t - b.t);
  return { res, drops, correct: { L: byTeam.L.length, R: byTeam.R.length } };
}

// End of game. The unfinished bout goes to the lighter side (if the plank isn't level); then most bouts wins;
// a tie goes to the team that sent more weight.
export function finalResult(score, load, sent) {
  const s = { ...score }; let lastBout = null;
  if (load && (load.L || load.R) && load.L !== load.R) { lastBout = load.L < load.R ? "L" : "R"; s[lastBout]++; }
  let winner = s.L > s.R ? "L" : s.R > s.L ? "R" : null, how = "bouts";
  if (!winner) { if ((sent.L || 0) !== (sent.R || 0)) { winner = sent.L > sent.R ? "L" : "R"; how = "weight"; } else how = "draw"; }
  return { score: s, winner, how, lastBout };
}
