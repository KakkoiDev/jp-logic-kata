import test from "node:test";
import assert from "node:assert/strict";
import { checkKey, encodeWav, feedback, parseFeedback, transcribe } from "../ai.js";

const heard = "えっと、テストがまだなので、来週がいいと思います。";
const reply = (o) => JSON.stringify({ fix: "late", why: "Your point came last.", quote: "来週がいいと思います。", better: "来週がいいと思います。理由は、テストがまだだからです。", ...o });
const server = (status, body) => {
  const calls = [];
  const send = async (url, options) => { calls.push({ url, ...options }); return new Response(JSON.stringify(body), { status }); };
  return { calls, send };
};
const chat = (content) => ({ choices: [{ message: { content } }] });

test("speech is sent as 16-bit mono WAV, at most 119 seconds", () => {
  const view = new DataView(encodeWav(new Float32Array([0, 1, -1, 2]), 16000));
  const text = (at) => String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(at + i)));
  assert.deepEqual([text(0), text(8), text(36)], ["RIFF", "WAVE", "data"]);
  assert.deepEqual([view.getUint16(20, true), view.getUint16(22, true), view.getUint32(24, true), view.getUint16(34, true)], [1, 1, 16000, 16]);
  assert.deepEqual([44, 46, 48, 50].map((at) => view.getInt16(at, true)), [0, 32767, -32767, 32767]);
  assert.equal(encodeWav(new Float32Array(16000 * 130), 16000).byteLength, 44 + 119 * 16000 * 2);
});

test("feedback names one known fix and gives a clearer sentence", () => {
  const f = parseFeedback(reply(), heard);
  assert.equal(f.fix.id, "late");
  assert.equal(f.quote, "来週がいいと思います。");
  assert.match(f.better, /^来週がいい/);
});

test("words the learner did not say are not quoted back", () => assert.equal(parseFeedback(reply({ quote: "反対です。" }), heard).quote, ""));
test("a clear answer needs no rewrite", () => assert.equal(parseFeedback(reply({ fix: "clear" }), heard).better, ""));
test("an unusable reply is an error, not feedback", () => {
  for (const bad of ["   ", "not json", "null", reply({ fix: "other" }), reply({ better: "" }), reply({ why: 3 })]) assert.throws(() => parseFeedback(bad, heard), /could not be read/);
});

test("the key goes only to DeepSeek, in the header", async () => {
  const a = server(200, { text: ` ${heard} ` });
  assert.equal(await transcribe("k1", new Blob(["x"]), a.send), heard);
  const b = server(200, chat(reply()));
  assert.equal((await feedback("k1", "質問？", heard, b.send)).fix.id, "late");
  for (const { url, headers, body } of [...a.calls, ...b.calls]) {
    assert.match(url, /^https:\/\/api\.deepseek\.com\//);
    assert.equal(headers.Authorization, "Bearer k1");
    assert.ok(!String(body).includes("k1"));
  }
  const sent = JSON.parse(b.calls[0].body);
  assert.equal(sent.model, "deepseek-flash");
  assert.ok(sent.messages[1].content.includes(heard) && sent.messages[1].content.includes("質問？"));
});

test("each failure says what to do", async () => {
  for (const [status, words] of [[401, /key/i], [402, /balance/i], [429, /busy/i], [503, /busy/i], [500, /500/]])
    await assert.rejects(transcribe("k", new Blob(["x"]), server(status, {}).send), words);
  await assert.rejects(transcribe("k", new Blob(["x"]), async () => { throw new TypeError("Failed to fetch"); }), /connection/i);
  await assert.rejects(transcribe("k", new Blob(["x"]), server(200, { text: " " }).send), /nothing/i);
  await assert.rejects(transcribe("k", new Blob(["x"]), server(200, { text: " " }).send), { speakAgain: true });
  await assert.rejects(checkKey("k", server(401, {}).send), /key/i);
});
