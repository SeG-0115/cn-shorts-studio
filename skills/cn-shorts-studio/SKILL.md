---
name: cn-shorts-studio
description: >-
  Executable Chinese vertical short-video production workflow and CLI toolkit
  for Douyin, Xiaohongshu, and Bilibili (9:16). Use when turning a tech news
  story, code diff, announcement, or commentary script into a polished vertical
  short video with 2-line semantic captions, Viterbi DP audio-subtitle sync,
  Chinese tech polyphone guards, zero-copyright SFX + -14 LUFS voice-ducked
  mixing, safe-zone enforcement, and automated post-render QA.
---

# cn-shorts-studio — Executable Chinese Vertical Shorts Skill

Turn a Chinese/bilingual tech story or commentary script into a publication-ready
`1080×1920` (9:16) editorial short video + dual covers (`9:16` & `16:9`) + `.srt`
subtitles using battle-tested engineering guardrails instead of ad-hoc prompts.

## Core Principles (Non-Negotiable Quality Bars)

1. **Verify freshness before writing.** Never pitch weeks-old news as "breaking".
   Check live timestamps (Hacker News item timestamps, official blog dates, GitHub
   release dates) before scripting.
2. **Never disguise static photos as moving video.** Present authentic webpage
   screenshots, official announcements, tweets, or GitHub repos transparently inside
   `evidence` cards (`urlLabel` + `badge`). Only put genuine moving clips inside
   `videoClip`.
3. **Zero mid-word Chinese/English subtitle breaks.** Every subtitle cue must be
   1–2 semantic lines (`maxCharsPerLine <= 15`) broken only on real word boundaries
   computed automatically by **`jieba-wasm` (Viterbi lexicon + HMM unknown-word
   recognition)**. Never ask the user to manually configure word lists; only if your
   script uses brand-new 2-day-old internet slang or proper nouns that even HMM might
   split, silently emit them in `captions.keepTogether` inside `script.json`.
4. **Automatic cross-domain Chinese polyphone disambiguation.** The engine uses
   **`pinyin-pro` + `jieba-wasm`** for full-lexicon contextual disambiguation across
   any domain (tech, finance, history, gaming). Run `npm run polyphone` to inspect
   resolved readings; only if a rare niche proper noun needs a custom reading,
   silently populate `audio.pronunciations` in `script.json` without bothering the
   user. Keep display subtitles in their true original Chinese characters.
5. **Respect 9:16 platform safe zones.** All foreground content stays inside
   `top >= 160px`, `right >= 120px`, and `bottom >= 340px` (captions locked at
   `bottom: 360px`) so Douyin/Xiaohongshu/Bilibili chrome never obscures headlines
   or subtitles.
6. **Zero CSS `transition:` or `animation:` in Remotion components.** Drive all
   motion from `useCurrentFrame()`, `spring()`, and `interpolate()` so headless
   frame-by-frame rendering never stutters.
7. **Always run automated QA before delivery.** Never deliver an MP4 without
   running `npm run qa` and verifying resolution (`1080×1920`), `yuv420p`, loudness
   (`~ -14 LUFS`, true peak `< -0.5 dBTP`), zero unexpected black frames/silence,
   and inspecting rendered frames + captions.

---

## 5-Stage Production Workflow

### Stage 1 — Script Authoring (`script.json`)

Create a JSON file conforming to `ShortScriptSchema` (see `examples/demo-script.json`):

- Structure into **3–5 fast scenes** (~45–95s total) with alternating dark (`#0B0B0B`)
  and archival cream (`#F3EFE6`) backgrounds for visual contrast.
- Supported scene `layout` presets:
  - `hook`: Frame-0 cold-open title + optional real `videoClip` monitor + `callout`.
  - `evidence-diff`: Authentic webpage/announcement screenshot (`evidence`) + animated
    `codeDiff` card + optional `popup` pattern-interrupt banner.
  - `quotes`: Real community comment screenshot + animated quote cards (`quotes`).
  - `bullets`: High-contrast structured takeaway cards (`bullets`).
  - `verdict`: Closing punchline with hand-drawn rough circle highlight + `cta`.
- Set `anchorPhrase` on scenes 2..N (first 4–6 Chinese characters of that scene's
  `narration`) so scene cuts snap tightly to exact spoken cue boundaries.
- Write conversational, spoken Chinese with natural commas so 2-line semantic
  caption grouping pairs clauses cleanly.

### Stage 2 — Polyphone Check

Run the polyphone detector on your script before rendering:

```bash
npm run polyphone -- path/to/script.json
```

Review detected rules (`hits`) and, if using Gemini TTS or an external voice tool,
append `geminiDirective` to your TTS style instruction.

### Stage 3 — Render Video, Covers & Subtitles

Render end-to-end with one command:

```bash
# Default: Free zero-API-key Microsoft Edge TTS
npm run render -- path/to/script.json --out output/my-episode

# Optional: Gemini native TTS (requires GEMINI_API_KEY in .env)
npm run render -- path/to/script.json --out output/my-episode --tts gemini

# Optional: Bring your own pre-recorded WAV/MP3 narration
npm run render -- path/to/script.json --out output/my-episode --tts wav --wav path/to/voice.wav

# Optional: Offline CI / smoke test without network
npm run render -- examples/demo-script.json --out output/demo-mock --tts mock
```

The CLI automatically:
1. Synthesizes or imports the master voiceover (auto-repairing WAV `byteRate` headers).
2. Runs 2-line semantic caption formatting + 20ms RMS silence-valley Viterbi DP forced alignment.
3. Synthesizes 6 zero-copyright 24kHz PCM SFX cues + a subtle BPM background bed (or uses your `audio.bgmPath`).
4. Ducks BGM via pure-Node RMS envelope + cosine fade-in/out, mixes SFX, and runs 2-pass `loudnorm` to `-14 LUFS / -1.5 dBTP`.
5. Renders `1080×1920` H.264 `yuv420p` MP4, `9:16` + `16:9` dual PNG covers, `captions.json`, and `subtitles.srt`.

### Stage 4 — Automated QA Gate

Verify the rendered MP4:

```bash
npm run qa -- output/my-episode/<id>-9x16.mp4
```

Confirm:
- `passed: true`
- `videoStream`: `1080×1920`, `yuv420p`, `~30 fps`
- `loudness.integratedLufs`: within `-15.5` to `-12.5 LUFS`, `truePeakDbtp <= -0.5`
- Inspect `output/my-episode/captions.json` to ensure zero broken compound words.
- Visually inspect sampled frames and both cover PNGs before publishing.

### Stage 5 — Engineering Safety Regression Check

Whenever modifying Remotion templates or audio modules, run:

```bash
npm run typecheck && npm test
```

The test suite automatically enforces:
- Safe-zone bounds (`top >= 160`, `right >= 120`, `bottom >= 340`)
- Zero CSS `transition:` or `animation:` in `src/video/*.tsx`
- Semantic 2-line captioning & Viterbi DP alignment accuracy
- Polyphone detection & Edge lossless restoration
- Zero-clipping SFX synthesis & `-14 LUFS` ducked mixing

---

## Two Usage Modes

1. **Standalone Studio Mode**: Author a `script.json` and run `npm run render` to
   produce a complete `1080×1920` editorial short video + dual covers + `.srt`
   subtitles without opening CapCut/Jianying.
2. **Companion / Patch Mode (Drop-in Chinese Layer for Any Video Skill)**: When
   working inside an existing Remotion project (`remotion-best-practices`), FFmpeg
   pipeline, or AI-generated video workflow, invoke individual subcommands as a
   Chinese post-production patch:
   - `npm run polyphone -- <text>` → auto-disambiguate Chinese polyphones before TTS
   - `npm run align -- <voice.wav> <script.txt> --srt out.srt --json captions.json` →
     2-line semantic Chinese/English captions (`jieba-wasm` + Viterbi DP sync)
   - `npm run mix -- --voice voice.wav --bgm bgm.wav --out mix.wav --mux raw.mp4` →
     RMS voice-ducked BGM + `-14 LUFS` loudnorm + lossless MP4 remux
   - `npm run qa -- final.mp4` → automated `ffprobe` + loudness + silence + black-frame gate

## Standalone Utility Subcommands

```bash
# Detect polyphones in raw Chinese text or script JSON
npm run polyphone -- "银行行长微调蛋白质数据，逐行重构代码行与命令行"

# Force-align an existing WAV file to a narration script and export SRT + JSON
npm run align -- path/to/voice.wav path/to/script.txt --srt output/subtitles.srt --json output/captions.json

# Duck BGM under voiceover, normalize to -14 LUFS, and optionally remux into an existing MP4
npm run mix -- --voice path/to/voice.wav --out output/master-mix.wav --mux path/to/raw.mp4

# Export the 6 zero-copyright procedural SFX WAVs (whoosh, pop, tick, impact, chime, keyclick)
npm run sfx -- output/sfx

# Run ffprobe + loudnorm + silencedetect + blackdetect QA on any video/audio file
npm run qa -- output/demo/demo-cn-shorts-9x16.mp4
```
