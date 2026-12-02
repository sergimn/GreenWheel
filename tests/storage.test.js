import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readItem, readJson, removeItem, writeItem, writeJson } from '../public/lib/storage.js';

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

const throwing = {
  getItem() {
    throw new Error('blocked');
  },
  setItem() {
    throw new Error('blocked');
  },
  removeItem() {
    throw new Error('blocked');
  },
};

function useStorage(storage) {
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
}

afterEach(() => {
  delete globalThis.localStorage;
});

test('storage: writes, reads and removes values', () => {
  useStorage(memoryStorage());
  writeItem('a', 'x');
  assert.equal(readItem('a'), 'x');
  removeItem('a');
  assert.equal(readItem('a'), null);
});

test('storage: JSON values round-trip, and bad JSON reads as null', () => {
  useStorage(memoryStorage());
  writeJson('s', { access_token: 't', userId: 1 });
  assert.deepEqual(readJson('s'), { access_token: 't', userId: 1 });
  writeItem('s', '{not json');
  assert.equal(readJson('s'), null);
  assert.equal(readJson('missing'), null);
});

test('storage: blocked or missing localStorage fails quietly', () => {
  useStorage(throwing);
  assert.doesNotThrow(() => writeItem('a', 'x'));
  assert.doesNotThrow(() => removeItem('a'));
  assert.equal(readItem('a'), null);
  assert.equal(readJson('a'), null);
  delete globalThis.localStorage;
  assert.equal(readItem('a'), null);
  assert.doesNotThrow(() => writeJson('a', 1));
});
