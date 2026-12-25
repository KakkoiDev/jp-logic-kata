import test from "node:test";
import assert from "node:assert/strict";
import { GROUPS, TOOLS, SITUATIONS } from "../cards.js";

const byId = new Map(TOOLS.map((t) => [t.id, t]));

test("27 structures and 12 signposts, 10 cards each", () => {
  assert.equal(TOOLS.filter((t) => t.kind === "structure").length, 27);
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

test("66 situations", () => assert.equal(SITUATIONS.length, 66));

test("a concrete example always follows the claim it supports", () => {
  for (const { answer } of [...TOOLS.flatMap((t) => t.cards), ...SITUATIONS]) assert.doesNotMatch(answer, /^具体例を挙げると/, answer);
});

test("every pattern is in exactly one group", () => {
  assert.deepEqual(GROUPS.flatMap((g) => g.tools).sort(), TOOLS.map((t) => t.id).sort());
});
