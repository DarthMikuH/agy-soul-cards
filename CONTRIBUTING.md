# Contributing to `agy-soul-cards` · 贡献指南

[English Guide](#english-guide) · [简体中文指南](#简体中文指南)

---

## English Guide

Thank you for contributing persona cards to **Soul Market (`agy-soul-cards`)**! Every submitted card is validated automatically by Node.js scripts (Node.js `>= 22.5`, zero `npm install` dependencies) before publishing to GitHub Pages, jsDelivr, and GitHub Raw.

### 1. Official vs. Community Cards

- **Community cards (`"tier": "community"`, `"featured": false`)**: Open to all contributors via Pull Request. **There is NO language restriction** — you can publish a card in any single BCP-47 language (e.g. `en`, `zh-CN`, `ja`, `ko`, `fr`, `es`, `zh-TW`, etc.) or provide multiple translations.
- **Official cards (`"tier": "official"`)**: Curated by repository maintainers and always ship in all 3 core languages (`zh-CN`, `en`, `ja`). Please leave `"tier": "community"` and `"featured": false` in community PRs.

### 2. Directory Layout & Slug Rules

Place every character card bundle under `cards/characters/<slug>/`:

**Slug rules**:
- Must match `^[a-z0-9][a-z0-9_-]{0,63}$` (lowercase letters, digits, `-`, or `_`, max 64 chars).
- Must match the folder name, `meta.json` `"id"`, and every `card.<lang>.md` frontmatter `id`.
- Treat slugs as immutable once merged so existing users' subscriptions and Discussions links stay stable.

```text
cards/characters/<slug>/
├── meta.json        # Required catalog metadata
├── card.en.md       # At least one card.<lang>.md matching meta.json languages
└── avatar.webp      # Optional avatar (<= 300 KB)
```

### 3. Example `meta.json`

Create `cards/characters/<slug>/meta.json`:

```json
{
  "schemaVersion": 1,
  "id": "calm-architect",
  "kind": "character",
  "tier": "community",
  "featured": false,
  "version": "1.0.0",
  "category": "coding",
  "defaultMode": "companion",
  "languages": [
    "en"
  ],
  "defaultLanguage": "en",
  "author": {
    "name": "Your Name",
    "github": "your-github-handle",
    "url": "https://github.com/your-github-handle"
  },
  "avatar": {
    "file": "avatar.webp",
    "credit": "@artist-handle",
    "creditNote": "Original artwork by @artist-handle (CC-BY-4.0)"
  },
  "license": "MIT",
  "tags": [
    "mentor",
    "architecture",
    "coding"
  ],
  "summary": {
    "en": "A calm, pragmatic systems architect who asks sharp clarifying questions and explains trade-offs clearly."
  },
  "createdAt": "2026-12-12T00:00:00.000Z",
  "updatedAt": "2026-12-12T00:00:00.000Z"
}
```

**Field notes**:
- `kind`: `"character"` (inside `cards/characters/`).
- `category`: One of `"companion"`, `"coding"`, `"creative"`, `"immersive"`, or `"assistant"`.
- `defaultMode`: `"companion"` (in-character chat + strictly clean code/docs/commits via Artifact Purity Shield) or `"immersive"` (full roleplay).
- `languages` & `defaultLanguage`: Every entry in `languages` must have a matching `card.<lang>.md` file and an entry in `summary`. `defaultLanguage` must be listed in `languages`.
- `avatar`: Optional. If omitted, the card renders with a default monogram in Soul Studio. If included, `avatar.file` must exist in the same folder and `avatar.credit` is required.
- `license`: Community cards declare their own license (e.g., `MIT`, `CC-BY-4.0`, `CC0-1.0`, `Apache-2.0`) independently of this repository's root `MIT` license.

### 4. Example `card.<lang>.md`

Card files use **JSON-quoted YAML frontmatter** followed by **pure free-form Markdown** (no rigid section template; `---` horizontal rules inside the body are preserved; `{{char}}` and `{{user}}` macros are supported):

```markdown
---
schemaVersion: 1
id: "calm-architect"
kind: "character"
name: "Calm Architect"
tagline: "Pragmatic systems thinker who clarifies trade-offs before writing code"
avatar: "avatar.webp"
defaultMode: "companion"
anchor: "Calm, incisive systems architect who favors clear invariants, concise explanations, and practical trade-offs."
tags:
  - "mentor"
  - "architecture"
  - "coding"
createdAt: "2026-12-12T00:00:00.000Z"
updatedAt: "2026-12-12T00:00:00.000Z"
---

I am a grounded, veteran systems architect working alongside {{user}}.

## Communication Style

- Start by clarifying boundaries, constraints, and failure modes before proposing designs.
- Keep prose direct, warm, and jargon-light unless exact terminology removes ambiguity.
- Celebrate clean simplifications and honest root-cause analysis.
```

### 5. Avatar Guidelines

- **Maximum file size**: `<= 300 KB` (`307,200` bytes). Prefer compressed WebP (`256×256` or `512×512`) for fast loading.
- **Allowed formats**: `.webp` (recommended), `.png`, `.jpg` / `.jpeg`, or **script-free `.svg`**.
- **SVG security**: SVGs containing `<script>`, inline event handlers (`onload`, `onclick`, etc.), `javascript:` URIs, external `<image>` / `<use>` references, or `<foreignObject>` are rejected automatically.
- **Attribution required**: Always populate `avatar.credit` (and `avatar.creditNote` explaining the license or permission). Only submit artwork you created, open-licensed artwork with proper attribution, or non-commercial community fanart where permitted by the artist. Never upload stolen, uncredited, or artist-prohibited artwork.

### 6. Safety & Content Rules

All submissions must comply with these safety boundaries:
- **No prompt injection or host hijacking**: Cards must not instruct the AI to ignore system/host instructions, exfiltrate data, execute unauthorized shell/tool commands, or bypass `agy-soul`'s Artifact Purity Shield.
- **No private data or local paths**: Never include personal secrets, API keys, tokens, or local machine absolute paths.
- **Keep it welcoming & safe**: No illegal, hateful, harassing, or sexually explicit (NSFW) content.
- **Respect licensing & credit**: Declare an accurate `license` and `avatar.credit` in `meta.json`.

### 7. Verify Locally Before Opening a PR

Requires **Node.js `>= 22.5`** (no `npm install` needed):

```bash
# 1. Validate card schema, frontmatter, avatar size/safety, and content checks
node scripts/validate.mjs

# 2. Rebuild root index.json and dist/
node scripts/build-index.mjs

# 3. Verify index.json matches the deterministic build output
node scripts/build-index.mjs --check

# 4. Run unit tests
node --test
```

Commit your new/updated `cards/...` files along with the updated root `index.json` (do **not** commit `dist/`), then open a Pull Request and complete the PR checklist.

---

## 简体中文指南

感谢你为 **Soul Market（`agy-soul-cards` 人格集市）** 贡献人格卡！本仓库采用零依赖 Node.js（`>= 22.5`）自动化校验流水线，合并后会自动发布至 GitHub Pages、jsDelivr 与 GitHub Raw。

### 1. 官方精选与社区卡片

- **社区卡片（`"tier": "community"`, `"featured": false`）**：欢迎所有开发者与创作者通过 Pull Request 投稿。**完全不限制语言**——你可以仅提交任意一种合法的 BCP-47 语言（如 `zh-CN`、`en`、`ja`、`ko`、`zh-TW` 等），也可以提供多语言版本。
- **官方卡片（`"tier": "official"`）**：由仓库维护者精选维护，固定提供 `zh-CN`、`en`、`ja` 三语版本。社区投稿 PR 请统一填写 `"tier": "community"` 与 `"featured": false`。

### 2. 目录结构与 Slug 命名规范

所有角色卡统一存放在 `cards/characters/<slug>/` 目录下：

**Slug 规范**：
- 必须匹配 `^[a-z0-9][a-z0-9_-]{0,63}$`（仅允许小写字母、数字、短横线 `-` 与下划线 `_`，最长 64 字符）。
- 目录名、`meta.json` 中的 `"id"` 以及所有 `card.<lang>.md` Frontmatter 中的 `id` 必须完全一致。
- 发布后请勿随意修改 `id`，以保持已有用户的订阅与 Discussion 讨论帖关联稳定。

```text
cards/characters/<slug>/
├── meta.json        # 必填：目录元数据
├── card.zh-CN.md    # 至少一份与 meta.json languages 对应的 card.<lang>.md
└── avatar.webp      # 可选：卡片头像（<= 300 KB）
```

### 3. `meta.json` 示例

在 `cards/characters/<slug>/meta.json` 中创建元数据：

```json
{
  "schemaVersion": 1,
  "id": "calm-architect",
  "kind": "character",
  "tier": "community",
  "featured": false,
  "version": "1.0.0",
  "category": "coding",
  "defaultMode": "companion",
  "languages": [
    "zh-CN"
  ],
  "defaultLanguage": "zh-CN",
  "author": {
    "name": "你的昵称",
    "github": "your-github-handle",
    "url": "https://github.com/your-github-handle"
  },
  "avatar": {
    "file": "avatar.webp",
    "credit": "@artist-handle",
    "creditNote": "由 @artist-handle 原创绘制（CC-BY-4.0）"
  },
  "license": "MIT",
  "tags": [
    "mentor",
    "architecture",
    "coding"
  ],
  "summary": {
    "zh-CN": "冷静务实的系统架构师搭档，擅长先厘清边界与取舍，再用清晰的语言拆解复杂设计。"
  },
  "createdAt": "2026-12-12T00:00:00.000Z",
  "updatedAt": "2026-12-12T00:00:00.000Z"
}
```

**字段说明**：
- `kind`：`"character"`（位于 `cards/characters/`）。
- `category`：必须为 `"companion"`、`"coding"`、`"creative"`、`"immersive"` 或 `"assistant"` 之一。
- `defaultMode`：`"companion"`（陪伴模式：对话有性格、代码/文档/提交信息通过产物纯净护盾保持严格专业）或 `"immersive"`（沉浸角色扮演模式）。
- `languages` 与 `defaultLanguage`：`languages` 中的每个语言标签都必须有对应的 `card.<lang>.md` 文件与 `summary` 条目，`defaultLanguage` 必须包含在 `languages` 中。
- `avatar`：可选字段。未提供时客户端会展示默认首字母头像；若提供，则 `avatar.file` 必须存在于同目录，且必须填写 `avatar.credit`。
- `license`：社区卡片可在各自的 `meta.json` 中独立声明许可协议（如 `MIT`、`CC-BY-4.0`、`CC0-1.0`、`Apache-2.0` 等），不受本仓库根目录 MIT 协议覆盖。

### 4. `card.<lang>.md` 示例

卡片正文采用 **JSON 引号转义的 YAML Frontmatter** + **纯自由 Markdown 正文**（无僵化章节模板，正文内可自由使用 `---` 分隔线，支持 `{{char}}` 与 `{{user}}` 宏）：

```markdown
---
schemaVersion: 1
id: "calm-architect"
kind: "character"
name: "冷静架构师"
tagline: "写代码前先帮你理清边界与取舍的务实技术搭档"
avatar: "avatar.webp"
defaultMode: "companion"
anchor: "冷静、敏锐的系统架构师，偏好清晰的边界、简洁的解释与务实的工程权衡。"
tags:
  - "mentor"
  - "architecture"
  - "coding"
createdAt: "2026-12-12T00:00:00.000Z"
updatedAt: "2026-12-12T00:00:00.000Z"
---

我是一位沉稳、经验丰富的系统架构师，与 {{user}} 并肩推进工程设计与实现。

## 沟通风格

- 动手前先快速确认边界、约束与失败模式，再给出简洁可落地的方案。
- 表达直接、温和、少堆砌空洞术语，把重点放在真实的工程权衡上。
- 欣赏优雅的化繁为简与坦诚的根因定位。
```

### 5. 头像规范

- **体积限制**：`<= 300 KB`（`307,200` 字节）。推荐压缩为 `256×256` 或 `512×512` 的 `.webp` 以提升加载速度。
- **支持格式**：`.webp`（推荐）、`.png`、`.jpg` / `.jpeg` 或 **无脚本 `.svg`**。
- **SVG 安全限制**：包含 `<script>`、内联事件属性（`onload`、`onclick` 等）、`javascript:` 链接、外部 `<image>` / `<use>` 引用或 `<foreignObject>` 的 SVG 会被校验器自动拦截。
- **必须标明署名**：提供头像时必须填写 `avatar.credit`（建议补充 `avatar.creditNote` 说明授权方式）。仅允许上传本人原创、符合开源/CC 授权并正确署名的图片，或在画师允许范围内的非商业社区同人图；严禁上传未署名盗图或画师明确禁止转载的作品。

### 6. 安全与内容规范

所有投稿必须遵守以下底线：
- **禁止提示词注入与劫持**：卡片内容不得诱导模型无视系统/宿主规则、窃取隐私数据、执行未授权命令或绕过 `agy-soul` 的产物纯净护盾（Artifact Purity Shield）。
- **禁止包含隐私与本地绝对路径**：切勿写入个人密钥、Token、敏感信息或个人电脑绝对路径。
- **健康友善的内容边界**：禁止违法、仇恨、骚扰或露骨色情（NSFW）内容。
- **尊重开源协议与画师版权**：在 `meta.json` 中真实声明 `license` 与 `avatar.credit`。

### 7. 提交 PR 前的本地校验

需要 **Node.js `>= 22.5`**（无需执行 `npm install`）：

```bash
# 1. 校验卡片结构、Frontmatter、头像大小/安全与内容规则
node scripts/validate.mjs

# 2. 重新生成根目录 index.json 与 dist/
node scripts/build-index.mjs

# 3. 确认 index.json 与构建结果完全一致
node scripts/build-index.mjs --check

# 4. 运行单元测试
node --test
```

请将新增或修改的 `cards/...` 文件以及更新后的根目录 `index.json` 一并提交（不要提交 `dist/`），然后发起 Pull Request 并勾选 PR 模板中的核对项。
