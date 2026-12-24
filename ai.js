// Optional feedback on a spoken opinion. The learner's own key goes from this browser straight to DeepSeek.
import { FIXES } from "./opinions.js";

const API = "https://api.deepseek.com";
const RATE = 16000;
const MAX_SECONDS = 119; // DeepSeek takes at most 120

const PROBLEMS = {
  401: "DeepSeek refused the key. Check it in AI feedback.",
  402: "Your DeepSeek balance is empty.",
  429: "DeepSeek is busy. Try again in a moment.",
  503: "DeepSeek is busy. Try again in a moment.",
};

async function call(key, path, options, send) {
  let response;
  try {
    response = await send(API + path, { ...options, headers: { ...options.headers, Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(45000) });
  } catch (error) {
    throw new Error(error.name === "TimeoutError" ? "DeepSeek took too long to answer." : "No connection to DeepSeek.");
  }
  if (!response.ok) throw new Error(PROBLEMS[response.status] ?? `DeepSeek answered with error ${response.status}.`);
  return response.json();
}

// Sending the same recording again would not help.
const unheard = () => Object.assign(new Error("Nothing was heard."), { speakAgain: true });

export const checkKey = (key, send = fetch) => call(key, "/models", {}, send);

export async function transcribe(key, wav, send = fetch) {
  const body = new FormData();
  body.append("file", wav, "speech.wav");
  const text = (await call(key, "/v1/tools/asr", { method: "POST", body }, send)).text?.trim();
  if (!text) throw unheard();
  return text;
}

const SYSTEM = `You coach a learner of Japanese (about JLPT N2) who works in tech and gives opinions aloud in meetings.
You get a question and an automatic transcript of the learner's spoken answer. The transcript may contain recognition errors: ignore anything that looks like one. Ignore fillers.
Judge only structure and clarity. Do not judge the opinion itself.
Choose the ONE problem that most stops a colleague from understanding:
- "late": the point does not come first
- "long": sentences are too long or join too many ideas
- "reason": the reason is missing or unclear
- "next": there is no next step or proposal at the end
- "clear": none of these
Then rewrite only the part that has this problem, in natural polite spoken Japanese (です・ます), in one to three short sentences. Keep the learner's opinion and facts. Add no new facts. If a next step or reason is missing and the learner gave no hint of it, use … where they must fill it in.
Reply in json only, like this example:
{"fix":"late","why":"Your point came after two reasons.","quote":"テストがまだなので、来週がいいと思います。","better":"来週がいいと思います。理由は、テストがまだだからです。"}
"why": one short sentence in simple English. "quote": the learner's words you rewrote, copied exactly from the transcript, or "" if something is missing. "better": the rewrite, or "" for "clear".`;

export function parseFeedback(content, heard) {
  let data;
  try { data = JSON.parse(content); } catch { /* handled below */ }
  const fix = FIXES.find((f) => f.id === data?.fix);
  const text = (name) => (typeof data?.[name] === "string" ? data[name].trim() : "");
  const better = fix?.id === "clear" ? "" : text("better");
  if (!fix || !text("why") || (fix.id !== "clear" && !better)) throw new Error("The feedback could not be read.");
  return { fix, why: text("why"), quote: better && heard.includes(text("quote")) ? text("quote") : "", better };
}

export async function feedback(key, question, heard, send = fetch) {
  const body = JSON.stringify({
    model: "deepseek-flash",
    thinking: { type: "enabled" }, reasoning_effort: "low",
    response_format: { type: "json_object" }, max_tokens: 4000,
    messages: [{ role: "system", content: SYSTEM }, { role: "user", content: `Question:\n${question}\n\nTranscript:\n${heard}` }],
  });
  const data = await call(key, "/chat/completions", { method: "POST", headers: { "Content-Type": "application/json" }, body }, send);
  return parseFeedback(data.choices?.[0]?.message?.content ?? "", heard);
}

export function encodeWav(samples, rate) {
  const count = Math.min(samples.length, MAX_SECONDS * rate);
  const view = new DataView(new ArrayBuffer(44 + count * 2));
  const text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt()));
  text(0, "RIFF"); view.setUint32(4, 36 + count * 2, true); text(8, "WAVEfmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, "data"); view.setUint32(40, count * 2, true);
  for (let i = 0; i < count; i++) view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
  return view.buffer;
}

// Records until finish(), which gives a WAV file, or cancel(). Both release the microphone.
export async function openMicrophone() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const release = () => stream.getTracks().forEach((track) => track.stop());
  const recorder = new MediaRecorder(stream);
  const chunks = [];
  recorder.ondataavailable = (e) => chunks.push(e.data);
  const stopped = new Promise((done) => { recorder.onstop = done; });
  recorder.start();
  const stop = async () => {
    if (recorder.state !== "inactive") recorder.stop();
    await stopped;
    release();
  };
  return {
    cancel: () => { stop(); },
    finish: async () => {
      await stop();
      const data = await new Blob(chunks, { type: recorder.mimeType }).arrayBuffer();
      const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(data).catch(() => { throw unheard(); });
      return new Blob([encodeWav(audio.getChannelData(0), RATE)], { type: "audio/wav" });
    },
  };
}
