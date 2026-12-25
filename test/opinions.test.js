import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { TOPICS, FIXES, PASSES, nextTopics, recordOpinion } from "../opinions.js";
import { emptyState, parseState, record, buildRound } from "../drill.js";

test("the same opinion is said in 60, 45, then 30 seconds", () => assert.deepEqual(PASSES, [60, 45, 30]));

test("each question has an example that gives a reason and ends on a next step", () => {
  assert.equal(new Set(TOPICS.map((t) => t.id)).size, TOPICS.length);
  for (const t of TOPICS) {
    assert.match(t.question, /？$/, t.id);
    assert.match(t.example, /理由は、.+からです。/, t.id);
    assert.match(t.example, /。(まず|今日中に)、[^。]+ませんか？$/, t.id);
    for (const s of t.example.match(/[^。？]+[。？]/g)) assert.ok(s.length <= 35, `${t.id}: ${s}`);
  }
});

test("every fix says what to do", () => { for (const f of FIXES) assert.ok(f.label && f.tip, f.id); });

test("questions not yet answered come first, then the one answered longest ago", () => {
  const [a, b] = TOPICS;
  let state = recordOpinion(emptyState(), a.id, "instant", 1);
  state = recordOpinion(state, b.id, "missed", 2);
  const order = nextTopics(state, 0).map((t) => t.id);
  assert.equal(order[0], TOPICS[2].id);
  assert.deepEqual(order.slice(-2), [a.id, b.id]);
});

test("rating a card keeps opinion results, and older saves still load", () => {
  const old = JSON.stringify({ tools: {}, cards: {}, days: {} });
  const state = recordOpinion(parseState(old), TOPICS[0].id, "instant", 1);
  const after = record(state, buildRound(state)[0], "instant", 2);
  assert.deepEqual(after.opinions, { [TOPICS[0].id]: { grade: "instant", clear: true, at: 1 } });
});

test("every file the app loads is stored for offline use", () => {
  const sw = readFileSync("sw.js", "utf8");
  const manifest = JSON.parse(readFileSync("manifest.webmanifest", "utf8"));
  const files = [...readdirSync(".").filter((f) => /\.(js|css|html|webmanifest|svg|png)$/.test(f) && f !== "sw.js"), ...manifest.icons.map((i) => i.src)];
  for (const f of files) assert.ok(sw.includes(`"${f}"`), f);
  for (const size of ["192x192", "512x512"]) assert.ok(manifest.icons.some((i) => i.sizes === size && i.type === "image/png"), size);
});

test("a question that went badly comes back first after some days", () => {
  const day = 86400000;
  const state = recordOpinion(emptyState(), TOPICS[3].id, "slow", 0);
  assert.notEqual(nextTopics(state, day)[0].id, TOPICS[3].id);
  assert.equal(nextTopics(state, 4 * day)[0].id, TOPICS[3].id);
  assert.equal(nextTopics(recordOpinion(state, TOPICS[3].id, "instant", 1), 9 * day).at(-1).id, TOPICS[3].id);
});
