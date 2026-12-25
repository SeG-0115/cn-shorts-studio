#!/usr/bin/env node
import "dotenv/config";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { mixVoiceBgmAndSfx, probeMediaQa, type SfxCueInput } from "./audio/audio-mix.js";
import { alignTextToWavPauses, partitionSceneTimings } from "./audio/caption-align.js";
import { buildGeminiPolyphoneStyle, detectPolyphones } from "./audio/polyphone.js";
import { ensureSfxPack, synthesizeSubtleBedWav } from "./audio/sfx-synth.js";
import { synthesizeVoiceTrack, type TtsProvider } from "./audio/tts-providers.js";
import { buildSrtFromTimedCaptions, repairWavByteRate } from "./audio/wav-utils.js";
import {
  ShortScriptSchema,
  type EditorialCoverProps,
  type EditorialVideoProps,
  type RenderedSceneTiming,
  type ShortScript,
} from "./types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

function parseArgValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : undefined;
}

function resolveRelativeAsset(scriptDir: string, rawPath: string): string {
  if (path.isAbsolute(rawPath)) return rawPath;
  const fromScript = path.resolve(scriptDir, rawPath);
  if (existsSync(fromScript)) return fromScript;
  return path.resolve(process.cwd(), rawPath);
}

async function cmdRender(args: string[]): Promise<void> {
  const scriptPathArg = args.find((a) => !a.startsWith("--"));
  if (!scriptPathArg) {
    throw new Error("Usage: cn-shorts render <script.json> [--out <dir>] [--tts edge|gemini|wav|mock] [--wav <path>] [--skip-covers]");
  }

  const absScriptPath = path.resolve(scriptPathArg);
  const scriptDir = path.dirname(absScriptPath);
  const parsed: ShortScript = ShortScriptSchema.parse(JSON.parse(readFileSync(absScriptPath, "utf-8")));

  const outDir = path.resolve(parseArgValue(args, "--out") ?? path.join("output", parsed.id));
  const assetsDir = path.join(outDir, "assets");
  mkdirSync(assetsDir, { recursive: true });

  const ttsOverride = parseArgValue(args, "--tts") as TtsProvider | undefined;
  const wavOverride = parseArgValue(args, "--wav");
  const provider: TtsProvider = ttsOverride ?? (wavOverride ? "wav" : parsed.audio.ttsProvider);
  const skipCovers = args.includes("--skip-covers");

  // Stage any optional scene media assets (screenshots / real video clips) into assetsDir
  const stagedScript: ShortScript = structuredClone(parsed);
  stagedScript.scenes.forEach((scene, idx) => {
    if (scene.evidence?.imagePath) {
      const src = resolveRelativeAsset(scriptDir, scene.evidence.imagePath);
      if (existsSync(src)) {
        const destName = `evidence-s${idx + 1}${path.extname(src) || ".png"}`;
        copyFileSync(src, path.join(assetsDir, destName));
        scene.evidence.file = destName;
      }
    }
    if (scene.videoClip?.videoPath) {
      const src = resolveRelativeAsset(scriptDir, scene.videoClip.videoPath);
      if (existsSync(src)) {
        const destName = `clip-s${idx + 1}${path.extname(src) || ".mp4"}`;
        copyFileSync(src, path.join(assetsDir, destName));
        scene.videoClip.file = destName;
      }
    }
  });

  const fullNarration = stagedScript.scenes.map((s) => s.narration.trim()).join(" ");
  const polyHits = detectPolyphones(fullNarration, stagedScript.audio.pronunciations);
  if (polyHits.length > 0) {
    console.log(
      `[POLYPHONE] Auto-disambiguated ${polyHits.length} item(s): ${polyHits
        .map((h) => `${h.word}(${h.char}→${h.pinyin})`)
        .join(" | ")}`
    );
  }

  const rawVoicePath = path.join(assetsDir, "voiceover-raw.wav");
  console.log(`[TTS] Synthesizing voiceover via provider=${provider}...`);
  const ttsRes = await synthesizeVoiceTrack({
    provider,
    text: fullNarration,
    outWavPath: rawVoicePath,
    voice: stagedScript.audio.voice,
    rate: stagedScript.audio.rate,
    style: stagedScript.audio.style,
    customWavPath: wavOverride
      ? path.resolve(wavOverride)
      : stagedScript.audio.customWavPath
        ? resolveRelativeAsset(scriptDir, stagedScript.audio.customWavPath)
        : undefined,
    maxCaptionChars: stagedScript.captions.maxCharsPerLine,
    pronunciations: stagedScript.audio.pronunciations,
    keepTogether: stagedScript.captions.keepTogether,
  });

  const fps = 30;
  const totalDurSec = Math.round((ttsRes.durationSec + 0.5) * fps) / fps;
  const rawTimings = partitionSceneTimings(stagedScript.scenes, ttsRes.captions, totalDurSec);
  const scenes: RenderedSceneTiming[] = stagedScript.scenes.map((spec, idx) => ({
    index: idx + 1,
    startSec: rawTimings[idx].startSec,
    durationSec: Math.round(rawTimings[idx].durationSec * fps) / fps,
    spec,
  }));
  const exactTotalDur = scenes.reduce((acc, s) => acc + s.durationSec, 0);

  // Synthesize zero-copyright SFX pack + subtle ambient BPM bed (unless custom bgmPath given)
  const sfxPack = ensureSfxPack(path.join(assetsDir, "sfx"));
  let bgmPath = path.join(assetsDir, "bgm-bed.wav");
  if (stagedScript.audio.bgmPath) {
    const customBgm = resolveRelativeAsset(scriptDir, stagedScript.audio.bgmPath);
    if (existsSync(customBgm)) bgmPath = customBgm;
  } else {
    writeFileSync(
      bgmPath,
      synthesizeSubtleBedWav(exactTotalDur + 1.5, { bpm: stagedScript.audio.bgmBpm, peak: 0.42 })
    );
  }

  const sfxCues: SfxCueInput[] = stagedScript.audio.enableSfx
    ? [
        { file: sfxPack.impact, atSec: 0.04, volume: 0.72 },
        ...scenes.slice(1).map((s) => ({
          file: sfxPack.whoosh,
          atSec: Math.max(0.1, s.startSec),
          volume: 0.65,
        })),
        ...scenes
          .filter((s) => !!s.spec.popup)
          .map((s) => ({
            file: sfxPack.pop,
            atSec: s.startSec + s.durationSec * 0.48,
            volume: 0.68,
          })),
        { file: sfxPack.chime, atSec: scenes[scenes.length - 1].startSec + 0.15, volume: 0.65 },
      ]
    : [];

  const masterMixPath = path.join(assetsDir, "master-mix.wav");
  const mixRes = await mixVoiceBgmAndSfx({
    voicePath: rawVoicePath,
    bgmPath,
    sfxCues,
    outPath: masterMixPath,
    ducking: {
      duckedGain: 0.14,
      unduckedGain: 0.34,
      fadeInSec: 0.3,
      fadeOutSec: 0.8,
      loopBgm: true,
    },
    targetLufs: stagedScript.audio.targetLufs,
    targetTp: -1.5,
    targetLra: 11,
  });

  console.log(
    `[MIX] Target ${stagedScript.audio.targetLufs} LUFS -> ${
      mixRes.loudness?.outputI ?? mixRes.loudness?.inputI ?? "?"
    } LUFS | Scenes: ${scenes.map((s) => `${s.durationSec.toFixed(1)}s`).join(" / ")}`
  );

  writeFileSync(path.join(outDir, "captions.json"), JSON.stringify(ttsRes.captions, null, 2), "utf-8");
  writeFileSync(path.join(outDir, "subtitles.srt"), buildSrtFromTimedCaptions(ttsRes.captions), "utf-8");

  const videoProps: EditorialVideoProps = {
    script: stagedScript,
    fps,
    width: 1080,
    height: 1920,
    totalDurationSec: exactTotalDur,
    masterAudioFile: "master-mix.wav",
    timedCaptions: ttsRes.captions,
    scenes,
  };
  writeFileSync(path.join(outDir, "manifest.json"), JSON.stringify(videoProps, null, 2), "utf-8");

  console.log("[BUNDLE] Bundling Remotion project...");
  const serveUrl = await bundle({
    entryPoint: path.join(REPO_ROOT, "src", "video", "index.ts"),
    publicDir: assetsDir,
    webpackOverride: (config) => ({
      ...config,
      resolve: {
        ...config.resolve,
        extensionAlias: { ".js": [".ts", ".tsx", ".js"], ".jsx": [".tsx", ".jsx"] },
      },
    }),
  });

  const videoComp = await selectComposition({
    serveUrl,
    id: "EditorialShortVideo",
    inputProps: videoProps,
  });
  const mp4Path = path.join(outDir, `${stagedScript.id}-9x16.mp4`);
  console.log(`[RENDER] Rendering ${videoComp.width}x${videoComp.height} (${videoComp.durationInFrames} frames)...`);
  await renderMedia({
    composition: videoComp,
    serveUrl,
    codec: "h264",
    outputLocation: mp4Path,
    inputProps: videoProps,
    crf: 22,
    pixelFormat: "yuv420p",
  });

  if (!skipCovers) {
    const coverProps: EditorialCoverProps = { script: stagedScript };
    for (const cov of [
      { id: "EditorialCover9x16", outFile: `cover-${stagedScript.id}-9x16.png` },
      { id: "EditorialCover16x9", outFile: `cover-${stagedScript.id}-16x9.png` },
    ]) {
      const comp = await selectComposition({ serveUrl, id: cov.id, inputProps: coverProps });
      await renderStill({
        composition: comp,
        serveUrl,
        output: path.join(outDir, cov.outFile),
        frame: 0,
        inputProps: coverProps,
      });
    }
  }

  const qa = await probeMediaQa(mp4Path, { expectWidth: 1080, expectHeight: 1920, expectFps: 30 });
  console.log(
    `[OK] Rendered ${mp4Path} (${qa.format.durationSec.toFixed(1)}s | ${(qa.format.sizeBytes / 1024 / 1024).toFixed(1)} MB | LUFS=${qa.loudness.integratedLufs ?? "?"} | QA=${qa.passed ? "PASS" : "FAIL"})`
  );
  if (!qa.passed) {
    throw new Error(`QA failed: ${qa.errors.join("; ")}`);
  }
}

async function cmdPolyphone(args: string[]): Promise<void> {
  const input = args.join(" ").trim();
  if (!input) {
    throw new Error("Usage: cn-shorts polyphone <text-or-script-json>");
  }
  let text = input;
  let overrides: Record<string, string> | undefined;
  if (existsSync(input)) {
    const raw = readFileSync(input, "utf-8");
    try {
      const parsed = ShortScriptSchema.parse(JSON.parse(raw));
      text = parsed.scenes.map((s) => s.narration).join(" ");
      overrides = parsed.audio.pronunciations;
    } catch {
      text = raw;
    }
  }
  const hits = detectPolyphones(text, overrides);
  const style = buildGeminiPolyphoneStyle(text, "", overrides);
  console.log(JSON.stringify({ hits, geminiDirective: style }, null, 2));
}

async function cmdAlign(args: string[]): Promise<void> {
  const positional = args.filter((a, i) => !a.startsWith("--") && !["--srt", "--json", "--max-chars"].includes(args[i - 1] ?? ""));
  const wavPath = positional[0];
  const textOrFile = positional.slice(1).join(" ").trim();
  if (!wavPath || !textOrFile) {
    throw new Error("Usage: cn-shorts align <audio.wav> <text-or-txt-file> [--srt <out.srt>] [--json <out.json>] [--max-chars 15]");
  }
  const srtOut = parseArgValue(args, "--srt");
  const jsonOut = parseArgValue(args, "--json");
  const maxChars = Number(parseArgValue(args, "--max-chars") ?? "15") || 15;

  const buf = repairWavByteRate(path.resolve(wavPath));
  const text = existsSync(textOrFile) ? readFileSync(textOrFile, "utf-8") : textOrFile;
  const captions = alignTextToWavPauses(buf, text, maxChars);

  if (srtOut) {
    const absSrt = path.resolve(srtOut);
    mkdirSync(path.dirname(absSrt), { recursive: true });
    writeFileSync(absSrt, buildSrtFromTimedCaptions(captions), "utf-8");
    console.log(`[ALIGN] Wrote SRT -> ${absSrt} (${captions.length} cues)`);
  }
  if (jsonOut) {
    const absJson = path.resolve(jsonOut);
    mkdirSync(path.dirname(absJson), { recursive: true });
    writeFileSync(absJson, JSON.stringify(captions, null, 2), "utf-8");
    console.log(`[ALIGN] Wrote JSON -> ${absJson} (${captions.length} cues)`);
  }
  if (!srtOut && !jsonOut) {
    console.log(JSON.stringify(captions, null, 2));
  }
}

async function cmdMix(args: string[]): Promise<void> {
  const voiceArg = parseArgValue(args, "--voice") ?? args.find((a) => !a.startsWith("--"));
  const outArg = parseArgValue(args, "--out") ?? "output/master-mix.wav";
  const bgmArg = parseArgValue(args, "--bgm");
  const muxArg = parseArgValue(args, "--mux");
  const muxOutArg = parseArgValue(args, "--mux-out");
  const bpm = Number(parseArgValue(args, "--bpm") ?? "114") || 114;
  const targetLufs = Number(parseArgValue(args, "--lufs") ?? "-14") || -14;
  const noAutoBgm = args.includes("--no-bgm");

  if (!voiceArg) {
    throw new Error(
      "Usage: cn-shorts mix --voice <voice.wav|mp3> [--bgm <bgm.wav|mp3>|--no-bgm] [--bpm 114] [--lufs -14] [--out <mix.wav>] [--mux <video.mp4>] [--mux-out <out.mp4>]"
    );
  }

  const absVoice = path.resolve(voiceArg);
  const absOut = path.resolve(outArg);
  mkdirSync(path.dirname(absOut), { recursive: true });

  let bgmPath: string | undefined;
  if (!noAutoBgm) {
    if (bgmArg) {
      bgmPath = path.resolve(bgmArg);
    } else {
      const voiceDur = absVoice.toLowerCase().endsWith(".wav")
        ? Math.max(5, repairWavByteRate(absVoice).length / 48000)
        : 90;
      bgmPath = path.join(path.dirname(absOut), "auto-bgm-bed.wav");
      writeFileSync(bgmPath, synthesizeSubtleBedWav(voiceDur + 2.0, { bpm, peak: 0.42 }));
    }
  }

  const res = await mixVoiceBgmAndSfx({
    voicePath: absVoice,
    bgmPath,
    outPath: absOut,
    muxVideoPath: muxArg ? path.resolve(muxArg) : undefined,
    muxOutPath: muxOutArg ? path.resolve(muxOutArg) : undefined,
    ducking: { duckedGain: 0.14, unduckedGain: 0.34, fadeInSec: 0.3, fadeOutSec: 0.8, loopBgm: true },
    targetLufs,
    targetTp: -1.5,
    targetLra: 11,
  });

  console.log(JSON.stringify(res, null, 2));
}

async function cmdSfx(args: string[]): Promise<void> {
  const outDir = path.resolve(args[0] ?? "output/sfx");
  const pack = ensureSfxPack(outDir);
  console.log(JSON.stringify(pack, null, 2));
}

async function cmdQa(args: string[]): Promise<void> {
  const target = args[0];
  if (!target) {
    throw new Error("Usage: cn-shorts qa <video.mp4|audio.wav>");
  }
  const report = await probeMediaQa(path.resolve(target));
  console.log(JSON.stringify(report, null, 2));
  if (!report.passed) process.exit(1);
}

async function main(): Promise<void> {
  const [cmd, ...rest] = process.argv.slice(2);
  switch (cmd) {
    case "render":
      await cmdRender(rest);
      break;
    case "polyphone":
      await cmdPolyphone(rest);
      break;
    case "align":
      await cmdAlign(rest);
      break;
    case "mix":
      await cmdMix(rest);
      break;
    case "sfx":
      await cmdSfx(rest);
      break;
    case "qa":
      await cmdQa(rest);
      break;
    default:
      console.log(`cn-shorts-studio CLI

Commands:
  render <script.json> [--out <dir>] [--tts edge|gemini|wav|mock] [--wav <file>] [--skip-covers]
  polyphone <text-or-json>   Auto-disambiguate Chinese polyphones (pinyin-pro + jieba-wasm)
  align <wav> <text-or-file> [--srt <out.srt>] [--json <out.json>] [--max-chars 15]
  mix --voice <audio> [--bgm <bgm>|--no-bgm] [--lufs -14] [--out <wav>] [--mux <video.mp4>]
  sfx [outDir]               Synthesize 6 zero-copyright 24kHz PCM SFX WAV presets
  qa <media-file>            Run ffprobe + loudnorm + silencedetect + blackdetect QA`);
  }
}

main().catch((err) => {
  console.error("[ERROR]", err instanceof Error ? err.message : err);
  process.exit(1);
});
