// See-Saw: teacher / TV screen and game engine.
// Two random teams answer the same question on their phones. Every correct answer drops a piece onto the other
// team's side (faster answers send heavier pieces). When one side gets too heavy it tips, its pieces fall off and
// the other team wins the bout. Most bouts at the end wins.
import { el, clean, makeCode, decodeGame, storageGet, storageSet } from "../../js/common.js?v=20261218101133";
import { playMusic, stopMusic, sfx, audioPrefs, setPref, unlock, duckMusic, setIntensity } from "../../js/audio.js?v=20261218101133";
import "./ss-audio.js";
import { confetti as domConfetti } from "../../js/fx.js?v=20261218101133";
import { SimHub, makeBots, hybridHost } from "./ss-net.js?v=20261218101133";
import { mountPlayer } from "./ss-player.js?v=20261218101133";
import * as R from "./ss-rules.js?v=20261218101133";
import { createScene } from "./ss-scene.js?v=20261218101133";
import { SAMPLES } from "../../weakest-link/js/wl-samples.js?v=20261218101133";

const app = document.getElementById("app");
const stageEl = document.getElementById("stage");
const CONFIG = window.FIREBASE_CONFIG || null;
const BUILDER_URL = "https://claude.ai/artifact/NvE93kWJjYKajB2S8GdKAh";
const DROP_GAP = 240, REVEAL_MS = 1500, NEXT_SECS = 5;
const T = R.TEAMS;

let G = null, pending = null, tick = null, scene = null, attract = null;

// ============================================================ the 3D scene
function ensureScene() {
  if (scene) return scene;
  if (!window.THREE || !window.CANNON) { stageEl.append(el("p", { class: "nogl" }, "The 3D engine couldn't load. Check the internet connection and reload.")); return null; }
  try {
    scene = createScene(stageEl, {
      onLand: info => onLand(info),
      onTip: (loser, load) => onTip(loser, load),
      onReset: () => onReset(),
      sound: () => { const p = audioPrefs(); return { on: p.sfx, vol: p.vol }; },
    }, { theme: storageGet("ss.lastTheme", "penguins") });
    scene.setLite(!!settingsPrefs().lite);
  } catch (e) { console.error(e); stageEl.append(el("p", { class: "nogl" }, "This computer couldn't start the 3D graphics. Try another browser (Chrome or Edge).")); scene = null; }
  return scene;
}
// While the setup screen is open, pieces drop now and then so the scene feels alive.
function startAttract() {
  stopAttract();
  if (!scene) return;
  scene.setThreshold(999); scene.clear();
  let side = "L";
  attract = setInterval(() => {
    if (G || !scene) return stopAttract();
    if (scene.pieceCount() > 14) scene.clear();
    scene.drop(side, Math.floor(Math.random() * 3), {});
    side = R.other(side);
  }, 1700);
}
function stopAttract() { if (attract) clearInterval(attract); attract = null; }

// ============================================================ full screen + misc
const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
function toggleFS() {
  const d = document.documentElement;
  if (!fsEl()) { const f = d.requestFullscreen || d.webkitRequestFullscreen; if (f) Promise.resolve(f.call(d)).catch(() => {}); }
  else { const f = document.exitFullscreen || document.webkitExitFullscreen; if (f) Promise.resolve(f.call(document)).catch(() => {}); }
}
const fsLabel = () => fsEl() ? "🗗 Exit full screen" : "⛶ Full screen";
const fsButton = () => el("button", { class: "btn ghost sm fsbtn", title: "Full screen (F)", text: fsLabel(), onclick: toggleFS });
["fullscreenchange", "webkitfullscreenchange"].forEach(ev => document.addEventListener(ev, () => document.querySelectorAll(".fsbtn").forEach(b => { b.textContent = fsLabel(); })));

// ============================================================ setup
async function init() {
  ensureScene();
  const m = location.hash.match(/game=([^&]+)/);
  if (m) {
    try {
      const g = await decodeGame(decodeURIComponent(m[1]));
      const errs = R.validateGame(g); if (errs.length) throw new Error(errs[0]);
      pending = saveGame(g);
      history.replaceState(null, "", location.pathname);
    } catch (e) { toast("That game link couldn't be read: " + e.message); }
  }
  renderSetup();
}

const savedGames = () => storageGet("ss.games", []);
function saveGame(g) {
  const list = savedGames();
  g.id = g.id || ("s" + Date.now().toString(36));
  const entry = { id: g.id, title: g.title || "Untitled game", level: g.level || "", n: R.usableQuestions(g).length, savedAt: Date.now(), game: g };
  const i = list.findIndex(x => x.id === g.id);
  if (i >= 0) list[i] = entry; else list.unshift(entry);
  storageSet("ss.games", list.slice(0, 60));
  return g;
}
// Question sets the other games on this site have already saved on this computer.
function otherSets() {
  const out = [];
  for (const e of storageGet("wl.games", [])) if (e && e.game) { const n = R.usableQuestions(e.game).length; if (n) out.push({ src: "Last One Standing", id: "wl:" + e.id, title: e.title, level: e.level, n, game: e.game }); }
  for (const e of storageGet("lq.games", [])) if (e && e.game) { const n = R.usableQuestions(e.game).length; if (n >= 4) out.push({ src: "Rapidiom", id: "lq:" + e.id, title: e.title, level: e.level, n, game: e.game }); }
  return out;
}
const settingsPrefs = () => Object.assign({}, R.DEFAULTS, storageGet("ss.settings", {}));
const field = (label, input, note) => el("label", { class: "field" }, el("span", null, label, note ? el("small", { class: "muted" }, note) : null), input);
const brand = () => el("h1", { class: "brand" }, el("span", { class: "logo" }, "⚖️"), el("b", null, "See-Saw"));

function themeSelect(value, onchange) {
  return el("select", { onchange: e => onchange(e.target.value) },
    el("option", { value: "random", selected: value === "random" }, "🎲 Random"),
    ...R.THEME_GROUPS.map(([g, ids]) => el("optgroup", { label: g }, ...ids.map(id => el("option", { value: id, selected: id === value }, R.THEME_META[id].label)))));
}

function renderSetup() {
  stopTick(); stopMusic(); closeModal();
  document.body.dataset.view = "setup";
  app.textContent = "";
  ensureScene(); if (scene) { scene.setInsets(0, 0); scene.setHold(false); startAttract(); }
  const sp = settingsPrefs();
  const games = savedGames(), others = otherSets();
  const session = storageGet("ss.session", null);

  const fileIn = el("input", { type: "file", accept: ".json,application/json", hidden: true, onchange: async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const g = JSON.parse(await f.text()); const errs = R.validateGame(g); if (errs.length) throw new Error(errs[0]); pending = saveGame(g); renderSetup(); }
    catch (err) { toast("Couldn't load that file: " + err.message); }
  } });
  const pasteBox = el("textarea", { rows: 2, placeholder: "…or paste a game code from the builder here" });
  const pasteBtn = el("button", { class: "btn ghost sm", text: "Load pasted code", onclick: async () => {
    const t = pasteBox.value.trim(); if (!t) return;
    try {
      const raw = t.includes("game=") ? decodeURIComponent(t.split("game=")[1]) : t;
      const g = raw.startsWith("{") ? JSON.parse(raw) : await decodeGame(raw);
      const errs = R.validateGame(g); if (errs.length) throw new Error(errs[0]);
      pending = saveGame(g); renderSetup();
    } catch (err) { toast("That code couldn't be read: " + err.message); }
  } });

  const usable = pending ? R.usableQuestions(pending).length : 0;
  const chosen = pending ? el("div", { class: "chosen" },
    el("div", null, el("div", { class: "eyebrow" }, "Ready to play"), el("h3", null, pending.title || "Untitled game"),
      el("p", { class: "muted small" }, `${pending.level ? pending.level + " · " : ""}${usable} multiple-choice questions`)),
    el("button", { class: "btn ghost sm", text: "Change", onclick: () => { pending = null; renderSetup(); } })) : null;

  const item = (e, src) => el("div", { class: "gitem" + (pending && pending.id === (e.game && e.game.id) ? " sel" : "") },
    el("div", null, el("b", null, e.title || "Untitled"), src ? el("span", { class: "pill" }, src) : null, el("div", { class: "muted small" }, `${e.level ? e.level + " · " : ""}${e.n} questions`)),
    el("div", { class: "row" },
      el("button", { class: "btn sm", text: "Choose", onclick: () => { pending = e.game; renderSetup(); } }),
      !src ? el("button", { class: "btn ghost sm", text: "🗑", title: "Delete", onclick: () => confirmBox(`Delete “${e.title}” from this computer?`, "Delete", () => { storageSet("ss.games", savedGames().filter(x => x.id !== e.id)); if (pending && pending.id === e.id) pending = null; renderSetup(); }) }) : null));
  const list = el("div", { class: "glist" });
  if (!games.length && !others.length) list.append(el("p", { class: "muted small" }, "No question sets on this computer yet. Create one with AI, or try the sample."));
  games.forEach(e => list.append(item(e)));
  others.forEach(e => list.append(item(e, e.src)));

  const num = (v, min, max) => el("input", { type: "number", min, max, value: v });
  const nQ = el("select", null, ...[6, 8, 10, 12, 15, 18, 20, 25, 30].map(n => el("option", { value: n, selected: n === sp.nQ }, `${n} questions`)));
  const secs = num(sp.answerSecs, 8, 90);
  let themeVal = sp.theme;
  const theme = themeSelect(themeVal, v => { themeVal = v; if (scene && v !== "random") scene.setTheme(v); });
  const tip = el("select", null, el("option", { value: 0, selected: !sp.tip }, "Automatic (from the class size)"), ...[6, 8, 10, 12, 14, 16, 18, 20, 24, 30].map(n => el("option", { value: n, selected: sp.tip === n }, `${n} kg`)));
  const cb = v => el("input", { type: "checkbox", checked: !!v });
  const cycle = cb(sp.cycle), heavy = cb(sp.heavyFinal), golden = cb(sp.golden), sudden = cb(sp.sudden), autoNext = cb(sp.autoNext);
  const lite = el("input", { type: "checkbox", checked: !!sp.lite, onchange: e => { if (scene) scene.setLite(e.target.checked); } });
  const npcN = num(12, 2, 24);
  const npcMix = el("select", null, ...[["mixed", "Mixed abilities"], ["weak", "All weaker"], ["average", "All average"], ["strong", "All stronger"]].map(([v, t]) => el("option", { value: v }, t)));
  const along = cb(true);
  const phones = el("input", { type: "checkbox", checked: !!CONFIG, disabled: !CONFIG });

  const settings = () => {
    const s = { nQ: Number(nQ.value) || 12, answerSecs: Math.max(8, Math.min(90, Math.round(Number(secs.value)) || 20)), tip: Number(tip.value) || 0,
      theme: themeVal, cycle: cycle.checked, heavyFinal: heavy.checked, golden: golden.checked, sudden: sudden.checked, autoNext: autoNext.checked, lite: lite.checked };
    storageSet("ss.settings", s);
    return s;
  };
  const go = opts => startSession(Object.assign({ settings: settings() }, opts));

  const results = storageGet("ss.results", []);
  app.append(el("div", { class: "setup" },
    el("header", { class: "topbar" }, brand(), el("div", { class: "row" }, el("span", { class: "muted small" }, CONFIG ? "Live games ready" : "Test mode only"), soundControls(), fsButton())),
    el("main", { class: "setup-grid" },
      el("section", { class: "panel" }, el("h2", null, "1 · Choose the questions"),
        el("a", { class: "btn big ai-link", href: BUILDER_URL, target: "_blank", rel: "noopener" }, "✨ Create questions with AI"),
        el("p", { class: "muted small" }, "Opens the question builder in Claude. Press ▶ Play there and choose See-Saw. Question sets from Last One Standing and Rapidiom on this computer are listed here too."),
        chosen, list,
        el("div", { class: "row wrap" }, el("button", { class: "btn ghost sm", text: "📂 Load file", onclick: () => fileIn.click() }),
          ...SAMPLES.map(s => el("button", { class: "btn ghost sm", text: "✨ Sample: " + s.title, onclick: () => { pending = saveGame(structuredClone(s)); renderSetup(); } }))),
        pasteBox, pasteBtn, fileIn),
      el("section", { class: "panel" }, el("h2", null, "2 · Game settings"),
        field("Length", nQ), field("Time to answer (seconds)", secs),
        field("Theme", theme), field("New theme for every bout", cycle),
        field("Tip point", tip, "How much heavier one side must be before it tips"),
        field("Last 3 questions are heavy rounds (×2)", heavy), field("One golden question (×3)", golden),
        field("Sudden-tip: the first tip wins the game", sudden), field("Move on to the next question by itself", autoNext),
        field("Lite graphics (for a slow computer)", lite),
        el("button", { class: "btn gold big wide", disabled: !pending || !CONFIG, text: "▶ Start live game", onclick: () => go({ live: true }) }),
        el("hr"), el("h3", null, "Test mode"),
        field("Number of NPCs", npcN), field("NPC ability", npcMix), field("Play along on a phone preview", along), field("Let real phones join too (QR code)", phones),
        el("button", { class: "btn ghost big wide", disabled: !pending, text: "🤖 Test with NPCs", onclick: () => go({ live: false, npc: { n: Math.max(2, Math.min(24, Number(npcN.value) || 12)), mix: npcMix.value, along: along.checked, phones: phones.checked } }) })),
      session && session.live && Date.now() - session.savedAt < 4 * 3600e3 ? el("section", { class: "panel" }, el("h2", null, "Unfinished game"),
        el("p", null, `Game ${session.code} · ${session.title} · question ${session.qi + 1} of ${session.n}`),
        el("div", { class: "row" }, el("button", { class: "btn", text: "Resume", onclick: () => resumeSession(session) }),
          el("button", { class: "btn ghost", text: "Discard", onclick: () => { storageSet("ss.session", null); renderSetup(); } }))) : null,
      results.length ? el("section", { class: "panel" }, el("h2", null, "Past results"),
        ...results.slice(0, 10).map(r => el("div", { class: "gitem" }, el("div", null, el("b", null, r.title), el("div", { class: "muted small" }, new Date(r.at).toLocaleString("en-IE"))),
          el("button", { class: "btn ghost sm", text: "View breakdown", onclick: () => showBreakdown(r) })))) : null)));
}

// ============================================================ session
async function startSession({ live, settings, npc }) {
  const qs = R.usableQuestions(pending);
  if (!qs.length) return toast("This set has no multiple-choice questions.");
  if (!ensureScene()) return;
  stopAttract(); scene.clear(); scene.setHold(false);
  const chosen = R.pickQuestions(qs, settings.nQ);
  const n = chosen.length;
  const themeId = settings.theme === "random" || !R.THEME_META[settings.theme] ? R.THEME_ORDER[Math.floor(Math.random() * R.THEME_ORDER.length)] : settings.theme;
  scene.setTheme(themeId); storageSet("ss.lastTheme", themeId);
  scene.setThreshold(999);
  G = {
    live, settings, title: pending.title || "See-Saw", level: pending.level || "", qs: chosen, n,
    golden: settings.golden ? R.goldenIndex(n, settings.heavyFinal) : -1,
    players: {}, phase: "lobby", qi: -1, cur: null, score: { L: 0, R: 0 }, bout: 1, sent: { L: 0, R: 0 }, boutsWon: [],
    teamsDrawn: false, paused: false, history: [], tipInfo: null, nextAt: 0, timers: [], code: null, net: null,
  };
  if (live) {
    try {
      const { hostNet } = await import("./ss-net.js?v=20261218101133");
      G.net = await hostNet(CONFIG);
      let code; for (let i = 0; i < 6; i++) { code = makeCode(); if (await G.net.codeFree(code)) break; }
      G.code = code; await G.net.createGame(code);
    } catch (e) { G = null; startAttract(); return toast("Couldn't start the live game: " + (e && e.message)); }
  } else {
    const hub = new SimHub(); G.hub = hub;
    if (CONFIG && npc.phones) {
      try {
        const { hostNet } = await import("./ss-net.js?v=20261218101133");
        const liveNet = await hostNet(CONFIG);
        let code; for (let i = 0; i < 6; i++) { code = makeCode(); if (await liveNet.codeFree(code)) break; }
        G.net = hybridHost(liveNet, hub); G.code = code; G.joinable = true;
        await G.net.createGame(code);
      } catch (e) { toast("Phones can't join right now (" + (e && e.message || "no connection") + "), so this test uses NPCs only."); G.joinable = false; }
    }
    if (!G.joinable) { G.net = hub.hostApi(); G.code = "TEST"; await G.net.createGame("TEST"); }
    G.bots = makeBots(hub, npc.n, npc.mix, { answerOf: k => G && G.cur && G.cur.key === k ? G.cur.q._answer : 1 });
    G.bots.forEach((b, i) => setTimeout(() => b.join(), 300 + i * (180 + Math.random() * 250)));
    G.along = npc.along;
  }
  wire(); publishState(); render();
  playMusic("ssLobby"); duckMusic(false);
}

async function resumeSession(saved) {
  try {
    if (!ensureScene()) return;
    const { hostNet } = await import("./ss-net.js?v=20261218101133");
    const net = await hostNet(CONFIG);
    if (!(await net.resumeGame(saved.code))) throw new Error("this game is no longer available");
    stopAttract(); scene.clear(); scene.setHold(false);
    G = Object.assign(saved, { net, live: true, paused: false, timers: [], cur: null, tipInfo: null, nextAt: 0 });
    scene.setTheme(G.theme || "penguins"); scene.setThreshold(999);
    if (G.phase !== "lobby" && G.phase !== "teams") G.phase = "resume";
    wire(); publishState(); render(); playMusic("ssLobby");
  } catch (e) { G = null; toast("Couldn't resume: " + (e && e.message)); storageSet("ss.session", null); renderSetup(); }
}
function persist() {
  if (!G || !G.live) return;
  const keep = ["live", "settings", "title", "level", "qs", "n", "golden", "players", "phase", "qi", "score", "bout", "sent", "boutsWon", "teamsDrawn", "history", "code"];
  try { storageSet("ss.session", Object.assign(JSON.parse(JSON.stringify(Object.fromEntries(keep.map(k => [k, G[k]])))), { theme: scene && scene.theme(), savedAt: Date.now() })); } catch {}
}

function wire() {
  G.net.onPlayers(obj => {
    let changed = false;
    for (const [uid, p] of Object.entries(obj)) {
      if (!p || typeof p !== "object") continue;
      const known = G.players[uid];
      if (!known) {
        G.players[uid] = { name: clean(p.name, 16) || "Player", emoji: clean(p.emoji, 8) || "🙂", kicked: !!p.kicked, team: p.team === "L" || p.team === "R" ? p.team : null,
          correct: 0, answered: 0, sent: 0, heavy: 0, time: 0 };
        changed = true;
        if (G.phase === "lobby") sfx.pop();
        // Arrived after the teams were picked: join the smaller team.
        if (G.teamsDrawn && !G.players[uid].team) {
          const tu = teamUids(); const t = R.teamForLateJoiner(tu.L.length, tu.R.length);
          G.players[uid].team = t; G.net.updatePlayer(uid, { team: t }).catch(() => {});
          if (G.phase !== "lobby" && G.phase !== "teams") toast(`${G.players[uid].emoji} ${G.players[uid].name} joined Team ${T[t].name}`);
        }
      } else if (!known.kicked) {
        const n = clean(p.name, 16) || known.name, e = clean(p.emoji, 8) || known.emoji;
        if (n !== known.name || e !== known.emoji) { known.name = n; known.emoji = e; changed = true; }
      }
    }
    if (changed) { publishState(); if (["lobby", "teams"].includes(G.phase)) render(); else updateHud(); }
  });
  startTick();
}

const active = () => Object.entries(G.players).filter(([, p]) => !p.kicked);
const teamUids = () => { const o = { L: [], R: [] }; for (const [u, p] of active()) if (p.team) o[p.team].push(u); return o; };
const now = () => G.net.now();
const tipPoint = () => { const tu = teamUids(); return G.settings.tip || R.autoTip(tu.L.length, tu.R.length); };

function publishState() {
  if (!G) return;
  const s = { phase: G.phase, count: active().length, qNum: G.qi + 1, total: G.n, bout: G.bout, score: G.score, theme: scene ? scene.theme() : "blocks",
    sudden: !!G.settings.sudden, paused: !!G.paused, teams: !!G.teamsDrawn };
  const c = G.cur;
  if (c && ["question", "reveal", "tip"].includes(G.phase)) {
    Object.assign(s, { qKey: c.key, nOpts: c.q._options.length, golden: !!c.golden, heavy: !!c.heavy });
    if (c.dbl && Object.keys(c.dbl).length) s.dbl = c.dbl;
    if (G.phase === "question") { s.deadline = G.deadline; s.duration = G.duration; if (G.paused) s.remaining = G.remaining; }
    else { s.ans = c.q._answer; if (c.skipped) s.skipped = true; }
  }
  if (G.tipInfo) s.tip = G.tipInfo;
  if (G.phase === "end" && G.result) s.result = { winner: G.result.winner, score: G.result.score, how: G.result.how };
  G.net.setState(JSON.parse(JSON.stringify(s))).catch(e => console.warn(e));
  persist();
}

// ============================================================ teams
function drawTeams() {
  const ids = active().map(([u]) => u);
  if (ids.length < 2) return toast("You need at least two players to make two teams.");
  const t = R.drawTeams(ids);
  for (const side of ["L", "R"]) for (const u of t[side]) { G.players[u].team = side; G.net.updatePlayer(u, { team: side }).catch(() => {}); }
  G.teamsDrawn = true; G.phase = "teams"; G.drawAt = Date.now();
  playMusic("ssLobby"); duckMusic(true); sfx.drumroll(2.2); setTimeout(() => { if (G && G.phase === "teams") { sfx.cymbal(); duckMusic(false); } }, 2200);
  publishState(); render();
}
function moveTeam(uid, side) {
  const p = G.players[uid]; if (!p) return;
  p.team = side; G.net.updatePlayer(uid, { team: side }).catch(() => {});
  publishState(); render();
}

// 3, 2, 1, then the first question.
function begin() {
  const tu = teamUids();
  if (!tu.L.length || !tu.R.length) return toast("Both teams need at least one player.");
  G.phase = "countdown"; G.cdN = 3; publishState(); render(); sfx.blip();
  const tok = G.cdTok = (G.cdTok || 0) + 1;
  const step = () => {
    if (!G || G.cdTok !== tok || G.phase !== "countdown") return;
    G.cdN--;
    if (G.cdN > 0) { sfx.blip(); render(); setTimeout(step, 850); }
    else if (G.cdN === 0) { sfx.start(); render(); setTimeout(step, 700); }
    else askQuestion(0);
  };
  setTimeout(step, 850);
}

// ============================================================ questions
function setTimer(secs) { G.duration = secs; G.deadline = now() + secs * 1000; G.paused = false; G.remaining = 0; }
function unlisten() { if (G && G.unsub) { G.unsub(); G.unsub = null; } }
function clearTimers() { if (G) { G.timers.forEach(clearTimeout); G.timers = []; } }

function askQuestion(i) {
  clearTimers(); unlisten();
  G.qi = i; G.nextAt = 0; G.tipInfo = null;
  const q = R.prepare(G.qs[i]);
  const tu = teamUids(), dbl = {};
  R.pickDoubles(tu).forEach(u => { dbl[u] = true; });
  G.cur = { key: "q" + (i + 1), q, i, golden: i === G.golden, heavy: R.isHeavy(i, G.n, G.settings.heavyFinal), dbl, answers: {}, score: null };
  scene.setThreshold(tipPoint());
  G.phase = "question";
  setTimer(G.settings.answerSecs + (String(q.prompt).length + (q.sub || "").length > 110 ? 5 : 0));
  G.cur.shownAt = G.deadline - G.duration * 1000;
  const key = G.cur.key;
  G.unsub = G.net.onAnswers(key, obj => {
    if (!G || !G.cur || G.cur.key !== key || G.phase !== "question") return;
    for (const [u, a] of Object.entries(obj)) if (a && !G.cur.answers[u] && G.players[u] && !G.players[u].kicked && G.players[u].team) G.cur.answers[u] = a;
    updateAnswered();
    const playing = active().filter(([, p]) => p.team);
    if (playing.length && playing.every(([u]) => G.cur.answers[u])) lock();
  });
  publishState(); render();
  playMusic("ssQuestion"); setIntensity(0); duckMusic(false); sfx.whoosh();
  if (G.cur.golden) banner("★ Golden question! Every piece ×3", "#d39a00");
  else if (G.cur.heavy) banner(i === G.n - 3 ? "Heavy rounds: last 3 questions ×2" : "Heavy round ×2", "#2b2f3a");
}

function lock(skip) {
  if (!G || G.phase !== "question") return;
  unlisten();
  const c = G.cur;
  G.phase = "reveal"; G.paused = false;
  const team = Object.fromEntries(active().filter(([, p]) => p.team).map(([u, p]) => [u, p.team]));
  if (skip) { c.skipped = true; c.score = { res: {}, drops: [], correct: { L: 0, R: 0 } }; }
  else c.score = R.scoreQuestion(c.answers, team, c.q._answer, { golden: c.golden, heavy: c.heavy, dbl: c.dbl });
  if (!skip) {
    let nAns = 0, nOk = 0;
    for (const [u, side] of Object.entries(team)) {
      const p = G.players[u], r = c.score.res[u];
      if (r) { p.answered++; nAns++; if (r.ok) { p.correct++; nOk++; p.time += Math.max(0, (r.t || 0) - c.shownAt); if (r.tier === 2) p.heavy++; } }
      G.net.setFeedback(u, { k: c.key, v: r ? r.v : 0, ok: !!(r && r.ok), tier: r && r.ok ? r.tier : null, w: r && r.ok ? r.w : 0, dbl: !!(r && r.dbl) }).catch(() => {});
    }
    G.history.push({ i: c.i + 1, prompt: c.q.prompt, sub: c.q.sub || "", answer: c.q._options[c.q._answer - 1], n: Object.keys(team).length, answered: nAns, correct: nOk,
      teams: c.score.correct, golden: c.golden, heavy: c.heavy });
  }
  publishState(); render();
  playMusic("ssVolley"); duckMusic(false);
  if (skip) sfx.pause(); else sfx.reveal();
  G.timers.push(setTimeout(startVolley, skip ? 400 : REVEAL_MS));
}

function startVolley() {
  if (!G || G.phase !== "reveal") return;
  const c = G.cur, drops = c.score.drops;
  if (!c.skipped) { c.compact = true; render(); }
  drops.forEach((d, k) => G.timers.push(setTimeout(() => {
    if (!G || G.phase !== "reveal" || G.cur !== c) return;
    const p = G.players[d.uid];
    if (scene.drop(d.onto, d.tier, { weight: d.w, golden: c.golden, name: p ? p.name : "", dbl: d.dbl })) {
      G.sent[d.from] += d.w; if (p) p.sent += d.w;
    }
  }, k * DROP_GAP)));
  G.timers.push(setTimeout(() => waitSettled(c, Date.now()), drops.length * DROP_GAP + 700));
}
function waitSettled(c, since) {
  if (!G || G.cur !== c || G.phase !== "reveal") return;
  if (!scene.settled() && Date.now() - since < 6000) { G.timers.push(setTimeout(() => waitSettled(c, since), 250)); return; }
  G.timers.push(setTimeout(afterQuestion, 900));
}
function afterQuestion() {
  if (!G || G.phase !== "reveal") return;
  if (G.cur) G.cur.done = true;
  if (G.qi >= G.n - 1) return finish();
  if (G.settings.autoNext && !G.paused) G.nextAt = Date.now() + NEXT_SECS * 1000;
  render();
}
function next() {
  if (!G || G.phase !== "reveal" && G.phase !== "resume") return;
  if (G.phase === "resume") return askQuestion(Math.min(G.n - 1, G.qi + 1));
  if (G.qi >= G.n - 1) return finish();
  askQuestion(G.qi + 1);
}

// ============================================================ scene events
function onLand() { if (G) updateHud(); }
function onTip(loser) {
  if (!G || G.phase !== "reveal") return;
  clearTimers();
  const win = R.other(loser);
  G.phase = "tip"; G.nextAt = 0;
  G.tipInfo = { loser, bout: G.bout, sudden: !!G.settings.sudden };
  if (!G.settings.sudden) { G.score[win]++; G.boutsWon.push(win); }
  publishState(); render();
  banner(`Team ${T[loser].name} tipped over!`, T[loser].col);
  setTimeout(() => {
    if (!G || G.phase !== "tip") return;
    banner(G.settings.sudden ? `Team ${T[win].name} wins the game!` : `Team ${T[win].name} wins bout ${G.tipInfo.bout}!`, T[win].col);
    sfx.fanfare(); domConfetti({ x: win === "L" ? 0.2 : 0.8, y: 0.4, power: 90, colours: [T[win].col, "#ffffff", "#ffc43d"] });
    updateHud();
  }, 1500);
  if (G.settings.sudden) { scene.setHold(true); setTimeout(() => G && G.phase === "tip" && finish(win), 4200); }
}
function onReset() {
  if (!G || G.phase !== "tip") return;
  G.bout++; G.tipInfo = null; G.phase = "reveal";
  if (G.settings.cycle) { const o = R.THEME_ORDER; scene.setTheme(o[(o.indexOf(scene.theme()) + 1) % o.length]); }
  publishState(); updateHud();
  afterQuestion();
}

// ============================================================ the end
function finish(suddenWinner) {
  if (!G || G.phase === "end") return;
  clearTimers(); unlisten();
  scene.setHold(true);
  let res;
  if (suddenWinner) res = { score: { ...G.score }, winner: suddenWinner, how: "sudden", lastBout: null };
  else res = R.finalResult(G.score, G.phase === "tip" ? null : scene.loads(), G.sent);
  G.result = res; G.phase = "end"; G.nextAt = 0;
  G.awards = awards();
  for (const [u, p] of active()) G.net.setFeedback(u, { end: { correct: p.correct, answered: p.answered, sent: p.sent, team: p.team } }).catch(() => {});
  publishState(); render();
  stopMusic(0.3);
  setTimeout(() => { sfx.drumroll(1.6); }, 200);
  setTimeout(() => {
    if (!G || G.phase !== "end") return;
    sfx.cymbal(); sfx.fanfare(true); sfx.applause(3.5); playMusic("victory");
    const col = res.winner ? T[res.winner].col : "#ffc43d";
    scene.confetti(col); domConfetti({ x: 0.5, y: 0.35, power: 160, colours: [col, "#ffffff", "#ffc43d"] });
    document.querySelector(".endcard")?.classList.add("show");
  }, 1900);
  saveResults();
}
function awards() {
  const ps = active().filter(([, p]) => p.team && p.answered);
  const best = (score, min = -Infinity) => { let top = null, val = min; for (const [u, p] of ps) { const v = score(p); if (v > val) { val = v; top = [u]; } else if (v === val && top) top.push(u); } return top ? { who: top, val } : null; };
  const out = [];
  const hit = best(p => p.sent, 0); if (hit) out.push({ icon: "🏋️", t: "Heaviest hitter", who: hit.who, note: `${hit.val} kg sent` });
  const sharp = best(p => p.correct, 0); if (sharp) out.push({ icon: "🎯", t: "Sharpshooter", who: sharp.who, note: `${sharp.val} correct` });
  const fast = best(p => p.correct >= 2 ? -p.time / p.correct : -Infinity, -Infinity); if (fast && isFinite(fast.val)) out.push({ icon: "⚡", t: "Fastest fingers", who: fast.who, note: `${(-fast.val / 1000).toFixed(1)} s on average` });
  return out;
}
function breakdownData() {
  return { title: G.title, at: Date.now(), result: G.result, history: G.history,
    players: active().map(([, p]) => ({ name: p.name, emoji: p.emoji, team: p.team, correct: p.correct, answered: p.answered, sent: p.sent })) };
}
function saveResults() { if (!G.live) return; const list = storageGet("ss.results", []); list.unshift(breakdownData()); storageSet("ss.results", list.slice(0, 20)); storageSet("ss.session", null); }

function endGame() {
  if (!G) return;
  stopTick(); stopMusic(0.3); unlisten(); clearTimers();
  G.net.destroy().catch(() => {});
  if (G.bots) G.bots.forEach(b => clearTimeout(b.timer));
  storageSet("ss.session", null);
  G = null; removePreview();
  if (scene) { scene.setHold(false); scene.reset(); }
  renderSetup();
}

// ============================================================ rendering
const pname = uid => { const p = G.players[uid]; return p ? `${p.emoji} ${p.name}` : "?"; };

function render() {
  if (!G) return;
  closeBanners();
  document.body.dataset.view = G.phase;
  app.textContent = "";
  const v = { lobby: lobbyView, teams: teamsView, countdown: countdownView, question: playView, reveal: playView, tip: playView, end: endView, resume: resumeView }[G.phase];
  app.append(v ? v() : el("div"));
  if (G.along && G.hub) phonePreview();
  requestAnimationFrame(layoutScene);
  updateClocks();
}
function layoutScene() {
  if (!scene || !G) return;
  const hud = app.querySelector(".hud"), panel = app.querySelector(".qpanel");
  const top = hud ? hud.getBoundingClientRect().bottom : 0;
  const bottom = panel ? innerHeight - panel.getBoundingClientRect().top : 0;
  scene.setInsets(top, bottom);
}
addEventListener("resize", () => requestAnimationFrame(layoutScene));

function controls() {
  const ph = G.phase, q = ph === "question";
  return el("div", { class: "controls" },
    q ? el("button", { class: "btn ghost sm", text: G.paused ? "▶ Resume" : "⏸ Pause", title: "Pause (P)", onclick: togglePause }) : null,
    q ? el("button", { class: "btn ghost sm", text: "+10 s", onclick: addTime }) : null,
    q ? el("button", { class: "btn ghost sm", text: "⏭ Skip", title: "Skip this question (no pieces drop)", onclick: () => lock(true) }) : null,
    el("button", { class: "btn ghost sm", text: "👥", title: "Players and teams", onclick: playersModal }),
    G.live || G.joinable ? el("button", { class: "btn ghost sm", text: "📱 Join", title: "Show the QR code", onclick: showQR }) : null,
    el("button", { class: "btn ghost sm", text: "🏁 End", title: "End the game now", onclick: () => confirmBox("End the game now? The team that's ahead wins.", "End and show the winner", () => finish()) }),
    soundControls(true), fsButton());
}

function hud() {
  const tu = teamUids();
  const card = side => el("div", { class: "team " + side },
    el("div", { class: "tname" }, `Team ${T[side].name}`, el("small", null, ` · ${tu[side].length} player${tu[side].length === 1 ? "" : "s"}`)),
    el("div", { class: "sc", id: "s" + side }, String(G.score[side])),
    el("small", null, "bouts won · ", el("span", { id: "l" + side }, "0"), " kg on our side"));
  const c = G.cur;
  return el("header", { class: "hud" },
    card("L"),
    el("div", { class: "mid" },
      el("div", { class: "mtitle" }, el("b", null, "See-Saw"), el("span", null, G.qi >= 0 ? ` · Question ${G.qi + 1} of ${G.n}` : ""), el("span", null, G.settings.sudden ? " · Sudden-tip" : ` · Bout ${G.bout}`)),
      el("div", { class: "meter" }, el("i", { id: "fill" }), el("b", { id: "needle" })),
      el("div", { class: "ends" }, el("span", null, "Red tips"), el("span", { id: "msg" }, "Level"), el("span", null, "Blue tips")),
      c && (c.golden || c.heavy) && ["question", "reveal"].includes(G.phase) ? el("div", { class: "mtags" }, c.golden ? el("span", { class: "tag gold" }, "★ Golden ×3") : null, c.heavy ? el("span", { class: "tag heavy" }, "Heavy round ×2") : null) : null),
    card("R"));
}
function updateHud() {
  if (!G || !scene || !app.querySelector(".hud")) return;
  const L = scene.loads(), th = scene.threshold(), d = L.L - L.R, p = Math.max(-1, Math.min(1, d / th)), x = 50 - p * 50;
  const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  set("lL", L.L); set("lR", L.R); set("sL", G.score.L); set("sR", G.score.R);
  const nd = document.getElementById("needle"), f = document.getElementById("fill");
  if (nd) nd.style.left = x + "%";
  if (f) { f.style.left = Math.min(50, x) + "%"; f.style.width = Math.abs(p) * 50 + "%"; f.style.background = p > 0 ? T.L.col : T.R.col; }
  set("msg", G.phase === "tip" ? "Tipped!" : d === 0 ? (th < 900 ? `Level · tips at ${th} kg` : "Level") : `${T[d > 0 ? "L" : "R"].name}'s side +${Math.abs(d)} kg · tips at ${th}`);
}

function answeredText() {
  const tu = teamUids(), a = G.cur ? G.cur.answers : {};
  const n = side => tu[side].filter(u => a[u]).length;
  return [`${n("L")}/${tu.L.length}`, `${n("R")}/${tu.R.length}`];
}
function updateAnswered() {
  const [l, r] = answeredText();
  const a = document.getElementById("ansL"), b = document.getElementById("ansR");
  if (a) a.textContent = l; if (b) b.textContent = r;
}

function playView() {
  const c = G.cur, ph = G.phase;
  const wrap = el("div", { class: "play" }, hud(), controls());
  if (!c) return wrap;
  const reveal = ph !== "question", ans = c.q._answer, n = c.q._options.length;
  const tallies = c.score ? c.score.correct : null;
  if (reveal && c.compact) {
    wrap.append(el("section", { class: "qpanel compact" + (ph === "tip" ? " dim" : "") },
      el("div", { class: "crow" },
        el("span", { class: "qno" }, `${c.i + 1}`),
        el("div", { class: "opt right", style: `--c:${R.OPT_COLOURS[ans - 1]}` }, el("b", null, String(ans)), el("span", null, c.q._options[ans - 1])),
        c.q.explanation ? el("p", { class: "expl" }, "💡 ", c.q.explanation) : el("span", { class: "sp" }),
        tallies ? el("div", { class: "answered" }, el("div", { class: "a L" }, el("b", null, String(tallies.L)), el("small", null, "Red ✓")), el("div", { class: "a R" }, el("b", null, String(tallies.R)), el("small", null, "Blue ✓"))) : null),
      ph === "reveal" ? nextBar() : null));
    setTimeout(updateHud, 0);
    return wrap;
  }
  const panel = el("section", { class: "qpanel" + (reveal ? " revealed" : "") + (ph === "tip" ? " dim" : "") },
    !reveal ? el("div", { class: "qtimer" }, el("div", { class: "tbar" }, el("i", { id: "tfill" })), el("b", { id: "tnum" }, "")) : null,
    el("div", { class: "qtop" },
      el("span", { class: "qno" }, `${c.i + 1}`),
      el("div", { class: "qtext" }, el("h2", { class: "prompt" + (String(c.q.prompt).length > 80 ? " long" : "") }, c.q.prompt), c.q.sub ? el("p", { class: "sub" }, c.q.sub) : null),
      !reveal ? el("div", { class: "answered" }, el("div", { class: "a L" }, el("b", { id: "ansL" }, answeredText()[0]), el("small", null, "Red")), el("div", { class: "a R" }, el("b", { id: "ansR" }, answeredText()[1]), el("small", null, "Blue")))
        : tallies ? el("div", { class: "answered" }, el("div", { class: "a L" }, el("b", null, String(tallies.L)), el("small", null, "Red ✓")), el("div", { class: "a R" }, el("b", null, String(tallies.R)), el("small", null, "Blue ✓"))) : null),
    el("div", { class: "opts n" + n }, ...c.q._options.map((o, i) => el("div", { class: "opt" + (reveal ? (i + 1 === ans ? " right" : " wrong") : ""), style: `--c:${R.OPT_COLOURS[i]}` },
      el("b", null, String(i + 1)), el("span", null, o)))),
    reveal && c.q.explanation && !c.skipped ? el("p", { class: "expl" }, "💡 ", c.q.explanation) : null,
    reveal && ph === "reveal" ? nextBar() : null);
  wrap.append(panel);
  if (G.paused) wrap.append(el("div", { class: "pausedov" }, el("b", null, "⏸ Paused"), el("button", { class: "btn gold big", text: "▶ Resume", onclick: togglePause })));
  setTimeout(updateHud, 0);
  return wrap;
}
function nextBar() {
  const last = G.qi >= G.n - 1;
  if (!G.cur || !G.cur.done) return el("div", { class: "nextbar" }, el("span", { class: "muted" }, G.cur && G.cur.skipped ? "" : "Pieces dropping…"),
    el("button", { class: "btn ghost sm", text: G.cur && G.cur.skipped ? "Next question →" : "Skip ahead →", onclick: () => { G.nextAt = 0; last ? finish() : next(); } }));
  return el("div", { class: "nextbar" },
    G.nextAt ? el("span", { class: "muted", id: "nextin" }, "") : null,
    el("button", { class: "btn gold", text: last ? "🏁 Final result" : "Next question →", title: "Next (N)", onclick: () => { G.nextAt = 0; last ? finish() : next(); } }),
    G.nextAt ? el("button", { class: "btn ghost sm", text: "Wait", onclick: () => { G.nextAt = 0; render(); } }) : null);
}

function lobbyView() {
  const ps = active();
  const qr = el("div", { class: "qr" });
  if (G.live || G.joinable) makeQR(qr, joinUrl(), 280); else qr.append(el("div", { class: "qr-ph" }, "🤖", el("small", null, "Test mode: NPCs join by themselves")));
  return el("div", { class: "lobby" },
    el("header", { class: "topbar" }, brand(), el("div", { class: "row" }, soundControls(), fsButton(), el("button", { class: "btn ghost sm", text: "✕ Close", onclick: () => confirmBox("Close this game? Students will be disconnected.", "Close game", endGame) }))),
    el("div", { class: "lobby-grid" },
      el("div", { class: "card joinbox" }, el("h2", null, "Scan to join"), qr, G.live || G.joinable ? el("p", { class: "joinurl" }, joinUrl()) : null, G.live || G.joinable ? el("p", { class: "bigcode" }, G.code) : null),
      el("div", { class: "card" },
        el("h2", null, `Players (${ps.length})`),
        ps.length ? el("div", { class: "pgrid" }, ...ps.map(([u, p]) => el("button", { class: "pchip", onclick: () => editPlayer(u) }, `${p.emoji} ${p.name}`))) : el("p", { class: "muted" }, "Waiting for players…"),
        el("div", { class: "rules" },
          el("p", null, "⚖️ The class splits into two random teams. Everyone answers the same question on their phone."),
          el("p", null, "⬇️ Every correct answer drops a piece on the other team's side. The faster you answer, the heavier your piece."),
          el("p", null, G.settings.sudden ? "💥 Sudden-tip: the first side to tip over loses the game." : `💥 When a side gets too heavy, it tips over and the other team wins the bout. Most bouts after ${G.n} questions wins.`)),
        el("button", { class: "btn gold big", disabled: ps.length < 2, text: "Pick the teams →", onclick: drawTeams }))));
}

function teamsView() {
  const tu = teamUids();
  const col = side => el("div", { class: "tcol " + side },
    el("h2", null, `Team ${T[side].name}`),
    el("div", { class: "tlist" }, ...tu[side].map((u, i) => el("button", { class: "tp", style: `--i:${i}`, title: "Move to the other team", onclick: () => moveTeam(u, R.other(side)) }, pname(u)))));
  const gap = Math.abs(tu.L.length - tu.R.length);
  return el("div", { class: "teams" },
    el("div", { class: "eyebrow big" }, "The teams are…"),
    el("div", { class: "tcols" }, col("L"), el("div", { class: "vs" }, "VS"), col("R")),
    gap ? el("p", { class: "lead" }, `⚡ The teams are uneven, so ${gap === 1 ? "one random player" : gap + " random players"} on the smaller team will have their answer count double each question.`) : null,
    el("p", { class: "muted small" }, "Tap a name to move it to the other team. Late arrivals join the smaller team."),
    el("div", { class: "row center-row" },
      el("button", { class: "btn ghost", text: "🔀 Shuffle again", onclick: drawTeams }),
      el("button", { class: "btn gold big", text: "▶ Start the game", onclick: begin })));
}
function countdownView() {
  return el("div", { class: "center-view" }, el("div", { class: "countdown" + (G.cdN <= 0 ? " go" : "") }, G.cdN > 0 ? String(G.cdN) : "GO!"));
}
function resumeView() {
  return el("div", { class: "center-view" }, el("div", { class: "card narrow" }, el("div", { class: "eyebrow big" }, "Welcome back"),
    el("h2", { class: "huge" }, `Red ${G.score.L} – ${G.score.R} Blue`),
    el("p", { class: "lead" }, `The game was interrupted after question ${G.qi + 1} of ${G.n}. The bout in progress starts again with a level see-saw.`),
    el("button", { class: "btn gold big", text: "▶ Continue", onclick: () => { G.phase = "resume"; next(); } })));
}

function endView() {
  const r = G.result, w = r.winner;
  const note = r.how === "sudden" ? `Team ${T[R.other(w)].name} tipped over first.`
    : r.how === "weight" ? `Level on bouts, so the team that sent more weight wins (${G.sent[w]} kg to ${G.sent[R.other(w)]} kg).`
    : r.how === "draw" ? "Level on bouts and on weight sent. Well played, both teams!"
    : r.lastBout ? `The unfinished last bout went to Team ${T[r.lastBout].name}, the lighter side.` : "";
  return el("div", { class: "endwrap" },
    el("div", { class: "endcard", style: `--w:${w ? T[w].col : "#ffc43d"}` },
      el("div", { class: "eyebrow big" }, "Final result"),
      el("h1", { class: "winner" }, w ? `Team ${T[w].name} wins!` : "It's a draw!"),
      r.how !== "sudden" ? el("p", { class: "final" }, el("span", { class: "L" }, `Red ${r.score.L}`), " – ", el("span", { class: "R" }, `${r.score.R} Blue`), el("small", null, " bouts")) : null,
      note ? el("p", { class: "lead" }, note) : null,
      G.awards.length ? el("div", { class: "awards" }, ...G.awards.map((a, i) => el("div", { class: "award", style: `--i:${i}` },
        el("div", { class: "aicon" }, a.icon), el("div", { class: "eyebrow" }, a.t), el("b", null, a.who.map(pname).join(" · ")), el("small", null, a.note)))) : null,
      el("div", { class: "row center-row wrap" },
        el("button", { class: "btn ghost", text: "📊 Breakdown", onclick: () => showBreakdown(breakdownData()) }),
        el("button", { class: "btn ghost", text: "🔁 Play again", onclick: () => { const g = { title: G.title, level: G.level, questions: G.qs, id: "again" + Date.now() }; const keepPending = pending; endGame(); pending = keepPending || g; renderSetup(); } }),
        el("button", { class: "btn gold", text: "Close game for students", onclick: endGame }))));
}

// ============================================================ phone preview (test mode)
let previewMounted = null;
function phonePreview() {
  let wrap = document.querySelector(".phone-wrap");
  if (!wrap) {
    const ph = el("div", { class: "phone-screen" });
    wrap = el("aside", { class: "phone-wrap min" }, el("button", { class: "phone-label", onclick: () => wrap.classList.toggle("min") }, "📱 Your phone (preview): tap to open or close"), ph);
    document.body.append(wrap);
    mountPlayer(ph, G.hub.playerApi("you"), { code: "TEST", profileKey: "sim", hideCode: true });
    previewMounted = G;
  }
}
function removePreview() { document.querySelectorAll(".phone-wrap").forEach(w => w.remove()); previewMounted = null; }

// ============================================================ clocks
function startTick() { stopTick(); tick = setInterval(onTick, 200); }
function stopTick() { if (tick) clearInterval(tick); tick = null; }
let lastBeep = 0;
function onTick() {
  if (!G) return;
  if (previewMounted && previewMounted !== G) removePreview();
  if (G.phase === "question" && !G.paused) {
    const left = G.deadline - now();
    const s = Math.ceil(left / 1000);
    if (left <= 5000 && left > 0 && s !== lastBeep) { lastBeep = s; sfx.tick(s <= 1); }
    if (left <= 6000) setIntensity(1);
    if (left <= 0) lock();
  }
  if (G.phase === "reveal" && G.nextAt && !G.paused) {
    if (Date.now() >= G.nextAt) { G.nextAt = 0; next(); return; }
  }
  updateClocks();
}
function updateClocks() {
  if (!G) return;
  if (G.phase === "question") {
    const left = G.paused ? G.remaining : Math.max(0, G.deadline - now()), total = G.duration * 1000;
    const f = document.getElementById("tfill"), n = document.getElementById("tnum");
    if (f) { f.style.width = Math.max(0, Math.min(1, left / total)) * 100 + "%"; f.parentElement.classList.toggle("low", left < 5000); }
    if (n) n.textContent = G.paused ? "⏸" : String(Math.ceil(left / 1000));
  }
  const ni = document.getElementById("nextin");
  if (ni && G.nextAt) ni.textContent = `Next question in ${Math.max(0, Math.ceil((G.nextAt - Date.now()) / 1000))}…`;
}
function togglePause() {
  if (!G || G.phase !== "question") return;
  if (!G.paused) { G.paused = true; G.remaining = Math.max(0, G.deadline - now()); sfx.pause(); duckMusic(true); }
  else { G.paused = false; G.deadline = now() + G.remaining; G.remaining = 0; duckMusic(false); }
  publishState(); render();
}
function addTime() {
  if (!G || G.phase !== "question") return;
  if (G.paused) G.remaining += 10000; else G.deadline += 10000;
  G.duration += 10; publishState(); updateClocks();
}

// ============================================================ banners, dialogs, sound
function banner(text, bg) {
  const b = el("div", { class: "banner", style: { background: bg } }, text);
  document.body.append(b);
  setTimeout(() => b.remove(), 2600);
}
function closeBanners() {}

function soundControls(compact) {
  const pr = audioPrefs();
  const mus = el("button", { class: "btn ghost sm" + (pr.music ? "" : " off"), title: "Music on/off", text: pr.music ? "🎵" : "🎵 Off", onclick: () => { unlock(); const v = !audioPrefs().music; setPref("music", v); mus.textContent = v ? "🎵" : "🎵 Off"; mus.classList.toggle("off", !v); } });
  const fx = el("button", { class: "btn ghost sm" + (pr.sfx ? "" : " off"), title: "Sound effects on/off", text: pr.sfx ? "🔊" : "🔇", onclick: () => { unlock(); const v = !audioPrefs().sfx; setPref("sfx", v); fx.textContent = v ? "🔊" : "🔇"; fx.classList.toggle("off", !v); if (v) sfx.blip(); } });
  const vol = compact ? null : el("input", { type: "range", min: 0, max: 1, step: 0.05, value: pr.vol, class: "vol", title: "Volume", oninput: e => { unlock(); setPref("vol", Number(e.target.value)); } });
  return el("span", { class: "row" }, mus, fx, vol);
}

function editPlayer(uid) {
  const p = G.players[uid];
  const name = el("input", { type: "text", value: p.name, maxlength: 16 });
  modal(el("div", null, el("h2", null, `${p.emoji} Edit player`), field("Name", name),
    p.team ? el("p", { class: "muted" }, `On Team ${T[p.team].name}`) : null,
    el("div", { class: "row gap wrap" },
      el("button", { class: "btn", text: "Save", onclick: () => { const n = clean(name.value, 16) || p.name; p.name = n; G.net.updatePlayer(uid, { name: n }).catch(() => {}); closeModal(); publishState(); render(); } }),
      p.team ? el("button", { class: "btn ghost", text: `Move to Team ${T[R.other(p.team)].name}`, onclick: () => { closeModal(); moveTeam(uid, R.other(p.team)); } }) : null,
      el("button", { class: "btn danger", text: "Remove from game", onclick: () => { p.kicked = true; G.net.updatePlayer(uid, { kicked: true }).catch(() => {}); closeModal(); publishState(); render(); } }),
      el("button", { class: "btn ghost", text: "Cancel", onclick: closeModal }))));
}
function playersModal() {
  const tu = teamUids(), none = active().filter(([, p]) => !p.team).map(([u]) => u);
  const group = (title, ids) => ids.length ? el("div", null, el("h3", null, title), el("div", { class: "pgrid" }, ...ids.map(u => el("button", { class: "pchip", onclick: () => editPlayer(u) }, pname(u))))) : null;
  modal(el("div", null, el("h2", null, "Players"), el("p", { class: "muted small" }, "Tap a player to rename them, move them to the other team or remove them."),
    group(`Team Red (${tu.L.length})`, tu.L), group(`Team Blue (${tu.R.length})`, tu.R), group("No team yet", none),
    el("div", { class: "row gap" }, el("button", { class: "btn ghost", text: "Close", onclick: closeModal }))), true);
}
const joinUrl = () => new URL("./?g=" + G.code, location.href).href.replace("host.html", "");
function showQR() {
  const box = el("div", { class: "qr big" });
  makeQR(box, joinUrl(), 380);
  modal(el("div", { class: "center" }, el("h2", null, "Scan to join"), box, el("p", { class: "bigcode" }, G.code), el("p", { class: "joinurl" }, joinUrl()),
    el("button", { class: "btn", text: "Close", onclick: closeModal })), true);
}
function makeQR(node, text, size) {
  try { new window.QRCode(node, { text, width: size, height: size, correctLevel: window.QRCode.CorrectLevel.M }); }
  catch { node.append(el("p", { class: "muted" }, "QR code unavailable: use the link below.")); }
}
function modal(content, wide) {
  closeModal();
  const ov = el("div", { class: "modal-ov", onclick: e => { if (e.target === ov) closeModal(); } }, el("div", { class: "modal" + (wide ? " wide" : "") }, content));
  document.body.append(ov);
}
function closeModal() { document.querySelectorAll(".modal-ov").forEach(m => m.remove()); }
function confirmBox(msg, okText, fn) {
  modal(el("div", null, el("p", { class: "lead" }, msg), el("div", { class: "row gap" },
    el("button", { class: "btn gold", text: okText, onclick: () => { closeModal(); fn(); } }),
    el("button", { class: "btn ghost", text: "Cancel", onclick: closeModal }))));
}
function toast(msg) { const t = el("div", { class: "toast" }, msg); document.body.append(t); setTimeout(() => t.remove(), 4500); }

function showBreakdown(b) {
  const h = b.history || [];
  const ans = h.reduce((s, x) => s + x.answered, 0), ok = h.reduce((s, x) => s + x.correct, 0);
  const pct = ans ? Math.round(ok / ans * 100) : 0;
  const hard = h.filter(x => x.answered && x.correct / x.answered < 0.5);
  const ps = (b.players || []).slice().sort((a, c) => c.sent - a.sent);
  modal(el("div", { class: "breakdown" },
    el("h2", null, "📊 " + (b.title || "Breakdown")),
    el("div", { class: "bigstats" },
      el("div", null, el("b", null, pct + "%"), el("small", null, "correct overall")),
      el("div", null, el("b", null, String(ok)), el("small", null, "correct answers")),
      el("div", null, el("b", null, String(ans - ok)), el("small", null, "wrong or no answer"))),
    hard.length ? el("div", null, el("h3", null, "Questions fewer than half got right"),
      ...hard.map(x => el("div", { class: "hardq" }, el("p", null, el("b", null, `Q${x.i}. `), x.prompt, x.sub ? el("span", { class: "muted" }, " · " + x.sub) : null),
        el("p", null, "✓ ", el("b", null, x.answer), el("span", { class: "muted" }, ` · ${x.correct} of ${x.answered} correct`))))) : el("p", { class: "lead" }, "👏 More than half the class got every question right."),
    ps.length ? el("div", null, el("h3", null, "Players"), el("div", { class: "ptable" }, ...ps.map(p => el("div", { class: "prow" },
      el("span", { class: "dot " + (p.team || "") }), el("b", null, `${p.emoji} ${p.name}`), el("span", null, `${p.correct}/${p.answered} correct`), el("span", null, `${p.sent} kg sent`))))) : null,
    el("div", { class: "row gap" }, el("button", { class: "btn", text: "Close", onclick: closeModal }))), true);
}

// ============================================================ keys
addEventListener("keydown", e => {
  if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  unlock();
  if (e.key === "f" || e.key === "F") toggleFS();
  if (!G) return;
  if ((e.key === "p" || e.key === "P") && G.phase === "question") togglePause();
  if ((e.key === "n" || e.key === "N" || e.key === "ArrowRight") && G.phase === "reveal" && G.cur && G.cur.done) { G.nextAt = 0; G.qi >= G.n - 1 ? finish() : next(); }
});
addEventListener("pointerdown", () => unlock(), { once: true });

init();
