// Writes public/version.js with the commit the files come from, so the top bar shows it.
// Run by `npm install`, `npm run serve` and the git hooks after a commit, checkout, merge or rebase,
// so a local copy stays current with any web server (git reset runs no hook: run this or `npm run serve`
// after one). With GITHUB_SHA set it uses that. The Pages deploy writes the same file itself in pages.yml.
// It never fails: without git it writes 'dev'. The file is generated, so it is not committed.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const FILE = new URL('../public/version.js', import.meta.url);

function commit() {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA;
  try {
    const cwd = new URL('..', import.meta.url);
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return 'dev';
  }
}

const sha = commit();
const body = `// Written by scripts/write-version.js, not committed.\nwindow.GW_VERSION = '${/^[0-9a-f]{7,40}$/.test(sha) ? sha : 'dev'}';\n`;
let old = '';
try {
  old = readFileSync(FILE, 'utf8');
} catch {
  // no file yet
}
try {
  if (old !== body) writeFileSync(FILE, body);
} catch (e) {
  console.warn(`write-version: could not write public/version.js: ${e}`);
}
