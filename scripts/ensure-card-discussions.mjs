import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CATALOG_DEFAULTS,
  resolveDisplayVariant,
} from './build-index.mjs';
import {
  DEFAULT_REPOSITORY,
  GITHUB_GRAPHQL_ENDPOINT,
  compileDiscussionTitleMatchers,
  matchDiscussionTitle,
} from './sync-discussions-stats.mjs';
import { validateCatalog } from './validate.mjs';

export const DEFAULT_CATEGORY_SLUG = 'show-and-tell';
export const FALLBACK_CATEGORY_SLUGS = Object.freeze(['show-and-tell', 'general']);

const MAX_PAGES = 20;

const LANGUAGE_LABELS = Object.freeze({
  'zh-CN': '简体中文',
  'zh-TW': '繁體中文',
  'zh-Hant': '繁體中文',
  en: 'English',
  ja: '日本語',
  ko: '한국어',
  fr: 'Français',
  de: 'Deutsch',
  es: 'Español',
  pt: 'Português',
  'pt-BR': 'Português (Brasil)',
  ru: 'Русский',
});

const REPO_DISCUSSIONS_CONTEXT_QUERY = `
query FetchRepoDiscussionsContext($owner: String!, $name: String!, $cursor: String) {
  repository(owner: $owner, name: $name) {
    id
    hasDiscussionsEnabled
    discussionCategories(first: 20) {
      nodes {
        id
        slug
        name
        isAnswerable
      }
    }
    discussions(first: 100, after: $cursor, orderBy: { field: UPDATED_AT, direction: DESC }) {
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        id
        number
        title
        url
      }
    }
  }
}
`;

const CREATE_CARD_DISCUSSION_MUTATION = `
mutation CreateCardDiscussion($repositoryId: ID!, $categoryId: ID!, $title: String!, $body: String!) {
  createDiscussion(
    input: {
      repositoryId: $repositoryId
      categoryId: $categoryId
      title: $title
      body: $body
    }
  ) {
    discussion {
      id
      number
      title
      url
    }
  }
}
`;

function compareCodePoints(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function trimTrailingSlashes(url) {
  return String(url || '').replace(/\/+$/, '');
}

function toPosixPath(relPath) {
  return String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+/g, '/');
}

function escapeHtmlAttr(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeTableCell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function formatAuthorMarkdown(author) {
  const name = typeof author?.name === 'string' ? author.name.trim() : '';
  const github = typeof author?.github === 'string' ? author.github.trim().replace(/^@+/, '') : '';
  const url = typeof author?.url === 'string' ? author.url.trim() : '';

  if (github) {
    const githubLink = `[@${github}](https://github.com/${github})`;
    if (name && name.toLowerCase() !== github.toLowerCase()) {
      return `${escapeTableCell(name)} (${githubLink})`;
    }
    return githubLink;
  }
  if (url) {
    return `[${escapeTableCell(name || url)}](${url})`;
  }
  return escapeTableCell(name || 'Community Contributor');
}

/**
 * Resolve a clean display name for a catalog card's Discussion title/body.
 * Prefers `en`, then the card's `defaultLanguage`, then `zh-CN`, `ja`, and first available variant.
 *
 * @param {object} card
 * @returns {string}
 */
export function resolveCardDisplayName(card) {
  if (!card || typeof card !== 'object') return 'Persona Card';

  const fallbackOrder = [];
  for (const candidate of ['en', card.defaultLanguage, 'zh-CN', 'ja']) {
    if (typeof candidate === 'string' && candidate.trim() && !fallbackOrder.includes(candidate.trim())) {
      fallbackOrder.push(candidate.trim());
    }
  }

  const preferred = resolveDisplayVariant(card, 'en', fallbackOrder);
  if (typeof preferred?.name === 'string' && preferred.name.trim()) {
    return preferred.name.trim();
  }

  if (card.variants && typeof card.variants === 'object') {
    for (const variant of Object.values(card.variants)) {
      if (typeof variant?.name === 'string' && variant.name.trim()) {
        return variant.name.trim();
      }
    }
  }

  return String(card.id || card.key || 'Persona Card').trim();
}

/**
 * Build the canonical Discussion title for a catalog card.
 * Guaranteed Priority-1 match for `scripts/sync-discussions-stats.mjs`.
 *
 * @param {object} card
 * @returns {string}
 */
export function buildDiscussionTitle(card) {
  const displayName = resolveCardDisplayName(card);
  return `[Card] ${card.key} — ${displayName}`;
}

/**
 * Build a welcoming, informative Markdown body for a catalog card's GitHub Discussion.
 *
 * @param {object} card
 * @param {{ pagesBaseUrl?: string, repoUrl?: string }} [opts={}]
 * @returns {string}
 */
export function buildDiscussionBody(card, opts = {}) {
  const meta = card?.meta && typeof card.meta === 'object' ? card.meta : card || {};
  const displayName = resolveCardDisplayName(card);
  const pagesBaseUrl = trimTrailingSlashes(opts.pagesBaseUrl || CATALOG_DEFAULTS.pagesBaseUrl);
  const repoUrl = trimTrailingSlashes(opts.repoUrl || CATALOG_DEFAULTS.repository);

  const cardDir = toPosixPath(card?.dir || `cards/${card?.key || ''}`);
  const avatarPathRaw =
    card?.avatar?.path ||
    (card?.avatar?.file ? `${cardDir}/${card.avatar.file}` : '') ||
    (meta?.avatar?.file ? `${cardDir}/${meta.avatar.file}` : '');
  const avatarPath = avatarPathRaw ? toPosixPath(avatarPathRaw) : '';
  const avatarCredit = String(card?.avatar?.credit ?? meta?.avatar?.credit ?? '').trim();
  const avatarCreditNote = String(card?.avatar?.creditNote ?? meta?.avatar?.creditNote ?? '').trim();

  const tier = card?.tier ?? meta?.tier ?? 'community';
  const tierLabel = tier === 'official' ? 'Official' : 'Community';
  const category = String(card?.category ?? meta?.category ?? '').trim();
  const defaultMode = String(card?.defaultMode ?? meta?.defaultMode ?? '').trim();
  const version = String(card?.version ?? meta?.version ?? '').trim();
  const license = String(meta?.license ?? card?.license ?? '').trim();
  const author = meta?.author ?? card?.author ?? {};
  const tags = Array.isArray(meta?.tags)
    ? meta.tags.map((t) => String(t).trim()).filter(Boolean)
    : Array.isArray(card?.tags)
      ? card.tags.map((t) => String(t).trim()).filter(Boolean)
      : [];
  const languages = Array.isArray(card?.languages)
    ? card.languages.map((l) => String(l).trim()).filter(Boolean)
    : Object.keys(card?.variants || {});
  const inspirations = Array.isArray(meta?.inspirations)
    ? meta.inspirations
    : Array.isArray(card?.inspirations)
      ? card.inspirations
      : [];

  const sections = [];

  if (avatarPath) {
    const avatarUrl = `${pagesBaseUrl}/${avatarPath}`;
    sections.push(
      [
        '<p align="center">',
        `  <img src="${avatarUrl}" alt="${escapeHtmlAttr(displayName)} avatar" width="160" />`,
        '</p>',
      ].join('\n'),
    );
  }

  const rows = [
    ['**Card**', `\`${escapeTableCell(card.key)}\``],
    ['**Tier**', tier === 'official' ? `✨ ${tierLabel}` : tierLabel],
  ];
  if (category) rows.push(['**Category**', `\`${escapeTableCell(category)}\``]);
  if (defaultMode) rows.push(['**Default Mode**', `\`${escapeTableCell(defaultMode)}\``]);
  if (version) rows.push(['**Version**', `\`${escapeTableCell(version)}\``]);
  if (license) rows.push(['**License**', `\`${escapeTableCell(license)}\``]);
  rows.push(['**Author**', formatAuthorMarkdown(author)]);
  if (languages.length > 0) {
    rows.push(['**Languages**', languages.map((l) => `\`${escapeTableCell(l)}\``).join(', ')]);
  }
  if (tags.length > 0) {
    rows.push(['**Tags**', tags.map((t) => `\`${escapeTableCell(t)}\``).join(', ')]);
  }

  const tableLines = [
    `## ${displayName}`,
    '',
    '| Field | Value |',
    '| :--- | :--- |',
    ...rows.map(([label, value]) => `| ${label} | ${value} |`),
  ];
  sections.push(tableLines.join('\n'));

  // Summaries across available languages
  const summaryLangs = [];
  const seenLangs = new Set();
  for (const lang of languages) {
    if (!seenLangs.has(lang)) {
      summaryLangs.push(lang);
      seenLangs.add(lang);
    }
  }
  if (meta?.summary && typeof meta.summary === 'object') {
    for (const lang of Object.keys(meta.summary)) {
      if (!seenLangs.has(lang)) {
        summaryLangs.push(lang);
        seenLangs.add(lang);
      }
    }
  }

  const summaryLines = [];
  for (const lang of summaryLangs) {
    const summaryText = String(
      meta?.summary?.[lang] ?? card?.variants?.[lang]?.summary ?? card?.variants?.[lang]?.tagline ?? '',
    ).trim();
    if (!summaryText) continue;
    const friendlyLabel = LANGUAGE_LABELS[lang];
    const prefix = friendlyLabel ? `**\`${lang}\`** (${friendlyLabel})` : `**\`${lang}\`**`;
    summaryLines.push(`- ${prefix}: ${summaryText}`);
  }
  if (summaryLines.length > 0) {
    sections.push(['### Summary', '', ...summaryLines].join('\n'));
  }

  // Attribution & Inspirations (when present)
  const creditLines = [];
  if (avatarCredit && avatarCreditNote) {
    creditLines.push(`- **Avatar Credit**: ${avatarCredit} — *${avatarCreditNote}*`);
  } else if (avatarCredit) {
    creditLines.push(`- **Avatar Credit**: ${avatarCredit}`);
  } else if (avatarCreditNote) {
    creditLines.push(`- **Avatar Credit**: *${avatarCreditNote}*`);
  }

  const validInspirations = inspirations.filter(
    (item) => item && typeof item.name === 'string' && item.name.trim().length > 0,
  );
  if (validInspirations.length > 0) {
    creditLines.push('- **Inspirations**:');
    for (const item of validInspirations) {
      const itemName = item.name.trim();
      const itemUrl = typeof item.url === 'string' ? item.url.trim() : '';
      if (itemUrl) {
        creditLines.push(`  - [${itemName}](${itemUrl})`);
      } else {
        creditLines.push(`  - ${itemName}`);
      }
    }
  }

  if (creditLines.length > 0) {
    sections.push(['### Attribution & Inspirations', '', ...creditLines].join('\n'));
  }

  sections.push(
    [
      '---',
      '',
      '### How to Support & Adopt',
      '',
      `- **Boost Likes in Soul Market**: Upvote this Discussion or react with 👍 / ❤️ to boost **${displayName}**'s likes in Soul Market!`,
      `- **One-Click Adopt**: Open **Soul Studio → Market** in **Google Antigravity** to preview and adopt **${displayName}** in one click.`,
      `- **Catalog Source**: Browse [\`${cardDir}\`](${repoUrl}/tree/main/${cardDir}), or share feedback, tips, and localization ideas in the comments below.`,
    ].join('\n'),
  );

  return `${sections.join('\n\n')}\n`;
}

/**
 * Resolve the target GitHub Discussion category by preferred slug,
 * falling back to `show-and-tell`, then `general`, then the first available category.
 *
 * @param {Array<{ id: string, slug?: string, name?: string }>} categories
 * @param {string} [preferredSlug='show-and-tell']
 * @returns {{ id: string, slug?: string, name?: string } | null}
 */
export function resolveDiscussionCategory(categories, preferredSlug = DEFAULT_CATEGORY_SLUG) {
  const valid = (Array.isArray(categories) ? categories : []).filter(
    (cat) => cat && typeof cat === 'object' && typeof cat.id === 'string' && cat.id.trim().length > 0,
  );
  if (valid.length === 0) return null;

  const candidates = [];
  const pushCandidate = (slug) => {
    if (typeof slug !== 'string') return;
    const normalized = slug.trim().toLowerCase();
    if (normalized && !candidates.includes(normalized)) {
      candidates.push(normalized);
    }
  };

  pushCandidate(preferredSlug);
  for (const fallback of FALLBACK_CATEGORY_SLUGS) {
    pushCandidate(fallback);
  }

  for (const target of candidates) {
    const bySlug = valid.find((cat) => String(cat.slug || '').trim().toLowerCase() === target);
    if (bySlug) return bySlug;

    const byName = valid.find((cat) => String(cat.name || '').trim().toLowerCase() === target);
    if (byName) return byName;
  }

  return valid[0];
}

/**
 * Determine which catalog cards already have a matching GitHub Discussion and which ones are missing.
 * Reuses the exact same title matcher as `scripts/sync-discussions-stats.mjs` so duplicates are never created.
 *
 * @param {Array<object>} cards
 * @param {Array<object>} existingDiscussions
 * @returns {{
 *   existingByKey: Map<string, { discussion: object, priority: 1 | 2 }>,
 *   missingCards: Array<object>
 * }}
 */
export function findMissingCardDiscussions(cards, existingDiscussions) {
  const validCards = (Array.isArray(cards) ? cards : [])
    .filter((card) => card && typeof card === 'object' && typeof card.key === 'string' && card.key.length > 0)
    .sort((a, b) => compareCodePoints(a.key, b.key));

  const { cardKeySet, compiledMatchers } = compileDiscussionTitleMatchers(validCards.map((c) => c.key));
  const existingByKey = new Map();

  for (const discussion of Array.isArray(existingDiscussions) ? existingDiscussions : []) {
    if (!discussion || typeof discussion !== 'object') continue;
    const matched = matchDiscussionTitle(discussion.title, cardKeySet, compiledMatchers);
    if (!matched) continue;

    const current = existingByKey.get(matched.key);
    const nextNum = Number.isInteger(discussion.number) && discussion.number > 0 ? discussion.number : null;
    const curNum =
      current && Number.isInteger(current.discussion?.number) && current.discussion.number > 0
        ? current.discussion.number
        : null;

    if (
      !current ||
      matched.priority < current.priority ||
      (matched.priority === current.priority && nextNum !== null && (curNum === null || nextNum < curNum))
    ) {
      existingByKey.set(matched.key, { discussion, priority: matched.priority });
    }
  }

  const missingCards = validCards.filter((card) => !existingByKey.has(card.key));
  return { existingByKey, missingCards };
}

async function executeGitHubGraphQL({ query, variables, token, fetchImpl = fetch }) {
  const response = await fetchImpl(GITHUB_GRAPHQL_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'agy-soul-cards-discussions/1.0',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ query, variables }),
  });

  if (!response.ok) {
    const bodyText = await response.text().catch(() => '');
    throw new Error(`GitHub GraphQL HTTP ${response.status}: ${bodyText.slice(0, 300)}`);
  }

  const payload = await response.json();
  if (Array.isArray(payload.errors) && payload.errors.length > 0) {
    const msg = payload.errors.map((e) => e.message || String(e)).join('; ');
    throw new Error(`GitHub GraphQL error: ${msg}`);
  }

  return payload?.data || {};
}

/**
 * Fetch repository ID, Discussions status, categories, and all existing Discussions (paginated).
 *
 * @param {{ owner: string, name: string, token: string, fetchImpl?: typeof fetch }} params
 * @returns {Promise<{
 *   repositoryId: string | null,
 *   hasDiscussionsEnabled: boolean,
 *   categories: Array<{ id: string, slug: string, name: string, isAnswerable?: boolean }>,
 *   discussions: Array<{ id: string, number: number, title: string, url: string }>
 * }>}
 */
export async function fetchRepositoryDiscussionContext({ owner, name, token, fetchImpl = fetch }) {
  let repositoryId = null;
  let hasDiscussionsEnabled = false;
  let categories = [];
  const discussions = [];
  let cursor = null;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const data = await executeGitHubGraphQL({
      query: REPO_DISCUSSIONS_CONTEXT_QUERY,
      variables: { owner, name, cursor },
      token,
      fetchImpl,
    });

    const repo = data?.repository;
    if (!repo) {
      throw new Error(`Repository "${owner}/${name}" not found or inaccessible.`);
    }

    if (!repositoryId && typeof repo.id === 'string') {
      repositoryId = repo.id;
    }

    hasDiscussionsEnabled = Boolean(repo.hasDiscussionsEnabled);
    if (!hasDiscussionsEnabled) {
      return { repositoryId, hasDiscussionsEnabled: false, categories: [], discussions: [] };
    }

    if (categories.length === 0 && Array.isArray(repo.discussionCategories?.nodes)) {
      categories = repo.discussionCategories.nodes.filter(Boolean);
    }

    const conn = repo.discussions;
    const nodes = Array.isArray(conn?.nodes) ? conn.nodes : [];
    for (const node of nodes) {
      if (node) discussions.push(node);
    }

    if (!conn?.pageInfo?.hasNextPage || !conn?.pageInfo?.endCursor) {
      break;
    }
    cursor = conn.pageInfo.endCursor;
  }

  return { repositoryId, hasDiscussionsEnabled, categories, discussions };
}

/**
 * Create a single GitHub Discussion via GraphQL `createDiscussion` mutation.
 *
 * @param {{
 *   repositoryId: string,
 *   categoryId: string,
 *   title: string,
 *   body: string,
 *   token: string,
 *   fetchImpl?: typeof fetch
 * }} params
 * @returns {Promise<{ id: string, number: number, title: string, url: string }>}
 */
export async function createCardDiscussion({
  repositoryId,
  categoryId,
  title,
  body,
  token,
  fetchImpl = fetch,
}) {
  const data = await executeGitHubGraphQL({
    query: CREATE_CARD_DISCUSSION_MUTATION,
    variables: { repositoryId, categoryId, title, body },
    token,
    fetchImpl,
  });

  const discussion = data?.createDiscussion?.discussion;
  if (!discussion || !discussion.url) {
    throw new Error(`GitHub GraphQL createDiscussion returned no discussion payload for "${title}".`);
  }
  return discussion;
}

/**
 * Ensure every valid catalog card has a corresponding GitHub Discussion.
 *
 * @param {{
 *   root?: string,
 *   cards?: Array<object>,
 *   owner?: string,
 *   name?: string,
 *   repository?: string,
 *   token?: string,
 *   categorySlug?: string,
 *   dryRun?: boolean,
 *   fetchImpl?: typeof fetch,
 *   pagesBaseUrl?: string,
 *   repoUrl?: string
 * }} [opts={}]
 */
export async function ensureCardDiscussions(opts = {}) {
  const root = opts.root
    ? path.resolve(opts.root)
    : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const repository = opts.repository || (opts.owner && opts.name ? `${opts.owner}/${opts.name}` : DEFAULT_REPOSITORY);
  const [owner, name] = repository.split('/');
  if (!owner || !name) {
    throw new Error(`Invalid repository "${repository}". Expected "owner/repo".`);
  }

  const dryRun = Boolean(opts.dryRun);
  const token = opts.token ?? '';
  const categorySlug =
    (typeof opts.categorySlug === 'string' && opts.categorySlug.trim()) || DEFAULT_CATEGORY_SLUG;
  const fetchImpl = opts.fetchImpl || fetch;
  const pagesBaseUrl = opts.pagesBaseUrl || CATALOG_DEFAULTS.pagesBaseUrl;
  const repoUrl = opts.repoUrl || `https://github.com/${owner}/${name}`;

  let cards = opts.cards;
  if (!Array.isArray(cards)) {
    const validation = validateCatalog(root);
    if (!validation.ok) {
      throw new Error(
        `Catalog validation failed (${validation.errors.length} error(s)). Fix cards before ensuring discussions.`,
      );
    }
    cards = validation.cards;
  }

  const sortedCards = [...cards].sort((a, b) => compareCodePoints(a.key, b.key));

  if (!token) {
    if (dryRun) {
      const planned = sortedCards.map((card) => ({
        key: card.key,
        title: buildDiscussionTitle(card),
        body: buildDiscussionBody(card, { pagesBaseUrl, repoUrl }),
        categoryId: null,
        categorySlug,
      }));
      return {
        ok: true,
        dryRun: true,
        skippedReason: 'missing_token_dry_run',
        hasDiscussionsEnabled: null,
        repositoryId: null,
        category: null,
        existing: [],
        planned,
        created: [],
      };
    }
    throw new Error('GITHUB_TOKEN environment variable is required to ensure GitHub Discussions.');
  }

  const context = await fetchRepositoryDiscussionContext({ owner, name, token, fetchImpl });
  if (!context.hasDiscussionsEnabled) {
    return {
      ok: true,
      dryRun,
      skippedReason: 'discussions_disabled',
      hasDiscussionsEnabled: false,
      repositoryId: context.repositoryId,
      category: null,
      existing: [],
      planned: [],
      created: [],
    };
  }

  const { existingByKey, missingCards } = findMissingCardDiscussions(sortedCards, context.discussions);
  const existing = [...existingByKey.entries()]
    .sort(([a], [b]) => compareCodePoints(a, b))
    .map(([key, match]) => ({
      key,
      priority: match.priority,
      number: match.discussion.number ?? null,
      title: match.discussion.title ?? '',
      url: match.discussion.url ?? '',
    }));

  const category = resolveDiscussionCategory(context.categories, categorySlug);

  if (missingCards.length === 0) {
    return {
      ok: true,
      dryRun,
      skippedReason: null,
      hasDiscussionsEnabled: true,
      repositoryId: context.repositoryId,
      category,
      existing,
      planned: [],
      created: [],
    };
  }

  if (!category) {
    throw new Error(`No GitHub Discussion categories available on ${owner}/${name}.`);
  }
  if (!context.repositoryId) {
    throw new Error(`Missing repository node ID for ${owner}/${name}.`);
  }

  const planned = missingCards.map((card) => ({
    key: card.key,
    title: buildDiscussionTitle(card),
    body: buildDiscussionBody(card, { pagesBaseUrl, repoUrl }),
    categoryId: category.id,
    categorySlug: category.slug || category.name || '',
  }));

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      skippedReason: null,
      hasDiscussionsEnabled: true,
      repositoryId: context.repositoryId,
      category,
      existing,
      planned,
      created: [],
    };
  }

  const created = [];
  for (const item of planned) {
    const discussion = await createCardDiscussion({
      repositoryId: context.repositoryId,
      categoryId: item.categoryId,
      title: item.title,
      body: item.body,
      token,
      fetchImpl,
    });
    created.push({
      key: item.key,
      id: discussion.id,
      number: discussion.number,
      title: discussion.title,
      url: discussion.url,
    });
  }

  return {
    ok: true,
    dryRun: false,
    skippedReason: null,
    hasDiscussionsEnabled: true,
    repositoryId: context.repositoryId,
    category,
    existing,
    planned,
    created,
  };
}

function parseCliArgs(argv) {
  let dryRun = false;
  let repository = process.env.GITHUB_REPOSITORY || DEFAULT_REPOSITORY;
  let categorySlug = process.env.DISCUSSION_CATEGORY_SLUG || DEFAULT_CATEGORY_SLUG;
  let root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--repo' && argv[i + 1]) {
      repository = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--repo=')) {
      repository = arg.slice('--repo='.length);
    } else if (arg === '--category' && argv[i + 1]) {
      categorySlug = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--category=')) {
      categorySlug = arg.slice('--category='.length);
    } else if (arg === '--root' && argv[i + 1]) {
      root = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('--root=')) {
      root = path.resolve(arg.slice('--root='.length));
    }
  }

  return { dryRun, repository, categorySlug, root };
}

function isDirectExecution() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
  }
}

async function main() {
  const { dryRun, repository, categorySlug, root } = parseCliArgs(process.argv.slice(2));
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';

  const result = await ensureCardDiscussions({
    root,
    repository,
    token,
    categorySlug,
    dryRun,
  });

  if (result.skippedReason === 'missing_token_dry_run') {
    process.stdout.write(
      `[ensure-discussions] Dry run without GITHUB_TOKEN: skipping live GitHub GraphQL check for ${repository} (${result.planned.length} catalog card(s) validated).\n`,
    );
    return;
  }

  if (result.skippedReason === 'discussions_disabled') {
    process.stdout.write(
      `[ensure-discussions] GitHub Discussions is disabled on ${repository}; skipping Discussion creation.\n`,
    );
    return;
  }

  if (dryRun) {
    process.stdout.write(
      `[ensure-discussions] Dry run complete for ${repository}: ${result.existing.length} existing, ${result.planned.length} missing (category=${result.category?.slug || 'n/a'}).\n`,
    );
    for (const item of result.planned) {
      process.stdout.write(`  [would create] ${item.title}\n`);
    }
    return;
  }

  process.stdout.write(
    `[ensure-discussions] Complete for ${repository}: ${result.existing.length} already existed, ${result.created.length} created (category=${result.category?.slug || 'n/a'}).\n`,
  );
  for (const item of result.created) {
    process.stdout.write(`  [created] #${item.number} ${item.title} -> ${item.url}\n`);
  }
}

if (isDirectExecution()) {
  main().catch((err) => {
    process.stderr.write(`[ensure-discussions] ERROR: ${err.message}\n`);
    process.exit(1);
  });
}
