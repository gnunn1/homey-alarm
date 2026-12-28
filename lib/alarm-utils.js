'use strict';

/**
 * Shared helpers for normalising and validating Homey alarm objects.
 *
 * The Homey Web API (`/api/manager/alarms/alarm`) stores an alarm as:
 *   id          string   (read-only, assigned by Homey)
 *   name        string
 *   time        string   "HH:mm" in 24h notation
 *   enabled     boolean
 *   repetition  object   { monday: bool, ..., sunday: bool }
 *
 * Alarms returned by Homey may carry extra read-only fields (such as the next
 * occurrence). Those are passed through untouched so the UI can display them,
 * but they are never sent back on create/update.
 */

/** Days of the week, in the order Homey's mobile app shows them. */
const DAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
];

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

const MAX_NAME_LENGTH = 100;

/**
 * Build a complete repetition object, defaulting every missing day to false.
 *
 * @param {unknown} repetition Partial repetition object, or anything else.
 * @returns {Record<string, boolean>} A repetition object with all seven days.
 */
function normalizeRepetition(repetition) {
  const source =
    repetition !== null && typeof repetition === 'object' ? repetition : {};

  return DAYS.reduce((result, day) => {
    result[day] = source[day] === true;
    return result;
  }, {});
}

/**
 * @param {Record<string, boolean>} repetition
 * @returns {boolean} True when the alarm repeats on at least one weekday.
 */
function repeats(repetition) {
  return DAYS.some((day) => repetition[day] === true);
}

/**
 * Convert an alarm from the Homey Web API into a plain, predictable object
 * that is safe to send to the settings page.
 *
 * @param {object} alarm An Alarm instance from homey-api.
 * @returns {object} A plain serialisable alarm.
 */
function serializeAlarm(alarm) {
  // homey-api returns class instances; unwrap to a plain object so that
  // getters and non-enumerable fields are resolved consistently.
  let raw = alarm;
  if (alarm && typeof alarm.toJSON === 'function') {
    raw = alarm.toJSON();
  }
  if (raw === null || typeof raw !== 'object') {
    raw = {};
  }

  const repetition = normalizeRepetition(raw.repetition);

  return {
    id: typeof raw.id === 'string' ? raw.id : String(raw.id ?? ''),
    name: typeof raw.name === 'string' ? raw.name : '',
    time: TIME_PATTERN.test(raw.time) ? raw.time : '00:00',
    enabled: raw.enabled !== false,
    repetition,
    repeats: repeats(repetition),
    // Homey spells this field "nextOccurance" in its API; accept the correctly
    // spelled variant too in case that is ever fixed.
    nextOccurance: raw.nextOccurance ?? raw.nextOccurrence ?? null,
  };
}

/**
 * Sort alarms the way the Homey mobile app does: by time of day, then name.
 *
 * @param {object[]} alarms
 * @returns {object[]} The same array, sorted in place.
 */
function sortAlarms(alarms) {
  return alarms.sort((a, b) => {
    if (a.time !== b.time) return a.time < b.time ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

/**
 * Validate and clean up an alarm payload coming from the settings page.
 *
 * Only the fields Homey accepts on create/update are returned, so read-only
 * fields such as `id` and `nextOccurance` can never be sent back by accident.
 *
 * @param {unknown} body The request body.
 * @param {object} [opts]
 * @param {boolean} [opts.partial] When true, omitted fields are left out
 *   instead of being filled with defaults (used for updates).
 * @returns {object} The payload to send to the Homey Web API.
 * @throws {Error} When a supplied field is invalid.
 */
function buildAlarmPayload(body, { partial = false } = {}) {
  if (body === null || typeof body !== 'object') {
    throw new Error('Invalid alarm: expected an object.');
  }

  const payload = {};

  if (body.time !== undefined) {
    if (typeof body.time !== 'string' || !TIME_PATTERN.test(body.time)) {
      throw new Error('Invalid time: expected "HH:mm" in 24-hour notation.');
    }
    payload.time = body.time;
  } else if (!partial) {
    throw new Error('Invalid alarm: "time" is required.');
  }

  if (body.name !== undefined) {
    if (typeof body.name !== 'string') {
      throw new Error('Invalid name: expected a string.');
    }
    const name = body.name.trim();
    if (name.length > MAX_NAME_LENGTH) {
      throw new Error(`Invalid name: maximum ${MAX_NAME_LENGTH} characters.`);
    }
    payload.name = name;
  } else if (!partial) {
    payload.name = '';
  }

  if (body.enabled !== undefined) {
    if (typeof body.enabled !== 'boolean') {
      throw new Error('Invalid enabled: expected a boolean.');
    }
    payload.enabled = body.enabled;
  } else if (!partial) {
    payload.enabled = true;
  }

  if (body.repetition !== undefined) {
    if (body.repetition !== null && typeof body.repetition !== 'object') {
      throw new Error('Invalid repetition: expected an object.');
    }
    payload.repetition = normalizeRepetition(body.repetition);
  } else if (!partial) {
    payload.repetition = normalizeRepetition(null);
  }

  return payload;
}

module.exports = {
  DAYS,
  MAX_NAME_LENGTH,
  TIME_PATTERN,
  buildAlarmPayload,
  normalizeRepetition,
  repeats,
  serializeAlarm,
  sortAlarms,
};
