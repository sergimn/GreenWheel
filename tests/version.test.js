import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appVersion, commitPullsUrl, prOfCommit, REPO, REPO_URL } from '../public/lib/version.js';

const SHA = '0123456789abcdef0123456789abcdef01234567';

test('appVersion: uses the commit public/version.js names', () => {
  assert.deepEqual(appVersion(SHA, 'http://localhost:8080/'), {
    sha: SHA,
    short: '0123456',
    label: '0123456',
    preview: false,
    repo: REPO,
    url: `${REPO_URL}/commit/${SHA}`,
  });
});

test('appVersion: reads the commit from a raw.githack preview URL', () => {
  const other = 'fedcba9876543210fedcba9876543210fedcba98';
  for (const host of ['raw.githack.com', 'rawcdn.githack.com']) {
    assert.equal(appVersion(undefined, `https://${host}/someone/GreenWheel/${other}/public/index.html`)?.sha, other);
  }
  // public/version.js wins when it was served
  assert.equal(appVersion(SHA, `https://raw.githack.com/someone/GreenWheel/${other}/public/index.html`)?.sha, SHA);
});

test('appVersion: a raw.githack preview is marked, and names its PR once known', () => {
  const other = 'fedcba9876543210fedcba9876543210fedcba98';
  const preview = `https://raw.githack.com/sergimn/GreenWheel/${other}/public/index.html`;
  assert.equal(appVersion(undefined, preview)?.preview, true);
  assert.equal(appVersion(undefined, preview)?.label, 'fedcba9');
  const version = appVersion(undefined, preview, 30);
  assert.equal(version?.label, 'fedcba9-PR30');
  assert.equal(version?.short, 'fedcba9');
  assert.equal(version?.url, `${REPO_URL}/commit/${other}`);
  // the URL can't add a PR: a query string is ignored
  assert.equal(appVersion(undefined, `${preview}?pr=99`)?.label, 'fedcba9');
  // a fork's preview links to the fork, and asks it
  const fork = appVersion(undefined, `https://raw.githack.com/someone/GreenWheel/${other}/public/index.html`);
  assert.equal(fork?.repo, 'someone/GreenWheel');
  assert.equal(fork?.url, `https://github.com/someone/GreenWheel/commit/${other}`);
  // a copy with public/version.js is no preview
  assert.equal(appVersion(SHA, preview)?.preview, false);
  assert.equal(appVersion(SHA, 'http://localhost:8080/')?.preview, false);
});

test('commitPullsUrl: GitHub API list of the PRs holding a commit', () => {
  assert.equal(commitPullsUrl(REPO, SHA), `https://api.github.com/repos/sergimn/GreenWheel/commits/${SHA}/pulls`);
});

test('prOfCommit: the PR whose head is the commit, else an open one', () => {
  const other = 'fedcba9876543210fedcba9876543210fedcba98';
  const merged = { number: 12, state: 'closed', head: { sha: other } };
  const open = { number: 30, state: 'open', head: { sha: other } };
  const head = { number: 31, state: 'closed', head: { sha: SHA } };
  assert.equal(prOfCommit([merged, open, head], SHA), 31);
  assert.equal(prOfCommit([merged, open], SHA), 30);
  // a main commit opened on raw.githack: the PR that merged it is not its preview
  assert.equal(prOfCommit([merged], SHA), null);
  assert.equal(prOfCommit([], SHA), null);
  assert.equal(prOfCommit({ message: 'API rate limit exceeded' }, SHA), null);
  assert.equal(prOfCommit([{ number: 'x' }, { number: -1 }, null], SHA), null);
});

test('appVersion: null without a known commit', () => {
  assert.equal(appVersion(undefined, 'http://localhost:8080/'), null);
  assert.equal(appVersion('dev', 'http://localhost:8080/'), null);
  assert.equal(appVersion('dev', 'https://raw.githack.com/someone/GreenWheel/main/public/index.html'), null);
  assert.equal(appVersion(undefined, `https://example.com/someone/GreenWheel/${SHA}/public/index.html`), null);
  assert.equal(appVersion(undefined, 'not a url'), null);
});
