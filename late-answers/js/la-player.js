// Late Answers, phone side.
import { el, clean, storageGet, storageSet } from "../../js/common.js?v=20261226153432";
import { playerNet } from "../../js/net-firebase.js?v=20261226153432";

const app = document.getElementById("app");
const code = (new URLSearchParams(location.search).get("g") || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
let net, S = null, F = {}, me, sel = null, sent = {}, key = "", busy = false;
const show = (...k) => app.replaceChildren(...k.flat().filter(Boolean));

function askCode(msg) {
  const i = el("input", { id: "code", maxlength: 6, autocapitalize: "characters", autocomplete: "off", "aria-label": "Game code", placeholder: "Code on the TV" });
  const go = e => { e.preventDefault(); const c = i.value.toUpperCase().replace(/[^A-Z0-9]/g, ""); if (c) location.search = "?g=" + c; };
  show(el("h1", null, "Late Answers"), msg ? el("p", null, msg) : null, el("form", { onsubmit: go, style: { display: "grid", gap: "14px" } }, i, el("button", { class: "go" }, "Join")));
}
function askName(msg) {
  const i = el("input", { id: "name", maxlength: 16, autocomplete: "off", "aria-label": "Your name", placeholder: "Your name", value: storageGet("la.name", "") });
  const go = e => {
    e.preventDefault(); const n = clean(i.value, 16); if (!n) return i.focus();
    if (((S && S.names) || []).some(x => x.toLowerCase() === n.toLowerCase())) {
      return show(el("h2", null, `${n} is already playing. Is that you?`),
        el("button", { class: "go", onclick: () => join(n, "same") }, "Yes, let me back in"),
        el("button", { onclick: () => askName("Pick a different name, so nobody gets your points.") }, "No, that's someone else"));
    }
    join(n, "x");
  };
  show(el("h1", null, "Late Answers"), el("p", null, msg || "What should we call you?"), el("form", { onsubmit: go, style: { display: "grid", gap: "14px" } }, i, el("button", { class: "go" }, "Join the show")));
}
async function join(name, how) {
  storageSet("la.name", name);
  try { await net.join(code, { name, emoji: how }); } catch (e) { console.error(e); askName("That didn't go through. Try again."); }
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
  if (!me) return askName();
  const st = S.stage, name = F.name || me.name;
  if (S.phase === "question" && st === "write") {
    if (sent[S.qKey]) return show(line(), el("h2", null, "Your answer is in."), el("div", { class: "note" }, sent[S.qKey]), el("p", null, "Say nothing. Nobody knows it's yours until after the vote."));
    const t = el("textarea", { id: "ans", maxlength: 100, "aria-label": "Your answer", placeholder: "Your answer" });
    const c = el("p", { class: "quiet" }, "100 characters left");
    t.oninput = () => { c.textContent = `${100 - t.value.length} characters left`; };
    return show(line(), el("h2", null, S.q), t, c, el("p", { class: "err msg", role: "alert" }), el("button", { class: "go", onclick: () => { const v = clean(t.value.replace(/\s+/g, " "), 100); v ? send(v) : t.focus(); } }, "Send"));
  }
  if (S.phase === "question" && st === "vote") {
    if (sent[S.qKey]) return show(line(), el("h2", null, "Vote cast."), el("p", null, "Try to look innocent."));
    sel = null;
    const go = el("button", { class: "go stick", disabled: true, onclick: () => sel && send(sel) }, "Vote");
    const opts = (S.opts || []).map((o, i) => {
      const mine = o.id === F.own;
      const b = el("button", { class: "opt", disabled: mine, "aria-pressed": "false", onclick: () => { sel = o.id; opts.forEach(x => x.setAttribute("aria-pressed", String(x === b))); go.disabled = false; } }, el("b", null, i + 1), el("span", null, o.text, mine ? " (yours)" : ""));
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
