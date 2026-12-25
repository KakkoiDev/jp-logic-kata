import test from "node:test";
import assert from "node:assert/strict";
import { TOOLS, allTexts } from "../cards.js";
import { markStructure, withFurigana } from "../drill.js";

const bare = (text) => text.replace(/[\u200b\u2060]/g, "");

test("every kanji on every card has a reading", () => {
  for (const text of allTexts()) {
    const parts = markStructure(withFurigana(text)).flatMap((g) => g.parts);
    assert.equal(bare(parts.map((p) => p.text).join("")), text);
    for (const p of parts) if (!p.reading) assert.doesNotMatch(p.text, /\p{Script=Han}/u, `${text} (run tools/build-furigana.py)`);
  }
});

test("readings the analyser gets wrong are corrected", () => {
  const all = bare(allTexts().map(withFurigana).join("\n"));
  for (const good of ["一人【ひとり】", "二人【ふたり】", "紙【かみ】", "今週【こんしゅう】中【ちゅう】", "二日【ふつか】", "三日間【みっかかん】", "三日【みっか】", "最後【さいご】に", "五日分【いつかぶん】", "今日中【きょうじゅう】",
    "何【なん】でしたか", "何【なん】の", "何【なん】ですか", "何【なに】か", "他【ほか】の", "後【あと】でも", "十分【じゅうぶん】", "今必要【いまひつよう】", "半日【はんにち】", "朝会【あさかい】", "後【あと】で直"])
    assert.ok(all.includes(good), good);
  for (const bad of ["一【いち】人", "二【に】日【", "五【ご】日", "今日【きょう】中【", "二【に】人", "紙【し】", "他【た】", "分【ふん】です", "十【じゅう】分"])
    assert.ok(!all.includes(bad), bad);
});

const phrases = (text) => withFurigana(text).replace(/【.+?】|\u2060/g, "").split("\u200b");

test("lines can only break between phrases", () => {
  assert.deepEqual(phrases("原因はDBではなく、キャッシュです。"), ["原因は", "DBではなく、", "キャッシュです。"]);
  assert.deepEqual(phrases("AIが書いたコードは、人のレビューなしでマージしてもいいと思いますか？"),
    ["AIが", "書いた", "コードは、", "人の", "レビューなしで", "マージしても", "いいと", "思いますか？"]);
  assert.ok(allTexts().some((t) => t.includes("やす")));
  for (const text of allTexts()) assert.doesNotMatch(phrases(text).join("|"), /\|(やす|にく)/, text);
});

test("no phrase starts with a particle or closing mark, and none is wider than a phone", () => {
  for (const text of allTexts()) for (const phrase of phrases(text).flatMap((p) => p.split(/[ 　]/))) {
    assert.doesNotMatch(phrase, /^([、。？」）：]|[はがをにへも][^ぁ-ん]|です|ます)/, `${text} -> ${phrase}`);
    assert.ok(phrase.length <= 15, `${text} -> ${phrase}`);
  }
});

test("a short opener stays with the phrase after it", () => {
  const text = TOOLS.flatMap((t) => t.cards).find((c) => c.answer.startsWith("以前、")).answer;
  assert.match(withFurigana(text), /^以前【いぜん】、\u2060(?!\u200b)/);
});
