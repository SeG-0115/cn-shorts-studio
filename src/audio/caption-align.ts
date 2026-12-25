import { cut } from "jieba-wasm";
import type { TimedCaption } from "../types.js";
import { getWavDurationSec } from "./wav-utils.js";

interface ParsedPcmWav {
  sampleRate: number;
  numChannels: number;
  bitsPerSample: number;
  dataStart: number;
  dataEnd: number;
  durationSec: number;
}

function parsePcmWavHeader(buf: Buffer): ParsedPcmWav {
  if (buf.length < 44) {
    throw new Error(`Invalid WAV: length ${buf.length} bytes`);
  }
  const riff = buf.toString("ascii", 0, 4);
  const wave = buf.toString("ascii", 8, 12);
  if (riff !== "RIFF" || wave !== "WAVE") {
    throw new Error(`Expected RIFF/WAVE PCM WAV (got ${riff}/${wave})`);
  }

  let offset = 12;
  let sampleRate = 24000;
  let numChannels = 1;
  let bitsPerSample = 16;
  let dataStart = -1;
  let dataEnd = -1;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString("ascii", offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const payloadStart = offset + 8;

    if (chunkId === "fmt " && payloadStart + 16 <= buf.length) {
      numChannels = buf.readUInt16LE(payloadStart + 2);
      sampleRate = buf.readUInt32LE(payloadStart + 4);
      bitsPerSample = buf.readUInt16LE(payloadStart + 14);
    } else if (chunkId === "data") {
      dataStart = payloadStart;
      dataEnd =
        chunkSize > 0 && payloadStart + chunkSize <= buf.length
          ? payloadStart + chunkSize
          : buf.length;
      break;
    }

    offset = payloadStart + chunkSize + (chunkSize % 2);
  }

  if (dataStart < 0 || dataEnd <= dataStart) {
    throw new Error("WAV file missing data chunk");
  }

  return {
    sampleRate,
    numChannels,
    bitsPerSample,
    dataStart,
    dataEnd,
    durationSec: getWavDurationSec(buf),
  };
}

export function normalizeCaptionSpacing(text: string): string {
  return text
    .split("\n")
    .map((line) =>
      line
        .replace(/\s+/g, " ")
        .replace(/([一-龥])([A-Za-z0-9]+)/g, "$1 $2")
        .replace(/([A-Za-z0-9]+)([一-龥])/g, "$1 $2")
        .trim()
    )
    .filter(Boolean)
    .join("\n");
}

/**
 * Visual width in CJK full-width units (CJK = 1.0, ASCII = 0.56, space = 0.3).
 */
export function visualWidth(text: string): number {
  let w = 0;
  for (const ch of text) {
    if (ch === "\n") continue;
    if (ch === " ") {
      w += 0.3;
    } else if (/[A-Za-z0-9._/:+-]/.test(ch)) {
      w += 0.56;
    } else {
      w += 1.0;
    }
  }
  return w;
}

// Structural Chinese clause starters (grammatical function words, domain-agnostic)
const CLAUSE_STARTERS = new Set([
  "把",
  "被",
  "让",
  "给",
  "在",
  "从",
  "到",
  "用",
  "按",
  "再",
  "就",
  "却",
  "但",
  "还",
  "也",
  "能",
  "会",
  "不",
  "别",
  "和",
  "或",
  "与",
  "去",
  "来",
]);

const NEVER_START_LINE = new Set([
  "的",
  "地",
  "得",
  "了",
  "着",
  "过",
  "成",
  "到",
  "出",
  "起",
  "完",
  "好",
  "住",
  "掉",
  "回",
  "上",
  "下",
  "中",
  "里",
  "内",
  "外",
  "吗",
  "呢",
  "吧",
  "啊",
  "呀",
  "们",
]);

const NEVER_END_LINE = new Set([
  "把",
  "被",
  "让",
  "给",
  "在",
  "从",
  "向",
  "往",
  "对",
  "很",
  "更",
  "最",
  "不",
  "没",
  "别",
  "一",
  "两",
  "这",
  "那",
  "每",
  "各",
  "全",
  "都",
  "也",
  "就",
  "还",
  "却",
  "只",
  "将",
  "为",
]);

function isAsciiTokenChar(ch: string | undefined): boolean {
  return !!ch && /[A-Za-z0-9._/:+-]/.test(ch);
}

function isInsideProtectedSpan(text: string, splitIdx: number, keepTogether?: string[]): boolean {
  if (!keepTogether || keepTogether.length === 0) return false;
  for (const term of keepTogether) {
    const t = term.trim();
    if (t.length < 2) continue;
    let from = 0;
    while (from < text.length) {
      const pos = text.indexOf(t, from);
      if (pos < 0) break;
      if (splitIdx > pos && splitIdx < pos + t.length) return true;
      from = pos + 1;
    }
  }
  return false;
}

/**
 * Wraps a single semantic clause into at most 2 natural lines using `jieba-wasm`
 * (full Chinese Viterbi lexicon + HMM unknown-word recognition) so compound words
 * and new slang like `摆烂`, `本机`, `发动机`, `服务器`, `银行行长`, `Claude Code`
 * are never split mid-word — with zero hardcoded domain word lists.
 */
export function wrapCaptionToTwoLines(
  text: string,
  maxLineWidth = 15,
  keepTogether?: string[]
): string {
  const clean = normalizeCaptionSpacing(text.replace(/\n+/g, " "));
  if (!clean) return "";
  if (visualWidth(clean) <= maxLineWidth) {
    return clean;
  }

  // Compute exact word boundaries from jieba-wasm (Viterbi + HMM)
  const wordBoundaries = new Set<number>();
  const tokens = cut(clean, true);
  let pos = 0;
  for (const tok of tokens) {
    if (pos >= 2 && pos <= clean.length - 2) {
      wordBoundaries.add(pos);
    }
    pos += tok.length;
  }

  const totalW = visualWidth(clean);
  const targetW = totalW / 2;
  let bestIdx = -1;
  let bestScore = -Infinity;

  for (const i of wordBoundaries) {
    const prev = clean[i - 1];
    const curr = clean[i];
    if (isAsciiTokenChar(prev) && isAsciiTokenChar(curr)) continue;
    if (isInsideProtectedSpan(clean, i, keepTogether)) continue;

    const left = clean.slice(0, i).trim();
    const right = clean.slice(i).trim();
    const lw = visualWidth(left);
    const rw = visualWidth(right);
    if (lw < 3.5 || rw < 3.5) continue;

    let score = -Math.abs(lw - targetW) * 2.2;
    if (lw > maxLineWidth + 1.5) score -= (lw - maxLineWidth) * 4;
    if (rw > maxLineWidth + 1.5) score -= (rw - maxLineWidth) * 4;

    if (curr === " " || prev === " ") score += 3.5;
    const rightHead = right[0];
    const leftTail = left[left.length - 1];

    if (CLAUSE_STARTERS.has(rightHead)) score += 3.5;
    if (leftTail === "的" || leftTail === "了") score += 2.2;
    if (NEVER_START_LINE.has(rightHead)) score -= 10.0;
    if (NEVER_END_LINE.has(leftTail)) score -= 6.5;

    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  if (bestIdx < 0) return clean;
  const line1 = normalizeCaptionSpacing(clean.slice(0, bestIdx));
  const line2 = normalizeCaptionSpacing(clean.slice(bestIdx));
  if (!line1 || !line2) return clean;
  return `${line1}\n${line2}`;
}

interface RawClause {
  text: string;
  endedByHardPunct: boolean;
}

/**
 * Segments Chinese/bilingual narration into 1-or-2-line semantic subtitle cues.
 */
export function segmentNarrationToSubtitleCues(
  text: string,
  maxLineWidth = 15,
  keepTogether?: string[]
): string[] {
  const matches = text.match(/[^。！？；，、]+[。！？；，、]*/g);
  if (!matches) {
    const single = wrapCaptionToTwoLines(text, maxLineWidth, keepTogether);
    return single ? [single] : [];
  }

  const rawClauses: RawClause[] = [];
  for (const m of matches) {
    const trimmed = m.trim();
    if (!trimmed) continue;
    const endedByHardPunct = /[。！？；!?]$/.test(trimmed);
    const cleaned = normalizeCaptionSpacing(trimmed.replace(/[。！？；，、,.!?;:]+$/g, ""));
    if (!cleaned) continue;
    rawClauses.push({ text: cleaned, endedByHardPunct });
  }

  if (rawClauses.length === 0) return [];

  const cues: string[] = [];
  let i = 0;
  while (i < rawClauses.length) {
    const cur = rawClauses[i];
    const next = i + 1 < rawClauses.length ? rawClauses[i + 1] : null;
    const curW = visualWidth(cur.text);

    if (next && curW <= 6 && !cur.endedByHardPunct) {
      const nextW = visualWidth(next.text);
      if (curW + nextW + 0.5 <= maxLineWidth) {
        cues.push(normalizeCaptionSpacing(`${cur.text} ${next.text}`));
        i += 2;
        continue;
      }
      if (nextW <= maxLineWidth + 1.5) {
        cues.push(`${cur.text}\n${next.text}`);
        i += 2;
        continue;
      }
    }

    if (
      next &&
      !cur.endedByHardPunct &&
      curW <= maxLineWidth + 1 &&
      visualWidth(next.text) <= maxLineWidth + 1 &&
      curW + visualWidth(next.text) <= maxLineWidth * 2 + 1
    ) {
      cues.push(`${cur.text}\n${next.text}`);
      i += 2;
      continue;
    }

    cues.push(wrapCaptionToTwoLines(cur.text, maxLineWidth, keepTogether));
    i += 1;
  }

  if (cues.length >= 2) {
    const last = cues[cues.length - 1];
    const prev = cues[cues.length - 2];
    if (
      !last.includes("\n") &&
      !prev.includes("\n") &&
      visualWidth(last) <= 5.5 &&
      visualWidth(prev) <= maxLineWidth + 1
    ) {
      cues[cues.length - 2] = `${prev}\n${last}`;
      cues.pop();
    }
  }

  return cues;
}

export function estimateSpokenSyllables(text: string): number {
  let syllables = 0;
  const newlines = (text.match(/\n/g) || []).length;
  syllables += newlines * 0.85;

  const cjk = text.match(/[一-龥]/g);
  syllables += cjk ? cjk.length : 0;

  const words = text.match(/[A-Za-z]+/g) || [];
  for (const w of words) {
    if (w.length <= 5 && w === w.toUpperCase()) {
      syllables += w.length * 0.9;
    } else {
      const groups = w.toLowerCase().replace(/e$/, "").match(/[aeiouy]+/g);
      const est = Math.max(1, groups ? groups.length : 1);
      syllables += Math.min(3.5, Math.max(1.2, est * 0.95));
    }
  }

  const nums = text.match(/[0-9]+/g) || [];
  for (const n of nums) {
    syllables += Math.min(5, Math.max(1.2, n.length * 0.95));
  }

  return Math.max(1.0, syllables);
}

interface SilenceValley {
  midSec: number;
  startSec: number;
  endSec: number;
  score: number;
}

export function alignTextToWavPauses(
  wavBuf: Buffer,
  text: string,
  maxLineWidth = 15,
  keepTogether?: string[]
): TimedCaption[] {
  const wav = parsePcmWavHeader(wavBuf);
  const cues = segmentNarrationToSubtitleCues(text, maxLineWidth, keepTogether);
  if (cues.length === 0) return [];

  const bytesPerSample = Math.max(1, wav.bitsPerSample / 8);
  const bytesPerFrame = bytesPerSample * wav.numChannels;
  const totalSamples = Math.floor((wav.dataEnd - wav.dataStart) / bytesPerFrame);
  const winSec = 0.02;
  const samplesPerWin = Math.max(1, Math.round(wav.sampleRate * winSec));
  const frameCount = Math.ceil(totalSamples / samplesPerWin);

  const rmsValues: number[] = new Array(frameCount).fill(0);
  for (let f = 0; f < frameCount; f += 1) {
    const startSample = f * samplesPerWin;
    const endSample = Math.min(totalSamples, startSample + samplesPerWin);
    const count = Math.max(1, endSample - startSample);
    let sumSq = 0;

    for (let s = startSample; s < endSample; s += 1) {
      const sampleBase = wav.dataStart + s * bytesPerFrame;
      let mono = 0;
      for (let ch = 0; ch < wav.numChannels; ch += 1) {
        const pos = sampleBase + ch * bytesPerSample;
        if (wav.bitsPerSample === 16) {
          mono += wavBuf.readInt16LE(pos) / 32768;
        } else if (wav.bitsPerSample === 8) {
          mono += (wavBuf.readUInt8(pos) - 128) / 128;
        }
      }
      mono /= wav.numChannels;
      sumSq += mono * mono;
    }
    rmsValues[f] = Math.sqrt(sumSq / count);
  }

  const sortedRms = [...rmsValues].sort((a, b) => a - b);
  const noiseFloor = sortedRms[Math.floor(sortedRms.length * 0.1)] ?? 0.005;
  const peakRms = sortedRms[Math.floor(sortedRms.length * 0.95)] ?? 0.1;
  const speechThresh = Math.max(0.012, Math.min(0.03, noiseFloor * 2.5 + peakRms * 0.06));
  const quietThresh = Math.max(0.015, Math.min(0.035, noiseFloor * 3.0 + peakRms * 0.09));

  let firstActive = 0;
  while (firstActive < frameCount && rmsValues[firstActive] < speechThresh) {
    firstActive += 1;
  }
  let lastActive = frameCount - 1;
  while (lastActive > firstActive && rmsValues[lastActive] < speechThresh) {
    lastActive -= 1;
  }

  if (firstActive >= lastActive) {
    firstActive = 0;
    lastActive = Math.max(0, frameCount - 1);
  }

  const activeStartSec = Math.max(0, firstActive * winSec - 0.02);
  const activeEndSec = Math.min(wav.durationSec, (lastActive + 1) * winSec + 0.04);
  const activeDur = Math.max(0.5, activeEndSec - activeStartSec);

  if (cues.length === 1) {
    return [
      {
        startSec: Math.round(activeStartSec * 1000) / 1000,
        endSec: Math.round(activeEndSec * 1000) / 1000,
        text: cues[0],
      },
    ];
  }

  const valleys: SilenceValley[] = [];
  let inSilence = false;
  let sStart = 0;
  let minRms = 1;

  for (let f = firstActive; f <= lastActive; f += 1) {
    const quiet = rmsValues[f] < quietThresh;
    if (quiet) {
      if (!inSilence) {
        inSilence = true;
        sStart = f;
        minRms = rmsValues[f];
      } else if (rmsValues[f] < minRms) {
        minRms = rmsValues[f];
      }
    } else if (inSilence) {
      const len = f - sStart;
      if (len >= 4) {
        const startSec = sStart * winSec;
        const endSec = f * winSec;
        const durSec = endSec - startSec;
        const depth = Math.max(0, 1 - minRms / Math.max(0.001, quietThresh));
        valleys.push({
          startSec,
          endSec,
          midSec: (startSec + endSec) / 2,
          score: Math.min(3.5, durSec * 7.0) * (0.5 + 0.5 * depth),
        });
      }
      inSilence = false;
    }
  }

  const weights = cues.map((c) => estimateSpokenSyllables(c));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const expectedDurs = weights.map((w) => (w / totalWeight) * activeDur);
  const expectedBounds: number[] = [activeStartSec];
  for (let k = 0; k < cues.length; k += 1) {
    expectedBounds.push(expectedBounds[k] + expectedDurs[k]);
  }
  expectedBounds[cues.length] = activeEndSec;

  const K = cues.length;
  interface CandidatePoint {
    sec: number;
    valleyBonus: number;
  }

  const candLists: CandidatePoint[][] = new Array(K + 1);
  candLists[0] = [{ sec: activeStartSec, valleyBonus: 0 }];
  candLists[K] = [{ sec: activeEndSec, valleyBonus: 0 }];

  for (let k = 1; k < K; k += 1) {
    const exp = expectedBounds[k];
    const radius = Math.max(0.9, Math.min(2.6, activeDur * 0.18));
    const list: CandidatePoint[] = [{ sec: exp, valleyBonus: 0 }];
    for (const v of valleys) {
      if (Math.abs(v.midSec - exp) <= radius) {
        list.push({ sec: v.midSec, valleyBonus: v.score });
      }
    }
    list.sort((a, b) => a.sec - b.sec);
    candLists[k] = list;
  }

  const dpCost: number[][] = candLists.map((list) => new Array(list.length).fill(Infinity));
  const dpPrev: number[][] = candLists.map((list) => new Array(list.length).fill(-1));
  dpCost[0][0] = 0;

  for (let k = 1; k <= K; k += 1) {
    const expDur = expectedDurs[k - 1];
    const minSeg = Math.max(0.45, expDur * 0.48);
    const maxSeg = Math.max(minSeg + 0.6, expDur * 1.75);

    for (let j = 0; j < candLists[k].length; j += 1) {
      const curCand = candLists[k][j];
      const anchorDrift = (curCand.sec - expectedBounds[k]) / Math.max(1.0, activeDur);

      for (let i = 0; i < candLists[k - 1].length; i += 1) {
        if (!Number.isFinite(dpCost[k - 1][i])) continue;
        const prevSec = candLists[k - 1][i].sec;
        const segDur = curCand.sec - prevSec;
        if (segDur < 0.35) continue;

        const ratio = segDur / Math.max(0.3, expDur);
        let rateCost = Math.pow(ratio - 1, 2) * 14.0;
        if (segDur < minSeg || segDur > maxSeg) {
          rateCost += 25.0;
        }
        const driftCost = anchorDrift * anchorDrift * 18.0;
        const acousticReward = -curCand.valleyBonus * 1.35;

        const total = dpCost[k - 1][i] + rateCost + driftCost + acousticReward;
        if (total < dpCost[k][j]) {
          dpCost[k][j] = total;
          dpPrev[k][j] = i;
        }
      }
    }
  }

  const chosenBounds: number[] = new Array(K + 1);
  let curIdx = 0;
  if (!Number.isFinite(dpCost[K][0])) {
    for (let k = 0; k <= K; k += 1) chosenBounds[k] = expectedBounds[k];
  } else {
    for (let k = K; k >= 0; k -= 1) {
      chosenBounds[k] = candLists[k][curIdx].sec;
      curIdx = dpPrev[k][curIdx];
      if (curIdx < 0) curIdx = 0;
    }
  }

  const result: TimedCaption[] = [];
  for (let i = 0; i < K; i += 1) {
    const startSec = Math.round(chosenBounds[i] * 1000) / 1000;
    const rawEnd = Math.round(chosenBounds[i + 1] * 1000) / 1000;
    const endSec = rawEnd > startSec + 0.1 ? rawEnd : Math.round((startSec + 0.25) * 1000) / 1000;
    result.push({ startSec, endSec, text: cues[i] });
  }
  return result;
}

export function partitionSceneTimings(
  scenes: Array<{ narration: string; anchorPhrase?: string }>,
  captions: TimedCaption[],
  totalDurSec: number
): Array<{ startSec: number; durationSec: number }> {
  const weights = scenes.map((s) => estimateSpokenSyllables(s.narration));
  const totalW = weights.reduce((a, b) => a + b, 0);
  const targetStarts: number[] = [0];
  let accW = 0;
  for (let i = 0; i < scenes.length - 1; i += 1) {
    accW += weights[i];
    targetStarts.push((accW / totalW) * totalDurSec);
  }

  const boundaries: number[] = [0];
  let prevIdx = 0;
  for (let s = 1; s < scenes.length; s += 1) {
    const autoPrefix = scenes[s].narration
      .replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, "")
      .slice(0, 6);
    const prefix = (scenes[s].anchorPhrase ?? autoPrefix).replace(/\s+/g, "");
    const matched = prefix
      ? captions.findIndex(
          (c, idx) => idx > prevIdx && c.text.replace(/\s+/g, "").includes(prefix)
        )
      : -1;
    if (matched > prevIdx) {
      prevIdx = matched;
      boundaries.push(captions[matched].startSec);
      continue;
    }

    const target = targetStarts[s];
    let bestIdx = Math.min(captions.length - 1, prevIdx + 1);
    let bestDist = Infinity;
    for (let c = prevIdx + 1; c < captions.length; c += 1) {
      const dist = Math.abs(captions[c].startSec - target);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = c;
      }
    }
    prevIdx = bestIdx;
    boundaries.push(captions[bestIdx]?.startSec ?? target);
  }
  boundaries.push(totalDurSec);

  return scenes.map((_, s) => ({
    startSec: boundaries[s],
    durationSec: Math.max(2.0, boundaries[s + 1] - boundaries[s]),
  }));
}
