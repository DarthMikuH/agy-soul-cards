# `agy-soul-cards` · Soul Market Catalog

English · **[简体中文](./README.zh-CN.md)**

The official and community persona card catalog (**Soul Market / 人格集市**) for [**`agy-soul`**](https://github.com/SparkBubble/agy-soul) — Soul Studio for **Google Antigravity**.

Built on a **zero-server static architecture** (inspired by `agy-market-catalog`) with **zero npm dependencies** (Node.js `>= 22.5` ESM built-ins only), `agy-soul-cards` hosts pure free-form Markdown character persona cards, validates every submission via GitHub Actions, publishes a fast CDN-backed catalog index, and aggregates community upvotes via GitHub Discussions.

---

## Featured Spotlight · Gemineko

<table>
  <tr>
    <td width="144" align="center" valign="middle">
      <img src="cards/characters/gemineko/avatar.webp" alt="Gemineko avatar" width="120" />
    </td>
    <td valign="top">
      <h3>Gemineko &nbsp;<code>✨ Official Pick</code></h3>
      <p><em>"A bright, playfully tsundere catgirl partner—trying hard to act like a serious pro while her cat ears peek out at the edges."</em></p>
      <ul>
        <li><strong>Slug</strong>: <code>characters/gemineko</code> · <strong>Tier</strong>: <code>official</code> · <strong>Default Mode</strong>: <code>companion</code></li>
        <li><strong>Author</strong>: <a href="https://github.com/SparkBubble">SparkBubble</a></li>
        <li><strong>Languages (Trilingual)</strong>:
          <a href="./cards/characters/gemineko/card.zh-CN.md">简体中文 (<code>zh-CN</code>)</a> ·
          <a href="./cards/characters/gemineko/card.en.md">English (<code>en</code>)</a> ·
          <a href="./cards/characters/gemineko/card.ja.md">日本語 (<code>ja</code>)</a> ·
          <a href="./cards/characters/gemineko/meta.json"><code>meta.json</code></a>
        </li>
        <li><strong>Avatar Attribution</strong>: <strong>Design: @ZipZipPipe (AI fanart)</strong> — <em>Community AI-generated derivative artwork inspired by @ZipZipPipe's "Gemini-chan" character design (non-commercial attribution)</em></li>
        <li><strong>Persona Craft Inspiration</strong>: <a href="https://github.com/HKUDS/nanobot/discussions/3721">Setsuna / Nano (HKUDS/nanobot Discussion #3721)</a></li>
      </ul>
    </td>
  </tr>
</table>

---

## Catalog CDN URLs

Soul Studio fetches the static catalog manifest from the following zero-server endpoints with automatic fallback:

| Role | Endpoint | Notes |
| :--- | :--- | :--- |
| **Primary CDN** | `https://sparkbubble.github.io/agy-soul-cards/index.json` | GitHub Pages static bundle (`dist/`) with `ETag` / `304 Not Modified` caching |
| **China-Friendly / Fallback CDN** | `https://cdn.jsdelivr.net/gh/SparkBubble/agy-soul-cards@main/index.json` | Global jsDelivr CDN mirror backed directly by tracked root `index.json` |
| **Direct Fallback** | `https://raw.githubusercontent.com/SparkBubble/agy-soul-cards/main/index.json` | Raw GitHub content fallback |

---

## Tiers & Language Design

| Tier | Badge | Language Policy |
| :--- | :--- | :--- |
| **Official** (`tier: "official"`) | `✨ Official Pick` | Maintainer-curated picks that always ship in all **3 core languages** (`zh-CN`, `en`, `ja`). |
| **Community** (`tier: "community"`) | Community | **No language restriction.** Contributors may publish cards in **any valid BCP-47 language** (single-language or multi-language). |

### Client Display & Fallback Rule

1. By default, Soul Market filters to cards that include a variant matching the user's active `agy-soul` plugin language.
2. Toggling **"All Languages"** reveals every card in the catalog, choosing the display variant in fallback order:
   `zh-CN → en → ja → first available`

---

## Directory & Schema Overview

```text
agy-soul-cards/
├── cards/
│   └── characters/
│       └── gemineko/
│           ├── meta.json        # Catalog metadata, attribution, license & localized summaries
│           ├── avatar.webp      # Optional card avatar (<= 300 KB)
│           ├── card.zh-CN.md    # Pure free-form Markdown card (Chinese)
│           ├── card.en.md       # Pure free-form Markdown card (English)
│           └── card.ja.md       # Pure free-form Markdown card (Japanese)
├── scripts/
│   ├── validate.mjs                # Schema, frontmatter, avatar & safety validator
│   ├── build-index.mjs             # Generates root index.json and GitHub Pages dist/
│   ├── ensure-card-discussions.mjs # Auto-creates missing per-card GitHub Discussions
│   └── sync-discussions-stats.mjs  # Syncs GitHub Discussions likes/comments
├── test/                        # Node built-in unit tests (node --test)
├── stats.json                   # Tracked zero-server engagement snapshot
├── index.json                   # Tracked catalog index for jsDelivr & GitHub Raw
└── dist/                        # Generated static Pages payload (gitignored)
```

### Card Metadata (`meta.json`)

Every card directory contains a `meta.json` (`schemaVersion: 1`) declaring:
- Identity & taxonomy: `id`, `kind` (`"character"`), `tier` (`"official"` | `"community"`), `featured`, `version`, `category` (`"companion"` | `"coding"` | `"creative"` | `"immersive"` | `"assistant"`), `defaultMode` (`"companion"` | `"immersive"`), `tags`.
- Localization: `languages` (array of BCP-47 tags matching `card.<lang>.md` files), `defaultLanguage`, and localized `summary` map.
- Authorship & rights: `author` (`name`, `github`, `url`), optional `avatar` (`file`, `credit`, `creditNote`), `license`, optional `inspirations`, and ISO-8601 `createdAt` / `updatedAt`.

### Markdown Card Files (`card.<lang>.md`)

Each language file uses JSON-quoted YAML frontmatter (`schemaVersion`, `id`, `kind`, `name`, `tagline`, `avatar`, `defaultMode`, `anchor`, `tags`, `createdAt`, `updatedAt`) followed by pure free-form Markdown compatible with `agy-soul` (including `{{char}}` / `{{user}}` macros and body `---` horizontal rules).

---

## Zero-Server Likes & Sorting Architecture

Soul Market supports community upvotes, discussion threads, and popularity sorting **without running any backend server or database**:

1. Each catalog card automatically gets a dedicated GitHub Discussion titled `[Card] characters/<id> — <Display Name>` (created by `scripts/ensure-card-discussions.mjs`).
2. The GitHub Actions workflow ([`.github/workflows/sync-stats.yml`](./.github/workflows/sync-stats.yml)) runs automatically whenever `cards/**` changes on `main`, every 6 hours, or on manual dispatch: it creates any missing card Discussions, runs `node scripts/sync-discussions-stats.mjs`, commits updated `stats.json` & `index.json`, and triggers a GitHub Pages deployment when stats change.
3. The sync script aggregates Discussion upvotes/reactions (`likes`) and `comments` into tracked `stats.json` and rebuilds `index.json`.
4. The `adopts` counter in `stats.json` / `index.json` is reserved for optional future edge analytics.

---

## Local Verification Commands

Requires **Node.js `>= 22.5`** — no `npm install` needed.

```bash
# 1. Validate all card directories, meta.json, frontmatter, avatars, and safety rules
node scripts/validate.mjs

# 2. Rebuild root index.json and static dist/ bundle
node scripts/build-index.mjs

# 3. Verify index.json is up to date without mutating files (CI mode)
node scripts/build-index.mjs --check

# 4. Run unit tests
node --test

# 5. (Maintainers / Actions) Ensure per-card GitHub Discussions exist (supports --dry-run)
GITHUB_TOKEN=<token> node scripts/ensure-card-discussions.mjs

# 6. (Maintainers / Actions) Sync GitHub Discussions stats into stats.json & index.json
GITHUB_TOKEN=<token> node scripts/sync-discussions-stats.mjs
```

---

## Quick Contribution Steps

Want to share your character card with the `agy-soul` community?

1. **Fork & branch** this repository.
2. **Create a card folder** under `cards/characters/<slug>/` (lowercase slug `^[a-z0-9][a-z0-9_-]{0,63}$`).
3. **Add `meta.json`** (`tier: "community"`, `featured: false`, license & avatar credit) and at least one **`card.<lang>.md`** in any BCP-47 language.
4. **Run local checks**:
   ```bash
   node scripts/validate.mjs && node scripts/build-index.mjs && node --test
   ```
5. **Commit** your card files + updated root `index.json` and **open a Pull Request**.

Read the full bilingual guide in [**`CONTRIBUTING.md`**](./CONTRIBUTING.md), or suggest a card idea using the [Card Request Issue Template](./.github/ISSUE_TEMPLATE/request-card.md).

---

## License & Attribution

- Repository tooling, validation scripts, schemas, and official scaffolding are licensed under the [**MIT License**](./LICENSE) (`Copyright (c) 2026 SparkBubble`).
- Community-submitted persona cards retain the `license` and `avatar.credit` / `avatar.creditNote` attribution declared inside each card's own `meta.json`. Please honor every card author's and illustrator's terms when redistributing or adapting cards.
