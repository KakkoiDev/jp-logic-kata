import test from "node:test";
import assert from "node:assert/strict";
import { GROUPS, TOOLS, SITUATIONS } from "../cards.js";

const byId = new Map(TOOLS.map((t) => [t.id, t]));

test("31 structures and 12 signposts, 10 cards each", () => {
  assert.equal(TOOLS.filter((t) => t.kind === "structure").length, 31);
  assert.equal(TOOLS.filter((t) => t.kind === "signpost").length, 12);
  for (const t of TOOLS) assert.equal(t.cards.length, 10, t.id);
});

test("ids and answers are unique", () => {
  assert.equal(byId.size, TOOLS.length);
  const answers = [...TOOLS.flatMap((t) => t.cards.map((c) => c.answer)), ...SITUATIONS.map((s) => s.answer)];
  assert.equal(new Set(answers).size, answers.length);
});

test("every answer uses the structure it teaches", () => {
  for (const t of TOOLS) for (const c of t.cards) assert.match(c.answer, t.marker, `${t.id}: ${c.answer}`);
});

test("every situation answer uses both of its tools", () => {
  for (const s of SITUATIONS) {
    assert.equal(s.tools.length, 2, s.id);
    for (const id of s.tools) {
      assert.ok(byId.has(id), `${s.id}: unknown tool ${id}`);
      assert.match(s.answer, byId.get(id).marker, `${s.id} lacks ${id}`);
    }
  }
});

test("every tool is needed by at least one situation", () => {
  const used = new Set(SITUATIONS.flatMap((s) => s.tools));
  assert.deepEqual(TOOLS.map((t) => t.id).filter((id) => !used.has(id)), []);
});

test("a pattern card has a word for every fact, and at most three facts", () => {
  for (const t of TOOLS) for (const c of t.cards) {
    const spare = t.labels.length - c.facts.length;
    assert.ok(c.facts.length <= 3 && (spare === 0 || spare === 1), c.id);
    if (spare) assert.match(t.labels[0], /^(About|Which|Say)$/, c.id);
  }
});

test("facts are words, not signs", () => {
  for (const { facts, answer } of [...TOOLS.flatMap((t) => t.cards), ...SITUATIONS]) for (const f of facts) assert.doesNotMatch(f, /[✓✗→←＝＋<=|]|^$/, answer);
});

test("the facts of a situation never contain the words of its two patterns", () => {
  for (const s of SITUATIONS) {
    assert.ok(s.facts.length >= 2 && s.facts.length <= 4, s.id);
    for (const word of s.tools.flatMap((id) => byId.get(id).frame.split(/[XYZ…、。（）？]+/)).filter((w) => w.length > 1))
      assert.ok(!s.facts.some((f) => f.includes(word)), `${s.id}: ${word}`);
  }
});

test("74 situations", () => assert.equal(SITUATIONS.length, 74));

test("a concrete example always follows the claim it supports", () => {
  for (const { answer } of [...TOOLS.flatMap((t) => t.cards), ...SITUATIONS]) assert.doesNotMatch(answer, /^具体例を挙げると/, answer);
});

test("every pattern is in exactly one group", () => {
  assert.deepEqual(GROUPS.flatMap((g) => g.tools).sort(), TOOLS.map((t) => t.id).sort());
});

test("every tool says when to use it and how it joins the words before it", () => {
  for (const t of TOOLS) assert.ok(t.use.length > 15 && t.use.length < 80 && t.form.length > 15 && t.form.length < 110, t.id);
});
