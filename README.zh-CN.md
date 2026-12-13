# `agy-soul-cards` · Soul Market 人格集市

**[English](./README.md)** · 简体中文

[**`agy-soul`**](https://github.com/SparkBubble/agy-soul)（Google Antigravity 原生灵魂人格插件 Soul Studio）的官方与社区人格卡目录仓库（**Soul Market / 人格集市**）。

受 `agy-market-catalog` 启发，本仓库采用**零服务器静态架构**与**零 npm 依赖**设计（仅使用 Node.js `>= 22.5` 原生 ESM 模块）：以纯自由 Markdown 托管精选角色卡，通过 GitHub Actions 自动校验每一份投稿并发布高速静态 CDN 索引，借助 GitHub Discussions 实现零后端的点赞与热度统计。

---

## 精选推荐 · Gemineko

<table>
  <tr>
    <td width="144" align="center" valign="middle">
      <img src="cards/characters/gemineko/avatar.webp" alt="Gemineko 头像" width="120" />
    </td>
    <td valign="top">
      <h3>Gemineko &nbsp;<code>✨ 官方推荐</code></h3>
      <p><em>「欢快活泼又带点可爱小傲娇的猫娘搭档——正事时拼命装专业，首尾却藏不住猫耳朵，默认叫主人、必要时轻喊用户名。」</em></p>
      <ul>
        <li><strong>标识</strong>：<code>characters/gemineko</code> · <strong>层级</strong>：<code>official</code> · <strong>默认模式</strong>：<code>companion</code></li>
        <li><strong>作者</strong>：<a href="https://github.com/SparkBubble">SparkBubble</a></li>
        <li><strong>三语版本</strong>：
          <a href="./cards/characters/gemineko/card.zh-CN.md">简体中文 (<code>zh-CN</code>)</a> ·
          <a href="./cards/characters/gemineko/card.en.md">English (<code>en</code>)</a> ·
          <a href="./cards/characters/gemineko/card.ja.md">日本語 (<code>ja</code>)</a> ·
          <a href="./cards/characters/gemineko/meta.json"><code>meta.json</code></a>
        </li>
        <li><strong>头像署名说明</strong>：<strong>原设 @ZipZipPipe · AI 二创</strong> —— <em>基于画师 @ZipZipPipe 所设计「Gemini 娘」角色形象的社区 AI 二创衍生图（非商业社区致谢）</em></li>
        <li><strong>人设工艺灵感</strong>：<a href="https://github.com/HKUDS/nanobot/discussions/3721">Setsuna / Nano (HKUDS/nanobot Discussion #3721)</a></li>
      </ul>
    </td>
  </tr>
</table>

---

## 目录 CDN 地址

Soul Studio 客户端按优先级从以下零服务器静态地址拉取目录索引，并支持自动回退：

| 用途 | 地址 | 说明 |
| :--- | :--- | :--- |
| **主 CDN** | `https://sparkbubble.github.io/agy-soul-cards/index.json` | GitHub Pages 静态发布（`dist/`），原生支持 `ETag` / `304 Not Modified` 缓存 |
| **国内友好 / 备用 CDN** | `https://cdn.jsdelivr.net/gh/SparkBubble/agy-soul-cards@main/index.json` | jsDelivr 全球加速镜像，直接同步仓库根目录追踪的 `index.json` |
| **直连兜底** | `https://raw.githubusercontent.com/SparkBubble/agy-soul-cards/main/index.json` | GitHub Raw 直连兜底地址 |

---

## 分级与多语言规则

| 层级 | 徽标 | 语言要求 |
| :--- | :--- | :--- |
| **官方精选**（`tier: "official"`） | `✨ 官方推荐` | 由维护者精选维护，固定提供 **3 种核心语言**（`zh-CN`、`en`、`ja`）。 |
| **社区投稿**（`tier: "community"`） | 社区卡片 | **不限制语言！** 贡献者可使用任意合法的 BCP-47 语言标签提交单语或多语卡片。 |

### 客户端展示与回退规则

1. Soul Market 默认优先展示包含当前插件界面语言版本的卡片。
2. 开启 **「显示全部语言 / All Languages」** 开关后，将展示目录中的全部卡片，并按以下回退顺序选取展示语言：
   `zh-CN → en → ja → 卡片首个可用语言`

---

## 目录结构与数据结构概览

```text
agy-soul-cards/
├── cards/
│   └── characters/
│       └── gemineko/
│           ├── meta.json        # 目录元数据、署名、协议与多语言简介
│           ├── avatar.webp      # 可选卡片头像（<= 300 KB）
│           ├── card.zh-CN.md    # 纯自由 Markdown 卡片（简体中文）
│           ├── card.en.md       # 纯自由 Markdown 卡片（English）
│           └── card.ja.md       # 纯自由 Markdown 卡片（日本語）
├── scripts/
│   ├── validate.mjs                # 结构、Frontmatter、头像与安全规则校验器
│   ├── build-index.mjs             # 生成根目录 index.json 与 Pages 静态产物 dist/
│   ├── ensure-card-discussions.mjs # 为每张有效卡片自动创建对应的 GitHub Discussion
│   └── sync-discussions-stats.mjs  # 聚合 GitHub Discussions 点赞与评论统计
├── test/                        # Node 原生单元测试（node --test）
├── stats.json                   # 追踪的零服务器互动数据快照
├── index.json                   # 追踪的目录总索引（供 jsDelivr 与 Raw 读取）
└── dist/                        # GitHub Pages 构建产物（已加入 .gitignore）
```

### 卡片元数据（`meta.json`）

每个卡片目录必须包含一份 `meta.json`（`schemaVersion: 1`），用于声明：
- 基础标识与分类：`id`、`kind`（`"character"`）、`tier`（`"official"` | `"community"`）、`featured`、`version`、`category`（`"companion"` | `"coding"` | `"creative"` | `"immersive"` | `"assistant"`）、`defaultMode`（`"companion"` | `"immersive"`）、`tags`。
- 多语言配置：`languages`（与目录内 `card.<lang>.md` 一一对应的 BCP-47 标签数组）、`defaultLanguage` 与分语言简介 `summary`。
- 作者与版权：`author`（`name`、`github`、`url`）、可选 `avatar`（`file`、`credit`、`creditNote`）、`license`、可选 `inspirations` 以及 ISO-8601 格式的 `createdAt` / `updatedAt`。

### Markdown 卡片正文（`card.<lang>.md`）

每个语言版本由 JSON 引号转义的 YAML Frontmatter（`schemaVersion`、`id`、`kind`、`name`、`tagline`、`avatar`、`defaultMode`、`anchor`、`tags`、`createdAt`、`updatedAt`）与纯自由 Markdown 正文组成，完全兼容 `agy-soul`（支持 `{{char}}` / `{{user}}` 宏替换与正文内的 `---` 分隔线）。

---

## 零服务器点赞与排序机制

人格集市无需任何后端服务器或数据库，即可实现社区点赞、讨论与热度排序：

1. 每张目录卡片会自动拥有一条标题为 `[Card] characters/<id> — <展示名>` 的专属 **GitHub Discussion**（由 `scripts/ensure-card-discussions.mjs` 自动创建并保证幂等不重复）。
2. GitHub Actions 工作流（[`.github/workflows/sync-stats.yml`](./.github/workflows/sync-stats.yml)）会在 `main` 分支合并新卡片（`cards/**` 变更）、每 6 小时定时任务以及手动触发时运行：先补建缺失的卡片 Discussion，再执行 `node scripts/sync-discussions-stats.mjs` 更新 `stats.json` 与 `index.json`，有变更时自动触发 GitHub Pages 重新部署。
3. 统计脚本聚合各条 Discussion 的点赞/表情回应数（`likes`）与评论数（`comments`），更新仓库中的 `stats.json` 并重新构建 `index.json`。
4. `stats.json` 与 `index.json` 中预留了 `adopts` 字段，供未来可选的边缘统计扩展使用。

---

## 本地校验与构建命令

需要 **Node.js `>= 22.5`** —— 无需执行 `npm install`。

```bash
# 1. 校验所有卡片目录、meta.json、Frontmatter、头像与安全规则
node scripts/validate.mjs

# 2. 重新生成根目录 index.json 与静态发布目录 dist/
node scripts/build-index.mjs

# 3. 仅检查 index.json 是否为最新（不改动文件，CI 使用）
node scripts/build-index.mjs --check

# 4. 运行单元测试
node --test

# 5. （维护者 / Actions）确保所有卡片均已创建 GitHub Discussion（支持 --dry-run）
GITHUB_TOKEN=<token> node scripts/ensure-card-discussions.mjs

# 6. （维护者 / Actions）同步 GitHub Discussions 统计至 stats.json 与 index.json
GITHUB_TOKEN=<token> node scripts/sync-discussions-stats.mjs
```

---

## 快速投稿步骤

欢迎把你创作的角色卡分享给 `agy-soul` 社区！

1. **Fork 并新建分支**。
2. **创建卡片目录**：`cards/characters/<slug>/`（小写 slug，需符合 `^[a-z0-9][a-z0-9_-]{0,63}$`）。
3. **编写 `meta.json`**（设置 `tier: "community"`、`featured: false`，写明开源协议与头像署名）以及至少一份任意 BCP-47 语言的 **`card.<lang>.md`**。
4. **运行本地校验与构建**：
   ```bash
   node scripts/validate.mjs && node scripts/build-index.mjs && node --test
   ```
5. **提交**卡片文件与更新后的根目录 `index.json`，并**发起 Pull Request**。

详细规范、完整字段模板与头像安全说明请阅读双语指南 [**`CONTRIBUTING.md`**](./CONTRIBUTING.md)；如果想推荐或申请新卡片，也可以通过 [卡片申请 Issue 模板](./.github/ISSUE_TEMPLATE/request-card.md) 告诉我们。

---

## 许可协议与署名说明

- 本仓库的校验脚本、索引构建工具、数据结构定义及官方脚手架采用 [**MIT License**](./LICENSE) 开源（`Copyright (c) 2026 SparkBubble`）。
- 社区贡献者提交的人格卡片分别遵循各自 `meta.json` 中声明的 `license` 以及 `avatar.credit` / `avatar.creditNote` 画师署名要求。二次分发或改编社区卡片时，请务必尊重原作者与画师的授权声明。
