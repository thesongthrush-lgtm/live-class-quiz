// See-Saw transports: live Firebase (data under ss/{code}), an in-browser stand-in for test mode,
// and a hybrid where real phones and NPCs play together. Same shape as Last One Standing's.

import { pick, randomEmoji } from "../../js/common.js?v=20261215192014";
import { nameMaker } from "../../weakest-link/js/wl-names.js?v=20261215192014";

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
  const p = sub => `ss/${code}/${sub}`;
  return {
    live: true, uid: f.uid,
    now: () => f.now(),
    async createGame(c) { code = c; await f.set(f.ref(f.db, `ss/${c}`), { host: f.uid, createdAt: f.serverTimestamp(), state: { phase: "lobby" } }); },
    async resumeGame(c) { code = c; const s = await f.get(f.ref(f.db, `ss/${c}/host`)); return s.val() === f.uid; },
    async codeFree(c) { try { const s = await f.get(f.ref(f.db, `ss/${c}/state`)); return !s.exists(); } catch { return true; } },
    onPlayers: fn => listen(f, p("players"), v => fn(v || {})),
    onAnswers: (k, fn) => listen(f, p(`answers/${k}`), v => fn(v || {})),
    setState: s => f.set(f.ref(f.db, p("state")), s),
    setFeedback: (uid, patch) => f.update(f.ref(f.db, p(`feedback/${uid}`)), patch),
    updatePlayer: (uid, patch) => f.update(f.ref(f.db, p(`players/${uid}`)), patch),
    destroy: () => f.remove(f.ref(f.db, `ss/${code}`)),
  };
}

export async function playerNet(config, code) {
  const f = await boot(config);
  const p = sub => `ss/${code}/${sub}`;
  return {
    live: true, uid: f.uid,
    now: () => f.now(),
    async exists(c) { try { const s = await f.get(f.ref(f.db, `ss/${c}/state`)); return s.exists(); } catch { return false; } },
    async join(_c, prof) {
      // The team is set by the TV; keep whatever is already there.
      const cur = await f.get(f.ref(f.db, p(`players/${f.uid}/team`))).catch(() => null);
      const patch = { name: prof.name, emoji: prof.emoji, joined: f.serverTimestamp() };
      if (cur && cur.exists()) patch.team = cur.val();
      return f.update(f.ref(f.db, p(`players/${f.uid}`)), patch);
    },
    onState: fn => listen(f, p("state"), fn),
    onFeedback: fn => listen(f, p(`feedback/${f.uid}`), v => fn(v || {})),
    onSelf: fn => listen(f, p(`players/${f.uid}`), fn),
    answer: (k, v) => f.set(f.ref(f.db, p(`answers/${k}/${f.uid}`)), { v, t: f.serverTimestamp() }),
  };
}

// ---------------------------------------------------------------- simulated
export class SimHub {
  constructor() { this.state = null; this.players = {}; this.answers = {}; this.feedback = {}; this.subs = new Set(); }
  _emit(kind) { for (const s of [...this.subs]) if (s.kind === kind) setTimeout(() => this.subs.has(s) && s.fn(s.get()), 0); }
  _sub(kind, get, fn) { const s = { kind, get, fn }; this.subs.add(s); setTimeout(() => this.subs.has(s) && fn(get()), 0); return () => this.subs.delete(s); }
  now() { return Date.now(); }
  hostApi() {
    const h = this;
    return {
      live: false,
      now: () => h.now(),
      async createGame() { h.state = { phase: "lobby" }; h._emit("state"); },
      onPlayers: fn => h._sub("players", () => structuredClone(h.players), fn),
      onAnswers: (k, fn) => h._sub("answers", () => structuredClone(h.answers[k] || {}), fn),
      async setState(s) { h.state = structuredClone(s); h._emit("state"); },
      async setFeedback(uid, patch) { h.feedback[uid] = Object.assign({}, h.feedback[uid], structuredClone(patch)); h._emit("feedback"); },
      async updatePlayer(uid, patch) { if (h.players[uid]) { Object.assign(h.players[uid], patch); h._emit("players"); h._emit("self"); } },
      async destroy() { h.state = { phase: "closed" }; h._emit("state"); },
    };
  }
  playerApi(uid) {
    const h = this;
    const st = () => h.state || {};
    return {
      uid, live: false,
      now: () => h.now(),
      async join(_c, p) { if (h.players[uid] && h.players[uid].kicked) throw new Error("removed"); h.players[uid] = Object.assign({}, h.players[uid], { name: p.name, emoji: p.emoji, joined: h.now() }); h._emit("players"); h._emit("self"); },
      onState: fn => h._sub("state", () => structuredClone(h.state), fn),
      onFeedback: fn => h._sub("feedback", () => structuredClone(h.feedback[uid] || {}), fn),
      onSelf: fn => h._sub("self", () => structuredClone(h.players[uid] || null), fn),
      async answer(k, v) {
        const s = st();
        if (s.phase !== "question" || s.qKey !== k || s.paused || h.now() > s.deadline + 1500) throw new Error("closed");
        h.answers[k] = h.answers[k] || {};
        if (h.answers[k][uid]) throw new Error("already sent");
        h.answers[k][uid] = { v, t: h.now() }; h._emit("answers");
      },
    };
  }
}

// Real phones over Firebase plus NPCs (and the on-screen phone preview) on this computer.
export function hybridHost(live, hub) {
  const sim = hub.hostApi();
  hub.now = () => live.now();
  const local = uid => uid === "you" || /^npc\d+$/.test(uid);
  const both = (a, b) => fn => { let x = {}, y = {}; const u1 = a(v => { x = v || {}; fn(Object.assign({}, x, y)); }); const u2 = b(v => { y = v || {}; fn(Object.assign({}, x, y)); }); return () => { u1 && u1(); u2 && u2(); }; };
  return {
    live: false, hybrid: true,
    now: () => live.now(),
    async createGame(c) { await live.createGame(c); await sim.createGame(c); },
    codeFree: c => live.codeFree(c),
    onPlayers: both(fn => live.onPlayers(fn), fn => sim.onPlayers(fn)),
    onAnswers: (k, fn) => both(f => live.onAnswers(k, f), f => sim.onAnswers(k, f))(fn),
    setState: s => Promise.all([live.setState(s), sim.setState(s)]),
    setFeedback: (uid, p) => (local(uid) ? sim : live).setFeedback(uid, p),
    updatePlayer: (uid, p) => (local(uid) ? sim : live).updatePlayer(uid, p),
    destroy: () => Promise.all([live.destroy().catch(() => {}), sim.destroy()]),
  };
}

// ---------------------------------------------------------------- NPC bots
const SKILL = { weak: 0.45, average: 0.66, strong: 0.86 };
const usedNames = new Set(), usedEmojis = new Set();
const botName = nameMaker();
function uniqueProfile() {
  let name = botName(), emoji = randomEmoji(), g = 0;
  while (usedNames.has(name) && g++ < 50) name = botName();
  g = 0; while (usedEmojis.has(emoji) && g++ < 50) emoji = randomEmoji();
  usedNames.add(name); usedEmojis.add(emoji);
  return { name, emoji };
}

// oracle: answerOf(qKey) -> correct option number
export class Bot {
  constructor(hub, uid, skillName, oracle) {
    this.api = hub.playerApi(uid); this.uid = uid; this.skillName = skillName; this.skill = SKILL[skillName]; this.oracle = oracle;
    this.done = new Set(); this.timer = null;
    this.api.onState(s => this.onState(s));
  }
  join() { return this.api.join("SIM", uniqueProfile()); }
  onState(s) {
    if (!s || s.paused || s.phase !== "question" || this.done.has(s.qKey)) return;
    this.done.add(s.qKey);
    if (Math.random() < 0.04) return; // now and then someone doesn't answer
    const dur = s.deadline - this.api.now();
    const speed = this.skillName === "strong" ? 0.3 : this.skillName === "weak" ? 0.6 : 0.45;
    const delay = Math.max(900, dur * speed * (0.35 + Math.random() * 0.9));
    const n = s.nOpts || 4;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      const right = this.oracle.answerOf(s.qKey);
      const wrong = Array.from({ length: n }, (_, i) => i + 1).filter(x => x !== right);
      this.api.answer(s.qKey, Math.random() < this.skill || !wrong.length ? right : pick(wrong)).catch(() => {});
    }, delay);
  }
}

export function makeBots(hub, count, mix, oracle) {
  return Array.from({ length: count }, (_, i) => {
    const sk = ["weak", "average", "strong"].includes(mix) ? mix : ["weak", "average", "average", "strong"][i % 4];
    return new Bot(hub, "npc" + (i + 1), sk, oracle);
  });
}
