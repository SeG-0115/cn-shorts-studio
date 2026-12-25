import React from "react";
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { noise2D } from "@remotion/noise";
import {
  Circle as RoughCircle,
  Highlight as RoughHighlight,
  Underline as RoughUnderline,
} from "@remotion/rough-notation";
import {
  AlertTriangle,
  Bookmark,
  Check,
  Flame,
  GitCompare,
  Sparkles,
  Terminal,
  Zap,
} from "lucide-react";
import type { GitDiffLine, TimedCaption } from "../types.js";

export const EDITORIAL_COLORS = {
  black: "#0B0B0B",
  panel: "#151513",
  panelElevated: "#1E1D1A",
  cream: "#F3EFE6",
  accent: "#FF4D1A",
  white: "#FAF8F4",
  muted: "#8E8A82",
  diffRedBg: "rgba(239, 68, 68, 0.16)",
  diffRedText: "#FCA5A5",
  diffGreenBg: "rgba(34, 197, 94, 0.16)",
  diffGreenText: "#86EFAC",
} as const;

export const EDITORIAL_FONTS = {
  serif: '"Noto Serif CJK SC", "Songti SC", "Georgia", "SimSun", serif',
  sans: '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", "Segoe UI", sans-serif',
  mono: '"Cascadia Code", "JetBrains Mono", "Consolas", monospace',
} as const;

/**
 * 9:16 Douyin / Xiaohongshu / Bilibili vertical safe-zone constants (1080x1920):
 * - top >= 160px clears search bar and tab strip
 * - right >= 120px clears like/comment/bookmark/share buttons
 * - bottom >= 340px (captions locked at 360px) clears bottom title & hashtags
 */
export const SAFE_ZONE = {
  top: 164,
  left: 56,
  right: 124,
  bottom: 360,
  captionBottom: 360,
} as const;

const CLAMP = {
  extrapolateLeft: "clamp" as const,
  extrapolateRight: "clamp" as const,
};

export type VectorIconName =
  | "check"
  | "alert"
  | "zap"
  | "terminal"
  | "flame"
  | "bookmark"
  | "diff"
  | "sparkles";

export const VectorIcon: React.FC<{
  name: VectorIconName;
  size?: number;
  color?: string;
  strokeWidth?: number;
}> = ({ name, size = 28, color = EDITORIAL_COLORS.accent, strokeWidth = 2.4 }) => {
  switch (name) {
    case "check":
      return <Check size={size} color={color} strokeWidth={strokeWidth} />;
    case "alert":
      return <AlertTriangle size={size} color={color} strokeWidth={strokeWidth} />;
    case "zap":
      return <Zap size={size} color={color} strokeWidth={strokeWidth} />;
    case "terminal":
      return <Terminal size={size} color={color} strokeWidth={strokeWidth} />;
    case "flame":
      return <Flame size={size} color={color} strokeWidth={strokeWidth} />;
    case "bookmark":
      return <Bookmark size={size} color={color} strokeWidth={strokeWidth} />;
    case "diff":
      return <GitCompare size={size} color={color} strokeWidth={strokeWidth} />;
    case "sparkles":
      return <Sparkles size={size} color={color} strokeWidth={strokeWidth} />;
  }
};

export const HalftoneGrain: React.FC<{
  dark?: boolean;
  opacity?: number;
  seed?: string;
}> = ({ dark = false, opacity, seed = "editorial-grain" }) => {
  const frame = useCurrentFrame();
  const steppedFrame = Math.floor(frame / 2);
  const dx = noise2D(`${seed}-x`, steppedFrame * 0.08, 0) * 3;
  const dy = noise2D(`${seed}-y`, 0, steppedFrame * 0.08) * 3;

  return (
    <AbsoluteFill
      style={{
        pointerEvents: "none",
        opacity: opacity ?? (dark ? 0.08 : 0.055),
        backgroundImage: dark
          ? "radial-gradient(rgba(255,255,255,0.45) 1px, transparent 0)"
          : "radial-gradient(rgba(11,11,11,0.48) 1px, transparent 0)",
        backgroundSize: "10px 10px",
        backgroundPosition: `${dx.toFixed(2)}px ${dy.toFixed(2)}px`,
      }}
    />
  );
};

export const SafetyFrame: React.FC<{
  children: React.ReactNode;
  top?: number;
  left?: number;
  right?: number;
  bottom?: number;
  style?: React.CSSProperties;
}> = ({
  children,
  top = SAFE_ZONE.top,
  left = SAFE_ZONE.left,
  right = SAFE_ZONE.right,
  bottom = SAFE_ZONE.bottom,
  style,
}) => {
  const safeTop = Math.max(160, top);
  const safeRight = Math.max(120, right);
  const safeBottom = Math.max(340, bottom);

  return (
    <div
      style={{
        position: "absolute",
        top: safeTop,
        left,
        right: safeRight,
        bottom: safeBottom,
        display: "flex",
        flexDirection: "column",
        ...style,
      }}
    >
      {children}
    </div>
  );
};

export const BrandHeader: React.FC<{
  brandName: string;
  badgeText: string;
  episodeTag?: string;
  accentColor?: string;
  inverted?: boolean;
  hideBeforeSec?: number;
}> = ({
  brandName,
  badgeText,
  episodeTag,
  accentColor = EDITORIAL_COLORS.accent,
  inverted = false,
  hideBeforeSec = 0,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const startFrame = Math.round(hideBeforeSec * fps);
  if (frame < startFrame) return null;

  const sp =
    startFrame > 0
      ? spring({ frame: frame - startFrame, fps, config: { damping: 18, stiffness: 180 } })
      : 1;

  return (
    <div
      style={{
        position: "absolute",
        top: SAFE_ZONE.top,
        left: SAFE_ZONE.left,
        right: SAFE_ZONE.right,
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        zIndex: 65,
        opacity: sp,
        transform: `translateY(${interpolate(sp, [0, 1], [-18, 0])}px)`,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <span
          style={{
            fontFamily: EDITORIAL_FONTS.sans,
            fontSize: 30,
            fontWeight: 900,
            color: inverted ? EDITORIAL_COLORS.black : accentColor,
            letterSpacing: 2,
          }}
        >
          {brandName}
        </span>
        {episodeTag ? (
          <span
            style={{
              backgroundColor: inverted ? "rgba(11,11,11,0.10)" : "rgba(11,11,11,0.82)",
              border: `2px solid ${inverted ? EDITORIAL_COLORS.black : "rgba(255,255,255,0.24)"}`,
              color: inverted ? EDITORIAL_COLORS.black : EDITORIAL_COLORS.cream,
              fontFamily: EDITORIAL_FONTS.mono,
              fontSize: 17,
              fontWeight: 800,
              padding: "4px 10px",
            }}
          >
            {episodeTag}
          </span>
        ) : null}
      </div>

      <div
        style={{
          display: "inline-flex",
          alignItems: "center",
          backgroundColor: inverted ? EDITORIAL_COLORS.black : accentColor,
          padding: "6px 14px",
          borderRadius: 4,
        }}
      >
        <span
          style={{
            fontFamily: EDITORIAL_FONTS.sans,
            fontSize: 24,
            fontWeight: 900,
            color: EDITORIAL_COLORS.white,
            letterSpacing: 1.5,
            lineHeight: 1.1,
          }}
        >
          {badgeText}
        </span>
      </div>
    </div>
  );
};

export const CameraRig: React.FC<{
  children: React.ReactNode;
  dur: number;
  scaleFrom?: number;
  scaleTo?: number;
  panYFrom?: number;
  panYTo?: number;
}> = ({ children, dur, scaleFrom = 1.0, scaleTo = 1.04, panYFrom = 0, panYTo = -10 }) => {
  const frame = useCurrentFrame();
  const safeDur = Math.max(1, dur);
  const scale = interpolate(frame, [0, safeDur], [scaleFrom, scaleTo], CLAMP);
  const panY = interpolate(frame, [0, safeDur], [panYFrom, panYTo], CLAMP);

  return (
    <AbsoluteFill
      style={{
        transform: `translateY(${panY.toFixed(2)}px) scale(${scale.toFixed(4)})`,
        transformOrigin: "center center",
      }}
    >
      {children}
    </AbsoluteFill>
  );
};

export const SlashBridge: React.FC<{ color?: string }> = ({ color = EDITORIAL_COLORS.accent }) => {
  const frame = useCurrentFrame();
  if (frame > 10) return null;
  const x = interpolate(frame, [0, 4, 10], [-1280, 0, 1320], CLAMP);
  const opacity = interpolate(frame, [0, 2, 7, 10], [0, 0.94, 0.94, 0], CLAMP);

  return (
    <AbsoluteFill style={{ pointerEvents: "none", zIndex: 90, overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          top: -120,
          bottom: -120,
          left: 0,
          width: 420,
          backgroundColor: color,
          transform: `translateX(${x.toFixed(1)}px) skewX(-16deg)`,
          opacity,
        }}
      />
    </AbsoluteFill>
  );
};

export const RoughAnnotation: React.FC<{
  children: React.ReactNode;
  variant?: "underline" | "highlight" | "circle";
  color?: string;
  startFrame?: number;
  durationFrames?: number;
  seed?: number;
}> = ({
  children,
  variant = "underline",
  color = EDITORIAL_COLORS.accent,
  startFrame = 8,
  durationFrames = 14,
  seed = 7,
}) => {
  const frame = useCurrentFrame();
  const progress = interpolate(frame, [startFrame, startFrame + durationFrames], [0, 1], CLAMP);

  if (variant === "circle") {
    return (
      <RoughCircle color={color} strokeWidth={5} padding={8} progress={progress} seed={seed}>
        <span>{children}</span>
      </RoughCircle>
    );
  }
  if (variant === "highlight") {
    return (
      <RoughHighlight color={color} strokeWidth={28} padding={4} progress={progress} seed={seed}>
        <span>{children}</span>
      </RoughHighlight>
    );
  }
  return (
    <RoughUnderline color={color} strokeWidth={6} padding={4} progress={progress} seed={seed}>
      <span>{children}</span>
    </RoughUnderline>
  );
};

export const HookHeadline: React.FC<{
  kicker?: string;
  statBadge?: string;
  line1: string;
  line2?: string;
  accentColor?: string;
}> = ({ kicker, statBadge, line1, line2, accentColor = EDITORIAL_COLORS.accent }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const sp = spring({ frame, fps, config: { damping: 16, stiffness: 210 } });

  return (
    <div
      style={{
        opacity: sp,
        transform: `translateY(${interpolate(sp, [0, 1], [18, 0])}px)`,
      }}
    >
      {(kicker || statBadge) && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 14,
            gap: 12,
          }}
        >
          {kicker ? (
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                backgroundColor: accentColor,
                color: EDITORIAL_COLORS.white,
                fontFamily: EDITORIAL_FONTS.sans,
                fontSize: 22,
                fontWeight: 900,
                padding: "6px 14px",
              }}
            >
              <VectorIcon name="flame" size={20} color={EDITORIAL_COLORS.white} />
              <span>{kicker}</span>
            </div>
          ) : (
            <div />
          )}
          {statBadge ? (
            <span
              style={{
                fontFamily: EDITORIAL_FONTS.mono,
                fontSize: 20,
                fontWeight: 900,
                color: accentColor,
                border: `2px solid ${accentColor}`,
                padding: "4px 12px",
              }}
            >
              {statBadge}
            </span>
          ) : null}
        </div>
      )}

      <div
        style={{
          fontFamily: EDITORIAL_FONTS.serif,
          fontSize: 64,
          fontWeight: 900,
          color: EDITORIAL_COLORS.white,
          lineHeight: 1.15,
          letterSpacing: -0.5,
        }}
      >
        <div>{line1}</div>
        {line2 ? <div style={{ color: accentColor, marginTop: 4 }}>{line2}</div> : null}
      </div>
    </div>
  );
};

export const GitDiffCard: React.FC<{
  fileName: string;
  badgeText?: string;
  lines: GitDiffLine[];
  focusStartFrame?: number;
  accentColor?: string;
}> = ({
  fileName,
  badgeText = "DIFF",
  lines,
  focusStartFrame = 10,
  accentColor = EDITORIAL_COLORS.accent,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const cardSp = spring({ frame: Math.max(0, frame - 4), fps, config: { damping: 18, stiffness: 180 } });

  return (
    <div
      style={{
        width: "100%",
        backgroundColor: "#141412",
        border: `3px solid ${EDITORIAL_COLORS.black}`,
        boxShadow: `8px 10px 0 ${EDITORIAL_COLORS.black}`,
        overflow: "hidden",
        opacity: cardSp,
        transform: `translateY(${interpolate(cardSp, [0, 1], [16, 0])}px)`,
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "10px 16px",
          backgroundColor: "#1F1E1B",
          borderBottom: "2px solid rgba(255,255,255,0.12)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <VectorIcon name="diff" size={18} color={accentColor} />
          <span
            style={{
              fontFamily: EDITORIAL_FONTS.mono,
              fontSize: 18,
              fontWeight: 800,
              color: EDITORIAL_COLORS.cream,
            }}
          >
            {fileName}
          </span>
        </div>
        <span
          style={{
            backgroundColor: accentColor,
            color: EDITORIAL_COLORS.white,
            fontFamily: EDITORIAL_FONTS.mono,
            fontSize: 14,
            fontWeight: 900,
            padding: "3px 10px",
          }}
        >
          {badgeText}
        </span>
      </div>

      <div style={{ padding: "12px 0" }}>
        {lines.map((line, idx) => {
          const lineSp = spring({
            frame: Math.max(0, frame - (focusStartFrame + idx * 5)),
            fps,
            config: { damping: 18, stiffness: 200 },
          });
          const bg =
            line.kind === "removed"
              ? EDITORIAL_COLORS.diffRedBg
              : line.kind === "added"
                ? EDITORIAL_COLORS.diffGreenBg
                : "transparent";
          const fg =
            line.kind === "removed"
              ? EDITORIAL_COLORS.diffRedText
              : line.kind === "added"
                ? EDITORIAL_COLORS.diffGreenText
                : "#D4CFC4";
          const prefix = line.kind === "removed" ? "-" : line.kind === "added" ? "+" : " ";

          return (
            <div
              key={`${line.lineNo}-${idx}`}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "7px 16px",
                backgroundColor: bg,
                fontFamily: EDITORIAL_FONTS.mono,
                fontSize: 20,
                fontWeight: 700,
                color: fg,
                opacity: lineSp,
                transform: `translateX(${interpolate(lineSp, [0, 1], [-12, 0])}px)`,
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
              }}
            >
              <span style={{ color: EDITORIAL_COLORS.muted, width: 26, flexShrink: 0 }}>
                {line.lineNo}
              </span>
              <span style={{ fontWeight: 900, width: 16, flexShrink: 0 }}>{prefix}</span>
              <span style={{ flex: 1 }}>{line.code}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const FloatingPopupBanner: React.FC<{
  text: string;
  startFrame: number;
  endFrame: number;
  accentColor?: string;
}> = ({ text, startFrame, endFrame, accentColor = EDITORIAL_COLORS.accent }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (frame < startFrame || frame > endFrame) return null;

  const sp = spring({
    frame: frame - startFrame,
    fps,
    config: { damping: 14, stiffness: 240 },
  });

  return (
    <div
      style={{
        position: "absolute",
        top: 640,
        left: 72,
        right: 124,
        zIndex: 82,
        display: "flex",
        justifyContent: "center",
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          backgroundColor: accentColor,
          color: EDITORIAL_COLORS.white,
          border: `4px solid ${EDITORIAL_COLORS.black}`,
          boxShadow: "10px 12px 0 #0B0B0B",
          padding: "14px 22px",
          transform: `scale(${interpolate(sp, [0, 1], [0.85, 1.0], CLAMP)}) rotate(-1.5deg)`,
          fontFamily: EDITORIAL_FONTS.serif,
          fontSize: 32,
          fontWeight: 900,
          textAlign: "center",
          lineHeight: 1.25,
        }}
      >
        {text}
      </div>
    </div>
  );
};

export const SafeZoneCaptions: React.FC<{
  captions: TimedCaption[];
  darkBg: boolean;
}> = ({ captions, darkBg }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const active = captions.find((c) => t >= c.startSec && t < c.endSec);
  if (!active) return null;

  return (
    <div
      style={{
        position: "absolute",
        bottom: SAFE_ZONE.captionBottom,
        left: 56,
        right: 124,
        zIndex: 80,
        display: "flex",
        justifyContent: "center",
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          maxWidth: 880,
          textAlign: "center",
          fontFamily: EDITORIAL_FONTS.sans,
          fontSize: 44,
          fontWeight: 900,
          lineHeight: 1.32,
          whiteSpace: "pre-line",
          color: darkBg ? EDITORIAL_COLORS.white : EDITORIAL_COLORS.black,
          textShadow: darkBg
            ? "0 3px 16px rgba(0,0,0,0.92), 0 0 2px #000"
            : "0 2px 10px rgba(243,239,230,0.95)",
        }}
      >
        {active.text}
      </div>
    </div>
  );
};
