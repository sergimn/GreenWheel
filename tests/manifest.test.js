import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const PUBLIC = new URL('../public/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', PUBLIC), 'utf8'));
const html = readFileSync(new URL('index.html', PUBLIC), 'utf8');

/** The size written in a PNG's header, as "192x192". */
function pngSize(path) {
  const png = readFileSync(new URL(path, PUBLIC));
  assert.equal(png.toString('latin1', 1, 4), 'PNG', `${path} is a PNG`);
  return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
}

test('manifest: has what browsers ask for before they offer to install', () => {
  assert.ok(manifest.name && manifest.short_name);
  assert.equal(manifest.display, 'standalone');
  const plain = manifest.icons.filter((i) => !i.purpose).map((i) => i.sizes);
  assert.ok(plain.includes('192x192') && plain.includes('512x512'));
  assert.ok(manifest.icons.some((i) => i.purpose === 'maskable'));
});

test('manifest: every icon is a PNG of the size it declares', () => {
  for (const icon of manifest.icons) assert.equal(pngSize(icon.src), icon.sizes, icon.src);
});

test('manifest: it opens the page from a subfolder, as on GitHub Pages', () => {
  const base = 'https://example.test/GreenWheel/manifest.json';
  assert.equal(new URL(manifest.start_url, base).pathname, '/GreenWheel/index.html');
  assert.equal(new URL(manifest.scope, base).pathname, '/GreenWheel/');
});

test('index.html links the manifest and the iPhone icon', () => {
  assert.match(html, /<link rel="manifest" href="manifest\.json" \/>/);
  const icon = html.match(/<link rel="apple-touch-icon" href="([^"]+)" \/>/)?.[1];
  assert.equal(pngSize(icon), '180x180');
});
