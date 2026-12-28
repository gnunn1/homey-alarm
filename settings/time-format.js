/**
 * Parsing and formatting of alarm times.
 *
 * Homey stores an alarm's time as a 24-hour "HH:mm" string. On a PC the user
 * types the time rather than picking it, so input is parsed leniently and
 * normalised back to that canonical form before anything is sent to Homey.
 *
 * Loaded as a plain <script> in the settings page (exposing `AlarmTime`) and
 * as a CommonJS module in the unit tests.
 */
(function (root, factory) {
  'use strict';

  var api = factory();

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.AlarmTime = api;
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** Canonical form Homey expects. */
  var CANONICAL = /^([01]\d|2[0-3]):([0-5]\d)$/;

  function pad(value) {
    return (value < 10 ? '0' : '') + value;
  }

  /**
   * Parse a time the user typed.
   *
   * Accepts, case-insensitively and with or without a meridiem:
   *   "7:15", "07:15", "7.15", "7h15", "715", "0715", "7"
   *   "7:15 pm", "7:15PM", "7 p.m."
   *
   * @param {unknown} raw Whatever is in the text field.
   * @returns {string|null} "HH:mm", or null when it cannot be understood.
   */
  function parseTimeInput(raw) {
    if (typeof raw !== 'string') return null;

    var value = raw
      .trim()
      .toLowerCase()
      // Strip the dots in "a.m." and normalise odd whitespace.
      .replace(/\./g, function (match, offset, string) {
        // Keep a dot that is being used as the hour/minute separator.
        return /\d/.test(string.charAt(offset - 1)) &&
          /\d/.test(string.charAt(offset + 1))
          ? '.'
          : '';
      })
      .replace(/\s+/g, ' ');

    if (value === '') return null;

    // Pull off a trailing am/pm marker, if any.
    var meridiem = null;
    var marker = /\s*(am|pm)$/.exec(value);
    if (marker) {
      meridiem = marker[1];
      value = value.slice(0, marker.index).trim();
    }

    var hours;
    var minutes;

    var separated = /^(\d{1,2})\s*[:.h]\s*(\d{1,2})$/.exec(value);
    var compact = /^(\d{3,4})$/.exec(value);
    var hourOnly = /^(\d{1,2})$/.exec(value);

    if (separated) {
      hours = Number(separated[1]);
      minutes = Number(separated[2]);
    } else if (compact) {
      // "715" is 7:15; "0715" and "1915" split after two digits.
      var digits = compact[1];
      var split = digits.length - 2;
      hours = Number(digits.slice(0, split));
      minutes = Number(digits.slice(split));
    } else if (hourOnly) {
      hours = Number(hourOnly[1]);
      minutes = 0;
    } else {
      return null;
    }

    if (minutes > 59) return null;

    if (meridiem) {
      if (hours < 1 || hours > 12) return null;
      if (meridiem === 'am') {
        hours = hours === 12 ? 0 : hours;
      } else {
        hours = hours === 12 ? 12 : hours + 12;
      }
    } else if (hours > 23) {
      return null;
    }

    return pad(hours) + ':' + pad(minutes);
  }

  /**
   * Render a canonical "HH:mm" the way the given locale writes times, so the
   * text field and the alarm cards agree: "07:15 AM" for en-US, "07:15" for
   * most of Europe.
   *
   * A fixed dummy date carries the hour and minute, so no timezone
   * conversion can creep in.
   *
   * @param {string} hhmm Canonical time.
   * @param {string} [locale] Defaults to the environment's locale.
   * @returns {string} The formatted time, or the input unchanged if it is not
   *   canonical.
   */
  function formatClockTime(hhmm, locale) {
    var match = CANONICAL.exec(hhmm || '');
    if (!match) return hhmm || '';

    var date = new Date(2000, 0, 1, Number(match[1]), Number(match[2]), 0, 0);

    try {
      // '2-digit' keeps the leading zero in both 12- and 24-hour locales.
      return new Intl.DateTimeFormat(locale, {
        hour: '2-digit',
        minute: '2-digit',
      }).format(date);
    } catch (err) {
      return hhmm;
    }
  }

  /**
   * @param {unknown} value
   * @returns {boolean} True when `value` is already canonical "HH:mm".
   */
  function isCanonical(value) {
    return typeof value === 'string' && CANONICAL.test(value);
  }

  return {
    CANONICAL: CANONICAL,
    formatClockTime: formatClockTime,
    isCanonical: isCanonical,
    parseTimeInput: parseTimeInput,
  };
});
