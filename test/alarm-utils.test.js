'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  DAYS,
  buildAlarmPayload,
  normalizeRepetition,
  repeats,
  serializeAlarm,
  sortAlarms,
} = require('../lib/alarm-utils');

test('normalizeRepetition always returns all seven days', () => {
  const result = normalizeRepetition({ monday: true });

  assert.deepEqual(Object.keys(result), DAYS);
  assert.equal(result.monday, true);
  assert.equal(result.sunday, false);
});

test('normalizeRepetition coerces junk to false', () => {
  const result = normalizeRepetition({ monday: 'yes', tuesday: 1, friday: null });

  assert.equal(result.monday, false);
  assert.equal(result.tuesday, false);
  assert.equal(result.friday, false);
});

test('normalizeRepetition handles null and non-objects', () => {
  for (const input of [null, undefined, 'monday', 42]) {
    const result = normalizeRepetition(input);
    assert.deepEqual(Object.keys(result), DAYS);
    assert.equal(repeats(result), false);
  }
});

test('repeats detects a repeating alarm', () => {
  assert.equal(repeats(normalizeRepetition({ saturday: true })), true);
  assert.equal(repeats(normalizeRepetition({})), false);
});

test('serializeAlarm produces a plain, complete object', () => {
  const result = serializeAlarm({
    id: 'abc',
    name: 'Wake up',
    time: '07:30',
    enabled: true,
    repetition: { monday: true },
    nextOccurance: '2026-12-29T07:30:00.000Z',
  });

  assert.equal(result.id, 'abc');
  assert.equal(result.name, 'Wake up');
  assert.equal(result.time, '07:30');
  assert.equal(result.enabled, true);
  assert.equal(result.repeats, true);
  assert.equal(result.repetition.monday, true);
  assert.equal(result.repetition.sunday, false);
  assert.equal(result.nextOccurance, '2026-12-29T07:30:00.000Z');
});

test('serializeAlarm falls back for missing or invalid fields', () => {
  const result = serializeAlarm({ id: 'x', time: '7:5' });

  assert.equal(result.name, '');
  assert.equal(result.time, '00:00');
  assert.equal(result.enabled, true);
  assert.equal(result.nextOccurance, null);
});

test('serializeAlarm unwraps homey-api instances via toJSON', () => {
  const instance = {
    toJSON() {
      return { id: 'y', name: 'From toJSON', time: '23:59', enabled: false };
    },
  };

  const result = serializeAlarm(instance);

  assert.equal(result.name, 'From toJSON');
  assert.equal(result.time, '23:59');
  assert.equal(result.enabled, false);
});

test('serializeAlarm accepts the correctly spelled nextOccurrence', () => {
  const result = serializeAlarm({ id: 'z', nextOccurrence: '2026-01-01T00:00:00Z' });

  assert.equal(result.nextOccurance, '2026-01-01T00:00:00Z');
});

test('sortAlarms orders by time, then name', () => {
  const sorted = sortAlarms([
    { time: '09:00', name: 'B' },
    { time: '07:00', name: 'Z' },
    { time: '09:00', name: 'A' },
  ]);

  assert.deepEqual(
    sorted.map((a) => `${a.time} ${a.name}`),
    ['07:00 Z', '09:00 A', '09:00 B']
  );
});

test('buildAlarmPayload fills defaults on create', () => {
  const payload = buildAlarmPayload({ time: '06:15' });

  assert.equal(payload.time, '06:15');
  assert.equal(payload.name, '');
  assert.equal(payload.enabled, true);
  assert.deepEqual(Object.keys(payload.repetition), DAYS);
});

test('buildAlarmPayload strips read-only fields', () => {
  const payload = buildAlarmPayload({
    id: 'should-not-be-sent',
    time: '06:15',
    nextOccurance: '2026-01-01T00:00:00Z',
  });

  assert.deepEqual(Object.keys(payload).sort(), [
    'enabled',
    'name',
    'repetition',
    'time',
  ]);
});

test('buildAlarmPayload trims the name', () => {
  assert.equal(buildAlarmPayload({ time: '06:15', name: '  Gym  ' }).name, 'Gym');
});

test('buildAlarmPayload partial mode only includes supplied fields', () => {
  const payload = buildAlarmPayload({ enabled: false }, { partial: true });

  assert.deepEqual(payload, { enabled: false });
});

test('buildAlarmPayload requires a time when creating', () => {
  assert.throws(() => buildAlarmPayload({ name: 'No time' }), /time.*required/i);
});

test('buildAlarmPayload rejects invalid times', () => {
  for (const time of ['24:00', '7:30', '07:60', '0730', '', 'abc', null, 12]) {
    assert.throws(
      () => buildAlarmPayload({ time }),
      /Invalid time|required/i,
      `expected ${JSON.stringify(time)} to be rejected`
    );
  }
});

test('buildAlarmPayload accepts boundary times', () => {
  for (const time of ['00:00', '23:59', '09:05']) {
    assert.equal(buildAlarmPayload({ time }).time, time);
  }
});

test('buildAlarmPayload rejects a non-boolean enabled', () => {
  assert.throws(
    () => buildAlarmPayload({ time: '06:00', enabled: 'true' }),
    /Invalid enabled/
  );
});

test('buildAlarmPayload rejects an over-long name', () => {
  assert.throws(
    () => buildAlarmPayload({ time: '06:00', name: 'x'.repeat(101) }),
    /maximum/
  );
});

test('buildAlarmPayload rejects a non-object body', () => {
  assert.throws(() => buildAlarmPayload(null), /expected an object/);
  assert.throws(() => buildAlarmPayload('nope'), /expected an object/);
});
