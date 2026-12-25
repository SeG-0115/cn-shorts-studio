import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import type { TimedCaption } from "../types.js";
import { convertAudioToMonoWav } from "./audio-mix.js";
import { alignTextToWavPauses, estimateSpokenSyllables } from "./caption-align.js";
import { buildGeminiPolyphoneStyle, prepareEdgePolyphoneText } from "./polyphone.js";
import { createSeededPrng, encodeMonoWav16 } from "./sfx-synth.js";
import { getWavDurationSec, repairWavByteRate } from "./wav-utils.js";

export type TtsProvider = "edge" | "gemini" | "wav" | "mock";

export interface SynthesizeVoiceOptions {
  provider: TtsProvider;
  text: string;
  outWavPath: string;
  voice?: string;
  rate?: string;
  style?: string;
  customWavPath?: string;
  maxCaptionChars?: number;
  pronunciations?: Record<string, string>;
  keepTogether?: string[];
}

export interface SynthesizeVoiceResult {
  wavPath: string;
  durationSec: number;
  captions: TimedCaption[];
  providerUsed: TtsProvider;
}

function buildMockSpeechLikeWav(text: string, sampleRate = 24000): Buffer {
  const syllables = estimateSpokenSyllables(text);
  const durationSec = Math.max(4.0, Math.min(25.0, syllables * 0.24));
  const totalSamples = Math.round(durationSec * sampleRate);
  const samples = new Float32Array(totalSamples);
  const rand = createSeededPrng(0x4d4f434b);

  // Create speech-like voiced bursts with short clause pauses so RMS ducker & Viterbi aligner work realistically
  const clauses = text.split(/[。！？；，、]/).filter((s) => s.trim().length > 0);
  const segCount = Math.max(1, clauses.length);
  const segLen = Math.floor(totalSamples / segCount);

  for (let s = 0; s < segCount; s += 1) {
    const start = s * segLen;
    const pauseSamples = Math.min(Math.floor(segLen * 0.18), Math.round(0.24 * sampleRate));
    const end = Math.min(totalSamples, start + segLen - pauseSamples);
    const f0 = 210 + (s % 4) * 28;
    for (let i = start; i < end; i += 1) {
      const t = i / sampleRate;
      const local = (i - start) / Math.max(1, end - start);
      const env = Math.sin(Math.PI * local) * (0.65 + 0.35 * Math.sin(2 * Math.PI * 5.2 * t));
      const voiceTone =
        Math.sin(2 * Math.PI * f0 * t) * 0.5 +
        Math.sin(2 * Math.PI * f0 * 2 * t) * 0.25 +
        (rand() * 2 - 1) * 0.04;
      samples[i] = voiceTone * env * 0.55;
    }
  }

  return encodeMonoWav16(samples, sampleRate, 0.72);
}

async function synthesizeEdgeTtsToWav(
  text: string,
  outWavPath: string,
  options: {
    voice?: string;
    rate?: string;
    maxCaptionChars?: number;
    pronunciations?: Record<string, string>;
    keepTogether?: string[];
  }
): Promise<SynthesizeVoiceResult> {
  const voice = options.voice?.trim() || process.env.EDGE_TTS_VOICE?.trim() || "zh-CN-XiaoxiaoNeural";
  const rate = options.rate?.trim() || process.env.EDGE_TTS_RATE?.trim() || "+15%";
  const { ttsText } = prepareEdgePolyphoneText(text, options.pronunciations);

  const tts = new MsEdgeTTS();
  await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3, {
    wordBoundaryEnabled: false,
    sentenceBoundaryEnabled: false,
  });

  const { audioStream } = tts.toStream(ttsText, { rate });
  const chunks: Buffer[] = [];
  await new Promise<void>((resolve, reject) => {
    audioStream.on("data", (chunk: Buffer | Uint8Array) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    audioStream.on("end", () => resolve());
    audioStream.on("close", () => resolve());
    audioStream.on("error", (err: unknown) => reject(err));
  });
  tts.close();

  const mp3Buf = Buffer.concat(chunks);
  if (mp3Buf.length < 256) {
    throw new Error(`Edge TTS returned empty audio (voice=${voice}, rate=${rate})`);
  }

  mkdirSync(path.dirname(path.resolve(outWavPath)), { recursive: true });
  const tmpMp3 = outWavPath.replace(/\.wav$/i, ".raw.mp3");
  writeFileSync(tmpMp3, mp3Buf);
  const wavBuf = await convertAudioToMonoWav(tmpMp3, outWavPath);
  const durationSec = getWavDurationSec(wavBuf);
  const captions = alignTextToWavPauses(
    wavBuf,
    text,
    options.maxCaptionChars ?? 15,
    options.keepTogether
  );
  return { wavPath: outWavPath, durationSec, captions, providerUsed: "edge" };
}

async function synthesizeGeminiTtsToWav(
  text: string,
  outWavPath: string,
  options: {
    voice?: string;
    style?: string;
    maxCaptionChars?: number;
    pronunciations?: Record<string, string>;
    keepTogether?: string[];
  }
): Promise<SynthesizeVoiceResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is required when using --tts gemini (or use --tts edge for free zero-key synthesis).");
  }

  const model = process.env.GEMINI_TTS_MODEL?.trim() || "gemini-3.8-flash-tts";
  const voice = options.voice?.trim() || process.env.GEMINI_TTS_VOICE?.trim() || "Fola";
  const style = buildGeminiPolyphoneStyle(
    text,
    options.style?.trim() || "清晰利落、节奏紧凑的中文科技短视频主播，标准普通话。",
    options.pronunciations
  );

  const client = new GoogleGenAI({
    apiKey,
    httpOptions: { apiVersion: "v1beta", timeout: 120_000 },
  });

  const interaction = await client.interactions.create({
    model,
    input: [
      {
        type: "user_input",
        content: [
          {
            type: "text",
            text,
            annotations: [{ type: "speech_metadata", style }],
          },
        ],
      },
    ],
    response_format: { type: "audio" },
    generation_config: { speech_config: [{ voice }] },
  });

  const audioData = interaction.output_audio?.data;
  if (!audioData) {
    throw new Error(`Gemini TTS returned no audio data (model=${model}, voice=${voice})`);
  }

  const rawBuf = Buffer.from(audioData, "base64");
  mkdirSync(path.dirname(path.resolve(outWavPath)), { recursive: true });
  writeFileSync(outWavPath, rawBuf);
  const wavBuf = repairWavByteRate(outWavPath);
  const durationSec = getWavDurationSec(wavBuf);
  const captions = alignTextToWavPauses(
    wavBuf,
    text,
    options.maxCaptionChars ?? 15,
    options.keepTogether
  );
  return { wavPath: outWavPath, durationSec, captions, providerUsed: "gemini" };
}

export async function synthesizeVoiceTrack(options: SynthesizeVoiceOptions): Promise<SynthesizeVoiceResult> {
  mkdirSync(path.dirname(path.resolve(options.outWavPath)), { recursive: true });

  if (options.provider === "wav") {
    if (!options.customWavPath || !existsSync(options.customWavPath)) {
      throw new Error(`Custom WAV file not found: ${options.customWavPath ?? "(empty)"}`);
    }
    if (options.customWavPath.toLowerCase().endsWith(".wav")) {
      copyFileSync(options.customWavPath, options.outWavPath);
      const wavBuf = repairWavByteRate(options.outWavPath);
      return {
        wavPath: options.outWavPath,
        durationSec: getWavDurationSec(wavBuf),
        captions: alignTextToWavPauses(
          wavBuf,
          options.text,
          options.maxCaptionChars ?? 15,
          options.keepTogether
        ),
        providerUsed: "wav",
      };
    }
    const wavBuf = await convertAudioToMonoWav(options.customWavPath, options.outWavPath);
    return {
      wavPath: options.outWavPath,
      durationSec: getWavDurationSec(wavBuf),
      captions: alignTextToWavPauses(
        wavBuf,
        options.text,
        options.maxCaptionChars ?? 15,
        options.keepTogether
      ),
      providerUsed: "wav",
    };
  }

  if (options.provider === "mock") {
    const wavBuf = buildMockSpeechLikeWav(options.text);
    writeFileSync(options.outWavPath, wavBuf);
    return {
      wavPath: options.outWavPath,
      durationSec: getWavDurationSec(wavBuf),
      captions: alignTextToWavPauses(
        wavBuf,
        options.text,
        options.maxCaptionChars ?? 15,
        options.keepTogether
      ),
      providerUsed: "mock",
    };
  }

  if (options.provider === "gemini") {
    return synthesizeGeminiTtsToWav(options.text, options.outWavPath, options);
  }

  // Default: free zero-key Edge TTS
  return synthesizeEdgeTtsToWav(options.text, options.outWavPath, options);
}
