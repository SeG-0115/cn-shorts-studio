import React from "react";
import { Composition } from "remotion";
import type { EditorialCoverProps, EditorialVideoProps, ShortScript } from "../types.js";
import {
  EditorialCover16x9,
  EditorialCover9x16,
  EditorialShortVideo,
} from "./EditorialShortVideo.js";

const DEFAULT_SCRIPT: ShortScript = {
  id: "demo-preview",
  brand: {
    name: "CN SHORTS",
    badge: "技术快报",
    episodeTag: "EP.01",
    accentColor: "#FF4D1A",
  },
  title: "3分钟跑通中文竖屏短视频自动化产线",
  hashtags: ["#AI编程", "#开源项目", "#短视频自动化"],
  audio: {
    ttsProvider: "edge",
    rate: "+15%",
    style: "清晰利落、节奏紧凑的中文科技主播",
    bgmBpm: 114,
    enableSfx: true,
    targetLufs: -14,
  },
  captions: { maxCharsPerLine: 15 },
  scenes: [
    {
      layout: "hook",
      theme: "dark",
      narration: "欢迎体验 cn-shorts-studio，一套专门面向中文竖屏短视频的开源自动化引擎。",
      headline: "中文短视频自动化",
      headlineAccent: "终于不再翻车了",
    },
    {
      layout: "verdict",
      theme: "cream",
      narration: "从多音字防错、语义双行字幕到负十四响度混音，一条命令全部搞定。",
      headline: "一行命令直接出片",
      cta: "GitHub 搜 cn-shorts-studio",
    },
  ],
};

const DEFAULT_VIDEO_PROPS: EditorialVideoProps = {
  script: DEFAULT_SCRIPT,
  fps: 30,
  width: 1080,
  height: 1920,
  totalDurationSec: 12,
  masterAudioFile: "",
  timedCaptions: [
    { startSec: 0, endSec: 6, text: "欢迎体验 cn-shorts-studio\n开源中文竖屏短视频引擎" },
    { startSec: 6, endSec: 12, text: "多音字防错与双行字幕\n一行命令全部搞定" },
  ],
  scenes: DEFAULT_SCRIPT.scenes.map((spec, idx) => ({
    index: idx + 1,
    startSec: idx * 6,
    durationSec: 6,
    spec,
  })),
};

const DEFAULT_COVER_PROPS: EditorialCoverProps = {
  script: DEFAULT_SCRIPT,
};

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="EditorialShortVideo"
        component={EditorialShortVideo}
        durationInFrames={360}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_VIDEO_PROPS}
        calculateMetadata={({ props }) => {
          const fps = props.fps || 30;
          const totalSec = props.totalDurationSec || 12;
          return {
            fps,
            width: props.width || 1080,
            height: props.height || 1920,
            durationInFrames: Math.max(fps * 3, Math.round(totalSec * fps)),
          };
        }}
      />
      <Composition
        id="EditorialCover9x16"
        component={EditorialCover9x16}
        durationInFrames={1}
        fps={30}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_COVER_PROPS}
      />
      <Composition
        id="EditorialCover16x9"
        component={EditorialCover16x9}
        durationInFrames={1}
        fps={30}
        width={1920}
        height={1080}
        defaultProps={DEFAULT_COVER_PROPS}
      />
    </>
  );
};
