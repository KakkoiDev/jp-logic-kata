import test from "node:test";
import assert from "node:assert/strict";
import { allTexts } from "../cards.js";
import { markStructure, withFurigana } from "../drill.js";

test("every kanji on every card has a reading", () => {
  for (const text of allTexts()) {
    const parts = markStructure(withFurigana(text)).flatMap((g) => g.parts);
    assert.equal(parts.map((p) => p.text).join(""), text);
    for (const p of parts) if (!p.reading) assert.doesNotMatch(p.text, /\p{Script=Han}/u, `${text} (run tools/build-furigana.py)`);
  }
});

test("readings the analyser gets wrong are corrected", () => {
  const all = allTexts().map(withFurigana).join("\n");
  for (const good of ["一人【ひとり】", "二日【ふつか】", "三日間【みっかかん】", "五日分【いつかぶん】", "今日中【きょうじゅう】",
    "何【なん】でしたか", "何【なん】の", "何【なん】ですか", "何【なに】か", "他【ほか】の", "後【あと】でも", "十分【じゅうぶん】", "今必要【いまひつよう】", "半日【はんにち】", "朝会【あさかい】", "後【あと】で直"])
    assert.ok(all.includes(good), good);
  for (const bad of ["一【いち】人", "二【に】日【", "五【ご】日", "中【ちゅう】に", "他【た】", "分【ふん】です", "十【じゅう】分"])
    assert.ok(!all.includes(bad), bad);
});
