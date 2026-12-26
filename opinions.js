// The opinion loop: one question, answered three times in less and less time.
export const PASSES = [60, 45, 30];

export const PLAN = [
  { id: "point", label: "Point", starter: "私は、…と思います。" },
  { id: "reason", label: "Reason", starter: "理由は、…からです。" },
  { id: "limit", label: "But", starter: "ただ、…" },
  { id: "next", label: "Next step", starter: "まず、…しませんか？" },
];

export const FIXES = [
  { id: "late", label: "My point came late", tip: "Start with your point.", phrase: "結論から言うと、…" },
  { id: "long", label: "My sentences were too long", tip: "One idea, then stop. Start a new sentence.", phrase: "…です。ただ、…" },
  { id: "reason", label: "My reason was unclear", tip: "Give one reason, in one sentence.", phrase: "理由は、…からです。" },
  { id: "next", label: "I didn’t say what to do next", tip: "End with one next step.", phrase: "まず、…しませんか？" },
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
  topic("ai-tools", "新しいAIツールを、チーム全員で使うべきだと思いますか？",
    "全員で使うべきだと思います。理由は、良い使い方を共有できるからです。懸念は、最初に時間がかかることです。まず、一つの作業で試しませんか？"),
  topic("docs", "ドキュメントは、どこまで書くべきだと思いますか？",
    "最低限でいいと思います。理由は、多すぎると更新できないからです。ただ、決めた理由は必ず残すべきです。まず、書く項目を三つ決めませんか？"),
  topic("late-work", "作業が予定より遅れたら、どうするべきだと思いますか？",
    "すぐに共有するべきです。理由は、早ければ、選べる方法が多いからです。例えば、機能を減らすこともできます。まず、残りの作業を整理しませんか？"),
  topic("requests", "お客様の要望は、全部受けるべきだと思いますか？",
    "全部受ける必要はないと思います。理由は、製品が複雑になるからです。ただ、多くの人が困っているなら、優先すべきです。まず、要望を整理しませんか？"),
  topic("slow-review", "コードレビューに時間がかかります。どうすればいいと思いますか？",
    "一回の変更を小さくするのがいいと思います。理由は、小さい変更の方が早く確認できるからです。ミスも見つけやすくなります。まず、今週の変更から試しませんか？"),
  topic("english", "社内の会議は、英語でするべきだと思いますか？",
    "日本語のままがいいと思います。理由は、細かい内容を正確に話せるからです。ただ、資料は英語でも必要です。まず、来週の資料を英語でも作りませんか？"),
  topic("new-member", "新しいメンバーに、重要な仕事を任せてもいいと思いますか？",
    "任せてもいいと思います。理由は、経験が一番の勉強になるからです。懸念は、一人で悩むことです。まず、相談する相手を決めませんか？"),
  topic("incident", "障害が起きた時、最初に何をするべきだと思いますか？",
    "最初に、影響を止めるべきです。理由は、調査の間も、お客様が困るからです。原因は、後でも調べられます。まず、元に戻す手順を確認しませんか？"),
  topic("price", "他社が値下げしました。私たちも値下げするべきですか？",
    "値下げには反対です。理由は、一度下げると、元に戻しにくいからです。代案は、サポートを良くすることです。まず、お客様の意見を聞きませんか？"),
  topic("friday", "金曜日の午後にリリースしてもいいと思いますか？",
    "避けた方がいいと思います。理由は、週末は対応できる人が少ないからです。ただ、急ぎの修正なら、問題ないと思います。まず、リリースの曜日を決めませんか？"),
];

export const opinionTexts = () => [
  ...PLAN.map((p) => p.starter), ...FIXES.flatMap((f) => f.phrase ?? []), ...TOPICS.flatMap((t) => [t.question, t.example]),
];

// A question that went badly comes back after some days, then come the ones never answered.
const BACK_AFTER = { missed: 1, slow: 4 };
export const nextTopics = (state, now) => {
  const last = (t) => state.opinions?.[t.id];
  const due = (t) => last(t)?.at + BACK_AFTER[last(t)?.grade] * 86400000 - 43200000 <= now;
  return [...TOPICS].sort((a, b) => due(b) - due(a) || (last(a)?.at ?? 0) - (last(b)?.at ?? 0));
};

// "Got it" means the point came first.
export const recordOpinion = (state, id, grade, now) => ({ ...state, opinions: { ...state.opinions, [id]: { grade, clear: grade === "instant", at: now } } });
