// Which cards come up, and what an answer changes. No DOM, no storage.
import { TOOLS, SITUATIONS } from "./cards.js";
import { FURIGANA } from "./furigana.js";

export const ROUND_SIZE = 10;
const MAX_NEW = 4;
const MAX_WEAK = 6;
const MAX_SITUATIONS = 3;
const DAY = 86400000;
// Days until a pattern comes back, longer each time you still know it.
const WAIT = [0, 1, 3, 7, 16, 35, 90];
// A day starts at 4 in the morning, so what you say tonight can come back tomorrow morning.
const dayStart = (time) => new Date(time - DAY / 6).setHours(4, 0, 0, 0);

const byId = new Map(TOOLS.map((t) => [t.id, t]));
const RANK = { missed: 0, slow: 1, undefined: 2, instant: 3 };

// New tools arrive two structures, then one signpost.
const structures = TOOLS.filter((t) => t.kind === "structure");
const signposts = TOOLS.filter((t) => t.kind === "signpost");
const INTRO = [];
for (let s = 0, p = 0; s < structures.length || p < signposts.length; s += 2, p += 1)
  INTRO.push(...structures.slice(s, s + 2), ...signposts.slice(p, p + 1));

// tools: id -> { grade, at, said, mastered, level, due }   cards: id -> { grade, at }
export const emptyState = () => ({ tools: {}, cards: {}, days: {} });

export function parseState(text) {
  try {
    const s = JSON.parse(text);
    const ok = s && ["tools", "cards", "days"].every((k) => s[k] && typeof s[k] === "object");
    return ok ? clean(s) : emptyState();
  } catch {
    return emptyState();
  }
}

// A file of the progress, to keep or to move to another device.
export const toBackup = (state, now) => JSON.stringify({ app: "jp-logic-kata", saved: new Date(now).toISOString(), state }, null, 1);

const only = (records, ok) => Object.fromEntries(Object.entries(records ?? {}).filter(([id, r]) => ok(r, id)));
const numberOrNone = (n) => n === undefined || Number.isFinite(n);
const rated = (r) => ["missed", "slow", "instant"].includes(r?.grade) && Number.isFinite(r.at) && numberOrNone(r.level) && numberOrNone(r.due);
// Progress without damaged records: one bad record must not stop the app or cost the others.
const clean = ({ tools, cards, days, opinions, ...rest }) => ({
  ...rest,
  tools: only(tools, (r, id) => byId.has(id) && rated(r)),
  cards: only(cards, rated),
  days: only(days, (n) => Number.isInteger(n) && n > 0),
  ...(opinions && { opinions: only(opinions, (r) => Number.isFinite(r?.at)) }),
});

// The progress in such a file, without anything unusable, or null if it is not one.
export function readBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  if (data?.app !== "jp-logic-kata" || !data.state || typeof data.state !== "object") return null;
  const { tools, cards, days, opinions } = data.state;
  return clean({ tools, cards, days, opinions: opinions ?? {} });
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

// How many times a pattern was still known when it came back. Older saves have no level.
export const levelOf = (r) => (r?.grade !== "instant" ? 0 : r.level >= 1 ? Math.min(Math.floor(r.level), WAIT.length - 1) : 1);
export const dueAt = (r) => (r.grade !== "instant" ? r.at : Number.isFinite(r.due) ? r.due : r.at + WAIT[1] * DAY);
const isDue = (r, now) => dayStart(dueAt(r)) <= now;
export const daysLeft = (r, now) => Math.max(0, Math.round((dayStart(dueAt(r)) - dayStart(now)) / DAY));

export function record(state, item, given, now) {
  // A second try right after the answer does not show that you know it.
  const grade = item.again && given === "instant" ? "slow" : given;
  const next = {
    ...state,
    tools: { ...state.tools },
    cards: { ...state.cards, [item.card]: { grade, at: now } },
    days: { ...state.days, [dayKey(now)]: dayCount(state, now) + 1 },
  };
  if (item.type === "tool") {
    const before = state.tools[item.tool];
    const known = levelOf(before);
    // Only a review that was due moves a pattern up: practice on the same day does not.
    const up = grade === "instant" && (!known || isDue(before, now));
    // A slow answer costs two steps, a miss all of them. They count again after the next "Got it".
    const kept = known || (before?.level ?? 0);
    const level = grade === "missed" ? 0 : grade === "slow" ? Math.max(0, kept - 2) : !known ? Math.max(1, kept) : up ? Math.min(known + 1, WAIT.length - 1) : known;
    next.tools[item.tool] = {
      grade,
      at: now,
      level,
      due: grade !== "instant" ? now : up ? now + WAIT[level] * DAY : dueAt(before),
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

// The same pattern twice in a row needs no thinking.
const apart = (round) => round.every((item, i) => !i || item.type !== "tool" || item.tool !== round[i - 1].tool);

// Weak patterns first, then reviews that are due, then new ones: fewer while many are weak.
export function buildRound(state, now) {
  const situations = openSituations(state)
    .filter((s) => state.cards[s.id]?.grade !== "instant" || state.cards[s.id].at + 3 * DAY <= now)
    .sort(byNeed(state.cards))
    .slice(0, MAX_SITUATIONS)
    .map((s) => ({ type: "situation", card: s.id }));
  const size = ROUND_SIZE - situations.length;

  const weak = weakTools(state);
  const known = TOOLS.filter((t) => state.tools[t.id]?.grade === "instant").sort((a, b) => dueAt(state.tools[a.id]) - dueAt(state.tools[b.id]));
  const due = known.filter((t) => isDue(state.tools[t.id], now));
  const fresh = INTRO.filter((t) => !state.tools[t.id]).slice(0, Math.min(MAX_NEW, Math.max(1, MAX_WEAK - weak.length)));
  // A new pattern comes twice in its first round, if there is room.
  const rest = known.filter((t) => !due.includes(t));
  const between = rest.slice(0, 2);
  const pool = [...weak, ...due, ...fresh, ...between, ...(fresh.length + between.length > 1 ? fresh : []), ...rest.slice(2)];

  // Go round the pool, each time with the card of that tool seen longest ago.
  const queues = new Map(
    pool.map((t) => [t.id, [...t.cards].sort((a, b) => (state.cards[a.id]?.at ?? 0) - (state.cards[b.id]?.at ?? 0))]),
  );
  const round = [];
  for (let i = 0; round.length < size; i++) {
    const t = pool[i % pool.length];
    round.push({ type: "tool", tool: t.id, card: queues.get(t.id).shift().id });
  }
  situations.forEach((s, i) => round.splice(3 + i * 3, 0, s));
  // The last card has no facts: a pattern you know well, about your own work.
  for (let i = round.length - 1; i >= 0; i--) {
    if (round[i].type !== "tool" || levelOf(state.tools[round[i].tool]) < 2) continue;
    const moved = [...round.slice(0, i), ...round.slice(i + 1), { ...round[i], own: true }];
    if (apart(moved)) return moved;
  }
  return round;
}

// A missed card comes back once, a few cards later.
export function withRetry(round, index) {
  const item = round[index];
  if (item.again) return round;
  const at = (n) => { const i = Math.min(index + n, round.length); return [...round.slice(0, i), { ...item, again: true }, ...round.slice(i)]; };
  return [4, 5, 3, 6].map(at).find(apart) ?? at(4);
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
    return { ...s, tools: s.tools.map((id) => byId.get(id)) };
  }
  const t = byId.get(item.tool);
  return { ...t.cards.find((c) => c.id === item.card), tools: [t] };
}

// Time to think, less of it for a pattern you know, and time to say the answer.
const SOUNDS_PER_SECOND = 5;
export function secondsFor(state, item) {
  if (item.own) return 20;
  const said = bare(withFurigana(describe(item).answer)).replace(/\p{Script=Han}+【(.+?)】/gu, "$1").replace(/[、。？]/g, "");
  const think = item.type === "situation" ? 10 : levelOf(state.tools[item.tool]) >= 2 ? 3 : 5;
  return think + Math.ceil(said.length / SOUNDS_PER_SECOND);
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

// The tools used in free text, such as an opinion.
export const usedTools = (text) => TOOLS.filter((t) => t.marker.test(text) && frameWords(t).every((w) => forms(w).some((f) => text.includes(f))));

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
