// Late Answers, phone side.
import { el, clean, storageGet, storageSet } from "../../js/common.js?v=20261226195523";
import { playerNet } from "../../js/net-firebase.js?v=20261226195523";

const app = document.getElementById("app");
const code = (new URLSearchParams(location.search).get("g") || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
let net, S = null, F = {}, me, sel = null, sent = {}, key = "", busy = false;
const show = (...k) => app.replaceChildren(...k.flat().filter(Boolean));

// A button that acts the moment the finger lifts. iPhones can drop the normal "click" when a tap also closes the
// keyboard and the page shifts, so touch is handled directly; click still covers mice, keyboards and screen readers.
function tapBtn(attrs, fn, ...kids) {
  const b = el("button", { type: "button", ...attrs }, ...kids);
  let from = null, last = 0;
  const act = () => { const n = Date.now(); if (b.disabled || n - last < 400) return; last = n; fn(); };
  b.addEventListener("touchstart", e => { from = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, sy: scrollY } : null; }, { passive: true });
  b.addEventListener("touchend", e => {
    const t = e.changedTouches[0], f = from; from = null;
    if (!f || !t || Math.hypot(t.clientX - f.x, t.clientY - f.y) > 14 || Math.abs(scrollY - f.sy) > 14) return;   // that was a scroll
    e.preventDefault(); act();
  }, { passive: false });
  b.addEventListener("touchcancel", () => { from = null; });
  b.addEventListener("click", act);
  return b;
}
// Keep the button in view above the on-screen keyboard.
function keepVisible(field, btn) {
  const up = () => { if (document.activeElement === field && btn.isConnected) btn.scrollIntoView({ block: "nearest" }); };
  field.addEventListener("focus", () => { setTimeout(up, 350); setTimeout(up, 800); });
}
const onEnter = (field, fn) => field.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); fn(); } });
const plain = { type: "text", autocomplete: "off", autocorrect: "off", spellcheck: "false", "data-1p-ignore": true, "data-lpignore": "true", enterkeyhint: "go" };

function askCode(msg) {
  const i = el("input", { ...plain, id: "gamecode", maxlength: 6, autocapitalize: "characters", "aria-label": "Game code", placeholder: "Code on the TV" });
  const go = () => { const c = i.value.toUpperCase().replace(/[^A-Z0-9]/g, ""); if (c) location.search = "?g=" + c; };
  const b = tapBtn({ class: "go" }, go, "Join");
  onEnter(i, go); keepVisible(i, b);
  show(el("h2", null, "Late Answers"), msg ? el("p", null, msg) : null, i, b);
}
function askName(msg, typed) {
  const i = el("input", { ...plain, id: "nick", maxlength: 16, autocapitalize: "words", "aria-label": "Your first name or nickname", placeholder: "First name or nickname", value: typed || storageGet("la.name", "") });
  const err = el("p", { class: "err msg", role: "alert" }, msg || "");
  const go = () => {
    const n = clean(i.value, 16);
    if (!n) { err.textContent = "Type your name first."; return i.focus(); }
    if (((S && S.names) || []).some(x => x.toLowerCase() === n.toLowerCase())) {
      return show(el("h2", null, `${n} is already playing. Is that you?`),
        tapBtn({ class: "go" }, () => join(n, "same"), "Yes, let me back in"),
        tapBtn({}, () => askName("Pick a different name, so nobody gets your points."), "No, that's someone else"));
    }
    join(n, "x");
  };
  const b = tapBtn({ class: "go" }, go, "Join the show");
  onEnter(i, go); keepVisible(i, b);
  show(el("h2", null, "What should we call you?"), i, b, err);
}
async function join(name, how) {
  storageSet("la.name", name);
  if (document.activeElement) document.activeElement.blur();
  show(el("h2", null, "Joining…"));
  try {
    await Promise.race([net.join(code, { name, emoji: how }), new Promise((_, no) => setTimeout(() => no(new Error("no reply after 10 seconds")), 10000))]);
    if (!me) me = { name };                       // don't depend on the echo coming back first
    draw(true);
  } catch (e) { console.error(e); if (!me) askName(`Couldn't join (${(e && (e.code || e.message)) || "unknown error"}). Try again.`, name); }
}
async function send(v) {
  const k = S.qKey; if (busy || sent[k]) return;
  busy = true;
  try { await net.answer(k, v); sent[k] = v; storageSet("la.sent." + code, sent); }
  catch (e) { console.error(e); busy = false; if (S.qKey === k) { const m = app.querySelector(".err"); if (m) m.textContent = "That didn't send. Try again."; } return; }
  busy = false; draw(true);
}
const line = () => el("div", { class: "line" }, el("span", null, `Question ${S.round} of 10`), el("b", { class: "sec" }, left()));
const left = () => Math.max(0, Math.ceil((S.deadline - net.now()) / 1000));

function draw(force) {
  if (me === undefined || !S) return;
  const inGame = me && !me.kicked && !F.full;
  const k = !inGame ? `out${!!me}${F.full}` : [S.stage, S.qKey, S.round, !!sent[S.qKey], F.own, F.name].join();
  if (k === key && !force) return;                 // never redraw under someone who is typing
  key = k;
  if (me && me.kicked) return show(el("h2", null, "You've been taken out of this game."), el("p", null, "If that was a mistake, ask whoever is at the laptop to start a new one."));
  if (F.full) return show(el("h2", null, "The studio is full."), el("p", null, "Ten people are already playing. If one of them leaves, reload this page to try again."));
  if (!me) return app.querySelector("#nick") ? null : askName();
  const st = S.stage, name = F.name || me.name;
  if (S.phase === "question" && st === "write") {
    if (sent[S.qKey]) return show(line(), el("h2", null, "Your answer is in."), el("div", { class: "note" }, sent[S.qKey]), el("p", null, "Say nothing. Nobody knows it's yours until after the vote."));
    const t = el("textarea", { id: "ans", maxlength: 100, "aria-label": "Your answer", placeholder: "Your answer" });
    const c = el("p", { class: "quiet" }, "100 characters left");
    t.oninput = () => { c.textContent = `${100 - t.value.length} characters left`; };
    const sendBtn = tapBtn({ class: "go" }, () => { const v = clean(t.value.replace(/\s+/g, " "), 100); v ? send(v) : t.focus(); }, "Send");
    keepVisible(t, sendBtn);
    return show(line(), el("h2", null, S.q), t, sendBtn, c, el("p", { class: "err msg", role: "alert" }));
  }
  if (S.phase === "question" && st === "vote") {
    if (sent[S.qKey]) return show(line(), el("h2", null, "Vote cast."), el("p", null, "Try to look innocent."));
    sel = null;
    const go = tapBtn({ class: "go stick", disabled: true }, () => sel && send(sel), "Vote");
    const opts = (S.opts || []).map((o, i) => {
      const mine = o.id === F.own;
      const b = tapBtn({ class: "opt", disabled: mine, "aria-pressed": "false" }, () => { sel = o.id; opts.forEach(x => x.setAttribute("aria-pressed", String(x === b))); go.disabled = false; }, el("b", null, i + 1), el("span", null, o.text, mine ? " (yours)" : ""));
      return b;
    });
    return show(line(), el("h2", null, "Which one's best?"), el("div", { class: "opts" }, opts), el("p", { class: "err msg", role: "alert" }), go);
  }
  if (st === "results") {
    const r = (S.res || []).find(x => x.id === F.own);
    const v = r ? `${r.votes} vote${r.votes === 1 ? "" : "s"}` : "";
    return show(el("h2", null, !r ? "You sat that one out." : r.win ? `Best answer, with ${v}.` : r.votes ? `You got ${v}.` : "No votes. They'll regret that."), tally(name));
  }
  if (st === "final" || st === "fame") return show(el("h2", null, "That's the show."), tally(name), el("p", null, "Keep this page open if there's another game."));
  if (st === "lobby") return show(el("h2", null, `You're in, ${name}.`), el("p", null, "We start when everyone's here. Watch the TV."));
  show(el("h2", null, st === "voted" ? "The votes are in." : "Watch the TV."), el("p", null, st === "voted" ? "Watch the TV." : "The answers are being read out. You'll vote in a minute."));
}
function tally(name) {
  const t = S.table || [], mine = t.find(p => p.name === name);
  if (!mine) return null;
  const pos = t.filter(p => p.score > mine.score).length + 1;
  return el("div", { class: "note" }, `${mine.score} point${mine.score === 1 ? "" : "s"}. You're ${["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"][pos]}.`);
}
setInterval(() => {
  if (!S || S.phase !== "question") return;
  const t = app.querySelector(".sec"); if (t) t.textContent = left();
  if (net.now() >= S.deadline && net.now() < S.deadline + 1200) {     // time's up: send what's there
    const a = document.getElementById("ans"), v = a && clean(a.value.replace(/\s+/g, " "), 100);
    if (v) send(v); else if (S.stage === "vote" && sel) send(sel);
  }
}, 200);

(async () => {
  if (!code) return askCode();
  try {
    net = await playerNet(window.FIREBASE_CONFIG, code);
    if (!(await net.exists(code))) return askCode(`There's no game with the code ${code}. Check the TV and try again.`);
    sent = storageGet("la.sent." + code, {});
    net.onState(s => { if (!s) return askCode("That game has finished."); S = s; draw(); });
    net.onFeedback(f => { F = f || {}; draw(); });
    net.onSelf(p => { me = p; draw(); });
  } catch (e) { console.error(e); askCode("Couldn't connect. Check your internet connection and try again."); }
})();
