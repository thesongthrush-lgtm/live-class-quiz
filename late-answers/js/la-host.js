// Late Answers, TV side. Lives under the shared games/{code} database path, so no extra rules are needed:
// both writing and voting run as phase "question" (what the rules check), told apart by `stage`.
import { el, clean, makeCode, shuffle, pick, storageGet, storageSet } from "../../js/common.js?v=20261226155128";
import { playMusic, stopMusic, duckMusic, audioPrefs, setPref } from "../../js/audio.js?v=20261226155128";
import { fx } from "./la-audio.js?v=20261226155128";
import { QUESTIONS } from "./la-questions.js?v=20261226155128";

const MAX = 10, ROUNDS = 10, WRITE = 75, VOTE = 45, GRACE = 1700;
const app = document.getElementById("app"), over = document.getElementById("over");
let G = null, net = null, raw = {}, off = null, bots = [], lastGo = 0, primary = null, rendered = "", closing = false;

const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const active = () => Object.values(G.P).filter(p => !p.out);
const ranked = () => active().sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
const dbl = () => G.round === ROUNDS;
const joinUrl = () => new URL("./?g=" + G.code, location.href).href;

// ---------------------------------------------------------------- start / resume
function home(msg) {
  const s = storageGet("la.session", null);
  const canResume = s && Date.now() - s.savedAt < 6 * 3600e3;
  primary = null; stopMusic();
  app.replaceChildren(el("div", { class: "lobby", style: { gridTemplateColumns: "1fr" } }, el("div", null,
    el("h1", null, "Late Answers"),
    el("p", null, "Ten questions. Everyone answers on their phone, then votes for the best one."),
    msg ? el("p", { class: "msg" }, msg) : null)),
  el("div", { class: "bar" }, el("div", { class: "fill" }),
    el("button", { onclick: () => open(true) }, "Try it with pretend players"),
    canResume ? el("button", { onclick: () => resume(s) }, `Carry on with game ${s.code}`) : null,
    el("button", { class: "go", onclick: () => open(false) }, "New game")));
}
async function live() {
  const m = await import("../../js/net-firebase.js?v=20261226155128");
  return Promise.race([m.hostNet(window.FIREBASE_CONFIG), new Promise((_, r) => setTimeout(() => r(new Error("no connection")), 9000))]);
}
async function open(test) {
  app.querySelectorAll("button").forEach(b => { b.disabled = true; });
  try {
    let l = null;
    try { l = await live(); } catch (e) { if (!test) throw e; }
    let hub = null;
    if (test) {
      const m = await import("../../seesaw/js/ss-net.js?v=20261226155128");
      hub = new m.SimHub(); net = l ? m.hybridHost(l, hub) : hub.hostApi();
    } else net = l;
    let code = makeCode(4), g = 0;
    while (l && !(await l.codeFree(code)) && g++ < 5) code = makeCode(4);
    G = { code, test, phones: !!l, phase: "lobby", round: 0, k: 0, P: {}, alias: {}, answers: [], shown: 0, votes: {}, hall: [] };
    await net.createGame(code);
    begin();
    if (hub) { const { makeBots } = await import("./la-bots.js?v=20261226155128"); bots = makeBots(hub, 5); bots.forEach((b, i) => setTimeout(() => b.join(), 500 + i * 500)); }
  } catch (e) { console.error(e); G = null; home("Couldn't connect. Check the laptop's internet connection, then try again."); }
}
async function resume(s) {
  try {
    net = await live();
    if (!(await net.resumeGame(s.code))) throw new Error("gone");
    G = s; begin();
    if (G.phase === "write" || G.phase === "vote") watch();
  } catch (e) { console.error(e); G = null; storageSet("la.session", null); home("That game can't be reopened. Start a new one."); }
}
function begin() { net.onPlayers(onPlayers); sync(); }

// ---------------------------------------------------------------- players
function onPlayers(list) {
  if (!G) return;
  let changed = false;
  const byJoin = Object.entries(list).sort((a, b) => (a[1].joined || 0) - (b[1].joined || 0));
  for (const [uid, v] of byJoin) {
    if (v.kicked || G.alias[uid] || !v.name || !v.emoji) continue;
    const name = clean(v.name, 16) || "Guest";
    const same = Object.values(G.P).find(p => !p.out && p.name.toLowerCase() === name.toLowerCase());
    if (same && v.emoji === "same") {           // the same person on another phone or browser: keep their score
      G.alias[uid] = same.id; net.setFeedback(uid, { full: null, name: same.name }); sendOwn(same.id); changed = true; continue;
    }
    if (active().length >= MAX) { net.setFeedback(uid, { full: true }); continue; }
    let n = name, i = 2;
    while (Object.values(G.P).some(p => !p.out && p.name.toLowerCase() === n.toLowerCase())) n = `${name.slice(0, 13)} ${i++}`;
    G.alias[uid] = uid; G.P[uid] = { id: uid, name: n, score: 0 };
    net.setFeedback(uid, { full: null, name: n }); fx("in"); changed = true;
  }
  if (changed) sync();
}
function drop(id) {
  G.P[id].out = true;
  for (const [uid, pid] of Object.entries(G.alias)) if (pid === id) net.updatePlayer(uid, { kicked: true });
  sync(); if (over.firstChild) panel(); check();
}
function sendOwn(pid) {
  const a = G.answers.find(x => x.pid === pid);
  for (const [uid, p] of Object.entries(G.alias)) if (p === pid) net.setFeedback(uid, { own: a ? a.id : null });
}

// ---------------------------------------------------------------- questions
function unused() {
  const used = storageGet("la.used", []), pool = QUESTIONS.filter(q => !used.includes(q));
  if (pool.length) return pool;
  storageSet("la.used", G.q ? [G.q] : []);          // all 50 played: start the bank again
  return QUESTIONS.filter(q => q !== G.q);
}
function draw(chosen) {
  const q = chosen || pick(unused());
  storageSet("la.used", [...storageGet("la.used", []), q]);
  return q;
}
// Pick the next question from the ones not played yet, in place of a random one.
function chooser(same) {
  over.replaceChildren(el("div", { class: "panel choose", role: "dialog", "aria-label": "Choose a question" },
    el("div", { class: "head" }, el("h2", null, "Choose a question"),
      el("button", { onclick: () => { over.replaceChildren(); ask(same); } }, "Surprise us"),
      el("button", { onclick: () => over.replaceChildren() }, "Back")),
    el("div", { class: "picks" }, unused().map(q => el("button", { onclick: () => { over.replaceChildren(); ask(same, q); } }, q)))));
}
function ask(same, chosen) {
  if (!same) G.round++;
  Object.assign(G, { phase: "write", q: draw(chosen), qKey: `a${++G.k}`, deadline: net.now() + WRITE * 1000, answers: [], shown: 0, votes: {}, res: null });
  watch(); fx("question"); sync();
}
function watch() {
  if (off) off(); raw = {}; closing = false;
  const key = G.qKey;
  off = net.onAnswers(key, v => { if (!G || G.qKey !== key) return; const n = inSet().size; raw = v; if (inSet().size > n) fx("in"); paint(); check(); });
}
function inSet() {
  const s = new Set();
  for (const [uid, r] of Object.entries(raw)) { const p = G.P[G.alias[uid]]; if (p && !p.out && r && clean(r.v, 100)) s.add(p.id); }
  return s;
}
function check() {
  if (!G || closing || !["write", "vote"].includes(G.phase)) return;
  const a = active();
  if (a.length && a.every(p => inSet().has(p.id))) { closing = true; const k = G.qKey; setTimeout(() => G && G.qKey === k && shut(), 700); }
}
function hurry() { G.deadline = Math.min(G.deadline, net.now() + 800); sync(); }     // phones send whatever is typed
function more() { G.deadline = Math.max(G.deadline, net.now()) + 20000; sync(); }

function shut() {
  if (G.phase === "write") {
    const seen = new Set(), list = [];
    for (const [uid, r] of Object.entries(raw)) {
      const p = G.P[G.alias[uid]], text = clean(r && r.v, 100);
      if (p && !p.out && text && !seen.has(p.id)) { seen.add(p.id); list.push({ text, pid: p.id }); }
    }
    G.answers = shuffle(list).map((a, i) => ({ ...a, id: `${G.qKey}n${i + 1}` }));
    G.phase = "reveal"; G.shown = 0;
    Object.keys(G.P).forEach(sendOwn);
  } else if (G.phase === "vote") {
    G.votes = {};
    for (const [uid, r] of Object.entries(raw)) {
      const p = G.P[G.alias[uid]], a = G.answers.find(x => r && x.id === r.v);
      if (p && !p.out && a && a.pid !== p.id) G.votes[p.id] = a.id;
    }
    G.phase = "voted";
  } else return;
  if (off) { off(); off = null; }
  fx(G.phase === "voted" ? "drumroll" : "time"); sync();
}
function reveal() { G.shown++; fx("card"); sync(); }
function openVote() { Object.assign(G, { phase: "vote", qKey: `v${++G.k}`, deadline: net.now() + VOTE * 1000 }); watch(); sync(); }
function results() {
  const lone = G.answers.length === 1;
  const res = G.answers.map(a => ({ ...a, name: G.P[a.pid].name, votes: lone ? 1 : Object.values(G.votes).filter(v => v === a.id).length }));
  res.forEach(r => { r.pts = r.votes * (dbl() ? 2 : 1); G.P[r.pid].score += r.pts; });
  res.sort((a, b) => b.votes - a.votes);
  const best = res.length ? res[0].votes : 0;
  res.forEach(r => { r.win = best > 0 && r.votes === best; });
  G.res = res; G.phase = "results";
  if (best) { G.hall.push({ q: G.q, wins: res.filter(r => r.win).map(r => ({ text: r.text, name: r.name })) }); fx("rimshot"); }
  sync();
}
function finish() { if (off) { off(); off = null; } closing = false; G.phase = "final"; over.replaceChildren(); fx("applause"); sync(); }
function again() {
  for (const p of Object.values(G.P)) p.score = 0;
  Object.assign(G, { phase: "lobby", round: 0, hall: [], answers: [], res: null, shown: 0 }); sync();
}

// ---------------------------------------------------------------- what the phones see (never who wrote what, until the votes are shown)
function pub() {
  const s = { phase: "wait", stage: G.phase, round: G.round, names: active().map(p => p.name) };
  if (G.q && G.round) s.q = G.q;
  if (G.phase === "write") Object.assign(s, { phase: "question", qKey: G.qKey, deadline: G.deadline });
  if (G.phase === "vote") Object.assign(s, { phase: "question", qKey: G.qKey, deadline: G.deadline, opts: G.answers.map(a => ({ id: a.id, text: a.text })) });
  if (G.phase === "results") s.res = G.res.map(r => ({ id: r.id, votes: r.votes, win: r.win, pts: r.pts }));
  if (["results", "final", "fame"].includes(G.phase)) s.table = ranked().map(p => ({ name: p.name, score: p.score }));
  return s;
}
function sync() {
  net.setState(pub());
  if (!G.test) storageSet("la.session", G.phase === "fame" ? null : { ...G, savedAt: Date.now() });
  const m = { lobby: "laLobby", write: "laWrite", reveal: "laLobby", vote: "laWrite", final: "laLobby", fame: "laLobby" }[G.phase];
  if (m) playMusic(m); else stopMusic(0.5);
  duckMusic(G.phase === "reveal");                  // quieter while answers are read out
  paint();
}

// ---------------------------------------------------------------- drawing
const size = (t, big) => (t.length > 75 ? 0.62 : t.length > 45 ? 0.76 : 1) * big + "rem";
const cue = (label, text, foot, deal) => el("div", { class: "cue" + (deal ? " deal" : "") }, el("small", null, label), el("div", { class: "big", style: { fontSize: size(text, 3.9), overflowWrap: "anywhere" } }, text), foot instanceof Node ? foot : el("div", null, foot || ""));
const btn = (t, fn, go) => { const act = () => { const n = Date.now(); if (n - lastGo < 350) return; lastGo = n; fn(); }; if (go) primary = act; return el("button", { class: go ? "go" : null, onclick: act }, t); };
const bar = (fill, ...b) => el("div", { class: "bar" }, el("div", { class: "fill" }, fill), ...b, el("button", { "aria-label": "Players and settings", onclick: panel }, "Menu"));
const top = () => el("div", { class: "top" }, el("span", null, `Question ${G.round} of ${ROUNDS}`, dbl() ? el("b", null, "  Double points") : null), el("span", null, G.phones ? `Join late: code ${G.code}` : "Practice game"));
const quest = () => el("h1", { class: "quest", style: { fontSize: G.q.length > 48 ? "2.7rem" : null } }, G.q);
const chips = done => el("div", { class: "chips" }, active().map(p => el("span", { class: "chip" + (done && done.has(p.id) ? " in" : "") }, p.name)));
function qr() {
  const box = el("div", { class: "qr" });
  if (G.phones && window.QRCode) new QRCode(box, { text: joinUrl(), width: 600, height: 600, correctLevel: QRCode.CorrectLevel.M });
  return el("div", { class: "qrcard" }, G.phones ? [box, "Scan to join, or enter the code", el("div", { class: "code" }, G.code)] : "Phones can't join: there's no internet connection. The pretend players still work.");
}
const secs = () => Math.max(0, Math.ceil((G.deadline - net.now()) / 1000));
const timer = () => el("div", { class: "timer" + (secs() <= 10 ? " low" : "") }, secs());

function paint() {
  primary = null;
  const fresh = `${G.phase}${G.qKey}${G.shown}`, deal = fresh !== rendered; rendered = fresh;
  const n = active().length, out = [];
  const skip = btn("Skip question", () => ask(true));
  if (G.phase === "lobby") {
    out.push(el("div", { class: "lobby" }, el("div", null, el("h1", null, "Late Answers"), el("p", null, n ? `${plural(n, "guest")} in the studio. Up to ${MAX} can play.` : "Scan the code with your phone and put in your name. There's nothing to install."), chips()), qr()),
      bar(n < 3 ? "You need at least three players." : "", audioPrefs().music && audioPrefs().sfx ? null : btn("Sound is off: turn it on", () => { setPref("music", true); setPref("sfx", true); paint(); }), n >= 3 ? btn("Choose the question", () => chooser(false)) : null, n >= 3 ? btn("Start the show", () => ask(), true) : null));
  } else if (G.phase === "write") {
    const s = inSet();
    out.push(top(), quest(), el("div", { class: "mid centre" }, timer(), chips(s)), bar(`${s.size} of ${n} answers in`, skip, btn("+20 seconds", more), btn("Time's up", hurry, true)));
  } else if (G.phase === "reveal") {
    const t = G.answers.length, k = G.shown, left = t - k, a = G.answers[k - 1];
    out.push(top(), quest());
    if (!t) out.push(el("div", { class: "mid centre" }, el("h2", { style: { fontSize: "3rem" } }, "Nobody had an answer for that one.")), bar("", btn("Choose the question", () => chooser(true)), btn("Try another question", () => ask(true), true)));
    else {
      out.push(el("div", { class: "cards" }, k ? cue(`Answer ${k}`, a.text, left ? `${left} more to come` : "That's all of them", deal) : cue("", plural(t, "answer"), "Ready when you are")));
      const from = Math.max(0, k - 5);
      out.push(bar(el("div", { class: "prev" }, G.answers.slice(from, Math.max(0, k - 1)).map((x, i) => el("div", null, el("span", { class: "num" }, from + i + 1), x.text))),
        skip, left ? btn(k ? "Next answer" : "First answer", reveal, true) : t > 1 ? btn("Open the voting", openVote, true) : btn("Show the winner", results, true)));
    }
  } else if (G.phase === "vote" || G.phase === "voted") {
    const s = G.phase === "vote" ? inSet() : null, half = Math.ceil(G.answers.length / 2), tight = G.answers.some(a => a.text.length > 60);
    out.push(top(), quest(), el("div", { class: "mid list", style: { gridTemplateRows: `repeat(${half}, auto)`, gridTemplateColumns: half < 2 ? "1fr 1fr" : null } }, G.answers.map((a, i) => el("div", { class: "item", style: { fontSize: tight ? "1.2rem" : null } }, el("span", { class: "n" }, i + 1), a.text))),
      s ? bar(el("span", null, el("span", { class: "num sec" }, secs()), `Vote on your phone. ${s.size} of ${n} votes in`), btn("+20 seconds", more), btn("Close the voting", hurry, true)) : bar("The votes are in.", btn("And the winner is…", results, true)));
  } else if (G.phase === "results") {
    const w = G.res.filter(r => r.win), rest = G.res.filter(r => !r.win);
    const one = w.length === 1;
    const left = !w.length ? cue("", "Nobody voted.", "No points this time") : one
      ? cue("Best answer", w[0].text, el("div", { class: "by" }, `${w[0].name}: ${plural(w[0].votes, "vote")}${dbl() ? `, ${w[0].pts} points` : ""}`), deal)
      : el("div", { class: "rows" }, el("h2", { style: { fontSize: "2rem" } }, "A dead heat"), w.map(r => el("div", { class: "item" }, el("div", null, el("div", null, r.text), el("small", { style: { color: "var(--red)" } }, `${r.name}: ${plural(r.votes, "vote")}`)))));
    out.push(top(), quest(), el("div", { class: "mid res" }, left, el("div", { class: "rows" + (rest.length > 5 ? " many" : "") }, rest.map(r => el("div", { class: "row" }, el("span", null, el("i", null, r.name), el("span", { class: "one", style: { display: "block" } }, r.text)), el("b", null, r.votes))))),
      bar(el("div", { class: "scores" }, ranked().map(p => el("div", null, el("span", { class: "one" }, p.name), el("b", null, p.score)))),
        G.round < ROUNDS ? btn("Choose", () => chooser(false)) : null,
        G.round < ROUNDS ? btn(G.round === ROUNDS - 1 ? "Final question" : "Next question", () => ask(), true) : btn("Final scores", finish, true)));
  } else if (G.phase === "final") {
    const r = ranked(), best = r.length ? r[0].score : 0, w = r.filter(p => p.score === best);
    out.push(el("h1", { class: "quest" }, best ? (w.length > 1 ? "Tonight's joint winners" : "Tonight's winner") : "Nobody scored. Remarkable."),
      el("div", { class: "mid res" }, el("div", { class: "cue deal" }, el("small", null, "Top of the bill"), el("div", { class: "big", style: { fontSize: w.length > 2 ? "2.4rem" : "4.4rem" } }, best ? w.map(p => p.name).join(" and ") : "No one"), el("div", { class: "by" }, plural(best, "point"))),
        el("div", { class: "rows" }, r.filter(p => !best || p.score !== best).map(p => el("div", { class: "row", style: { fontSize: "1.4rem" } }, el("span", null, p.name), el("b", null, p.score))))),
      bar("", G.hall.length ? btn("Hall of fame", () => { G.phase = "fame"; sync(); }, true) : btn("Play again", again, true)));
  } else if (G.phase === "fame") {
    const lines = G.hall.length;
    out.push(el("h1", { class: "quest", style: { top: "2rem" } }, "Hall of fame"),
      el("div", { class: "fame", style: lines < 3 ? { gridTemplateColumns: "1fr" } : null }, G.hall.map(h => el("div", { class: "frame" }, el("small", null, el("span", { class: "one" }, h.q), el("em", { class: "one" }, h.wins.map(x => x.name).join(", "))), h.wins.slice(0, 2).map(x => el("strong", { class: h.wins.length > 1 ? "one" : "clamp" }, x.text))))),
      bar("Same players, ten new questions?", btn("Play again", again, true)));
  }
  document.body.dataset.phase = G.phase;
  app.replaceChildren(...out);
}
function panel() {
  const full = document.fullscreenElement, snd = audioPrefs();
  let sure = false;
  const end = el("button", { onclick: e => { if (!sure) { sure = true; e.target.textContent = "Tap again to end the game"; } else finish(); } }, "End the game now");
  over.replaceChildren(el("div", { class: "panel", role: "dialog", "aria-label": "Players and settings" }, qr(), el("div", null,
    el("h2", null, "Players"),
    el("ul", null, ranked().map(p => el("li", null, el("span", null, `${p.name}: ${p.score}`), el("button", { onclick: () => drop(p.id) }, "Remove")))),
    el("div", { class: "acts" },
      el("button", { class: "go", onclick: () => over.replaceChildren() }, "Back to the game"),
      el("button", { onclick: () => { setPref("music", !snd.music); panel(); } }, snd.music ? "Turn music off" : "Turn music on"),
      el("button", { onclick: () => { setPref("sfx", !snd.sfx); panel(); } }, snd.sfx ? "Turn effects off" : "Turn effects on"),
      el("button", { onclick: () => { (full ? document.exitFullscreen() : document.documentElement.requestFullscreen()).then(panel).catch(() => {}); } }, full ? "Leave full screen" : "Full screen"),
      ["write", "reveal"].includes(G.phase) ? el("button", { onclick: () => chooser(true) }, "Swap this question") : null,
      !["lobby", "final", "fame"].includes(G.phase) ? end : null))));
}

setInterval(() => {
  if (!G || !["write", "vote"].includes(G.phase)) return;
  const s = secs(), t = app.querySelector(".timer, .sec");
  if (t && t.textContent !== String(s)) { t.textContent = s; t.classList.toggle("low", s <= 10); if (s > 0 && s <= 5 && !closing) fx("tick"); }
  if (!closing && net.now() > G.deadline + GRACE) { closing = true; shut(); }
}, 200);
document.addEventListener("keydown", e => {
  if (e.key === "Escape") return over.replaceChildren();
  if (over.firstChild || !primary || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  const onBtn = e.target.closest && e.target.closest("button");
  if (e.key === "ArrowRight" || e.key === "PageDown" || (!onBtn && (e.key === " " || e.key === "Enter"))) { e.preventDefault(); primary(); }
});
home();
