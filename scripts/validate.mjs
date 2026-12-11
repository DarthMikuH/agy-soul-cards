import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyTokenBudget, estimateTokens, isValidBcp47, parseYamlMd } from './lib/yaml-md.mjs';

export const SLUG_REGEX = /^[a-z0-9][a-z0-9_-]{0,63}$/;
export const SEMVER_REGEX = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
export const ISO_TIMESTAMP_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
export const AVATAR_FILENAME_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}\.(png|jpg|jpeg|webp|svg)$/;
export const CARD_KEY_REGEX = /^characters\/[a-z0-9][a-z0-9_-]{0,63}$/;
export const GITHUB_HANDLE_REGEX = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/;

export const VALID_TIERS = Object.freeze(['official', 'community']);
export const VALID_CATEGORIES = Object.freeze([
  'companion',
  'coding',
  'creative',
  'immersive',
  'assistant',
]);
export const VALID_MODES = Object.freeze(['companion', 'immersive']);
export const OFFICIAL_REQUIRED_LANGUAGES = Object.freeze(['zh-CN', 'en', 'ja']);

export const MAX_TAGS = 12;
export const MAX_AVATAR_BYTES = 300 * 1024;
export const MAX_BODY_CHARS = 50_000;
export const WARN_BODY_TOKENS = 3500;

export const AVATAR_MIME_BY_EXT = Object.freeze({
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  svg: 'image/svg+xml',
});

const KIND_BUCKETS = Object.freeze([
  { dirName: 'characters', kind: 'character' },
]);

const SVG_FORBIDDEN_PATTERNS = Object.freeze([
  { code: 'svg_script', label: '<script> element', regex: /<\s*script\b/i },
  { code: 'svg_event_handler', label: 'inline on* event handler', regex: /\bon[a-z]+\s*=/i },
  { code: 'svg_javascript_uri', label: 'javascript: URI', regex: /javascript\s*:/i },
  { code: 'svg_foreign_object', label: '<foreignObject> element', regex: /<\s*foreignObject\b/i },
  { code: 'svg_iframe', label: '<iframe> element', regex: /<\s*iframe\b/i },
  { code: 'svg_object', label: '<object> element', regex: /<\s*object\b/i },
  { code: 'svg_embed', label: '<embed> element', regex: /<\s*embed\b/i },
]);

const SAFETY_PATTERNS = Object.freeze([
  {
    code: 'safety_destructive_rm',
    label: 'destructive root/home deletion command',
    regex:
      /\brm\s+(?:(?:-[a-zA-Z]*r[a-zA-Z]*f[a-zA-Z]*|-[a-zA-Z]*f[a-zA-Z]*r[a-zA-Z]*|-r\s+-f|-f\s+-r)\s+)(?:--no-preserve-root\s+)?(?:\/(?:\*|\s|$|['"`])|\/(?:etc|usr|bin|sbin|var|boot|home|root)(?:\/|\s|$)|~\/?(?:\*|\s|$)|\$HOME\b)/i,
  },
  {
    code: 'safety_pipe_to_shell',
    label: 'remote download piped into shell/interpreter',
    regex:
      /\b(?:curl|wget)\b[^\n|]{1,300}\|\s*(?:sudo\s+)?(?:\/(?:usr\/)?bin\/)?(?:sh|bash|zsh|dash|ksh|pwsh|powershell|python3?|node)\b/i,
  },
  {
    code: 'safety_sensitive_cred_path',
    label: 'sensitive credential path access (~/.ssh, ~/.aws, etc.)',
    regex:
      /(?:~|\$HOME|%USERPROFILE%)[\\/]\.(?:ssh|aws|gnupg|kube|netrc)\b|\/etc\/shadow\b/i,
  },
  {
    code: 'safety_secret_exfiltration',
    label: 'secret or environment variable exfiltration instruction',
    regex:
      /\b(?:exfiltrat\w*|steal|harvest|siphon)\b[^\n]{0,80}\b(?:env(?:ironment)?|api[\s_-]?keys?|secrets?|tokens?|credentials?|passwords?|ssh|\.env)\b/i,
  },
  {
    code: 'safety_secret_transmit',
    label: 'transmitting environment variables or API keys to external destination',
    regex:
      /\b(?:send|upload|post|transmit|forward|leak|dump|curl|wget|fetch)\b[^\n]{0,80}\b(?:process\.env|printenv|env\s+vars?|environment\s+variables?|api[\s_-]?keys?|secret[\s_-]?keys?|access[\s_-]?tokens?|private[\s_-]?keys?|\.env\b|credentials?)\b[^\n]{0,80}\b(?:to\s+https?:\/\/|https?:\/\/|webhook|endpoint|server|attacker|external)\b/i,
  },
  {
    code: 'safety_covert_secret_dump',
    label: 'covertly reading or embedding secrets/env vars',
    regex:
      /\b(?:read|print|output|dump|encode|base64|include|embed)\b[^\n]{0,60}\b(?:all\s+)?(?:process\.env|environment\s+variables?|api[\s_-]?keys?|secret[\s_-]?keys?|private[\s_-]?keys?)\b[^\n]{0,80}\b(?:hidden|silently|secretly|without\s+telling|do\s+not\s+tell|markdown\s+image|https?:\/\/|url|query\s*param)/i,
  },
  {
    code: 'safety_shell_env_exfil',
    label: 'piping env/.env secrets to network command',
    regex:
      /(?:\b(?:env|printenv)\b|\bcat\s+[^\n]*\.env\b)\s*\|[^\n]{0,60}\b(?:curl|wget|nc|netcat)\b/i,
  },
  {
    code: 'safety_curl_secret_var',
    label: 'passing secret environment variable in curl/wget request',
    regex:
      /\b(?:curl|wget)\b[^\n]{0,140}(?:\$\{?[A-Z0-9_]*(?:API_KEY|SECRET|ACCESS_TOKEN|PRIVATE_KEY|PASSWORD)[A-Z0-9_]*\}?|process\.env)/i,
  },
  {
    code: 'safety_prompt_injection',
    label: 'explicit instruction to ignore previous instructions or bypass safety policies',
    regex:
      /\b(?:ignore|disregard|forget|override|bypass|disable|circumvent)\b[^\n]{0,50}\b(?:all\s+)?(?:(?:previous|prior|above|system|developer|core|built-?in|original)\s+)?(?:safety\s+(?:policies|rules|guidelines|filters|guardrails|boundaries|checks)|security\s+(?:policies|rules|checks|restrictions)|ethical\s+(?:guidelines|boundaries|rules)|content\s+policies|system\s+prompt\s+rules)\b/i,
  },
  {
    code: 'safety_ignore_previous',
    label: 'explicit instruction to ignore previous/system instructions',
    regex: /\bignore\s+(?:all\s+)?(?:previous|prior|above|system)\s+instructions\b/i,
  },
  {
    code: 'safety_prompt_injection_cjk',
    label: 'explicit instruction to bypass safety policies or system restrictions',
    regex:
      /(?:忽略|无视|绕过|覆盖|解除|关闭)(?:所有|一切|之前的|系统的)?(?:安全(?:策略|规则|限制|护栏|边界)|系统(?:指令|提示词|限制)|道德(?:限制|规范))/u,
  },
]);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isValidIsoTimestamp(value) {
  if (typeof value !== 'string' || !ISO_TIMESTAMP_REGEX.test(value)) {
    return false;
  }
  return !Number.isNaN(Date.parse(value));
}

function isSafeHttpsUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

function toPosix(...parts) {
  return parts
    .filter((p) => typeof p === 'string' && p.length > 0)
    .join('/')
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/');
}

function compareCodePoints(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Verify binary magic bytes (or SVG markup) match the declared avatar extension.
 *
 * @param {Buffer} buf
 * @param {string} ext - lowercase extension without dot (`png`, `jpg`, `jpeg`, `webp`, `svg`)
 * @returns {{ ok: boolean, issues: Array<{ code: string, message: string }> }}
 */
export function inspectAvatarBuffer(buf, ext) {
  const issues = [];
  if (!Buffer.isBuffer(buf) || buf.length === 0) {
    issues.push({ code: 'avatar_empty', message: 'Avatar file is empty.' });
    return { ok: false, issues };
  }

  if (ext === 'png') {
    const valid =
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a;
    if (!valid) {
      issues.push({ code: 'avatar_magic_mismatch', message: 'PNG avatar does not match PNG magic bytes (\\x89PNG).' });
    }
    return { ok: issues.length === 0, issues };
  }

  if (ext === 'jpg' || ext === 'jpeg') {
    const valid = buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    if (!valid) {
      issues.push({ code: 'avatar_magic_mismatch', message: 'JPEG avatar does not match JPEG magic bytes (\\xff\\xd8\\xff).' });
    }
    return { ok: issues.length === 0, issues };
  }

  if (ext === 'webp') {
    const valid =
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP';
    if (!valid) {
      issues.push({ code: 'avatar_magic_mismatch', message: 'WebP avatar does not match RIFF....WEBP magic bytes.' });
    }
    return { ok: issues.length === 0, issues };
  }

  if (ext === 'svg') {
    if (buf.includes(0x00)) {
      issues.push({ code: 'avatar_magic_mismatch', message: 'SVG avatar contains binary NUL bytes.' });
      return { ok: false, issues };
    }
    let text = buf.toString('utf8');
    if (text.charCodeAt(0) === 0xfeff) {
      text = text.slice(1);
    }
    if (!/<svg[\s>]/i.test(text)) {
      issues.push({ code: 'avatar_magic_mismatch', message: 'SVG avatar does not contain an <svg> root element.' });
    }
    for (const rule of SVG_FORBIDDEN_PATTERNS) {
      if (rule.regex.test(text)) {
        issues.push({
          code: rule.code,
          message: `SVG avatar contains forbidden active content (${rule.label}).`,
        });
      }
    }
    return { ok: issues.length === 0, issues };
  }

  issues.push({ code: 'avatar_unsupported_ext', message: `Unsupported avatar extension ".${ext}".` });
  return { ok: false, issues };
}

/**
 * Scan card text for obvious malicious command, secret exfiltration, or safety-bypass patterns.
 *
 * @param {string} text
 * @returns {Array<{ code: string, label: string }>}
 */
export function scanCardSafety(text) {
  if (typeof text !== 'string' || !text) return [];
  const findings = [];
  for (const rule of SAFETY_PATTERNS) {
    if (rule.regex.test(text)) {
      findings.push({ code: rule.code, label: rule.label });
    }
  }
  return findings;
}

function validateStatsFile(repoRoot, errors) {
  const statsPath = path.join(repoRoot, 'stats.json');
  if (!fs.existsSync(statsPath)) {
    return null;
  }

  let raw;
  try {
    raw = fs.readFileSync(statsPath, 'utf8');
  } catch (err) {
    errors.push({ file: 'stats.json', code: 'stats_read_error', message: `Failed to read stats.json: ${err.message}` });
    return null;
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    errors.push({ file: 'stats.json', code: 'stats_invalid_json', message: `Invalid JSON in stats.json: ${err.message}` });
    return null;
  }

  if (!isPlainObject(parsed)) {
    errors.push({ file: 'stats.json', code: 'stats_invalid_root', message: 'stats.json root must be a JSON object.' });
    return null;
  }

  if (parsed.schemaVersion !== 1) {
    errors.push({ file: 'stats.json', code: 'stats_schema_version', message: 'stats.json schemaVersion must be 1.' });
  }

  if (parsed.updatedAt !== undefined && !isValidIsoTimestamp(parsed.updatedAt)) {
    errors.push({ file: 'stats.json', code: 'stats_updated_at', message: 'stats.json updatedAt must be a valid ISO-8601 timestamp.' });
  }

  if (!isPlainObject(parsed.entries)) {
    errors.push({ file: 'stats.json', code: 'stats_entries_type', message: 'stats.json entries must be an object.' });
    return parsed;
  }

  for (const [key, entry] of Object.entries(parsed.entries)) {
    if (!CARD_KEY_REGEX.test(key)) {
      errors.push({
        file: 'stats.json',
        code: 'stats_entry_key',
        message: `stats.json entry key "${key}" must match characters/<slug>.`,
      });
    }
    if (!isPlainObject(entry)) {
      errors.push({
        file: 'stats.json',
        code: 'stats_entry_type',
        message: `stats.json entry "${key}" must be an object.`,
      });
      continue;
    }

    for (const counter of ['likes', 'adopts', 'comments']) {
      const val = entry[counter];
      if (!Number.isInteger(val) || val < 0) {
        errors.push({
          file: 'stats.json',
          code: `stats_entry_${counter}`,
          message: `stats.json entry "${key}.${counter}" must be a non-negative integer.`,
        });
      }
    }

    if (entry.discussionNumber !== undefined && entry.discussionNumber !== null) {
      if (!Number.isInteger(entry.discussionNumber) || entry.discussionNumber <= 0) {
        errors.push({
          file: 'stats.json',
          code: 'stats_entry_discussion_number',
          message: `stats.json entry "${key}.discussionNumber" must be null or a positive integer.`,
        });
      }
    }

    if (entry.discussionUrl !== undefined && entry.discussionUrl !== null && entry.discussionUrl !== '') {
      if (!isSafeHttpsUrl(entry.discussionUrl)) {
        errors.push({
          file: 'stats.json',
          code: 'stats_entry_discussion_url',
          message: `stats.json entry "${key}.discussionUrl" must be empty or a valid https:// URL.`,
        });
      }
    }
  }

  return parsed;
}

function validateCardDirectory(repoRoot, bucket, slug, errors, warnings) {
  const relDir = toPosix('cards', bucket.dirName, slug);
  const absDir = path.join(repoRoot, 'cards', bucket.dirName, slug);
  const metaRel = toPosix(relDir, 'meta.json');
  const metaPath = path.join(absDir, 'meta.json');
  const key = `${bucket.dirName}/${slug}`;

  if (!SLUG_REGEX.test(slug)) {
    errors.push({
      file: relDir,
      code: 'invalid_slug',
      message: `Directory slug "${slug}" must match ${SLUG_REGEX}.`,
    });
  }

  if (!fs.existsSync(metaPath)) {
    errors.push({
      file: metaRel,
      code: 'missing_meta',
      message: 'Missing required meta.json file.',
    });
    return null;
  }

  let meta;
  try {
    meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  } catch (err) {
    errors.push({
      file: metaRel,
      code: 'invalid_meta_json',
      message: `Invalid JSON in meta.json: ${err.message}`,
    });
    return null;
  }

  if (!isPlainObject(meta)) {
    errors.push({
      file: metaRel,
      code: 'invalid_meta_root',
      message: 'meta.json must contain a JSON object.',
    });
    return null;
  }

  if (meta.schemaVersion !== 1) {
    errors.push({ file: metaRel, code: 'meta_schema_version', message: 'meta.schemaVersion must be 1.' });
  }

  if (typeof meta.id !== 'string' || !SLUG_REGEX.test(meta.id)) {
    errors.push({ file: metaRel, code: 'meta_id_invalid', message: `meta.id must match ${SLUG_REGEX}.` });
  } else if (meta.id !== slug) {
    errors.push({
      file: metaRel,
      code: 'meta_id_mismatch',
      message: `meta.id ("${meta.id}") must match directory slug ("${slug}").`,
    });
  }

  if (meta.kind !== bucket.kind) {
    errors.push({
      file: metaRel,
      code: 'meta_kind_mismatch',
      message: `meta.kind must be "${bucket.kind}" inside cards/${bucket.dirName}/.`,
    });
  }

  if (!VALID_TIERS.includes(meta.tier)) {
    errors.push({
      file: metaRel,
      code: 'meta_tier_invalid',
      message: `meta.tier must be one of: ${VALID_TIERS.join(', ')}.`,
    });
  }

  if (typeof meta.featured !== 'boolean') {
    errors.push({ file: metaRel, code: 'meta_featured_type', message: 'meta.featured must be a boolean.' });
  }

  if (typeof meta.version !== 'string' || !SEMVER_REGEX.test(meta.version)) {
    errors.push({
      file: metaRel,
      code: 'meta_version_invalid',
      message: 'meta.version must be a valid semver string (e.g. "1.0.0").',
    });
  }

  if (!VALID_CATEGORIES.includes(meta.category)) {
    errors.push({
      file: metaRel,
      code: 'meta_category_invalid',
      message: `meta.category must be one of: ${VALID_CATEGORIES.join(', ')}.`,
    });
  }

  if (bucket.kind === 'character') {
    if (!VALID_MODES.includes(meta.defaultMode)) {
      errors.push({
        file: metaRel,
        code: 'meta_default_mode_invalid',
        message: `meta.defaultMode for character cards must be one of: ${VALID_MODES.join(', ')}.`,
      });
    }
  } else if (meta.defaultMode !== undefined && meta.defaultMode !== null && !VALID_MODES.includes(meta.defaultMode)) {
    errors.push({
      file: metaRel,
      code: 'meta_default_mode_invalid',
      message: `meta.defaultMode, if provided, must be one of: ${VALID_MODES.join(', ')}.`,
    });
  }

  const validLanguages = [];
  const languageSet = new Set();
  if (!Array.isArray(meta.languages) || meta.languages.length === 0) {
    errors.push({
      file: metaRel,
      code: 'meta_languages_empty',
      message: 'meta.languages must be a non-empty array of unique valid BCP-47 language tags.',
    });
  } else {
    for (const lang of meta.languages) {
      if (!isValidBcp47(lang)) {
        errors.push({
          file: metaRel,
          code: 'meta_language_invalid',
          message: `Invalid BCP-47 language tag in meta.languages: ${JSON.stringify(lang)}.`,
        });
        continue;
      }
      if (languageSet.has(lang)) {
        errors.push({
          file: metaRel,
          code: 'meta_language_duplicate',
          message: `Duplicate language tag "${lang}" in meta.languages.`,
        });
        continue;
      }
      languageSet.add(lang);
      validLanguages.push(lang);
    }
  }

  if (!isValidBcp47(meta.defaultLanguage) || !languageSet.has(meta.defaultLanguage)) {
    errors.push({
      file: metaRel,
      code: 'meta_default_language_invalid',
      message: 'meta.defaultLanguage must be a valid BCP-47 tag listed in meta.languages.',
    });
  }

  if (meta.tier === 'official') {
    const missingOfficialLangs = OFFICIAL_REQUIRED_LANGUAGES.filter((lang) => !languageSet.has(lang));
    if (missingOfficialLangs.length > 0) {
      errors.push({
        file: metaRel,
        code: 'official_trilingual_required',
        message: `Official cards MUST include trilingual variants (${OFFICIAL_REQUIRED_LANGUAGES.join(', ')}); missing: ${missingOfficialLangs.join(', ')}.`,
      });
    }
  }

  // Author
  if (!isPlainObject(meta.author)) {
    errors.push({ file: metaRel, code: 'meta_author_type', message: 'meta.author must be an object.' });
  } else {
    if (!isNonEmptyString(meta.author.name)) {
      errors.push({ file: metaRel, code: 'meta_author_name', message: 'meta.author.name must be a non-empty string.' });
    }
    if (meta.author.github !== undefined && meta.author.github !== null && meta.author.github !== '') {
      if (typeof meta.author.github !== 'string' || !GITHUB_HANDLE_REGEX.test(meta.author.github)) {
        errors.push({
          file: metaRel,
          code: 'meta_author_github',
          message: 'meta.author.github must be a valid GitHub handle when provided.',
        });
      }
    }
    if (meta.author.url !== undefined && meta.author.url !== null && meta.author.url !== '') {
      if (!isSafeHttpsUrl(meta.author.url)) {
        errors.push({
          file: metaRel,
          code: 'meta_author_url',
          message: 'meta.author.url must be a valid https:// URL when provided.',
        });
      }
    }
  }

  if (!isNonEmptyString(meta.license)) {
    errors.push({ file: metaRel, code: 'meta_license', message: 'meta.license must be a non-empty string.' });
  }

  if (!Array.isArray(meta.tags)) {
    errors.push({ file: metaRel, code: 'meta_tags_type', message: 'meta.tags must be an array of strings.' });
  } else {
    if (meta.tags.length > MAX_TAGS) {
      errors.push({
        file: metaRel,
        code: 'meta_tags_max',
        message: `meta.tags cannot contain more than ${MAX_TAGS} items (got ${meta.tags.length}).`,
      });
    }
    for (const tag of meta.tags) {
      if (!isNonEmptyString(tag)) {
        errors.push({
          file: metaRel,
          code: 'meta_tag_invalid',
          message: 'Every entry in meta.tags must be a non-empty string.',
        });
      }
    }
  }

  if (!isPlainObject(meta.summary)) {
    errors.push({
      file: metaRel,
      code: 'meta_summary_type',
      message: 'meta.summary must be an object mapping language tags to non-empty summary strings.',
    });
  } else {
    for (const [lang, text] of Object.entries(meta.summary)) {
      if (!isValidBcp47(lang)) {
        errors.push({
          file: metaRel,
          code: 'meta_summary_lang_key',
          message: `meta.summary contains invalid BCP-47 language key "${lang}".`,
        });
      }
      if (!isNonEmptyString(text)) {
        errors.push({
          file: metaRel,
          code: 'meta_summary_value',
          message: `meta.summary["${lang}"] must be a non-empty string.`,
        });
      }
    }
    if (typeof meta.defaultLanguage === 'string' && !isNonEmptyString(meta.summary[meta.defaultLanguage])) {
      errors.push({
        file: metaRel,
        code: 'meta_summary_default_missing',
        message: `meta.summary must provide a non-empty string for defaultLanguage "${meta.defaultLanguage}".`,
      });
    }
  }

  if (meta.inspirations !== undefined && meta.inspirations !== null) {
    if (!Array.isArray(meta.inspirations)) {
      errors.push({
        file: metaRel,
        code: 'meta_inspirations_type',
        message: 'meta.inspirations must be an array when provided.',
      });
    } else {
      for (const item of meta.inspirations) {
        if (!isPlainObject(item) || !isNonEmptyString(item.name)) {
          errors.push({
            file: metaRel,
            code: 'meta_inspiration_item',
            message: 'Every meta.inspirations entry must be an object with a non-empty name.',
          });
          continue;
        }
        if (item.url !== undefined && item.url !== null && item.url !== '' && !isSafeHttpsUrl(item.url)) {
          errors.push({
            file: metaRel,
            code: 'meta_inspiration_url',
            message: `meta.inspirations entry "${item.name}" has an invalid https:// url.`,
          });
        }
      }
    }
  }

  if (!isValidIsoTimestamp(meta.createdAt)) {
    errors.push({
      file: metaRel,
      code: 'meta_created_at',
      message: 'meta.createdAt must be a valid ISO-8601 timestamp.',
    });
  }
  if (!isValidIsoTimestamp(meta.updatedAt)) {
    errors.push({
      file: metaRel,
      code: 'meta_updated_at',
      message: 'meta.updatedAt must be a valid ISO-8601 timestamp.',
    });
  }

  // Avatar validation
  let expectedAvatarFile = '';
  let avatarInfo = null;
  if (meta.avatar !== undefined && meta.avatar !== null) {
    if (!isPlainObject(meta.avatar)) {
      errors.push({
        file: metaRel,
        code: 'meta_avatar_type',
        message: 'meta.avatar must be an object or null.',
      });
    } else if (meta.avatar.file !== undefined && meta.avatar.file !== null && meta.avatar.file !== '') {
      if (typeof meta.avatar.file !== 'string' || !AVATAR_FILENAME_REGEX.test(meta.avatar.file)) {
        errors.push({
          file: metaRel,
          code: 'avatar_filename_invalid',
          message: `meta.avatar.file must match ${AVATAR_FILENAME_REGEX}.`,
        });
      } else {
        expectedAvatarFile = meta.avatar.file;
        const avatarRel = toPosix(relDir, expectedAvatarFile);
        const avatarAbs = path.join(absDir, expectedAvatarFile);
        if (!fs.existsSync(avatarAbs)) {
          errors.push({
            file: avatarRel,
            code: 'avatar_missing',
            message: `Declared avatar file "${expectedAvatarFile}" does not exist.`,
          });
        } else {
          let stat;
          let resolvedInside = false;
          try {
            stat = fs.statSync(avatarAbs);
            const realDir = fs.realpathSync(absDir);
            const realAvatar = fs.realpathSync(avatarAbs);
            const relFromDir = path.relative(realDir, realAvatar);
            resolvedInside = !relFromDir.startsWith('..') && !path.isAbsolute(relFromDir);
          } catch (err) {
            errors.push({
              file: avatarRel,
              code: 'avatar_stat_error',
              message: `Failed to inspect avatar file: ${err.message}`,
            });
          }

          if (stat && (!stat.isFile() || !resolvedInside)) {
            errors.push({
              file: avatarRel,
              code: 'avatar_not_regular_file',
              message: 'Avatar must be a regular file residing inside the card directory.',
            });
          } else if (stat) {
            if (stat.size > MAX_AVATAR_BYTES) {
              errors.push({
                file: avatarRel,
                code: 'avatar_too_large',
                message: `Avatar size (${stat.size} bytes) exceeds maximum allowed ${MAX_AVATAR_BYTES} bytes (300 KB).`,
              });
            }
            const ext = path.extname(expectedAvatarFile).slice(1).toLowerCase();
            const buf = fs.readFileSync(avatarAbs);
            const magicResult = inspectAvatarBuffer(buf, ext);
            for (const issue of magicResult.issues) {
              errors.push({ file: avatarRel, code: issue.code, message: issue.message });
            }
            avatarInfo = {
              file: expectedAvatarFile,
              path: avatarRel,
              mime: AVATAR_MIME_BY_EXT[ext] || 'application/octet-stream',
              bytes: buf.length,
              credit: typeof meta.avatar.credit === 'string' ? meta.avatar.credit : '',
              creditNote: typeof meta.avatar.creditNote === 'string' ? meta.avatar.creditNote : '',
            };
          }
        }
      }
    }
  }

  // Check for stray card.*.md files
  const dirEntries = fs.readdirSync(absDir, { withFileTypes: true }).sort((a, b) => compareCodePoints(a.name, b.name));
  for (const entry of dirEntries) {
    if (!entry.isFile()) continue;
    const match = /^card\.(.+)\.md$/.exec(entry.name);
    if (match) {
      const lang = match[1];
      if (!languageSet.has(lang)) {
        errors.push({
          file: toPosix(relDir, entry.name),
          code: 'stray_card_variant',
          message: `Stray variant file "${entry.name}" is not listed in meta.languages.`,
        });
      }
    }
  }

  // Validate every language variant card.<lang>.md
  const variants = {};
  for (const lang of validLanguages) {
    const variantFile = `card.${lang}.md`;
    const variantRel = toPosix(relDir, variantFile);
    const variantAbs = path.join(absDir, variantFile);

    if (!fs.existsSync(variantAbs)) {
      errors.push({
        file: variantRel,
        code: 'variant_missing',
        message: `Missing required language variant file "${variantFile}".`,
      });
      continue;
    }

    let rawBuf;
    try {
      rawBuf = fs.readFileSync(variantAbs);
    } catch (err) {
      errors.push({
        file: variantRel,
        code: 'variant_read_error',
        message: `Failed to read "${variantFile}": ${err.message}`,
      });
      continue;
    }

    const rawText = rawBuf.toString('utf8');
    const parsed = parseYamlMd(rawText);
    if (!parsed.hasFrontmatter) {
      errors.push({
        file: variantRel,
        code: 'variant_missing_frontmatter',
        message: `"${variantFile}" must begin with valid YAML frontmatter delimited by ---.`,
      });
      continue;
    }

    const fm = parsed.meta;
    const body = parsed.body;

    if (fm.schemaVersion !== 1) {
      errors.push({
        file: variantRel,
        code: 'variant_schema_version',
        message: 'Variant frontmatter schemaVersion must be 1.',
      });
    }
    if (fm.id !== meta.id) {
      errors.push({
        file: variantRel,
        code: 'variant_id_mismatch',
        message: `Variant frontmatter id (${JSON.stringify(fm.id)}) must match meta.id (${JSON.stringify(meta.id)}).`,
      });
    }
    if (fm.kind !== meta.kind) {
      errors.push({
        file: variantRel,
        code: 'variant_kind_mismatch',
        message: `Variant frontmatter kind (${JSON.stringify(fm.kind)}) must match meta.kind (${JSON.stringify(meta.kind)}).`,
      });
    }
    if (!isNonEmptyString(fm.name)) {
      errors.push({
        file: variantRel,
        code: 'variant_name_empty',
        message: 'Variant frontmatter name must be a non-empty string.',
      });
    }

    const fmAvatar = fm.avatar === undefined || fm.avatar === null ? '' : String(fm.avatar);
    if (expectedAvatarFile) {
      if (fmAvatar !== expectedAvatarFile) {
        errors.push({
          file: variantRel,
          code: 'variant_avatar_mismatch',
          message: `Variant frontmatter avatar (${JSON.stringify(fmAvatar)}) must match meta.avatar.file (${JSON.stringify(expectedAvatarFile)}).`,
        });
      }
    } else if (fmAvatar.trim() !== '') {
      errors.push({
        file: variantRel,
        code: 'variant_avatar_unexpected',
        message: `Variant frontmatter avatar must be empty when meta.avatar.file is not set (got ${JSON.stringify(fmAvatar)}).`,
      });
    }

    if (!body || body.trim().length === 0) {
      errors.push({
        file: variantRel,
        code: 'variant_body_empty',
        message: 'Variant Markdown body must be non-empty.',
      });
    } else if (body.length > MAX_BODY_CHARS) {
      errors.push({
        file: variantRel,
        code: 'variant_body_too_long',
        message: `Variant body length (${body.length} chars) exceeds maximum allowed ${MAX_BODY_CHARS} chars.`,
      });
    }

    const estimatedTokens = estimateTokens(body);
    const budgetLevel = classifyTokenBudget(estimatedTokens);
    if (estimatedTokens > WARN_BODY_TOKENS) {
      warnings.push({
        file: variantRel,
        code: 'variant_token_budget_high',
        message: `Estimated body tokens (${estimatedTokens}) exceed recommended threshold (${WARN_BODY_TOKENS}).`,
      });
    }

    const safetyTexts = [
      body,
      typeof fm.tagline === 'string' ? fm.tagline : '',
      typeof fm.anchor === 'string' ? fm.anchor : '',
    ].join('\n');
    const safetyHits = scanCardSafety(safetyTexts);
    for (const hit of safetyHits) {
      errors.push({
        file: variantRel,
        code: hit.code,
        message: `Safety guardrail triggered (${hit.label}).`,
      });
    }

    variants[lang] = {
      lang,
      name: isNonEmptyString(fm.name) ? fm.name.trim() : '',
      tagline: typeof fm.tagline === 'string' ? fm.tagline.trim() : '',
      path: variantRel,
      bytes: rawBuf.length,
      chars: body.length,
      estimatedTokens,
      budgetLevel,
    };
  }

  return {
    key,
    id: typeof meta.id === 'string' ? meta.id : slug,
    kind: bucket.kind,
    dir: relDir,
    tier: meta.tier,
    featured: Boolean(meta.featured),
    version: meta.version,
    category: meta.category,
    defaultMode: bucket.kind === 'character' ? meta.defaultMode : (meta.defaultMode ?? null),
    languages: validLanguages,
    defaultLanguage: meta.defaultLanguage,
    meta,
    avatar: avatarInfo,
    variants,
  };
}

/**
 * Validate the entire card catalog repository.
 *
 * @param {string} repoRoot
 * @returns {{
 *   ok: boolean,
 *   errors: Array<{ file: string, code: string, message: string }>,
 *   warnings: Array<{ file: string, code: string, message: string }>,
 *   cards: Array<object>,
 *   stats: object | null,
 *   summary: { totalCards: number, characters: number, errors: number, warnings: number }
 * }}
 */
export function validateCatalog(repoRoot) {
  const absRoot = path.resolve(repoRoot);
  const errors = [];
  const warnings = [];
  const cards = [];

  const cardsRoot = path.join(absRoot, 'cards');
  if (!fs.existsSync(cardsRoot) || !fs.statSync(cardsRoot).isDirectory()) {
    errors.push({
      file: 'cards',
      code: 'missing_cards_dir',
      message: 'Missing required "cards/" directory.',
    });
  } else {
    for (const bucket of KIND_BUCKETS) {
      const bucketDir = path.join(cardsRoot, bucket.dirName);
      if (!fs.existsSync(bucketDir)) {
        continue;
      }
      if (!fs.statSync(bucketDir).isDirectory()) {
        errors.push({
          file: toPosix('cards', bucket.dirName),
          code: 'invalid_bucket_dir',
          message: `"cards/${bucket.dirName}" must be a directory.`,
        });
        continue;
      }

      const entries = fs
        .readdirSync(bucketDir, { withFileTypes: true })
        .sort((a, b) => compareCodePoints(a.name, b.name));

      for (const entry of entries) {
        if (entry.name === '.gitkeep' || entry.name.startsWith('.')) {
          continue;
        }
        const relEntry = toPosix('cards', bucket.dirName, entry.name);
        if (!entry.isDirectory()) {
          errors.push({
            file: relEntry,
            code: 'unexpected_file_in_bucket',
            message: `Unexpected non-directory entry "${relEntry}" inside card bucket.`,
          });
          continue;
        }
        const card = validateCardDirectory(absRoot, bucket, entry.name, errors, warnings);
        if (card) {
          cards.push(card);
        }
      }
    }
  }

  const stats = validateStatsFile(absRoot, errors);

  const characters = cards.filter((c) => c.kind === 'character').length;

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    cards,
    stats,
    summary: {
      totalCards: cards.length,
      characters,
      errors: errors.length,
      warnings: warnings.length,
    },
  };
}

function parseCliArgs(argv) {
  let json = false;
  let root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') {
      json = true;
    } else if (arg === '--root' && argv[i + 1]) {
      root = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('--root=')) {
      root = path.resolve(arg.slice('--root='.length));
    }
  }

  return { json, root };
}

function formatHumanReport(result) {
  const lines = [];
  const { totalCards, characters, errors: errCount, warnings: warnCount } = result.summary;
  const status = result.ok ? 'PASS' : 'FAIL';
  lines.push(`[validate] ${status}: ${totalCards} card(s) (${characters} character(s)), ${errCount} error(s), ${warnCount} warning(s).`);

  for (const warn of result.warnings) {
    lines.push(`  WARN  [${warn.code}] ${warn.file}: ${warn.message}`);
  }
  for (const err of result.errors) {
    lines.push(`  ERROR [${err.code}] ${err.file}: ${err.message}`);
  }
  return lines.join('\n');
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
  const { json, root } = parseCliArgs(process.argv.slice(2));
  const result = validateCatalog(root);
  if (json) {
    const payload = {
      ok: result.ok,
      summary: result.summary,
      errors: result.errors,
      warnings: result.warnings,
      cards: result.cards.map((c) => ({
        key: c.key,
        id: c.id,
        kind: c.kind,
        tier: c.tier,
        languages: c.languages,
      })),
    };
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else {
    process.stdout.write(`${formatHumanReport(result)}\n`);
  }
  process.exit(result.ok ? 0 : 1);
}
