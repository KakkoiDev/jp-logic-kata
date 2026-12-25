import { GROUPS, TOOLS } from "./cards.js";
import { MAX_SECONDS, checkKey, feedback, isVoice, openMicrophone, transcribe } from "./ai.js";
import { FIXES, PASSES, PLAN, nextTopics, recordOpinion } from "./opinions.js";
import {
  buildRound, dayCount, describe, lessonFor, markStructure, mergeStates, needsLesson, parseState, readBackup, record, showFrame, toBackup, usedTools, weakTools, withFurigana,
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
let key = load(`${STORE}/deepseek-key`) ?? "";
let mic = null; // the recording in progress
let attempt = null; // the wait for a microphone
let round, index, results, step, timer, meter;
let answered = null; // the card on screen has been revealed: { late, hinted }
let hinted = false; // the pattern was shown on request
let undoTo = null; // before the last rating: { state, answered }
let talk = null; // the opinion being practised
let taught = new Set();

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const p = (className, ...children) => el("p", { className }, ...children);
const mark = (grade = "new", height = 4) => {
  const node = el("i", { className: `mark ${grade}` });
  node.style.setProperty("--h", `${height}px`);
  node.ariaHidden = "true";
  return node;
};
// X, Y and Z in a pattern are places to fill: they are drawn as boxes.
const slots = (text) => text.split(/([XYZ])/).filter(Boolean).map((t) => (/^[XYZ]$/.test(t) ? el("span", { className: "slot" }, t) : t));
// Readings are always in the page; the furigana switch only shows or hides them.
// Each phrase is a box, so a line only breaks between phrases, also around readings.
const ruby = (text, tools, cut = (t) => [t]) => {
  const out = [el("span", { className: "phrase" })];
  for (const { mark: own, parts } of markStructure(text, tools)) {
    const add = (...nodes) => out.at(-1).append(own ? el("b", {}, ...nodes) : el("span", {}, ...nodes));
    for (const part of parts) {
      if (part.reading) add(el("ruby", {}, part.text, el("rt", {}, part.reading)));
      else part.text.replaceAll("\u2060", "").split(/(\u200b| (?=[→←]))/).forEach((piece, i) => {
        if (i % 2) out.push(...(piece === " " ? [" "] : []), el("span", { className: "phrase" }));
        else if (piece) add(...cut(piece));
      });
    }
  }
  return out;
};
const jaText = (tag, className, text) => el(tag, { className, lang: "ja" }, ...ruby(withFurigana(text)));
// What someone says. --n: its widest phrase with both brackets, in full-width characters.
const saidText = (text) => {
  const node = jaText("p", "said", text);
  node.style.setProperty("--n", Math.max(...[...node.children].map((phrase) => [...phrase.querySelectorAll("rt")].reduce((n, rt) => n - rt.textContent.length, phrase.textContent.length))) + 2);
  return node;
};
const frame = (t) => el("p", { className: "frame", lang: "ja" }, ...ruby(withFurigana(t.frame), [t], slots));
const jaLines = (className, text, split, tools) =>
  el("p", { className, lang: "ja" }, ...withFurigana(text).split(split).filter(Boolean).map((line) => el("span", { className: "line" }, ...ruby(line.replace(/(?<=[→←<=＋]) /g, "\u00a0"), tools))));
// An arrow stays with what it leads to. --n: the widest line, in full-width characters.
const facts = (text) => {
  const node = jaLines("facts", text, /\u200b*　(?:\u200b*／\u200b*　)?\u200b*/);
  const width = (line) => [...line].reduce((sum, c) => sum + (c.charCodeAt() < 256 ? 0.6 : 1), 0);
  node.style.setProperty("--n", Math.max(...text.split(/　／　|　/).map(width)));
  return el("div", { className: "fit" }, node);
};
const answer = (text, tools) => jaLines(`answer${text.length > 30 ? " long" : ""}${text.length > 65 ? " longest" : ""}`, text, /(?<=。)\u200b?/, tools);
const button = (label, onclick, className = "") => el("button", { type: "button", onclick, className }, ...[label].flat());

const hush = () => window.speechSynthesis?.cancel();
function say(text, asked = false) {
  if (!(sound || asked) || !window.speechSynthesis) return;
  hush();
  speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(text), { lang: "ja-JP" }));
}

// A label with a button that plays the sentence, also when sound is off.
const heading = (label, text) => el("div", { className: "head" }, p("label", label),
  ...(window.speechSynthesis ? [button(sound ? "Hear it again" : "Hear it", () => say(text, true), "link hear")] : []));

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const bar = document.querySelector("#clock i");
function stopClock() {
  clearInterval(timer);
  bar.getAnimations().forEach((a) => a.cancel());
  $("clock").hidden = true;
}
// Leaving the screen, or opening something over it, throws the recording away.
function pause() {
  stopClock();
  clearInterval(meter);
  mic?.cancel();
  mic = attempt = null;
}
function startClock(seconds, onEnd) {
  stopClock();
  if (!timed) return;
  $("clock").hidden = false;
  bar.animate([{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }], { duration: seconds * 1000, easing: calm.matches ? `steps(${seconds})` : "linear" });
  const end = performance.now() + seconds * 1000;
  const tick = () => {
    const left = Math.ceil((end - performance.now()) / 1000);
    if (left <= 0) onEnd();
    else for (const node of document.querySelectorAll(".left")) node.textContent = `${left} s`;
  };
  timer = setInterval(tick, 200);
  tick();
}
// Moves an element from where another one was to its own place.
function glide(node, from, duration) {
  if (calm.matches || !node || !from) return;
  const to = node.getBoundingClientRect();
  if (!to.width || !from.width) return;
  const at = `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.width / to.width}, ${from.height / to.height})`;
  node.animate([{ transformOrigin: "0 0", transform: at }, { transformOrigin: "0 0", transform: "none" }], { duration, easing: "ease-out" });
}

// New buttons appear where the last one was, so a double tap, or a tap just as
// the time runs out, must not rate a card or pick a fix.
const TAP_GUARD = 400; // ms
let shownAt = 0;
const settled = () => performance.now() - shownAt >= TAP_GUARD;
$("actions").addEventListener("click", (event) => { if (!settled()) event.stopPropagation(); }, true);

// The line at the top: this round's ratings, or the three tries of an opinion.
function drawStrip(name) {
  const cells = ["speak", "check", "review"].includes(name)
    ? PASSES.map((seconds, i) => {
      const said = i < talk.pass || (i === talk.pass && name !== "speak");
      const node = mark(said ? "instant" : i === talk.pass ? "now" : "todo");
      node.style.flexGrow = seconds;
      return node;
    })
    : (round ?? []).map((_, i) => mark(results[i] ?? (i === index ? "now" : "todo")));
  $("strip").replaceChildren(...cells);
}

const OPINION_STEPS = ["plan", "speak", "review", "check", "done"];
// Between tasks the sections are one tap away; during one they are in the menu.
const SECTION_STEPS = ["end", "plan", "done", "tools"];
function show(name, progress, body, actions) {
  step = name;
  shownAt = performance.now();
  pause();
  hush();
  document.body.dataset.step = name;
  delete document.body.dataset.mic;
  $("deck").replaceChildren();
  document.body.classList.toggle("talk", body[0]?.classList.contains("band") ?? false);
  document.body.toggleAttribute("data-hint", name !== "plan");
  document.body.classList.toggle("sections", SECTION_STEPS.includes(name));
  $("progress").textContent = progress;
  $("undo").hidden = !undoTo || !["ask", "teach"].includes(name);
  drawStrip(name);
  const tab = name === "tools" ? "tools" : OPINION_STEPS.includes(name) ? "opinion" : "cards";
  for (const node of document.querySelectorAll("[data-go]")) {
    if (node.dataset.go === tab) node.setAttribute("aria-current", "page");
    else node.removeAttribute("aria-current");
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
  results = [];
  undoTo = null;
  next();
}

function next() {
  if (index >= round.length) finish();
  else if (needsLesson(state, round[index]) && !taught.has(round[index].tool)) teach();
  else ask();
}

// Menu and Help lie over the current screen, so closing them returns exactly there.
const guide = $("guide");
const menu = $("menu");
function help() {
  pause();
  hush();
  const first = !round;
  guide.classList.toggle("first", first);
  $("guide-close").textContent = first ? "Start" : "Close";
  guide.showModal();
  guide.scrollTop = 0;
}
function openMenu() {
  menu.returnValue = "";
  $("file-status").textContent = "A file to keep or move";
  const running = timed && ["ask", "speak"].includes(step);
  $("menu-note").replaceChildren(...(mic ? [
    p("question", "The microphone is off and this recording is deleted."),
    p("note", timed ? `Your ${PASSES[talk.pass]} seconds start again when you go back.` : "You start again when you go back."),
  ] : running ? [p("note", "The clock starts again when you go back")] : []));
  $("menu-ai").hidden = !OPINION_STEPS.includes(step);
  $("menu-ai-state").textContent = key ? "On" : "Set up";
  pause();
  hush();
  $("menu-close").textContent = SECTION_STEPS.includes(step) ? "Close" : "Back to practice";
  menu.showModal();
}
guide.onclose = () => (round ? restart() : startRound());
menu.onclose = () => {
  if (loaded && step === "tools") showTools();
  else if (loaded && ["ask", "teach"].includes(step) && !results.length) startRound();
  else restart();
  loaded = false;
};
// A clock that was stopped starts again from the full time.
const restart = () => { if (!menu.open && !guide.open && !ai.open) ({ ask, speak, plan, check })[step]?.(); };

function teach() {
  const [t] = describe(round[index]).tools;
  const example = lessonFor(round[index]);
  show("teach", place(), [
    pattern("New pattern, no timer", t, true),
    group(p("label", "With these facts"), facts(example.facts)),
    group(heading("You say", example.answer), answer(example.answer, [t]), p("note", "Read it out loud. Next, you build one yourself from new facts.")),
  ], [button("I said it, try one", () => { taught.add(t.id); ask(); }, "main")]);
  say(example.answer);
}

const group = (...children) => el("div", { className: "group" }, ...children);
const pattern = (label, t, withFrame) =>
  el("div", { className: "group pattern" }, p("label", label), el("h1", {}, t.intent), ...(withFrame ? [frame(t)] : []));
// What someone says to you, as one large speech bubble across the top.
const band = (label, said, ...more) => el("section", { className: "band" }, p("label", label), said, ...more);

function promptNodes(item, card) {
  if (item.type === "situation")
    return [band("A colleague says", saidText(card.said)), group(p("label", "Answer out loud with these facts"), facts(card.facts))];
  const [t] = card.tools;
  const missed = state.tools[t.id]?.grade === "missed";
  return [
    pattern(missed ? "Missed last time. New facts" : "Use this pattern", t, showFrame(state, t.id)),
    group(p("label", "Say these facts out loud"), facts(card.facts)),
  ];
}

const place = () => `${index + 1}/${round.length}`;

function ask() {
  answered = null;
  hinted = false;
  const item = round[index];
  const card = describe(item);
  show("ask", place(), promptNodes(item, card), [
    ...(item.type === "situation" || !showFrame(state, item.tool) ? [button("Hint", hint, "hint")] : []),
    button("Show answer", () => reveal(false), "main"),
  ]);
  startClock(card.seconds, () => reveal(true));
}

// The pattern without the answer. The clock goes on. The button keeps its place,
// so a second tap does not land on "Show answer".
function hint() {
  const node = document.querySelector("#actions .hint");
  if (step !== "ask" || !node || hinted) return;
  hinted = true;
  node.disabled = true;
  const { tools } = describe(round[index]);
  if (round[index].type === "tool") document.querySelector(".pattern").append(frame(tools[0]));
  else $("main").append(group(p("label", "Use these two patterns"), ...tools.map(frame)));
  $("main").focus({ preventScroll: true });
}

function reveal(late) {
  if (step !== "ask") return;
  answered = { late, hinted };
  const from = document.querySelector(".facts").getBoundingClientRect();
  const size = parseFloat(getComputedStyle(document.querySelector(".facts")).fontSize);
  showAnswer();
  const node = document.querySelector(".facts");
  const scale = size / parseFloat(getComputedStyle(node).fontSize);
  const { width, height } = node.getBoundingClientRect();
  glide(node, { x: from.x, y: from.y, width: width * scale, height: height * scale }, 160);
  if (!calm.matches) document.querySelector(".result").animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, delay: 160, fill: "backwards" });
  say(describe(round[index]).answer);
}

function showAnswer() {
  const item = round[index];
  const card = describe(item);
  show("reveal", place(), [
    ...promptNodes(item, card),
    el("div", { className: "group result" },
      heading(answered.late ? "Time is up. One good answer" : "One good answer", card.answer),
      answer(card.answer, card.tools),
      ...(answered.late ? [p("note", "The clock timed your tap, not your speech. Rate what you said.")] : []),
      ...(answered.hinted ? [p("note", "You used the hint, so this is Slow at best.")] : []),
      ...(item.type === "situation" ? [p("note", `Patterns: ${card.tools.map((t) => t.intent).join(" + ")}`)] : [])),
  ], [
    p("question", "How did your sentence come out?"),
    ...Object.entries(GRADES).map(([g, [label, hint]]) => button([mark(g, 5), label, el("small", {}, hint)], () => grade(g), "rate")),
  ]);
}

function grade(g) {
  if (step !== "reveal" || !settled()) return;
  const from = document.querySelector(`.rate .${g}`).getBoundingClientRect();
  undoTo = { state, answered };
  state = record(state, round[index], g, Date.now());
  save(STORE, JSON.stringify(state));
  answered = null;
  results.push(g);
  index += 1;
  next();
  glide($("strip").children[index - 1], from, 200);
}

// Back to the card just rated, to rate it again.
function undo() {
  if (!undoTo || !["ask", "teach", "end"].includes(step)) return;
  ({ state, answered } = undoTo);
  undoTo = null;
  save(STORE, JSON.stringify(state));
  index -= 1;
  results.pop();
  showAnswer();
}

// One line of the results. It opens to show the card and its answer again.
function result(item, i) {
  const card = describe(item);
  const situation = item.type === "situation";
  return el("li", {}, el("details", {},
    el("summary", {}, mark(results[i], 5), el("span", {}, situation ? "Situation" : card.tools[0].intent), el("small", {}, GRADES[results[i]][0])),
    el("div", { className: "group" },
      ...(situation ? [jaText("p", "said", card.said)] : []), facts(card.facts),
      heading("One good answer", card.answer), answer(card.answer, card.tools))));
}

function finish() {
  const count = (g) => results.filter((r) => r === g).length;
  const weak = weakTools(state).length;
  show("end", "", [
    group(p("big", `${count("instant")} of ${round.length}`), el("h1", {}, "said without a pause")),
    el("ol", { className: "results" }, ...round.map(result)),
    ...(undoTo ? [button("Undo last rating", undo, "link undo")] : []),
    p("note", weak
      ? "The next round starts with your weak patterns, on new facts."
      : "The next round adds new patterns or new facts."),
  ], [p("today", `${dayCount(state, Date.now())} today`), button("Next round", startRound, "main")]);
}

const wide = matchMedia("(min-width: 60rem)");
function showTools() {
  const gradeOf = (t) => state.tools[t.id]?.grade;
  const count = (g) => TOOLS.filter((t) => gradeOf(t) === g).length;
  const row = (t, withGrade) => el("details", { className: "tool" },
    el("summary", {}, mark(gradeOf(t)),
      el("span", {}, t.intent, jaText("span", "ja", t.frame)),
      el("small", { className: withGrade ? "" : "unseen" }, GRADES[gradeOf(t)]?.[0] ?? "New")),
    el("ul", { lang: "ja" }, ...t.cards.map((c) => jaText("li", "", c.answer))));
  const weak = weakTools(state);
  const strip = (tools) => el("span", { className: "strip" }, ...tools.map((t) => mark(gradeOf(t), 3)));
  show("tools", "", [
    el("div", { className: "summary" },
      group(p("big", `${count("instant")} of ${TOOLS.length}`), p("", "rated Got it, by your own rating")),
      strip(TOOLS),
      el("p", { className: "counts" }, ...[["instant", "got it"], ["slow", "slow"], ["missed", "missed"], [undefined, "new"]].map(([g, label]) => el("span", {}, `${count(g)} ${label}`))),
      ...(weak.length ? [el("section", { className: "weak" }, el("h1", {}, "Work on these next"), ...weak.map((t) => row(t, true)))] : [])),
    el("div", { className: "all" }, el("h2", {}, `All ${TOOLS.length}`), ...GROUPS.map(({ name, tools }) => {
      const own = tools.map((id) => TOOLS.find((t) => t.id === id));
      return el("details", { className: "family", open: wide.matches }, el("summary", {}, el("h3", {}, name), strip(own)), ...own.map((t) => row(t, false)));
    })),
  ], []);
}

const micIcon = () => el("i", { className: "mic", innerHTML: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5A2.5 2.5 0 0 1 12.5 5v4.5a2.5 2.5 0 0 1-5 0V5A2.5 2.5 0 0 1 10 2.5z" fill="currentColor"/><path d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v3"/></svg>' });
// Your voice as a line: one bar for each second. With `rest`, a thin line shows the time left.
function voice(bars, total = Math.max(bars.length, 20), rest = false) {
  const path = bars.map((level, i) => {
    const height = Math.max(4, level * 100);
    const width = rest && i === bars.length - 1 ? 0.95 : 0.66;
    return `M${i} ${50 - height / 2}h${width}v${height}h-${width}z`;
  }).join("");
  const line = rest ? `<rect x="${bars.length}" y="48.6" width="${Math.max(0, total - bars.length)}" height="2.8"/>` : "";
  return `<svg viewBox="0 0 ${total} 100" preserveAspectRatio="none" aria-hidden="true">${line}<path d="${path}"/></svg>`;
}
const voiceLine = (html, className = "") => el("div", { className: `voice ${className}`, innerHTML: html });

// --- Opinion: plan it, say it, fix one thing, say it again shorter.
function newTalk() {
  const queue = nextTopics(state);
  talk = { queue, topic: queue[0], own: { id: "own", question: "" }, notes: {}, pass: 0, fix: null, view: plan };
  plan();
}
const question = (...more) => band("Answer this", talk.topic.id === "own" ? el("p", { className: "said", lang: "ja" }, el("span", {}, talk.topic.question)) : saidText(talk.topic.question), ...more);

function plan() {
  talk.view = plan;
  const own = talk.topic.id === "own";
  const notes = talk.notes[talk.topic.id] ??= {}; // each question keeps its own plan
  const field = (id, label, value, oninput, starter) =>
    el("label", { className: "field" }, el("span", {}, label, ...(starter ? [" ", jaText("span", "starter", starter)] : [])),
      el("input", { id, value, lang: "ja", autocomplete: "off", oninput: (e) => oninput(e.target.value) }));
  const other = () => {
    talk.queue.push(talk.queue.shift());
    talk.topic = talk.queue[0];
    plan();
  };
  const swap = button(own ? "Use a ready question" : "Use my own question", () => {
    talk.topic = own ? talk.queue[0] : talk.own;
    plan();
  }, "link");
  show("plan", "", [
    own ? band("Answer this", field("own-question", "Your question", talk.topic.question, (v) => { talk.topic.question = v; }), swap) : question(swap),
    el("div", { className: "group plan" },
      p("label", "Plan it in a few words, not full sentences"),
      el("div", { className: "sheet" }, ...PLAN.map(({ id, label, starter }) => field(`plan-${id}`, label, notes[id] ?? "", (v) => { notes[id] = v; }, starter))),
      button([micIcon(), el("span", {}, "AI feedback", el("small", {}, key ? "DeepSeek listens to each try" : "One fix after each try")), el("span", { className: "go" }, key ? "On" : "Set up")], openAi, `ai-row${key ? " on" : ""}`)),
  ], [
    ...(own ? [] : [button("Other question", other, "other")]),
    button(timed ? "Speak, 60 seconds" : "Speak", () => (talk.topic.question.trim() ? speak() : $("own-question").focus()), "main"),
  ]);
}

// Help fades: the plan is there for the first two tries, not for the last.
function speak() {
  talk.view = speak;
  const seconds = PASSES[talk.pass];
  const last = talk.pass === PASSES.length - 1;
  const better = last ? "" : talk.better;
  const plans = talk.notes[talk.topic.id] ?? {};
  const notes = PLAN.filter(({ id }) => plans[id]?.trim());
  show("speak", timed ? `${seconds} seconds` : `${talk.pass + 1}/${PASSES.length}`, [
    question(),
    ...(talk.fix ? [el("div", { className: "tip" }, el("h1", {}, talk.fix.tip),
      ...(better ? [answer(better, usedTools(better))] : talk.fix.phrase && !(key && last) ? [jaText("p", "phrase", talk.fix.phrase)] : []))] : []),
    last
      ? p("label", "No notes this time.")
      : el("dl", {}, ...notes.map(({ id, label }) => el("div", {}, el("dt", {}, label), el("dd", { lang: "ja" }, plans[id])))),
  ], [button("I'm done", said, "main")]);
  if (key) listen(seconds, last);
  else startClock(seconds, said);
}

const QUIET_AFTER = 4; // seconds
const SCROLL = 60; // seconds on the line when there is no timer

// The clock waits for the microphone. Without one, the try goes on and you judge it yourself.
async function listen(seconds, last) {
  const own = attempt = {};
  const total = timed ? seconds : SCROLL;
  const status = el("span", { role: "status" }, "Starting the microphone…");
  const line = voiceLine(voice([], total, true));
  const note = p("note", timed ? "The clock starts when it is ready" : "Speak when it is ready");
  const deck = (name, ...parts) => { document.body.dataset.mic = name; $("deck").replaceChildren(...parts); };
  const alone = () => {
    attempt = null;
    deck("off", p("question", "No microphone, so no AI for this try"),
      p("note", `Keep speaking, then ${last ? "judge it yourself" : "pick your own fix"}. To use AI, allow the microphone in your browser.`));
    $("actions").replaceChildren(button("I'm done", said, "main"));
    startClock(seconds, said);
  };
  deck("starting", el("div", { className: "head" }, el("span", { className: "hearing" }, micIcon(), status), el("span", { className: "left" }, timed ? `${seconds} s` : "")), line, note);
  $("actions").replaceChildren(talk.pass ? button("Go on without AI", alone) : button("Back to the plan", plan));

  const opened = await openMicrophone().catch(() => null);
  if (attempt !== own || document.hidden) { opened?.cancel(); return; }
  if (!opened) { alone(); return; }
  attempt = null;
  mic = opened;
  mic.bars = [];
  document.body.dataset.mic = "on";
  $("actions").replaceChildren(button("I'm done", said, "main"));
  const start = performance.now();
  let voiceAt = null; // the second you were last heard
  const write = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  const measure = () => {
    const now = (performance.now() - start) / 1000;
    const { bars } = mic;
    const level = mic.level();
    while (bars.length <= now) bars.push(0);
    bars[bars.length - 1] = Math.max(bars.at(-1), level ?? 0);
    if (isVoice(level ?? 0)) voiceAt = now;
    const quiet = level !== null && now - (voiceAt ?? 0) >= QUIET_AFTER;
    write(status, quiet ? "Not hearing you" : voiceAt === null ? "Recording" : "Hearing you");
    write(note, quiet ? "Speak up, or move closer to the microphone" : timed ? "Goes to DeepSeek when you finish" : "Goes to DeepSeek when you finish, or after two minutes");
    const shown = [...bars.slice(0, -1), calm.matches ? 0 : level ?? 0].slice(-total);
    line.innerHTML = voice(shown, total, true);
    if (now >= MAX_SECONDS) said();
  };
  startClock(seconds, said);
  meter = setInterval(measure, 100);
  measure();
}

function said() {
  if (step !== "speak") return;
  if (!mic) { check(); return; }
  const { bars } = mic;
  const recording = mic.finish();
  mic = null;
  talk.heard = { recording, bars };
  study(talk.heard);
}

// Transcript first, then one fix. An answer that arrives after you moved on is kept for when you return.
async function study(heard) {
  const update = () => { if (talk.heard === heard && step === "review") review(); };
  const { question } = talk.topic;
  heard.error = null;
  talk.view = review;
  review();
  try {
    if (!heard.text) heard.text = await transcribe(key, await heard.recording);
    update();
    heard.result = await feedback(key, question, heard.text);
  } catch (error) {
    heard.error = error;
  }
  update();
}

// After a try: waiting, a problem, or one fix. The line of your voice stays through all three.
function review() {
  const { text, result, error, bars } = talk.heard;
  const from = document.querySelector("main .voice, #deck .voice")?.getBoundingClientRect();
  const last = talk.pass === PASSES.length - 1;
  const own = (main) => button(last ? "Last check" : "Pick my own fix", check, main ? "main" : "");
  const repeat = (words) => button(timed ? `${words}, ${PASSES[talk.pass]} seconds` : words, speak, "link");
  const words = (className, ...children) => el("p", { className: `heard ${className}`, lang: "ja" }, ...children);
  const [body, actions] = result ? fixed() : error ? failed() : waiting();
  show("review", `${talk.pass + 1}/${PASSES.length} said`, body, actions);
  glide(document.querySelector("main .voice"), from, 200);
  if (result?.better) say(result.better);

  function waiting() {
    const ink = voice(bars);
    return [[
      voiceLine(ink + ink, text ? "sweep small" : "sweep"),
      el("div", { role: "status" }, el("h1", {}, text ? "Finding one thing to fix" : "Writing down what you said"), ...(text ? [] : [p("note", "Next: finding one thing to fix")])),
      text
        ? el("section", { className: "panel fresh" }, p("label", "It heard this. Is it what you said?"), words("large", text), repeat("No, speak again"))
        : el("div", { className: "meanwhile" }, p("label", "While you wait"), p("ask", "Was your point in your first sentence?")),
    ], [own(false)]];
  }

  function failed() {
    const send = (main, label = "Send it again") => button(label, () => study(talk.heard), main ? "main" : "");
    const choices = {
      key: () => [own(false), button("Check the key", openAi, "main")],
      balance: () => [send(false), own(true)],
      offline: () => [send(false), own(true)],
      nothing: () => [own(false), button("Speak again", speak, "main")],
      broken: () => [own(false), send(true, "Ask again")],
    };
    return [[
      el("div", {}, voiceLine(voice(bars)), p("note", error.kind === "nothing" ? "No voice in this try" : "Your try is kept, so you can send it again")),
      el("div", { role: "alert" }, el("h1", {}, error.message), p("hint", error.hint ?? "Send this try again, or go on without AI."),
        ...(error.kind === "balance" ? [el("a", { className: "link", href: "https://platform.deepseek.com/top_up", target: "_blank", rel: "noreferrer" }, "Open DeepSeek billing")] : [])),
      ...(error.kind === "broken" ? [group(p("label", "It heard"), words("", text))] : []),
    ], (choices[error.kind] ?? (() => [own(false), send(true)]))()];
  }

  function fixed() {
    const next = last ? [own(true)] : [own(false), button(timed ? `Speak, ${PASSES[talk.pass + 1]} seconds` : "Speak again", () => {
      Object.assign(talk, { fix: result.fix, better: result.better });
      talk.pass += 1;
      speak();
    }, "main")];
    const clear = result.fix.id === "clear";
    const title = el("div", { className: "fix fresh" }, el("h1", {}, clear ? "Your point was clear" : result.fix.tip),
      p("", clear && !last ? "Now say the same message in fewer words." : result.why));
    if (clear) return [[title, el("section", { className: "panel fresh" }, p("label", "You said"), answer(text, usedTools(text)), repeat("Heard wrong? Speak again"))], next];
    const quote = result.quote || (text.length <= 60 ? text : "");
    const at = text.indexOf(result.quote);
    const all = result.quote ? [text.slice(0, at), el("mark", {}, result.quote), text.slice(at + result.quote.length)] : [text];
    return [[
      el("div", { className: "yours" },
        voiceLine(voice(bars)),
        el("details", { open: wide.matches },
          el("summary", {}, el("span", { className: "shut" }, "You said"), el("span", { className: "shut check" }, "Check what it heard"),
            el("span", { className: "open" }, "All it heard"), el("span", { className: "open check" }, "Close")),
          words("", ...all), repeat("Heard wrong? Speak again")),
        ...(quote ? [words("quote", quote)] : [])),
      title,
      el("section", { className: "panel fresh" }, p("label", last ? "Clearer. For next time" : "Clearer. Say this next"), answer(result.better, usedTools(result.better))),
    ], next];
  }
}

const ai = $("ai");
let fresh = false; // a key was just saved
function drawAi(on) {
  $("ai-title").textContent = on ? "AI feedback is on" : "One fix after each try";
  $("ai-lead").textContent = on ? "DeepSeek listens to each try. You can always pick your own fix." : "DeepSeek listens, then gives you one thing to fix and a clearer sentence.";
  $("ai-saved").hidden = $("ai-on").hidden = !on;
  $("ai-form").hidden = on;
  $("ai-key").value = "";
  $("ai-status").replaceChildren();
}
function openAi() {
  drawAi(Boolean(key) && talk?.heard?.error?.kind !== "key");
  ai.showModal();
}
$("ai-form").onsubmit = async (event) => {
  event.preventDefault();
  const typed = $("ai-key").value.trim();
  const status = (title, hint = "") => $("ai-status").replaceChildren(p("question", title), p("note", hint));
  if (!typed) { status("Paste your DeepSeek key first."); return; }
  status("Checking the key…");
  $("ai-save").disabled = true;
  try {
    await checkKey(typed);
    if (!ai.open) return; // closed while checking: nothing is saved
    key = typed;
    save(`${STORE}/deepseek-key`, key);
    fresh = true;
    ai.close();
  } catch (error) {
    if (error.kind === "key") status("DeepSeek refused this key. It is not saved.", "Copy the whole key and paste it again.");
    else status(`${error.message}. The key is not saved.`, "Try again in a moment.");
  } finally {
    $("ai-save").disabled = false;
  }
};
$("ai-remove").onclick = () => {
  key = "";
  try { localStorage.removeItem(`${STORE}/deepseek-key`); } catch { /* storage is off */ }
  ai.close();
};
$("ai-change").onclick = () => { drawAi(false); $("ai-key").focus(); };
$("ai-close").onclick = $("ai-done").onclick = () => ai.close();
$("menu-ai").onclick = () => { openAi(); menu.close(); };
// A new key sends the try that the old one could not.
ai.onclose = () => {
  $("ai-key").value = "";
  const resend = fresh && step === "review" && talk.heard.error?.kind === "key";
  fresh = false;
  if (resend) study(talk.heard);
  else restart();
};

function check() {
  talk.view = check;
  const last = talk.pass === PASSES.length - 1;
  if (last) {
    show("check", "Last check", [question(), el("h1", {}, "Would a colleague get your point from your first sentence?")],
      [["Yes", true], ["Not yet", false]].map(([label, clear]) => button(label, () => {
        undoTo = null; // an undo would drop this answer
        state = recordOpinion(state, talk.topic.id, clear, Date.now());
        save(STORE, JSON.stringify(state));
        talk.clear = clear;
        done();
      })));
    return;
  }
  show("check", `${talk.pass + 1}/${PASSES.length} said`, [
    el("h1", {}, "What is the one thing to fix?"),
    p("label", timed ? `Then say it again in ${PASSES[talk.pass + 1]} seconds.` : "Then say it again, shorter."),
  ], FIXES.map((fix) => button(fix.label, () => { talk.fix = fix; talk.better = ""; talk.pass += 1; speak(); }, "choice")));
}

function done() {
  talk.view = done;
  show("done", "", [
    question(),
    el("h1", {}, talk.clear ? "Your point came first" : "Put your point in the first sentence next time"),
    ...(talk.topic.example ? [group(p("label", "One way to answer. Yours can disagree"), answer(talk.topic.example, []))] : []),
  ], [
    button("Say it again", () => { Object.assign(talk, { pass: 0, better: "", fix: talk.clear ? null : FIXES[0] }); speak(); }),
    button("New question", newTalk, "main"),
  ]);
}

// Each section comes back as it was left.
const GO = {
  cards: () => (answered ? showAnswer() : next()),
  opinion: () => (talk ? talk.view() : newTalk()),
  tools: showTools,
};
for (const node of document.querySelectorAll("[data-go]")) node.onclick = () => { GO[node.dataset.go](); menu.close(); };
$("menu-open").onclick = openMenu;
$("help").onclick = () => { help(); menu.close(); };

// With the keyboard up there is little room: the plan keeps the question small.
function fitKeyboard() {
  const height = visualViewport?.height ?? innerHeight;
  document.body.classList.toggle("typing", height < 500 && Boolean(document.activeElement?.matches("main input")));
  document.body.style.setProperty("--screen", `${height}px`);
}
visualViewport?.addEventListener("resize", fitKeyboard);
$("main").addEventListener("focusin", fitKeyboard);

const showSwitches = () => {
  $("sound").setAttribute("aria-pressed", sound);
  $("timer").setAttribute("aria-pressed", timed);
  $("furigana").setAttribute("aria-pressed", furigana);
  document.documentElement.classList.toggle("furigana", furigana);
};
let loaded = false; // a progress file was read while the menu was open
$("file-save").onclick = async () => {
  const name = `jp-logic-kata-${new Date().toLocaleDateString("sv")}.json`;
  const file = new File([toBackup(state, Date.now())], name, { type: "application/json" });
  // A phone's share sheet can save it; elsewhere it is a download.
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (error) { if (error.name === "AbortError") return; }
  }
  const url = URL.createObjectURL(file);
  el("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  $("file-status").textContent = `Saved as ${name}`;
};
$("file-load").onclick = () => $("file").click();
$("file").onchange = async () => {
  const [file] = $("file").files;
  $("file").value = ""; // the same file can be chosen again
  const saved = file && readBackup(await file.text().catch(() => ""));
  if (!file) return;
  if (!saved) { $("file-status").textContent = "This is not a progress file. Nothing changed."; return; }
  state = mergeStates(state, saved);
  save(STORE, JSON.stringify(state));
  undoTo = null;
  loaded = true;
  $("file-status").textContent = `Added. ${Object.keys(state.tools).length} of ${TOOLS.length} patterns practiced.`;
};
$("undo").onclick = undo;
$("furigana").onclick = () => {
  furigana = !furigana;
  save(`${STORE}/furigana`, furigana ? "on" : "off");
  showSwitches();
};
$("timer").onclick = () => {
  timed = !timed;
  save(`${STORE}/timer`, timed ? "on" : "off");
  showSwitches();
};
$("sound").onclick = () => {
  sound = !sound;
  save(`${STORE}/sound`, sound ? "on" : "off");
  if (!sound) hush();
  showSwitches();
};

addEventListener("keydown", (event) => {
  if (guide.open || menu.open || ai.open || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
  const digit = { 1: "instant", 2: "slow", 3: "missed" }[/^(?:Digit|Numpad)([123])$/.exec(event.code)?.[1]];
  if (digit) grade(digit);
  else if (event.code === "KeyH") hint();
  else if (event.code === "KeyU") undo();
  else if (event.code === "Space" && !event.target.closest?.("button, summary, input")) {
    const main = document.querySelector("#actions .main");
    if (main) { event.preventDefault(); main.click(); }
  }
});
// Time away from the app is not thinking time: the card starts again.
document.addEventListener("visibilitychange", () => {
  if (guide.open || menu.open || ai.open || !["ask", "speak"].includes(step)) return;
  if (document.hidden) pause();
  else restart();
});

// Another tab saved: go on from its progress, so that this one does not write over it.
addEventListener("storage", (event) => { if (event.key === STORE) { state = parseState(event.newValue); undoTo = null; $("undo").hidden = true; } });

showSwitches();
if (Object.keys({ ...state.cards, ...state.opinions }).length) startRound();
else help();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
