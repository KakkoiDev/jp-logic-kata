// Which cards come up, and what an answer changes. No DOM, no storage.
import { TOOLS, SITUATIONS } from "./cards.js";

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

const dayKey = (now) => {
  const d = new Date(now);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};
export const dayCount = (state, now) => state.days[dayKey(now)] ?? 0;

export const allowedGrades = (timedOut) => (timedOut ? ["slow", "missed"] : ["instant", "slow", "missed"]);

export const showFrame = (state, toolId) => !state.tools[toolId]?.said;

export function record(state, item, grade, now) {
  const next = {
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
  return next;
}

export const openSituations = (state) =>
  SITUATIONS.filter((s) => s.tools.every((id) => state.tools[id]?.mastered));

// Weakest first; among equals, the one seen longest ago.
const byNeed = (records) => (a, b) =>
  RANK[records[a.id]?.grade] - RANK[records[b.id]?.grade] || (records[a.id]?.at ?? 0) - (records[b.id]?.at ?? 0);

export function buildRound(state) {
  const situations = openSituations(state)
    .sort(byNeed(state.cards))
    .slice(0, MAX_SITUATIONS)
    .map((s) => ({ type: "situation", card: s.id }));

  const seen = TOOLS.filter((t) => state.tools[t.id]).sort(byNeed(state.tools));
  const weak = seen.filter((t) => state.tools[t.id].grade !== "instant").slice(0, MAX_WEAK);
  const known = seen.filter((t) => state.tools[t.id].grade === "instant");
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

export function describe(item) {
  if (item.type === "situation") {
    const s = SITUATIONS.find((x) => x.id === item.card);
    return { ...s, seconds: 20, tools: s.tools.map((id) => byId.get(id)) };
  }
  const t = byId.get(item.tool);
  return { ...t.cards.find((c) => c.id === item.card), seconds: 10, tools: [t] };
}

export const needsLesson = (state, item) => item.type === "tool" && !state.tools[item.tool];

// The last card: a new tool's first questions are taken from the front.
export const lessonFor = (item) => byId.get(item.tool).cards.at(-1);

// The words of a frame that are not placeholders: Xではなく、Y -> ではなく
const frameWords = (t) => t.frame.split(/[XYZ…、。（）]+/).filter((w) => w.length > 1);

export function markStructure(text, tools) {
  const words = tools.flatMap(frameWords).sort((a, b) => b.length - a.length);
  return text
    .split(new RegExp(`(${words.join("|")})`))
    .filter(Boolean)
    .map((part) => ({ text: part, mark: words.includes(part) }));
}
