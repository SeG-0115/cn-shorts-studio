import { readFileSync, writeFileSync } from "node:fs";
import type { TimedCaption } from "../types.js";

/**
 * Repairs WAV header `byteRate` in place if a web TTS exporter wrote an inconsistent value
 * (e.g., 96000 instead of 48000 for 24kHz 16-bit mono PCM).
 */
export function repairWavByteRate(wavPath: string): Buffer {
  const buf = readFileSync(wavPath);
  if (buf.length >= 44 && buf.toString("ascii", 12, 16) === "fmt ") {
    const ch = buf.readUInt16LE(22);
    const sr = buf.readUInt32LE(24);
    const bps = buf.readUInt16LE(34);
    const expected = (sr * ch * bps) / 8;
    if (expected > 0 && buf.readUInt32LE(28) !== expected) {
      buf.writeUInt32LE(expected, 28);
      writeFileSync(wavPath, buf);
    }
  }
  return buf;
}

/**
 * Computes exact PCM WAV duration in seconds from `sampleRate * channels * bitsPerSample / 8`.
 */
export function getWavDurationSec(buf: Buffer): number {
  if (buf.length < 44) {
    throw new Error(`Invalid WAV buffer: length ${buf.length} bytes`);
  }
  const riff = buf.toString("ascii", 0, 4);
  const wave = buf.toString("ascii", 8, 12);
  if (riff !== "RIFF" || wave !== "WAVE") {
    throw new Error(`Invalid WAV header: ${riff}/${wave}`);
  }

  let offset = 12;
  let byteRate = 0;
  let sampleRate = 0;
  let numChannels = 0;
  let bitsPerSample = 0;
  let dataSize = -1;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString("ascii", offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const payloadStart = offset + 8;

    if (chunkId === "fmt " && payloadStart + 16 <= buf.length) {
      numChannels = buf.readUInt16LE(payloadStart + 2);
      sampleRate = buf.readUInt32LE(payloadStart + 4);
      byteRate = buf.readUInt32LE(payloadStart + 8);
      bitsPerSample = buf.readUInt16LE(payloadStart + 14);
    } else if (chunkId === "data") {
      const remaining = buf.length - payloadStart;
      dataSize = chunkSize > 0 && chunkSize <= remaining ? chunkSize : remaining;
      break;
    }

    offset = payloadStart + chunkSize + (chunkSize % 2);
  }

  if (sampleRate > 0 && numChannels > 0 && bitsPerSample > 0) {
    byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  }

  if (byteRate <= 0 || dataSize < 0) {
    throw new Error("Unable to parse WAV sampleRate or data chunk size");
  }

  return dataSize / byteRate;
}

const BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const BITRATES_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const SAMPLE_RATES_V1 = [44100, 48000, 32000, 0];
const SAMPLE_RATES_V2 = [22050, 24000, 16000, 0];
const SAMPLE_RATES_V25 = [11025, 12000, 8000, 0];

export function getMp3DurationSec(buf: Buffer): number {
  let offset = 0;
  if (buf.length >= 10 && buf.toString("ascii", 0, 3) === "ID3") {
    const id3Size =
      ((buf[6] & 0x7f) << 21) |
      ((buf[7] & 0x7f) << 14) |
      ((buf[8] & 0x7f) << 7) |
      (buf[9] & 0x7f);
    offset = 10 + id3Size;
  }

  let totalDuration = 0;
  let frameCount = 0;

  while (offset + 4 <= buf.length) {
    if (buf[offset] !== 0xff || (buf[offset + 1] & 0xe0) !== 0xe0) {
      offset += 1;
      continue;
    }
    const b1 = buf[offset + 1];
    const b2 = buf[offset + 2];
    const versionBits = (b1 >> 3) & 0x03;
    const layerBits = (b1 >> 1) & 0x03;
    const bitrateIdx = (b2 >> 4) & 0x0f;
    const sampleRateIdx = (b2 >> 2) & 0x03;
    const padding = (b2 >> 1) & 0x01;

    if (
      versionBits === 1 ||
      layerBits !== 1 ||
      bitrateIdx === 0 ||
      bitrateIdx === 15 ||
      sampleRateIdx === 3
    ) {
      offset += 1;
      continue;
    }

    const isV1 = versionBits === 3;
    const bitrateKbps = isV1 ? BITRATES_V1_L3[bitrateIdx] : BITRATES_V2_L3[bitrateIdx];
    const sampleRate = isV1
      ? SAMPLE_RATES_V1[sampleRateIdx]
      : versionBits === 2
        ? SAMPLE_RATES_V2[sampleRateIdx]
        : SAMPLE_RATES_V25[sampleRateIdx];
    const samplesPerFrame = isV1 ? 1152 : 576;
    const frameLength = Math.floor(((isV1 ? 144 : 72) * bitrateKbps * 1000) / sampleRate) + padding;

    if (frameLength <= 0 || offset + frameLength > buf.length) {
      break;
    }
    totalDuration += samplesPerFrame / sampleRate;
    frameCount += 1;
    offset += frameLength;
  }

  if (frameCount === 0) {
    return buf.length / 12000;
  }
  return totalDuration;
}

export function createSilentWavBuffer(durationSec: number, sampleRate = 24000): Buffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const totalSamples = Math.max(1, Math.round(durationSec * sampleRate));
  const dataSize = totalSamples * numChannels * bytesPerSample;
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
  return buf;
}

export function formatSrtTimestamp(sec: number): string {
  const clamped = Math.max(0, sec);
  const totalMs = Math.round(clamped * 1000);
  const hours = Math.floor(totalMs / 3_600_000);
  const minutes = Math.floor((totalMs % 3_600_000) / 60_000);
  const seconds = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;

  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

export function buildSrtFromTimedCaptions(captions: TimedCaption[]): string {
  const lines: string[] = [];
  captions.forEach((cap, idx) => {
    lines.push(
      String(idx + 1),
      `${formatSrtTimestamp(cap.startSec)} --> ${formatSrtTimestamp(cap.endSec)}`,
      cap.text.trim(),
      ""
    );
  });
  return lines.join("\n");
}
