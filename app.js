import { GROUPS, TOOLS } from "./cards.js";
import { checkKey, feedback, openMicrophone, transcribe } from "./ai.js";
import { FIXES, PASSES, PLAN, nextTopics, recordOpinion } from "./opinions.js";
import {
  buildRound, dayCount, describe, lessonFor, markStructure, needsLesson, parseState, record, showFrame, weakTools, withFurigana,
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
let round, index, results, step, timer;
let answered = null; // the card on screen has been revealed: { late }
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
function say(text) {
  if (!sound || !window.speechSynthesis) return;
  hush();
  speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(text), { lang: "ja-JP" }));
}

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
  mic?.cancel();
  mic = null;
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
    else $("seconds").textContent = `${left} s`;
  };
  timer = setInterval(tick, 200);
  tick();
}
// Moves an element from where another one was to its own place.
function glide(node, from, duration) {
  if (calm.matches || !node || !from) return;
  const to = node.getBoundingClientRect();
  const at = `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.width / to.width}, ${from.height / to.height})`;
  node.animate([{ transformOrigin: "0 0", transform: at }, { transformOrigin: "0 0", transform: "none" }], { duration, easing: "ease-out" });
}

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
  pause();
  hush();
  document.body.dataset.step = name;
  document.body.classList.toggle("talk", body[0]?.classList.contains("band") ?? false);
  document.body.toggleAttribute("data-hint", name !== "plan");
  document.body.classList.toggle("sections", SECTION_STEPS.includes(name));
  $("progress").textContent = progress;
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
  const running = timed && ["ask", "speak"].includes(step);
  pause();
  hush();
  $("menu-note").hidden = !running;
  $("menu-close").textContent = SECTION_STEPS.includes(step) ? "Close" : "Back to practice";
  menu.showModal();
}
guide.onclose = () => (round ? restart() : startRound());
menu.onclose = () => { if (!guide.open) restart(); };
// A clock that was stopped starts again from the full time.
const restart = () => ({ ask, speak, plan, check })[step]?.();

function teach() {
  const [t] = describe(round[index]).tools;
  const example = lessonFor(round[index]);
  show("teach", place(), [
    pattern("New pattern, no timer", t, true),
    group(p("label", "With these facts"), facts(example.facts)),
    group(p("label", "You say"), answer(example.answer, [t]), p("note", "Read it out loud. Next, you build one yourself from new facts.")),
  ], [button("I said it, try one", () => { taught.add(t.id); ask(); }, "main")]);
  say(example.answer);
}

const group = (...children) => el("div", { className: "group" }, ...children);
const pattern = (label, t, withFrame) =>
  el("div", { className: "group pattern" }, p("label", label), el("h1", {}, t.intent), ...(withFrame ? [frame(t)] : []));
// What someone says to you, as one large speech bubble across the top.
const band = (label, said) => el("section", { className: "band" }, p("label", label), said);

function promptNodes(item, card) {
  if (item.type === "situation")
    return [band("A colleague says", jaText("p", "said", card.said)), group(p("label", "Answer out loud with these facts"), facts(card.facts))];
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
  const item = round[index];
  const card = describe(item);
  show("ask", place(), promptNodes(item, card), [button("Show answer", () => reveal(false), "main")]);
  startClock(card.seconds, () => reveal(true));
}

function reveal(late) {
  if (step !== "ask") return;
  answered = { late };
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
      p("label", answered.late ? "Time is up. One good answer" : "One good answer"),
      answer(card.answer, card.tools),
      ...(answered.late ? [p("note", "The clock timed your tap, not your speech. Rate what you said.")] : []),
      ...(item.type === "situation" ? [p("note", `Patterns: ${card.tools.map((t) => t.intent).join(" + ")}`)] : [])),
  ], [
    p("question", "How did your sentence come out?"),
    ...Object.entries(GRADES).map(([g, [label, hint]]) => button([mark(g, 5), label, el("small", {}, hint)], () => grade(g), "rate")),
  ]);
}

function grade(g) {
  if (step !== "reveal") return;
  const from = document.querySelector(`.rate .${g}`).getBoundingClientRect();
  state = record(state, round[index], g, Date.now());
  save(STORE, JSON.stringify(state));
  answered = null;
  results.push(g);
  index += 1;
  next();
  glide($("strip").children[index - 1], from, 200);
}

function finish() {
  const count = (g) => results.filter((r) => r === g).length;
  const weak = count("slow") + count("missed");
  show("end", "", [
    group(p("big", `${count("instant")} of ${round.length}`), el("h1", {}, "said without a pause")),
    el("ol", { className: "results" }, ...round.map((item, i) => el("li", {},
      mark(results[i], 5),
      el("span", {}, item.type === "situation" ? "Situation" : describe(item).tools[0].intent),
      el("small", {}, GRADES[results[i]][0])))),
    p("note", weak
      ? `${count("slow")} slow, ${count("missed")} missed. The next round starts with your weak patterns, on new facts.`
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

// --- Opinion: plan it, say it, fix one thing, say it again shorter.
function newTalk() {
  const queue = nextTopics(state);
  talk = { queue, topic: queue[0], notes: {}, pass: 0, fix: null, view: plan };
  plan();
}
const question = () => band("Answer this", talk.topic.id === "own" ? el("p", { className: "said", lang: "ja" }, talk.topic.question || "…") : jaText("p", "said", talk.topic.question));

function plan() {
  talk.view = plan;
  const own = talk.topic.id === "own";
  const field = (id, label, value, oninput, starter) =>
    el("label", { className: "field" }, el("span", {}, label, ...(starter ? [" ", jaText("span", "starter", starter)] : [])),
      el("input", { id, value, lang: "ja", autocomplete: "off", oninput: (e) => oninput(e.target.value) }));
  const other = () => {
    talk.queue.push(talk.queue.shift());
    talk.topic = talk.queue[0];
    talk.notes = {};
    plan();
  };
  show("plan", "", [
    own ? band("Answer this", field("own-question", "Your question", talk.topic.question, (v) => { talk.topic.question = v; })) : question(),
    el("div", { className: "group plan" },
      button(own ? "Use a ready question" : "Use my own question", () => {
        talk.topic = own ? talk.queue[0] : { id: "own", question: "" };
        plan();
      }, "link"),
      p("label", "Plan it in a few words, not full sentences"),
      el("div", { className: "sheet" }, ...PLAN.map(({ id, label, starter }) => field(`plan-${id}`, label, talk.notes[id] ?? "", (v) => { talk.notes[id] = v; }, starter))),
      button(key ? "AI feedback is on" : "Turn on AI feedback", openAi, "link")),
  ], [
    ...(own ? [] : [button("Other question", other, "other")]),
    button(timed ? "Speak, 60 seconds" : "Speak", speak, "main"),
  ]);
}

// Help fades: the plan is there for the first two tries, not for the last.
function speak() {
  talk.view = speak;
  const seconds = PASSES[talk.pass];
  const phrase = (talk.pass < 2 && talk.better) || talk.fix?.phrase;
  const notes = PLAN.filter(({ id }) => talk.notes[id]?.trim());
  show("speak", timed ? `${seconds} seconds` : `${talk.pass + 1}/${PASSES.length}`, [
    question(),
    ...(talk.fix ? [el("div", { className: "tip" }, p("", talk.fix.tip), ...(phrase ? [jaText("p", "phrase", phrase)] : []))] : []),
    ...(key ? [el("p", { id: "mic", className: "label", role: "status" }, "Starting the microphone…")] : []),
    talk.pass < 2
      ? el("dl", {}, ...notes.map(({ id, label }) => el("div", {}, el("dt", {}, label), el("dd", { lang: "ja" }, talk.notes[id]))))
      : p("label", "No notes this time."),
  ], [button("I'm done", said, "main")]);
  if (key) listen(() => startClock(seconds, said));
  else startClock(seconds, said);
}

// The clock waits for the microphone. Without one, the try goes on and you judge it yourself.
async function listen(ready) {
  const line = $("mic");
  const opened = await openMicrophone().catch(() => null);
  if (!line.isConnected || menu.open || guide.open || document.hidden) { opened?.cancel(); return; }
  mic = opened;
  line.textContent = opened ? "Recording for DeepSeek" : "No microphone. You can judge this try yourself.";
  line.classList.toggle("recording", Boolean(opened));
  ready();
}

function said() {
  if (step !== "speak") return;
  if (!mic) { check(); return; }
  const recording = mic.finish();
  mic = null;
  talk.heard = { recording };
  study(talk.heard);
}

// Transcript first, then one fix. An answer that arrives after you moved on is kept for when you return.
async function study(heard) {
  const update = () => { if (talk.heard === heard && step === "review") review(); };
  const { question } = talk.topic;
  heard.error = "";
  talk.view = review;
  review();
  try {
    if (!heard.text) heard.text = await transcribe(key, await heard.recording);
    update();
    heard.result = await feedback(key, question, heard.text);
  } catch (error) {
    heard.error = error.message;
    heard.speakAgain = error.speakAgain;
  }
  update();
}

function review() {
  const { text, result, error } = talk.heard;
  const last = talk.pass === PASSES.length - 1;
  const again = timed ? `Say it again, ${PASSES[talk.pass + 1]} seconds` : "Say it again";
  const transcript = text ? el("p", { className: "heard", lang: "ja" }, text) : "";
  const own = button(last ? "Last check" : "Choose the fix myself", check, result && !last ? "" : "main");
  show("review", `${talk.pass + 1}/${PASSES.length} said`, result ? [
    group(el("h1", {}, result.fix.id === "clear" ? "Your point was clear" : result.fix.tip), p("note", result.why)),
    ...(result.quote ? [group(p("label", "You said"), el("p", { className: "quote", lang: "ja" }, result.quote))] : []),
    ...(result.better ? [group(p("label", "Clearer"), answer(result.better, []))] : []),
    el("details", { className: "transcript" }, el("summary", {}, "All it heard. Check for mistakes"), transcript),
  ] : [
    el("h1", {}, error || (text ? "Finding one thing to fix…" : "Writing down what you said…")),
    ...(text ? [group(p("label", "It heard"), transcript)] : []),
  ], result ? [
    own,
    ...(last ? [] : [button(again, () => { Object.assign(talk, { fix: result.fix, better: result.better }); talk.pass += 1; speak(); }, "main")]),
  ] : [...(error ? [talk.heard.speakAgain ? button("Speak again", speak) : button("Try again", () => study(talk.heard))] : []), own]);
  if (result?.better) say(result.better);
}

const ai = $("ai");
function openAi() {
  $("ai-key").value = key;
  $("ai-status").textContent = "";
  $("ai-remove").hidden = !key;
  ai.showModal();
}
$("ai-form").onsubmit = async (event) => {
  event.preventDefault();
  const typed = $("ai-key").value.trim();
  if (!typed) { $("ai-status").textContent = "Paste your DeepSeek key first."; return; }
  $("ai-status").textContent = "Checking the key…";
  $("ai-save").disabled = true;
  try {
    await checkKey(typed);
    key = typed;
    save(`${STORE}/deepseek-key`, key);
    ai.close();
  } catch (error) {
    $("ai-status").textContent = `${error.message} Not saved.`;
  }
  $("ai-save").disabled = false;
};
$("ai-remove").onclick = () => {
  key = "";
  try { localStorage.removeItem(`${STORE}/deepseek-key`); } catch { /* storage is off */ }
  ai.close();
};
$("ai-close").onclick = () => ai.close();
ai.onclose = () => { $("ai-key").value = ""; if (step === "plan") plan(); };

function check() {
  talk.view = check;
  const last = talk.pass === PASSES.length - 1;
  if (last) {
    show("check", "Last check", [question(), el("h1", {}, "Would a colleague get your point from your first sentence?")],
      [["Yes", true], ["Not yet", false]].map(([label, clear]) => button(label, () => {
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
  const digit = { Digit1: "instant", Digit2: "slow", Digit3: "missed" }[event.code];
  if (digit) grade(digit);
  else if (event.code === "Space" && !event.target.closest?.("button, summary, input")) {
    const main = document.querySelector("#actions .main");
    if (main) { event.preventDefault(); main.click(); }
  }
});
// Time away from the app is not thinking time: the card starts again.
document.addEventListener("visibilitychange", () => {
  if (guide.open || menu.open || !["ask", "speak"].includes(step)) return;
  if (document.hidden) pause();
  else restart();
});

showSwitches();
if (Object.keys({ ...state.cards, ...state.opinions }).length) startRound();
else help();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
