# Homey Alarms

Manage Homey's built-in alarms from the Homey Web App.

Homey has alarms built in, but the official interface for them only exists in
the mobile app. This app adds the same alarm manager to the Homey Web App, so
you can set your alarms from a desktop browser. They are the same alarms, so
everything stays in sync with your phone.

![The alarm list and the alarm editor](docs/screenshot.png)

## Features

- See every alarm at a glance, sorted by time, with the day it next goes off.
- Create, rename and delete alarms.
- Set the time by typing it, and pick the days an alarm repeats.
- Quick presets for Once, Every day, Weekdays and Weekend.
- Turn an alarm on or off with a single click.
- The list updates by itself when an alarm changes somewhere else, such as in
  the mobile app.

Times are shown using your browser's locale, so you get a 12-hour clock with
AM/PM or a 24-hour clock depending on your region.

## Requirements

- A **Homey Pro**. This app uses the `homey:manager:api` permission, which
  [Homey Cloud does not allow](https://apps.developer.homey.app/guides/homey-cloud).
- **Node.js 22 or newer**, which the Homey CLI requires.

## Installing

The app is not in the Homey App Store, so install it from source with the
Homey CLI.

```bash
# 1. Install the Homey CLI
npm install -g homey

# 2. Log in to your Athom account (opens a browser)
homey login

# 3. Choose which Homey to install onto
homey select

# 4. From this directory, install the dependencies and the app
npm install
homey app install
```

Homey will ask you to approve the app's access to the Homey Web API, because
managing alarms goes through it.

Then open the **Homey Web App** → **Settings** → **Apps** → **Alarms**.

Apps installed this way are marked with a **Development** tag in Homey. That
tag is inherent to installing outside the App Store; removing it means
publishing the app through [Athom's App Store pipeline](https://apps.developer.homey.app/app-store/publishing)
(Draft → Test → Certification → Live).

## Developing

```bash
npm test                              # run the unit tests
homey app validate --level publish    # check the manifest and assets
homey app run                         # run in development mode, with logs
```

`homey app run` runs the app in a Docker container on your own machine, which
has to reach back to the CLI on port 30000. If that connection is refused —
likely if your machine and your Homey are on different subnets — run it on the
Homey itself instead:

```bash
homey app run --remote
```

### Inspecting the alarms API directly

Useful when something looks wrong, and how the alarm schema in this app was
confirmed:

```bash
homey api raw --path /api/manager/alarms/alarm          # Homey's own alarms
homey api raw --path /api/app/com.gnunn.alarms/alarms   # through this app
```

The settings page also has a **Diagnostics** section at the bottom that shows
the raw alarm data Homey returns.

## How it works

Homey's alarms live in the Homey Web API at `/api/manager/alarms/alarm`, which
the Apps SDK does not expose directly. The app opens a Web API session with
`HomeyAPI.createAppAPI()` and re-exposes a small REST API of its own, which the
settings page calls through `Homey.api()`.

```
settings/  ──Homey.api()──▶  api.js  ──▶  app.js  ──homey-api──▶  Homey Web API
(browser)                                                         /manager/alarms
```

An alarm is stored by Homey as a name, a time in 24-hour `HH:mm`, an enabled
flag, and a repetition object with a boolean for each of the seven days. Those
four fields are the entire writable feature set, which is why this app offers
exactly what the mobile app does and nothing more.

| Path | Role |
| --- | --- |
| [`app.js`](app.js) | Web API session, alarm CRUD, forwards Homey's alarm events to the settings page |
| [`lib/alarm-utils.js`](lib/alarm-utils.js) | Normalising and validation; strips read-only fields before anything is sent back |
| [`api.js`](api.js) | The app's own REST endpoints |
| [`settings/`](settings/) | The user interface |
| [`settings/time-format.js`](settings/time-format.js) | Parsing typed times and formatting them per locale |
| [`test/`](test/) | Unit tests for the two modules above |

## Permissions

The app declares `homey:manager:api` narrowed to a single API scope,
`homey.alarm` ("View and manage alarms"). It does not read or control your
devices, Flows or anything else.

Note that Homey Pro firmware 13.7.0 does not enforce `apiScopes` yet and
reports them as `null` for an installed app, so Homey currently grants the app
broader Web API access than it declares or uses. The declaration takes effect
once the firmware enforces it.

## Licence

MIT
