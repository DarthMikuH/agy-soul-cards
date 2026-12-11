import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AVATAR_MIME_BY_EXT,
  VALID_CATEGORIES,
  validateCatalog,
} from './validate.mjs';

export const DEFAULT_LANGUAGE_FALLBACK_ORDER = Object.freeze(['zh-CN', 'en', 'ja']);

export const CATALOG_DEFAULTS = Object.freeze({
  schemaVersion: 1,
  catalogId: 'sparkbubble/agy-soul-cards',
  name: 'AGY Soul Cards',
  repository: 'https://github.com/SparkBubble/agy-soul-cards',
  pagesBaseUrl: 'https://sparkbubble.github.io/agy-soul-cards',
  cdnBaseUrl: 'https://cdn.jsdelivr.net/gh/SparkBubble/agy-soul-cards@main',
  rawBaseUrl: 'https://raw.githubusercontent.com/SparkBubble/agy-soul-cards/main',
});

function sha256Hex(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function compareCodePoints(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function toPosixPath(relPath) {
  return String(relPath || '').replace(/\\/g, '/').replace(/\/+/g, '/');
}

function normalizeAuthor(author) {
  const out = {
    name: String(author?.name || '').trim(),
  };
  if (typeof author?.github === 'string' && author.github.trim()) {
    out.github = author.github.trim();
  }
  if (typeof author?.url === 'string' && author.url.trim()) {
    out.url = author.url.trim();
  }
  return out;
}

function normalizeStatsEntry(raw) {
  return {
    likes: Number.isInteger(raw?.likes) && raw.likes >= 0 ? raw.likes : 0,
    adopts: Number.isInteger(raw?.adopts) && raw.adopts >= 0 ? raw.adopts : 0,
    comments: Number.isInteger(raw?.comments) && raw.comments >= 0 ? raw.comments : 0,
    discussionNumber:
      Number.isInteger(raw?.discussionNumber) && raw.discussionNumber > 0 ? raw.discussionNumber : null,
    discussionUrl: typeof raw?.discussionUrl === 'string' ? raw.discussionUrl : '',
  };
}

function computeDeterministicUpdatedAt(cards, stats) {
  let maxMs = -Infinity;

  const consider = (ts) => {
    if (typeof ts !== 'string' || !ts.trim()) return;
    const ms = Date.parse(ts);
    if (!Number.isNaN(ms) && ms > maxMs) {
      maxMs = ms;
    }
  };

  if (stats && typeof stats.updatedAt === 'string') {
    consider(stats.updatedAt);
  }
  for (const card of cards) {
    consider(card.updatedAt);
    consider(card.createdAt);
  }

  if (!Number.isFinite(maxMs)) {
    return '1970-01-01T00:00:00.000Z';
  }
  return new Date(maxMs).toISOString();
}

function compareCatalogCards(a, b) {
  const tierDiff = (a.tier === 'official' ? 0 : 1) - (b.tier === 'official' ? 0 : 1);
  if (tierDiff !== 0) return tierDiff;

  const featuredDiff = (a.featured ? 0 : 1) - (b.featured ? 0 : 1);
  if (featuredDiff !== 0) return featuredDiff;

  const likesDiff = (b.stats?.likes || 0) - (a.stats?.likes || 0);
  if (likesDiff !== 0) return likesDiff;

  return compareCodePoints(a.key, b.key);
}

/**
 * Resolve the best display variant for a catalog card given a preferred BCP-47 language
 * and deterministic fallback order (`zh-CN -> en -> ja -> first available`).
 *
 * @param {object} card
 * @param {string} [preferredLang='']
 * @param {readonly string[]} [fallbackOrder=['zh-CN', 'en', 'ja']]
 * @returns {(object & { lang: string }) | null}
 */
export function resolveDisplayVariant(card, preferredLang = '', fallbackOrder = DEFAULT_LANGUAGE_FALLBACK_ORDER) {
  if (!card || !card.variants || typeof card.variants !== 'object') {
    return null;
  }

  const variantKeys = Object.keys(card.variants);
  if (variantKeys.length === 0) return null;

  const orderedAvailable = [];
  const seen = new Set();
  if (Array.isArray(card.languages)) {
    for (const lang of card.languages) {
      if (Object.prototype.hasOwnProperty.call(card.variants, lang) && !seen.has(lang)) {
        orderedAvailable.push(lang);
        seen.add(lang);
      }
    }
  }
  for (const lang of variantKeys) {
    if (!seen.has(lang)) {
      orderedAvailable.push(lang);
      seen.add(lang);
    }
  }

  const pick = (lang) => ({ lang, ...card.variants[lang] });

  const findExact = (target) => {
    if (typeof target !== 'string' || !target.trim()) return null;
    const trimmed = target.trim();
    if (Object.prototype.hasOwnProperty.call(card.variants, trimmed)) {
      return trimmed;
    }
    const lower = trimmed.toLowerCase();
    for (const lang of orderedAvailable) {
      if (lang.toLowerCase() === lower) {
        return lang;
      }
    }
    return null;
  };

  // 1. Exact BCP-47 match
  const exactMatch = findExact(preferredLang);
  if (exactMatch) {
    return pick(exactMatch);
  }

  // 2. Primary subtag match (e.g. `en-US` -> `en`, `ja-JP` -> `ja`)
  if (typeof preferredLang === 'string' && preferredLang.trim()) {
    const primary = preferredLang.trim().split('-')[0].toLowerCase();
    const exactPrimary = orderedAvailable.find((lang) => lang.toLowerCase() === primary);
    if (exactPrimary) {
      return pick(exactPrimary);
    }
    const prefixPrimary = orderedAvailable.find((lang) => lang.split('-')[0].toLowerCase() === primary);
    if (prefixPrimary) {
      return pick(prefixPrimary);
    }
  }

  // 3. Configured fallback order (`zh-CN -> en -> ja`)
  if (Array.isArray(fallbackOrder)) {
    for (const candidate of fallbackOrder) {
      const matched = findExact(candidate);
      if (matched) {
        return pick(matched);
      }
    }
  }

  // 4. First available variant
  return pick(orderedAvailable[0]);
}

function copyDirectoryDeterministic(srcDir, dstDir) {
  fs.mkdirSync(dstDir, { recursive: true });
  const entries = fs
    .readdirSync(srcDir, { withFileTypes: true })
    .sort((a, b) => compareCodePoints(a.name, b.name));

  for (const entry of entries) {
    if (entry.name === '.DS_Store') continue;
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyDirectoryDeterministic(srcPath, dstPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

/**
 * Validate the catalog and build deterministic `index.json` (plus static GitHub Pages output in `dist/`).
 *
 * @param {string} repoRoot
 * @param {{ check?: boolean, pagesDir?: string, writeIndex?: boolean, writePages?: boolean }} [opts={}]
 * @returns {{
 *   index: object,
 *   json: string,
 *   validation: object,
 *   indexPath: string,
 *   pagesDir: string,
 *   matches: boolean
 * }}
 */
export function buildCatalogIndex(repoRoot, opts = {}) {
  const absRoot = path.resolve(repoRoot);
  const check = Boolean(opts.check);
  const writeIndex = opts.writeIndex !== undefined ? Boolean(opts.writeIndex) : !check;
  const writePages = opts.writePages !== undefined ? Boolean(opts.writePages) : !check;
  const pagesDirOpt = typeof opts.pagesDir === 'string' && opts.pagesDir.trim() ? opts.pagesDir.trim() : 'dist';
  const absPagesDir = path.isAbsolute(pagesDirOpt) ? pagesDirOpt : path.join(absRoot, pagesDirOpt);

  const validation = validateCatalog(absRoot);
  if (!validation.ok) {
    const firstErrors = validation.errors
      .slice(0, 5)
      .map((e) => `${e.file}: ${e.message}`)
      .join('; ');
    const err = new Error(
      `Catalog validation failed with ${validation.errors.length} error(s): ${firstErrors}`,
    );
    err.validation = validation;
    throw err;
  }

  const statsEntries = validation.stats?.entries || {};
  const builtCards = [];

  for (const card of validation.cards) {
    const meta = card.meta;
    const kindDir = 'characters';
    const cardAbsDir = path.join(absRoot, 'cards', kindDir, card.id);

    let avatar = null;
    if (card.avatar && card.avatar.file) {
      const avatarAbs = path.join(cardAbsDir, card.avatar.file);
      const avatarBuf = fs.readFileSync(avatarAbs);
      const ext = path.extname(card.avatar.file).slice(1).toLowerCase();
      avatar = {
        path: toPosixPath(`cards/${kindDir}/${card.id}/${card.avatar.file}`),
        mime: AVATAR_MIME_BY_EXT[ext] || card.avatar.mime,
        bytes: avatarBuf.length,
        sha256: sha256Hex(avatarBuf),
        credit: card.avatar.credit,
        creditNote: card.avatar.creditNote,
      };
    }

    const variants = {};
    for (const lang of card.languages) {
      const v = card.variants[lang];
      const variantAbs = path.join(cardAbsDir, `card.${lang}.md`);
      const variantBuf = fs.readFileSync(variantAbs);
      const localizedSummary =
        typeof meta.summary?.[lang] === 'string' && meta.summary[lang].trim()
          ? meta.summary[lang].trim()
          : typeof meta.summary?.[meta.defaultLanguage] === 'string'
            ? meta.summary[meta.defaultLanguage].trim()
            : '';

      variants[lang] = {
        name: v.name,
        tagline: v.tagline,
        summary: localizedSummary,
        path: toPosixPath(`cards/${kindDir}/${card.id}/card.${lang}.md`),
        bytes: variantBuf.length,
        chars: v.chars,
        estimatedTokens: v.estimatedTokens,
        budgetLevel: v.budgetLevel,
        sha256: sha256Hex(variantBuf),
      };
    }

    const entry = {
      key: card.key,
      id: card.id,
      kind: card.kind,
      tier: card.tier,
      featured: Boolean(card.featured),
      version: card.version,
      category: card.category,
      defaultMode: card.defaultMode,
      languages: [...card.languages],
      defaultLanguage: card.defaultLanguage,
      author: normalizeAuthor(meta.author),
      license: meta.license.trim(),
      tags: meta.tags.map((t) => t.trim()),
      avatar,
      variants,
      stats: normalizeStatsEntry(statsEntries[card.key]),
      createdAt: meta.createdAt,
      updatedAt: meta.updatedAt,
    };

    if (Array.isArray(meta.inspirations) && meta.inspirations.length > 0) {
      entry.inspirations = meta.inspirations.map((item) => {
        const out = { name: item.name.trim() };
        if (typeof item.url === 'string' && item.url.trim()) {
          out.url = item.url.trim();
        }
        return out;
      });
    }

    builtCards.push(entry);
  }

  builtCards.sort(compareCatalogCards);

  const counts = {
    total: builtCards.length,
    official: builtCards.filter((c) => c.tier === 'official').length,
    community: builtCards.filter((c) => c.tier === 'community').length,
  };

  const index = {
    schemaVersion: CATALOG_DEFAULTS.schemaVersion,
    catalogId: CATALOG_DEFAULTS.catalogId,
    name: CATALOG_DEFAULTS.name,
    repository: CATALOG_DEFAULTS.repository,
    pagesBaseUrl: CATALOG_DEFAULTS.pagesBaseUrl,
    cdnBaseUrl: CATALOG_DEFAULTS.cdnBaseUrl,
    rawBaseUrl: CATALOG_DEFAULTS.rawBaseUrl,
    languageFallbackOrder: [...DEFAULT_LANGUAGE_FALLBACK_ORDER],
    categories: [...VALID_CATEGORIES],
    updatedAt: computeDeterministicUpdatedAt(builtCards, validation.stats),
    counts,
    cards: builtCards,
  };

  const json = `${JSON.stringify(index, null, 2)}\n`;
  const indexPath = path.join(absRoot, 'index.json');
  const existing = fs.existsSync(indexPath) ? fs.readFileSync(indexPath, 'utf8') : null;
  const matches = existing === json;

  if (writeIndex) {
    fs.writeFileSync(indexPath, json, 'utf8');
  }

  if (writePages) {
    fs.rmSync(absPagesDir, { recursive: true, force: true });
    fs.mkdirSync(absPagesDir, { recursive: true });
    fs.writeFileSync(path.join(absPagesDir, 'index.json'), json, 'utf8');
    fs.writeFileSync(path.join(absPagesDir, '.nojekyll'), '', 'utf8');
    const cardsSrc = path.join(absRoot, 'cards');
    if (fs.existsSync(cardsSrc)) {
      copyDirectoryDeterministic(cardsSrc, path.join(absPagesDir, 'cards'));
    }
  }

  return {
    index,
    json,
    validation,
    indexPath,
    pagesDir: absPagesDir,
    matches,
  };
}

function parseCliArgs(argv) {
  let check = false;
  let pagesDir = 'dist';
  let root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--check') {
      check = true;
    } else if (arg === '--pages-dir' && argv[i + 1]) {
      pagesDir = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--pages-dir=')) {
      pagesDir = arg.slice('--pages-dir='.length);
    } else if (arg === '--root' && argv[i + 1]) {
      root = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('--root=')) {
      root = path.resolve(arg.slice('--root='.length));
    }
  }

  return { check, pagesDir, root };
}

function isDirectExecution() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
  }
}

if (isDirectExecution()) {
  const { check, pagesDir, root } = parseCliArgs(process.argv.slice(2));
  try {
    const result = buildCatalogIndex(root, { check, pagesDir });
    if (check) {
      if (!result.matches) {
        process.stderr.write(
          '[build-index] FAIL: index.json is missing or out of date. Run "node scripts/build-index.mjs" to rebuild.\n',
        );
        process.exit(1);
      }
      process.stdout.write(
        `[build-index] OK: index.json is up to date (${result.index.counts.total} card(s), updatedAt=${result.index.updatedAt}).\n`,
      );
      process.exit(0);
    }

    process.stdout.write(
      `[build-index] Built index.json and ${pagesDir}/ (${result.index.counts.total} card(s): ${result.index.counts.official} official, ${result.index.counts.community} community; updatedAt=${result.index.updatedAt}).\n`,
    );
  } catch (err) {
    process.stderr.write(`[build-index] ERROR: ${err.message}\n`);
    if (err.validation?.errors) {
      for (const issue of err.validation.errors) {
        process.stderr.write(`  - [${issue.code}] ${issue.file}: ${issue.message}\n`);
      }
    }
    process.exit(1);
  }
}
