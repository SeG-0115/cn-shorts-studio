# cn-shorts-studio

> **Executable Agent Skill & Open-Source Chinese Vertical Short-Video Engine (9:16)**
>
> [中文文档](./README.md) | [Agent Skill Spec](./skills/cn-shorts-studio/SKILL.md)

Most open-source AI short-video scripts are built for English slideshows and break badly on Chinese vertical platforms (Douyin, Xiaohongshu, Bilibili): mid-word caption splits, drifting subtitle timestamps, mispronounced Chinese tech polyphones, unmixed music drowning out speech, and subtitles hidden behind bottom platform UI.

**`cn-shorts-studio`** works in **two modes** for Antigravity, Claude Code, and Codex:
1. **Standalone Studio**: Render complete `1080×1920` Chinese editorial tech shorts + dual covers + `.srt` from a single JSON script (zero API keys required with free Edge TTS, or plug in Gemini TTS / any custom WAV).
2. **Drop-in Chinese Patch Layer**: Add Chinese polyphone disambiguation (`polyphone`), 2-line semantic caption sync (`align --srt/--json`), `-14 LUFS` voice-ducked mixing + MP4 remuxing (`mix --mux`), and automated QA (`qa`) to any existing Remotion (`remotion-best-practices`), FFmpeg, or AI video pipeline.

## Key Engineering Features

- **2-Line Semantic Chinese/English Captions (`jieba-wasm`)**: Uses full-lexicon Viterbi + HMM unknown-word segmentation and visual-width weighting—zero hardcoded domain word lists—so compounds and slang across any topic (`摆烂`, `本机`, `发动机`, `银行行长`, `Claude Code`) are never split mid-word.
- **Viterbi DP Audio-Subtitle Alignment**: Detects 20ms RMS silence valleys and solves global optimal cut boundaries using spoken syllable weights (no cumulative drift or 0.3s flash captions).
- **Contextual Chinese Polyphone Disambiguation (`pinyin-pro`)**: Uses phrase-level contextual disambiguation across any domain (`银行行长`, `代码行`, `命令行`, `微调`, `下载`, `重磅`, `看着`/`着火`)—not hardcoded regex tables—injecting targeted directives for Gemini TTS and lossless context-aware protection for Edge TTS.
- **Zero-Copyright Procedural SFX + `-14 LUFS` Ducked Mixing**: Synthesizes 6 deterministic 24kHz PCM SFX (`whoosh`, `pop`, `tick`, `impact`, `chime`, `keyclick`) + an ambient BPM bed, ducks BGM via pure-Node RMS envelope, and normalizes with 2-pass `loudnorm`.
- **Platform Safe-Zone & Anti-Stutter Tests**: Unit tests enforce `top >= 160px`, `right >= 120px`, `bottom >= 340px` (`captionBottom: 360px`) and ban CSS `transition:`/`animation:` inside Remotion components.
- **JSON-Driven Editorial Templates**: One JSON script renders a `1080×1920` H.264 `yuv420p` video (hook, authentic evidence window + Git diff, quote cards, bullet takeaways, rough-notation verdict) plus `9:16` & `16:9` dual covers and `.srt` subtitles.

## Quickstart (Zero API Key)

Requires Node.js `>= 20`.

```bash
git clone https://github.com/SeG-0115/cn-shorts-studio.git
cd cn-shorts-studio
npm install
npm test

# Render the included 4-scene editorial demo using free Edge TTS
npm run demo

# Or run completely offline with synthetic mock voiceover
npm run demo:mock
```

## Using as an Agent Skill

Copy `skills/cn-shorts-studio/` into your coding agent's skills directory (e.g., `.agents/skills/cn-shorts-studio/`). See [`skills/cn-shorts-studio/SKILL.md`](./skills/cn-shorts-studio/SKILL.md) for the complete 5-stage workflow and CLI commands.

## License & Attribution

- Original code and `SKILL.md` in this repository are licensed under the [MIT License](./LICENSE).
- Video rendering uses [Remotion](https://www.remotion.dev/) (free for individuals and small teams; commercial companies should review Remotion's license). Media processing uses [FFmpeg](https://ffmpeg.org/) and icons use [Lucide](https://lucide.dev/).
