// The screen. Every step fills the same four slots: top bar, prompt, work area, action bar.
import { GROUPS, TOOLS } from "./cards.js";
import { MAX_SECONDS, checkKey, feedback, isVoice, openMicrophone, transcribe } from "./ai.js";
import { FIXES, PASSES, PLAN, nextTopics, recordOpinion } from "./opinions.js";
import {
  buildRound, countKinds, dayCount, daysLeft, describe, factRows, lessonFor, markStructure, mergeStates, needsLesson, parseRound, parseState, readBackup, record, secondsFor, showFrame, toBackup, usedTools, weakTools, withFurigana, withRetry,
} from "./drill.js";

const STORE = "jp-logic-kata/v1";
const GRADES = { missed: ["Missed", "Stuck, or wrong"], slow: ["Slow", "Right, but you had to think"], instant: ["Got it", "Right, without a pause"] };
const RATINGS = Object.keys(GRADES); // in the order of the buttons and of the keys 1, 2, 3
const $ = (id) => document.getElementById(id);

const load = (name) => { try { return localStorage.getItem(name); } catch { return null; } };
let unsaved = false; // storage is off or full: the progress is for this visit only
const save = (name, value) => { try { localStorage.setItem(name, value); return true; } catch { return false; } };
const forget = (name) => { try { localStorage.removeItem(name); } catch { /* storage is off */ } };

let state = parseState(load(STORE));
let sound = load(`${STORE}/sound`) !== "off";
let furigana = load(`${STORE}/furigana`) === "on";
let timed = load(`${STORE}/timer`) !== "off";
let key = load(`${STORE}/deepseek-key`) ?? "";
let mic = null; // the recording in progress
let attempt = null; // the wait for a microphone
let { round, index, results } = parseRound(load(`${STORE}/round`)) ?? { round: null, index: 0, results: [] };
let step, timer, meter;
let answered = null; // the card on screen has been revealed: { late, hinted }
let goingBack = false; // the start screen is taking its own step back in the history
let hinted = false; // the pattern of this card was shown on request
let undoTo = null; // before the last rating: { state, answered, round }
let talk = null; // the opinion being practised
let listAt = 0; // where the Patterns list was left
const taught = new Set();

let asked = false;
function saveState() {
  unsaved = !save(STORE, JSON.stringify(state));
  if (!asked) navigator.storage?.persist?.().catch(() => {}); // so that the browser does not clear it to save space
  asked = true;
}
const roundOpen = () => Boolean(round) && index < round.length;
const saveRound = () => (roundOpen() ? save(`${STORE}/round`, JSON.stringify({ round, index, results })) : forget(`${STORE}/round`));

// --- Pieces of a screen
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const p = (className, ...children) => el("p", { className }, ...children);
const span = (className, ...children) => el("span", { className }, ...children);
const group = (...children) => el("div", { className: "group" }, ...children);
const part = (...children) => el("div", { className: "part" }, ...children); // under a divider
const svg = (box, body, className = "") => {
  const holder = el("div", { innerHTML: `<svg viewBox="${box}" aria-hidden="true">${body}</svg>` });
  if (className) holder.firstChild.setAttribute("class", className);
  return holder.firstChild;
};
const NEXT = '<path d="M9 6l6 6-6 6"/>';
const next = () => { const node = el("i", { className: "next" }, svg("0 0 24 24", NEXT)); return node; };
const tick = () => el("i", { className: "tick" }, svg("0 0 24 24", '<path d="M5 12l5 5L19 7"/>'));
const MIC = '<path d="M10 2.5a2.5 2.5 0 0 1 2.5 2.5v4.5a2.5 2.5 0 0 1-5 0V5A2.5 2.5 0 0 1 10 2.5z" fill="currentColor"/><path d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v3"/>';
const micIcon = (off = "") => svg("0 0 20 20", MIC + off, "mic");
// A line that breaks more the more you did: the only lines on a screen that mean something.
const MARKS = {
  missed: '<path d="M0 6h13v4H0zM13 1h4v14h-4z"/>',
  slow: '<path d="M0 6h13v4H0zM23 6h13v4H23z"/>',
  instant: '<path d="M0 6h36v4H0z"/>',
};
const mark = (grade) => svg("0 0 36 16", MARKS[grade] ?? "", "mark");
const kbd = (text) => { const node = el("kbd", {}, text); node.ariaHidden = "true"; return node; };
const button = (label, onclick, className = "", hotkey = "") =>
  el("button", { type: "button", onclick, className }, ...[label].flat(), ...(hotkey ? [kbd(hotkey)] : []));
const main = (label, onclick, off = false) => Object.assign(button(label, onclick, "main", off ? "" : "Space"), { disabled: off });
const row = (className, onclick, ...children) => button(children, onclick, `row ${className}`);

// Readings are always in the page; the furigana switch only shows or hides them.
// Each phrase is a box, so a line only breaks between phrases, also around readings.
const ruby = (text, tools) => {
  const out = [span("phrase")];
  for (const { mark: own, parts } of markStructure(text, tools)) {
    const add = (...nodes) => out.at(-1).append(own ? el("b", {}, ...nodes) : span("", ...nodes));
    for (const part of parts) {
      if (part.reading) add(el("ruby", {}, part.text, el("rt", {}, part.reading)));
      else part.text.replaceAll("\u2060", "").split("\u200b").forEach((piece, i) => {
        if (i) out.push(span("phrase"));
        if (piece) add(piece);
      });
    }
  }
  return out;
};
const ja = (tag, className, text, tools) => el(tag, { className, lang: "ja" }, ...ruby(withFurigana(text), tools));
const said = (text) => {
  const node = ja("p", "big", text);
  node.firstChild.prepend("「");
  node.lastChild.append("」");
  return node;
};
// English with some Japanese in it. The Japanese words stay whole.
const mixed = (className, text) => p(className, ...text.split(/([\u3000-\u30ff\u4e00-\u9fff…]+(?:-[a-z]+)?)/).filter(Boolean).map((s, i) => (/[\u3040-\u30ff\u4e00-\u9fff]/.test(s) ? el("span", { lang: "ja", className: "term" }, s) : s)));
const usage = (t) => el("div", { className: "group" }, mixed("", t.use), mixed("note", t.form));
// One line for each sentence.
const lines = (className, text, tools) =>
  el("div", { className: `lines ${className}`, lang: "ja" }, ...withFurigana(text).split(/(?<=。)\u200b?/).filter(Boolean).map((line) => el("span", {}, ...ruby(line, tools))));
const rows = (className, entries) => el("dl", { className: `rows ${className}` }, ...entries.map(([label, value]) => el("div", {}, el("dt", {}, label), value)));
const cardFacts = (card) => rows("facts", factRows(card.tools[0], card.facts).map(([label, text]) => [label, ja("dd", "", text)]));
const points = (texts) => el("ul", { className: "points", ariaLabel: "Your facts" }, ...texts.map((t) => el("li", { lang: "ja" }, span("", ...ruby(withFurigana(t))))));
const counts = (entries, word) => rows("counts", entries.map(([label, n, name = word(n)]) => [label, el("dd", {}, el("strong", {}, `${n}`), ` ${name}`)]));
const gradeCounts = (grades) => counts(["instant", "slow", "missed"].map((g) => [mark(g), grades.filter((x) => x === g).length, GRADES[g][0]]).filter(([, n]) => n));
const gradeTag = (grade) => [mark(grade), GRADES[grade][0]];
const hear = (text) => (window.speechSynthesis ? [button([svg("0 0 24 24", '<path d="M4 10v4h3l5 4V6l-5 4z"/><path d="M16 9a4 4 0 0 1 0 6"/>'), "Hear it"], () => say(text, true), "hear")] : []);

const steps = () => {
  const list = (className, entries) => el("dl", { className: `steps ${className}` }, ...entries.map(([name, text]) => el("div", {}, el("dt", {}, ...[name].flat()), el("dd", {}, text))));
  return [
    list("", [["See", "A pattern and a few facts"], ["Say", "A sentence aloud, before the time is up"], ["Compare", "Your sentence with a good one"], ["Rate", "How it came out"]]),
    list("ratings", RATINGS.map((g) => [gradeTag(g), GRADES[g][1]])),
  ];
};

// --- Sound and clock
const hush = () => window.speechSynthesis?.cancel();
function say(text, asked = false) {
  if (!(sound || asked) || !window.speechSynthesis) return;
  hush();
  speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(text), { lang: "ja-JP" }));
}
const calm = matchMedia("(prefers-reduced-motion: reduce)");
// The right end of the prompt's first line: the time left, a rating, or a state.
const setTag = (...children) => document.querySelector("#prompt .tag").replaceChildren(...children);
function showTime(left, seconds) {
  const pie = span("pie");
  pie.style.setProperty("--left", left / seconds);
  setTag(pie, `${left} s`);
}
function startClock(seconds, onEnd) {
  clearInterval(timer);
  if (!timed) return;
  const end = performance.now() + seconds * 1000;
  let shown;
  const update = () => {
    const left = Math.ceil((end - performance.now()) / 1000);
    if (left <= 0) onEnd();
    else if (left !== shown) showTime(shown = left, seconds);
  };
  timer = setInterval(update, 200);
  update();
}
// Leaving the screen, or opening something over it, throws the recording away.
function pause() {
  clearInterval(timer);
  clearInterval(meter);
  mic?.cancel();
  mic = attempt = null;
}

// New buttons appear where the last one was, so a double tap, or a tap just as
// the time runs out, must not rate a card.
const TAP_GUARD = 400; // ms
let shownAt = 0;
const settled = () => performance.now() - shownAt >= TAP_GUARD;
$("actions").addEventListener("click", (event) => { if (!settled()) event.stopPropagation(); }, true);

const promptOf = (title, body, ...tag) => [el("div", { className: "head" }, el("h1", {}, title), span("tag", ...tag)), body];

const LISTS = ["end", "tools", "tool"]; // the keyboard scrolls these
function show(name, { section, progress = "", prompt, work = [], actions }) {
  step = name;
  shownAt = performance.now();
  pause();
  hush();
  document.body.dataset.step = name;
  const home = name === "start";
  $("logo").hidden = !home;
  $("close").hidden = home;
  $("section").textContent = home ? "jp-logic-kata" : section;
  $("progress").textContent = progress;
  $("undo").hidden = !undoTo || !["ask", "teach", "end"].includes(name);
  $("prompt").replaceChildren(...prompt);
  $("main").replaceChildren(...work);
  $("actions").replaceChildren(...actions);
  $("main").scrollTop = $("prompt").scrollTop = 0;
  $("main").tabIndex = name === "tool" ? 0 : -1; // nothing in this list takes the focus, and it scrolls
  // The old controls are gone: keyboard and screen reader go on from the new text.
  (LISTS.includes(name) ? $("main") : $("prompt")).focus({ preventScroll: true });
  fitKeyboard();
  // Back on the phone goes to the start screen, like the close button, and does not leave the app.
  if (home && history.state?.inside && !goingBack) {
    goingBack = true; // it takes a moment, and a second one would leave the app
    history.back();
  } else if (!home && !history.state?.inside) history.pushState({ inside: true }, "");
}
addEventListener("popstate", () => {
  const own = goingBack;
  goingBack = false;
  if (step === "start") return;
  if (own) { history.pushState({ inside: true }, ""); return; } // already on the next screen
  for (const sheet of document.querySelectorAll("dialog[open]")) sheet.close();
  start();
});

// --- Start
const rated = () => Object.keys({ ...state.cards, ...state.opinions }).length > 0;
const plural = (n) => (n === 1 ? "card" : "cards");
const roundButton = () => main(roundOpen() ? `Continue, ${index + 1} of ${round.length}` : "Start round", goCards);

function start() {
  if (!roundOpen()) undoTo = null;
  if (!rated() && !roundOpen()) {
    show("start", { prompt: promptOf("First time here", p("lead", "Say clear Japanese without a pause")), work: steps(), actions: [roundButton()] });
    return;
  }
  const items = roundOpen() ? round.slice(index) : buildRound(state, Date.now());
  const today = dayCount(state, Date.now());
  const place = (name, note, go) => row("", go, span("", span("name", name), el("small", {}, note)), next());
  const gotIt = TOOLS.filter((t) => state.tools[t.id]?.grade === "instant").length;
  show("start", {
    progress: today ? `${today} ${plural(today)} today` : "",
    prompt: promptOf(roundOpen() ? `Your round, ${items.length} ${plural(items.length)} left` : `Next round, ${items.length} cards`, counts(countKinds(state, items), plural)),
    work: [el("nav", { className: "list places", ariaLabel: "Other sections" },
      place("Opinion", talk && talk.view !== done ? `Continue, ${talk.pass + 1} of ${PASSES.length}` : "One question, answered three times", () => (talk && talk.view !== done ? talk.view() : newTalk())),
      place("Patterns", `${gotIt} of ${TOOLS.length} rated Got it`, () => { listAt = 0; showTools(); })),
      ...(unsaved ? [p("note", "This browser does not keep your progress. Save it to a file in Settings before you leave.")] : [])],
    actions: [roundButton()],
  });
}

// --- Cards
function goCards() {
  if (!roundOpen()) {
    [round, index, results] = [buildRound(state, Date.now()), 0, []];
    undoTo = answered = null;
    hinted = false;
    saveRound();
  }
  if (answered) showAnswer();
  else nextCard();
}

function nextCard() {
  if (!roundOpen()) finish();
  else if (needsLesson(state, round[index]) && !taught.has(round[index].tool)) teach();
  else ask();
}

const cardScreen = (rest) => ({ section: "Cards", progress: `${index + 1} of ${round.length}`, ...rest });
const cardPrompt = (item, card, ...tag) =>
  (item.type === "situation" ? promptOf("A colleague asks", said(card.said), ...tag)
    : item.own ? promptOf(card.tools[0].intent, p("lead", "Say something true about your own work"), ...tag) : promptOf(card.tools[0].intent, cardFacts(card), ...tag));
const pattern = (t, size = "big") => ja("p", size, t.frame, [t]);

function teach() {
  const item = round[index];
  const [t] = describe(item).tools;
  const example = lessonFor(item);
  show("teach", cardScreen({
    prompt: promptOf(t.intent, cardFacts({ ...example, tools: [t] }), "New"),
    work: [group(pattern(t, "mid"), usage(t)), part(lines("big", example.answer, [t]), ...hear(example.answer), p("", "Say it out loud. Next, you build one from new facts."))],
    actions: [main("I said it", () => { taught.add(t.id); ask(); })],
  }));
  say(example.answer);
}

const hintFor = (item, card) => (item.type === "situation"
  ? part(...card.tools.map((t) => el("div", {}, pattern(t), p("note", t.intent))))
  : pattern(card.tools[0]));

function ask() {
  answered = null;
  const item = round[index];
  const card = describe(item);
  const shown = item.type === "tool" && showFrame(state, item.tool); // a new pattern stays in view
  show("ask", cardScreen({
    prompt: cardPrompt(item, card),
    work: [...(item.type === "situation" ? [points(card.facts)] : []), ...(shown || hinted ? [hintFor(item, card)] : [])],
    actions: [Object.assign(button("Hint", hint, "hint", "H"), { disabled: shown || hinted }), main(item.own ? "Show example" : "Show answer", () => reveal(false))],
  }));
  startClock(secondsFor(state, item), () => reveal(true));
}

// The pattern without the answer. The clock goes on.
function hint() {
  const node = document.querySelector("#actions .hint");
  if (step !== "ask" || node.disabled) return;
  hinted = true;
  node.disabled = true;
  const shown = hintFor(round[index], describe(round[index]));
  $("main").append(shown);
  $("prompt").focus({ preventScroll: true });
  shown.scrollIntoView({ block: "nearest" }); // on a small phone it can be below the facts
}

function reveal(late) {
  if (step !== "ask") return;
  answered = { late, hinted };
  showAnswer();
  if (!round[index].own) say(describe(round[index]).answer);
}

const rateButtons = (off = false) => RATINGS.map((g, i) =>
  Object.assign(button([mark(g), span("", GRADES[g][0], kbd(i + 1))], () => grade(g), "rate"), { disabled: off && g === "instant" }));

function showAnswer() {
  const item = round[index];
  const card = describe(item);
  const situation = item.type === "situation";
  const learning = !situation && state.tools[item.tool]?.grade !== "instant";
  const first = situation && !Object.keys(state.cards).some((id) => id.startsWith("s:"));
  const body = [
    ...(item.own ? [pattern(card.tools[0]), p("note", "One example. Yours is different.")] : []),
    lines(item.own ? "mid" : "big", card.answer, card.tools),
    ...(situation ? [p("note", card.tools.map((t) => t.intent).join(" + "))] : []),
    ...(first ? [p("", "Another pattern is fine if your point was clear.")] : []),
    ...hear(card.answer),
    ...(learning ? [mixed("note", card.tools[0].form)] : []),
    ...(answered.late ? [p("note", "The clock timed your tap, not your speech.")] : []),
  ];
  show("reveal", cardScreen({
    prompt: cardPrompt(item, card, answered.hinted ? "Hint used" : answered.late ? "Time up" : ""),
    work: situation ? [points(card.facts), part(...body)] : [group(...body)],
    actions: rateButtons(answered.hinted),
  }));
}

function grade(g) {
  if (!settled() || (g === "instant" && step === "reveal" && answered.hinted)) return;
  if (step === "rate") rateOpinion(g);
  if (step !== "reveal") return;
  undoTo = { state, answered, round };
  state = record(state, round[index], g, Date.now());
  if (g === "missed") round = withRetry(round, index);
  saveState();
  answered = null;
  hinted = false;
  results.push(g);
  index += 1;
  saveRound();
  nextCard();
}

// Back to the card just rated, to rate it again.
function undo() {
  if (!undoTo || !["ask", "teach", "end"].includes(step)) return;
  ({ state, answered, round } = undoTo);
  undoTo = null;
  hinted = answered.hinted;
  index -= 1;
  results.pop();
  saveState();
  saveRound();
  showAnswer();
}

function finish(at = 0) {
  show("end", {
    section: "Cards", progress: "Finished",
    prompt: promptOf(`You said ${round.length} cards`, gradeCounts(results)),
    work: [el("div", { className: "list" }, ...round.map((item, i) => {
      const card = describe(item);
      const situation = item.type === "situation";
      return row("graded", () => showResult(i, $("main").scrollTop), mark(results[i]),
        span("", situation ? ja("span", "name", card.said) : ja("span", "name", card.tools[0].frame), el("small", {}, `${situation ? "Situation" : card.tools[0].intent}${item.own ? ", your own work" : item.again ? ", second try" : ""}`)),
        named(results[i]));
    }))],
    actions: [main("Next round", goCards)],
  });
  $("main").scrollTop = at;
}
// The rating in words for a screen reader, and on a wide screen for everyone.
const named = (grade) => span("end", el("small", { className: "grade" }, GRADES[grade]?.[0] ?? "New"), next());

function showResult(i, at) {
  const item = round[i];
  const card = describe(item);
  const situation = item.type === "situation";
  const body = [lines("big", card.answer, card.tools), ...(situation ? [p("note", card.tools.map((t) => t.intent).join(" + "))] : []), ...hear(card.answer), ...(situation ? [] : [usage(card.tools[0])])];
  show("result", {
    section: "Cards", progress: `Card ${i + 1} of ${round.length}`,
    prompt: cardPrompt(item, card, ...gradeTag(results[i])),
    work: situation ? [points(card.facts), part(...body)] : [group(...body)],
    actions: [main("Back to results", () => finish(at))],
  });
}

// --- Patterns
function showTools() {
  const gradeOf = (t) => state.tools[t.id]?.grade;
  const unseen = TOOLS.filter((t) => !gradeOf(t)).length;
  const item = (t) => row("graded", () => { listAt = $("main").scrollTop; showTool(t); }, mark(gradeOf(t)), span("", ja("span", "name", t.frame), el("small", {}, t.intent)), named(gradeOf(t)));
  const section = (name, tools) => el("section", { className: "list" }, el("h2", {}, name), ...tools.map(item));
  const weak = weakTools(state);
  const summary = gradeCounts(TOOLS.map(gradeOf));
  if (unseen) summary.append(...counts([["", unseen, "New"]]).children);
  show("tools", {
    section: "Patterns",
    prompt: promptOf(`${TOOLS.length} patterns`, summary),
    work: [...(weak.length ? [section("Work on these first", weak)] : []), ...GROUPS.map(({ name, tools }) => section(name, tools.map((id) => TOOLS.find((t) => t.id === id))))],
    actions: [roundButton()],
  });
  $("main").scrollTop = listAt;
}

// When a pattern you know comes back.
const nextReview = (t) => {
  const r = state.tools[t.id];
  if (r?.grade !== "instant") return [];
  const days = daysLeft(r, Date.now());
  return [p("note", days < 1 ? "Next review: today" : days === 1 ? "Next review: tomorrow" : `Next review: in ${days} days`)];
};

function showTool(t) {
  const grade = state.tools[t.id]?.grade;
  show("tool", {
    section: "Patterns",
    prompt: promptOf(t.intent, pattern(t), ...(grade ? gradeTag(grade) : ["New"])),
    work: [group(usage(t), ...nextReview(t)), el("ul", { className: "sentences" }, ...t.cards.map((c) => ja("li", "", c.answer, [t])))],
    actions: [button("Back", showTools), roundButton()],
  });
}

// --- Opinion: plan it, say it, fix one thing, say it again shorter.
function newTalk() {
  const queue = nextTopics(state, Date.now());
  talk = { queue, topic: queue[0], own: { id: "own", question: "" }, notes: {}, view: plan };
  again();
}
function again() {
  Object.assign(talk, { pass: 0, fix: null, better: "", picked: null, fixes: [], heard: null });
  plan();
}
const isOwn = () => talk.topic.id === "own";
const talkScreen = (rest) => ({ section: "Opinion", progress: `${talk.pass + 1} of ${PASSES.length}`, ...rest });
const question = (...tag) => (isOwn() ? promptOf("My own question", ja("p", "big", talk.topic.question), ...tag) : promptOf("A colleague asks", said(talk.topic.question), ...tag));
const LIMITS = { frame: "ただ、代案は" }; // the "But" step, marked like the patterns
const speakLabel = (pass) => (timed ? `Speak, ${PASSES[pass]} seconds` : pass ? "Speak again" : "Speak");

function plan() {
  talk.view = plan;
  const notes = talk.notes[talk.topic.id] ??= {}; // each question keeps its own plan
  const speakButton = main(speakLabel(0), speak, isOwn() && !talk.topic.question.trim());
  const tag = key ? [micIcon(), "AI on"] : [];
  const own = () => el("textarea", {
    id: "own-question", lang: "ja", rows: 3, ariaLabel: "My own question", placeholder: "…べきだと思いますか？", value: talk.topic.question,
    oninput: (e) => { talk.topic.question = e.target.value.replace(/\s*\n\s*/g, ""); speakButton.disabled = !talk.topic.question.trim(); },
  });
  show("plan", talkScreen({
    prompt: isOwn() ? promptOf("My own question", own(), ...tag) : question(...tag),
    work: [el("div", { className: "list" }, ...PLAN.map(({ id, label, starter }) => el("label", { className: "field" }, el("span", {}, label),
      el("input", { id: `plan-${id}`, lang: "ja", autocomplete: "off", value: notes[id] ?? "", placeholder: starter, oninput: (e) => { notes[id] = e.target.value; } }))))],
    actions: [button("Change", openChange), speakButton],
  }));
}

function openChange() {
  const choose = (topic) => () => { talk.topic = topic; $("change").close(); plan(); if (isOwn()) $("own-question").focus(); };
  const choice = (topic, label) => Object.assign(row("", choose(topic), label, tick()), { ariaPressed: String(topic === talk.topic) });
  $("questions").replaceChildren(choice(talk.own, span("", "Write my own question")), ...talk.queue.map((t) => choice(t, ja("span", "", t.question))));
  $("change").showModal();
  document.querySelector("#change .sheet").scrollTop = 0;
}

const notesList = () => {
  const plans = talk.notes[talk.topic.id] ?? {};
  const written = PLAN.filter(({ id }) => plans[id]?.trim());
  return written.length ? [rows("notes", written.map(({ id, label }) => [label, el("dd", { lang: "ja" }, plans[id])]))] : [];
};

// Help fades: the plan is there for the first two tries, not for the last.
function speak() {
  talk.view = speak;
  const seconds = PASSES[talk.pass];
  const last = talk.pass === PASSES.length - 1;
  const { fix } = talk;
  const notes = last ? [] : notesList();
  const help = last || !fix ? [] : talk.better ? [lines("mid", talk.better, usedTools(talk.better))] : fix.phrase ? [ja("p", "mid", fix.phrase)] : [];
  show("speak", talkScreen({
    prompt: question(),
    work: [
      ...(fix ? [group(el("h2", {}, fix.tip), ...help, ...(last ? [p("note", "No notes this time.")] : []))] : []),
      ...(fix && notes.length ? [part(...notes)] : notes),
    ],
    actions: [main("Done", finishTry)],
  }));
  if (key) listen(seconds, last);
  else startClock(seconds, finishTry);
}

const QUIET_AFTER = 4; // seconds
// The clock waits for the microphone. Without one, the try goes on and you judge it yourself.
async function listen(seconds, last) {
  const own = attempt = {};
  const title = el("strong", {}, "Starting the microphone");
  const note = span("note", timed ? "The clock starts when it is ready" : "Speak when it is ready");
  const circle = span("round", micIcon('<path class="off" d="M3 3l14 14"/>'));
  const box = el("div", { className: "listening" }, circle, el("div", { role: "status" }, title, note));
  $("main").append(box);
  if (timed) showTime(seconds, seconds);
  const done = () => main("Done", finishTry);
  const alone = () => {
    attempt = null;
    box.dataset.mic = "none";
    title.textContent = "No microphone";
    note.textContent = `Keep speaking, then ${last ? "rate it yourself" : "pick your own fix"}`;
    $("actions").replaceChildren(done());
    startClock(seconds, finishTry);
  };
  // A permission question can stay open, so there is a way on without it.
  $("actions").replaceChildren(button("No AI", alone), main("Done", finishTry, true));

  const opened = await openMicrophone().catch(() => null);
  if (attempt !== own || document.hidden) { opened?.cancel(); return; }
  if (!opened) { alone(); return; }
  attempt = null;
  mic = opened;
  box.dataset.mic = "on";
  $("actions").replaceChildren(done());
  const start = performance.now();
  let voiceAt = 0; // the second you were last heard
  const write = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  const measure = () => {
    const now = (performance.now() - start) / 1000;
    const level = mic.level();
    if (isVoice(level ?? 0)) voiceAt = now;
    const quiet = level !== null && now - voiceAt >= QUIET_AFTER;
    box.dataset.mic = quiet ? "quiet" : "on";
    circle.style.setProperty("--level", calm.matches ? 0.5 : (level ?? 0).toFixed(2));
    write(title, quiet ? "Not hearing you" : voiceAt ? "Hearing you" : "Recording");
    write(note, quiet ? "Speak up, or move closer" : `Goes to DeepSeek when you finish${timed ? "" : ", or after two minutes"}`);
    if (now >= MAX_SECONDS) finishTry();
  };
  startClock(seconds, finishTry);
  meter = setInterval(measure, 100);
  measure();
}

function finishTry() {
  if (step !== "speak") return;
  talk.picked = null;
  if (!mic) { talk.heard = null; judge(); return; } // the advice was for an earlier try
  const recording = mic.finish();
  mic = null;
  study(talk.heard = { recording });
}
// Without AI: pick a fix, or after the last try rate it.
const judge = () => (talk.pass === PASSES.length - 1 ? rate() : pick());

function pick() {
  talk.view = pick;
  const go = main(speakLabel(talk.pass + 1), () => nextTry(talk.picked, ""), !talk.picked);
  const list = el("div", {}, ...FIXES.map((fix) => Object.assign(row("", () => {
    talk.picked = fix;
    [...list.children].forEach((node, i) => { node.ariaPressed = String(FIXES[i] === fix); });
    go.disabled = false;
  }, fix.label, tick()), { ariaPressed: String(fix === talk.picked) })));
  show("pick", talkScreen({ prompt: question(), work: [group(el("h2", {}, "What is the one thing to fix?"), list)], actions: [go] }));
}
function nextTry(fix, better) {
  Object.assign(talk, { fix, better, picked: null, pass: talk.pass + 1 });
  talk.fixes.push(fix);
  speak();
}

// Transcript first, then one fix. An answer that arrives after you moved on is kept for when you return.
async function study(heard) {
  const update = () => { if (talk.heard === heard && step === "review") review(); };
  const { question: asked } = talk.topic;
  heard.error = null;
  review();
  try {
    if (!heard.text) heard.text = await transcribe(key, await heard.recording);
    update();
    heard.result = await feedback(key, asked, heard.text);
  } catch (error) {
    heard.error = error;
  }
  update();
}

// After a try with AI: waiting, a problem, or one fix.
function review(aloud = true) {
  talk.view = review;
  const { text, result, error } = talk.heard;
  const last = talk.pass === PASSES.length - 1;
  if (result && last) { rate(); return; }
  const own = () => button(last ? "Rate it" : "My fix", judge);
  const ownMain = () => main(last ? "Rate it myself" : "Pick my own fix", judge);
  const repeat = (words) => button(words, speak, "link");
  const heardText = (words) => lines("mid", words, []);
  const [work, actions, ...tag] = result ? fixed() : error ? failed() : waiting();
  show("review", talkScreen({ prompt: question(...tag), work, actions }));
  if (aloud && result?.better) say(result.better);

  function waiting() {
    return [
      text
        ? [el("h2", { role: "status" }, "Finding one thing to fix"), part(p("note", "It heard this. Is it what you said?"), heardText(text), repeat("No, speak again"))]
        : [group(el("h2", { role: "status" }, "Writing down what you said"), p("", "While you wait: was your point in your first sentence?"))],
      last ? [ownMain()] : [own(), main(speakLabel(talk.pass + 1), null, true)],
      span("spin"), "Wait",
    ];
  }

  function failed() {
    const send = (label) => () => main(label, () => study(talk.heard));
    const small = button("Resend", () => study(talk.heard));
    const choices = {
      key: () => [own(), main("Check the key", openAi)],
      balance: () => [small, ownMain()],
      offline: () => [small, ownMain()],
      nothing: () => [own(), main("Speak again", speak)],
      broken: () => [own(), send("Ask again")()],
    };
    const kept = error.kind === "nothing" ? "" : " Your try is kept.";
    return [
      [el("div", { className: "group", role: "alert" }, el("h2", {}, error.hint ? error.message : "Something went wrong"), p("", `${error.hint ?? "Send this try again, or go on without AI."}${kept}`)),
        ...(error.kind === "balance" ? [el("a", { className: "link", href: "https://platform.deepseek.com/top_up", target: "_blank", rel: "noreferrer" }, "Open DeepSeek billing")] : [])],
      (choices[error.kind] ?? (() => [own(), send("Send again")()]))(),
    ];
  }

  function fixed() {
    const clear = result.fix.id === "clear";
    const whole = () => [p("note", "All it heard"), heardText(text), repeat("Heard wrong? Speak again")];
    const quote = group(...(result.quote && result.quote !== text
      ? [p("note", "You said"), heardText(result.quote), button("Show all it heard", () => { quote.replaceChildren(...whole()); quote.lastChild.focus(); }, "link")]
      : whole()));
    return [
      [quote, part(
        group(el("h2", {}, clear ? "Your point was clear" : result.fix.tip), p("", clear ? "Say the same message in fewer words." : result.why)),
        ...(result.better ? [lines("big", result.better, usedTools(result.better))] : []))],
      [own(), main(speakLabel(talk.pass + 1), () => nextTry(result.fix, result.better))],
    ];
  }
}

// The end of an opinion is the end of a card: compare, then rate.
function rate() {
  talk.view = rate;
  const { result } = talk.heard ?? {};
  const { example } = talk.topic;
  const advice = !result ? [] : result.fix.id === "clear" ? [p("", "Your point was clear.")]
    : [p("", `For next time: ${result.fix.tip[0].toLowerCase()}${result.fix.tip.slice(1)}`), lines("mid", result.better, usedTools(result.better))];
  show("rate", talkScreen({
    prompt: question(),
    work: [group(el("h2", {}, "Did your point come first?"), ...advice),
      ...(example ? [part(p("note", "One good answer. Yours can disagree."), lines("big", example, [...usedTools(example), LIMITS]), ...hear(example))] : [])],
    actions: rateButtons(),
  }));
}

function rateOpinion(g) {
  undoTo = null; // an undo would drop this rating
  state = recordOpinion(state, talk.topic.id, g, Date.now());
  saveState();
  talk.grade = g;
  done();
}

function done() {
  talk.view = done;
  show("done", {
    section: "Opinion", progress: "Finished",
    prompt: question(...gradeTag(talk.grade)),
    work: [group(el("h2", {}, "What you fixed"), el("dl", { className: "steps short" }, ...talk.fixes.map((fix, i) => el("div", {}, el("dt", {}, `Try ${i + 2}`), el("dd", {}, fix.tip)))))],
    actions: [button("Again", () => { again(); speak(); }), main("New question", newTalk)],
  });
}

// --- Sheets lie over the current screen, so closing them returns exactly there.
const [menu, guide, ai, change] = ["menu", "guide", "ai", "change"].map($);
const sheetOpen = () => [menu, guide, ai, change].some((d) => d.open);
// A clock that was stopped starts again from the full time.
const restart = () => { if (!sheetOpen()) ({ ask, speak })[step]?.(); };

function openMenu() {
  const running = timed && ["ask", "speak"].includes(step);
  $("menu-note").textContent = mic
    ? `The microphone is off and this recording is deleted. ${timed ? "The clock starts again when you close this." : "You start again when you close this."}`
    : running ? "The clock starts again when you close this." : "";
  $("file-status").textContent = "";
  $("menu-ai-state").textContent = key ? "On" : "Off";
  pause();
  hush();
  menu.showModal();
}
let loaded = false; // a progress file was read while the menu was open
menu.onclose = () => {
  if (loaded && roundOpen() && !index && step !== "reveal") { round = null; saveRound(); }
  if (loaded && ["start", "ask", "teach"].includes(step) && !roundOpen()) start();
  else if (loaded && ["tools", "tool"].includes(step)) showTools();
  else if (step === "start") start();
  else if (["plan", "pick"].includes(step)) talk.view(); // the timer or the AI may be on or off now
  else if (step === "review" && talk.heard.result) review(false);
  else restart();
  loaded = false;
};
$("menu-open").onclick = openMenu;
$("close").onclick = start;
$("undo").onclick = undo;
$("guide-cards").append(...steps());
for (const node of document.querySelectorAll("i.next:empty")) node.append(svg("0 0 24 24", NEXT));
$("help").onclick = () => { guide.showModal(); document.querySelector("#guide .sheet").scrollTop = 0; };

let fresh = false; // a key was just saved
let checking = null; // the key check in progress
function drawAi(on) {
  $("ai-lead").textContent = on ? "AI feedback is on. You can always pick your own fix." : "DeepSeek listens to each try and gives you one thing to fix.";
  $("ai-saved").hidden = $("ai-on").hidden = !on;
  $("ai-field").hidden = $("ai-get").hidden = $("ai-off").hidden = on;
  $("ai-key").value = "";
  $("ai-save").disabled = true;
  $("ai-status").replaceChildren();
}
function openAi() {
  drawAi(Boolean(key) && !(step === "review" && talk.heard.error?.kind === "key"));
  ai.showModal();
}
$("menu-ai").onclick = openAi;
$("ai-key").oninput = () => { $("ai-save").disabled = !$("ai-key").value.trim(); };
$("ai-form").onsubmit = async (event) => {
  event.preventDefault();
  const typed = $("ai-key").value.trim();
  if (!typed || $("ai-save").disabled) return;
  const status = (title, more = "") => $("ai-status").replaceChildren(p("", title), p("note", more));
  status("Checking the key…");
  $("ai-save").disabled = true;
  const own = checking = {};
  try {
    await checkKey(typed);
    if (checking !== own) return; // closed while checking: nothing is saved
    key = typed;
    save(`${STORE}/deepseek-key`, key);
    fresh = true;
    drawAi(true);
    $("ai-done").focus();
  } catch (error) {
    if (checking !== own) return;
    if (error.kind === "key") status("DeepSeek refused this key. It is not saved.", "Copy the whole key and paste it again.");
    else status(`${error.message}. The key is not saved.`, "Try again in a moment.");
    $("ai-save").disabled = false;
  }
};
$("ai-remove").onclick = () => { key = ""; forget(`${STORE}/deepseek-key`); ai.close(); };
$("ai-close").onclick = () => ai.close();
$("ai-done").onclick = () => { ai.close(); if (menu.open) menu.close(); };
// A new key sends the try that the old one could not.
ai.onclose = () => {
  checking = null;
  $("ai-key").value = "";
  $("menu-ai-state").textContent = key ? "On" : "Off";
  const resend = fresh && step === "review" && talk.heard.error?.kind === "key";
  fresh = false;
  if (resend) study(talk.heard);
};

// With the keyboard up there is little room, and the page must stay above it.
function fitKeyboard(event) {
  const view = window.visualViewport;
  const typing = Boolean(document.activeElement?.matches("#main input, #own-question")) && (view?.height ?? innerHeight) < 500;
  document.body.classList.toggle("typing", typing);
  document.body.style.setProperty("--screen", typing ? `${view?.height ?? innerHeight}px` : "100dvh");
  document.body.style.setProperty("--shift", typing ? `${view?.offsetTop ?? 0}px` : "0px");
  if (typing && event?.type !== "scroll") document.activeElement.scrollIntoView({ block: "nearest" });
}
for (const change of ["resize", "scroll"]) window.visualViewport?.addEventListener(change, fitKeyboard);
// Not at once when the field loses the focus: the buttons would move away under the finger that taps them.
for (const change of ["focusin", "focusout"]) document.body.addEventListener(change, (event) => {
  if (change === "focusin" && event.target.matches("#main input, #own-question")) fitKeyboard(event);
  else setTimeout(fitKeyboard, 250);
});

// --- Settings
const showSwitches = () => {
  $("sound").ariaPressed = String(sound);
  $("timer").ariaPressed = String(timed);
  $("furigana").ariaPressed = String(furigana);
  document.documentElement.classList.toggle("furigana", furigana);
};
$("furigana").onclick = () => { furigana = !furigana; save(`${STORE}/furigana`, furigana ? "on" : "off"); showSwitches(); };
$("timer").onclick = () => { timed = !timed; save(`${STORE}/timer`, timed ? "on" : "off"); if (!timed && ["ask", "speak"].includes(step)) setTag(); showSwitches(); };
$("sound").onclick = () => { sound = !sound; save(`${STORE}/sound`, sound ? "on" : "off"); if (!sound) hush(); showSwitches(); };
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
  if (!file) return;
  const saved = readBackup(await file.text().catch(() => ""));
  if (!saved) { $("file-status").textContent = "This is not a progress file. Nothing changed."; return; }
  state = mergeStates(state, saved);
  saveState();
  undoTo = null;
  $("undo").hidden = true;
  loaded = true;
  $("file-status").textContent = `Added. ${Object.keys(state.tools).length} of ${TOOLS.length} patterns practiced.`;
};

addEventListener("keydown", (event) => {
  if (event.repeat && event.code === "Space" && !event.target.closest?.("input, textarea, button, a")) event.preventDefault(); // held down: no scrolling
  if (sheetOpen() || event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.target.matches?.("input, textarea")) return;
  const digit = /^(?:Digit|Numpad)([123])$/.exec(event.code)?.[1];
  if (digit) grade(RATINGS[digit - 1]);
  else if (event.code === "KeyH" && step === "ask") hint();
  else if (event.code === "KeyU") undo();
  else if (event.code === "Space" && !event.target.closest?.("button, a")) {
    event.preventDefault();
    document.querySelector("#actions .main")?.click();
  }
});
// Time away from the app is not thinking time: the card starts again.
document.addEventListener("visibilitychange", () => {
  if (sheetOpen() || !["ask", "speak"].includes(step)) return;
  if (document.hidden) pause();
  else restart();
});
// Another tab saved: go on from its progress, so that this one does not write over it.
addEventListener("storage", (event) => {
  if (event.key === STORE) { state = parseState(event.newValue); undoTo = null; $("undo").hidden = true; }
  if (event.key === `${STORE}/round` && step === "start") {
    ({ round, index, results } = parseRound(event.newValue) ?? { round: null, index: 0, results: [] });
    answered = null;
    hinted = false;
  }
  if (step === "start" && !sheetOpen()) start();
});

showSwitches();
start();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
