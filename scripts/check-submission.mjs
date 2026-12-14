import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export function checkSubmission(files, fork, readMeta) {
  if (files.some(file => /^(index\.json$|stats\.json$|dist\/)/.test(file))) {
    throw new Error('Remove index.json, stats.json and dist/ from the PR. GitHub Actions generates them.');
  }
  if (!fork || !files.some(file => file.startsWith('cards/'))) return;

  const folder = files[0].split('/').slice(0, 3).join('/');
  if (!/^cards\/characters\/[a-z0-9][a-z0-9_-]{0,63}$/.test(folder) ||
      files.some(file => !file.startsWith(folder + '/'))) {
    throw new Error('Submit one character folder per community card PR.');
  }
  for (const file of files) {
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (stat && !stat.isFile()) throw new Error('Card submissions require regular files.');
  }
  const meta = readMeta(folder + '/meta.json');
  if (meta.tier !== 'community' || meta.featured !== false) {
    throw new Error('Community submissions require tier "community" and featured false.');
  }
  const allowed = new Set(['meta.json', ...meta.languages.map(lang => 'card.' + lang + '.md')]);
  if (meta.avatar?.file) allowed.add(meta.avatar.file);
  for (const file of files) {
    if (fs.existsSync(file) && !allowed.has(file.slice(folder.length + 1))) {
      throw new Error('Only submit metadata, declared language files and the optional avatar.');
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = fs.readFileSync(0, 'utf8').split('\0').filter(Boolean);
  checkSubmission(files, process.env.IS_FORK === 'true', file => JSON.parse(fs.readFileSync(file, 'utf8')));
}
