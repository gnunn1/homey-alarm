'use strict';

const Homey = require('homey');
const { HomeyAPI } = require('homey-api');

const {
  buildAlarmPayload,
  serializeAlarm,
  sortAlarms,
} = require('./lib/alarm-utils');

/** Realtime event the settings page listens for to refresh its list. */
const CHANGE_EVENT = 'alarms_changed';

/** Homey Web API events that mean the alarm list changed. */
const ALARM_EVENTS = ['alarm.create', 'alarm.update', 'alarm.delete'];

module.exports = class AlarmsApp extends Homey.App {

  async onInit() {
    this.log('Alarms app starting');

    // A Web API session scoped to `homey.alarm` (see apiScopes in app.json).
    // This is what lets the app read and write Homey's built-in alarms.
    this.api = await HomeyAPI.createAppAPI({ homey: this.homey });

    await this._subscribeToAlarmEvents();

    this.log('Alarms app ready');
  }

  async onUninit() {
    if (this._unsubscribe) {
      this._unsubscribe();
      this._unsubscribe = null;
    }
  }

  /**
   * Mirror Homey's own alarm events onto the app's realtime channel, so an
   * open settings page updates when an alarm is changed elsewhere (for
   * example in the mobile app).
   */
  async _subscribeToAlarmEvents() {
    try {
      await this.api.alarms.connect();
    } catch (err) {
      // Without a realtime connection the settings page still works; it just
      // won't live-update on changes made outside this app.
      this.error('Could not subscribe to alarm events:', err.message);
      return;
    }

    const onChange = () => {
      this.homey.api.realtime(CHANGE_EVENT, { at: Date.now() });
    };

    for (const event of ALARM_EVENTS) {
      this.api.alarms.on(event, onChange);
    }

    this._unsubscribe = () => {
      for (const event of ALARM_EVENTS) {
        this.api.alarms.off(event, onChange);
      }
    };
  }

  /**
   * @returns {Promise<{timezone: string|null, alarms: object[]}>} All alarms,
   *   sorted by time, plus Homey's timezone.
   *
   * The timezone matters: an alarm's `time` is local to Homey, but its
   * `nextOccurance` is an absolute UTC timestamp. The settings page needs the
   * timezone to render the two consistently, otherwise a browser in another
   * timezone would show "07:00" next to "Next: tomorrow at 09:00".
   */
  async getAlarms() {
    const alarms = await this.api.alarms.getAlarms();

    // getAlarms() resolves to an object keyed by alarm id.
    const list = Array.isArray(alarms) ? alarms : Object.values(alarms ?? {});

    return {
      timezone: await this._getTimezone(),
      alarms: sortAlarms(list.map(serializeAlarm)),
    };
  }

  /**
   * @returns {Promise<string|null>} Homey's IANA timezone, e.g.
   *   "America/Toronto", or null when it cannot be determined.
   */
  async _getTimezone() {
    try {
      return await this.homey.clock.getTimezone();
    } catch (err) {
      this.error('Could not read Homey timezone:', err.message);
      return null;
    }
  }

  /**
   * @param {object} body Alarm fields from the settings page.
   * @returns {Promise<object>} The created alarm.
   */
  async createAlarm(body) {
    const payload = buildAlarmPayload(body);
    this.log('Creating alarm', JSON.stringify(payload));

    const created = await this.api.alarms.createAlarm({ alarm: payload });
    return serializeAlarm(created);
  }

  /**
   * @param {string} id The alarm id.
   * @param {object} body The fields to change.
   * @returns {Promise<object>} The updated alarm.
   */
  async updateAlarm(id, body) {
    if (typeof id !== 'string' || id.length === 0) {
      throw new Error('Invalid alarm id.');
    }

    const payload = buildAlarmPayload(body, { partial: true });
    if (Object.keys(payload).length === 0) {
      throw new Error('Nothing to update.');
    }

    this.log('Updating alarm', id, JSON.stringify(payload));

    const updated = await this.api.alarms.updateAlarm({ id, alarm: payload });
    return serializeAlarm(updated);
  }

  /**
   * @param {string} id The alarm id.
   */
  async deleteAlarm(id) {
    if (typeof id !== 'string' || id.length === 0) {
      throw new Error('Invalid alarm id.');
    }

    this.log('Deleting alarm', id);
    await this.api.alarms.deleteAlarm({ id });

    return { deleted: id };
  }

  /**
   * Raw, unprocessed alarm data. Used by the settings page's diagnostics view
   * to show exactly what Homey returns, which helps when reporting problems.
   */
  async getDiagnostics() {
    const alarms = await this.api.alarms.getAlarms();
    const list = Array.isArray(alarms) ? alarms : Object.values(alarms ?? {});

    return {
      homeyVersion: this.homey.version ?? null,
      platform: this.homey.platform ?? null,
      platformVersion: this.homey.platformVersion ?? null,
      count: list.length,
      alarms: JSON.parse(JSON.stringify(list)),
    };
  }

};
