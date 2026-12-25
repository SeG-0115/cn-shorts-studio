import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface FfmpegFilterCapabilities {
  adelay: boolean;
  apad: boolean;
  volume: boolean;
  amix: boolean;
  loudnorm: boolean;
  silencedetect: boolean;
  sidechaincompress: boolean;
  afade: boolean;
  ebur128: boolean;
  volumedetect: boolean;
  blackdetect: boolean;
  freezedetect: boolean;
}

export interface MediaBinaries {
  ffmpegPath: string;
  ffprobePath: string;
  source: "path" | "remotion-bundled";
  capabilities: FfmpegFilterCapabilities;
}

export interface ParsedWavPcm {
  sampleRate: number;
  numChannels: number;
  bitsPerSample: number;
  durationSec: number;
  samples: Float32Array;
  monoSamples: Float32Array;
}

export interface VoiceRmsEnvelopeOptions {
  frameMs?: number;
  attackMs?: number;
  releaseMs?: number;
  voiceThreshold?: number;
  duckedGain?: number;
  unduckedGain?: number;
}

export interface VoiceRmsEnvelope {
  frameMs: number;
  sampleRate: number;
  rmsValues: number[];
  activityEnvelope: number[];
  gainCurve: number[];
  voicedFrameRatio: number;
}

export interface DuckBgmOptions extends VoiceRmsEnvelopeOptions {
  voiceWav: Buffer | string;
  bgmWav: Buffer | string;
  outPath?: string;
  fadeInSec?: number;
  fadeOutSec?: number;
  loopBgm?: boolean;
}

export interface DuckBgmResult {
  wavBuffer: Buffer;
  sampleRate: number;
  numChannels: number;
  durationSec: number;
  envelope: VoiceRmsEnvelope;
  stats: {
    voicedFrameRatio: number;
    avgGainVoiced: number;
    avgGainUnvoiced: number;
  };
}

export interface SfxCueInput {
  file: string;
  atSec: number;
  volume?: number;
}

export interface MixVoiceBgmSfxOptions {
  voicePath: string;
  bgmPath?: string;
  sfxCues?: SfxCueInput[];
  outPath: string;
  muxVideoPath?: string;
  muxOutPath?: string;
  ducking?: VoiceRmsEnvelopeOptions & {
    fadeInSec?: number;
    fadeOutSec?: number;
    loopBgm?: boolean;
  };
  targetLufs?: number;
  targetTp?: number;
  targetLra?: number;
}

export interface LoudnormStats {
  inputI: number;
  inputTp: number;
  inputLra: number;
  inputThresh: number;
  outputI?: number;
  outputTp?: number;
  outputLra?: number;
  outputThresh?: number;
  targetOffset: number;
}

export interface MixResult {
  outPath: string;
  muxOutPath?: string;
  binarySource: MediaBinaries["source"];
  duckingStats?: DuckBgmResult["stats"];
  loudness: LoudnormStats | null;
}

export interface SilenceInterval {
  startSec: number;
  endSec: number | null;
  durationSec: number | null;
}

export interface MediaQaReport {
  filePath: string;
  binarySource: MediaBinaries["source"];
  passed: boolean;
  errors: string[];
  warnings: string[];
  format: {
    formatName: string;
    durationSec: number;
    sizeBytes: number;
    bitRate: number;
  };
  videoStream?: {
    codec: string;
    width: number;
    height: number;
    fps: number;
    pixFmt: string;
  };
  audioStream?: {
    codec: string;
    sampleRate: number;
    channels: number;
    bitRate: number;
  };
  silenceSegments: SilenceInterval[];
  loudness: {
    integratedLufs: number | null;
    truePeakDbtp: number | null;
    lra: number | null;
  };
  extended?: {
    ebur128Summary?: string;
    meanVolumeDb?: number;
    maxVolumeDb?: number;
    blackFramesDetected?: number;
    freezeFramesDetected?: number;
  };
}

let cachedBinaries: MediaBinaries | null = null;

async function findExecutableInPath(name: string): Promise<string | null> {
  const checker = process.platform === "win32" ? "where.exe" : "which";
  try {
    const { stdout } = await execFileAsync(checker, [name], { timeout: 4000 });
    const first = stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0 && existsSync(line));
    return first ?? null;
  } catch {
    return null;
  }
}

function getRemotionBundledBinaries(): { ffmpegPath: string; ffprobePath: string } | null {
  const remotionDir = path.resolve(process.cwd(), "node_modules", "@remotion");
  if (!existsSync(remotionDir)) return null;
  const exeSuffix = process.platform === "win32" ? ".exe" : "";
  for (const entry of readdirSync(remotionDir)) {
    if (!entry.startsWith("compositor-")) continue;
    const ffmpegPath = path.join(remotionDir, entry, `ffmpeg${exeSuffix}`);
    const ffprobePath = path.join(remotionDir, entry, `ffprobe${exeSuffix}`);
    if (existsSync(ffmpegPath) && existsSync(ffprobePath)) {
      return { ffmpegPath, ffprobePath };
    }
  }
  return null;
}

async function detectFilterCapabilities(ffmpegPath: string): Promise<FfmpegFilterCapabilities> {
  const caps: FfmpegFilterCapabilities = {
    adelay: false,
    apad: false,
    volume: false,
    amix: false,
    loudnorm: false,
    silencedetect: false,
    sidechaincompress: false,
    afade: false,
    ebur128: false,
    volumedetect: false,
    blackdetect: false,
    freezedetect: false,
  };

  try {
    const { stdout, stderr } = await execFileAsync(ffmpegPath, ["-hide_banner", "-filters"], {
      timeout: 6000,
    });
    const combined = `${stdout}\n${stderr}`;
    for (const key of Object.keys(caps) as Array<keyof FfmpegFilterCapabilities>) {
      caps[key] = new RegExp(`\\s${key}\\s`).test(combined);
    }
  } catch {
    // Keep conservative false defaults
  }
  return caps;
}

export async function resolveMediaBinaries(forceRefresh = false): Promise<MediaBinaries> {
  if (cachedBinaries && !forceRefresh) return cachedBinaries;

  const pathFfmpeg = await findExecutableInPath("ffmpeg");
  const pathFfprobe = await findExecutableInPath("ffprobe");

  let ffmpegPath = "";
  let ffprobePath = "";
  let source: MediaBinaries["source"] = "remotion-bundled";

  if (pathFfmpeg && pathFfprobe) {
    ffmpegPath = pathFfmpeg;
    ffprobePath = pathFfprobe;
    source = "path";
  } else {
    const bundled = getRemotionBundledBinaries();
    if (!bundled) {
      throw new Error(
        "Unable to find ffmpeg/ffprobe in PATH or Remotion compositor bundle. Install FFmpeg or run npm install."
      );
    }
    ffmpegPath = bundled.ffmpegPath;
    ffprobePath = bundled.ffprobePath;
    source = "remotion-bundled";
  }

  const capabilities = await detectFilterCapabilities(ffmpegPath);
  cachedBinaries = { ffmpegPath, ffprobePath, source, capabilities };
  return cachedBinaries;
}

export function parseWavPcm(buf: Buffer): ParsedWavPcm {
  if (buf.length < 44) throw new Error(`Invalid WAV: too short (${buf.length} bytes)`);
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("Invalid WAV: missing RIFF/WAVE header");
  }

  let offset = 12;
  let audioFormat = 0;
  let numChannels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataStart = -1;
  let dataSize = 0;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString("ascii", offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const payloadStart = offset + 8;

    if (chunkId === "fmt " && payloadStart + 16 <= buf.length) {
      audioFormat = buf.readUInt16LE(payloadStart);
      numChannels = buf.readUInt16LE(payloadStart + 2);
      sampleRate = buf.readUInt32LE(payloadStart + 4);
      bitsPerSample = buf.readUInt16LE(payloadStart + 14);
    } else if (chunkId === "data") {
      dataStart = payloadStart;
      const remaining = buf.length - payloadStart;
      dataSize = chunkSize > 0 && chunkSize <= remaining ? chunkSize : remaining;
      break;
    }
    offset = payloadStart + chunkSize + (chunkSize % 2);
  }

  if (audioFormat !== 1 || bitsPerSample !== 16) {
    throw new Error(`Only 16-bit PCM WAV supported (got format=${audioFormat}, bits=${bitsPerSample})`);
  }
  if (sampleRate <= 0 || numChannels <= 0 || dataStart < 0) {
    throw new Error("WAV file missing fmt or data chunk");
  }

  const bytesPerSample = bitsPerSample / 8;
  const totalSampleFrames = Math.floor(dataSize / (numChannels * bytesPerSample));
  const samples = new Float32Array(totalSampleFrames * numChannels);
  const monoSamples = new Float32Array(totalSampleFrames);

  for (let i = 0; i < totalSampleFrames; i += 1) {
    let monoAcc = 0;
    for (let ch = 0; ch < numChannels; ch += 1) {
      const bytePos = dataStart + (i * numChannels + ch) * 2;
      const val = buf.readInt16LE(bytePos) / 32768;
      samples[i * numChannels + ch] = val;
      monoAcc += val;
    }
    monoSamples[i] = monoAcc / numChannels;
  }

  return {
    sampleRate,
    numChannels,
    bitsPerSample,
    durationSec: totalSampleFrames / sampleRate,
    samples,
    monoSamples,
  };
}

export function encodeWavPcm(samples: Float32Array, sampleRate: number, numChannels = 1): Buffer {
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const dataSize = samples.length * bytesPerSample;
  const byteRate = sampleRate * numChannels * bytesPerSample;
  const blockAlign = numChannels * bytesPerSample;

  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(numChannels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(byteRate, 28);
  buf.writeUInt16LE(blockAlign, 32);
  buf.writeUInt16LE(bitsPerSample, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-0.999, Math.min(0.999, samples[i]));
    buf.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  return buf;
}

export function computeVoiceRmsEnvelope(
  voiceInput: Buffer | ParsedWavPcm,
  options: VoiceRmsEnvelopeOptions = {}
): VoiceRmsEnvelope {
  const parsed = Buffer.isBuffer(voiceInput) ? parseWavPcm(voiceInput) : voiceInput;
  const frameMs = Math.max(5, options.frameMs ?? 20);
  const attackMs = Math.max(1, options.attackMs ?? 20);
  const releaseMs = Math.max(10, options.releaseMs ?? 350);
  const voiceThreshold = options.voiceThreshold ?? 0.02;
  const duckedGain = options.duckedGain ?? 0.15;
  const unduckedGain = options.unduckedGain ?? 0.45;

  const frameSize = Math.max(1, Math.round((parsed.sampleRate * frameMs) / 1000));
  const frameCount = Math.max(1, Math.ceil(parsed.monoSamples.length / frameSize));

  const rmsValues: number[] = new Array(frameCount);
  const activityEnvelope: number[] = new Array(frameCount);
  const gainCurve: number[] = new Array(frameCount);

  const attackCoeff = Math.exp(-frameMs / attackMs);
  const releaseCoeff = Math.exp(-frameMs / releaseMs);

  let smoothActivity = 0;
  let voicedCount = 0;

  for (let f = 0; f < frameCount; f += 1) {
    const start = f * frameSize;
    const end = Math.min(parsed.monoSamples.length, start + frameSize);
    let sumSq = 0;
    for (let i = start; i < end; i += 1) {
      const s = parsed.monoSamples[i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start));
    rmsValues[f] = rms;

    const target =
      rms <= voiceThreshold * 0.6
        ? 0
        : rms >= voiceThreshold * 1.4
          ? 1
          : (rms - voiceThreshold * 0.6) / (voiceThreshold * 0.8);

    if (target > smoothActivity) {
      smoothActivity = attackCoeff * smoothActivity + (1 - attackCoeff) * target;
    } else {
      smoothActivity = releaseCoeff * smoothActivity + (1 - releaseCoeff) * target;
    }

    activityEnvelope[f] = smoothActivity;
    gainCurve[f] = unduckedGain + (duckedGain - unduckedGain) * smoothActivity;

    if (rms >= voiceThreshold) voicedCount += 1;
  }

  return {
    frameMs,
    sampleRate: parsed.sampleRate,
    rmsValues,
    activityEnvelope,
    gainCurve,
    voicedFrameRatio: voicedCount / frameCount,
  };
}

function resampleInterleavedLinear(
  samples: Float32Array,
  numChannels: number,
  fromRate: number,
  toRate: number
): Float32Array {
  if (fromRate === toRate) return samples;
  const fromFrames = Math.floor(samples.length / numChannels);
  const toFrames = Math.max(1, Math.round((fromFrames * toRate) / fromRate));
  const out = new Float32Array(toFrames * numChannels);
  const ratio = fromFrames / toFrames;

  for (let i = 0; i < toFrames; i += 1) {
    const srcPos = i * ratio;
    const idx0 = Math.min(fromFrames - 1, Math.floor(srcPos));
    const idx1 = Math.min(fromFrames - 1, idx0 + 1);
    const frac = srcPos - idx0;
    for (let ch = 0; ch < numChannels; ch += 1) {
      const v0 = samples[idx0 * numChannels + ch];
      const v1 = samples[idx1 * numChannels + ch];
      out[i * numChannels + ch] = v0 + (v1 - v0) * frac;
    }
  }
  return out;
}

export async function convertAudioToMonoWav(inputPath: string, outPath: string): Promise<Buffer> {
  const { ffmpegPath } = await resolveMediaBinaries();
  mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  await execFileAsync(
    ffmpegPath,
    [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      path.resolve(inputPath),
      "-ar",
      "24000",
      "-ac",
      "1",
      "-c:a",
      "pcm_s16le",
      path.resolve(outPath),
    ],
    { timeout: 60_000 }
  );
  return readFileSync(path.resolve(outPath));
}

async function loadInputAsWavBuffer(input: Buffer | string): Promise<Buffer> {
  if (Buffer.isBuffer(input)) return input;
  const abs = path.resolve(input);
  if (abs.toLowerCase().endsWith(".wav")) {
    const raw = readFileSync(abs);
    try {
      parseWavPcm(raw);
      return raw;
    } catch {
      // Fallback to ffmpeg decode
    }
  }
  const tempDir = mkdtempSync(path.join(tmpdir(), "cnshorts-wavnorm-"));
  try {
    return await convertAudioToMonoWav(abs, path.join(tempDir, "norm.wav"));
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

export async function duckBgmByVoiceWav(options: DuckBgmOptions): Promise<DuckBgmResult> {
  const voiceBuf = await loadInputAsWavBuffer(options.voiceWav);
  const bgmBuf = await loadInputAsWavBuffer(options.bgmWav);

  const voicePcm = parseWavPcm(voiceBuf);
  const bgmRaw = parseWavPcm(bgmBuf);

  const targetRate = voicePcm.sampleRate;
  const outChannels = bgmRaw.numChannels;
  const bgmResampled = resampleInterleavedLinear(
    bgmRaw.samples,
    bgmRaw.numChannels,
    bgmRaw.sampleRate,
    targetRate
  );
  const bgmSourceFrames = Math.max(1, Math.floor(bgmResampled.length / outChannels));

  const envelope = computeVoiceRmsEnvelope(voicePcm, options);
  const totalFrames = voicePcm.monoSamples.length;
  const frameSamples = Math.max(1, Math.round((targetRate * envelope.frameMs) / 1000));

  const fadeInSec = Math.max(0, options.fadeInSec ?? 1.0);
  const fadeOutSec = Math.max(0, options.fadeOutSec ?? 1.8);
  const fadeInSamples = Math.round(fadeInSec * targetRate);
  const fadeOutSamples = Math.round(fadeOutSec * targetRate);
  const loopBgm = options.loopBgm ?? true;

  const outSamples = new Float32Array(totalFrames * outChannels);
  let voicedGainSum = 0;
  let voicedSampleCount = 0;
  let unvoicedGainSum = 0;
  let unvoicedSampleCount = 0;
  const voiceThreshold = options.voiceThreshold ?? 0.02;

  for (let i = 0; i < totalFrames; i += 1) {
    const exactFrame = i / frameSamples;
    const f0 = Math.min(envelope.gainCurve.length - 1, Math.floor(exactFrame));
    const f1 = Math.min(envelope.gainCurve.length - 1, f0 + 1);
    const frac = exactFrame - f0;
    const duckGain =
      envelope.gainCurve[f0] + (envelope.gainCurve[f1] - envelope.gainCurve[f0]) * frac;

    let fadeEnv = 1;
    if (fadeInSamples > 0 && i < fadeInSamples) {
      fadeEnv *= 0.5 * (1 - Math.cos((Math.PI * i) / fadeInSamples));
    }
    const distFromEnd = totalFrames - 1 - i;
    if (fadeOutSamples > 0 && distFromEnd < fadeOutSamples) {
      fadeEnv *= 0.5 * (1 - Math.cos((Math.PI * distFromEnd) / fadeOutSamples));
    }

    const combinedGain = duckGain * fadeEnv;
    const isVoiced = envelope.rmsValues[f0] >= voiceThreshold;
    if (isVoiced) {
      voicedGainSum += duckGain;
      voicedSampleCount += 1;
    } else {
      unvoicedGainSum += duckGain;
      unvoicedSampleCount += 1;
    }

    const srcFrame = loopBgm ? i % bgmSourceFrames : i;
    for (let ch = 0; ch < outChannels; ch += 1) {
      const sampleVal = srcFrame < bgmSourceFrames ? bgmResampled[srcFrame * outChannels + ch] : 0;
      outSamples[i * outChannels + ch] = sampleVal * combinedGain;
    }
  }

  const wavBuffer = encodeWavPcm(outSamples, targetRate, outChannels);
  if (options.outPath) {
    mkdirSync(path.dirname(path.resolve(options.outPath)), { recursive: true });
    writeFileSync(options.outPath, wavBuffer);
  }

  return {
    wavBuffer,
    sampleRate: targetRate,
    numChannels: outChannels,
    durationSec: totalFrames / targetRate,
    envelope,
    stats: {
      voicedFrameRatio: envelope.voicedFrameRatio,
      avgGainVoiced: voicedSampleCount > 0 ? voicedGainSum / voicedSampleCount : options.duckedGain ?? 0.15,
      avgGainUnvoiced:
        unvoicedSampleCount > 0 ? unvoicedGainSum / unvoicedSampleCount : options.unduckedGain ?? 0.45,
    },
  };
}

function parseLoudnormJsonFromStderr(stderr: string): LoudnormStats | null {
  const matches = stderr.match(/\{[\s\S]*?"input_i"[\s\S]*?\}/g);
  if (!matches || matches.length === 0) return null;
  try {
    const raw = JSON.parse(matches[matches.length - 1]) as Record<string, string>;
    const inputI = Number(raw.input_i);
    const inputTp = Number(raw.input_tp);
    if (!Number.isFinite(inputI) || !Number.isFinite(inputTp)) return null;
    return {
      inputI,
      inputTp,
      inputLra: Number.isFinite(Number(raw.input_lra)) ? Number(raw.input_lra) : 0,
      inputThresh: Number.isFinite(Number(raw.input_thresh)) ? Number(raw.input_thresh) : -70,
      outputI: Number.isFinite(Number(raw.output_i)) ? Number(raw.output_i) : undefined,
      outputTp: Number.isFinite(Number(raw.output_tp)) ? Number(raw.output_tp) : undefined,
      outputLra: Number.isFinite(Number(raw.output_lra)) ? Number(raw.output_lra) : undefined,
      outputThresh: Number.isFinite(Number(raw.output_thresh)) ? Number(raw.output_thresh) : undefined,
      targetOffset: Number.isFinite(Number(raw.target_offset)) ? Number(raw.target_offset) : 0,
    };
  } catch {
    return null;
  }
}

export async function mixVoiceBgmAndSfx(options: MixVoiceBgmSfxOptions): Promise<MixResult> {
  const { ffmpegPath, source } = await resolveMediaBinaries();
  const targetLufs = options.targetLufs ?? -14;
  const targetTp = options.targetTp ?? -1.5;
  const targetLra = options.targetLra ?? 11;

  const absVoice = path.resolve(options.voicePath);
  const absOut = path.resolve(options.outPath);
  mkdirSync(path.dirname(absOut), { recursive: true });

  const workDir = mkdtempSync(path.join(tmpdir(), "cnshorts-mix-"));
  try {
    const inputs: string[] = [absVoice];
    const filterChains: string[] = ["[0:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=1.0[vo]"];
    const mixLabels: string[] = ["[vo]"];

    let duckingStats: DuckBgmResult["stats"] | undefined;
    if (options.bgmPath) {
      const duckedPath = path.join(workDir, "bgm-ducked.wav");
      const duckRes = await duckBgmByVoiceWav({
        voiceWav: absVoice,
        bgmWav: path.resolve(options.bgmPath),
        outPath: duckedPath,
        ...options.ducking,
      });
      duckingStats = duckRes.stats;
      const idx = inputs.length;
      inputs.push(duckedPath);
      filterChains.push(`[${idx}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=1.0[bgm]`);
      mixLabels.push("[bgm]");
    }

    const sfxCues = options.sfxCues ?? [];
    for (let i = 0; i < sfxCues.length; i += 1) {
      const cue = sfxCues[i];
      if (!existsSync(cue.file)) continue;
      const idx = inputs.length;
      inputs.push(path.resolve(cue.file));
      const delayMs = Math.max(0, Math.round(cue.atSec * 1000));
      const vol = cue.volume ?? 0.85;
      const label = `sfx${i}`;
      filterChains.push(
        `[${idx}:a]aformat=sample_rates=48000:channel_layouts=stereo,adelay=delays=${delayMs}:all=1,volume=${vol},apad[${label}]`
      );
      mixLabels.push(`[${label}]`);
    }

    const rawMixWav = path.join(workDir, "raw-mix.wav");
    if (inputs.length === 1) {
      filterChains.push("[vo]acopy[rawmix]");
    } else {
      filterChains.push(`${mixLabels.join("")}amix=inputs=${mixLabels.length}:duration=first:normalize=0[rawmix]`);
    }

    const inputArgs = inputs.flatMap((file) => ["-i", file]);
    await execFileAsync(
      ffmpegPath,
      [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        ...inputArgs,
        "-filter_complex",
        filterChains.join(";"),
        "-map",
        "[rawmix]",
        "-ar",
        "48000",
        "-ac",
        "2",
        "-c:a",
        "pcm_s16le",
        rawMixWav,
      ],
      { timeout: 120_000 }
    );

    const pass1 = await execFileAsync(
      ffmpegPath,
      [
        "-hide_banner",
        "-i",
        rawMixWav,
        "-af",
        `loudnorm=I=${targetLufs}:TP=${targetTp}:LRA=${targetLra}:print_format=json`,
        "-vn",
        "-f",
        "null",
        "-",
      ],
      { timeout: 120_000 }
    );
    const measured = parseLoudnormJsonFromStderr(pass1.stderr);

    const loudnormFilter =
      measured && Number.isFinite(measured.inputI) && measured.inputI > -65
        ? `loudnorm=I=${targetLufs}:TP=${targetTp}:LRA=${targetLra}:measured_I=${measured.inputI}:measured_TP=${measured.inputTp}:measured_LRA=${measured.inputLra}:measured_thresh=${measured.inputThresh}:offset=${measured.targetOffset}:linear=true:print_format=json`
        : `loudnorm=I=${targetLufs}:TP=${targetTp}:LRA=${targetLra}:print_format=json`;

    const ext = path.extname(absOut).toLowerCase();
    const codecArgs =
      ext === ".wav"
        ? ["-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le"]
        : ext === ".mp3"
          ? ["-ar", "48000", "-ac", "2", "-c:a", "libmp3lame", "-b:a", "192k"]
          : ["-ar", "48000", "-ac", "2", "-c:a", "aac", "-b:a", "192k"];

    const pass2 = await execFileAsync(
      ffmpegPath,
      ["-y", "-hide_banner", "-i", rawMixWav, "-af", loudnormFilter, ...codecArgs, absOut],
      { timeout: 120_000 }
    );
    const finalLoudness = parseLoudnormJsonFromStderr(pass2.stderr) ?? measured;

    let muxOutPath: string | undefined;
    if (options.muxVideoPath) {
      const absVideo = path.resolve(options.muxVideoPath);
      const absMuxOut = path.resolve(options.muxOutPath ?? absVideo.replace(/\.mp4$/i, ".mixed.mp4"));
      mkdirSync(path.dirname(absMuxOut), { recursive: true });
      await execFileAsync(
        ffmpegPath,
        [
          "-y",
          "-hide_banner",
          "-loglevel",
          "error",
          "-i",
          absVideo,
          "-i",
          absOut,
          "-map",
          "0:v:0",
          "-map",
          "1:a:0",
          "-c:v",
          "copy",
          "-c:a",
          "aac",
          "-b:a",
          "192k",
          "-movflags",
          "+faststart",
          "-shortest",
          absMuxOut,
        ],
        { timeout: 120_000 }
      );
      muxOutPath = absMuxOut;
    }

    return {
      outPath: absOut,
      muxOutPath,
      binarySource: source,
      duckingStats,
      loudness: finalLoudness,
    };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

function parseFpsRatio(raw?: string): number {
  if (!raw) return 0;
  const parts = raw.split("/");
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    return den > 0 ? Math.round((num / den) * 100) / 100 : 0;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseSilenceIntervals(stderr: string): SilenceInterval[] {
  const intervals: SilenceInterval[] = [];
  let pendingStart: number | null = null;
  for (const line of stderr.split(/\r?\n/)) {
    const startMatch = line.match(/silence_start:\s*([0-9.]+)/);
    if (startMatch) {
      pendingStart = Number(startMatch[1]);
      continue;
    }
    const endMatch = line.match(/silence_end:\s*([0-9.]+)\s*\|\s*silence_duration:\s*([0-9.]+)/);
    if (endMatch) {
      intervals.push({
        startSec: pendingStart ?? Number(endMatch[1]) - Number(endMatch[2]),
        endSec: Number(endMatch[1]),
        durationSec: Number(endMatch[2]),
      });
      pendingStart = null;
    }
  }
  if (pendingStart !== null) {
    intervals.push({ startSec: pendingStart, endSec: null, durationSec: null });
  }
  return intervals;
}

export async function probeMediaQa(
  filePath: string,
  expectations: {
    expectWidth?: number;
    expectHeight?: number;
    expectFps?: number;
    silenceThresholdDb?: number;
    minSilenceSec?: number;
  } = {}
): Promise<MediaQaReport> {
  const absPath = path.resolve(filePath);
  if (!existsSync(absPath)) throw new Error(`QA target file does not exist: ${absPath}`);

  const { ffmpegPath, ffprobePath, source, capabilities } = await resolveMediaBinaries();
  const errors: string[] = [];
  const warnings: string[] = [];

  const { stdout: probeStdout } = await execFileAsync(
    ffprobePath,
    ["-v", "error", "-show_format", "-show_streams", "-of", "json", absPath],
    { timeout: 30_000 }
  );
  const probeData = JSON.parse(probeStdout) as {
    format?: { format_name?: string; duration?: string; size?: string; bit_rate?: string };
    streams?: Array<Record<string, unknown>>;
  };

  const format = {
    formatName: String(probeData.format?.format_name ?? "unknown"),
    durationSec: Number(probeData.format?.duration ?? 0),
    sizeBytes: Number(probeData.format?.size ?? 0),
    bitRate: Number(probeData.format?.bit_rate ?? 0),
  };

  const streams = probeData.streams ?? [];
  const vRaw = streams.find((s) => s.codec_type === "video");
  const aRaw = streams.find((s) => s.codec_type === "audio");

  const videoStream = vRaw
    ? {
        codec: String(vRaw.codec_name ?? ""),
        width: Number(vRaw.width ?? 0),
        height: Number(vRaw.height ?? 0),
        fps: parseFpsRatio(String(vRaw.avg_frame_rate ?? vRaw.r_frame_rate ?? "0")),
        pixFmt: String(vRaw.pix_fmt ?? ""),
      }
    : undefined;

  const audioStream = aRaw
    ? {
        codec: String(aRaw.codec_name ?? ""),
        sampleRate: Number(aRaw.sample_rate ?? 0),
        channels: Number(aRaw.channels ?? 0),
        bitRate: Number(aRaw.bit_rate ?? 0),
      }
    : undefined;

  if (videoStream) {
    if (videoStream.pixFmt && !["yuv420p", "yuvj420p"].includes(videoStream.pixFmt)) {
      errors.push(`Pixel format is ${videoStream.pixFmt}, expected yuv420p/yuvj420p`);
    }
    if (expectations.expectWidth && videoStream.width !== expectations.expectWidth) {
      errors.push(`Width ${videoStream.width} !== expected ${expectations.expectWidth}`);
    }
    if (expectations.expectHeight && videoStream.height !== expectations.expectHeight) {
      errors.push(`Height ${videoStream.height} !== expected ${expectations.expectHeight}`);
    }
    if (expectations.expectFps && Math.abs(videoStream.fps - expectations.expectFps) > 0.5) {
      warnings.push(`FPS ${videoStream.fps} differs from expected ${expectations.expectFps}`);
    }
  }

  let silenceSegments: SilenceInterval[] = [];
  let integratedLufs: number | null = null;
  let truePeakDbtp: number | null = null;
  let lra: number | null = null;
  const extended: MediaQaReport["extended"] = {};

  if (audioStream) {
    const noiseDb = expectations.silenceThresholdDb ?? -40;
    const minSil = expectations.minSilenceSec ?? 1.5;

    if (capabilities.silencedetect) {
      const silRes = await execFileAsync(
        ffmpegPath,
        ["-hide_banner", "-i", absPath, "-af", `silencedetect=noise=${noiseDb}dB:d=${minSil}`, "-vn", "-f", "null", "-"],
        { timeout: 60_000 }
      );
      silenceSegments = parseSilenceIntervals(silRes.stderr);
      if (silenceSegments.length > 0 && format.durationSec > 2) {
        warnings.push(`Detected ${silenceSegments.length} silence interval(s) >= ${minSil}s`);
      }
    }

    if (capabilities.loudnorm) {
      const lnRes = await execFileAsync(
        ffmpegPath,
        ["-hide_banner", "-i", absPath, "-af", "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json", "-vn", "-f", "null", "-"],
        { timeout: 60_000 }
      );
      const ln = parseLoudnormJsonFromStderr(lnRes.stderr);
      if (ln) {
        integratedLufs = ln.inputI;
        truePeakDbtp = ln.inputTp;
        lra = ln.inputLra;
        if (ln.inputTp > -0.5) warnings.push(`True peak ${ln.inputTp} dBTP near clipping`);
      }
    }

    if (capabilities.blackdetect && videoStream) {
      const bdRes = await execFileAsync(
        ffmpegPath,
        ["-hide_banner", "-i", absPath, "-vf", "blackdetect=d=0.5:pix_th=0.10", "-an", "-f", "null", "-"],
        { timeout: 60_000 }
      );
      const hits = bdRes.stderr.match(/black_start:/g);
      extended.blackFramesDetected = hits ? hits.length : 0;
      if (extended.blackFramesDetected > 0) {
        warnings.push(`Detected ${extended.blackFramesDetected} black segment(s) >= 0.5s`);
      }
    }
  } else {
    warnings.push("No audio stream found");
  }

  return {
    filePath: absPath,
    binarySource: source,
    passed: errors.length === 0,
    errors,
    warnings,
    format,
    videoStream,
    audioStream,
    silenceSegments,
    loudness: { integratedLufs, truePeakDbtp, lra },
    extended: Object.keys(extended).length > 0 ? extended : undefined,
  };
}
