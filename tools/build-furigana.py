# /// script
# requires-python = ">=3.11"
# dependencies = ["jp-core[morphology] @ git+https://github.com/KakkoiDev/jp-core"]
# ///
"""Write furigana.js from the Japanese in cards.js. Run after changing cards:

    uv run tools/build-furigana.py

Prints every word with its reading, for a check by eye. Wrong ones go in FIXES.
"""
import json
import subprocess
from pathlib import Path

from jp_core import furigana, reading

FIXES = {
    "一人": "ひとり", "二日": "ふつか", "三日間": "みっかかん", "五日分": "いつかぶん",
    "今日中": "きょうじゅう", "今必要": "いまひつよう", "十分": "じゅうぶん",
    "他": "ほか", "朝会": "あさかい", "後でも": "あとでも", "何でし": "なんでし", "何の": "なんの", "何です": "なんです",
}

ROOT = Path(__file__).resolve().parent.parent
DUMP = "import('./cards.js').then(({ allTexts }) => console.log(JSON.stringify(allTexts())))"
texts = json.loads(subprocess.run(["node", "-e", DUMP], cwd=ROOT, capture_output=True, text=True, check=True).stdout)

tokenize = reading.mecab_tokenizer()
found, seen = {}, {}
for text in texts:
    # MeCab drops spaces, so each piece between them is read on its own.
    marked = " ".join(reading.annotate(piece, overrides=FIXES, tokenize=tokenize) for piece in text.split(" "))
    if marked != text:
        found[text] = marked
    for token in furigana.parse(marked):
        if token.annotated:
            seen.setdefault((token.base, token.reading), text)
        elif reading.KANJI_RE.search(token.base):
            print("NO READING:", token.base, "in", text)

body = json.dumps(found, ensure_ascii=False, indent=1)
(ROOT / "furigana.js").write_text(f"// Built by tools/build-furigana.py. Do not edit.\nexport const FURIGANA = {body};\n")
print(" ".join(f"{base}={kana}" for base, kana in sorted(seen)))
