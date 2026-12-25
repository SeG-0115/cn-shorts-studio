import React from "react";
import {
  AbsoluteFill,
  Audio,
  Img,
  OffthreadVideo,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import type {
  EditorialCoverProps,
  EditorialVideoProps,
  EvidenceCard,
  SceneSpec,
} from "../types.js";
import {
  BrandHeader,
  CameraRig,
  EDITORIAL_COLORS,
  EDITORIAL_FONTS,
  FloatingPopupBanner,
  GitDiffCard,
  HalftoneGrain,
  HookHeadline,
  RoughAnnotation,
  SAFE_ZONE,
  SafeZoneCaptions,
  SafetyFrame,
  SlashBridge,
  VectorIcon,
} from "./EditorialPrimitives.js";

const CLAMP = {
  extrapolateLeft: "clamp" as const,
  extrapolateRight: "clamp" as const,
};

const VideoMonitor: React.FC<{
  file: string;
  label?: string;
  credit?: string;
  height?: number;
  accentColor: string;
}> = ({ file, label, credit, height = 390, accentColor }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const sp = spring({ frame, fps, config: { damping: 18, stiffness: 160 } });

  return (
    <div
      style={{
        width: "100%",
        height,
        position: "relative",
        border: `4px solid ${accentColor}`,
        boxShadow: `10px 12px 0 ${accentColor}`,
        backgroundColor: "#0B0B0B",
        overflow: "hidden",
        opacity: sp,
        transform: `translateY(${interpolate(sp, [0, 1], [16, 0])}px)`,
      }}
    >
      <OffthreadVideo
        src={staticFile(file)}
        muted
        style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "center 20%" }}
      />
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "linear-gradient(180deg, rgba(11,11,11,0.52) 0%, rgba(11,11,11,0) 34%, rgba(11,11,11,0.82) 100%)",
        }}
      />
      {label ? (
        <div
          style={{
            position: "absolute",
            top: 14,
            left: 14,
            backgroundColor: accentColor,
            color: EDITORIAL_COLORS.white,
            fontFamily: EDITORIAL_FONTS.mono,
            fontSize: 16,
            fontWeight: 900,
            padding: "5px 12px",
          }}
        >
          {label}
        </div>
      ) : null}
      {credit ? (
        <div
          style={{
            position: "absolute",
            left: 16,
            right: 16,
            bottom: 12,
            fontFamily: EDITORIAL_FONTS.sans,
            fontSize: 18,
            fontWeight: 800,
            color: EDITORIAL_COLORS.cream,
          }}
        >
          {credit}
        </div>
      ) : null}
    </div>
  );
};

const EvidenceWindow: React.FC<{
  ev: EvidenceCard;
  height?: number;
  dark?: boolean;
  accentColor: string;
}> = ({ ev, height = 350, dark = false, accentColor }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const sp = spring({ frame, fps, config: { damping: 16, stiffness: 180 } });
  const zoom = interpolate(frame, [0, 280], [1.0, 1.06], CLAMP);

  if (!ev.file) return null;

  return (
    <div
      style={{
        width: "100%",
        height,
        backgroundColor: "#141412",
        border: `4px solid ${dark ? accentColor : EDITORIAL_COLORS.black}`,
        boxShadow: `10px 12px 0 ${accentColor}`,
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        opacity: sp,
        transform: `translateY(${interpolate(sp, [0, 1], [16, 0])}px)`,
      }}
    >
      <div
        style={{
          height: 38,
          backgroundColor: EDITORIAL_COLORS.black,
          borderBottom: `2px solid ${accentColor}`,
          padding: "0 14px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexShrink: 0,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, overflow: "hidden" }}>
          <VectorIcon name="check" size={16} color={accentColor} />
          <span
            style={{
              fontFamily: EDITORIAL_FONTS.mono,
              fontSize: 15,
              fontWeight: 800,
              color: EDITORIAL_COLORS.cream,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {ev.urlLabel}
          </span>
        </div>
        <span
          style={{
            backgroundColor: accentColor,
            color: EDITORIAL_COLORS.white,
            fontFamily: EDITORIAL_FONTS.sans,
            fontSize: 14,
            fontWeight: 900,
            padding: "2px 10px",
            flexShrink: 0,
          }}
        >
          {ev.badge}
        </span>
      </div>
      <div style={{ flex: 1, overflow: "hidden", backgroundColor: "#FAF8F4" }}>
        <Img
          src={staticFile(ev.file)}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            objectPosition: "top center",
            transform: `scale(${zoom.toFixed(4)})`,
            transformOrigin: "center top",
          }}
        />
      </div>
    </div>
  );
};

const HighlightedHeading: React.FC<{
  text: string;
  highlightWord?: string;
  color: string;
  accentColor: string;
  variant?: "underline" | "circle";
  seed?: number;
}> = ({ text, highlightWord, color, accentColor, variant = "underline", seed = 11 }) => {
  if (!highlightWord || !text.includes(highlightWord)) {
    return <span style={{ color }}>{text}</span>;
  }
  const idx = text.indexOf(highlightWord);
  const before = text.slice(0, idx);
  const after = text.slice(idx + highlightWord.length);
  return (
    <span style={{ color }}>
      {before}
      <RoughAnnotation variant={variant} color={accentColor} startFrame={6} seed={seed}>
        {highlightWord}
      </RoughAnnotation>
      {after}
    </span>
  );
};

const SceneRenderer: React.FC<{
  spec: SceneSpec;
  sceneIdx: number;
  dur: number;
  accentColor: string;
}> = ({ spec, sceneIdx, dur, accentColor }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const isDark = spec.theme === "dark";
  const bgColor = isDark ? EDITORIAL_COLORS.black : EDITORIAL_COLORS.cream;
  const fgColor = isDark ? EDITORIAL_COLORS.white : EDITORIAL_COLORS.black;
  const cardBg = isDark ? EDITORIAL_COLORS.panelElevated : EDITORIAL_COLORS.white;
  const sp = spring({ frame: Math.max(0, frame - 8), fps, config: { damping: 16, stiffness: 190 } });

  return (
    <AbsoluteFill style={{ backgroundColor: bgColor }}>
      {sceneIdx > 0 ? <SlashBridge color={isDark ? EDITORIAL_COLORS.cream : accentColor} /> : null}
      <CameraRig dur={dur} scaleFrom={1.0} scaleTo={1.035} panYFrom={0} panYTo={-10}>
        <HalftoneGrain dark={isDark} seed={`scene-${sceneIdx}`} />
        <SafetyFrame top={236} bottom={420}>
          {spec.layout === "hook" ? (
            <>
              {spec.videoClip?.file ? (
                <div style={{ marginBottom: 22 }}>
                  <VideoMonitor
                    file={spec.videoClip.file}
                    label={spec.videoClip.label}
                    credit={spec.videoClip.credit}
                    height={390}
                    accentColor={accentColor}
                  />
                </div>
              ) : null}

              <HookHeadline
                kicker={spec.kicker}
                statBadge={spec.statBadge}
                line1={spec.headline}
                line2={spec.headlineAccent}
                accentColor={accentColor}
              />

              {spec.codeDiff ? (
                <div style={{ marginTop: 22 }}>
                  <GitDiffCard
                    fileName={spec.codeDiff.fileName}
                    badgeText={spec.codeDiff.badgeText}
                    lines={spec.codeDiff.lines}
                    focusStartFrame={12}
                    accentColor={accentColor}
                  />
                </div>
              ) : null}

              {spec.callout ? (
                <div
                  style={{
                    marginTop: 22,
                    backgroundColor: isDark ? EDITORIAL_COLORS.panel : EDITORIAL_COLORS.white,
                    borderLeft: `8px solid ${accentColor}`,
                    padding: "18px 22px",
                    opacity: sp,
                    transform: `translateY(${interpolate(sp, [0, 1], [14, 0])}px)`,
                  }}
                >
                  <div
                    style={{
                      fontFamily: EDITORIAL_FONTS.sans,
                      fontSize: 26,
                      fontWeight: 900,
                      color: isDark ? EDITORIAL_COLORS.cream : EDITORIAL_COLORS.black,
                      lineHeight: 1.4,
                    }}
                  >
                    {spec.callout}
                  </div>
                </div>
              ) : null}
            </>
          ) : null}

          {spec.layout === "evidence-diff" ? (
            <>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "baseline",
                  borderBottom: `4px solid ${isDark ? accentColor : EDITORIAL_COLORS.black}`,
                  paddingBottom: 10,
                  marginBottom: 16,
                }}
              >
                <span style={{ fontFamily: EDITORIAL_FONTS.serif, fontSize: 44, fontWeight: 900 }}>
                  <HighlightedHeading
                    text={spec.headline}
                    highlightWord={spec.highlightWord}
                    color={fgColor}
                    accentColor={accentColor}
                    seed={sceneIdx + 20}
                  />
                </span>
                {spec.statBadge ? (
                  <span
                    style={{
                      fontFamily: EDITORIAL_FONTS.mono,
                      fontSize: 18,
                      fontWeight: 900,
                      color: accentColor,
                    }}
                  >
                    {spec.statBadge}
                  </span>
                ) : null}
              </div>

              {spec.evidence?.file ? (
                <div style={{ marginBottom: 18 }}>
                  <EvidenceWindow ev={spec.evidence} height={350} dark={isDark} accentColor={accentColor} />
                </div>
              ) : null}

              {spec.codeDiff ? (
                <GitDiffCard
                  fileName={spec.codeDiff.fileName}
                  badgeText={spec.codeDiff.badgeText}
                  lines={spec.codeDiff.lines}
                  focusStartFrame={12}
                  accentColor={accentColor}
                />
              ) : null}

              {spec.callout ? (
                <div
                  style={{
                    marginTop: 18,
                    backgroundColor: cardBg,
                    border: `3px solid ${EDITORIAL_COLORS.black}`,
                    borderLeft: `10px solid ${accentColor}`,
                    padding: "16px 20px",
                    opacity: sp,
                  }}
                >
                  <div
                    style={{
                      fontFamily: EDITORIAL_FONTS.sans,
                      fontSize: 25,
                      fontWeight: 900,
                      color: fgColor,
                      lineHeight: 1.4,
                    }}
                  >
                    {spec.callout}
                  </div>
                </div>
              ) : null}
            </>
          ) : null}

          {spec.layout === "quotes" ? (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
                <VectorIcon name="flame" size={28} color={accentColor} />
                <span style={{ fontFamily: EDITORIAL_FONTS.serif, fontSize: 44, fontWeight: 900 }}>
                  <HighlightedHeading
                    text={spec.headline}
                    highlightWord={spec.highlightWord}
                    color={fgColor}
                    accentColor={accentColor}
                    seed={sceneIdx + 40}
                  />
                </span>
              </div>

              {spec.evidence?.file ? (
                <div style={{ marginBottom: 18 }}>
                  <EvidenceWindow ev={spec.evidence} height={350} dark={isDark} accentColor={accentColor} />
                </div>
              ) : null}

              <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                {(spec.quotes ?? []).map((q, qIdx) => {
                  const qSp = spring({
                    frame: Math.max(0, frame - (8 + qIdx * 12)),
                    fps,
                    config: { damping: 16, stiffness: 180 },
                  });
                  return (
                    <div
                      key={`${q.author}-${qIdx}`}
                      style={{
                        backgroundColor: cardBg,
                        borderLeft: `8px solid ${qIdx === 0 ? accentColor : EDITORIAL_COLORS.cream}`,
                        padding: "18px 22px",
                        opacity: qSp,
                        transform: `translateX(${interpolate(qSp, [0, 1], [-18, 0])}px)`,
                      }}
                    >
                      <div
                        style={{
                          fontFamily: EDITORIAL_FONTS.mono,
                          fontSize: 18,
                          fontWeight: 900,
                          color: accentColor,
                          marginBottom: 6,
                        }}
                      >
                        {q.author}
                        {q.role ? ` · ${q.role}` : ""}
                      </div>
                      <div
                        style={{
                          fontFamily: EDITORIAL_FONTS.sans,
                          fontSize: 26,
                          fontWeight: 900,
                          color: fgColor,
                          lineHeight: 1.4,
                        }}
                      >
                        “{q.text}”
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : null}

          {spec.layout === "bullets" ? (
            <>
              <div
                style={{
                  borderBottom: `4px solid ${isDark ? accentColor : EDITORIAL_COLORS.black}`,
                  paddingBottom: 10,
                  marginBottom: 20,
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "baseline",
                }}
              >
                <span style={{ fontFamily: EDITORIAL_FONTS.serif, fontSize: 44, fontWeight: 900 }}>
                  <HighlightedHeading
                    text={spec.headline}
                    highlightWord={spec.highlightWord}
                    color={fgColor}
                    accentColor={accentColor}
                    seed={sceneIdx + 60}
                  />
                </span>
                {spec.statBadge ? (
                  <span style={{ fontFamily: EDITORIAL_FONTS.mono, fontSize: 18, fontWeight: 900, color: accentColor }}>
                    {spec.statBadge}
                  </span>
                ) : null}
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                {(spec.bullets ?? []).map((item, bIdx) => {
                  const bSp = spring({
                    frame: Math.max(0, frame - (6 + bIdx * 10)),
                    fps,
                    config: { damping: 16, stiffness: 190 },
                  });
                  return (
                    <div
                      key={`${item.tag}-${bIdx}`}
                      style={{
                        backgroundColor: cardBg,
                        border: `3px solid ${isDark ? "rgba(255,255,255,0.16)" : EDITORIAL_COLORS.black}`,
                        boxShadow: isDark ? "none" : `6px 8px 0 ${EDITORIAL_COLORS.black}`,
                        padding: "18px 20px",
                        opacity: bSp,
                        transform: `translateY(${interpolate(bSp, [0, 1], [16, 0])}px)`,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
                        <span
                          style={{
                            backgroundColor: accentColor,
                            color: EDITORIAL_COLORS.white,
                            fontFamily: EDITORIAL_FONTS.mono,
                            fontSize: 15,
                            fontWeight: 900,
                            padding: "2px 9px",
                          }}
                        >
                          {item.tag}
                        </span>
                        <span
                          style={{
                            fontFamily: EDITORIAL_FONTS.serif,
                            fontSize: 30,
                            fontWeight: 900,
                            color: fgColor,
                          }}
                        >
                          {item.title}
                        </span>
                      </div>
                      <div
                        style={{
                          fontFamily: EDITORIAL_FONTS.sans,
                          fontSize: 23,
                          fontWeight: 700,
                          color: isDark ? EDITORIAL_COLORS.cream : "#2B2925",
                          lineHeight: 1.4,
                        }}
                      >
                        {item.detail}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : null}

          {spec.layout === "verdict" ? (
            <>
              {spec.videoClip?.file ? (
                <div style={{ marginBottom: 20 }}>
                  <VideoMonitor
                    file={spec.videoClip.file}
                    label={spec.videoClip.label}
                    credit={spec.videoClip.credit}
                    height={340}
                    accentColor={accentColor}
                  />
                </div>
              ) : null}

              <div
                style={{
                  fontFamily: EDITORIAL_FONTS.serif,
                  fontSize: 56,
                  fontWeight: 900,
                  lineHeight: 1.24,
                  marginBottom: 18,
                }}
              >
                <HighlightedHeading
                  text={spec.headline}
                  highlightWord={spec.highlightWord}
                  color={fgColor}
                  accentColor={accentColor}
                  variant="circle"
                  seed={sceneIdx + 80}
                />
                {spec.headlineAccent ? (
                  <div style={{ color: accentColor, marginTop: 8 }}>{spec.headlineAccent}</div>
                ) : null}
              </div>

              {spec.callout ? (
                <div
                  style={{
                    backgroundColor: cardBg,
                    borderLeft: `8px solid ${accentColor}`,
                    padding: "18px 22px",
                    marginBottom: 18,
                    opacity: sp,
                  }}
                >
                  <div
                    style={{
                      fontFamily: EDITORIAL_FONTS.sans,
                      fontSize: 26,
                      fontWeight: 900,
                      color: fgColor,
                      lineHeight: 1.45,
                    }}
                  >
                    {spec.callout}
                  </div>
                </div>
              ) : null}

              {spec.cta ? (
                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 10,
                    backgroundColor: accentColor,
                    color: EDITORIAL_COLORS.white,
                    padding: "14px 22px",
                    fontFamily: EDITORIAL_FONTS.sans,
                    fontSize: 26,
                    fontWeight: 900,
                    alignSelf: "flex-start",
                  }}
                >
                  <VectorIcon name="sparkles" size={24} color={EDITORIAL_COLORS.white} />
                  <span>{spec.cta}</span>
                </div>
              ) : null}
            </>
          ) : null}
        </SafetyFrame>
      </CameraRig>

      {spec.popup ? (
        <FloatingPopupBanner
          text={spec.popup}
          startFrame={Math.round(dur * 0.48)}
          endFrame={Math.round(dur * 0.86)}
          accentColor={accentColor}
        />
      ) : null}
    </AbsoluteFill>
  );
};

export const EditorialShortVideo: React.FC<EditorialVideoProps> = ({
  script,
  fps,
  masterAudioFile,
  timedCaptions,
  scenes,
}) => {
  const frame = useCurrentFrame();
  const accentColor = script.brand.accentColor;

  let offset = 0;
  const ranges = scenes.map((s) => {
    const dur = Math.max(1, Math.round(s.durationSec * fps));
    const start = offset;
    offset += dur;
    return { start, dur, scene: s };
  });

  const activeRange =
    ranges.find((r) => frame >= r.start && frame < r.start + r.dur) ?? ranges[ranges.length - 1];
  const isDarkBg = (activeRange?.scene.spec.theme ?? "dark") === "dark";

  return (
    <AbsoluteFill style={{ backgroundColor: EDITORIAL_COLORS.black }}>
      {masterAudioFile ? <Audio src={staticFile(masterAudioFile)} /> : null}

      {ranges.map((r, i) => (
        <Sequence key={`scene-${r.scene.index}`} from={r.start} durationInFrames={r.dur}>
          <SceneRenderer
            spec={r.scene.spec}
            sceneIdx={i}
            dur={r.dur}
            accentColor={accentColor}
          />
        </Sequence>
      ))}

      <BrandHeader
        brandName={script.brand.name}
        badgeText={script.brand.badge}
        episodeTag={script.brand.episodeTag}
        accentColor={accentColor}
        inverted={!isDarkBg}
        hideBeforeSec={0.8}
      />

      <SafeZoneCaptions captions={timedCaptions} darkBg={isDarkBg} />
    </AbsoluteFill>
  );
};

export const EditorialCover9x16: React.FC<EditorialCoverProps> = ({ script }) => {
  const accent = script.brand.accentColor;
  const cov = script.cover ?? {
    kicker: script.brand.badge,
    line1: script.scenes[0]?.headline ?? script.title,
    line2: script.scenes[0]?.headlineAccent ?? "",
    line3: "",
    subtitle: script.title,
    tags: script.hashtags.slice(0, 4).map((t) => t.replace(/^#/, "")),
    receipts: [],
  };

  return (
    <AbsoluteFill style={{ backgroundColor: EDITORIAL_COLORS.black }}>
      <HalftoneGrain dark seed="cover-9x16" />
      <SafetyFrame top={172} left={64} right={64} bottom={200}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span
            style={{
              fontFamily: EDITORIAL_FONTS.sans,
              fontSize: 34,
              fontWeight: 900,
              color: accent,
              letterSpacing: 2,
            }}
          >
            {script.brand.name} · {script.brand.episodeTag}
          </span>
          <span
            style={{
              backgroundColor: accent,
              color: EDITORIAL_COLORS.white,
              fontFamily: EDITORIAL_FONTS.sans,
              fontSize: 28,
              fontWeight: 900,
              padding: "6px 18px",
            }}
          >
            {script.brand.badge}
          </span>
        </div>

        <div style={{ marginTop: 150 }}>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 10,
              backgroundColor: accent,
              color: EDITORIAL_COLORS.white,
              fontFamily: EDITORIAL_FONTS.sans,
              fontSize: 26,
              fontWeight: 900,
              padding: "8px 18px",
              marginBottom: 28,
            }}
          >
            <VectorIcon name="flame" size={24} color={EDITORIAL_COLORS.white} />
            <span>{cov.kicker}</span>
          </div>

          <div
            style={{
              fontFamily: EDITORIAL_FONTS.serif,
              fontSize: 96,
              fontWeight: 900,
              color: EDITORIAL_COLORS.white,
              lineHeight: 1.14,
            }}
          >
            <div>{cov.line1}</div>
            {cov.line2 ? <div style={{ color: accent }}>{cov.line2}</div> : null}
            {cov.line3 ? <div>{cov.line3}</div> : null}
          </div>

          <div
            style={{
              marginTop: 44,
              backgroundColor: EDITORIAL_COLORS.cream,
              borderLeft: `10px solid ${accent}`,
              padding: "26px 28px",
              fontFamily: EDITORIAL_FONTS.sans,
              fontSize: 34,
              fontWeight: 900,
              color: EDITORIAL_COLORS.black,
              lineHeight: 1.4,
            }}
          >
            {cov.subtitle}
          </div>

          {cov.tags.length > 0 ? (
            <div style={{ display: "flex", gap: 14, marginTop: 28 }}>
              {cov.tags.slice(0, 4).map((tag) => (
                <div
                  key={tag}
                  style={{
                    flex: 1,
                    backgroundColor: EDITORIAL_COLORS.panelElevated,
                    borderTop: `5px solid ${accent}`,
                    padding: "16px 10px",
                    textAlign: "center",
                    fontFamily: EDITORIAL_FONTS.sans,
                    fontSize: 24,
                    fontWeight: 900,
                    color: EDITORIAL_COLORS.white,
                  }}
                >
                  {tag}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </SafetyFrame>
    </AbsoluteFill>
  );
};

export const EditorialCover16x9: React.FC<EditorialCoverProps> = ({ script }) => {
  const accent = script.brand.accentColor;
  const cov = script.cover ?? {
    kicker: script.brand.badge,
    line1: script.scenes[0]?.headline ?? script.title,
    line2: script.scenes[0]?.headlineAccent ?? "",
    subtitle: script.title,
    tags: [],
    receipts: script.scenes.slice(0, 3).map((s) => s.headline),
  };
  const receipts =
    cov.receipts.length > 0 ? cov.receipts : script.scenes.slice(0, 3).map((s) => s.headline);

  return (
    <AbsoluteFill style={{ backgroundColor: EDITORIAL_COLORS.black }}>
      <HalftoneGrain dark seed="cover-16x9" />
      <div
        style={{
          position: "absolute",
          inset: 72,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 56,
        }}
      >
        <div style={{ flex: 1.25 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 24 }}>
            <span
              style={{
                backgroundColor: accent,
                color: EDITORIAL_COLORS.white,
                fontFamily: EDITORIAL_FONTS.sans,
                fontSize: 28,
                fontWeight: 900,
                padding: "6px 18px",
              }}
            >
              {script.brand.badge} {script.brand.episodeTag}
            </span>
            <span
              style={{
                fontFamily: EDITORIAL_FONTS.mono,
                fontSize: 24,
                fontWeight: 800,
                color: EDITORIAL_COLORS.cream,
              }}
            >
              {cov.kicker}
            </span>
          </div>

          <div
            style={{
              fontFamily: EDITORIAL_FONTS.serif,
              fontSize: 82,
              fontWeight: 900,
              color: EDITORIAL_COLORS.white,
              lineHeight: 1.15,
            }}
          >
            <div>{cov.line1}</div>
            {cov.line2 ? <div style={{ color: accent }}>{cov.line2}</div> : null}
          </div>

          <div
            style={{
              marginTop: 28,
              fontFamily: EDITORIAL_FONTS.sans,
              fontSize: 32,
              fontWeight: 800,
              color: EDITORIAL_COLORS.cream,
              lineHeight: 1.4,
            }}
          >
            {cov.subtitle}
          </div>
        </div>

        <div
          style={{
            flex: 0.78,
            backgroundColor: EDITORIAL_COLORS.cream,
            border: `5px solid ${accent}`,
            padding: 36,
          }}
        >
          <div
            style={{
              fontFamily: EDITORIAL_FONTS.mono,
              fontSize: 20,
              fontWeight: 900,
              color: accent,
              letterSpacing: 2,
              marginBottom: 20,
            }}
          >
            KEY HIGHLIGHTS
          </div>
          {receipts.slice(0, 3).map((item, idx) => (
            <div
              key={`${item}-${idx}`}
              style={{
                borderLeft: `7px solid ${accent}`,
                paddingLeft: 18,
                marginBottom: idx < 2 ? 22 : 0,
                fontFamily: EDITORIAL_FONTS.sans,
                fontSize: 28,
                fontWeight: 900,
                color: EDITORIAL_COLORS.black,
              }}
            >
              0{idx + 1} {item}
            </div>
          ))}
        </div>
      </div>
    </AbsoluteFill>
  );
};

export { SAFE_ZONE };
