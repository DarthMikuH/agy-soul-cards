const NUMBER_REGEX = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const CJK_REGEX = /[\u3000-\u303F\u3040-\u309F\u30A0-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/g;
const BCP47_REGEX = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

/**
 * Split a YAML inline array interior on top-level commas while respecting quotes.
 *
 * @param {string} inner
 * @returns {string[]}
 */
function splitInlineItems(inner) {
  const items = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let escaped = false;

  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (inDouble) {
      current += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inDouble = false;
      }
      continue;
    }
    if (inSingle) {
      current += ch;
      if (ch === "'") {
        if (inner[i + 1] === "'") {
          current += inner[i + 1];
          i += 1;
        } else {
          inSingle = false;
        }
      }
      continue;
    }

    if (ch === '"') {
      inDouble = true;
      current += ch;
    } else if (ch === "'") {
      inSingle = true;
      current += ch;
    } else if (ch === ',') {
      items.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }

  if (current.trim().length > 0) {
    items.push(current.trim());
  }
  return items;
}

/**
 * Parse a double-quoted YAML/JSON string scalar (tolerating trailing `# comment`).
 *
 * @param {string} raw
 * @returns {string}
 */
function parseDoubleQuoted(raw) {
  let end = -1;
  let escaped = false;
  for (let i = 1; i < raw.length; i += 1) {
    const ch = raw[i];
    if (escaped) {
      escaped = false;
    } else if (ch === '\\') {
      escaped = true;
    } else if (ch === '"') {
      end = i;
      break;
    }
  }
  if (end === -1) {
    return raw;
  }
  const trailing = raw.slice(end + 1).trim();
  if (trailing && !trailing.startsWith('#')) {
    return raw;
  }
  const literal = raw.slice(0, end + 1);
  try {
    return JSON.parse(literal);
  } catch {
    return literal.slice(1, -1);
  }
}

/**
 * Parse a single-quoted YAML string scalar (escaping `''` -> `'`, tolerating trailing `# comment`).
 *
 * @param {string} raw
 * @returns {string}
 */
function parseSingleQuoted(raw) {
  let out = '';
  let end = -1;
  for (let i = 1; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === "'") {
      if (raw[i + 1] === "'") {
        out += "'";
        i += 1;
      } else {
        end = i;
        break;
      }
    } else {
      out += ch;
    }
  }
  if (end === -1) {
    return raw;
  }
  const trailing = raw.slice(end + 1).trim();
  if (trailing && !trailing.startsWith('#')) {
    return raw;
  }
  return out;
}

/**
 * Strip an unquoted trailing YAML comment (` # ...`).
 *
 * @param {string} raw
 * @returns {string}
 */
function stripTrailingComment(raw) {
  const idx = raw.search(/\s+#/);
  return idx === -1 ? raw.trim() : raw.slice(0, idx).trim();
}

/**
 * Parse a single YAML scalar or inline array value.
 *
 * @param {string} rawValue
 * @returns {unknown}
 */
function parseYamlValue(rawValue) {
  const trimmed = rawValue.trim();
  if (!trimmed) return '';

  if (trimmed.startsWith('"')) {
    return parseDoubleQuoted(trimmed);
  }
  if (trimmed.startsWith("'")) {
    return parseSingleQuoted(trimmed);
  }

  if (trimmed.startsWith('[')) {
    let closeBracket = -1;
    let inSingle = false;
    let inDouble = false;
    let escaped = false;
    for (let i = 1; i < trimmed.length; i += 1) {
      const ch = trimmed[i];
      if (inDouble) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inDouble = false;
      } else if (inSingle) {
        if (ch === "'") {
          if (trimmed[i + 1] === "'") i += 1;
          else inSingle = false;
        }
      } else if (ch === '"') {
        inDouble = true;
      } else if (ch === "'") {
        inSingle = true;
      } else if (ch === ']') {
        closeBracket = i;
        break;
      }
    }

    if (closeBracket !== -1) {
      const trailing = trimmed.slice(closeBracket + 1).trim();
      if (!trailing || trailing.startsWith('#')) {
        const arrayText = trimmed.slice(0, closeBracket + 1);
        try {
          const parsed = JSON.parse(arrayText);
          if (Array.isArray(parsed)) return parsed;
        } catch {
          // Fall through to YAML flow-sequence item parser.
        }
        const inner = trimmed.slice(1, closeBracket).trim();
        if (!inner) return [];
        return splitInlineItems(inner).map((item) => parseYamlValue(item));
      }
    }
  }

  const unquoted = stripTrailingComment(trimmed);
  if (unquoted === 'true' || unquoted === 'True' || unquoted === 'TRUE') return true;
  if (unquoted === 'false' || unquoted === 'False' || unquoted === 'FALSE') return false;
  if (unquoted === 'null' || unquoted === 'Null' || unquoted === 'NULL' || unquoted === '~') return null;

  if (NUMBER_REGEX.test(unquoted)) {
    const num = Number(unquoted);
    if (Number.isFinite(num)) return num;
  }

  return unquoted;
}

/**
 * Parse lines inside a YAML frontmatter block into a plain JS object.
 *
 * @param {string[]} lines
 * @returns {Record<string, unknown>}
 */
function parseFrontmatterLines(lines) {
  const meta = {};
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed || trimmed.startsWith('#')) {
      i += 1;
      continue;
    }

    const match = /^([A-Za-z_][A-Za-z0-9_-]*)[ \t]*:[ \t]*(.*)$/.exec(line);
    if (!match) {
      i += 1;
      continue;
    }

    const key = match[1];
    const rest = match[2];
    const restNoComment = rest.trim().startsWith('#') ? '' : rest.trim();

    // Block literal / folded scalar (`|`, `|-`, `>`, `>-`)
    if (restNoComment === '|' || restNoComment === '|-' || restNoComment === '>' || restNoComment === '>-') {
      const folded = restNoComment.startsWith('>');
      const blockLines = [];
      let baseIndent = -1;
      i += 1;
      while (i < lines.length) {
        const nextLine = lines[i];
        if (!nextLine.trim()) {
          blockLines.push('');
          i += 1;
          continue;
        }
        const indentMatch = /^([ \t]+)/.exec(nextLine);
        if (!indentMatch) break;
        if (baseIndent === -1) baseIndent = indentMatch[1].length;
        blockLines.push(nextLine.slice(Math.min(baseIndent, indentMatch[1].length)));
        i += 1;
      }
      while (blockLines.length > 0 && blockLines[blockLines.length - 1] === '') {
        blockLines.pop();
      }
      meta[key] = folded ? blockLines.join(' ').trim() : blockLines.join('\n');
      continue;
    }

    if (!restNoComment) {
      // Check for subsequent YAML block array (`- item`)
      const arr = [];
      let j = i + 1;
      let foundList = false;

      while (j < lines.length) {
        const sub = lines[j];
        const subTrim = sub.trim();
        if (!subTrim || subTrim.startsWith('#')) {
          j += 1;
          continue;
        }
        const itemMatch = /^[ \t]*-(?:[ \t]+(.*))?$/.exec(sub);
        if (!itemMatch) {
          break;
        }
        foundList = true;
        const itemRaw = itemMatch[1] ?? '';
        arr.push(parseYamlValue(itemRaw));
        j += 1;
      }

      if (foundList) {
        meta[key] = arr;
        i = j;
      } else {
        meta[key] = null;
        i += 1;
      }
      continue;
    }

    meta[key] = parseYamlValue(rest);
    i += 1;
  }

  return meta;
}

/**
 * Parse a free-form Markdown document with optional leading YAML frontmatter.
 *
 * Guarantees:
 * - Only recognizes frontmatter starting at line 0 `---` (after optional UTF-8 BOM).
 * - Stops at the FIRST closing `---` line.
 * - Preserves ALL `---` horizontal rules and body content verbatim.
 *
 * @param {string} raw
 * @returns {{ meta: Record<string, unknown>, body: string, hasFrontmatter: boolean }}
 */
export function parseYamlMd(raw) {
  if (typeof raw !== 'string') {
    return { meta: {}, body: '', hasFrontmatter: false };
  }

  const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;

  // Must start at index 0 with `---` followed by optional spaces/tabs and a newline.
  const openMatch = /^---[ \t]*\r?\n/.exec(text);
  if (!openMatch) {
    return { meta: {}, body: text, hasFrontmatter: false };
  }

  // Scan line-by-line after the opening delimiter to locate the FIRST closing `---`.
  let pos = openMatch[0].length;
  const fmLines = [];
  let closeEnd = -1;

  while (pos <= text.length) {
    const nlIndex = text.indexOf('\n', pos);
    let lineEnd;
    let nextPos;
    if (nlIndex === -1) {
      lineEnd = text.length;
      nextPos = text.length + 1;
    } else {
      lineEnd = nlIndex > pos && text[nlIndex - 1] === '\r' ? nlIndex - 1 : nlIndex;
      nextPos = nlIndex + 1;
    }

    const line = text.slice(pos, lineEnd);
    if (/^---[ \t]*$/.test(line)) {
      closeEnd = nlIndex === -1 ? text.length : nlIndex + 1;
      break;
    }

    fmLines.push(line);
    pos = nextPos;
  }

  if (closeEnd === -1) {
    // Unclosed frontmatter -> treat entire document as plain Markdown body.
    return { meta: {}, body: text, hasFrontmatter: false };
  }

  const meta = parseFrontmatterLines(fmLines);
  let body = text.slice(closeEnd);

  // Strip at most ONE separating blank line directly after the closing `---` delimiter.
  const sepMatch = /^\r?\n/.exec(body);
  if (sepMatch) {
    body = body.slice(sepMatch[0].length);
  }

  return { meta, body, hasFrontmatter: true };
}

/**
 * Serialize a scalar value safely in valid YAML 1.2 subset syntax.
 * Strings use JSON.stringify (immune to colons, quotes, hashes, CJK punctuation, CRLF).
 *
 * @param {unknown} value
 * @returns {string}
 */
function serializeScalar(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'null';
  if (typeof value === 'string') return JSON.stringify(value);
  return JSON.stringify(value);
}

/**
 * Serialize metadata and free-form Markdown body into a truncation-proof YAML+Markdown document.
 *
 * @param {Record<string, unknown>} meta
 * @param {string} [body='']
 * @param {string[]} [fieldOrder=[]]
 * @returns {string}
 */
export function serializeYamlMd(meta = {}, body = '', fieldOrder = []) {
  const source = meta && typeof meta === 'object' ? meta : {};
  const orderedKeys = [];
  const seen = new Set();

  if (Array.isArray(fieldOrder)) {
    for (const key of fieldOrder) {
      if (Object.prototype.hasOwnProperty.call(source, key) && source[key] !== undefined && !seen.has(key)) {
        orderedKeys.push(key);
        seen.add(key);
      }
    }
  }

  for (const key of Object.keys(source)) {
    if (source[key] !== undefined && !seen.has(key)) {
      orderedKeys.push(key);
      seen.add(key);
    }
  }

  const lines = [];
  for (const key of orderedKeys) {
    const val = source[key];
    if (Array.isArray(val)) {
      if (val.length === 0) {
        lines.push(`${key}: []`);
      } else {
        lines.push(`${key}:`);
        for (const item of val) {
          lines.push(`  - ${serializeScalar(item)}`);
        }
      }
    } else {
      lines.push(`${key}: ${serializeScalar(val)}`);
    }
  }

  const header = lines.length > 0 ? `---\n${lines.join('\n')}\n---\n` : `---\n---\n`;
  const bodyStr = typeof body === 'string' ? body : '';
  if (bodyStr.length === 0) {
    return header;
  }
  return `${header}\n${bodyStr}`;
}

/**
 * Estimate token count using the empirical bilingual heuristic matching `agy-soul`:
 *   Math.ceil(cjkCount * 0.65 + nonCjkCount / 3.8)
 *
 * @param {string} text
 * @returns {number}
 */
export function estimateTokens(text) {
  if (typeof text !== 'string' || text.length === 0) return 0;
  const matches = text.match(CJK_REGEX);
  const cjkCount = matches ? matches.length : 0;
  const nonCjkCount = text.length - cjkCount;
  return Math.ceil(cjkCount * 0.65 + nonCjkCount / 3.8);
}

/**
 * Classify estimated prompt token count into UI traffic-light budget buckets:
 *   green (< 1500) | yellow (1500..3500) | orange (> 3500)
 *
 * @param {number} tokens
 * @returns {'green' | 'yellow' | 'orange'}
 */
export function classifyTokenBudget(tokens) {
  const n = Number(tokens) || 0;
  if (n < 1500) return 'green';
  if (n <= 3500) return 'yellow';
  return 'orange';
}

/**
 * Check whether a string is a valid BCP-47 language tag (e.g. `zh-CN`, `en`, `ja`, `ko`, `pt-BR`).
 *
 * @param {unknown} lang
 * @returns {boolean}
 */
export function isValidBcp47(lang) {
  return typeof lang === 'string' && BCP47_REGEX.test(lang);
}
