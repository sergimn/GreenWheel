import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertFor, alertsState, DEFAULT_TITLE, pageTitle } from '../public/lib/alerts.js';
import { t } from '../public/lib/i18n.js';

test('alertFor: assigned once, on the first phase with a taxi', () => {
  assert.equal(alertFor('searching', 'locating'), 'assigned');
  assert.equal(alertFor('searching', 'approaching'), 'assigned'); // the trail came with the first read
  assert.equal(alertFor('locating', 'approaching'), null);
  assert.equal(alertFor('approaching', 'arriving'), null);
});

test('alertFor: at the door and no taxi', () => {
  assert.equal(alertFor('arriving', 'atDoor'), 'atDoor');
  assert.equal(alertFor('searching', 'noTaxi'), 'noTaxi');
});

test('alertFor: nothing on the first read, without a change, or for other phases', () => {
  assert.equal(alertFor(null, 'atDoor'), null);
  assert.equal(alertFor('atDoor', 'atDoor'), null);
  assert.equal(alertFor('atDoor', 'onBoard'), null);
  assert.equal(alertFor('onBoard', 'finished'), null);
  assert.equal(alertFor('approaching', 'cancelled'), null);
});

test('alertsState: on only when the passenger asked and the browser allows it', () => {
  assert.equal(alertsState({ supported: false, permission: null, wanted: true }), 'unsupported');
  assert.equal(alertsState({ supported: true, permission: 'denied', wanted: true }), 'blocked');
  assert.equal(alertsState({ supported: true, permission: 'granted', wanted: true }), 'on');
  assert.equal(alertsState({ supported: true, permission: 'granted', wanted: false }), 'off');
  assert.equal(alertsState({ supported: true, permission: 'default', wanted: true }), 'off');
});

test('pageTitle: names the phase, else the default title', () => {
  assert.equal(pageTitle('atDoor', t), 'A la porta · Green Wheel');
  assert.equal(pageTitle(null, t), DEFAULT_TITLE);
  assert.equal(pageTitle('unknown', t), DEFAULT_TITLE);
});
