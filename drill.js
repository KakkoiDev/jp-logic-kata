// Which cards come up, and what an answer changes. No DOM, no storage.
import { TOOLS, SITUATIONS } from "./cards.js";
import { FURIGANA } from "./furigana.js";

export const ROUND_SIZE = 10;
const MAX_NEW = 4;
const MAX_WEAK = 6;
const MAX_SITUATIONS = 3;

const byId = new Map(TOOLS.map((t) => [t.id, t]));
const RANK = { missed: 0, slow: 1, undefined: 2, instant: 3 };

// New tools arrive two structures, then one signpost.
const structures = TOOLS.filter((t) => t.kind === "structure");
const signposts = TOOLS.filter((t) => t.kind === "signpost");
const INTRO = [];
for (let s = 0, p = 0; s < structures.length || p < signposts.length; s += 2, p += 1)
  INTRO.push(...structures.slice(s, s + 2), ...signposts.slice(p, p + 1));

// tools: id -> { grade, at, said, mastered }   cards: id -> { grade, at }
export const emptyState = () => ({ tools: {}, cards: {}, days: {} });

export function parseState(text) {
  try {
    const s = JSON.parse(text);
    const ok = s && ["tools", "cards", "days"].every((k) => s[k] && typeof s[k] === "object");
    return ok ? s : emptyState();
  } catch {
    return emptyState();
  }
}

// A file of the progress, to keep or to move to another device.
export const toBackup = (state, now) => JSON.stringify({ app: "jp-logic-kata", saved: new Date(now).toISOString(), state }, null, 1);

const only = (records, ok) => Object.fromEntries(Object.entries(records ?? {}).filter(([id, r]) => ok(r, id)));
const rated = (r) => ["missed", "slow", "instant"].includes(r?.grade) && Number.isFinite(r.at);

// The progress in such a file, without anything unusable, or null if it is not one.
export function readBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  if (data?.app !== "jp-logic-kata" || !data.state || typeof data.state !== "object") return null;
  const { tools, cards, days, opinions } = data.state;
  return {
    tools: only(tools, (r, id) => byId.has(id) && rated(r)),
    cards: only(cards, rated),
    days: only(days, (n) => Number.isInteger(n) && n > 0),
    opinions: only(opinions, (r) => Number.isFinite(r?.at)),
  };
}

// The later rating wins, and nothing reached on either side is lost.
export function mergeStates(a, b) {
  const later = (x = {}, y = {}) => {
    const out = { ...x };
    for (const [id, r] of Object.entries(y)) if (!(out[id]?.at >= r.at)) out[id] = r;
    return out;
  };
  const tools = later(a.tools, b.tools);
  for (const id of Object.keys(tools))
    tools[id] = { ...tools[id], said: Boolean(a.tools[id]?.said || b.tools[id]?.said), mastered: Boolean(a.tools[id]?.mastered || b.tools[id]?.mastered) };
  const days = { ...a.days };
  for (const [day, n] of Object.entries(b.days)) days[day] = Math.max(days[day] ?? 0, n);
  return { ...a, tools, cards: later(a.cards, b.cards), days, opinions: later(a.opinions, b.opinions) };
}

const dayKey = (now) => {
  const d = new Date(now);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};
export const dayCount = (state, now) => state.days[dayKey(now)] ?? 0;

export const showFrame = (state, toolId) => !state.tools[toolId]?.said;

export function record(state, item, grade, now) {
  const next = {
    ...state,
    tools: { ...state.tools },
    cards: { ...state.cards, [item.card]: { grade, at: now } },
    days: { ...state.days, [dayKey(now)]: dayCount(state, now) + 1 },
  };
  if (item.type === "tool") {
    const before = state.tools[item.tool];
    next.tools[item.tool] = {
      grade,
      at: now,
      said: Boolean(before?.said) || grade !== "missed",
      mastered: Boolean(before?.mastered) || grade === "instant",
    };
  }
  // Which of the two patterns failed is not known, so both come back.
  if (item.type === "situation" && grade === "missed")
    for (const id of SITUATIONS.find((s) => s.id === item.card).tools)
      if (next.tools[id]?.grade === "instant") next.tools[id] = { ...next.tools[id], grade: "slow" };
  return next;
}

export const openSituations = (state) =>
  SITUATIONS.filter((s) => s.tools.every((id) => state.tools[id]?.mastered));

// Weakest first; among equals, the one seen longest ago.
const byNeed = (records) => (a, b) =>
  RANK[records[a.id]?.grade] - RANK[records[b.id]?.grade] || (records[a.id]?.at ?? 0) - (records[b.id]?.at ?? 0);

// What the next round starts with.
export const weakTools = (state) =>
  TOOLS.filter((t) => state.tools[t.id] && state.tools[t.id].grade !== "instant").sort(byNeed(state.tools)).slice(0, MAX_WEAK);

export function buildRound(state) {
  const situations = openSituations(state)
    .sort(byNeed(state.cards))
    .slice(0, MAX_SITUATIONS)
    .map((s) => ({ type: "situation", card: s.id }));

  const weak = weakTools(state);
  const known = TOOLS.filter((t) => state.tools[t.id]?.grade === "instant").sort(byNeed(state.tools));
  const fresh = INTRO.filter((t) => !state.tools[t.id]).slice(0, MAX_NEW);
  const pool = [...weak, ...fresh, ...known].slice(0, ROUND_SIZE - situations.length);

  // Go round the pool, each time with the card of that tool seen longest ago.
  const queues = new Map(
    pool.map((t) => [t.id, [...t.cards].sort((a, b) => (state.cards[a.id]?.at ?? 0) - (state.cards[b.id]?.at ?? 0))]),
  );
  const round = [];
  for (let i = 0; round.length < ROUND_SIZE - situations.length; i++) {
    const t = pool[i % pool.length];
    round.push({ type: "tool", tool: t.id, card: queues.get(t.id).shift().id });
  }
  situations.forEach((s, i) => round.splice(3 + i * 3, 0, s));
  return round;
}

// What kind of card this is for the learner now, for the counts on the start screen.
const kindOf = (state, item) => {
  if (item.type === "situation") return "Situations";
  const grade = state.tools[item.tool]?.grade;
  return !grade ? "New" : grade === "instant" ? "Review" : "Weak";
};
export const countKinds = (state, items) =>
  ["Weak", "New", "Review", "Situations"].map((kind) => [kind, items.filter((i) => kindOf(state, i) === kind).length]).filter(([, n]) => n);

// A round that was left, or null if it is over or no longer fits the cards.
export function parseRound(text) {
  try {
    const { round, index, results } = JSON.parse(text);
    const exists = (i) => (i.type === "situation" ? SITUATIONS.some((s) => s.id === i.card) : byId.get(i.tool)?.cards.some((c) => c.id === i.card));
    const ok = round.length && round.every(exists) && index >= 0 && index < round.length && results.length === index && results.every((g) => g in RANK);
    return ok ? { round, index, results } : null;
  } catch {
    return null;
  }
}

export function describe(item) {
  if (item.type === "situation") {
    const s = SITUATIONS.find((x) => x.id === item.card);
    return { ...s, seconds: 20, tools: s.tools.map((id) => byId.get(id)) };
  }
  const t = byId.get(item.tool);
  return { ...t.cards.find((c) => c.id === item.card), seconds: 10, tools: [t] };
}

// The facts of a pattern card with their labels. The labels end together with the facts.
export const factRows = (tool, facts) => facts.map((text, i) => [tool.labels[tool.labels.length - facts.length + i], text]);

export const needsLesson = (state, item) => item.type === "tool" && !state.tools[item.tool];

// The last card: a new tool's first questions are taken from the front.
export const lessonFor = (item) => byId.get(item.tool).cards.at(-1);

// The words of a frame that are not placeholders: Xではなく、Y -> ではなく
const frameWords = (t) => t.frame.split(/[XYZ…、。（）]+/).filter((w) => w.length > 1);
// ない is said ありません (or ません) in polite speech: 難しくありません, かかりません.
const POLITE = { ない: ["ない", "ありません", "ません"] };
const forms = (word) => POLITE[word] ?? [word];

// The structures used in free text, such as a sentence from the AI.
export const usedTools = (text) => TOOLS.filter((t) => t.kind === "structure" && t.marker.test(text) && frameWords(t).every((w) => forms(w).some((f) => text.includes(f))));

// "原因【げんいん】はDB" where there are readings, else the text itself.
export const withFurigana = (text) => FURIGANA[text] ?? text;

// Marks where a line may break (zero width space) and may not (word joiner).
const bare = (text) => text.replace(/[\u200b\u2060]/g, "");

// Cuts text into groups that are the structure's own words (mark) or not. A
// part with a reading is a kanji word, and is never cut.
export function markStructure(text, tools = []) {
  const parts = [...text.matchAll(/(\p{Script=Han}+)【(.+?)】|./gu)].map(([all, base, reading]) => (base ? { text: base, reading } : { text: all }));
  const words = tools.flatMap(frameWords).flatMap(forms).sort((a, b) => b.length - a.length);
  const marked = new Set();
  if (words.length)
    for (const m of bare(parts.map((p) => p.text).join("")).matchAll(new RegExp(words.join("|"), "g")))
      for (let i = 0; i < m[0].length; i++) marked.add(m.index + i);

  const groups = [];
  let at = 0;
  for (const part of parts) {
    const size = bare(part.text).length;
    const mark = size ? marked.has(at) : Boolean(groups.at(-1)?.mark);
    at += size;
    if (groups.at(-1)?.mark !== mark) groups.push({ mark, parts: [] });
    const last = groups.at(-1).parts.at(-1);
    if (last && !last.reading && !part.reading) last.text += part.text;
    else groups.at(-1).parts.push(part);
  }
  return groups;
}
