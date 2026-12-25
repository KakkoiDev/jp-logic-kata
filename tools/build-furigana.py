# /// script
# requires-python = ">=3.11"
# dependencies = ["jp-core[morphology] @ git+https://github.com/KakkoiDev/jp-core"]
# ///
"""Write furigana.js, readings and line breaks, from the Japanese in cards.js.
Run after changing cards:

    uv run tools/build-furigana.py

Prints every word with its reading, for a check by eye. Wrong ones go in FIXES.
"""
import json
import re
import subprocess
from pathlib import Path

import fugashi
import ipadic
from jp_core import furigana, reading

FIXES = {
    "一人": "ひとり", "二人": "ふたり", "紙": "かみ", "二日": "ふつか", "三日": "みっか", "三日間": "みっかかん", "五日分": "いつかぶん",
    "今日中": "きょうじゅう", "今必要": "いまひつよう", "十分": "じゅうぶん",
    "他": "ほか", "朝会": "あさかい", "後でも": "あとでも", "何でし": "なんでし", "何の": "なんの", "何です": "なんです",
}

ROOT = Path(__file__).resolve().parent.parent
DUMP = "import('./cards.js').then(({ allTexts }) => console.log(JSON.stringify(allTexts())))"
texts = json.loads(subprocess.run(["node", "-e", DUMP], cwd=ROOT, capture_output=True, text=True, check=True).stdout)

BREAK, JOIN = "\u200b", "\u2060"  # a line may break here; may not break here
tagger = fugashi.GenericTagger(ipadic.MECAB_ARGS)


def phrase_starts(text):
    """Offsets where a new phrase begins: a content word and what leans on it."""
    starts, at, last = set(), 0, None
    for word in tagger(text):
        surface, pos, sub = word.surface, word.feature[0], word.feature[1]
        at = text.index(surface, at)
        leans = (
            pos in ("助詞", "助動詞") or (sub == "非自立" and surface not in ("いい", "よい", "もの")) or sub in ("接尾", "句点", "読点", "括弧閉")
            or surface == "なし" or surface in "：？。、」）…" or (pos == "動詞" and word.feature[6] in ("する", "できる") and last and last[0] == "名詞" and last[1] != "副詞可能")
            or (last and (last[0] in ("接頭詞", "連体詞") or last[1] == "括弧開"))
            or (last and pos == "名詞" and last[0] == "名詞" and last[1] not in ("副詞可能",))
        )
        if at and not leans:
            starts.add(at)
        at += len(surface)
        last = (pos, sub)
    return starts


def add_breaks(text, marked):
    starts, at, out = phrase_starts(text), 0, ""
    for token in furigana.parse(marked):
        if token.annotated:
            out += (BREAK if at in starts else "") + f"{token.base}【{token.reading}】"
        else:
            out += "".join((BREAK if at + i in starts else "") + c for i, c in enumerate(token.base))
        at += len(token.base)
    out = re.sub(f"([ 　]){BREAK}", r"\1", out)
    # 「まず、」 at the end of a line looks lost: it goes with the next phrase.
    opener = rf"(^|。)((?:[^{BREAK}。、【】]|【[^】]*】){{1,12}}、){BREAK}"
    return re.sub(opener, lambda m: m[0][:-1] + JOIN if len(re.sub("【.*?】", "", m[2])) <= 5 else m[0], out)


tokenize = reading.mecab_tokenizer()
found, seen = {}, {}
for text in texts:
    # MeCab drops spaces, so each piece between them is read on its own.
    marked = " ".join(reading.annotate(piece, overrides=FIXES, tokenize=tokenize) for piece in text.split(" "))
    if (ready := add_breaks(text, marked)) != text:
        found[text] = ready
    for token in furigana.parse(marked):
        if token.annotated:
            seen.setdefault((token.base, token.reading), text)
        elif reading.KANJI_RE.search(token.base):
            print("NO READING:", token.base, "in", text)

body = json.dumps(found, ensure_ascii=False, indent=1)
(ROOT / "furigana.js").write_text(f"// Built by tools/build-furigana.py. Do not edit.\nexport const FURIGANA = {body};\n")
print(" ".join(f"{base}={kana}" for base, kana in sorted(seen)))
