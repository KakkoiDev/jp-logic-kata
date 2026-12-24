import { TOOLS } from "./cards.js";
import { allowedGrades, buildRound, dayCount, describe, parseState, record, showFrame } from "./drill.js";

const STORE = "jp-command/v1";
const LABEL = { instant: "Instant", slow: "Slow", missed: "Missed" };
const $ = (id) => document.getElementById(id);

const load = (name) => { try { return localStorage.getItem(name); } catch { return null; } };
const save = (name, value) => { try { localStorage.setItem(name, value); } catch { /* storage is off: this visit only */ } };

let state = parseState(load(STORE));
let sound = load(`${STORE}/sound`) !== "off";
let round, index, tally, step, timer, timedOut;

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const ja = (className, text) => el("p", { className, lang: "ja" }, text);
const lines = (className, text, split) =>
  el("p", { className, lang: "ja" }, ...text.split(split).filter(Boolean).map((t) => el("span", {}, t)));
const button = (label, onclick, className = "") => el("button", { type: "button", onclick, className }, label);

const hush = () => window.speechSynthesis?.cancel();
function say(text) {
  if (!window.speechSynthesis) return;
  hush();
  speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(text), { lang: "ja-JP" }));
}

const bar = $("clock").firstElementChild;
function stopClock() {
  clearTimeout(timer);
  bar.getAnimations().forEach((a) => a.cancel());
}
function startClock(seconds) {
  stopClock();
  bar.animate([{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }], seconds * 1000);
  timer = setTimeout(() => reveal(true), seconds * 1000);
}

function startRound() {
  round = buildRound(state);
  index = 0;
  tally = { instant: 0, slow: 0, missed: 0 };
  ask();
}

function promptNodes(item, card) {
  const head = item.type === "situation"
    ? [ja("said", `「${card.said}」`)]
    : [el("h1", { className: "intent" }, card.tools[0].intent),
       ...(showFrame(state, item.tool) ? [ja("frame", card.tools[0].frame)] : [])];
  return [...head, lines("facts", card.facts, /　／　|　/)];
}

function ask() {
  step = "ask";
  timedOut = false;
  hush();
  const item = round[index];
  const card = describe(item);
  $("view").textContent = "All tools";
  $("progress").textContent = `${index + 1} / ${round.length}`;
  $("main").replaceChildren(...promptNodes(item, card));
  $("actions").replaceChildren(button("Said it. Show answer", () => reveal(false), "main"));
  startClock(card.seconds);
}

function reveal(late) {
  if (step !== "ask") return;
  step = "reveal";
  timedOut = late;
  stopClock();
  const item = round[index];
  const card = describe(item);
  const used = item.type === "situation"
    ? [el("p", { className: "note" }, card.tools.map((t) => t.intent).join("  +  "))]
    : [];
  $("main").replaceChildren(
    ...promptNodes(item, card),
    lines("answer", card.answer, /(?<=。)/),
    ...used,
    el("p", { className: "note" }, late ? "Time is up. Say it once now." : "Different words are fine if the structure matches."),
  );
  $("actions").replaceChildren(...allowedGrades(late).map((g) => button(LABEL[g], () => grade(g))));
  if (sound) say(card.answer);
}

function grade(g) {
  if (step !== "reveal" || !allowedGrades(timedOut).includes(g)) return;
  state = record(state, round[index], g, Date.now());
  save(STORE, JSON.stringify(state));
  tally[g] += 1;
  index += 1;
  if (index < round.length) ask();
  else finish();
}

function finish() {
  step = "end";
  hush();
  $("view").textContent = "All tools";
  $("progress").textContent = `${dayCount(state, Date.now())} today`;
  $("main").replaceChildren(
    el("p", { className: "big" }, `${tally.instant} / ${round.length}`),
    el("h1", { className: "intent" }, "instant"),
    el("p", { className: "note" }, `${tally.slow} slow, ${tally.missed} missed. Weak tools come back first, with different facts.`),
  );
  $("actions").replaceChildren(button("Next round", startRound, "main"));
}

function showTools() {
  step = "tools";
  stopClock();
  hush();
  $("view").textContent = "Back to drill";
  $("progress").textContent = `${TOOLS.filter((t) => state.tools[t.id]?.grade === "instant").length} / ${TOOLS.length} instant`;
  $("main").replaceChildren(...TOOLS.map((t) =>
    el("details", { className: "tool" },
      el("summary", {},
        el("span", {}, t.intent),
        el("span", { className: "state" }, LABEL[state.tools[t.id]?.grade] ?? "New"),
        el("span", { lang: "ja" }, t.frame)),
      el("ul", { lang: "ja" }, ...t.cards.map((c) => el("li", {}, c.answer))))));
  $("actions").replaceChildren();
}

const labelSound = () => { $("sound").textContent = sound ? "Sound on" : "Sound off"; };
$("sound").onclick = () => {
  sound = !sound;
  save(`${STORE}/sound`, sound ? "on" : "off");
  if (!sound) hush();
  labelSound();
};
$("view").onclick = () => {
  if (step !== "tools") showTools();
  else if (index < round.length) ask();
  else startRound();
};
addEventListener("keydown", (event) => {
  if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
  const digit = { Digit1: "instant", Digit2: "slow", Digit3: "missed" }[event.code];
  if (digit) grade(digit);
  else if (event.code === "Space" && !event.target.closest?.("button, summary")) {
    if (step === "ask") { event.preventDefault(); reveal(false); }
    else if (step === "end") { event.preventDefault(); startRound(); }
  }
});
// Time away from the app is not thinking time: the card starts again.
document.addEventListener("visibilitychange", () => {
  if (step !== "ask") return;
  if (document.hidden) stopClock();
  else ask();
});

labelSound();
startRound();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
