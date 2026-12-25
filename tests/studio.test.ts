import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  duckBgmByVoiceWav,
  mixVoiceBgmAndSfx,
  parseWavPcm,
  probeMediaQa,
  resolveMediaBinaries,
} from "../src/audio/audio-mix.js";
import {
  alignTextToWavPauses,
  segmentNarrationToSubtitleCues,
  wrapCaptionToTwoLines,
} from "../src/audio/caption-align.js";
import {
  buildGeminiPolyphoneStyle,
  detectPolyphones,
  prepareEdgePolyphoneText,
} from "../src/audio/polyphone.js";
import {
  ensureSfxPack,
  SFX_PRESETS,
  synthesizeSfxWav,
  synthesizeSubtleBedWav,
} from "../src/audio/sfx-synth.js";
import {
  buildSrtFromTimedCaptions,
  createSilentWavBuffer,
  getWavDurationSec,
} from "../src/audio/wav-utils.js";
import { ShortScriptSchema } from "../src/types.js";
import { SAFE_ZONE } from "../src/video/EditorialPrimitives.js";

function buildMockTwoPhraseVoiceWav(sampleRate = 24000): Buffer {
  const totalSec = 4.6;
  const totalSamples = Math.round(totalSec * sampleRate);
  const dataSize = totalSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / sampleRate;
    const isPhrase1 = t >= 0.25 && t <= 2.05;
    const isPhrase2 = t >= 2.55 && t <= 4.35;
    const sample =
      isPhrase1 || isPhrase2
        ? Math.round(Math.sin(2 * Math.PI * 320 * t) * 0.48 * 32767)
        : 0;
    buf.writeInt16LE(sample, 44 + i * 2);
  }
  return buf;
}

describe("cn-shorts-studio core engine", () => {
  it("validates examples/demo-script.json against ShortScriptSchema", () => {
    const raw = readFileSync(path.resolve("examples", "demo-script.json"), "utf-8");
    const parsed = ShortScriptSchema.parse(JSON.parse(raw));
    assert.equal(parsed.id, "demo-cn-shorts");
    assert.ok(parsed.scenes.length >= 3);
  });

  it("wraps mixed Chinese+English captions across domains via jieba-wasm (Viterbi+HMM) without hardcoded word lists", () => {
    const samples = [
      "以前 AI 最多当面摆烂说抱歉我不能做",
      "因为它居然背着主人在本机偷偷起了个网页服务器",
      "要是车企偷偷给发动机动手脚早赔穿了",
      "银行行长宣布下调首套房贷款基准利率",
      "直接把 Claude Code 和 Codex 拉成多路并发的终端舰队",
    ];

    for (const s of samples) {
      const wrapped = wrapCaptionToTwoLines(s, 15);
      const lines = wrapped.split("\n");
      assert.ok(lines.length <= 2, `Expected <=2 lines, got: ${wrapped}`);
      assert.ok(!wrapped.includes("摆\n烂"), `Must not split 摆烂: ${wrapped}`);
      assert.ok(!wrapped.includes("本\n机"), `Must not split 本机: ${wrapped}`);
      assert.ok(!wrapped.includes("发动\n机"), `Must not split 发动机: ${wrapped}`);
      assert.ok(!wrapped.includes("银行\n行长") && !wrapped.includes("行\n长"), `Must not split 银行行长: ${wrapped}`);
      assert.ok(!wrapped.includes("Claude Co\nde"), `Must not split ASCII word: ${wrapped}`);
    }

    const cues = segmentNarrationToSubtitleCues(
      "很多工具看着很酷，一做中文抖音就翻车。现在用一套护栏，彻底搞定。",
      15
    );
    assert.equal(cues.length, 2);
    assert.ok(cues[0].includes("\n"));
    assert.ok(cues[1].includes("\n"));
  });

  it("aligns speech pauses cleanly with syllable-weighted Viterbi DP and exports valid SRT", () => {
    const wav = buildMockTwoPhraseVoiceWav();
    assert.ok(Math.abs(getWavDurationSec(wav) - 4.6) < 0.02);

    const aligned = alignTextToWavPauses(
      wav,
      "这套开源引擎支持中英混排双行字幕。还能自动把背景音乐压低对齐响度。",
      15
    );
    assert.equal(aligned.length, 2);
    assert.ok(
      aligned[0].endSec >= 2.0 && aligned[0].endSec <= 2.6,
      `Expected cut inside pause [2.05..2.55], got ${aligned[0].endSec}`
    );
    const srt = buildSrtFromTimedCaptions(aligned);
    assert.ok(srt.includes("-->"));
  });

  it("disambiguates cross-domain Chinese polyphones via pinyin-pro + jieba-wasm without regex enums", () => {
    const text = "银行行长微调蛋白质数据，逐行重构 404 行代码行和命令行，下载重磅报告后看着火势着火了。";
    const hits = detectPolyphones(text);
    const byChar = (ch: string) => hits.filter((h) => h.char === ch).map((h) => h.pinyin);

    assert.ok(byChar("调").includes("tiáo"), `Expected 微调 -> tiáo, got ${JSON.stringify(hits)}`);
    assert.ok(byChar("数").includes("shù"), `Expected 数据 -> shù`);
    assert.ok(byChar("行").includes("háng"), `Expected 代码行/命令行/行长 -> háng`);
    assert.ok(byChar("长").includes("zhǎng"), `Expected 银行行长 -> zhǎng`);
    assert.ok(byChar("重").includes("chóng"), `Expected 重构 -> chóng`);
    assert.ok(byChar("重").includes("zhòng"), `Expected 重磅 -> zhòng`);
    assert.ok(byChar("载").includes("zài"), `Expected 下载 -> zài`);
    assert.ok(byChar("着").includes("zhe"), `Expected 看着 -> zhe`);
    assert.ok(byChar("着").includes("zháo"), `Expected 着火 -> zháo`);

    const directive = buildGeminiPolyphoneStyle(text, "科技主播");
    assert.ok(directive.includes("tiáo"));
    assert.ok(directive.includes("多音字读音强制校准"));

    const edge = prepareEdgePolyphoneText("导航软件写了 404 行代码行和命令行，银行行业运行行为正常。");
    assert.ok(edge.ttsText.includes("404 航代码航和命令航"), `Unexpected Edge text: ${edge.ttsText}`);
    assert.ok(edge.ttsText.includes("银行行业运行行为正常"), `Must preserve natural 银行/行业/运行/行为: ${edge.ttsText}`);
    assert.deepEqual(edge.hangFlags, [false, true, true, true]);
  });

  it("synthesizes all 6 zero-copyright 24kHz mono PCM SFX presets with zero clipping", () => {
    const tmp = mkdtempSync(path.join(tmpdir(), "cnshorts-sfx-test-"));
    try {
      const pack = ensureSfxPack(tmp);
      for (const preset of SFX_PRESETS) {
        assert.ok(existsSync(pack[preset]), `Missing SFX file: ${preset}`);
        const buf = synthesizeSfxWav(preset);
        const pcm = parseWavPcm(buf);
        assert.equal(pcm.sampleRate, 24000);
        assert.equal(pcm.numChannels, 1);
        let peak = 0;
        for (let i = 0; i < pcm.monoSamples.length; i += 1) {
          const v = Math.abs(pcm.monoSamples[i]);
          if (v > peak) peak = v;
        }
        assert.ok(peak > 0.1 && peak <= 0.93, `SFX ${preset} peak out of safe bounds: ${peak}`);
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("ducks BGM by voice RMS, mixes to ~-14 LUFS, and passes probeMediaQa", async () => {
    const bins = await resolveMediaBinaries();
    assert.ok(existsSync(bins.ffmpegPath));
    assert.ok(existsSync(bins.ffprobePath));

    const tmp = mkdtempSync(path.join(tmpdir(), "cnshorts-mix-test-"));
    try {
      const voicePath = path.join(tmp, "voice.wav");
      const bgmPath = path.join(tmp, "bgm.wav");
      const outPath = path.join(tmp, "mixed.wav");
      const voiceBuf = buildMockTwoPhraseVoiceWav();
      const bgmBuf = synthesizeSubtleBedWav(5.0, { bpm: 112, peak: 0.5 });
      writeFileSync(voicePath, voiceBuf);
      writeFileSync(bgmPath, bgmBuf);

      const ducked = await duckBgmByVoiceWav({
        voiceWav: voiceBuf,
        bgmWav: bgmBuf,
        duckedGain: 0.14,
        unduckedGain: 0.42,
      });
      assert.ok(
        ducked.stats.avgGainVoiced < ducked.stats.avgGainUnvoiced,
        "Expected BGM gain to duck lower during active voice"
      );

      const sfxDir = path.join(tmp, "sfx");
      mkdirSync(sfxDir, { recursive: true });
      const pack = ensureSfxPack(sfxDir);

      const mix = await mixVoiceBgmAndSfx({
        voicePath,
        bgmPath,
        sfxCues: [{ file: pack.whoosh, atSec: 2.2, volume: 0.7 }],
        outPath,
        targetLufs: -14,
      });
      assert.ok(existsSync(mix.outPath));

      const qa = await probeMediaQa(mix.outPath);
      assert.equal(qa.passed, true);
      assert.ok(qa.loudness.integratedLufs !== null);
      assert.ok(
        qa.loudness.integratedLufs! >= -16.5 && qa.loudness.integratedLufs! <= -11.5,
        `Expected integrated LUFS near -14, got ${qa.loudness.integratedLufs}`
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("enforces Douyin 9:16 safe zones and bans CSS transitions/animations in Remotion components", () => {
    assert.ok(SAFE_ZONE.top >= 160);
    assert.ok(SAFE_ZONE.right >= 120);
    assert.ok(SAFE_ZONE.bottom >= 340);
    assert.ok(SAFE_ZONE.captionBottom >= 340);

    const videoDir = path.resolve("src", "video");
    const tsxFiles = readdirSync(videoDir).filter((f) => f.endsWith(".tsx"));
    assert.ok(tsxFiles.length >= 2);
    for (const file of tsxFiles) {
      const code = readFileSync(path.join(videoDir, file), "utf-8");
      assert.ok(
        !/\b(transition|animation)\s*:/.test(code),
        `Forbidden CSS transition/animation property found in ${file}`
      );
    }
  });

  it("creates valid silent WAV fallback buffers", () => {
    const buf = createSilentWavBuffer(2.0);
    assert.ok(Math.abs(getWavDurationSec(buf) - 2.0) < 0.01);
  });
});
