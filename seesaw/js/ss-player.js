// See-Saw: the student phone screen. Phones only show coloured, numbered buttons (never the question
// or the options), so translation apps can't help.
import { el, EMOJIS, randomEmoji, clean, storageGet, storageSet } from "../../js/common.js?v=20261215192014";
import { randomName as randomNick } from "../../weakest-link/js/wl-names.js?v=20261215192014";
import { TEAMS, OPT_COLOURS, pieceName, aOrAn, other } from "./ss-rules.js?v=20261215192014";

export function mountPlayer(root, net, opts = {}) {
  const code = opts.code;
  const pkey = "ss.profile." + (opts.profileKey || "live");
  const saved = storageGet(pkey, null);
  const prof = { name: saved?.name || randomNick(), emoji: saved?.emoji || randomEmoji() };
  let joined = false, editing = false, state = null, fb = {}, self = null, raf = null;
  const sent = {};   // qKey -> option this phone chose

  root.classList.add("ss-phone");
  const card = (...k) => el("div", { class: "ph-card" }, ...k);
  const team = () => (self && self.team) || null;
  const T = () => TEAMS[team()] || null;

  net.onState(s => { state = s; render(); });
  net.onFeedback(f => { fb = f || {}; render(); });
  net.onSelf(p => { self = p; render(); });

  function render() {
    cancelAnimationFrame(raf);
    root.textContent = "";
    const t = T();
    if (t) { root.style.setProperty("--team", t.col); root.style.setProperty("--team-d", t.dark); root.dataset.team = team(); }
    else { root.style.removeProperty("--team"); root.style.removeProperty("--team-d"); delete root.dataset.team; }
    if (self && self.kicked) return root.append(card(el("h2", null, "You've been removed from this game."), el("p", { class: "muted" }, "Ask your teacher if this was a mistake.")));
    if (!joined || editing) return root.append(joinView());
    if (!state || state.phase === "closed") return root.append(card(el("h2", null, "The game has ended."), el("p", { class: "muted" }, "Thanks for playing!")));
    root.append(head());
    const v = { lobby: lobbyView, teams: teamsView, countdown: countView, question: questionView, reveal: revealView, tip: tipView, end: endView,
      resume: () => card(el("div", { class: "badge" }, "⏸"), el("h2", null, "Back in a moment…"), el("p", { class: "muted" }, "Look at the screen 👀")) }[state.phase];
    root.append(v ? v() : card(el("p", null, "Look at the screen 👀")));
  }

  function head() {
    const t = T();
    return el("div", { class: "ph-head" },
      el("span", { class: "who" }, `${prof.emoji} ${prof.name}`),
      t ? el("span", { class: "tchip" }, "Team " + t.name) : null,
      state.qNum && ["question", "reveal", "tip"].includes(state.phase) ? el("span", { class: "muted" }, `Q${state.qNum}/${state.total}`) : null);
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
    return card(el("h1", { class: "brand" }, "⚖️ See-Saw"), el("h2", null, editing ? "Change your name" : "Join the game"),
      code && !opts.hideCode ? el("p", { class: "muted small" }, "Game code ", el("b", null, code)) : null,
      el("label", { class: "lbl" }, "Nickname"),
      el("div", { class: "row" }, name, el("button", { type: "button", class: "btn ghost", title: "Random name", text: "🎲", onclick: () => { name.value = randomNick(); } })),
      el("label", { class: "lbl" }, "Pick an emoji"), grid, go, msg);
  }

  function lobbyView() {
    const t = T();
    return card(el("div", { class: "big-emoji" }, prof.emoji), el("h2", null, prof.name),
      t ? el("p", { class: "teamline" }, "You're on ", el("b", null, "Team " + t.name)) : el("p", { class: "muted" }, "You're in! Teams will be picked soon…"),
      state.count ? el("p", { class: "muted small" }, `${state.count} player${state.count === 1 ? "" : "s"} in the game`) : null,
      !t ? el("button", { class: "btn ghost", text: "✏️ Change name or emoji", onclick: () => { editing = true; render(); } }) : null);
  }

  function teamsView() {
    const t = T();
    if (!t) return card(el("h2", null, "Picking teams…"), el("p", { class: "muted" }, "Look at the screen 👀"));
    return el("div", { class: "reveal-team" },
      el("div", { class: "drum" }, el("span", null, "🥁"), el("p", null, "Picking teams…")),
      el("div", { class: "flip" }, el("small", null, "You're on"), el("b", null, "TEAM " + t.name.toUpperCase()),
        el("p", null, `Your correct answers drop pieces on Team ${TEAMS[other(team())].name}'s side. Make it tip!`)));
  }

  function countView() {
    const t = T();
    return card(el("div", { class: "eyebrow" }, "Get ready"), el("h2", { class: "disp" }, "First question coming…"),
      t ? el("p", { class: "teamline" }, "Team ", el("b", null, t.name), " · look at the screen 👀") : null);
  }

  function tags() {
    const out = [];
    if (state.golden) out.push(el("span", { class: "tag gold" }, "★ Golden question ×3"));
    if (state.heavy) out.push(el("span", { class: "tag heavy" }, "Heavy round ×2"));
    if (state.dbl && state.dbl[net.uid]) out.push(el("span", { class: "tag dbl" }, "⚡ Your answer counts double"));
    return out.length ? el("div", { class: "tags" }, ...out) : null;
  }
  function timerBar() {
    const bar = el("div", { class: "tbar" }, el("i")), fill = bar.firstChild, num = el("b", { class: "tnum" });
    const total = (state.duration || 20) * 1000;
    const draw = () => {
      const left = state.paused ? (state.remaining || 0) : Math.max(0, state.deadline - net.now());
      fill.style.width = (Math.max(0, Math.min(1, left / total)) * 100) + "%";
      bar.classList.toggle("low", left < 5000);
      num.textContent = state.paused ? "⏸ Paused" : String(Math.ceil(left / 1000));
      if (!state.paused && left > 0 && state.phase === "question") raf = requestAnimationFrame(draw);
    };
    draw();
    return el("div", { class: "timer" }, bar, num);
  }
  function questionView() {
    if (!team()) return card(el("h2", null, "You're in!"), el("p", { class: "muted" }, "You'll join a team for the next question. Look at the screen 👀"));
    const k = state.qKey, n = state.nOpts || 4;
    if (sent[k]) return card(el("div", { class: "badge", style: { background: OPT_COLOURS[sent[k] - 1] } }, String(sent[k])), el("h2", { class: "disp" }, "Locked in!"), tags(), el("p", { class: "muted" }, "Look at the screen 👀"));
    const send = v => { if (sent[k] || state.paused) return; sent[k] = v; render(); net.answer(k, v).catch(() => { delete sent[k]; render(); }); };
    return el("div", { class: "qwrap" }, tags(), timerBar(),
      el("div", { class: "opts n" + n }, ...Array.from({ length: n }, (_, i) => el("button", { class: "opt", style: `--c:${OPT_COLOURS[i]}`, disabled: !!state.paused, onclick: () => send(i + 1) }, String(i + 1)))),
      el("p", { class: "muted small center" }, "Read the question on the screen, then tap its number."));
  }

  function revealView() {
    const k = state.qKey;
    if (state.skipped) return card(el("div", { class: "badge" }, "⏭"), el("h2", null, "Question skipped"), el("p", { class: "muted" }, "Look at the screen 👀"));
    if (!team()) return card(el("p", null, "Look at the screen 👀"));
    const f = fb.k === k ? fb : null;
    if (!f) return card(el("div", { class: "badge" }, "⏳"), el("h2", null, "Checking answers…"));
    if (f.ok) {
      const piece = pieceName(state.theme, f.tier, state.golden);
      return el("div", { class: "ph-card good" }, el("div", { class: "badge ok" }, "✓"), el("h2", { class: "disp" }, "Correct!"),
        el("p", { class: "lead" }, `You sent ${aOrAn(piece)} onto Team ${TEAMS[other(team())].name}'s side`),
        el("p", { class: "weight" }, `+${f.w} kg`, f.dbl ? el("small", null, " ⚡ double") : null),
        el("p", { class: "muted small" }, f.tier === 2 ? "One of your team's fastest!" : "Answer faster for a heavier piece."));
    }
    const c = el("div", { class: "ph-card bad" }, el("div", { class: "badge no" }, f.v ? "✗" : "⏱"), el("h2", { class: "disp" }, f.v ? "Not this time" : "Too slow!"),
      state.ans ? el("p", { class: "lead" }, "The answer was ", el("span", { class: "chip", style: { background: OPT_COLOURS[state.ans - 1] } }, String(state.ans))) : null);
    return c;
  }

  function tipView() {
    const tp = state.tip || {};
    if (!team()) return card(el("h2", null, `Team ${TEAMS[tp.loser]?.name || ""} tipped over!`));
    const lost = tp.loser === team();
    return el("div", { class: "ph-card " + (lost ? "bad" : "good") },
      el("div", { class: "badge" }, lost ? "😬" : "🎉"),
      el("h2", { class: "disp" }, lost ? "Your side tipped over!" : `Team ${TEAMS[tp.loser].name} tipped!`),
      el("p", { class: "lead" }, tp.sudden ? (lost ? "That's the game. Well played!" : "Your team wins the game!") : (lost ? "Your team lost this bout. Hit back in the next one!" : "Your team wins the bout!")));
  }

  function endView() {
    const r = state.result || {}, mine = team(), e = fb.end || {};
    const won = r.winner && r.winner === mine;
    return el("div", { class: "ph-card " + (r.winner ? (won ? "good" : "bad") : "") },
      el("div", { class: "badge" }, !r.winner ? "🤝" : won ? "🏆" : "👏"),
      el("h2", { class: "disp" }, !r.winner ? "It's a draw!" : `Team ${TEAMS[r.winner].name} wins!`),
      r.score ? el("p", { class: "lead" }, `Bouts: Red ${r.score.L} – ${r.score.R} Blue`) : null,
      e.answered != null ? el("div", { class: "stats" },
        el("div", null, el("b", null, `${e.correct}/${e.answered}`), el("small", null, "correct")),
        el("div", null, el("b", null, `${e.sent || 0} kg`), el("small", null, "sent"))) : null,
      el("p", { class: "muted" }, "Thanks for playing!"));
  }
}
