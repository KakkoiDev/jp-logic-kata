# jp-logic-kata

https://kakkoidev.github.io/jp-logic-kata/ (installable, works offline)

Speaking drill for putting an opinion you already have into clear Japanese. You
see a pattern and a few facts, say the sentence aloud, then compare. The aim is
that the structure comes without thinking.

- **Patterns**: 31 structures (not X but Y, yes but, reason, analogy...) and 12
  signpost words (要点, 結論, 懸念...), each with 10 sets of facts. A new one is shown
  first with no timer, then 10 seconds a card.
- **Situations**: a colleague says something and you answer with two patterns,
  which are not named. Each opens once both its patterns have been rated "Got it". 20 seconds.
- A round is 10 cards. Missed and slow patterns come back first, with other facts.
  Missing a situation brings back both its patterns.
- **Opinion**: answer a work question, yours or one of 20, in 60, 45, then 30 seconds.
  After each try you pick one thing to fix. The notes are gone for the last one.
- You grade yourself. A hint shows the pattern without the answer, and the last rating can be undone.
- Progress stays in the browser. The menu saves it to a file, and loads one: the two are merged.
- **AI feedback** is optional, on the Opinion page. With your own DeepSeek key, each try is
  recorded, transcribed and answered with one fix and a clearer sentence. The key is kept in
  this browser and sent only to DeepSeek, along with your recording and its text. Without a
  key the microphone is never used.

The timer, furigana and sound can each be switched off.

Keys: Space presses the main button; H shows a hint; 1, 2, 3 grade; U undoes the last rating.

    npm start   # http://127.0.0.1:4847
    npm test

After changing `cards.js`, rebuild the furigana and line breaks, and check the printed readings:

    uv run tools/build-furigana.py

`cards.js` and `opinions.js` are the content, `drill.js` the scheduling, `ai.js` the calls to DeepSeek, `app.js` the screen.
