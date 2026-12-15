// Typeset transports: live Firebase, an in-browser stand-in for test mode, and a hybrid where
// real phones and NPCs play together. Live games live under ts/{code} in the shared Firebase project.
//
//  ts/{code}/state          what everyone sees (phase, sentence, clock, results)      host writes, all read
//  ts/{code}/tm/{team}      one team's answer and each member's tiles                  host writes, all read
//  ts/{code}/players/{uid}  name, emoji, team                                          the player and host
//  ts/{code}/act/{team}/…   taps from phones: place a tile or undo                      players write, host reads

import { pick, randomEmoji } from "../../js/common.js?v=20261215172815";
import { nameMaker } from "../../weakest-link/js/wl-names.js?v=20261215172815";

const SDK = "https://www.gstatic.com/firebasejs/10.12.2/";
let fb = null;

async function boot(config) {
  if (fb) return fb;
  const [appM, authM, dbM] = await Promise.all([
    import(SDK + "firebase-app.js"), import(SDK + "firebase-auth.js"), import(SDK + "firebase-database.js"),
  ]);
  const app = appM.initializeApp(config);
  const auth = authM.getAuth(app);
  const db = dbM.getDatabase(app);
  const user = await new Promise((resolve, reject) => {
    const off = authM.onAuthStateChanged(auth, u => { if (u) { off(); resolve(u); } });
    authM.signInAnonymously(auth).catch(reject);
  });
  let offset = 0;
  dbM.onValue(dbM.ref(db, ".info/serverTimeOffset"), s => { offset = s.val() || 0; });
  fb = { ...dbM, db, uid: user.uid, now: () => Date.now() + offset };
  return fb;
}
const listen = (f, path, fn) => f.onValue(f.ref(f.db, path), s => fn(s.val()), err => console.warn("listen failed", path, err && err.message));

export async function hostNet(config) {
  const f = await boot(config);
  let code = null;
  const p = sub => `ts/${code}/${sub}`;
  return {
    live: true, uid: f.uid,
    now: () => f.now(),
    async createGame(c) { code = c; await f.set(f.ref(f.db, `ts/${c}`), { host: f.uid, createdAt: f.serverTimestamp(), state: { phase: "lobby" } }); },
    async resumeGame(c) { code = c; const s = await f.get(f.ref(f.db, `ts/${c}/host`)); return s.val() === f.uid; },
    async codeFree(c) { try { const s = await f.get(f.ref(f.db, `ts/${c}/state`)); return !s.exists(); } catch { return true; } },
    onPlayers: fn => listen(f, p("players"), v => fn(v || {})),
    // Every tap arrives once, in the order the database received it. One listener per team.
    onActs: (tid, fn) => f.onChildAdded(f.ref(f.db, p("act/" + tid)), s => fn(tid, s.val())),
    setState: s => f.set(f.ref(f.db, p("state")), s),
    setTeam: (tid, v) => f.set(f.ref(f.db, p("tm/" + tid)), v),
    updatePlayer: (uid, patch) => f.update(f.ref(f.db, p(`players/${uid}`)), patch),
    destroy: () => f.remove(f.ref(f.db, `ts/${code}`)),
  };
}

export async function playerNet(config, code) {
  const f = await boot(config);
  const p = sub => `ts/${code}/${sub}`;
  return {
    live: true, uid: f.uid,
    now: () => f.now(),
    async exists(c) { try { const s = await f.get(f.ref(f.db, `ts/${c}/state`)); return s.exists(); } catch { return false; } },
    join: (_c, prof) => f.update(f.ref(f.db, p(`players/${f.uid}`)), { name: prof.name, emoji: prof.emoji, joined: f.serverTimestamp() }),
    onState: fn => listen(f, p("state"), fn),
    onTeam: (tid, fn) => listen(f, p("tm/" + tid), fn),
    onSelf: fn => listen(f, p(`players/${f.uid}`), fn),
    act: (tid, a) => f.set(f.push(f.ref(f.db, p("act/" + tid))), Object.assign({ u: f.uid, t: f.serverTimestamp() }, a)),
  };
}

// ---------------------------------------------------------------- simulated
export class SimHub {
  constructor() { this.state = null; this.players = {}; this.teams = {}; this.subs = new Set(); this.actFns = []; }
  _emit(kind, arg) { for (const s of [...this.subs]) if (s.kind === kind && (arg === undefined || s.arg === arg)) setTimeout(() => this.subs.has(s) && s.fn(s.get()), 0); }
  _sub(kind, get, fn, arg) { const s = { kind, get, fn, arg }; this.subs.add(s); setTimeout(() => this.subs.has(s) && fn(get()), 0); return () => this.subs.delete(s); }
  now() { return Date.now(); }
  hostApi() {
    const h = this;
    return {
      live: false,
      now: () => h.now(),
      async createGame() { h.state = { phase: "lobby" }; h._emit("state"); },
      onPlayers: fn => h._sub("players", () => structuredClone(h.players), fn),
      onActs: (tid, fn) => { h.actFns.push({ tid, fn }); },
      async setState(s) { h.state = structuredClone(s); h._emit("state"); },
      async setTeam(tid, v) { h.teams[tid] = structuredClone(v); h._emit("team", tid); },
      async updatePlayer(uid, patch) { if (h.players[uid]) { Object.assign(h.players[uid], patch); h._emit("players"); h._emit("self", uid); } },
      async destroy() { h.state = { phase: "closed" }; h._emit("state"); },
    };
  }
  playerApi(uid) {
    const h = this;
    return {
      uid, live: false,
      now: () => h.now(),
      async join(_c, p) { if (h.players[uid] && h.players[uid].kicked) throw new Error("removed"); h.players[uid] = Object.assign({}, h.players[uid], { name: p.name, emoji: p.emoji, joined: h.now() }); h._emit("players"); h._emit("self", uid); },
      onState: fn => h._sub("state", () => structuredClone(h.state), fn),
      onTeam: (tid, fn) => h._sub("team", () => structuredClone(h.teams[tid] || null), fn, tid),
      onSelf: fn => h._sub("self", () => structuredClone(h.players[uid] || null), fn, uid),
      async act(tid, a) {
        if (!h.state || h.state.phase !== "play") throw new Error("closed");
        const v = Object.assign({ u: uid, t: h.now() }, a);
        setTimeout(() => h.actFns.forEach(x => x.tid === tid && x.fn(tid, v)), 40 + Math.random() * 60);
      },
    };
  }
}

// Real phones over Firebase plus NPCs (and the on-screen phone preview) on this computer.
export function hybridHost(live, hub) {
  const sim = hub.hostApi();
  hub.now = () => live.now();
  const local = uid => uid === "you" || /^npc\d+$/.test(uid);
  return {
    live: false, hybrid: true,
    now: () => live.now(),
    async createGame(c) { await live.createGame(c); await sim.createGame(c); },
    codeFree: c => live.codeFree(c),
    onPlayers: fn => { let x = {}, y = {}; live.onPlayers(v => { x = v || {}; fn(Object.assign({}, x, y)); }); sim.onPlayers(v => { y = v || {}; fn(Object.assign({}, x, y)); }); },
    onActs: (tid, fn) => { live.onActs(tid, fn); sim.onActs(tid, fn); },
    setState: s => Promise.all([live.setState(s), sim.setState(s)]),
    setTeam: (tid, v) => Promise.all([live.setTeam(tid, v), sim.setTeam(tid, v)]),
    updatePlayer: (uid, p) => (local(uid) ? sim : live).updatePlayer(uid, p),
    destroy: () => Promise.all([live.destroy().catch(() => {}), sim.destroy()]),
  };
}

// ---------------------------------------------------------------- NPC bots
// A bot watches its team's answer. If it holds the next right word it usually places it;
// sometimes it guesses wrong, and when the answer has gone wrong it usually presses undo.
const SKILL = { weak: 0.5, average: 0.72, strong: 0.9 };
const SPEED = { weak: [1800, 4200], average: [1200, 3000], strong: [700, 1900] };
const usedNames = new Set(), usedEmojis = new Set();
const botName = nameMaker();
function uniqueProfile() {
  let name = botName(), emoji = randomEmoji(), g = 0;
  while (usedNames.has(name) && g++ < 50) name = botName();
  g = 0; while (usedEmojis.has(emoji) && g++ < 50) emoji = randomEmoji();
  usedNames.add(name); usedEmojis.add(emoji);
  return { name, emoji };
}

// oracle(tid) -> { next: word wanted next (or null), wrong: true if the answer has gone off track }
export class Bot {
  constructor(hub, uid, skillName, oracle) {
    this.api = hub.playerApi(uid); this.uid = uid; this.skill = SKILL[skillName]; this.speed = SPEED[skillName]; this.oracle = oracle;
    this.state = null; this.team = null; this.tid = null; this.unTeam = null; this.timer = null;
    this.api.onState(s => { this.state = s; this.plan(); });
    this.api.onSelf(p => {
      const tid = p && p.team;
      if (tid && tid !== this.tid) { this.tid = tid; if (this.unTeam) this.unTeam(); this.unTeam = this.api.onTeam(tid, t => { this.team = t; this.plan(); }); }
    });
  }
  join() { return this.api.join("SIM", uniqueProfile()); }
  plan() {
    if (this.timer) return;
    const [a, b] = this.speed;
    this.timer = setTimeout(() => { this.timer = null; this.move(); }, a + Math.random() * (b - a));
  }
  move() {
    const s = this.state, t = this.team;
    if (!s || s.phase !== "play" || s.paused || !t || t.done || t.busy || t.r !== s.key) return;
    const hand = (t.hands && t.hands[this.uid]) || [];
    const o = this.oracle(this.tid);
    if (!o) return;
    if (o.wrong) { if (Math.random() < 0.45) this.api.act(this.tid, { k: "u", r: s.key }).catch(() => {}); }
    else if (hand.length) {
      const right = hand.find(x => x.w.toLowerCase() === o.next);
      if (right && Math.random() < this.skill) this.api.act(this.tid, { k: "p", id: right.id, r: s.key }).catch(() => {});
      else if (!right && Math.random() < (1 - this.skill) * 0.35) this.api.act(this.tid, { k: "p", id: pick(hand).id, r: s.key }).catch(() => {});
    }
    this.plan();
  }
}

export function makeBots(hub, count, mix, oracle) {
  return Array.from({ length: count }, (_, i) => {
    const sk = ["weak", "average", "strong"].includes(mix) ? mix : ["weak", "average", "average", "strong"][i % 4];
    return new Bot(hub, "npc" + (i + 1), sk, oracle);
  });
}
