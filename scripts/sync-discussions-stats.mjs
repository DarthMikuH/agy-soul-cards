import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCatalogIndex } from './build-index.mjs';
import { validateCatalog } from './validate.mjs';

export const DEFAULT_REPOSITORY = 'SparkBubble/agy-soul-cards';
export const GITHUB_GRAPHQL_ENDPOINT = 'https://api.github.com/graphql';
export const POSITIVE_REACTION_TYPES = Object.freeze(['THUMBS_UP', 'HEART', 'HOORAY', 'ROCKET']);

const POSITIVE_REACTION_SET = new Set(POSITIVE_REACTION_TYPES);
const MAX_PAGES = 20;

const DISCUSSIONS_QUERY = `
query FetchCardDiscussions($owner: String!, $name: String!, $cursor: String) {
  repository(owner: $owner, name: $name) {
    hasDiscussionsEnabled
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
        upvoteCount
        updatedAt
        comments {
          totalCount
        }
        reactionGroups {
          content
          reactors {
            totalCount
          }
        }
      }
    }
  }
}
`;

function compareCodePoints(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toNonNegInt(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.floor(num);
}

/**
 * Compute positive reaction count for a single GitHub Discussion object.
 * Supports `reactionGroups`, `reactions.nodes`, `reactions` array, or plain `{ THUMBS_UP: n }` map.
 *
 * @param {object} discussion
 * @returns {number}
 */
export function countPositiveReactions(discussion) {
  if (!discussion || typeof discussion !== 'object') return 0;

  if (Array.isArray(discussion.reactionGroups)) {
    const byType = new Map();
    for (const group of discussion.reactionGroups) {
      const content = String(group?.content || '').toUpperCase();
      if (!POSITIVE_REACTION_SET.has(content)) continue;
      const count = toNonNegInt(
        group?.reactors?.totalCount ?? group?.users?.totalCount ?? group?.totalCount ?? group?.count ?? 0,
      );
      byType.set(content, Math.max(byType.get(content) || 0, count));
    }
    let total = 0;
    for (const count of byType.values()) {
      total += count;
    }
    return total;
  }

  const reactions = discussion.reactions;
  if (Array.isArray(reactions?.nodes)) {
    const seenUserContent = new Set();
    let total = 0;
    for (const node of reactions.nodes) {
      const content = String(node?.content || '').toUpperCase();
      if (!POSITIVE_REACTION_SET.has(content)) continue;
      const login = node?.user?.login ? String(node.user.login).toLowerCase() : '';
      if (login) {
        const dedupeKey = `${login}:${content}`;
        if (seenUserContent.has(dedupeKey)) continue;
        seenUserContent.add(dedupeKey);
      }
      total += 1;
    }
    return total;
  }

  if (Array.isArray(reactions)) {
    let total = 0;
    for (const item of reactions) {
      const content = String(typeof item === 'string' ? item : item?.content || '').toUpperCase();
      if (POSITIVE_REACTION_SET.has(content)) {
        total += 1;
      }
    }
    return total;
  }

  if (reactions && typeof reactions === 'object') {
    let hasPositiveKey = false;
    let total = 0;
    for (const type of POSITIVE_REACTION_TYPES) {
      if (Object.prototype.hasOwnProperty.call(reactions, type)) {
        hasPositiveKey = true;
        total += toNonNegInt(reactions[type]);
      }
    }
    if (hasPositiveKey) return total;
    if (typeof reactions.totalCount === 'number') {
      return toNonNegInt(reactions.totalCount);
    }
  }

  return 0;
}

/**
 * Compile normalized card keys and key-boundary matchers for GitHub Discussion titles.
 * Longer keys are ordered first so `characters/catgirl` takes precedence over `characters/cat`.
 *
 * @param {Iterable<string>} cardKeys
 * @returns {{
 *   sortedKeys: string[],
 *   cardKeySet: Set<string>,
 *   compiledMatchers: Array<{ key: string, regex: RegExp }>
 * }}
 */
export function compileDiscussionTitleMatchers(cardKeys) {
  const sortedKeys = [...new Set(Array.from(cardKeys || []).filter((k) => typeof k === 'string' && k.length > 0))]
    .sort(compareCodePoints);
  const cardKeySet = new Set(sortedKeys);

  // Match longer keys first so `characters/catgirl` takes precedence over `characters/cat`.
  const compiledMatchers = [...sortedKeys]
    .sort((a, b) => b.length - a.length || compareCodePoints(a, b))
    .map((key) => ({
      key,
      regex: new RegExp(`(?:^|[^a-z0-9_/-])${escapeRegExp(key)}(?=$|[^a-z0-9_/-])`, 'i'),
    }));

  return { sortedKeys, cardKeySet, compiledMatchers };
}

/**
 * Match a discussion title against known catalog card keys.
 * Priority 1: title starts with `[Card] <key>`
 * Priority 2: title contains `<key>` on safe key boundaries
 *
 * @param {string} title
 * @param {Set<string>} cardKeySet
 * @param {Array<{ key: string, regex: RegExp }>} compiledMatchers
 * @returns {{ key: string, priority: 1 | 2 } | null}
 */
export function matchDiscussionTitle(title, cardKeySet, compiledMatchers) {
  if (typeof title !== 'string' || !title.trim()) return null;
  const trimmed = title.trim();

  const prefixMatch = /^\[card\]\s+(characters\/[a-z0-9][a-z0-9_-]{0,63})(?=$|[^a-z0-9_/-])/i.exec(trimmed);
  if (prefixMatch) {
    const candidate = prefixMatch[1].toLowerCase();
    if (cardKeySet.has(candidate)) {
      return { key: candidate, priority: 1 };
    }
  }

  for (const matcher of compiledMatchers) {
    if (matcher.regex.test(trimmed)) {
      return { key: matcher.key, priority: 2 };
    }
  }

  return null;
}

/**
 * Pure helper to merge GitHub Discussions engagement metrics into catalog `stats.json` data.
 * Preserves existing `adopts` counts and produces deterministic sorted entries.
 *
 * @param {object | null | undefined} existingStats
 * @param {Iterable<string>} cardKeys
 * @param {Array<object>} discussions
 * @param {{ now?: string }} [opts={}]
 * @returns {{ schemaVersion: 1, updatedAt: string, entries: Record<string, { likes: number, adopts: number, comments: number, discussionNumber: number | null, discussionUrl: string }> }}
 */
export function mergeDiscussionStats(existingStats, cardKeys, discussions, opts = {}) {
  const { sortedKeys, cardKeySet, compiledMatchers } = compileDiscussionTitleMatchers(cardKeys);

  // Deduplicate discussions by positive discussion number or id.
  const uniqueDiscussions = [];
  const seenDiscussions = new Set();
  for (const discussion of Array.isArray(discussions) ? discussions : []) {
    if (!discussion || typeof discussion !== 'object') continue;
    const dedupeId =
      Number.isInteger(discussion.number) && discussion.number > 0
        ? `num:${discussion.number}`
        : discussion.id
          ? `id:${discussion.id}`
          : null;
    if (dedupeId) {
      if (seenDiscussions.has(dedupeId)) continue;
      seenDiscussions.add(dedupeId);
    }
    uniqueDiscussions.push(discussion);
  }

  const aggregated = new Map();
  let maxMatchedMs = -Infinity;

  for (const discussion of uniqueDiscussions) {
    const matched = matchDiscussionTitle(discussion.title, cardKeySet, compiledMatchers);
    if (!matched) continue;

    const upvotes = toNonNegInt(discussion.upvoteCount);
    const reactionsTotal = countPositiveReactions(discussion);
    const likes = upvotes + reactionsTotal;
    const comments = toNonNegInt(discussion.comments?.totalCount ?? discussion.comments ?? 0);
    const number = Number.isInteger(discussion.number) && discussion.number > 0 ? discussion.number : null;
    const url = typeof discussion.url === 'string' ? discussion.url : '';

    if (typeof discussion.updatedAt === 'string') {
      const ms = Date.parse(discussion.updatedAt);
      if (!Number.isNaN(ms) && ms > maxMatchedMs) {
        maxMatchedMs = ms;
      }
    }

    const current = aggregated.get(matched.key);
    if (!current) {
      aggregated.set(matched.key, {
        likes,
        comments,
        discussionNumber: number,
        discussionUrl: url,
        bestPriority: matched.priority,
      });
    } else {
      current.likes += likes;
      current.comments += comments;
      const shouldReplacePrimary =
        matched.priority < current.bestPriority ||
        (matched.priority === current.bestPriority &&
          number !== null &&
          (current.discussionNumber === null || number < current.discussionNumber));
      if (shouldReplacePrimary) {
        current.discussionNumber = number;
        current.discussionUrl = url;
        current.bestPriority = matched.priority;
      }
    }
  }

  const prevEntries = existingStats && typeof existingStats.entries === 'object' && existingStats.entries !== null
    ? existingStats.entries
    : {};

  const entries = {};
  for (const key of sortedKeys) {
    const prev = prevEntries[key];
    const adopts = toNonNegInt(prev?.adopts);
    const agg = aggregated.get(key);

    if (agg) {
      entries[key] = {
        likes: agg.likes,
        adopts,
        comments: agg.comments,
        discussionNumber: agg.discussionNumber,
        discussionUrl: agg.discussionUrl,
      };
    } else {
      entries[key] = {
        likes: 0,
        adopts,
        comments: 0,
        discussionNumber: null,
        discussionUrl: '',
      };
    }
  }

  const prevNormalized = {};
  for (const key of Object.keys(prevEntries).sort(compareCodePoints)) {
    const p = prevEntries[key];
    if (p && typeof p === 'object') {
      prevNormalized[key] = {
        likes: toNonNegInt(p.likes),
        adopts: toNonNegInt(p.adopts),
        comments: toNonNegInt(p.comments),
        discussionNumber: Number.isInteger(p.discussionNumber) && p.discussionNumber > 0 ? p.discussionNumber : null,
        discussionUrl: typeof p.discussionUrl === 'string' ? p.discussionUrl : '',
      };
    }
  }

  const entriesChanged = JSON.stringify(entries) !== JSON.stringify(prevNormalized);

  let updatedAt;
  if (typeof opts.now === 'string' && !Number.isNaN(Date.parse(opts.now))) {
    updatedAt = new Date(Date.parse(opts.now)).toISOString();
  } else if (!entriesChanged && typeof existingStats?.updatedAt === 'string' && !Number.isNaN(Date.parse(existingStats.updatedAt))) {
    updatedAt = existingStats.updatedAt;
  } else {
    const prevMs = typeof existingStats?.updatedAt === 'string' ? Date.parse(existingStats.updatedAt) : NaN;
    const candidateMs = Number.isFinite(maxMatchedMs)
      ? Math.max(maxMatchedMs, Number.isNaN(prevMs) ? -Infinity : prevMs)
      : Date.now();
    updatedAt = new Date(candidateMs).toISOString();
  }

  return {
    schemaVersion: 1,
    updatedAt,
    entries,
  };
}

/**
 * Fetch GitHub Discussions for `owner/name` via GraphQL API.
 *
 * @param {{ owner: string, name: string, token: string, fetchImpl?: typeof fetch }} params
 * @returns {Promise<{ hasDiscussionsEnabled: boolean, discussions: Array<object> }>}
 */
export async function fetchGitHubDiscussions({ owner, name, token, fetchImpl = fetch }) {
  const discussions = [];
  let cursor = null;
  let hasDiscussionsEnabled = false;

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const response = await fetchImpl(GITHUB_GRAPHQL_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'agy-soul-cards-sync/1.0',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        query: DISCUSSIONS_QUERY,
        variables: { owner, name, cursor },
      }),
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

    const repo = payload?.data?.repository;
    if (!repo) {
      throw new Error(`Repository "${owner}/${name}" not found or inaccessible.`);
    }

    hasDiscussionsEnabled = Boolean(repo.hasDiscussionsEnabled);
    if (!hasDiscussionsEnabled) {
      return { hasDiscussionsEnabled: false, discussions: [] };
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

  return { hasDiscussionsEnabled, discussions };
}

function parseCliArgs(argv) {
  let dryRun = false;
  let repository = process.env.GITHUB_REPOSITORY || DEFAULT_REPOSITORY;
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
    } else if (arg === '--root' && argv[i + 1]) {
      root = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('--root=')) {
      root = path.resolve(arg.slice('--root='.length));
    }
  }

  return { dryRun, repository, root };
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
  const { dryRun, repository, root } = parseCliArgs(process.argv.slice(2));
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';

  const [owner, name] = repository.split('/');
  if (!owner || !name) {
    process.stderr.write(`[sync-stats] ERROR: Invalid GITHUB_REPOSITORY "${repository}". Expected "owner/repo".\n`);
    process.exit(1);
  }

  const validation = validateCatalog(root);
  if (!validation.ok) {
    process.stderr.write(`[sync-stats] ERROR: Catalog validation failed (${validation.errors.length} error(s)). Fix cards before syncing stats.\n`);
    process.exit(1);
  }

  const cardKeys = validation.cards.map((c) => c.key);
  const statsPath = path.join(root, 'stats.json');
  const existingStats = fs.existsSync(statsPath) ? JSON.parse(fs.readFileSync(statsPath, 'utf8')) : null;

  if (!token) {
    if (dryRun) {
      process.stdout.write(
        `[sync-stats] Dry run without GITHUB_TOKEN: skipping live GitHub GraphQL fetch for ${owner}/${name}.\n`,
      );
      process.exit(0);
    }
    process.stderr.write('[sync-stats] ERROR: GITHUB_TOKEN environment variable is required to sync GitHub Discussions.\n');
    process.exit(1);
  }

  const { hasDiscussionsEnabled, discussions } = await fetchGitHubDiscussions({ owner, name, token });
  if (!hasDiscussionsEnabled) {
    process.stdout.write(
      `[sync-stats] GitHub Discussions is not yet enabled on ${owner}/${name}; skipping stats sync.\n`,
    );
    process.exit(0);
  }

  const nextStats = mergeDiscussionStats(existingStats, cardKeys, discussions);
  const nextStatsJson = `${JSON.stringify(nextStats, null, 2)}\n`;

  if (dryRun) {
    process.stdout.write(
      `[sync-stats] Dry run complete (${discussions.length} discussion(s) scanned for ${cardKeys.length} card(s)); no files written.\n`,
    );
    process.stdout.write(nextStatsJson);
    process.exit(0);
  }

  fs.writeFileSync(statsPath, nextStatsJson, 'utf8');
  const built = buildCatalogIndex(root);
  process.stdout.write(
    `[sync-stats] Synced ${discussions.length} discussion(s) into stats.json and rebuilt index.json (${built.index.counts.total} card(s)).\n`,
  );
}

if (isDirectExecution()) {
  main().catch((err) => {
    process.stderr.write(`[sync-stats] ERROR: ${err.message}\n`);
    process.exit(1);
  });
}
