import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appVersion, REPO_URL } from '../public/lib/version.js';

const SHA = '0123456789abcdef0123456789abcdef01234567';

test('appVersion: uses the commit public/version.js names', () => {
  assert.deepEqual(appVersion(SHA, 'http://localhost:8080/'), {
    sha: SHA,
    short: '0123456',
    label: '0123456',
    pr: null,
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

test('appVersion: names the PR of a raw.githack preview link', () => {
  const other = 'fedcba9876543210fedcba9876543210fedcba98';
  const preview = `https://raw.githack.com/someone/GreenWheel/${other}/public/index.html`;
  const version = appVersion(undefined, `${preview}?pr=30`);
  assert.equal(version?.label, 'fedcba9-PR30');
  assert.equal(version?.pr, 30);
  assert.equal(version?.short, 'fedcba9');
  assert.equal(version?.url, `${REPO_URL}/commit/${other}`);
  // not a PR number: the plain commit
  for (const query of ['', '?pr=', '?pr=0', '?pr=abc', '?pr=30x', '?pr=-3', '?pr=1234567']) {
    assert.equal(appVersion(undefined, `${preview}${query}`)?.label, 'fedcba9', query);
  }
  // only on raw.githack: the Pages deploy and local copies keep the plain commit
  assert.equal(appVersion(SHA, 'https://sergimn.github.io/GreenWheel/?pr=30')?.label, '0123456');
  assert.equal(appVersion(SHA, 'http://localhost:8080/?pr=30')?.label, '0123456');
});

test('appVersion: null without a known commit', () => {
  assert.equal(appVersion(undefined, 'http://localhost:8080/'), null);
  assert.equal(appVersion('dev', 'http://localhost:8080/'), null);
  assert.equal(appVersion('dev', 'https://raw.githack.com/someone/GreenWheel/main/public/index.html'), null);
  assert.equal(appVersion(undefined, `https://example.com/someone/GreenWheel/${SHA}/public/index.html`), null);
  assert.equal(appVersion(undefined, 'not a url'), null);
});
