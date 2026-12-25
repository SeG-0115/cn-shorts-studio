import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

export const SFX_PRESETS = [
  "whoosh",
  "pop",
  "tick",
  "impact",
  "chime",
  "keyclick",
] as const;

export type SfxPreset = (typeof SFX_PRESETS)[number];

export interface SfxSynthOptions {
  sampleRate?: number;
  /** Peak normalized amplitude in (0, 0.92]; defaults to 0.86 (< 0 dBFS, zero clipping). */
  peak?: number;
  seed?: number;
  durationSec?: number;
}

const DEFAULT_SAMPLE_RATE = 24000;
const DEFAULT_PEAK = 0.86;
const MAX_SAFE_PEAK = 0.92;

const PRESET_DEFAULTS: Record<SfxPreset, { durationSec: number; seed: number }> = {
  whoosh: { durationSec: 0.36, seed: 0x57484f4f },
  pop: { durationSec: 0.09, seed: 0x504f5021 },
  tick: { durationSec: 0.045, seed: 0x5449434b },
  impact: { durationSec: 0.42, seed: 0x494d5041 },
  chime: { durationSec: 0.48, seed: 0x4348494d },
  keyclick: { durationSec: 0.032, seed: 0x4b455943 },
};

export function createSeededPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function encodeMonoWav16(
  samples: Float32Array,
  sampleRate = DEFAULT_SAMPLE_RATE,
  peakLimit = DEFAULT_PEAK
): Buffer {
  const safePeak = Math.min(MAX_SAFE_PEAK, Math.max(0.05, peakLimit));
  let maxAbs = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const abs = Math.abs(samples[i]);
    if (abs > maxAbs) maxAbs = abs;
  }

  const gain = maxAbs > 1e-8 ? safePeak / maxAbs : 0;
  const numChannels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const dataSize = samples.length * numChannels * bytesPerSample;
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
    const scaled = Math.max(-0.99, Math.min(0.99, samples[i] * gain));
    buf.writeInt16LE(Math.round(scaled * 32767), 44 + i * 2);
  }

  return buf;
}

function renderWhoosh(totalSamples: number, sampleRate: number, rand: () => number): Float32Array {
  const out = new Float32Array(totalSamples);
  let lpState = 0;
  let pink0 = 0;
  let pink1 = 0;
  let pink2 = 0;
  let phase = 0;

  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / sampleRate;
    const progress = i / Math.max(1, totalSamples - 1);
    const white = rand() * 2 - 1;
    pink0 = 0.99765 * pink0 + white * 0.099046;
    pink1 = 0.963 * pink1 + white * 0.2965164;
    pink2 = 0.57 * pink2 + white * 1.0526913;
    const pink = (pink0 + pink1 + pink2 + white * 0.1848) * 0.22;

    const cutoffHz =
      progress < 0.45
        ? 240 + 3200 * Math.pow(progress / 0.45, 1.4)
        : 3440 * Math.pow(1 - (progress - 0.45) / 0.55, 1.6) + 220;
    const rc = 1 / (2 * Math.PI * cutoffHz);
    const alpha = (1 / sampleRate) / (rc + 1 / sampleRate);
    lpState = lpState + alpha * (pink - lpState);

    const subFreq = 95 + 140 * Math.sin(Math.PI * progress);
    phase += (2 * Math.PI * subFreq) / sampleRate;
    const sub = Math.sin(phase) * 0.18;

    const env =
      Math.pow(Math.sin(Math.PI * progress), 1.35) *
      Math.min(1, t / 0.015) *
      Math.min(1, (totalSamples - 1 - i) / Math.max(1, sampleRate * 0.015));

    out[i] = (lpState * 0.9 + sub) * env;
  }

  return out;
}

function renderPop(totalSamples: number, sampleRate: number): Float32Array {
  const out = new Float32Array(totalSamples);
  let phase = 0;
  let phase2 = 0;
  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / sampleRate;
    const progress = i / Math.max(1, totalSamples - 1);
    const freq = 260 + 560 * Math.pow(progress, 0.72);
    phase += (2 * Math.PI * freq) / sampleRate;
    phase2 += (2 * Math.PI * (freq * 1.5)) / sampleRate;
    const attack = Math.min(1, t / 0.004);
    const decay = Math.exp(-t * 36);
    const fadeTail = Math.min(1, (totalSamples - 1 - i) / Math.max(1, sampleRate * 0.008));
    out[i] = (Math.sin(phase) * 0.85 + Math.sin(phase2) * 0.18) * attack * decay * fadeTail;
  }
  return out;
}

function renderTick(totalSamples: number, sampleRate: number, rand: () => number): Float32Array {
  const out = new Float32Array(totalSamples);
  let hpPrevIn = 0;
  let hpPrevOut = 0;
  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / sampleRate;
    const attack = Math.min(1, t / 0.0015);
    const decay = Math.exp(-t * 140);
    const fadeTail = Math.min(1, (totalSamples - 1 - i) / Math.max(1, sampleRate * 0.004));
    const tone = Math.sin(2 * Math.PI * 2200 * t) * 0.65 + Math.sin(2 * Math.PI * 4400 * t) * 0.35;
    const noise = (rand() * 2 - 1) * Math.exp(-t * 240);
    const hp = 0.88 * (hpPrevOut + noise - hpPrevIn);
    hpPrevIn = noise;
    hpPrevOut = hp;
    out[i] = (tone * 0.75 + hp * 0.45) * attack * decay * fadeTail;
  }
  return out;
}

function renderImpact(totalSamples: number, sampleRate: number, rand: () => number): Float32Array {
  const out = new Float32Array(totalSamples);
  let phase = 0;
  let lpNoise = 0;
  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / sampleRate;
    const freq = 44 + 88 * Math.exp(-t * 26);
    phase += (2 * Math.PI * freq) / sampleRate;
    const sub = Math.sin(phase) * 0.82 + Math.sin(phase * 2) * 0.22;
    const rawNoise = (rand() * 2 - 1) * Math.exp(-t * 38);
    lpNoise = lpNoise * 0.72 + rawNoise * 0.28;
    const attack = Math.min(1, t / 0.004);
    const decay = Math.exp(-t * 7.8);
    const fadeTail = Math.min(1, (totalSamples - 1 - i) / Math.max(1, sampleRate * 0.02));
    out[i] = (sub * decay + lpNoise * 0.65) * attack * fadeTail;
  }
  return out;
}

function renderChime(totalSamples: number, sampleRate: number): Float32Array {
  const out = new Float32Array(totalSamples);
  const partials = [
    { freq: 880, amp: 0.55, decay: 6.2 },
    { freq: 1318.51, amp: 0.32, decay: 8.5 },
    { freq: 1760, amp: 0.2, decay: 11.0 },
  ];
  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / sampleRate;
    const attack = Math.min(1, t / 0.008);
    const fadeTail = Math.min(1, (totalSamples - 1 - i) / Math.max(1, sampleRate * 0.025));
    let sum = 0;
    for (const p of partials) {
      sum += Math.sin(2 * Math.PI * p.freq * t) * p.amp * Math.exp(-t * p.decay);
    }
    out[i] = sum * attack * fadeTail;
  }
  return out;
}

function renderKeyclick(totalSamples: number, sampleRate: number, rand: () => number): Float32Array {
  const out = new Float32Array(totalSamples);
  let bpPrev1 = 0;
  let bpPrev2 = 0;
  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / sampleRate;
    const attack = Math.min(1, t / 0.001);
    const transient = Math.exp(-t * 260);
    const bodyDecay = Math.exp(-t * 155);
    const fadeTail = Math.min(1, (totalSamples - 1 - i) / Math.max(1, sampleRate * 0.003));
    const noise = (rand() * 2 - 1) * transient;
    const filtered = noise - 0.55 * bpPrev1 + 0.25 * bpPrev2;
    bpPrev2 = bpPrev1;
    bpPrev1 = filtered;
    const mechBody =
      (Math.sin(2 * Math.PI * 1450 * t) * 0.45 + Math.sin(2 * Math.PI * 3150 * t) * 0.28) *
      bodyDecay;
    out[i] = (filtered * 0.68 + mechBody) * attack * fadeTail;
  }
  return out;
}

export function synthesizeSfxWav(preset: SfxPreset, options: SfxSynthOptions = {}): Buffer {
  const defaults = PRESET_DEFAULTS[preset];
  const sampleRate = options.sampleRate ?? DEFAULT_SAMPLE_RATE;
  const durationSec = Math.max(0.015, options.durationSec ?? defaults.durationSec);
  const seed = options.seed ?? defaults.seed;
  const peak = options.peak ?? DEFAULT_PEAK;
  const totalSamples = Math.max(16, Math.round(durationSec * sampleRate));
  const rand = createSeededPrng(seed);

  let samples: Float32Array;
  switch (preset) {
    case "whoosh":
      samples = renderWhoosh(totalSamples, sampleRate, rand);
      break;
    case "pop":
      samples = renderPop(totalSamples, sampleRate);
      break;
    case "tick":
      samples = renderTick(totalSamples, sampleRate, rand);
      break;
    case "impact":
      samples = renderImpact(totalSamples, sampleRate, rand);
      break;
    case "chime":
      samples = renderChime(totalSamples, sampleRate);
      break;
    case "keyclick":
      samples = renderKeyclick(totalSamples, sampleRate, rand);
      break;
  }

  return encodeMonoWav16(samples, sampleRate, peak);
}

export function ensureSfxPack(
  outDir: string,
  options: SfxSynthOptions = {}
): Record<SfxPreset, string> {
  mkdirSync(outDir, { recursive: true });
  const result = {} as Record<SfxPreset, string>;
  for (const preset of SFX_PRESETS) {
    const filePath = path.join(outDir, `${preset}.wav`);
    writeFileSync(filePath, synthesizeSfxWav(preset, options));
    result[preset] = filePath;
  }
  return result;
}

export function synthesizeSubtleBedWav(
  durationSec: number,
  options: { sampleRate?: number; peak?: number; bpm?: number; seed?: number } = {}
): Buffer {
  const sampleRate = options.sampleRate ?? DEFAULT_SAMPLE_RATE;
  const peak = options.peak ?? 0.5;
  const bpm = options.bpm ?? 112;
  const seed = options.seed ?? 0x42454431;
  const rand = createSeededPrng(seed);

  const totalSamples = Math.max(16, Math.round(Math.max(0.2, durationSec) * sampleRate));
  const samples = new Float32Array(totalSamples);
  const beatSec = 60 / bpm;
  const chordRoots = [110, 130.81, 146.83, 130.81];
  let lpAir = 0;

  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / sampleRate;
    const barIdx = Math.floor(t / (beatSec * 4)) % chordRoots.length;
    const root = chordRoots[barIdx];
    const beatPhase = (t % beatSec) / beatSec;

    const kickEnv = Math.exp(-beatPhase * 9.5);
    const pad =
      Math.sin(2 * Math.PI * root * t) * 0.42 +
      Math.sin(2 * Math.PI * (root * 1.5) * t) * 0.2 +
      Math.sin(2 * Math.PI * (root * 2) * t) * 0.14;
    const pulse = Math.sin(2 * Math.PI * 55 * t) * kickEnv * 0.45;

    const air = (rand() * 2 - 1) * 0.04;
    lpAir = lpAir * 0.92 + air * 0.08;

    const edgeFade = Math.min(1, t / 0.15) * Math.min(1, (durationSec - t) / 0.15);
    samples[i] = (pad + pulse + lpAir) * Math.max(0, edgeFade);
  }

  return encodeMonoWav16(samples, sampleRate, peak);
}
