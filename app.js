import { TOOLS } from "./cards.js";
import { FIXES, PASSES, PLAN, nextTopics, recordOpinion } from "./opinions.js";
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
let timed = load(`${STORE}/timer`) !== "off";
let round, index, tally, step, timer;
let answered = null; // the card on screen has been revealed: { late }
let talk = null; // the opinion being practised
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
function startClock(seconds, onEnd) {
  stopClock();
  if (!timed) return;
  bar.animate([{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }], seconds * 1000);
  timer = setTimeout(onEnd, seconds * 1000);
}

function show(name, progress, body, actions) {
  step = name;
  stopClock();
  hush();
  $("progress").textContent = progress;
  const tab = name === "tools" ? "tools" : ["plan", "speak", "check", "done"].includes(name) ? "opinion" : "cards";
  for (const id of ["cards", "opinion", "tools"]) {
    if (id === tab) $(id).setAttribute("aria-current", "page");
    else $(id).removeAttribute("aria-current");
  }
  $("main").replaceChildren(...body);
  $("actions").replaceChildren(...actions);
  scrollTo(0, 0);
  // The old controls are gone: keyboard and screen reader go on from the new text.
  $("main").focus({ preventScroll: true });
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

// Help lies over the current screen, so closing it returns exactly there.
const guide = $("guide");
function help() {
  stopClock();
  hush();
  guide.showModal();
}
guide.onclose = () => {
  if (!round) startRound();
  else restartClock();
};
// A clock that was stopped starts again from the full time.
const restartClock = () => { if (step === "ask") ask(); else if (step === "speak") speak(); };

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

function promptNodes(item, card, limit = "") {
  if (item.type === "situation")
    return [p("label", "A colleague says"), jaText("p", "said", card.said), p("label", `Answer out loud with these facts${limit}`), facts(card.facts)];
  const [t] = card.tools;
  return [
    p("label", "Use this pattern"),
    el("h1", { className: "intent" }, t.intent),
    ...(showFrame(state, t.id) ? [jaText("p", "frame", t.frame)] : []),
    p("label", `Say these facts out loud${limit}`),
    facts(card.facts),
  ];
}

const place = () => `${index + 1}/${round.length}`;

function ask() {
  answered = null;
  const item = round[index];
  const card = describe(item);
  show("ask", place(), promptNodes(item, card, timed ? `, ${card.seconds} seconds` : ""), [button("Show answer", () => reveal(false), "main")]);
  startClock(card.seconds, () => reveal(true));
}

function reveal(late) {
  if (step !== "ask") return;
  answered = { late };
  showAnswer();
  say(describe(round[index]).answer);
}

function showAnswer() {
  const item = round[index];
  const card = describe(item);
  show("reveal", place(), [
    ...promptNodes(item, card),
    p("label", answered.late ? "Time is up. One good answer" : "One good answer"),
    answer(card.answer, card.tools),
    ...(item.type === "situation" ? [p("note", `Patterns: ${card.tools.map((t) => t.intent).join(" + ")}`)] : []),
    p("question", "How did your sentence come out?"),
  ], Object.entries(GRADES).map(([g, [label, hint]]) => button([label, el("small", {}, hint)], () => grade(g))));
}

function grade(g) {
  if (step !== "reveal") return;
  state = record(state, round[index], g, Date.now());
  save(STORE, JSON.stringify(state));
  answered = null;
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

// --- Opinion: plan it, say it, fix one thing, say it again shorter.
function newTalk() {
  const queue = nextTopics(state);
  talk = { queue, topic: queue[0], notes: {}, pass: 0, fix: null, view: plan };
  plan();
}
const question = () => [p("label", "Answer this"), talk.topic.id === "own" ? el("p", { className: "said", lang: "ja" }, talk.topic.question) : jaText("p", "said", talk.topic.question)];

function plan() {
  talk.view = plan;
  const own = talk.topic.id === "own";
  const field = (id, label, value, oninput, starter) =>
    el("label", { className: "field" }, label, ...(starter ? [" ", jaText("span", "starter", starter)] : []),
      el("input", { id, value, lang: "ja", autocomplete: "off", oninput: (e) => oninput(e.target.value) }));
  show("plan", "", [
    ...(own ? [field("own-question", "Your question", talk.topic.question, (v) => { talk.topic.question = v; })] : question()),
    button(own ? "Use a ready question" : "Use my own question", () => {
      talk.topic = own ? talk.queue[0] : { id: "own", question: "" };
      plan();
    }, "link"),
    p("label", "Plan it in a few words, not full sentences"),
    ...PLAN.map(({ id, label, starter }) => field(`plan-${id}`, label, talk.notes[id] ?? "", (v) => { talk.notes[id] = v; }, starter)),
  ], [
    ...(own ? [] : [button("Other question", () => {
      talk.queue.push(talk.queue.shift());
      talk.topic = talk.queue[0];
      talk.notes = {};
      plan();
    })]),
    button(timed ? "Speak, 60 seconds" : "Speak", speak, "main"),
  ]);
}

// Help fades: the plan is there for the first two tries, not for the last.
function speak() {
  talk.view = speak;
  const seconds = PASSES[talk.pass];
  const notes = PLAN.filter(({ id }) => talk.notes[id]?.trim());
  show("speak", timed ? `${seconds} seconds` : `${talk.pass + 1}/${PASSES.length}`, [
    ...(talk.fix ? [el("div", { className: "tip" }, talk.fix.tip, ...(talk.fix.phrase ? [jaText("p", "frame", talk.fix.phrase)] : []))] : []),
    ...question(),
    ...(talk.pass < 2 ? notes.flatMap(({ id, label }) => [p("label", label), el("p", { className: "plan-line", lang: "ja" }, talk.notes[id])]) : [p("note", "No notes this time.")]),
  ], [button("I'm done", check, "main")]);
  startClock(seconds, check);
}

function check() {
  talk.view = check;
  const last = talk.pass === PASSES.length - 1;
  if (last) {
    show("check", "Last check", [...question(), p("question", "Would a colleague get your point from your first sentence?")],
      [["Yes", true], ["Not yet", false]].map(([label, clear]) => button(label, () => {
        state = recordOpinion(state, talk.topic.id, clear, Date.now());
        save(STORE, JSON.stringify(state));
        talk.clear = clear;
        done();
      })));
    return;
  }
  show("check", `${talk.pass + 1}/${PASSES.length} said`, [
    el("h1", { className: "intent" }, "What is the one thing to fix?"),
    p("note", timed ? `Then say it again in ${PASSES[talk.pass + 1]} seconds.` : "Then say it again, shorter."),
    ...FIXES.map((fix) => button(fix.label, () => { talk.fix = fix; talk.pass += 1; speak(); }, "choice")),
  ], []);
}

function done() {
  talk.view = done;
  show("done", "", [
    el("h1", { className: "intent" }, talk.clear ? "Your point came first" : "Put your point in the first sentence next time"),
    ...question(),
    ...(talk.topic.example ? [p("label", "One way to answer. Yours can disagree"), answer(talk.topic.example, [])] : []),
  ], [
    button("Say it again", () => { Object.assign(talk, { pass: 0, fix: talk.clear ? null : FIXES[0] }); speak(); }),
    button("New question", newTalk, "main"),
  ]);
}

// Each section comes back as it was left.
$("cards").onclick = () => (answered ? showAnswer() : next());
$("opinion").onclick = () => (talk ? talk.view() : newTalk());
$("tools").onclick = showTools;
$("help").onclick = help;

const showSwitches = () => {
  $("sound").setAttribute("aria-pressed", sound);
  $("timer").setAttribute("aria-pressed", timed);
  $("furigana").setAttribute("aria-pressed", furigana);
  document.documentElement.classList.toggle("furigana", furigana);
};
$("furigana").onclick = () => {
  furigana = !furigana;
  save(`${STORE}/furigana`, furigana ? "on" : "off");
  showSwitches();
};
$("timer").onclick = () => {
  timed = !timed;
  save(`${STORE}/timer`, timed ? "on" : "off");
  showSwitches();
  if (step === "plan") plan();
  else if (step === "check") check();
  else restartClock();
  $("timer").focus();
};
$("sound").onclick = () => {
  sound = !sound;
  save(`${STORE}/sound`, sound ? "on" : "off");
  if (!sound) hush();
  showSwitches();
};

addEventListener("keydown", (event) => {
  if (guide.open || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
  const digit = { Digit1: "instant", Digit2: "slow", Digit3: "missed" }[event.code];
  if (digit) grade(digit);
  else if (event.code === "Space" && !event.target.closest?.("button, summary, input")) {
    const main = document.querySelector("#actions .main");
    if (main) { event.preventDefault(); main.click(); }
  }
});
// Time away from the app is not thinking time: the card starts again.
document.addEventListener("visibilitychange", () => {
  if (guide.open || !["ask", "speak"].includes(step)) return;
  if (document.hidden) stopClock();
  else restartClock();
});

showSwitches();
if (Object.keys({ ...state.cards, ...state.opinions }).length) startRound();
else help();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
