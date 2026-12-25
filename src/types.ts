import { z } from "zod";

export const GitDiffLineSchema = z.object({
  kind: z.enum(["context", "removed", "added"]),
  lineNo: z.number().int().positive(),
  code: z.string(),
});

export const EvidenceCardSchema = z.object({
  /** Local image file path (relative to script JSON or absolute) */
  imagePath: z.string().optional(),
  /** Rendered filename copied into Remotion publicDir */
  file: z.string().optional(),
  urlLabel: z.string(),
  badge: z.string(),
});

export const QuoteItemSchema = z.object({
  author: z.string(),
  role: z.string().optional(),
  text: z.string(),
});

export const BulletItemSchema = z.object({
  tag: z.string(),
  title: z.string(),
  detail: z.string(),
});

export const SceneSpecSchema = z.object({
  /** Layout preset for this scene */
  layout: z.enum(["hook", "evidence-diff", "quotes", "bullets", "verdict"]),
  /** Background theme: dark editorial black or archival cream */
  theme: z.enum(["dark", "cream"]).default("dark"),
  /** Spoken Chinese/bilingual narration for this scene */
  narration: z.string().min(4),
  /** Optional anchor phrase at the start of this scene's narration for exact audio boundary snapping */
  anchorPhrase: z.string().optional(),
  /** Optional headline kicker / eyebrow */
  kicker: z.string().optional(),
  /** Optional stat pill on top right */
  statBadge: z.string().optional(),
  /** Main display title (line 1) */
  headline: z.string(),
  /** Optional second display line (highlighted in accent color) */
  headlineAccent: z.string().optional(),
  /** Optional rough-notation highlighted substring inside headline */
  highlightWord: z.string().optional(),
  /** Optional summary box or callout line */
  callout: z.string().optional(),
  /** Optional pattern-interrupt floating banner popup */
  popup: z.string().optional(),
  /** Optional real moving video clip (local path relative to script JSON or absolute) */
  videoClip: z
    .object({
      videoPath: z.string(),
      file: z.string().optional(),
      label: z.string().optional(),
      credit: z.string().optional(),
    })
    .optional(),
  /** Optional authentic webpage/screenshot evidence window */
  evidence: EvidenceCardSchema.optional(),
  /** Optional Git/code diff card */
  codeDiff: z
    .object({
      fileName: z.string(),
      badgeText: z.string().default("DIFF"),
      lines: z.array(GitDiffLineSchema).min(1),
    })
    .optional(),
  /** Optional community quote cards (for layout="quotes") */
  quotes: z.array(QuoteItemSchema).optional(),
  /** Optional structured takeaway bullets (for layout="bullets") */
  bullets: z.array(BulletItemSchema).optional(),
  /** Optional closing CTA prompt (for layout="verdict") */
  cta: z.string().optional(),
});

export const ShortScriptSchema = z.object({
  id: z.string().min(1),
  brand: z
    .object({
      name: z.string().default("TECH BRIEF"),
      badge: z.string().default("技术快报"),
      episodeTag: z.string().default("EP.01"),
      accentColor: z.string().default("#FF4D1A"),
    })
    .default({}),
  title: z.string().min(2),
  hashtags: z.array(z.string()).default(["#AI编程", "#开源项目", "#技术分享"]),
  cover: z
    .object({
      kicker: z.string().default("硬核速览"),
      line1: z.string(),
      line2: z.string(),
      line3: z.string().optional(),
      subtitle: z.string(),
      tags: z.array(z.string()).max(4).default([]),
      receipts: z.array(z.string()).max(3).default([]),
    })
    .optional(),
  audio: z
    .object({
      ttsProvider: z.enum(["edge", "gemini", "wav", "mock"]).default("edge"),
      voice: z.string().optional(),
      rate: z.string().default("+15%"),
      style: z
        .string()
        .default("清晰利落、节奏紧凑、富有观点表达力的中文科技短视频主播，标准普通话。"),
      customWavPath: z.string().optional(),
      bgmBpm: z.number().min(70).max(160).default(114),
      bgmPath: z.string().optional(),
      enableSfx: z.boolean().default(true),
      targetLufs: z.number().default(-14),
      /** Optional phrase-to-pinyin overrides automatically populated by an AI Agent for rare slang/proper nouns */
      pronunciations: z.record(z.string(), z.string()).optional(),
    })
    .default({}),
  captions: z
    .object({
      maxCharsPerLine: z.number().int().min(10).max(20).default(15),
      /** Optional brand-new slang/proper nouns automatically emitted by an AI Agent to keep on one line */
      keepTogether: z.array(z.string()).optional(),
    })
    .default({}),
  scenes: z.array(SceneSpecSchema).min(2).max(8),
});

export type GitDiffLine = z.infer<typeof GitDiffLineSchema>;
export type EvidenceCard = z.infer<typeof EvidenceCardSchema>;
export type QuoteItem = z.infer<typeof QuoteItemSchema>;
export type BulletItem = z.infer<typeof BulletItemSchema>;
export type SceneSpec = z.infer<typeof SceneSpecSchema>;
export type ShortScript = z.infer<typeof ShortScriptSchema>;

export interface TimedCaption {
  startSec: number;
  endSec: number;
  text: string;
}

export interface RenderedSceneTiming {
  index: number;
  startSec: number;
  durationSec: number;
  spec: SceneSpec;
}

export type EditorialVideoProps = {
  script: ShortScript;
  fps: number;
  width: number;
  height: number;
  totalDurationSec: number;
  masterAudioFile: string;
  timedCaptions: TimedCaption[];
  scenes: RenderedSceneTiming[];
};

export type EditorialCoverProps = {
  script: ShortScript;
};
