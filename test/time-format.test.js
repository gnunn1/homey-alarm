'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  formatClockTime,
  isCanonical,
  parseTimeInput,
} = require('../settings/time-format.js');

test('parses times with a colon', () => {
  assert.equal(parseTimeInput('07:15'), '07:15');
  assert.equal(parseTimeInput('7:15'), '07:15');
  assert.equal(parseTimeInput('7:5'), '07:05');
  assert.equal(parseTimeInput('23:59'), '23:59');
  assert.equal(parseTimeInput('00:00'), '00:00');
});

test('parses alternative separators', () => {
  assert.equal(parseTimeInput('7.15'), '07:15');
  assert.equal(parseTimeInput('19h30'), '19:30');
  assert.equal(parseTimeInput('7 : 15'), '07:15');
});

test('parses compact digit runs', () => {
  assert.equal(parseTimeInput('715'), '07:15');
  assert.equal(parseTimeInput('0715'), '07:15');
  assert.equal(parseTimeInput('1915'), '19:15');
  assert.equal(parseTimeInput('2359'), '23:59');
  assert.equal(parseTimeInput('0000'), '00:00');
});

test('parses a bare hour', () => {
  assert.equal(parseTimeInput('7'), '07:00');
  assert.equal(parseTimeInput('19'), '19:00');
  assert.equal(parseTimeInput('0'), '00:00');
});

test('parses a meridiem in its various spellings', () => {
  assert.equal(parseTimeInput('7:15 pm'), '19:15');
  assert.equal(parseTimeInput('7:15PM'), '19:15');
  assert.equal(parseTimeInput('7:15 p.m.'), '19:15');
  assert.equal(parseTimeInput('7:15 am'), '07:15');
  assert.equal(parseTimeInput('7 pm'), '19:00');
  assert.equal(parseTimeInput('715 pm'), '19:15');
});

test('handles the 12 o\'clock meridiem edge cases', () => {
  assert.equal(parseTimeInput('12:00 am'), '00:00');
  assert.equal(parseTimeInput('12:30 am'), '00:30');
  assert.equal(parseTimeInput('12:00 pm'), '12:00');
  assert.equal(parseTimeInput('12:30 pm'), '12:30');
});

test('tolerates surrounding whitespace and casing', () => {
  assert.equal(parseTimeInput('  7:15 Pm  '), '19:15');
  assert.equal(parseTimeInput('\t0715\n'), '07:15');
});

test('rejects out-of-range values', () => {
  assert.equal(parseTimeInput('24:00'), null);
  assert.equal(parseTimeInput('25:00'), null);
  assert.equal(parseTimeInput('07:60'), null);
  assert.equal(parseTimeInput('7:99'), null);
  assert.equal(parseTimeInput('2460'), null);
});

test('rejects an out-of-range hour with a meridiem', () => {
  assert.equal(parseTimeInput('0:30 pm'), null);
  assert.equal(parseTimeInput('13:00 pm'), null);
  assert.equal(parseTimeInput('19:00 pm'), null);
});

test('rejects nonsense', () => {
  for (const input of [
    '',
    '   ',
    'abc',
    'noon',
    '::',
    '7:15:30',
    '12345',
    '-7:15',
    '7:1a',
    null,
    undefined,
    715,
    {},
  ]) {
    assert.equal(
      parseTimeInput(input),
      null,
      `expected ${JSON.stringify(input)} to be rejected`
    );
  }
});

test('every parse result is canonical', () => {
  const inputs = ['7', '7:5', '715', '0715', '7:15 pm', '12:00 am', '23:59'];

  for (const input of inputs) {
    const result = parseTimeInput(input);
    assert.ok(isCanonical(result), `${input} -> ${result} is not canonical`);
  }
});

test('parsing is idempotent through formatting', () => {
  // Whatever we display must parse back to the same canonical time, or the
  // editor would corrupt a time just by being opened and saved.
  for (let hour = 0; hour < 24; hour++) {
    for (const minute of [0, 5, 30, 59]) {
      const canonical =
        String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0');

      for (const locale of ['en-US', 'en-GB', 'nl-NL', 'de-DE']) {
        const shown = formatClockTime(canonical, locale);
        assert.equal(
          parseTimeInput(shown),
          canonical,
          `${locale}: ${canonical} displayed as "${shown}" parsed back wrong`
        );
      }
    }
  }
});

test('formatClockTime respects the locale', () => {
  assert.equal(formatClockTime('07:15', 'en-US'), '07:15 AM');
  assert.equal(formatClockTime('19:15', 'en-US'), '07:15 PM');
  assert.equal(formatClockTime('07:15', 'en-GB'), '07:15');
  assert.equal(formatClockTime('19:15', 'nl-NL'), '19:15');
  assert.equal(formatClockTime('00:05', 'de-DE'), '00:05');
});

test('formatClockTime passes through non-canonical input unchanged', () => {
  assert.equal(formatClockTime('nope'), 'nope');
  assert.equal(formatClockTime('7:15'), '7:15');
  assert.equal(formatClockTime(''), '');
});

test('isCanonical only accepts "HH:mm"', () => {
  assert.equal(isCanonical('07:15'), true);
  assert.equal(isCanonical('23:59'), true);
  assert.equal(isCanonical('7:15'), false);
  assert.equal(isCanonical('24:00'), false);
  assert.equal(isCanonical(null), false);
});
