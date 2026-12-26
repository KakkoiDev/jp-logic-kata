# Improvement suggestions

The app works and has no known open bugs. These suggestions are about teaching better:
real use, checked Japanese, and practice closer to a real conversation.

## What limits the app now

1. **The Japanese is not verified.** No native speaker has read the 430 cards, 74 situations,
   20 opinion questions with their model answers, and 43 usage notes. A mistake there gets drilled in.
2. **The cards cannot hear the learner.** Cards are self-graded, so the same mistake can be
   repeated and still rated "Got it". Only Opinion has AI feedback.
3. **Questions are read, not heard.** In a meeting there is no text to look back at. The app
   reads only answers aloud.
4. **Nobody pushes back.** Real colleagues disagree and ask "why?" again. The app never asks a
   follow-up question.
5. **There is one level of politeness (です／ます).** It fits most meetings, but not a formal client
   talk or a casual chat with a teammate.

## What to build, in order

### 1. Hear the question

Situations and opinion questions are spoken first. The text shows only on request.

- **Why:** closest to a real meeting, small to build, and needs no key.
- **How:** use the browser's Japanese voice, as for the answers. Start the clock when the voice ends.
- **Watch out for:** devices without a Japanese voice, and Sound switched off. Show the text at once there.
- **Done when:** a situation can be answered without reading the question, and "Show text" and
  "Hear it again" both work.

### 2. AI check on situations and "your own work" cards

The app records the answer, writes it down and says whether the point was clear and the pattern correct.

- **Why:** it catches mistakes learners cannot hear in their own speech.
- **How:** reuse the recording and feedback steps from Opinion. Keep it optional, with the learner's own DeepSeek key.
- **Watch out for:** waiting time in a fast round, cost per card, and wrong transcriptions. Another
  pattern must still count as right if the point was clear.
- **Done when:** a wrong form such as 簡単ので is caught, a correct answer with another pattern is
  accepted, and rounds work as before without a key.

### 3. Follow-up question in Opinion

After the last try, the AI pushes back once ("But isn't that too expensive?") and the learner answers.

- **Why:** it trains the hardest moment in a discussion.
- **How:** one extra step that uses what the learner really said. It needs the DeepSeek key.
- **Watch out for:** a session that gets too long. Keep it to one question, and let the learner skip it.
- **Done when:** the question clearly refers to the learner's own answer.

### Later, only if needed

- **Politeness levels:** the same point said to a client, a manager and a teammate. Each new sentence
  needs a native speaker's check first.

## What to leave out

- **Streaks and points:** they reward opening the app, not speaking clearly.
- **More patterns:** 43 is plenty. Using them quickly matters more than knowing more of them.

## Checks that need a person

- [ ] A native speaker reads the usage notes, then the situations, then the cards and opinions.
- [ ] Try a real phone: keyboard, microphone, Back button, and saving and loading the progress file.
- [ ] Do one Opinion with a real DeepSeek key. Tests have only used simulated replies.
- [ ] Open the "Get a key" and "Open DeepSeek billing" links.
- [ ] Use the app for a week, one round a day, and note every moment that annoys or confuses.

## When to decide

Build 1 first. Decide on 2 and 3 after the week of use and the DeepSeek check, because both
depend on how well the real service works.
