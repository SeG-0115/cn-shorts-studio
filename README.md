# cn-shorts-studio

> **面向中文竖屏短视频（抖音 / 小红书 / B 站）的可执行 Agent Skill 与开源自动化渲染引擎**
>
> [English README](./README_EN.md) | [可执行 Agent Skill 文档](./skills/cn-shorts-studio/SKILL.md)

市面上的开源 AI 短视频工具大多面向英文内容，拿来做中文科技/资讯竖屏短视频时几乎都会遇到同一批“真劝退”的坑：字幕乱拆词（把 `摆烂`/`本机`/`发动机`/`Claude Code` 劈成两半）、音画越往后越飘、科技多音字念错（`微调`、`代码行`、`调用`）、人声和 BGM 打架、字幕掉进底部被平台标题挡死。

**`cn-shorts-studio`** 把实战踩过坑的中文短视频工程护栏沉淀成**双模式工具 + 原创 Agent Skill（`SKILL.md`）**，兼容 **Antigravity / Claude Code / Codex**：
- **独立出片模式**：一份 JSON 剧本，不进剪映，一行命令渲染 `1080×1920` 社论风代码动效成片 + 双封面 + SRT 字幕（默认免费 Edge TTS 零 Key 可跑，支持切换 Gemini 原生语音或任意高质量配音 WAV）。
- **中文补丁模式（Companion Patch）**：无缝给 `remotion-best-practices`、自定义 Remotion 动画、FFmpeg 流水线或 AI 视频生成素材补齐 **中文不断词字幕对齐（`align`）+ 上下文多音字消歧（`polyphone`）+ `-14 LUFS` 自动闪避混音回灌（`mix --mux`）+ 自动质检（`qa`）**。

---

## 核心特性（全部自带自动化单测）

| 模块 | 解决的真实痛点 | 实现原理 |
| :--- | :--- | :--- |
| **语义双行字幕（`jieba-wasm`）** | 中英混排胡乱断句、关键词被劈成两行 | 基于 **`jieba-wasm`（Viterbi 完整中文词库 + HMM 未登录词识别）** + 视觉宽度加权，不靠硬编码词表，自动保护跨领域词组与新梗（`摆烂`/`本机`/`发动机`/`银行行长`/`Claude Code`），严格排成 1–2 语义行 |
| **Viterbi DP 音画对齐** | 贪心切分导致越往后漂移、0.3s 闪屏字幕 | 20ms RMS 静音谷检测 + 中英音节时长权重 + 全局动态规划最优切点，自动修补异常 WAV `byteRate` |
| **上下文多音字消歧（`pinyin-pro`）** | `代码行`/`命令行`/`微调`/`银行行长`/`着火` 念错 | 基于 **`pinyin-pro` + `jieba-wasm`** 自动按词组上下文消歧（非写死正则枚举）：Gemini TTS 自动注入精准读音指令，Edge TTS 按上下文安全映射且字幕无损保原字 |
| **零版权音效 + `-14 LUFS` 混音** | BGM 盖过人声、缺转场音效、音量忽大忽小 | 纯代码合成 6 种 24kHz PCM 音效（`whoosh/pop/tick/impact/chime/keyclick`）+ 纯 Node RMS 人声自动闪避 + 两遍 `loudnorm` 对齐 `-14 LUFS` |
| **抖音 9:16 安全区与防掉帧门禁** | 字幕被底部标题遮挡、右侧被点赞栏盖住、渲染掉帧 | 写进单元测试：`top >= 160`、`right >= 120`、`bottom >= 340`（字幕锁 `360px`），禁止在 Remotion 组件里写 CSS `transition/animation` |
| **社论风 JSON 剧本模板** | AI 短视频千篇一律、像廉价 PPT | 一份 JSON 驱动 5 种版式（冷开场 Hook / 真实证据截图 + 代码 Diff / 社区热评 / 结构化要点 / 手绘圈注总结）+ 9:16 & 16:9 双封面 |

---

## 整体架构

```mermaid
flowchart LR
    A["JSON 剧本 / Agent 编写"] --> B["多音字扫描 polyphone.ts"]
    B --> C["多路配音 Edge / Gemini / 自定义 WAV"]
    C --> D["语义双行断句 + Viterbi DP 对齐"]
    C --> E["零版权 SFX + RMS 自动闪避 + -14 LUFS 混音"]
    D --> F["Remotion 9:16 社论风渲染 + 双封面"]
    E --> F
    F --> G["ffprobe + loudnorm + silencedetect 自动质检"]
```

---

## 3 分钟快速体验（无需 API Key）

**环境要求**：Node.js `>= 20`（FFmpeg 优先调用系统 PATH；未安装时会自动回退使用 Remotion 内置二进制）。

```bash
git clone https://github.com/SeG-0115/cn-shorts-studio.git
cd cn-shorts-studio
npm install

# 运行全部单元测试（验证断句、Viterbi 对齐、多音字、音效、-14 LUFS 混音、安全区）
npm test

# 一键渲染 Demo（默认使用免费的 Microsoft Edge TTS，零 API Key！）
npm run demo
```

离线环境或 CI 烟雾测试可直接跑：

```bash
npm run demo:mock
```

渲染完成后会在 `output/demo/` 生成：
- `demo-cn-shorts-9x16.mp4`（`1080×1920`, `30fps`, `yuv420p`, `-14 LUFS`）
- `cover-demo-cn-shorts-9x16.png`（竖版封面）
- `cover-demo-cn-shorts-16x9.png`（横版封面）
- `subtitles.srt` 与 `captions.json`（精准对齐的双行语义字幕）

---

## 作为 AI Agent Skill 使用

本仓库自带从零原创的 [`skills/cn-shorts-studio/SKILL.md`](./skills/cn-shorts-studio/SKILL.md)，兼容支持 Agent Skills 规范的工具（Antigravity、Claude Code、Codex 等）：

1. 将 `skills/cn-shorts-studio/` 复制到你的 Agent 技能目录（例如 `.agents/skills/cn-shorts-studio/` 或全局技能目录）；
2. 在对话中直接提出需求，例如：
   > “帮我把这篇开源项目发布新闻写成一个 60 秒中文竖屏科技快报 JSON 剧本，检查多音字并调用 `cn-shorts-studio` 渲染成片和双封面，最后跑完 QA 报告给我。”

Agent 会严格按照 `SKILL.md` 里的五步工程闭环（时效核验 → 多音字防错 → 音画对齐与 `-14 LUFS` 混音 → 安全区渲染 → QA 质检）自动执行。

---

## 常用 CLI 命令

```bash
# 1. 渲染自定义 JSON 剧本（默认免费 Edge TTS）
npm run render -- examples/demo-script.json --out output/my-video

# 2. 使用 Gemini 原生语音（需在 .env 中配置 GEMINI_API_KEY）
npm run render -- examples/demo-script.json --out output/my-video --tts gemini

# 3. 使用自己录好或外部生成的配音 WAV/MP3
npm run render -- examples/demo-script.json --out output/my-video --tts wav --wav ./voice.wav

# 4. 单独检测文本或剧本里的科技多音字
npm run polyphone -- examples/demo-script.json

# 5. 单独对已有 WAV 做 2 行语义断句与 Viterbi DP 音画对齐（可直接导出 SRT / JSON 给其他项目用）
npm run align -- ./voice.wav ./script.txt --srt output/subtitles.srt --json output/captions.json

# 6. 单独把人声 + BGM 自动闪避混音到 -14 LUFS，并可直接无损回灌进任意已有 MP4
npm run mix -- --voice ./voice.wav --out output/master-mix.wav --mux ./raw-video.mp4

# 7. 单独导出 6 种零版权程序化音效 WAV
npm run sfx -- output/sfx

# 8. 对任意视频/音频执行 ffprobe + loudnorm + 静音/黑帧质检
npm run qa -- output/demo/demo-cn-shorts-9x16.mp4
```

---

## 开源协议与致谢声明

- 本仓库原创代码与原创 `SKILL.md` 采用 **[MIT License](./LICENSE)** 开源。
- **第三方依赖说明**：
  - 视频渲染基于 [Remotion](https://www.remotion.dev/)（个人与小型团队免费使用，商业团队使用请遵守 Remotion 官方许可条款）。
  - 音视频处理依赖 [FFmpeg](https://ffmpeg.org/)，图标使用 [Lucide](https://lucide.dev/)，免费语音支持通过 `msedge-tts` 与可选的 `@google/genai` SDK 接入。
  - 若你在 AI Agent 中搭配社区其他通用技能（如 Remotion 官方最佳实践、FFmpeg 指南等），请直接从各自官方仓库安装，本仓库不包含任何第三方 `SKILL.md`。
