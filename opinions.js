// The opinion loop: one question, answered three times in less and less time.
export const PASSES = [60, 45, 30];

export const PLAN = [
  { id: "point", label: "Your point", starter: "私は、…と思います。" },
  { id: "reason", label: "One reason", starter: "理由は、…からです。" },
  { id: "next", label: "Next step", starter: "まず、…しませんか？" },
];

export const FIXES = [
  { id: "late", label: "My point came late", tip: "Start with your point.", phrase: "結論から言うと、…" },
  { id: "long", label: "My sentences were too long", tip: "One idea, then stop. Start a new sentence.", phrase: "…です。ただ、…" },
  { id: "reason", label: "My reason was unclear", tip: "Give one reason, in one sentence.", phrase: "理由は、…からです。" },
  { id: "next", label: "I didn't say what to do next", tip: "End with one next step.", phrase: "まず、…しませんか？" },
  { id: "clear", label: "Nothing, it was clear", tip: "Same message, fewer words." },
];

const topic = (id, question, example) => ({ id, question, example });
export const TOPICS = [
  topic("ai-merge", "AIが書いたコードは、人のレビューなしでマージしてもいいと思いますか？",
    "私は反対です。理由は、仕様の間違いに気づきにくいからです。ただ、文章の修正だけなら、問題ないと思います。まず、対象を小さい修正に限定しませんか？"),
  topic("bugs-first", "新機能とバグ修正、どちらを優先するべきだと思いますか？",
    "結論から言うと、バグ修正が先です。理由は、今のユーザーが困っているからです。新機能は、来週から始められます。まず、重要なバグを三つ選びませんか？"),
  topic("delay", "リリースを一週間延期するべきだと思いますか？",
    "延期に賛成です。理由は、決済のテストがまだ終わっていないからです。一週間あれば、全部確認できます。今日中に、お客様に連絡しませんか？"),
  topic("daily", "毎日の朝会は必要だと思いますか？",
    "毎日は必要ないと思います。理由は、共有する内容が少ないからです。ただ、相談する時間は必要です。まず、週三回で試しませんか？"),
  topic("build-buy", "このツールは、自社で作るべきですか？買うべきですか？",
    "買う方がいいと思います。理由は、早く使い始められるからです。懸念は、毎月の費用です。まず、無料版を二週間試しませんか？"),
  topic("rewrite", "古いシステムを全部作り直すべきだと思いますか？",
    "全部作り直すことには反対です。理由は、リスクが大きいからです。代案は、少しずつ置き換えることです。まず、検索機能から始めませんか？"),
  topic("remote", "リモートワークを増やした方がいいと思いますか？",
    "増やした方がいいと思います。理由は、集中できる時間が増えるからです。ただ、新しいメンバーには、会って話す時間も必要です。まず、二週間試しませんか？"),
  topic("no-time", "テストを書く時間がない場合、どうするべきだと思いますか？",
    "重要な部分だけでも書くべきです。理由は、後で直す方が時間がかかるからです。全部のテストを書く必要はありません。まず、決済のテストだけ書きませんか？"),
  topic("accuracy", "AI機能の精度は80%です。リリースしてもいいと思いますか？",
    "社内だけなら、賛成です。理由は、早く意見を聞けるからです。懸念は、間違った答えをそのまま信じることです。まず、社内で二週間試しませんか？"),
  topic("meetings", "会議を減らすには、どうすればいいと思いますか？",
    "報告だけの会議をやめるのがいいと思います。理由は、報告はチャットで十分だからです。相談が必要な会議は残します。まず、今週の会議を見直しませんか？"),
];

export const opinionTexts = () => [
  ...PLAN.map((p) => p.starter), ...FIXES.flatMap((f) => f.phrase ?? []), ...TOPICS.flatMap((t) => [t.question, t.example]),
];

export const nextTopics = (state) => {
  const at = (t) => state.opinions?.[t.id]?.at ?? 0;
  return [...TOPICS].sort((a, b) => at(a) - at(b));
};

export const recordOpinion = (state, id, clear, now) => ({ ...state, opinions: { ...state.opinions, [id]: { clear, at: now } } });
