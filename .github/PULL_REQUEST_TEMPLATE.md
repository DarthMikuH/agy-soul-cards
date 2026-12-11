## Summary / 变更说明

- **Card Path / 卡片路径**: `cards/characters/<slug>/`
- **Card Slug / 卡片 ID**: `<slug>`
- **Languages Included / 包含语言**: e.g. `en`, `zh-CN`, `ja`, ...
- **Brief Description / 简介**:
  <!-- Describe the persona card, updates, or changes in this PR / 简要介绍本次提交的卡片或修改内容 -->

---

## Pre-Submission Checklist / 提交前检查清单

- [ ] **Valid Slug / 合法标识**: Directory name, `meta.json` `id`, and all `card.<lang>.md` frontmatter `id` values match `^[a-z0-9][a-z0-9_-]{0,63}$`.
- [ ] **Complete Metadata / 元数据完整**: `meta.json` is filled cleanly (`tier: "community"`, `featured: false` for community submissions; every language in `languages` has a matching `card.<lang>.md` and `summary` entry).
- [ ] **Local Verification Passed / 本地校验通过**: Ran and passed all commands locally:
  - `node scripts/validate.mjs`
  - `node scripts/build-index.mjs`
  - `node scripts/build-index.mjs --check`
  - `node --test`
- [ ] **Index Updated / 已更新索引**: Updated root `index.json` is included in this PR (and `dist/` is NOT committed).
- [ ] **Avatar & Attribution / 头像与画师署名**: Avatar (if included) is `<= 300 KB` (`.webp`/`.png`/`.jpg`/script-free `.svg`), original or properly licensed/permitted, and clearly credited in `avatar.credit` / `avatar.creditNote`.
- [ ] **License Declared / 协议已声明**: Card `license` is explicitly declared in `meta.json`.
- [ ] **Safety & Hygiene / 安全与合规**: No prompt-injection or instruction-hijacking payloads, no attempts to bypass host safety or Artifact Purity Shield, no secrets or local absolute paths, and no unsafe/NSFW content.
