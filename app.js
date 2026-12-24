import { TOOLS } from "./cards.js";
import {
  buildRound, dayCount, describe, lessonFor, markStructure, needsLesson, parseState, record, showFrame, withFurigana,
} from "./drill.js";

const STORE = "jp-logic-kata/v1";
const GRADES = {
  instant: ["Got it", "no pause"],
  slow: ["Slow", "had to think"],
  missed: ["Missed", "stuck or wrong"],
};
const $ = (id) => document.getElementById(id);

const load = (name) => { try { return localStorage.getItem(name); } catch { return null; } };
const save = (name, value) => { try { localStorage.setItem(name, value); } catch { /* storage is off: this visit only */ } };

let state = parseState(load(STORE));
let sound = load(`${STORE}/sound`) !== "off";
let furigana = load(`${STORE}/furigana`) === "on";
let round, index, tally, step, timer;
let taught = new Set();

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const p = (className, ...children) => el("p", { className }, ...children);
// Readings are always in the page; the furigana switch only shows or hides them.
const ruby = (text, tools) => markStructure(text, tools).map(({ mark, parts }) => {
  const nodes = parts.map((part) => (part.reading ? el("ruby", {}, part.text, el("rt", {}, part.reading)) : part.text));
  return mark ? el("b", {}, ...nodes) : el("span", {}, ...nodes);
});
const jaText = (tag, className, text) => el(tag, { className, lang: "ja" }, ...ruby(withFurigana(text)));
const jaLines = (className, text, split, tools) =>
  el("p", { className, lang: "ja" }, ...withFurigana(text).split(split).filter(Boolean).map((line) => el("span", { className: "line" }, ...ruby(line, tools))));
const facts = (text) => jaLines("facts", text, /　／　|　/);
const answer = (text, tools) => jaLines("answer", text, /(?<=。)/, tools);
const button = (label, onclick, className = "") => el("button", { type: "button", onclick, className }, ...[label].flat());

const hush = () => window.speechSynthesis?.cancel();
function say(text) {
  if (!sound || !window.speechSynthesis) return;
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

function show(name, progress, body, actions) {
  step = name;
  stopClock();
  hush();
  $("progress").textContent = progress;
  $("tools").textContent = name === "tools" ? "Back" : "Patterns";
  $("help").textContent = name === "help" ? "Back" : "Help";
  $("help").hidden = name === "help" && !round;
  $("main").replaceChildren(...body);
  $("actions").replaceChildren(...actions);
  scrollTo(0, 0);
}

function startRound() {
  round = buildRound(state);
  index = 0;
  tally = { instant: 0, slow: 0, missed: 0 };
  next();
}

function next() {
  if (index >= round.length) finish();
  else if (needsLesson(state, round[index]) && !taught.has(round[index].tool)) teach();
  else ask();
}

function help() {
  const t = TOOLS[0];
  const example = lessonFor({ tool: t.id });
  show("help", "", [
    el("h1", { className: "intent" }, "Put your opinion into a clear Japanese sentence"),
    p("label", "1. You get a pattern and some facts"),
    p("sample", t.intent),
    facts(example.facts),
    p("label", "2. Say the sentence out loud before the red bar runs out"),
    p("label", "3. Compare, then rate how fast it came"),
    answer(example.answer, [t]),
    p("note", "✓ yes, ✗ no, → led to, ← because, ＋ and, A < B: B is more. New patterns are shown first, with no timer."),
  ], [button(round ? "Back to practice" : "Start", round ? next : startRound, "main")]);
}

function teach() {
  const [t] = describe(round[index]).tools;
  const example = lessonFor(round[index]);
  show("teach", "New", [
    p("label", "New pattern, no timer"),
    el("h1", { className: "intent" }, t.intent),
    jaText("p", "frame", t.frame),
    p("label", "With these facts"),
    facts(example.facts),
    p("label", "You say"),
    answer(example.answer, [t]),
    p("note", "Read it out loud. Next, you build one yourself from new facts."),
  ], [button("I said it, try one", () => { taught.add(t.id); ask(); }, "main")]);
  say(example.answer);
}

function promptNodes(item, card) {
  if (item.type === "situation")
    return [p("label", "A colleague says"), jaText("p", "said", card.said), p("label", "Answer out loud with these facts"), facts(card.facts)];
  const [t] = card.tools;
  return [
    p("label", "Use this pattern"),
    el("h1", { className: "intent" }, t.intent),
    ...(showFrame(state, t.id) ? [jaText("p", "frame", t.frame)] : []),
    p("label", "Say these facts out loud"),
    facts(card.facts),
  ];
}

const place = () => `${index + 1}/${round.length}`;

function ask() {
  const item = round[index];
  const card = describe(item);
  show("ask", place(), promptNodes(item, card), [button("Show answer", () => reveal(false), "main")]);
  startClock(card.seconds);
}

function reveal(late) {
  if (step !== "ask") return;
  const item = round[index];
  const card = describe(item);
  show("reveal", place(), [
    ...promptNodes(item, card),
    p("label", late ? "Time is up. One good answer" : "One good answer"),
    answer(card.answer, card.tools),
    ...(item.type === "situation" ? [p("note", `Patterns: ${card.tools.map((t) => t.intent).join(" + ")}`)] : []),
    p("question", "How did your sentence come out?"),
  ], Object.entries(GRADES).map(([g, [label, hint]]) => button([label, el("small", {}, hint)], () => grade(g))));
  say(card.answer);
}

function grade(g) {
  if (step !== "reveal") return;
  state = record(state, round[index], g, Date.now());
  save(STORE, JSON.stringify(state));
  tally[g] += 1;
  index += 1;
  next();
}

function finish() {
  show("end", `${dayCount(state, Date.now())} today`, [
    p("big", `${tally.instant} of ${round.length}`),
    el("h1", { className: "intent" }, "said without a pause"),
    p("note", `${tally.slow} slow, ${tally.missed} missed. The next round starts with your weak patterns, on new facts.`),
  ], [button("Next round", startRound, "main")]);
}

function showTools() {
  const instant = TOOLS.filter((t) => state.tools[t.id]?.grade === "instant").length;
  show("tools", `${instant}/${TOOLS.length} got it`, TOOLS.map((t) =>
    el("details", { className: "tool" },
      el("summary", {},
        el("span", {}, t.intent),
        el("span", { className: "state" }, GRADES[state.tools[t.id]?.grade]?.[0] ?? "New"),
        jaText("span", "", t.frame)),
      el("ul", { lang: "ja" }, ...t.cards.map((c) => jaText("li", "", c.answer))))), []);
}

const back = () => (round ? next() : help());
$("tools").onclick = () => (step === "tools" ? back() : showTools());
$("help").onclick = () => (step === "help" ? next() : help());

const showSwitches = () => {
  $("sound").setAttribute("aria-pressed", sound);
  $("furigana").setAttribute("aria-pressed", furigana);
  document.documentElement.classList.toggle("furigana", furigana);
};
$("furigana").onclick = () => {
  furigana = !furigana;
  save(`${STORE}/furigana`, furigana ? "on" : "off");
  showSwitches();
};
$("sound").onclick = () => {
  sound = !sound;
  save(`${STORE}/sound`, sound ? "on" : "off");
  if (!sound) hush();
  showSwitches();
};

addEventListener("keydown", (event) => {
  if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
  const digit = { Digit1: "instant", Digit2: "slow", Digit3: "missed" }[event.code];
  if (digit) grade(digit);
  else if (event.code === "Space" && !event.target.closest?.("button, summary")) {
    const main = document.querySelector("#actions .main");
    if (main) { event.preventDefault(); main.click(); }
  }
});
// Time away from the app is not thinking time: the card starts again.
document.addEventListener("visibilitychange", () => {
  if (step !== "ask") return;
  if (document.hidden) stopClock();
  else ask();
});

showSwitches();
if (Object.keys(state.cards).length) startRound();
else help();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
