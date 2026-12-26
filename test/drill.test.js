import test from "node:test";
import assert from "node:assert/strict";
import { TOOLS, SITUATIONS } from "../cards.js";
import { emptyState, parseState, buildRound, countKinds, daysLeft, dueAt, factRows, levelOf, secondsFor, withRetry, parseRound, record, showFrame, openSituations, dayCount, needsLesson, lessonFor, markStructure, mergeStates, readBackup, toBackup, usedTools, weakTools, withFurigana } from "../drill.js";

const DAY = 86400000;
const T0 = new Date(2026, 11, 24, 12).getTime();
const play = (state, items, grade, now = T0) => items.reduce((s, item, i) => record(s, item, grade, now + i), state);
const master = (ids) => ids.reduce((s, id, i) => record(s, { type: "tool", tool: id, card: `${id}:0` }, "instant", T0 + i), emptyState());

test("a first round has 10 cards on 4 new tools", () => {
  const round = buildRound(emptyState(), T0);
  assert.equal(round.length, 10);
  assert.equal(new Set(round.map((i) => i.tool)).size, 4);
  assert.equal(new Set(round.map((i) => i.card)).size, 10);
});

test("the same tool never comes twice in a row", () => {
  let state = emptyState();
  for (let r = 0; r < 40; r++) {
    const round = buildRound(state, T0 + r * DAY / 3);
    assert.equal(round.length, 10);
    for (let i = 1; i < round.length; i++)
      if (round[i].type === "tool") assert.notEqual(round[i].tool, round[i - 1].tool);
    state = round.reduce((s, item, i) => record(s, item, ["instant", "slow", "missed"][(r + i) % 3], T0 + r * DAY / 3 + i), state);
  }
});

test("a missed tool comes back first, with different facts", () => {
  const first = buildRound(emptyState(), T0)[0];
  const next = buildRound(record(emptyState(), first, "missed", T0), T0)[0];
  assert.equal(next.tool, first.tool);
  assert.notEqual(next.card, first.card);
});

test("many misses still leave room for new tools", () => {
  const state = TOOLS.slice(0, 12).reduce((s, t, i) => record(s, { type: "tool", tool: t.id, card: `${t.id}:0` }, "missed", T0 + i), emptyState());
  assert.ok(buildRound(state, T0).some((i) => !state.tools[i.tool]));
});

test("a situation opens once both its tools were instant", () => {
  const s = SITUATIONS[0];
  assert.deepEqual(openSituations(emptyState()), []);
  assert.ok(!openSituations(master([s.tools[0]])).includes(s));
  assert.ok(openSituations(master(s.tools)).includes(s));
});

test("a later miss does not close an open situation", () => {
  const s = SITUATIONS[0];
  const state = record(master(s.tools), { type: "tool", tool: s.tools[0], card: "x" }, "missed", T0 + 9);
  assert.ok(openSituations(state).includes(s));
});

test("a round holds at most 3 situations, a missed one first", () => {
  let state = master(TOOLS.map((t) => t.id));
  const last = SITUATIONS.at(-1);
  state = record(state, { type: "situation", card: last.id }, "missed", T0 + 99);
  const found = buildRound(state, T0).filter((i) => i.type === "situation");
  assert.equal(found.length, 3);
  assert.equal(found[0].card, last.id);
});

test("every tool and situation is reached with steady instant answers", () => {
  let state = emptyState();
  for (let r = 0; r < 30; r++) state = play(state, buildRound(state, T0 + r * 100), "instant", T0 + r * 100);
  for (const t of TOOLS) assert.ok(state.tools[t.id], t.id);
  for (const s of SITUATIONS) assert.ok(state.cards[s.id], s.id);
});

test("the structure is shown until it has been said once", () => {
  const item = { type: "tool", tool: "not-but", card: "not-but:0" };
  assert.equal(showFrame(emptyState(), "not-but"), true);
  assert.equal(showFrame(record(emptyState(), item, "missed", T0), "not-but"), true);
  assert.equal(showFrame(record(emptyState(), item, "slow", T0), "not-but"), false);
});

test("the day count adds up and starts again the next day", () => {
  const state = play(emptyState(), buildRound(emptyState(), T0), "slow");
  assert.equal(dayCount(state, T0), 10);
  assert.equal(dayCount(state, T0 + 86400000), 0);
});

test("saved progress survives a round trip and damage starts afresh", () => {
  const state = play(emptyState(), buildRound(emptyState(), T0), "slow");
  assert.deepEqual(parseState(JSON.stringify(state)), state);
  for (const bad of [null, "", "{", "[]", "null", '{"tools":1}']) assert.deepEqual(parseState(bad), emptyState());
});

test("a tool never met is taught before it is timed", () => {
  const item = buildRound(emptyState(), T0)[0];
  assert.equal(needsLesson(emptyState(), item), true);
  assert.equal(needsLesson(record(emptyState(), item, "missed", T0), item), false);
  assert.equal(needsLesson(emptyState(), { type: "situation", card: SITUATIONS[0].id }), false);
});

test("the lesson's example is not one of the first round's questions", () => {
  const round = buildRound(emptyState(), T0);
  for (const item of round) assert.ok(!round.some((i) => i.card === lessonFor(item).id));
});

const plain = (groups) => groups.flatMap((g) => g.parts).map((p) => p.text).join("").replace(/[\u200b\u2060]/g, "");

test("the structure's own words are marked in the answer", () => {
  const notBut = TOOLS.find((t) => t.id === "not-but");
  assert.deepEqual(markStructure("DBではなく、Aです。", [notBut]), [
    { mark: false, parts: [{ text: "DB" }] },
    { mark: true, parts: [{ text: "ではなく" }] },
    { mark: false, parts: [{ text: "、Aです。" }] },
  ]);
});

test("a marked word keeps its reading", () => {
  const riyuu = TOOLS.find((t) => t.id === "riyuu");
  assert.deepEqual(markStructure("理由【りゆう】は、A。", [riyuu]), [
    { mark: true, parts: [{ text: "理由", reading: "りゆう" }, { text: "は" }] },
    { mark: false, parts: [{ text: "、A。" }] },
  ]);
});

test("furigana and marking never change the text, and every lesson shows its structure", () => {
  for (const t of TOOLS) {
    for (const c of t.cards) assert.equal(plain(markStructure(withFurigana(c.answer), [t])), c.answer);
    const example = lessonFor({ type: "tool", tool: t.id });
    assert.ok(markStructure(withFurigana(example.answer), [t]).some((g) => g.mark), t.id);
  }
});

test("missing a situation brings both its patterns back, but keeps it open", () => {
  const s = SITUATIONS[0];
  const item = { type: "situation", card: s.id };
  const state = record(master(s.tools), item, "missed", T0 + 9);
  assert.deepEqual(s.tools.map((id) => state.tools[id].grade), ["slow", "slow"]);
  assert.deepEqual(new Set(buildRound(state, T0).filter((i) => i.type === "tool").slice(0, 2).map((i) => i.tool)), new Set(s.tools));
  assert.ok(openSituations(state).includes(s));
  assert.deepEqual(record(master(s.tools), item, "slow", T0 + 9).tools, master(s.tools).tools);
});

test("a line break inside a pattern word does not stop it being marked", () => {
  const same = TOOLS.find((t) => t.id === "same");
  const groups = markStructure("新\u200bAと\u200b同【おな】じくらい\u200b速い", [same]);
  assert.equal(plain(groups.filter((g) => g.mark)), "と同じくらい");
  assert.equal(plain(groups), "新Aと同じくらい速い");
});

test("weak patterns are listed in the order the next round uses, without the known ones", () => {
  let state = master(["not-but", "better"]);
  state = record(state, { type: "tool", tool: "same", card: "same:0" }, "slow", T0 + 10);
  state = record(state, { type: "tool", tool: "not-as", card: "not-as:0" }, "missed", T0 + 11);
  assert.deepEqual(weakTools(state).map((t) => t.id), ["not-as", "same"]);
  assert.deepEqual(buildRound(state, T0).slice(0, 2).map((i) => i.tool), ["not-as", "same"]);
  assert.deepEqual(weakTools(emptyState()), []);
});

test("in free text, a pattern is marked only when all its words are there", () => {
  const ids = (text) => usedTools(text).map((t) => t.id);
  assert.deepEqual(ids("来週がいいと思います。理由は、テストがまだだからです。"), ["reason"]);
  assert.deepEqual(ids("来週がいいと思います。理由は、テストです。"), []);
  assert.deepEqual(ids("とても良い案だと思います。"), []);
  assert.deepEqual(ids("原因はDBではなく、キャッシュです。"), ["not-but"]);
});

test("not as ... as is marked in polite speech too", () => {
  const notAs = TOOLS.find((t) => t.id === "not-as");
  const marked = (text) => markStructure(text, [notAs]).filter((g) => g.mark).map((g) => plain([g]));
  assert.deepEqual(marked("今回は前回ほど難しくありません。"), ["ほど", "ありません"]);
  assert.deepEqual(marked("今回は前回ほどかかりません。"), ["ほど", "ません"]);
  assert.deepEqual(usedTools("今回は前回ほど難しくありません。").map((t) => t.id), ["not-as"]);
  assert.deepEqual(usedTools("先ほどのエラーは、まだ直っていません。"), []);
});

test("a progress file gives the same progress back, and loading it twice adds nothing", () => {
  const state = { ...play(emptyState(), buildRound(emptyState(), T0), "slow"), opinions: { daily: { clear: true, at: T0 } } };
  const saved = readBackup(toBackup(state, T0));
  assert.deepEqual(saved, state);
  assert.deepEqual(mergeStates(emptyState(), saved), state);
  assert.deepEqual(mergeStates(state, saved), state);
});

test("merging keeps the later rating and what was reached on either device", () => {
  const item = { type: "tool", tool: "reason", card: "reason:0" };
  const phone = record(emptyState(), item, "instant", T0);
  const laptop = record(emptyState(), item, "missed", T0 + 5);
  for (const merged of [mergeStates(phone, laptop), mergeStates(laptop, phone)])
    assert.deepEqual(merged.tools.reason, { grade: "missed", at: T0 + 5, level: 0, due: T0 + 5, said: true, mastered: true });
});

test("a file that is not a progress file is refused, and unusable parts are dropped", () => {
  for (const bad of ["", "{", "null", "[]", '{"tools":{}}', '{"app":"jp-logic-kata"}']) assert.equal(readBackup(bad), null);
  const odd = JSON.stringify({ app: "jp-logic-kata", state: { tools: { nope: { grade: "slow", at: 1 }, reason: { grade: "x", at: 1 }, concede: null }, cards: { "reason:0": { grade: "slow" } }, days: { "2026-1-1": "9" } } });
  assert.deepEqual(readBackup(odd), { tools: {}, cards: {}, days: {}, opinions: {} });
});

test("a round that was left is kept, unless it is over or its cards are gone", () => {
  const round = buildRound(emptyState(), T0);
  const kept = { round, index: 3, results: ["instant", "slow", "missed"] };
  assert.deepEqual(parseRound(JSON.stringify(kept)), kept);
  for (const bad of [null, "", "{}", JSON.stringify({ ...kept, index: 10, results: Array(10).fill("slow") }), JSON.stringify({ ...kept, index: 2 }), JSON.stringify({ ...kept, results: ["x", "slow", "slow"] }),
    JSON.stringify({ ...kept, round: [{ type: "tool", tool: "gone", card: "gone:0" }], index: 0, results: [] })]) assert.equal(parseRound(bad), null);
});

test("the start screen counts every card of a round once", () => {
  assert.deepEqual(countKinds(emptyState(), buildRound(emptyState(), T0)), [["New", 10]]);
  let state = master(TOOLS.slice(0, 41).map((t) => t.id));
  state = record(state, { type: "tool", tool: "reason", card: "reason:1" }, "slow", T0 + 99);
  const kinds = countKinds(state, buildRound(state, T0));
  assert.deepEqual(kinds.map(([k]) => k), ["Weak", "New", "Review", "Situations"]);
  assert.equal(kinds.reduce((sum, [, n]) => sum + n, 0), 10);
});

test("labels end together with the facts, so a card without a topic has no About", () => {
  const change = TOOLS.find((t) => t.id === "change");
  assert.deepEqual(factRows(change, change.cards[0].facts), [["Before", "手動"], ["Now", "自動"]]);
  assert.deepEqual(factRows(change, change.cards[1].facts).map(([l]) => l), ["About", "Before", "Now"]);
});

const reason = { type: "tool", tool: "reason", card: "reason:0" };

test("a pattern you still know waits longer each time, and practice on the same day changes nothing", () => {
  let now = T0;
  let state = record(emptyState(), reason, "instant", now);
  for (const days of [1, 3, 7, 16, 35, 90, 90]) {
    assert.equal(Math.round((dueAt(state.tools.reason) - now) / DAY), days);
    const again = record(state, { ...reason, card: "reason:1" }, "instant", now + 1000);
    assert.equal(dueAt(again.tools.reason), dueAt(state.tools.reason));
    now = dueAt(state.tools.reason);
    state = record(again, reason, "instant", now);
  }
});

test("a slow answer costs two steps, a miss all of them", () => {
  const at = (level) => ({ ...emptyState(), tools: { reason: { grade: "instant", at: T0, level, due: T0, mastered: true } } });
  const back = (level, grade) => levelOf(record(record(at(level), reason, grade, T0), reason, "instant", T0 + 9).tools.reason);
  assert.deepEqual([back(5, "slow"), back(1, "slow"), back(5, "missed")], [3, 1, 1]);
});

test("progress saved before there were review dates is due after a day", () => {
  const old = { ...emptyState(), tools: { reason: { grade: "instant", at: T0, said: true, mastered: true } } };
  assert.equal(levelOf(old.tools.reason), 1);
  assert.equal(dueAt(old.tools.reason), T0 + DAY);
  assert.equal(levelOf(record(old, reason, "instant", T0 + 2 * DAY).tools.reason), 2);
});

test("reviews that are due come before new patterns", () => {
  const state = master(TOOLS.slice(0, 12).map((t) => t.id));
  const later = buildRound(state, T0 + 2 * DAY).filter((i) => i.type === "tool");
  assert.ok(later.every((i) => state.tools[i.tool]));
  assert.ok(buildRound(state, T0).some((i) => i.type === "tool" && !state.tools[i.tool]));
});

test("few new patterns arrive while many are weak", () => {
  const state = TOOLS.slice(0, 5).reduce((s, t, i) => record(s, { type: "tool", tool: t.id, card: `${t.id}:0` }, "slow", T0 + i), emptyState());
  assert.equal(new Set(buildRound(state, T0).filter((i) => !state.tools[i.tool]).map((i) => i.tool)).size, 1);
});

test("a missed card comes back once, later in the round, and then is slow at best", () => {
  const round = buildRound(emptyState(), T0);
  const longer = withRetry(round, 2);
  const at = longer.findIndex((i) => i.again);
  assert.equal(longer.length, 11);
  assert.ok(at >= 5 && at <= 8);
  assert.equal(longer[at].card, round[2].card);
  assert.equal(withRetry(longer, at), longer);
  assert.equal(withRetry(round, 9).length, 11);
  assert.equal(record(emptyState(), longer[at], "instant", T0).tools[longer[at].tool].grade, "slow");
});

test("a round ends with your own sentence once a pattern is known for more than a day", () => {
  assert.ok(!buildRound(master(["reason", "concede"]), T0).some((i) => i.own));
  const state = master(TOOLS.map((t) => t.id));
  for (const r of Object.values(state.tools)) r.level = 2;
  const round = buildRound(state, T0);
  assert.equal(round.length, 10);
  assert.deepEqual(round.map((i) => Boolean(i.own)), [...Array(9).fill(false), true]);
});

test("the clock leaves time to say the answer, and less time to think when you know the pattern", () => {
  for (const t of TOOLS) for (const c of t.cards) {
    const s = secondsFor(emptyState(), { type: "tool", tool: t.id, card: c.id });
    assert.ok(s >= 7 && s <= 20, `${c.id}: ${s}`);
  }
  const known = { ...emptyState(), tools: { reason: { grade: "instant", at: T0, level: 2, due: T0 } } };
  assert.equal(secondsFor(emptyState(), reason) - secondsFor(known, reason), 2);
});

test("what you say in the evening, or after midnight, can come back the next morning", () => {
  const at = (day, hour) => new Date(2026, 11, day, hour).getTime();
  const others = Object.fromEntries(TOOLS.filter((t) => t.id !== "reason").map((t) => [t.id, { grade: "instant", at: at(24, 23), level: 3, due: at(30, 12) }]));
  const comes = (said, now) => {
    const state = record({ ...emptyState(), tools: others }, reason, "instant", said);
    assert.equal(daysLeft(state.tools.reason, said), 1);
    return daysLeft(state.tools.reason, now) === 0 && levelOf(record(state, reason, "instant", now).tools.reason) === 2 && buildRound(state, now)[0].tool === "reason";
  };
  assert.ok(comes(at(24, 23), at(25, 7)));
  assert.ok(comes(at(25, 1), at(25, 8)));
  assert.ok(!comes(at(24, 8), at(24, 23)));
  assert.ok(!comes(at(24, 23), at(25, 1)));
});

test("a damaged record is dropped and the rest of the progress stays", () => {
  const good = { grade: "slow", at: 5, level: 1, due: 9 };
  const state = parseState(JSON.stringify({ tools: { reason: null, concede: good, depends: { ...good, due: "x" }, nope: good }, cards: { "reason:0": null, "reason:1": good }, days: { "2026-1-1": "x", "2026-1-2": 3 } }));
  assert.deepEqual(state, { tools: { concede: good }, cards: { "reason:1": good }, days: { "2026-1-2": 3 } });
  assert.ok(buildRound(state, 1e12).length > 0);
});
