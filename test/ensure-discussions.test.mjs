import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  buildDiscussionBody,
  buildDiscussionTitle,
  ensureCardDiscussions,
  findMissingCardDiscussions,
  resolveCardDisplayName,
  resolveDiscussionCategory,
} from '../scripts/ensure-card-discussions.mjs';
import { serializeYamlMd } from '../scripts/lib/yaml-md.mjs';
import {
  compileDiscussionTitleMatchers,
  matchDiscussionTitle,
} from '../scripts/sync-discussions-stats.mjs';
import { validateCatalog } from '../scripts/validate.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function withTempRepo(fn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-discussions-test-'));
  fs.mkdirSync(path.join(tmpDir, 'cards', 'characters'), { recursive: true });
  try {
    return fn(tmpDir);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function writeSampleCard(tmpDir, {
  slug = 'sample',
  name = 'Sample Persona',
  tier = 'community',
  languages = ['en'],
  defaultLanguage = languages[0],
  avatarFile = null,
  avatarContent = null,
  inspirations = null,
  author = { name: 'Ada Lovelace', github: 'ada-dev', url: 'https://github.com/ada-dev' },
  extraMeta = {},
} = {}) {
  const cardDir = path.join(tmpDir, 'cards', 'characters', slug);
  fs.mkdirSync(cardDir, { recursive: true });

  const summary = {};
  for (const lang of languages) {
    summary[lang] = `Localized summary for ${name} (${lang}).`;
  }

  const meta = {
    schemaVersion: 1,
    id: slug,
    kind: 'character',
    tier,
    featured: false,
    version: '1.2.0',
    category: 'coding',
    defaultMode: 'companion',
    languages,
    defaultLanguage,
    author,
    ...(avatarFile
      ? { avatar: { file: avatarFile, credit: 'Pixel Artist', creditNote: 'CC-BY 4.0 artwork' } }
      : {}),
    license: 'MIT',
    tags: ['coding', 'helper'],
    summary,
    ...(inspirations ? { inspirations } : {}),
    createdAt: '2026-12-12T00:00:00.000Z',
    updatedAt: '2026-12-12T00:00:00.000Z',
    ...extraMeta,
  };

  fs.writeFileSync(path.join(cardDir, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`, 'utf8');

  if (avatarFile && avatarContent !== null) {
    fs.writeFileSync(path.join(cardDir, avatarFile), avatarContent);
  }

  for (const lang of languages) {
    const content = serializeYamlMd(
      {
        schemaVersion: 1,
        id: slug,
        kind: 'character',
        name: typeof name === 'object' ? name[lang] : name,
        tagline: `Tagline for ${slug} (${lang})`,
        avatar: avatarFile || '',
        defaultMode: 'companion',
        tags: ['coding'],
        createdAt: '2026-12-12T00:00:00.000Z',
        updatedAt: '2026-12-12T00:00:00.000Z',
      },
      'Calm, practical coding partner who explains architecture decisions clearly.',
    );
    fs.writeFileSync(path.join(cardDir, `card.${lang}.md`), content, 'utf8');
  }

  return cardDir;
}

function makeMockGraphqlFetch({
  repositoryId = 'R_test_repo',
  hasDiscussionsEnabled = true,
  categories = [
    { id: 'DIC_general', slug: 'general', name: 'General', isAnswerable: false },
    { id: 'DIC_show', slug: 'show-and-tell', name: 'Show and tell', isAnswerable: false },
  ],
  discussionPages = [[]],
  nextNumberStart = 100,
} = {}) {
  const calls = [];
  const createdMutations = [];
  let nextNumber = nextNumberStart;

  const fetchImpl = async (url, init) => {
    const parsed = JSON.parse(init.body);
    calls.push({ url, headers: init.headers, query: parsed.query, variables: parsed.variables });

    if (parsed.query.includes('mutation CreateCardDiscussion')) {
      const { repositoryId: reqRepoId, categoryId, title, body } = parsed.variables;
      const number = nextNumber;
      nextNumber += 1;
      const created = {
        id: `D_created_${number}`,
        number,
        title,
        url: `https://github.com/SparkBubble/agy-soul-cards/discussions/${number}`,
      };
      createdMutations.push({ repositoryId: reqRepoId, categoryId, title, body, created });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            createDiscussion: {
              discussion: created,
            },
          },
        }),
      };
    }

    const cursor = parsed.variables?.cursor ?? null;
    const pageIndex = cursor === null ? 0 : Number(String(cursor).replace(/^cursor_/, ''));
    const nodes = discussionPages[pageIndex] || [];
    const hasNextPage = pageIndex + 1 < discussionPages.length;
    const endCursor = hasNextPage ? `cursor_${pageIndex + 1}` : null;

    return {
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          repository: {
            id: repositoryId,
            hasDiscussionsEnabled,
            discussionCategories: { nodes: categories },
            discussions: {
              pageInfo: { hasNextPage, endCursor },
              nodes,
            },
          },
        },
      }),
    };
  };

  return { fetchImpl, calls, createdMutations };
}

describe('ensure-card-discussions pure helpers', () => {
  it('builds Priority-1 compatible Discussion title & rich body for live gemineko card', () => {
    const validation = validateCatalog(REPO_ROOT);
    assert.equal(validation.ok, true);
    const gemineko = validation.cards.find((c) => c.key === 'characters/gemineko');
    assert.ok(gemineko, 'expected gemineko card in catalog');

    const title = buildDiscussionTitle(gemineko);
    assert.equal(title, '[Card] characters/gemineko — Gemineko');

    const { cardKeySet, compiledMatchers } = compileDiscussionTitleMatchers([gemineko.key]);
    assert.deepEqual(matchDiscussionTitle(title, cardKeySet, compiledMatchers), {
      key: 'characters/gemineko',
      priority: 1,
    });

    const body = buildDiscussionBody(gemineko);
    // Avatar image URL
    assert.ok(
      body.includes('https://sparkbubble.github.io/agy-soul-cards/cards/characters/gemineko/avatar.webp'),
      'body must embed Pages avatar URL',
    );
    // Core metadata
    assert.ok(body.includes('## Gemineko'));
    assert.ok(body.includes('Official'));
    assert.ok(body.includes('`companion`'));
    assert.ok(body.includes('`1.0.0`'));
    assert.ok(body.includes('`MIT`'));
    assert.ok(body.includes('[@SparkBubble](https://github.com/SparkBubble)'));
    assert.ok(body.includes('`catgirl`'));
    // Trilingual summaries
    assert.ok(body.includes('**`zh-CN`**'));
    assert.ok(body.includes('**`en`**'));
    assert.ok(body.includes('**`ja`**'));
    // Attribution & inspirations
    assert.ok(body.includes('@ZipZipPipe'));
    assert.ok(body.includes('https://github.com/HKUDS/nanobot/discussions/3721'));
    // Instructions
    assert.ok(body.includes('👍') && body.includes('❤️'));
    assert.ok(body.includes('Soul Studio → Market'));
  });

  it('handles non-English single-language community cards without avatar or inspirations cleanly', () => {
    withTempRepo((tmpDir) => {
      writeSampleCard(tmpDir, {
        slug: 'haru',
        name: { ja: 'ハル' },
        tier: 'community',
        languages: ['ja'],
        defaultLanguage: 'ja',
      });
      const validation = validateCatalog(tmpDir);
      assert.equal(validation.ok, true);
      const card = validation.cards[0];

      assert.equal(resolveCardDisplayName(card), 'ハル');
      assert.equal(buildDiscussionTitle(card), '[Card] characters/haru — ハル');

      const body = buildDiscussionBody(card);
      assert.equal(body.includes('<img '), false, 'card without avatar must not render <img>');
      assert.equal(body.includes('### Attribution & Inspirations'), false);
      assert.ok(body.includes('Community'));
      assert.ok(body.includes('Ada Lovelace ([@ada-dev](https://github.com/ada-dev))'));
      assert.ok(body.includes('**`ja`** (日本語): Localized summary for'));
    });
  });

  it('resolves Discussion category with preferred -> show-and-tell -> general -> first fallback', () => {
    const fullCategories = [
      { id: 'DIC_ann', slug: 'announcements', name: 'Announcements' },
      { id: 'DIC_gen', slug: 'general', name: 'General' },
      { id: 'DIC_ideas', slug: 'ideas', name: 'Ideas' },
      { id: 'DIC_show', slug: 'show-and-tell', name: 'Show and tell' },
    ];

    assert.equal(resolveDiscussionCategory(fullCategories, 'ideas')?.id, 'DIC_ideas');
    assert.equal(resolveDiscussionCategory(fullCategories, 'SHOW-AND-TELL')?.id, 'DIC_show');
    assert.equal(resolveDiscussionCategory(fullCategories, 'nonexistent')?.id, 'DIC_show');

    const noShowCategories = fullCategories.filter((c) => c.slug !== 'show-and-tell');
    assert.equal(resolveDiscussionCategory(noShowCategories, 'custom-slug')?.id, 'DIC_gen');

    const onlyCustom = [
      { id: 'DIC_custom_1', slug: 'cards-lounge', name: 'Cards Lounge' },
      { id: 'DIC_custom_2', slug: 'feedback', name: 'Feedback' },
    ];
    assert.equal(resolveDiscussionCategory(onlyCustom, 'missing')?.id, 'DIC_custom_1');
    assert.equal(resolveDiscussionCategory([], 'show-and-tell'), null);
  });

  it('skips Priority-1 and Priority-2 matched cards while respecting key boundaries', () => {
    const cards = [
      { key: 'characters/gemineko' },
      { key: 'characters/cat' },
      { key: 'characters/catgirl' },
      { key: 'characters/nova' },
    ];
    const existingDiscussions = [
      {
        id: 'D_1',
        number: 1,
        title: '[Card] characters/gemineko — Gemineko',
        url: 'https://github.com/SparkBubble/agy-soul-cards/discussions/1',
      },
      {
        id: 'D_2',
        number: 2,
        title: 'Feedback on characters/catgirl in companion mode',
        url: 'https://github.com/SparkBubble/agy-soul-cards/discussions/2',
      },
    ];

    const { existingByKey, missingCards } = findMissingCardDiscussions(cards, existingDiscussions);
    assert.equal(existingByKey.get('characters/gemineko')?.priority, 1);
    assert.equal(existingByKey.get('characters/catgirl')?.priority, 2);
    assert.equal(existingByKey.has('characters/cat'), false, 'must not match characters/cat against characters/catgirl');
    assert.deepEqual(
      missingCards.map((c) => c.key),
      ['characters/cat', 'characters/nova'],
    );
  });
});

describe('ensureCardDiscussions offline orchestration', () => {
  it('paginates existing discussions, creates only missing cards, and is idempotent on re-run', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-soul-ensure-e2e-'));
    fs.mkdirSync(path.join(tmpDir, 'cards', 'characters'), { recursive: true });

    try {
      const safeSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="14"/></svg>';
      writeSampleCard(tmpDir, { slug: 'alpha', name: 'Alpha', avatarFile: 'avatar.svg', avatarContent: safeSvg });
      writeSampleCard(tmpDir, { slug: 'beta', name: 'Beta' });
      writeSampleCard(tmpDir, { slug: 'gamma', name: 'Gamma' });

      const existingPage1 = [
        {
          id: 'D_10',
          number: 10,
          title: '[Card] characters/alpha — Alpha',
          url: 'https://github.com/SparkBubble/agy-soul-cards/discussions/10',
        },
      ];
      const existingPage2 = [
        {
          id: 'D_11',
          number: 11,
          title: 'Community tips for characters/gamma',
          url: 'https://github.com/SparkBubble/agy-soul-cards/discussions/11',
        },
      ];

      const mock1 = makeMockGraphqlFetch({
        discussionPages: [existingPage1, existingPage2],
        nextNumberStart: 25,
      });

      const run1 = await ensureCardDiscussions({
        root: tmpDir,
        repository: 'SparkBubble/agy-soul-cards',
        token: 'fake-token',
        categorySlug: 'show-and-tell',
        fetchImpl: mock1.fetchImpl,
      });

      assert.equal(run1.ok, true);
      assert.equal(run1.hasDiscussionsEnabled, true);
      assert.equal(run1.category.id, 'DIC_show');
      assert.deepEqual(
        run1.existing.map((e) => e.key),
        ['characters/alpha', 'characters/gamma'],
      );
      assert.equal(run1.created.length, 1);
      assert.equal(run1.created[0].key, 'characters/beta');
      assert.equal(run1.created[0].number, 25);
      assert.equal(run1.created[0].title, '[Card] characters/beta — Beta');

      assert.equal(mock1.createdMutations.length, 1);
      assert.equal(mock1.createdMutations[0].repositoryId, 'R_test_repo');
      assert.equal(mock1.createdMutations[0].categoryId, 'DIC_show');
      assert.equal(mock1.createdMutations[0].title, '[Card] characters/beta — Beta');
      assert.ok(mock1.createdMutations[0].body.includes('Soul Studio → Market'));

      // Re-run with the newly created Beta discussion present -> zero mutations!
      const mock2 = makeMockGraphqlFetch({
        discussionPages: [[...existingPage1, ...existingPage2, run1.created[0]]],
      });
      const run2 = await ensureCardDiscussions({
        root: tmpDir,
        repository: 'SparkBubble/agy-soul-cards',
        token: 'fake-token',
        fetchImpl: mock2.fetchImpl,
      });

      assert.equal(run2.ok, true);
      assert.equal(run2.existing.length, 3);
      assert.equal(run2.planned.length, 0);
      assert.equal(run2.created.length, 0);
      assert.equal(mock2.createdMutations.length, 0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('supports --dry-run (with token and without token) without calling createDiscussion', async () => {
    const mock = makeMockGraphqlFetch({ discussionPages: [[]] });

    const dryWithToken = await ensureCardDiscussions({
      root: REPO_ROOT,
      repository: 'SparkBubble/agy-soul-cards',
      token: 'fake-token',
      dryRun: true,
      fetchImpl: mock.fetchImpl,
    });

    assert.equal(dryWithToken.ok, true);
    assert.equal(dryWithToken.dryRun, true);
    assert.equal(dryWithToken.created.length, 0);
    assert.equal(mock.createdMutations.length, 0, 'dry-run must never execute GraphQL mutations');
    assert.ok(dryWithToken.planned.some((p) => p.title === '[Card] characters/gemineko — Gemineko'));

    let calledFetch = false;
    const dryWithoutToken = await ensureCardDiscussions({
      root: REPO_ROOT,
      repository: 'SparkBubble/agy-soul-cards',
      token: '',
      dryRun: true,
      fetchImpl: async () => {
        calledFetch = true;
        throw new Error('fetch should not be called without token');
      },
    });

    assert.equal(calledFetch, false);
    assert.equal(dryWithoutToken.ok, true);
    assert.equal(dryWithoutToken.skippedReason, 'missing_token_dry_run');
    assert.ok(dryWithoutToken.planned.length >= 1);
  });

  it('fails open gracefully when Discussions are disabled on the repository', async () => {
    const mock = makeMockGraphqlFetch({
      hasDiscussionsEnabled: false,
      categories: [],
      discussionPages: [[]],
    });

    const result = await ensureCardDiscussions({
      root: REPO_ROOT,
      repository: 'SparkBubble/agy-soul-cards',
      token: 'fake-token',
      fetchImpl: mock.fetchImpl,
    });

    assert.equal(result.ok, true);
    assert.equal(result.hasDiscussionsEnabled, false);
    assert.equal(result.skippedReason, 'discussions_disabled');
    assert.equal(result.created.length, 0);
    assert.equal(mock.createdMutations.length, 0);
  });

  it('rejects live run when GITHUB_TOKEN is missing', async () => {
    await assert.rejects(
      () =>
        ensureCardDiscussions({
          root: REPO_ROOT,
          repository: 'SparkBubble/agy-soul-cards',
          token: '',
          dryRun: false,
        }),
      /GITHUB_TOKEN/,
    );
  });

  it('CLI --dry-run exits 0 cleanly without GITHUB_TOKEN', () => {
    const cleanEnv = { ...process.env };
    delete cleanEnv.GITHUB_TOKEN;
    delete cleanEnv.GH_TOKEN;

    const stdout = execFileSync(
      process.execPath,
      [path.join(REPO_ROOT, 'scripts', 'ensure-card-discussions.mjs'), '--dry-run'],
      { cwd: REPO_ROOT, env: cleanEnv, encoding: 'utf8' },
    );

    assert.match(stdout, /\[ensure-discussions\] Dry run without GITHUB_TOKEN/);
  });
});
