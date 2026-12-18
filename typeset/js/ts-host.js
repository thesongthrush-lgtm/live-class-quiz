// Typeset: teacher / TV screen and game engine. The host decides everything: phones send taps
// (place a word, undo), the host applies them in order and publishes each team's sentence.
import { el, clean, makeCode, shuffle, decodeGame, storageGet, storageSet } from "../../js/common.js?v=20261218101133";
import { playMusic, stopMusic, setIntensity, sfx, audioPrefs, setPref, unlock } from "../../js/audio.js?v=20261218101133";
import { tsSfx as X } from "./ts-audio.js?v=20261218101133";
import { confetti, confettiRain } from "../../js/fx.js?v=20261218101133";
import { applyTheme, THEMES } from "../../js/theme.js?v=20261218101133";
import { SimHub, makeBots, hybridHost } from "./ts-net.js?v=20261218101133";
import { mountPlayer } from "./ts-player.js?v=20261218101133";
import * as R from "./ts-rules.js?v=20261218101133";
import { SAMPLES } from "./ts-samples.js?v=20261218101133";

const app = document.getElementById("app");
const CONFIG = window.FIREBASE_CONFIG || null;
const BUILDER_URL = "https://claude.ai/artifact/7N6SzwLqrbFbQ4SLAVS3WT";
const GAME_NAME = "Typeset";
const WRONG_MS = 1100, INTRO_MS = 2600;
const INKS = R.TEAMS.map(t => t.ink);

let G = null, pending = null, tick = null, lastViewKey = "";

// Full screen for the TV.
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
  const m = location.hash.match(/game=([^&]+)/);
  if (m) {
    try {
      const g = await decodeGame(decodeURIComponent(m[1]));
      const errs = R.validateGame(g); if (errs.length) throw new Error(errs.slice(0, 3).join("; "));
      pending = saveGame(g);
      history.replaceState(null, "", location.pathname);
    } catch (e) { toast("That game link couldn't be read: " + e.message); }
  }
  renderSetup();
}

const savedGames = () => storageGet("ts.games", []);
function saveGame(g) {
  const list = savedGames();
  g.id = g.id || ("t" + Date.now().toString(36));
  const entry = { id: g.id, title: g.title || "Untitled set", level: g.level || "", n: g.sentences.length, savedAt: Date.now(), game: g };
  const i = list.findIndex(x => x.id === g.id);
  if (i >= 0) list[i] = entry; else list.unshift(entry);
  storageSet("ts.games", list.slice(0, 60));
  return g;
}
const settingsPrefs = () => Object.assign({}, R.DEFAULTS, storageGet("ts.settings", {}));
const brand = t => el("h1", { class: "brand" }, el("span", { class: "logo", "aria-hidden": "true" }, "T"), el("b", null, t || GAME_NAME));
const field = (label, input, note) => el("label", { class: "field" }, el("span", null, label, note ? el("small", { class: "muted" }, note) : null), input);

function renderSetup() {
  stopTick(); stopMusic(); applyTheme(settingsPrefs().theme || "");
  app.className = "ts-host setup";
  app.textContent = "";
  const sp = settingsPrefs();
  const games = savedGames();

  const fileIn = el("input", { type: "file", accept: ".json,application/json", hidden: true, onchange: async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const g = JSON.parse(await f.text()); const errs = R.validateGame(g); if (errs.length) throw new Error(errs[0]); pending = saveGame(g); renderSetup(); }
    catch (err) { toast("Couldn't load that file: " + err.message); }
  } });
  const pasteBox = el("textarea", { rows: 2, placeholder: "…or paste a game code from the builder here" });
  const pasteBtn = el("button", { class: "btn ghost", text: "Load pasted code", onclick: async () => {
    const t = pasteBox.value.trim(); if (!t) return;
    try {
      const raw = t.includes("game=") ? decodeURIComponent(t.split("game=")[1]) : t;
      const g = raw.startsWith("{") ? JSON.parse(raw) : await decodeGame(raw);
      const errs = R.validateGame(g); if (errs.length) throw new Error(errs[0]);
      pending = saveGame(g); renderSetup();
    } catch (err) { toast("That code couldn't be read: " + err.message); }
  } });

  const n = pending ? pending.sentences.length : 0;
  const count = el("select", null, ...(n ? Array.from({ length: n }, (_, i) => i + 1).reverse() : [0]).map(k =>
    el("option", { value: k === n ? 0 : k, selected: (sp.count && sp.count === k && k < n) || (!sp.count || sp.count >= n) && k === n }, k === n ? `All ${n}` : String(k))));
  const chosen = pending ? el("div", { class: "chosen" },
    el("div", null, el("div", { class: "eyebrow" }, "Ready to play"), el("h2", null, pending.title || "Untitled set"),
      el("p", { class: "muted" }, `${pending.level || ""} · ${n} sentence${n === 1 ? "" : "s"} · ${R.tokenise(pending.sentences[0].text).length}–${R.tokenise(pending.sentences[n - 1].text).length} words`)),
    el("button", { class: "btn ghost", text: "Change", onclick: () => { pending = null; renderSetup(); } })) : null;

  const list = el("div", { class: "glist" });
  if (!games.length) list.append(el("p", { class: "muted" }, "No saved sentence sets yet. Create one with AI, or try a sample."));
  games.forEach(e => list.append(el("div", { class: "gitem" + (pending && pending.id === e.id ? " sel" : "") },
    el("div", null, el("b", null, e.title), el("div", { class: "muted small" }, `${e.level} · ${e.n} sentences`)),
    el("div", { class: "row" },
      el("button", { class: "btn sm", text: "Choose", onclick: () => { pending = e.game; renderSetup(); } }),
      el("button", { class: "btn ghost sm", text: "🗑", title: "Delete", onclick: () => confirmBox(`Delete “${e.title}” from this computer?`, "Delete", () => { storageSet("ts.games", savedGames().filter(x => x.id !== e.id)); if (pending && pending.id === e.id) pending = null; renderSetup(); }) })))));

  const num = (v, min, max) => el("input", { type: "number", min, max, value: v });
  const base = num(sp.baseSecs, 10, 120), perW = num(sp.perWord, 1, 15);
  const timeNote = el("small", { class: "muted" });
  const showTimes = () => { const b = Number(base.value) || 30, p = Number(perW.value) || 4; timeNote.textContent = `5 words → ${b + 5 * p} s · 10 words → ${b + 10 * p} s · 15 words → ${b + 15 * p} s`; };
  base.oninput = perW.oninput = showTimes; showTimes();
  const theme = el("select", { onchange: e => applyTheme(e.target.value) }, ...THEMES.map(t => el("option", { value: t.id, selected: t.id === (sp.theme || "") }, t.label)));
  const npcN = num(10, 1, 24);
  const npcMix = el("select", null, ...[["mixed", "Mixed abilities"], ["weak", "All weaker"], ["average", "All average"], ["strong", "All stronger"]].map(([v, t]) => el("option", { value: v }, t)));
  const along = el("input", { type: "checkbox", checked: true });
  const phones = el("input", { type: "checkbox", checked: !!CONFIG, disabled: !CONFIG });

  const settings = () => {
    const clamp = (inp, lo, hi, d) => Math.max(lo, Math.min(hi, Math.round(Number(inp.value)) || d));
    const s = { count: Number(count.value) || 0, baseSecs: clamp(base, 10, 120, 30), perWord: clamp(perW, 1, 15, 4), theme: theme.value };
    storageSet("ts.settings", s);
    return s;
  };
  const go = opts => startSession(Object.assign({ settings: settings() }, opts));

  const results = storageGet("ts.results", []);
  app.append(
    el("header", { class: "topbar" }, brand(), el("div", { class: "row" }, el("span", { class: "muted small" }, CONFIG ? "Live games ready" : "Test mode only"), soundControls(), fsButton())),
    el("main", { class: "setup-grid" },
      el("section", { class: "panel" }, el("h2", null, "1 · Choose the sentences"),
        BUILDER_URL ? el("a", { class: "btn big ai-link", href: BUILDER_URL, target: "_blank", rel: "noopener" }, "✨ Create sentences with AI") : null,
        BUILDER_URL ? el("p", { class: "muted small" }, "Opens the sentence builder in Claude. When the sentences are ready, press ▶ Play there to open them here.") : null,
        chosen, list,
        el("div", { class: "row wrap" }, el("button", { class: "btn ghost sm", text: "📂 Load file", onclick: () => fileIn.click() }),
          ...SAMPLES.map(s => el("button", { class: "btn ghost sm", text: "✨ Sample: " + s.title, onclick: () => { pending = saveGame(structuredClone(s)); renderSetup(); } }))),
        pasteBox, pasteBtn, fileIn),
      el("section", { class: "panel" }, el("h2", null, "2 · Game settings"),
        field("Number of sentences", count, pending ? "They keep their easy → harder order." : "Choose a set first."),
        field("Time: seconds to start with", base), field("Time: extra seconds per word", perW, null), timeNote,
        field("Colour theme", theme),
        el("p", { class: "muted small" }, `Teams of up to ${R.MAX_TEAM} are made in the lobby once everyone has joined.`),
        el("button", { class: "btn big wide", disabled: !pending || !CONFIG, text: "▶ Start live game", onclick: () => go({ live: true }) }),
        el("hr"), el("h3", null, "Test mode"),
        field("Number of NPCs", npcN), field("NPC ability", npcMix), field("Play along on a phone preview", along), field("Let real phones join too (QR code)", phones),
        el("button", { class: "btn ghost big wide", disabled: !pending, text: "🤖 Test with NPCs", onclick: () => go({ live: false, npc: { n: Math.max(1, Math.min(24, Number(npcN.value) || 10)), mix: npcMix.value, along: along.checked, phones: phones.checked } }) })),
      results.length ? el("section", { class: "panel" }, el("h2", null, "Past results"),
        ...results.slice(0, 10).map(r => el("div", { class: "gitem" }, el("div", null, el("b", null, r.title), el("div", { class: "muted small" }, new Date(r.at).toLocaleString("en-IE"))),
          el("button", { class: "btn ghost sm", text: "View breakdown", onclick: () => showBreakdown(r) })))) : null));
}

// ============================================================ session
async function startSession({ live, settings, npc }) {
  const game = structuredClone(pending);
  const picked = R.pickSentences(game.sentences, settings.count).map(R.prepare);
  G = {
    live, settings, title: game.title || GAME_NAME, game, level: game.level || "",
    list: picked, idx: -1, phase: "lobby", players: {}, teams: {}, teamOrder: [], teamsMade: false,
    cur: null, paused: false, deadline: 0, duration: 0, remaining: 0, history: [], code: null, net: null,
  };
  applyTheme(settings.theme || "");
  if (live) {
    try {
      const { hostNet } = await import("./ts-net.js?v=20261218101133");
      G.net = await hostNet(CONFIG);
      let code; for (let i = 0; i < 6; i++) { code = makeCode(); if (await G.net.codeFree(code)) break; }
      G.code = code; await G.net.createGame(code);
    } catch (e) { G = null; return toast("Couldn't start the live game: " + (e && e.message)); }
  } else {
    const hub = new SimHub(); G.hub = hub;
    if (CONFIG && npc.phones) {
      try {
        const { hostNet } = await import("./ts-net.js?v=20261218101133");
        const liveNet = await hostNet(CONFIG);
        let code; for (let i = 0; i < 6; i++) { code = makeCode(); if (await liveNet.codeFree(code)) break; }
        G.net = hybridHost(liveNet, hub); G.code = code; G.joinable = true;
        await G.net.createGame(code);
      } catch (e) { console.warn(e); toast("Real phones can't join: the Firebase rules for Typeset may not be published yet. This test uses NPCs only."); G.joinable = false; }
    }
    if (!G.joinable) { G.net = hub.hostApi(); G.code = "TEST"; await G.net.createGame("TEST"); }
    G.bots = makeBots(hub, npc.n, npc.mix, tid => {
      const t = G && G.cur && G.cur.teams[tid];
      if (!t) return null;
      const good = R.goodPrefix(t.answer, G.cur.s.accepted);
      return { wrong: good < t.answer.length, next: R.nextWord(t.answer, good, G.cur.s.accepted) };
    });
    G.bots.forEach((b, i) => setTimeout(() => b.join(), 300 + i * (150 + Math.random() * 250)));
    G.along = npc.along;
  }
  wire(); publishState(); render();
}

function wire() {
  G.net.onPlayers(obj => {
    let changed = false;
    for (const [uid, p] of Object.entries(obj)) {
      if (!p || typeof p !== "object" || !p.name) continue;
      const known = G.players[uid];
      if (!known) {
        G.players[uid] = { name: clean(p.name, 16) || "Player", emoji: clean(p.emoji, 8) || "🙂", kicked: !!p.kicked, team: null };
        changed = true;
        if (G.phase === "lobby") sfx.pop();
        if (G.teamsMade && !G.drawing) addToTeam(uid);
      } else if (!known.kicked) {
        const n = clean(p.name, 16) || known.name, e = clean(p.emoji, 8) || known.emoji;
        if (n !== known.name || e !== known.emoji) { known.name = n; known.emoji = e; changed = true; }
      }
    }
    if (changed) { publishState(); publishTeams(); if (["lobby", "reveal", "end"].includes(G.phase) && !G.drawing) render(); }
  });
  startTick();
}

const active = () => Object.entries(G.players).filter(([, p]) => !p.kicked);
const members = tid => G.teams[tid] ? G.teams[tid].members.filter(u => G.players[u] && !G.players[u].kicked) : [];
const liveTeams = () => G.teamOrder.filter(tid => members(tid).length);
// Teams playing the current sentence (a team made mid-sentence starts with the next one).
const curTeams = () => G.cur ? liveTeams().filter(tid => G.cur.teams[tid]) : [];
const now = () => G.net.now();

// ============================================================ teams
function newTeam() {
  const used = new Set(G.teamOrder);
  const info = R.TEAMS.find(t => !used.has(t.id));
  if (!info) return null;
  G.teams[info.id] = G.teams[info.id] ? Object.assign(G.teams[info.id], { members: [] }) : { id: info.id, members: [], score: 0, correct: 0, firsts: 0, hints: 0, listening: false };
  G.teamOrder.push(info.id);
  listenTeam(info.id);
  return info.id;
}
function listenTeam(tid) {
  if (G.teams[tid].listening) return;
  G.teams[tid].listening = true;
  G.net.onActs(tid, (t, a) => onAct(t, a));
}
function setTeamOf(uid, tid) {
  const old = G.players[uid].team;
  if (old && G.teams[old]) G.teams[old].members = G.teams[old].members.filter(u => u !== uid);
  G.players[uid].team = tid;
  if (tid) G.teams[tid].members.push(uid);
  G.net.updatePlayer(uid, { team: tid }).catch(() => {});
}
// The team draw: names jiggle in a pile with a drumroll, the empty team cards stamp in,
// then each name flies into its team one at a time. Each phone finds out the moment its name lands.
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function drawTeams() {
  if (!G || G.drawing) return;
  const ps = shuffle(active().map(([u]) => u));
  if (!ps.length) return;
  const token = G.drawToken = Math.random();
  const alive = () => G && G.drawToken === token && G.phase === "lobby";
  G.drawing = true; G.teamsMade = false;
  for (const u of ps) if (G.players[u].team) setTeamOf(u, null);
  const groups = R.makeTeams(ps);
  G.teamOrder = [];
  for (let i = 0; i < groups.length; i++) newTeam();
  publishTeams(); publishState();
  stopMusic(0.3);
  render();
  X.drumroll(2.4);
  await sleep(500);
  for (const tid of G.teamOrder) {
    if (!alive()) return;
    const c = app.querySelector("#dt-" + tid);
    if (c) { c.classList.remove("pending"); c.classList.add("stampin"); }
    X.stamp();
    await sleep(Math.max(180, 900 / G.teamOrder.length));
  }
  await sleep(900);
  const deal = [];
  for (let i = 0; i < R.MAX_TEAM; i++) groups.forEach((g, t) => { if (g[i]) deal.push([g[i], G.teamOrder[t]]); });
  const step = Math.max(260, Math.min(650, 9000 / deal.length));
  const head = app.querySelector(".drawview h2");
  for (const [u, tid] of deal) {
    if (!alive()) return;
    const chip = app.querySelector("#chip-" + CSS.escape(u)), grid = app.querySelector("#dg-" + tid);
    if (chip && grid) {
      const a = chip.getBoundingClientRect();
      chip.classList.remove("jiggle");
      grid.append(chip);
      const b = chip.getBoundingClientRect();
      chip.animate([{ transform: `translate(${a.left - b.left}px,${a.top - b.top}px) scale(1.3) rotate(-10deg)`, zIndex: 5 }, { transform: "translate(0,0) scale(1.15) rotate(3deg)", offset: 0.75 }, { transform: "none" }],
        { duration: Math.min(700, step * 1.4), easing: "cubic-bezier(.25,1,.4,1)" });
      const n = grid.parentElement.querySelector(".tc-count"); if (n) n.textContent = `${grid.children.length}`;
    }
    X.place();
    setTeamOf(u, tid); pushTeam(tid);
    await sleep(step);
  }
  if (!alive()) return;
  if (head) head.textContent = "Here are your teams!";
  X.cymbal();
  confetti({ power: 140, colours: G.teamOrder.map(t => R.teamInfo(t).ink).concat(["#f4ead5"]) });
  app.querySelectorAll(".drawview .teamcard").forEach((c, i) => setTimeout(() => c.classList.add("flash"), i * 120));
  await sleep(2200);
  if (!alive()) return;
  G.drawing = false; G.teamsMade = true;
  // Anyone who joined during the draw goes into the smallest team.
  for (const [u, p] of active()) if (!p.team) addToTeam(u);
  publishTeams(); publishState(); render();
}
function drawView() {
  const chips = active().filter(([, p]) => !p.team).map(([u, p], i) =>
    el("span", { class: "pchip jiggle", id: "chip-" + u, style: `--d:${(i % 7) * -0.13}s` }, `${p.emoji} ${p.name}`));
  return el("div", { class: "drawview" },
    el("h2", { class: "disp huge" }, "Picking the teams…"),
    el("div", { class: "pile" }, ...chips),
    el("div", { class: "teamcards draw" }, ...G.teamOrder.map(tid => el("div", { class: "teamcard pending", id: "dt-" + tid, style: "--team:" + R.teamInfo(tid).ink },
      el("div", { class: "tc-head" }, teamLabel(tid), el("span", { class: "muted small tc-count" }, "0")),
      el("div", { class: "pgrid", id: "dg-" + tid })))));
}
function makeTeams() { drawTeams(); }
// Instant version (used if the game starts before teams were drawn).
function makeTeamsNow() {
  // Keep team colours that already exist; rebuild membership from scratch.
  for (const tid of G.teamOrder) G.teams[tid].members = [];
  const groups = R.makeTeams(shuffle(active().map(([u]) => u)));
  while (G.teamOrder.length < groups.length) newTeam();
  G.teamOrder.forEach((tid, i) => (groups[i] || []).forEach(u => setTeamOf(u, tid)));
  // Drop teams left empty in the lobby.
  if (G.phase === "lobby") G.teamOrder = G.teamOrder.filter(tid => G.teams[tid].members.length);
  G.teamsMade = true;
  publishTeams(); publishState(); render();
}
// A late arrival joins the smallest team with room, or a new team if all are full.
function addToTeam(uid) {
  const open = liveTeams().filter(t => members(t).length < R.MAX_TEAM).sort((a, b) => members(a).length - members(b).length);
  let tid = open[0];
  if (!tid) tid = G.teamOrder.find(t => !members(t).length) || newTeam() || liveTeams().sort((a, b) => members(a).length - members(b).length)[0];
  setTeamOf(uid, tid);
  if (G.cur && G.cur.teams[tid]) pushTeam(tid);
}
function teamPub(tid) {
  const info = R.teamInfo(tid);
  const ms = members(tid).map(u => ({ u, n: G.players[u].name, e: G.players[u].emoji }));
  const base = { id: tid, name: info.name, members: ms };
  const t = G.cur && G.cur.teams[tid];
  if (!t) return base;
  return Object.assign(base, {
    r: G.cur.key, n: G.cur.s.tiles.length,
    answer: t.answer.map(x => Object.assign({ id: x.id, w: x.w }, x.lock ? { lock: 1 } : {}, x.h ? { h: 1 } : {})),
    got: Object.fromEntries(Object.keys(t.hands).map(u => [u, 1])),
    hands: Object.fromEntries(Object.entries(t.hands).map(([u, h]) => [u, h.map(x => ({ id: x.id, w: x.w }))])),
    done: !!t.done, rank: t.rank || 0, wrong: t.tries, hintKey: t.hinted ? 1 : 0, busy: !!t.busy,
  });
}
function pushTeam(tid) { G.net.setTeam(tid, JSON.parse(JSON.stringify(teamPub(tid)))).catch(e => console.warn(e)); }
function publishTeams() { for (const tid of G.teamOrder) pushTeam(tid); }

function publishState() {
  const s = { phase: G.phase, drawing: !!G.drawing, total: G.list.length, idx: Math.max(0, G.idx), theme: G.settings.theme || "", title: G.title, count: active().length, paused: !!G.paused };
  const c = G.cur;
  if (c && ["intro", "play", "reveal"].includes(G.phase)) {
    Object.assign(s, { key: c.key, n: c.s.tiles.length, deadline: G.deadline, duration: G.duration, teams: curTeams().length, finished: c.finished.length });
    if (G.paused) s.remaining = G.remaining;
  }
  if (G.phase === "reveal" && c) s.res = { text: c.s.text, ranks: Object.fromEntries(c.finished.map((t, i) => [t, i + 1])), pts: c.pts };
  if (G.phase === "end") s.standings = standings().map(x => ({ tid: x.tid, score: x.score, place: x.place }));
  G.net.setState(JSON.parse(JSON.stringify(s))).catch(e => console.warn(e));
}

// ============================================================ sentences
function startGame() {
  if (!active().length) return;
  if (G.drawing) return;
  if (!G.teamsMade) makeTeamsNow();
  nextSentence();
}
function nextSentence() {
  G.idx++;
  if (G.idx >= G.list.length) return finish();
  const s = G.list[G.idx];
  const key = "s" + G.idx + "x" + Date.now().toString(36);
  const teams = {};
  for (const tid of liveTeams()) teams[tid] = { answer: [], hands: R.deal(s.tiles, members(tid), shuffle), done: false, rank: 0, tries: 0, hinted: false, busy: false, startMs: 0, doneMs: 0 };
  G.cur = { key, s, teams, finished: [], pts: {} };
  G.duration = R.timeFor(s.tiles.length, G.settings);
  G.deadline = now() + INTRO_MS + G.duration * 1000;
  G.paused = false;
  G.phase = "intro";
  X.start();
  stopMusic(0.5);
  publishTeams(); publishState(); render();
  clearTimeout(G.introT);
  G.introT = setTimeout(() => { if (G && G.phase === "intro") beginPlay(); }, INTRO_MS);
}
function beginPlay() {
  G.phase = "play";
  G.deadline = now() + G.duration * 1000;
  for (const t of Object.values(G.cur.teams)) t.startMs = now();
  X.bell(); playMusic("tsWork");
  publishState(); render();
}

function onAct(tid, a) {
  if (!G || G.phase !== "play" || G.paused || !a || !G.cur || a.r !== G.cur.key) return;
  const t = G.cur.teams[tid];
  if (!t || t.done || t.busy) return;
  const p = G.players[a.u];
  if (!p || p.kicked || p.team !== tid) return;
  if (a.k === "p") {
    const hand = t.hands[a.u] || [];
    const i = hand.findIndex(x => x.id === a.id);
    if (i < 0) return;
    const [tile] = hand.splice(i, 1);
    t.answer.push({ id: tile.id, w: tile.w, o: a.u });
    X.place(true);
    if (t.answer.length === G.cur.s.tiles.length) return check(tid);
  } else if (a.k === "u") {
    const last = t.answer[t.answer.length - 1];
    if (!last || last.lock) return;
    t.answer.pop();
    returnTile(t, tid, last);
  } else return;
  pushTeam(tid); refreshTray(tid);
}
function returnTile(t, tid, tile) {
  const owner = t.hands[tile.o] && members(tid).includes(tile.o) ? tile.o : members(tid)[0];
  if (!owner) return;
  (t.hands[owner] = t.hands[owner] || []).push({ id: tile.id, w: tile.w });
}
function check(tid) {
  const t = G.cur.teams[tid];
  if (R.isCorrect(t.answer, G.cur.s.accepted)) return teamDone(tid);
  t.tries++; t.busy = true;
  X.wrong();
  pushTeam(tid); refreshTray(tid);
  const key = G.cur.key;
  setTimeout(() => {
    if (!G || !G.cur || G.cur.key !== key || t.done) return;
    // Everything except words fixed by a hint goes back to its owner.
    const keep = t.answer.filter(x => x.lock);
    t.answer.filter(x => !x.lock).forEach(x => returnTile(t, tid, x));
    t.answer = keep; t.busy = false;
    pushTeam(tid); refreshTray(tid);
  }, WRONG_MS);
}
function teamDone(tid) {
  const c = G.cur, t = c.teams[tid];
  t.done = true; t.busy = false; t.doneMs = now();
  c.finished.push(tid); t.rank = c.finished.length;
  const pts = R.pointsFor(t.rank);
  c.pts[tid] = pts;
  const T = G.teams[tid]; T.score += pts; T.correct++; if (t.rank === 1) T.firsts++;
  X.done(t.rank);
  pushTeam(tid); publishState(); refreshTray(tid, true);
  if (curTeams().every(id => c.teams[id].done)) setTimeout(() => { if (G && G.cur === c && G.phase === "play") endSentence("all"); }, 900);
}
function giveHint(tid, why) {
  const c = G.cur, t = c.teams[tid];
  if (!t || t.done || t.busy || t.hinted) return;
  const good = R.goodPrefix(t.answer, c.s.accepted);
  // Take back anything after the part that's right so far.
  t.answer.splice(good).forEach(x => returnTile(t, tid, x));
  const want = R.nextWord(t.answer, good, c.s.accepted);
  if (!want) return;
  let found = null;
  for (const [u, h] of Object.entries(t.hands)) { const i = h.findIndex(x => R.norm(x.w) === want); if (i >= 0) { found = h.splice(i, 1)[0]; found.o = u; break; } }
  if (!found) return;
  t.answer.forEach(x => { x.lock = true; });
  t.answer.push({ id: found.id, w: found.w, o: found.o, lock: true, h: true });
  t.hinted = true; t.hintWhy = why; G.teams[tid].hints++;
  if (t.answer.length === c.s.tiles.length) return check(tid);
  pushTeam(tid); refreshTray(tid);
}
function endSentence(reason) {
  if (G.phase !== "play") return;
  const c = G.cur;
  G.phase = "reveal"; G.paused = false;
  stopMusic(0.6);
  if (reason === "time") X.timeUp();
  G.history.push({
    text: c.s.text, alts: c.s.alts, words: c.s.tiles.length, secs: G.duration,
    teams: Object.fromEntries(Object.entries(c.teams).map(([tid, t]) => [tid, { rank: t.rank || 0, secs: t.done ? Math.round((t.doneMs - t.startMs) / 100) / 10 : null, tries: t.tries, hint: t.hinted, pts: c.pts[tid] || 0 }])),
  });
  publishState(); render();
}
function standings() {
  const list = G.teamOrder.filter(tid => G.teams[tid].correct || members(tid).length).map(tid => ({ tid, ...G.teams[tid] }));
  list.sort((a, b) => b.score - a.score || b.firsts - a.firsts);
  list.forEach((x, i) => { x.place = i > 0 && x.score === list[i - 1].score && x.firsts === list[i - 1].firsts ? list[i - 1].place : i + 1; });
  return list;
}
// Ending part-way through goes straight to the winners; from the lobby or the podium it closes the game.
function endPressed() {
  if (G.phase === "lobby") return confirmBox("Close this game?", "Close game", () => endGame());
  if (G.phase === "end") return confirmBox("Close the game for students?", "Close game", () => endGame());
  confirmBox("End the game now and show the winners?", "End and show winners", endEarly);
}
function endEarly() {
  if (!G) return;
  clearTimeout(G.introT);
  if (G.phase === "play") endSentence("skip");   // the sentence in progress counts for teams that finished it
  G.endedEarly = true;
  finish();
}
function finish() {
  G.phase = "end"; G.cur = null;
  stopMusic(0.4);
  saveResults();
  publishState(); render();
  setTimeout(() => { X.fanfare(); confetti({ power: 160, colours: INKS.concat(["#f4ead5"]) }); confettiRain(4, INKS); setTimeout(() => X.applause(), 600); }, 400);
}

// ============================================================ teacher controls
function togglePause() {
  if (G.phase !== "play") return;
  if (!G.paused) { G.paused = true; G.remaining = Math.max(0, G.deadline - now()); X.pause(); }
  else { G.paused = false; G.deadline = now() + G.remaining; }
  publishState(); render();
}
function addTime() { if (G.phase !== "play") return; if (G.paused) G.remaining += 10000; else G.deadline += 10000; G.duration += 10; publishState(); render(); }

// ============================================================ results
function breakdownData() {
  return { v: 1, title: G.title, at: Date.now(), teams: G.teamOrder.map(tid => ({ tid, name: R.teamInfo(tid).name, sym: R.teamInfo(tid).sym, score: G.teams[tid].score, members: G.teams[tid].members.map(u => `${G.players[u].emoji} ${G.players[u].name}`) })), history: G.history };
}
function saveResults() { if (!G.live) return; const list = storageGet("ts.results", []); list.unshift(breakdownData()); storageSet("ts.results", list.slice(0, 20)); }
function showBreakdown(b) {
  const tids = b.teams.map(t => t.tid);
  modal(el("div", null, el("h2", null, "📊 Breakdown (teacher view)"), el("p", { class: "muted" }, b.title),
    el("div", { class: "tablewrap" }, el("table", null,
      el("thead", null, el("tr", null, el("th", null, "Sentence"), ...b.teams.map(t => el("th", null, `${t.sym} ${t.name}`)))),
      el("tbody", null, ...b.history.map((h, i) => el("tr", null, el("td", null, `${i + 1}. ${h.text}`),
        ...tids.map(tid => { const r = h.teams[tid]; return el("td", null, !r ? "—" : r.rank ? `${R.ordinal(r.rank)} · ${r.secs} s` : "✗ time", r && r.tries ? el("div", { class: "muted small" }, `${r.tries} wrong ${r.tries === 1 ? "try" : "tries"}`) : null, r && r.hint ? el("div", { class: "muted small" }, "💡 hint") : null); }))),
        el("tr", { class: "total" }, el("td", null, "Total points"), ...b.teams.map(t => el("td", null, el("b", null, t.score))))))),
    el("h3", null, "Teams"), el("ul", null, ...b.teams.map(t => el("li", null, `${t.sym} ${t.name}: ${t.members.join(", ")}`))),
    el("button", { class: "btn", text: "Close", onclick: closeModal })), true);
}

// ============================================================ rendering
function joinUrl() {
  if (!G || !(G.live || G.joinable)) return "";
  return location.href.split("#")[0].replace(/host\.html.*$/, "") + "?g=" + G.code;
}
function topbar() {
  return el("header", { class: "topbar" },
    brand(G.title),
    el("div", { class: "row" },
      G.idx >= 0 && G.phase !== "end" ? el("span", { class: "pill" }, `Sentence ${G.idx + 1} of ${G.list.length}`) : null,
      el("span", { class: "pill" }, G.live || G.joinable ? "Code " : "", el("b", null, G.code)), G.hub ? el("span", { class: "pill test" }, "🤖 Test mode") : null,
      soundControls(), el("span", { class: "muted" }, `👥 ${active().length}`),
      G.phase !== "end" && (G.live || G.joinable) ? el("button", { class: "btn ghost sm", text: "📱 QR", onclick: showQR }) : null,
      el("button", { class: "btn ghost sm", text: "👥 Teams", onclick: teamsModal }), fsButton(),
      el("button", { class: "btn ghost sm", text: "✕ End", onclick: endPressed })));
}

function render() {
  if (!G) return renderSetup();
  app.className = "ts-host play" + (G.hub && G.along ? " with-phone" : "");
  const keepPhone = app.querySelector(".phone-wrap");
  app.textContent = "";
  const viewKey = [G.phase, G.idx].join("|");
  const fresh = viewKey !== lastViewKey; lastViewKey = viewKey;
  const main = el("main", { class: "stage" + (fresh ? " fresh" : "") });
  app.append(topbar(), main);
  const v = { lobby: G.drawing ? drawView : lobbyView, intro: introView, play: playView, reveal: revealView, end: endView }[G.phase];
  if (v) main.append(v(fresh));
  if (G.phase === "lobby" && !G.drawing) playMusic("tsLobby");
  if (G.hub && G.along) {
    if (keepPhone) app.append(keepPhone);
    else {
      const ph = el("div", { class: "phone-screen" });
      app.append(el("aside", { class: "phone-wrap" }, el("div", { class: "phone-label" }, "📱 Your phone (preview)"), ph));
      mountPlayer(ph, G.hub.playerApi("you"), { code: "TEST", profileKey: "sim", hideCode: true });
    }
  }
  updateClocks();
}

const teamLabel = tid => { const i = R.teamInfo(tid); return el("span", { class: "tlabel", style: "--team:" + i.ink }, el("i", null, i.sym), " ", i.name); };

function lobbyView() {
  const ps = active();
  G.seen = G.seen || {};
  const qr = el("div", { class: "qr" });
  if (G.live || G.joinable) makeQR(qr, joinUrl(), 280); else qr.append(el("div", { class: "qr-ph" }, "🤖", el("small", null, CONFIG ? "Real phones can't join this test. Tick “Let real phones join” in setup; if it's ticked, the Firebase rules may not be published yet." : "Test mode: NPCs join by themselves")));
  const chip = u => { const p = G.players[u]; const c = el("button", { class: "pchip" + (G.seen[u] ? "" : " new"), onclick: () => editPlayer(u) }, `${p.emoji} ${p.name}`); return c; };
  let body;
  if (!G.teamsMade) {
    body = [el("h2", null, `Players (${ps.length})`),
      ps.length ? el("div", { class: "pgrid" }, ...ps.map(([u]) => chip(u))) : el("p", { class: "muted" }, "Waiting for players…"),
      el("p", { class: "muted small" }, `When everyone is in, make the teams (up to ${R.MAX_TEAM} per team). Tap a player to rename or remove them.`),
      el("div", { class: "row gap" }, el("button", { class: "btn gold big", disabled: !ps.length, text: "🥁 Draw the teams →", onclick: makeTeams }))];
  } else {
    body = [el("h2", null, `Teams (${ps.length} players)`),
      el("div", { class: "teamcards" }, ...liveTeams().map(tid => el("div", { class: "teamcard", style: "--team:" + R.teamInfo(tid).ink },
        el("div", { class: "tc-head" }, teamLabel(tid), el("span", { class: "muted small" }, `${members(tid).length}/${R.MAX_TEAM}`)),
        el("div", { class: "pgrid" }, ...members(tid).map(chip))))),
      el("p", { class: "muted small" }, "Tap a player to move them to another team, rename or remove them. Late arrivals join the smallest team."),
      el("div", { class: "row gap" },
        el("button", { class: "btn ghost", text: "🔀 Draw again", onclick: makeTeams }),
        el("button", { class: "btn gold big", disabled: !ps.length, text: "Start the game →", onclick: startGame }))];
  }
  ps.forEach(([u]) => { G.seen[u] = 1; });
  return el("div", { class: "lobby" },
    el("div", { class: "card joinbox" }, el("h2", null, "Scan to join"), qr, G.live || G.joinable ? el("p", { class: "joinurl" }, joinUrl()) : null, G.live || G.joinable ? el("p", { class: "bigcode" }, G.code) : null),
    el("div", { class: "card" }, ...body,
      el("div", { class: "rules" },
        el("p", null, "🧩 Each phone gets some of the words. Work together to build the sentence in the right order."),
        el("p", null, "↶ Anyone can undo the last word. A wrong sentence breaks up and you try again, with no penalty."),
        el("p", null, `🏆 Every correct sentence scores ${R.POINTS.correct}. The first three teams to finish get a bonus (+${R.POINTS.bonus.join(", +")}).`))));
}

function introView() {
  const s = G.cur.s;
  return el("div", { class: "center-view intro" },
    el("div", { class: "eyebrow big" }, `Sentence ${G.idx + 1} of ${G.list.length}`),
    el("div", { class: "blocks-drop tv" }, ...s.tiles.map((_, i) => el("span", { style: { animationDelay: i * 0.07 + "s" } }))),
    el("h2", { class: "disp huge" }, `${s.tiles.length} words`),
    el("p", { class: "muted" }, `${G.duration} seconds`));
}

function trayRow(tid) {
  const c = G.cur, t = c.teams[tid], n = c.s.tiles.length, info = R.teamInfo(tid);
  const slots = [];
  for (let i = 0; i < n; i++) slots.push(el("span", { class: "blk" + (t && i < t.answer.length ? " on" : "") }));
  return el("div", { class: "tray" + (t && t.done ? " done" : "") + (t && t.busy ? " wrongshake" : ""), id: "tray-" + tid, style: "--team:" + info.ink },
    el("div", { class: "tray-label" }, el("i", null, info.sym), el("b", null, info.name)),
    el("div", { class: "stick" }, ...slots),
    el("div", { class: "tray-stamp" }, t && t.done ? el("span", { class: "stamp r" + t.rank }, t.rank <= 3 ? R.ordinal(t.rank) : "✓") : null));
}
// Redraw one team's tray without rebuilding the whole screen.
function refreshTray(tid, stamped) {
  if (!G || G.phase !== "play") return;
  const old = app.querySelector("#tray-" + tid);
  if (!old) return;
  const fresh = trayRow(tid);
  if (!stamped) fresh.querySelector(".stamp")?.classList.add("still");
  old.replaceWith(fresh);
  const fin = app.querySelector(".js-finished"); if (fin) fin.textContent = finishedText();
}
const finishedText = () => { const n = curTeams().length; return `${G.cur.finished.length} of ${n} team${n === 1 ? "" : "s"} finished`; };

function playView() {
  return el("div", { class: "playview" },
    el("div", { class: "playhead" },
      el("div", null, el("div", { class: "eyebrow" }, `Sentence ${G.idx + 1} of ${G.list.length}`), el("h2", { class: "disp" }, `${G.cur.s.tiles.length} words`)),
      el("div", { class: "bigclock js-clock" }, el("div", { class: "strip" }, el("i")), el("b", { class: "secs" }))),
    el("div", { class: "trays" }, ...curTeams().map(trayRow)),
    el("div", { class: "playfoot" }, el("span", { class: "muted js-finished" }, finishedText()),
      el("div", { class: "row gap" },
        el("button", { class: "btn ghost sm", text: G.paused ? "▶ Resume (P)" : "⏸ Pause (P)", onclick: togglePause }),
        el("button", { class: "btn ghost sm", text: "+10 s", onclick: addTime }),
        el("button", { class: "btn ghost sm", text: "⏭ End this sentence", onclick: () => endSentence("skip") }))));
}

function revealView(fresh) {
  const c = G.cur, h = G.history[G.history.length - 1];
  const line = el("div", { class: "reveal-line" + (c.s.tiles.length > 11 ? " xlong" : c.s.tiles.length > 7 ? " long" : "") }, ...c.s.tiles.map((w, i) => el("span", { class: "rtile", style: { animationDelay: (fresh ? 0.25 + i * 0.12 : 0) + "s" } }, w)));
  if (fresh) c.s.tiles.forEach((_, i) => setTimeout(() => X.revealTile(), 250 + i * 120));
  const after = fresh ? 0.4 + c.s.tiles.length * 0.12 : 0;
  const rows = Object.keys(c.teams).sort((a, b) => (c.teams[a].rank || 99) - (c.teams[b].rank || 99));
  if (fresh) setTimeout(() => { if (G && G.phase === "reveal") X.stamp(); }, after * 1000 + 300);
  const last = G.idx >= G.list.length - 1;
  return el("div", { class: "revealview" },
    el("div", { class: "eyebrow big" }, `Sentence ${G.idx + 1} of ${G.list.length}`),
    line,
    c.s.alts.length ? el("p", { class: "alts", style: { animationDelay: after + "s" } }, "Also correct: ", c.s.alts.join("  ·  ")) : null,
    el("div", { class: "results", style: { animationDelay: after + 0.2 + "s" } }, ...rows.map(tid => {
      const t = c.teams[tid], r = h.teams[tid];
      return el("div", { class: "resrow", style: "--team:" + R.teamInfo(tid).ink }, teamLabel(tid),
        el("span", { class: "stamp sm " + (t.rank ? "r" + t.rank : "miss") }, t.rank ? (t.rank <= 3 ? R.ordinal(t.rank) : "✓") : "✗"),
        el("span", { class: "muted" }, t.rank ? `${r.secs} s` : "Time's up"),
        el("span", { class: "gain" }, c.pts[tid] ? `+${c.pts[tid]}` : ""),
        el("b", { class: "total" }, `${G.teams[tid].score} pts`));
    })),
    el("div", { class: "row gap center" }, el("button", { class: "btn gold big", text: last ? "See the final results →" : "Next sentence →", onclick: nextSentence })));
}

function endView() {
  const st = standings();
  // Podium shows the top three teams (ties share a place and a step height).
  const pod = [st[1] || null, st[0] || null, st[2] || null];
  const winners = st.filter(x => x.place === 1);
  const names = winners.map(x => R.teamInfo(x.tid).name);
  const headline = !st.length ? "Game over" : winners.length === 1 ? `${names[0]} team wins!`
    : winners.length === st.length && !st[0].score ? "It's a draw!" : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]} share the win!`;
  return el("div", { class: "endview" },
    G.endedEarly ? el("div", { class: "eyebrow big" }, `Game ended after ${G.history.length} of ${G.list.length} sentences`) : null,
    el("h2", { class: "disp huge" }, headline),
    el("div", { class: "podium" }, ...pod.map((x, i) => x ? el("div", { class: "pod p" + x.place, style: "--team:" + R.teamInfo(x.tid).ink },
      el("div", { class: "pod-sym" }, R.teamInfo(x.tid).sym), el("b", null, R.teamInfo(x.tid).name), el("div", { class: "pod-score" }, `${x.score} pts`),
      el("div", { class: "pod-names" }, members(x.tid).map(u => G.players[u].emoji + " " + G.players[u].name).join(" · ")),
      el("div", { class: "pod-step" }, R.ordinal(x.place))) : el("div", { class: "pod empty" }))),
    st.length > 3 ? el("div", { class: "results" }, ...st.slice(3).map(x => el("div", { class: "resrow", style: "--team:" + R.teamInfo(x.tid).ink }, el("span", null, R.ordinal(x.place)), teamLabel(x.tid), el("b", { class: "total" }, `${x.score} pts`)))) : null,
    el("div", { class: "row gap center" },
      el("button", { class: "btn ghost", text: "📊 Breakdown", onclick: () => showBreakdown(breakdownData()) }),
      el("button", { class: "btn ghost", text: "🔁 Play again", onclick: () => { const g = G.game; endGame(true); pending = g; renderSetup(); } }),
      el("button", { class: "btn", text: "Close game for students", onclick: () => endGame() })));
}

function soundControls() {
  const pr = audioPrefs();
  const mus = el("button", { class: "btn ghost sm" + (pr.music ? "" : " off"), title: "Music on/off", text: pr.music ? "🎵" : "🎵 Off", onclick: () => { unlock(); const v = !audioPrefs().music; setPref("music", v); mus.textContent = v ? "🎵" : "🎵 Off"; } });
  const fx = el("button", { class: "btn ghost sm" + (pr.sfx ? "" : " off"), title: "Sound effects on/off", text: pr.sfx ? "🔊" : "🔇", onclick: () => { unlock(); const v = !audioPrefs().sfx; setPref("sfx", v); fx.textContent = v ? "🔊" : "🔇"; if (v) sfx.blip(); } });
  const vol = el("input", { type: "range", min: 0, max: 1, step: 0.05, value: pr.vol, class: "vol", title: "Volume", oninput: e => { unlock(); setPref("vol", Number(e.target.value)); } });
  return el("span", { class: "row" }, mus, fx, vol);
}

// ============================================================ dialogs
function editPlayer(uid) {
  const p = G.players[uid];
  const name = el("input", { type: "text", value: p.name, maxlength: 16 });
  const moveTo = G.teamsMade ? el("div", { class: "row wrap" }, el("span", { class: "muted small" }, "Move to:"),
    ...G.teamOrder.filter(t => t !== p.team && (members(t).length < R.MAX_TEAM || true)).map(t => el("button", { class: "btn ghost sm", style: "--team:" + R.teamInfo(t).ink, onclick: () => { movePlayer(uid, t); closeModal(); } }, teamLabel(t))),
    G.teamOrder.length < R.MAX_TEAMS ? el("button", { class: "btn ghost sm", text: "＋ New team", onclick: () => { movePlayer(uid, newTeam()); closeModal(); } }) : null) : null;
  modal(el("div", null, el("h2", null, `${p.emoji} Edit player`), field("Name", name), moveTo,
    G.cur && G.phase === "play" ? el("p", { class: "muted small" }, "Moving a player during a sentence takes effect from the next sentence.") : null,
    el("div", { class: "row gap" },
      el("button", { class: "btn", text: "Save", onclick: () => { const n = clean(name.value, 16) || p.name; p.name = n; G.net.updatePlayer(uid, { name: n }).catch(() => {}); closeModal(); publishTeams(); render(); } }),
      el("button", { class: "btn danger", text: "Remove from game", onclick: () => { removePlayer(uid); closeModal(); } }),
      el("button", { class: "btn ghost", text: "Cancel", onclick: closeModal }))));
}
// A player leaving mid-sentence hands their words to their teammates.
function handOver(uid, tid) {
  const t = G.cur && G.cur.teams[tid];
  if (!t || !t.hands[uid]) return;
  const left = t.hands[uid]; delete t.hands[uid];
  const others = members(tid).filter(u => u !== uid);
  if (!others.length) return;
  left.forEach((x, i) => (t.hands[others[i % others.length]] = t.hands[others[i % others.length]] || []).push(x));
  t.answer.forEach(x => { if (x.o === uid) x.o = others[0]; });
}
function movePlayer(uid, tid) {
  if (!tid) return;
  const old = G.players[uid].team;
  if (old && G.cur && G.phase === "play") handOver(uid, old);
  setTeamOf(uid, tid);
  if (G.cur && G.cur.teams[tid] && !G.cur.teams[tid].hands[uid]) G.cur.teams[tid].hands[uid] = [];
  if (G.phase === "lobby") G.teamOrder = G.teamOrder.filter(t => G.teams[t].members.length);
  publishTeams(); publishState(); render();
}
function removePlayer(uid) {
  const p = G.players[uid];
  const tid = p.team;
  if (tid && G.cur && G.phase === "play") handOver(uid, tid);
  p.kicked = true;
  if (tid) G.teams[tid].members = G.teams[tid].members.filter(u => u !== uid);
  G.net.updatePlayer(uid, { kicked: true }).catch(() => {});
  if (G.phase === "lobby" && tid && !G.teams[tid].members.length) G.teamOrder = G.teamOrder.filter(t => t !== tid);
  publishTeams(); publishState(); render();
  if (G.phase === "play" && G.cur && curTeams().every(id => G.cur.teams[id].done)) endSentence("all");
}
function teamsModal() {
  modal(el("div", null, el("h2", null, "Teams"), el("p", { class: "muted small" }, "Tap a player to move, rename or remove them."),
    G.teamsMade ? el("div", { class: "teamcards" }, ...liveTeams().map(tid => el("div", { class: "teamcard", style: "--team:" + R.teamInfo(tid).ink },
      el("div", { class: "tc-head" }, teamLabel(tid), el("b", null, `${G.teams[tid].score} pts`)),
      el("div", { class: "pgrid" }, ...members(tid).map(u => el("button", { class: "pchip", onclick: () => editPlayer(u) }, `${G.players[u].emoji} ${G.players[u].name}`))))))
      : el("div", { class: "pgrid" }, ...active().map(([u, p]) => el("button", { class: "pchip", onclick: () => editPlayer(u) }, `${p.emoji} ${p.name}`))),
    el("div", { class: "row gap" }, el("button", { class: "btn ghost", text: "Close", onclick: closeModal }))), true);
}
function showQR() {
  const box = el("div", { class: "qr big" });
  makeQR(box, joinUrl(), 420);
  modal(el("div", { class: "center" }, el("h2", null, "Scan to join"), box, el("p", { class: "bigcode" }, G.code), el("p", { class: "joinurl" }, joinUrl()),
    el("button", { class: "btn", text: "Close", onclick: closeModal })), true);
}
function makeQR(node, text, size) {
  try { new window.QRCode(node, { text, width: size, height: size, colorDark: "#1d1712", colorLight: "#fbf5e8", correctLevel: window.QRCode.CorrectLevel.M }); }
  catch { node.append(el("p", { class: "muted" }, "QR code unavailable: use the link below.")); }
}
function modal(content, wide) {
  closeModal();
  const ov = el("div", { class: "modal-ov", onclick: e => { if (e.target === ov) closeModal(); } }, el("div", { class: "modal" + (wide ? " wide" : "") }, content));
  document.body.append(ov);
}
function closeModal() { document.querySelectorAll(".modal-ov").forEach(m => m.remove()); }
function confirmBox(msg, okText, fn) {
  modal(el("div", null, el("p", null, msg), el("div", { class: "row gap" },
    el("button", { class: "btn", text: okText, onclick: () => { closeModal(); fn(); } }),
    el("button", { class: "btn ghost", text: "Cancel", onclick: closeModal }))));
}
export function toast(msg) { const t = el("div", { class: "toast" }, msg); document.body.append(t); setTimeout(() => t.remove(), 4500); }

function endGame(silent) {
  if (!G) return;
  stopTick(); stopMusic(0.3);
  clearTimeout(G.introT);
  G.net.destroy().catch(() => {});
  if (G.bots) G.bots.forEach(b => clearTimeout(b.timer));
  G = null;
  if (!silent) renderSetup();
}

// ============================================================ clock
function startTick() {
  stopTick();
  tick = setInterval(() => {
    if (!G || G.phase !== "play" || G.paused) return updateClocks();
    const t = now(), left = G.deadline - t, secs = Math.ceil(left / 1000);
    if (secs > 0 && secs <= 5 && secs !== G.lastTick) { G.lastTick = secs; X.tick(secs === 1); }
    // Free hints for teams that are falling behind or running out of time.
    const c = G.cur, lt = curTeams();
    for (const tid of lt) {
      const tm = c.teams[tid];
      if (!tm || tm.done || tm.hinted || tm.busy) continue;
      const why = R.hintDue({ teams: lt.length, finished: c.finished.length, leftMs: left, totalMs: G.duration * 1000 });
      if (why) giveHint(tid, why);
    }
    setIntensity(Math.max(0, Math.min(1, 1 - left / (G.duration * 1000))) * 0.9 + (left < 10000 ? 0.2 : 0));
    if (left <= 0) endSentence("time");
    updateClocks();
  }, 150);
}
function stopTick() { if (tick) clearInterval(tick); tick = null; }
function updateClocks() {
  if (!G) return;
  const ck = app.querySelector(".js-clock");
  if (ck && G.duration) {
    const left = G.paused ? G.remaining : Math.max(0, G.deadline - now());
    const frac = Math.max(0, Math.min(1, left / (G.duration * 1000)));
    ck.querySelector(".strip i").style.width = (frac * 100) + "%";
    ck.querySelector(".secs").textContent = G.paused ? "⏸" : String(Math.ceil(left / 1000));
    ck.classList.toggle("low", left < 10000);
    ck.classList.toggle("paused", !!G.paused);
  }
}

document.addEventListener("keydown", e => {
  if (e.target.matches("input,textarea,select") || document.querySelector(".modal-ov")) return;
  if (e.key.toLowerCase() === "f") { toggleFS(); return; }
  if (!G) return;
  if (e.key.toLowerCase() === "p") togglePause();
  if ((e.key === " " || e.key === "ArrowRight") && G.phase === "reveal") { e.preventDefault(); nextSentence(); }
});

init();
