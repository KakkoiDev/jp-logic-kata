# jp-logic-kata

https://kakkoidev.github.io/jp-logic-kata/ (installable, works offline)

Speaking drill for putting an opinion you already have into clear Japanese. You
see a pattern and a few facts, say the sentence aloud, then compare. The aim is
that the structure comes without thinking.

- **Patterns**: 31 structures (not X but Y, yes but, reason, analogy...) and 12
  signpost words (要点, 結論, 懸念...), each with 10 sets of facts. A new one is shown
  first with no timer: when to use it, how it joins the words before it, and an example.
  Then the clock gives time to think and to say the answer, and less once you know the pattern.
- **Situations**: a colleague says something and you answer with two patterns,
  which are not named. Another pattern is fine if the point was clear. Each opens once both its
  patterns have been rated "Got it".
- **Your own work**: once you know a pattern for some days, a round ends with it and no facts.
- A round is 10 cards. Missed and slow patterns come back first, with other facts, then reviews
  that are due, then new patterns: fewer while many are weak. A missed card comes back once in the
  same round. A pattern you know comes back after 1, 3, 7, 16, 35, then 90 days.
  Missing a situation brings back both its patterns. A round you leave is kept.
- **Opinion**: answer a work question, yours or one of 20, in 60, 45, then 30 seconds.
  After each try you pick one thing to fix. The notes are gone for the last one. Then you compare
  with a good answer and rate it: "Got it" means the point came first. A question that went
  badly comes back after some days.
- You grade yourself: Missed, Slow or Got it. A hint shows the pattern without the answer, and then
  "Got it" is off. The last card rating can be undone.
- Progress stays in the browser. The menu saves it to a file, and loads one: the two are merged.
- **AI feedback** is optional, on the Opinion page. With your own DeepSeek key, each try is
  recorded, transcribed and answered with one fix and a clearer sentence. The key is kept in
  this browser and sent only to DeepSeek, along with your recording and its text. Without a
  key the microphone is never used.

Every screen has the same four places: top bar, prompt (what you answer), work area and action
bar. Only the work area scrolls. Text has five sizes, and thick lines are only used for ratings.

The timer, furigana and sound can each be switched off.

Keys: Space presses the main button; H shows a hint; 1, 2, 3 rate Missed, Slow, Got it; U undoes the last rating.

    npm start   # http://127.0.0.1:4847
    npm test

After changing `cards.js`, rebuild the furigana and line breaks, and check the printed readings:

    uv run tools/build-furigana.py

`cards.js` and `opinions.js` are the content, `drill.js` the scheduling, `ai.js` the calls to DeepSeek, `app.js` the screen,
`boot.js` the message when the app cannot load.

Every push runs the tests on GitHub. The site is served from `master`: for a release, raise `CACHE` in `sw.js`.
