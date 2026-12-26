// Pretend players for trying the game out alone.
import { pick, shuffle } from "../../js/common.js?v=20261226153432";
const NAMES = shuffle(["Marta", "Declan", "Yusuf", "Bernie", "Ines", "Colm", "Priya", "Otto"]);
const LINES = shuffle(["Nobody told me there'd be a test.", "Ask your mother.", "It was like that when I got here.", "Fourteen geese and a signed confession", "Legally, I can't answer that.", "The usual, but on fire", "Something damp", "I'd rather not say in front of the children.", "Two for the price of one, while stocks last", "It's not mine. I'm minding it.", "See previous complaint.", "Whatever Kevin did", "More gravy", "We don't talk about the incident.", "A strongly worded letter and a ham", "You'll be hearing from my solicitor.", "That's between me and the photocopier.", "Technically, a lake", "Everything must go, including Brian.", "It tested very well in Belgium."]);
let next = 0;
class Bot {
  constructor(hub, i) { this.api = hub.playerApi("npc" + (i + 1)); this.name = NAMES[i]; this.done = new Set(); this.api.onState(s => this.on(s)); }
  join() { return this.api.join("SIM", { name: this.name, emoji: "x" }); }
  on(s) {
    if (!s || s.phase !== "question" || this.done.has(s.qKey)) return;
    this.done.add(s.qKey);
    let v;
    if (s.stage === "write") v = this.said = LINES[next++ % LINES.length];
    else { const o = (s.opts || []).filter(x => x.text !== this.said); if (!o.length) return; v = pick(o).id; }
    setTimeout(() => this.api.answer(s.qKey, v).catch(() => {}), 1500 + Math.random() * 5000);
  }
}
export const makeBots = (hub, n) => Array.from({ length: n }, (_, i) => new Bot(hub, i));
