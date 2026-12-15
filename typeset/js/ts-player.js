// Typeset: the student phone screen. Each phone holds only some of the sentence's words,
// stacked vertically in random order. Tapping a word adds it to the team's sentence at the top.
import { el, EMOJIS, randomEmoji, clean, storageGet, storageSet } from "../../js/common.js?v=20261215172815";
import { randomName as randomNick } from "../../weakest-link/js/wl-names.js?v=20261215172815";
import { teamInfo, ordinal } from "./ts-rules.js?v=20261215172815";

export function mountPlayer(root, net, opts = {}) {
  const code = opts.code;
  const pkey = "ts.profile." + (opts.profileKey || "live");
  const saved = storageGet(pkey, null);
  const prof = { name: saved?.name || randomNick(), emoji: saved?.emoji || randomEmoji() };
  let joined = false, editing = false, state = null, self = null, team = null, tid = null, unTeam = null, raf = null;
  const pending = new Map();          // tile id -> time tapped (shown as "placing…" until the team updates)
  let revealUntil = 0;
  let seenWrong = 0, seenHint = 0, flashUntil = 0, flashKind = "", lastKey = "";

  root.classList.add("ts-phone");
  const card = (...k) => el("div", { class: "ph-card" }, ...k);

  net.onState(s => { state = s; if (s && s.key !== lastKey) { lastKey = s.key; pending.clear(); } render(); });
  net.onSelf(p => {
    self = p;
    const t = p && p.team;
    if (t && !tid && state && state.drawing) revealUntil = Date.now() + 4000;
    if (t !== tid) {
      tid = t || null; team = null;
      if (unTeam) { unTeam(); unTeam = null; }
      if (tid) unTeam = net.onTeam(tid, v => onTeam(v));
    }
    render();
  });
  function onTeam(v) {
    const fresh = !team || !v || team.r !== v.r;
    team = v;
    if (v) {
      // Words that have left my hand are no longer "placing…".
      const mine = new Set(((v.hands || {})[net.uid] || []).map(x => x.id));
      for (const id of [...pending.keys()]) if (!mine.has(id)) pending.delete(id);
      if (fresh) { seenWrong = v.wrong || 0; seenHint = v.hintKey || 0; flashUntil = 0; }
      else {
        if ((v.wrong || 0) > seenWrong) { seenWrong = v.wrong; flashKind = "wrong"; flashUntil = Date.now() + 1800; }
        if ((v.hintKey || 0) > seenHint) { seenHint = v.hintKey; flashKind = "hint"; flashUntil = Date.now() + 2600; }
      }
    }
    render();
    if (flashUntil > Date.now()) setTimeout(render, flashUntil - Date.now() + 30);
  }

  function render() {
    cancelAnimationFrame(raf);
    root.textContent = "";
    const ti = tid ? teamInfo(tid) : null;
    if (ti) { root.style.setProperty("--team", ti.ink); root.dataset.team = tid; } else { root.style.removeProperty("--team"); delete root.dataset.team; }
    if (state && state.theme) document.body.dataset.theme = state.theme; else if (state) delete document.body.dataset.theme;
    if (self && self.kicked) return root.append(card(el("h2", null, "You've been removed from this game."), el("p", { class: "muted" }, "Ask your teacher if this was a mistake.")));
    if (!joined || editing) return root.append(joinView());
    if (!state || state.phase === "closed") return root.append(card(el("h2", null, "The game has ended."), el("p", { class: "muted" }, "Thanks for playing!")));
    root.append(el("div", { class: "ph-head" },
      el("span", { class: "who" }, `${prof.emoji} ${prof.name}`),
      ti ? el("span", { class: "teamtag" }, el("i", null, ti.sym), ` ${ti.name} team`) : null));
    const v = { lobby: lobbyView, intro: introView, play: playView, reveal: revealView, end: endView }[state.phase];
    root.append(v ? v() : card(el("p", null, "Look at the screen 👀")));
  }

  function joinView() {
    const name = el("input", { type: "text", maxlength: 16, value: prof.name, autocomplete: "off", "aria-label": "Nickname" });
    const grid = el("div", { class: "emoji-grid" });
    EMOJIS.forEach(e => grid.append(el("button", { type: "button", class: e === prof.emoji ? "sel" : "", text: e,
      onclick: ev => { prof.emoji = e; [...grid.children].forEach(b => b.classList.toggle("sel", b === ev.currentTarget)); } })));
    const msg = el("p", { class: "muted small" });
    const go = el("button", { class: "btn wide big", text: editing ? "Save" : "Join game", onclick: async () => {
      prof.name = clean(name.value, 16) || randomNick();
      storageSet(pkey, prof);
      go.disabled = true; msg.textContent = "Joining…";
      try { await net.join(code, prof); joined = true; editing = false; render(); }
      catch (e) { go.disabled = false; msg.textContent = "Couldn't join: " + (e && e.message || "try again"); }
    } });
    return card(el("h2", { class: "disp" }, editing ? "Change your name" : "Join Typeset"),
      code && !opts.hideCode ? el("p", { class: "muted small" }, "Game code ", el("b", null, code)) : null,
      el("label", { class: "lbl" }, "Nickname"),
      el("div", { class: "row" }, name, el("button", { type: "button", class: "btn ghost", title: "Random name", text: "🎲", onclick: () => { name.value = randomNick(); } })),
      el("label", { class: "lbl" }, "Pick an emoji"), grid, go, msg);
  }

  const mates = () => team && team.members ? team.members.filter(m => m.u !== net.uid) : [];
  function teamBox() {
    const ti = teamInfo(tid);
    const m = mates();
    const rev = revealUntil > Date.now();
    if (rev) setTimeout(render, revealUntil - Date.now() + 30);
    return el("div", { class: "teambox" + (rev ? " reveal" : "") },
      rev ? el("div", { class: "revsym" }, ti.sym) : null,
      el("div", { class: "eyebrow" }, "Your team"),
      el("div", { class: "teamname" }, el("i", null, ti.sym), ` ${ti.name}`),
      m.length ? el("p", { class: "muted small" }, "With ", m.map(x => `${x.e} ${x.n}`).join(", ")) : el("p", { class: "muted small" }, "Just you so far"));
  }

  function lobbyView() {
    if (!tid && state.drawing) return card(el("div", { class: "eyebrow" }, "Picking the teams…"),
      el("div", { class: "blocks-drop jiggling" }, ...Array.from({ length: 6 }, (_, i) => el("span", { style: `animation-delay:${i * -0.15}s` }))),
      el("h2", { class: "disp" }, "🥁 Which team will you be in?"), el("p", { class: "muted" }, "Watch the screen!"));
    return card(el("div", { class: "big-emoji" }, prof.emoji), el("h2", null, prof.name),
      tid ? teamBox() : el("p", { class: "muted" }, "You're in! Waiting for your teacher to make the teams…"),
      tid ? el("p", { class: "muted" }, state.drawing ? "Watch the screen…" : "Sit with your team. Waiting for your teacher to start…") : null,
      el("button", { class: "btn ghost", text: "✏️ Change name or emoji", onclick: () => { editing = true; render(); } }));
  }

  function introView() {
    return card(el("div", { class: "eyebrow" }, `Sentence ${state.idx + 1} of ${state.total}`),
      el("div", { class: "blocks-drop" }, ...Array.from({ length: Math.min(state.n || 5, 8) }, (_, i) => el("span", { style: { animationDelay: i * 0.08 + "s" } }))),
      el("h2", { class: "disp" }, `${state.n} words`),
      tid ? teamBox() : null,
      el("p", { class: "muted" }, "Get ready…"));
  }

  // Thin clock along the top of the phone.
  function clock() {
    const bar = el("div", { class: "clockbar" }, el("i"), el("b"));
    const fill = bar.querySelector("i"), num = bar.querySelector("b");
    const total = (state.duration || 1) * 1000;
    const draw = () => {
      if (!bar.isConnected) return;
      const left = state.paused ? (state.remaining || 0) : Math.max(0, state.deadline - net.now());
      fill.style.width = (Math.max(0, Math.min(1, left / total)) * 100) + "%";
      bar.classList.toggle("low", left < 10000);
      num.textContent = state.paused ? "⏸ Paused" : Math.ceil(left / 1000) + " s";
      if (!state.paused && left > 0) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw); setTimeout(draw, 0);
    return bar;
  }

  function sentenceBar() {
    const n = team.n || state.n || 0, ans = team.answer || [];
    const kids = [];
    for (let i = 0; i < n; i++) {
      const t = ans[i];
      if (t) kids.push(el("span", { class: "slot full" + (t.lock ? " lock" : "") + (t.h ? " hinted" : "") + (i === ans.length - 1 && !t.lock ? " last" : "") }, t.w));
      else kids.push(el("span", { class: "slot" + (i === ans.length ? " nextslot" : "") }));
    }
    return el("div", { class: "answer" + (team.busy ? " wrongshake" : "") + (team.done ? " done" : "") }, ...kids);
  }

  function playView() {
    if (!tid || !team || team.r !== state.key || !(team.got && team.got[net.uid])) {
      return el("div", { class: "playwrap" }, clock(), team && team.r === state.key ? sentenceBar() : null, card(el("h2", null, "Help your team!"),
        el("p", { class: "muted" }, tid ? "You'll get words from the next sentence. Look at your team's phones and help them." : "You'll join a team for the next sentence.")));
    }
    const hand = (team.hands || {})[net.uid] || [];
    const canUndo = !team.done && !team.busy && (team.answer || []).some(t => !t.lock);
    const flash = flashUntil > Date.now() ? flashKind : "";
    const wrap = el("div", { class: "playwrap" }, clock());
    wrap.append(el("div", { class: "eyebrow center" }, `Sentence ${state.idx + 1} of ${state.total}`), sentenceBar());
    if (team.done) {
      wrap.append(el("div", { class: "stampbox" }, el("div", { class: "stamp big r" + team.rank }, team.rank <= 3 ? ordinal(team.rank) : "✓"),
        el("h2", { class: "disp" }, "Finished!"), el("p", { class: "muted" }, state.finished >= state.teams ? "Every team has finished." : "Wait for the other teams…")));
      return wrap;
    }
    if (flash === "wrong") wrap.append(el("div", { class: "notice wrong" }, "Not quite! Try again 🔄"));
    else if (flash === "hint") wrap.append(el("div", { class: "notice hint" }, "💡 Here's some help: a word is fixed in place."));
    else if (team.busy) wrap.append(el("div", { class: "notice wrong" }, "Checking…"));
    else wrap.append(el("div", { class: "notice" }, hand.length ? "Tap your words in order. Talk to your team!" : "You've placed all your words. Help your team!"));
    const stack = el("div", { class: "hand" });
    hand.forEach((t, i) => {
      const waiting = pending.has(t.id) && Date.now() - pending.get(t.id) < 2500;
      stack.append(el("button", { class: "tile" + (waiting ? " placing" : ""), disabled: team.busy || waiting || state.paused, style: { animationDelay: i * 0.04 + "s" },
        onclick: () => tap(t.id) }, t.w));
    });
    wrap.append(stack);
    wrap.append(el("div", { class: "undobar" }, el("button", { class: "btn undo", disabled: !canUndo || state.paused, onclick: undo }, "↶ Undo")));
    return wrap;
  }
  function tap(id) {
    if (!team || team.busy || state.paused) return;
    pending.set(id, Date.now()); render();
    net.act(tid, { k: "p", id, r: state.key }).catch(() => { pending.delete(id); render(); });
    setTimeout(render, 2600);
  }
  function undo() {
    if (!team || team.busy || state.paused) return;
    net.act(tid, { k: "u", r: state.key }).catch(() => {});
  }

  function revealView() {
    const r = state.res || {};
    const mine = tid && r.ranks ? r.ranks[tid] : null;
    const pts = tid && r.pts ? r.pts[tid] : 0;
    return card(el("div", { class: "eyebrow" }, `Sentence ${state.idx + 1} of ${state.total}`),
      el("div", { class: "stamp big " + (mine ? "r" + mine : "miss") }, mine ? (mine <= 3 ? ordinal(mine) : "✓") : "✗"),
      el("h2", { class: "disp" }, mine ? "Well done!" : "Time's up!"),
      el("p", { class: "answertext" }, r.text || ""),
      pts ? el("p", { class: "pts" }, `+${pts} points`) : null,
      el("p", { class: "muted small" }, "Look at the screen 👀"));
  }

  function endView() {
    const st = state.standings || [];
    const me = st.find(x => x.tid === tid);
    return card(el("div", { class: "big-emoji" }, me && me.place === 1 ? "🏆" : prof.emoji),
      el("h2", { class: "disp" }, me ? (me.place === 1 ? (st.filter(x => x.place === 1).length > 1 ? (st.every(x => x.place === 1) ? "It's a draw!" : "Your team shares the win!") : "Your team won!") : `Your team came ${ordinal(me.place)}`) : "Game over"),
      me ? el("p", { class: "pts" }, `${me.score} points`) : null,
      el("p", { class: "muted" }, "Thanks for playing!"));
  }

  render();
  return { render };
}
