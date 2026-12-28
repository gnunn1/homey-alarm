'use strict';

/**
 * Web API exposed by this app at /api/app/com.gnunn.alarms/.
 * The settings page calls these endpoints through `Homey.api(...)`.
 */
module.exports = {

  async getAlarms({ homey }) {
    return homey.app.getAlarms();
  },

  async createAlarm({ homey, body }) {
    return homey.app.createAlarm(body);
  },

  async updateAlarm({ homey, params, body }) {
    return homey.app.updateAlarm(params.id, body);
  },

  async deleteAlarm({ homey, params }) {
    return homey.app.deleteAlarm(params.id);
  },

  async getDiagnostics({ homey }) {
    return homey.app.getDiagnostics();
  },

};
