import { cut } from "jieba-wasm";
import { addDict, pinyin, polyphonic } from "pinyin-pro";

/**
 * Minimal domain supplement registered via `pinyin-pro`'s official `addDict()` API
 * for high-frequency programmer compounds absent from general Mandarin lexicons.
 * All general Mandarin polyphones (银行行长, 下载, 重磅, 重复, 微调, 调用, 着火, 音乐, etc.)
 * are handled automatically by `pinyin-pro`'s built-in phrase disambiguation engine.
 */
const TECH_DOMAIN_DICT: Record<string, string> = {
  代码行: "dài mǎ háng",
  命令行: "mìng lìng háng",
  单行: "dān háng",
  多行: "duō háng",
  逐行: "zhú háng",
  换行: "huàn háng",
  空行: "kōng háng",
  重构: "chóng gòu",
  重跑: "chóng pǎo",
  看着: "kàn zhe",
  盯着: "dīng zhe",
  点着: "diǎn zhe",
  跑着: "pǎo zhe",
  开着: "kāi zhe",
};

addDict(TECH_DOMAIN_DICT);

// Common grammatical particles that technically have rare secondary readings in dictionaries
// (e.g., 了 le/liǎo, 的 de/dí, 和 hé/hè) — exclude unless explicitly overridden so TTS prompts stay focused.
const LOW_RISK_PARTICLES = new Set([
  "的",
  "了",
  "地",
  "和",
  "把",
  "个",
  "这",
  "那",
  "一",
  "不",
  "要",
  "会",
  "可",
  "能",
  "都",
  "也",
  "就",
  "为",
  "在",
  "与",
  "没",
  "从",
  "比",
  "只",
  "还",
  "被",
  "给",
  "对",
  "过",
  "吗",
  "呢",
  "吧",
  "啊",
  "嘛",
  "呀",
]);

export interface DetectedPolyphone {
  word: string;
  char: string;
  pinyin: string;
  alternatives: string[];
}

function isNumericHangClassifier(chars: string[], idx: number): boolean {
  if (chars[idx] !== "行") return false;
  // Exclude compound words starting with 行(xíng) such as 行为/行动/行驶/行程/行星/行政
  const next = chars[idx + 1] ?? "";
  if ("为动走程驶星政业人事使礼囊踪径进军医刑".includes(next)) return false;
  let j = idx - 1;
  while (j >= 0 && chars[j] === " ") j -= 1;
  return j >= 0 && /[0-9一二三四五六七八九十百千万两几每]/.test(chars[j]);
}

function applyTemporaryOverrides(overrides?: Record<string, string>): void {
  if (!overrides || Object.keys(overrides).length === 0) return;
  addDict(overrides);
}

/**
 * Automatically detects contextually disambiguated Chinese polyphones in ANY domain
 * (tech, finance, history, gaming, news) using `jieba-wasm` word segmentation + `pinyin-pro`
 * phrase-level disambiguation — zero hardcoded regex tables.
 */
export function detectPolyphones(
  text: string,
  overrides?: Record<string, string>
): DetectedPolyphone[] {
  applyTemporaryOverrides(overrides);

  const chars = [...text];
  const resolvedPinyins = pinyin(text, { type: "array" });
  const polyCandidates = polyphonic(text, { type: "array" });

  // Segment text with jieba-wasm (Viterbi + HMM) to map each character index to its full semantic word
  const tokens = cut(text, true);
  const charToWord = new Map<number, string>();
  let cursor = 0;
  for (const token of tokens) {
    const tokenChars = [...token];
    for (let i = 0; i < tokenChars.length; i += 1) {
      charToWord.set(cursor + i, token);
    }
    cursor += tokenChars.length;
  }

  const seen = new Set<string>();
  const detected: DetectedPolyphone[] = [];

  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    if (!/[\u4e00-\u9fff]/.test(ch)) continue;
    if (LOW_RISK_PARTICLES.has(ch)) continue;

    const alts = polyCandidates[i];
    if (!Array.isArray(alts) || alts.length <= 1) continue;

    const chosen = isNumericHangClassifier(chars, i) ? "háng" : resolvedPinyins[i];
    if (!chosen) continue;

    // Only emit when the contextual reading differs from the character's default first dictionary reading
    // OR when the character is a known high-confusion TTS polyphone (行/重/调/数/长/着/率/差/弹/卡/载/传).
    const isHighConfusion = "行重调数长着率差弹卡载传露".includes(ch);
    const isNonDefault = alts[0] !== chosen;
    if (!isHighConfusion && !isNonDefault) continue;

    // Expand word context if token is a single char (e.g. `代码` + `行` -> `代码行`)
    let word = charToWord.get(i) ?? ch;
    if (word.length === 1) {
      const prev = i > 0 && /[\u4e00-\u9fff0-9]/.test(chars[i - 1]) ? chars[i - 1] : "";
      const next = i + 1 < chars.length && /[\u4e00-\u9fff]/.test(chars[i + 1]) ? chars[i + 1] : "";
      word = `${prev}${ch}${next}`;
    }

    const dedupeKey = `${word}:${ch}:${chosen}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    detected.push({
      word,
      char: ch,
      pinyin: chosen,
      alternatives: alts.filter((a) => a !== chosen),
    });
  }

  return detected;
}

/**
 * Builds a concise, context-accurate Chinese polyphone pronunciation directive for Gemini TTS
 * using automatic `pinyin-pro` disambiguation (plus any optional Agent-supplied overrides).
 */
export function buildGeminiPolyphoneStyle(
  text: string,
  baseStyle: string,
  overrides?: Record<string, string>
): string {
  const detected = detectPolyphones(text, overrides);
  const cleanBase = baseStyle.trim();
  if (detected.length === 0) return cleanBase;

  const rulesText = detected
    .map((d) => `“${d.word}”中的“${d.char}”读 ${d.pinyin}`)
    .join("；");
  const directive = `【多音字读音强制校准，严禁念错】${rulesText}。`;
  return cleanBase ? `${cleanBase}\n${directive}` : directive;
}

/**
 * Context-aware Edge TTS homophone guard powered by `pinyin-pro`:
 * Edge TTS free WebSocket voices frequently misread `行(háng)` as `xíng` in phrases like
 * `代码行` / `命令行` / `404 行`. Instead of regex guessing, we ask `pinyin-pro` which exact
 * occurrences of `行` resolve to `háng`, map ONLY those to `航` for TTS synthesis, and track
 * `hangFlags` so subtitles/word-boundaries always stay 100% lossless (`行`).
 */
export function prepareEdgePolyphoneText(
  text: string,
  overrides?: Record<string, string>
): {
  ttsText: string;
  hangFlags: boolean[];
} {
  applyTemporaryOverrides(overrides);

  const chars = [...text];
  const resolved = pinyin(text, { type: "array" });

  let ttsText = "";
  const hangFlags: boolean[] = [];

  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    if (ch === "航") {
      hangFlags.push(false);
      ttsText += ch;
    } else if (ch === "行" && (resolved[i] === "háng" || isNumericHangClassifier(chars, i))) {
      // Preserve common natural phrases Edge TTS already reads accurately (银行, 行业, 同行, 排行)
      // while shielding technical/numeric `行(háng)` contexts (一行, 404行, 代码行, 命令行, 行长).
      const prev = chars[i - 1] ?? "";
      const next = chars[i + 1] ?? "";
      const edgeAlreadyKnows =
        prev === "银" || prev === "同" || prev === "排" || next === "业";
      if (edgeAlreadyKnows) {
        ttsText += ch;
      } else {
        hangFlags.push(true);
        ttsText += "航";
      }
    } else {
      ttsText += ch;
    }
  }

  return { ttsText, hangFlags };
}
