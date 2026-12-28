/* global Homey, AlarmTime */
'use strict';

/**
 * Alarms settings view.
 *
 * Talks to this app's own Web API (see /api.js), which in turn manages
 * Homey's built-in alarms through the Homey Web API.
 */

(function () {
  /** Days in the order Homey's mobile app shows them (Monday first). */
  var DAYS = [
    'monday',
    'tuesday',
    'wednesday',
    'thursday',
    'friday',
    'saturday',
    'sunday',
  ];

  var WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
  var WEEKEND = ['saturday', 'sunday'];

  /** Homey instance, set in onHomeyReady. */
  var homey = null;

  /** @type {object[]} The alarms currently shown. */
  var alarms = [];

  /** Homey's IANA timezone, used to render next-occurrence times. */
  var timezone = null;

  /** The alarm being edited, or null when creating a new one. */
  var editing = null;

  /** Working copy of the repetition while the editor is open. */
  var draftRepetition = emptyRepetition();

  /** The element that had focus before the editor opened. */
  var lastFocused = null;

  var el = {};

  // ------------------------------------------------------------- helpers

  function emptyRepetition() {
    return DAYS.reduce(function (acc, day) {
      acc[day] = false;
      return acc;
    }, {});
  }

  function copyRepetition(source) {
    var result = emptyRepetition();
    if (source && typeof source === 'object') {
      DAYS.forEach(function (day) {
        result[day] = source[day] === true;
      });
    }
    return result;
  }

  /** Translate a key, falling back to the key itself. */
  function t(key, tokens) {
    try {
      var value = homey.__(key, tokens);
      return typeof value === 'string' && value.length > 0 ? value : key;
    } catch (err) {
      return key;
    }
  }

  /** Promise wrapper around Homey's callback-style api(). */
  function api(method, path, body) {
    return new Promise(function (resolve, reject) {
      homey.api(method, path, body || null, function (err, result) {
        if (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
          return;
        }
        resolve(result);
      });
    });
  }

  function errorMessage(err) {
    if (!err) return t('settings.errors.unknown');
    if (typeof err === 'string') return err;
    return err.message || t('settings.errors.unknown');
  }

  function show(element, visible) {
    if (!element) return;
    element.classList.toggle('hidden', !visible);
  }

  // ------------------------------------------------- date & label helpers

  /**
   * Localised weekday names. 2024-01-01 was a Monday, so adding the day index
   * to it yields the right weekday for each entry in DAYS.
   */
  function weekdayNames(style) {
    var formatter;
    try {
      formatter = new Intl.DateTimeFormat(undefined, { weekday: style });
    } catch (err) {
      return DAYS.map(function (day) {
        return style === 'narrow'
          ? day.charAt(0).toUpperCase()
          : day.charAt(0).toUpperCase() + day.slice(1, 3);
      });
    }

    return DAYS.map(function (day, index) {
      return formatter.format(new Date(2024, 0, 1 + index));
    });
  }

  var SHORT_DAYS = weekdayNames('short');
  var NARROW_DAYS = weekdayNames('narrow');

  /** Human-readable summary of a repetition, matching the mobile app. */
  function repeatSummary(repetition) {
    var active = DAYS.filter(function (day) {
      return repetition[day];
    });

    if (active.length === 0) return t('repeat.once');
    if (active.length === 7) return t('repeat.everyDay');

    var isWeekdays =
      active.length === 5 &&
      WEEKDAYS.every(function (day) {
        return repetition[day];
      });
    if (isWeekdays) return t('repeat.weekdays');

    var isWeekend =
      active.length === 2 &&
      WEEKEND.every(function (day) {
        return repetition[day];
      });
    if (isWeekend) return t('repeat.weekend');

    return active
      .map(function (day) {
        return SHORT_DAYS[DAYS.indexOf(day)];
      })
      .join(', ');
  }

  /** Render a canonical "HH:mm" in this browser's locale. See time-format.js. */
  function formatClockTime(hhmm) {
    return AlarmTime.formatClockTime(hhmm);
  }

  /** An example time in this locale, used in the placeholder and hint. */
  var TIME_EXAMPLE = formatClockTime('07:15');

  /**
   * Format a date in Homey's timezone, falling back to the browser's when
   * Homey's timezone is unknown or not supported by this browser.
   */
  function formatInHomeyZone(date, options) {
    var opts = {};
    Object.keys(options).forEach(function (key) {
      opts[key] = options[key];
    });

    if (timezone) {
      opts.timeZone = timezone;
      try {
        return new Intl.DateTimeFormat(undefined, opts).format(date);
      } catch (err) {
        delete opts.timeZone;
      }
    }

    return new Intl.DateTimeFormat(undefined, opts).format(date);
  }

  /** Calendar date in Homey's timezone, as "YYYY-MM-DD". */
  function zonedDateKey(date) {
    // en-CA formats as YYYY-MM-DD, which sorts and parses predictably.
    var opts = {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    };

    if (timezone) {
      opts.timeZone = timezone;
      try {
        return new Intl.DateTimeFormat('en-CA', opts).format(date);
      } catch (err) {
        delete opts.timeZone;
      }
    }

    return new Intl.DateTimeFormat('en-CA', opts).format(date);
  }

  /** Whole days from today to `date`, counted in Homey's timezone. */
  function daysFromToday(date) {
    var today = Date.parse(zonedDateKey(new Date()) + 'T00:00:00Z');
    var target = Date.parse(zonedDateKey(date) + 'T00:00:00Z');

    if (isNaN(today) || isNaN(target)) return null;
    return Math.round((target - today) / 86400000);
  }

  /**
   * "Tomorrow at 07:00" style description of the next occurrence.
   *
   * The clock time comes from the alarm's own `time` field rather than from
   * formatting `nextOccurance`. Homey stores `time` as local wall-clock time
   * and `nextOccurance` as an absolute UTC instant, so rendering the latter
   * depends on the browser's timezone database agreeing with Homey's about
   * the current UTC offset. They do not always agree — America/Vancouver in
   * 2026 is UTC-7 under current tzdata but UTC-8 under older copies — and a
   * mismatch would print a time an hour off from the one on the same card.
   * Using `time` keeps the card self-consistent no matter what.
   */
  function nextOccurrenceLabel(alarm) {
    if (!alarm || !alarm.nextOccurance) return '';

    var date = new Date(alarm.nextOccurance);
    if (isNaN(date.getTime())) return '';

    var time = formatClockTime(alarm.time);
    var diff = daysFromToday(date);
    var when;

    if (diff === 0) {
      when = t('settings.today');
    } else if (diff === 1) {
      when = t('settings.tomorrow');
    } else if (diff !== null && diff > 1 && diff < 7) {
      when = formatInHomeyZone(date, { weekday: 'long' });
    } else {
      when = formatInHomeyZone(date, { day: 'numeric', month: 'long' });
    }

    return t('settings.nextOccurrence', { when: when, time: time });
  }

  // ----------------------------------------------------------- rendering

  function renderList() {
    el.list.textContent = '';

    alarms.forEach(function (alarm) {
      el.list.appendChild(renderCard(alarm));
    });

    show(el.empty, alarms.length === 0);
    show(el.list, alarms.length > 0);
  }

  function renderCard(alarm) {
    var item = document.createElement('li');
    item.className = 'alarm-card' + (alarm.enabled ? '' : ' alarm-card--off');

    // Clicking the body of the card opens the editor.
    var main = document.createElement('button');
    main.type = 'button';
    // `hy-nostyle` opts out of the style library's legacy <button> styling.
    main.className = 'alarm-card__main hy-nostyle';
    main.setAttribute(
      'aria-label',
      t('settings.editAlarmAria', {
        time: formatClockTime(alarm.time),
        name: alarm.name || t('settings.untitled'),
      })
    );
    main.addEventListener('click', function () {
      openEditor(alarm);
    });

    var time = document.createElement('span');
    time.className = 'alarm-card__time';
    time.textContent = formatClockTime(alarm.time);
    main.appendChild(time);

    var name = document.createElement('span');
    name.className = 'alarm-card__name';
    name.textContent = alarm.name || t('settings.untitled');
    main.appendChild(name);

    var repeat = document.createElement('span');
    repeat.className = 'alarm-card__repeat';
    repeat.textContent = repeatSummary(alarm.repetition);
    main.appendChild(repeat);

    var nextLabel = alarm.enabled ? nextOccurrenceLabel(alarm) : '';
    if (nextLabel) {
      var next = document.createElement('span');
      next.className = 'alarm-card__next';
      next.textContent = nextLabel;
      main.appendChild(next);
    }

    item.appendChild(main);
    item.appendChild(renderSwitch(alarm));

    return item;
  }

  function renderSwitch(alarm) {
    var wrapper = document.createElement('label');
    wrapper.className = 'switch hy-nostyle';

    var input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'switch__input hy-nostyle';
    input.checked = alarm.enabled;
    input.setAttribute(
      'aria-label',
      t('settings.toggleAria', {
        name: alarm.name || formatClockTime(alarm.time),
      })
    );

    input.addEventListener('change', function () {
      var enabled = input.checked;
      input.disabled = true;

      api('PUT', '/alarms/' + encodeURIComponent(alarm.id), { enabled: enabled })
        .then(function (updated) {
          replaceAlarm(updated);
          renderList();
        })
        .catch(function (err) {
          // Put the switch back the way it was and tell the user why.
          input.checked = !enabled;
          input.disabled = false;
          homey.alert(errorMessage(err));
        });
    });

    var slider = document.createElement('span');
    slider.className = 'switch__slider';

    wrapper.appendChild(input);
    wrapper.appendChild(slider);
    return wrapper;
  }

  function replaceAlarm(updated) {
    if (!updated || !updated.id) return;

    var index = alarms.findIndex(function (alarm) {
      return alarm.id === updated.id;
    });

    if (index === -1) {
      alarms.push(updated);
    } else {
      alarms[index] = updated;
    }

    sortAlarms();
  }

  function sortAlarms() {
    alarms.sort(function (a, b) {
      if (a.time !== b.time) return a.time < b.time ? -1 : 1;
      return (a.name || '').localeCompare(b.name || '');
    });
  }

  // -------------------------------------------------------------- editor

  function buildDayChips() {
    el.dayChips.textContent = '';

    DAYS.forEach(function (day, index) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'day-chip hy-nostyle';
      chip.textContent = NARROW_DAYS[index];
      chip.title = SHORT_DAYS[index];
      chip.setAttribute('aria-label', SHORT_DAYS[index]);
      chip.setAttribute('aria-pressed', 'false');
      chip.dataset.day = day;

      chip.addEventListener('click', function () {
        draftRepetition[day] = !draftRepetition[day];
        syncRepetitionUI();
      });

      el.dayChips.appendChild(chip);
    });
  }

  function buildPresets() {
    el.presets.textContent = '';

    var presets = [
      { key: 'repeat.once', days: [] },
      { key: 'repeat.everyDay', days: DAYS },
      { key: 'repeat.weekdays', days: WEEKDAYS },
      { key: 'repeat.weekend', days: WEEKEND },
    ];

    presets.forEach(function (preset) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'preset hy-nostyle';
      button.textContent = t(preset.key);

      button.addEventListener('click', function () {
        draftRepetition = emptyRepetition();
        preset.days.forEach(function (day) {
          draftRepetition[day] = true;
        });
        syncRepetitionUI();
      });

      el.presets.appendChild(button);
    });
  }

  function syncRepetitionUI() {
    Array.prototype.forEach.call(
      el.dayChips.querySelectorAll('.day-chip'),
      function (chip) {
        chip.setAttribute(
          'aria-pressed',
          draftRepetition[chip.dataset.day] ? 'true' : 'false'
        );
      }
    );

    el.repeatSummary.textContent = repeatSummary(draftRepetition);
  }

  function openEditor(alarm) {
    editing = alarm || null;
    lastFocused = document.activeElement;

    el.editorTitle.textContent = alarm
      ? t('settings.editAlarm')
      : t('settings.newAlarm');
    // Show the time the same way the cards do; the parser accepts it back.
    el.time.value = formatClockTime(alarm ? alarm.time : '07:00');
    el.time.setAttribute('aria-invalid', 'false');
    el.name.value = alarm ? alarm.name : '';
    draftRepetition = copyRepetition(alarm ? alarm.repetition : null);

    show(el.editorError, false);
    show(el.delete, Boolean(alarm));
    syncRepetitionUI();
    setEditorBusy(false);

    show(el.backdrop, true);
    el.time.focus();
  }

  function closeEditor() {
    show(el.backdrop, false);
    editing = null;

    if (lastFocused && typeof lastFocused.focus === 'function') {
      lastFocused.focus();
    }
    lastFocused = null;
  }

  function setEditorBusy(busy) {
    [el.save, el.delete, el.cancel].forEach(function (button) {
      button.disabled = busy;
      // The Homey style library styles disabled buttons via `.is-disabled`,
      // not the `disabled` attribute.
      button.classList.toggle('is-disabled', busy);
    });

    el.save.textContent = busy ? t('settings.saving') : t('settings.save');
  }

  function showEditorError(message) {
    el.editorError.textContent = message;
    show(el.editorError, true);
  }

  function saveAlarm() {
    // Accept whatever the user typed ("7:15", "0715", "7:15 pm", …) and
    // normalise it to the "HH:mm" Homey stores.
    var time = AlarmTime.parseTimeInput(el.time.value);

    if (time === null) {
      el.time.setAttribute('aria-invalid', 'true');
      showEditorError(
        t('settings.errors.invalidTime', { example: TIME_EXAMPLE })
      );
      el.time.focus();
      el.time.select();
      return;
    }

    el.time.setAttribute('aria-invalid', 'false');

    var payload = {
      time: time,
      name: el.name.value.trim(),
      repetition: draftRepetition,
    };

    show(el.editorError, false);
    setEditorBusy(true);

    var request = editing
      ? api('PUT', '/alarms/' + encodeURIComponent(editing.id), payload)
      : api('POST', '/alarms', payload);

    request
      .then(function (saved) {
        replaceAlarm(saved);
        renderList();
        closeEditor();
      })
      .catch(function (err) {
        setEditorBusy(false);
        showEditorError(errorMessage(err));
      });
  }

  function deleteAlarm() {
    if (!editing) return;

    var target = editing;
    var label = target.name || formatClockTime(target.time);

    homey.confirm(
      t('settings.confirmDelete', { name: label }),
      'warning',
      function (err, confirmed) {
        if (err) {
          homey.alert(errorMessage(err));
          return;
        }
        if (!confirmed) return;

        setEditorBusy(true);

        api('DELETE', '/alarms/' + encodeURIComponent(target.id))
          .then(function () {
            alarms = alarms.filter(function (alarm) {
              return alarm.id !== target.id;
            });
            renderList();
            closeEditor();
          })
          .catch(function (error) {
            setEditorBusy(false);
            showEditorError(errorMessage(error));
          });
      }
    );
  }

  // ---------------------------------------------------------- data loading

  function loadAlarms() {
    return api('GET', '/alarms')
      .then(function (result) {
        var payload = result || {};
        timezone = payload.timezone || null;
        alarms = Array.isArray(payload.alarms) ? payload.alarms : [];
        sortAlarms();
        show(el.loading, false);
        show(el.error, false);
        renderList();
      })
      .catch(function (err) {
        show(el.loading, false);
        show(el.list, false);
        show(el.empty, false);
        el.error.textContent = t('settings.errors.loadFailed', {
          error: errorMessage(err),
        });
        show(el.error, true);
      });
  }

  function loadDiagnostics() {
    el.diagnosticsOutput.textContent = t('settings.loading');

    api('GET', '/diagnostics')
      .then(function (result) {
        el.diagnosticsOutput.textContent = JSON.stringify(result, null, 2);
      })
      .catch(function (err) {
        el.diagnosticsOutput.textContent = errorMessage(err);
      });
  }

  // ------------------------------------------------------------ bootstrap

  function cacheElements() {
    el = {
      list: document.getElementById('alarm-list'),
      empty: document.getElementById('empty-state'),
      error: document.getElementById('error-state'),
      loading: document.getElementById('loading-state'),
      add: document.getElementById('add-alarm'),
      backdrop: document.getElementById('editor-backdrop'),
      editorTitle: document.getElementById('editor-title'),
      editorError: document.getElementById('editor-error'),
      time: document.getElementById('alarm-time'),
      hint: document.getElementById('time-hint'),
      name: document.getElementById('alarm-name'),
      dayChips: document.getElementById('day-chips'),
      presets: document.getElementById('presets'),
      repeatSummary: document.getElementById('repeat-summary'),
      save: document.getElementById('save-alarm'),
      delete: document.getElementById('delete-alarm'),
      cancel: document.getElementById('cancel-editor'),
      diagnostics: document.querySelector('.diagnostics'),
      diagnosticsOutput: document.getElementById('diagnostics-output'),
    };
  }

  function bindEvents() {
    el.add.addEventListener('click', function () {
      openEditor(null);
    });

    el.time.placeholder = TIME_EXAMPLE;
    el.hint.textContent = t('settings.timeHint', { example: TIME_EXAMPLE });

    // Tidy what the user typed into the canonical display once they move on,
    // so they can see exactly what will be saved.
    el.time.addEventListener('blur', function () {
      var parsed = AlarmTime.parseTimeInput(el.time.value);
      if (parsed !== null) {
        el.time.value = formatClockTime(parsed);
        el.time.setAttribute('aria-invalid', 'false');
        show(el.editorError, false);
      }
    });

    el.time.addEventListener('input', function () {
      if (el.time.getAttribute('aria-invalid') === 'true') {
        el.time.setAttribute('aria-invalid', 'false');
        show(el.editorError, false);
      }
    });

    el.save.addEventListener('click', saveAlarm);
    el.delete.addEventListener('click', deleteAlarm);
    el.cancel.addEventListener('click', closeEditor);

    // Clicking the dimmed area outside the dialog closes it.
    el.backdrop.addEventListener('click', function (event) {
      if (event.target === el.backdrop && !el.cancel.disabled) closeEditor();
    });

    document.addEventListener('keydown', function (event) {
      if (el.backdrop.classList.contains('hidden')) return;

      if (event.key === 'Escape' && !el.cancel.disabled) {
        event.preventDefault();
        closeEditor();
      } else if (event.key === 'Enter' && event.target !== el.cancel) {
        // Enter saves from the time and name fields, like a normal form.
        if (event.target === el.time || event.target === el.name) {
          event.preventDefault();
          saveAlarm();
        }
      }
    });

    el.diagnostics.addEventListener('toggle', function () {
      if (el.diagnostics.open) loadDiagnostics();
    });

    // Refresh when an alarm changes elsewhere, e.g. in the mobile app.
    homey.on('alarms_changed', function () {
      loadAlarms();
    });
  }

  /** Called by /homey.js once the settings view is ready. */
  window.onHomeyReady = function onHomeyReady(HomeyInstance) {
    homey = HomeyInstance;

    cacheElements();
    buildDayChips();
    buildPresets();
    bindEvents();

    // Load before calling ready() so the list does not flicker in.
    loadAlarms().then(function () {
      homey.ready();
    });
  };
})();
