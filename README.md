# MMM-WMATA

**MMM-WMATA is a module for [MagicMirror²](https://github.com/MagicMirrorOrg/MagicMirror) that displays rail and bus arrival times from [WMATA](https://wmata.com).

## Description

This module allows you to display WMATA train and bus times with expected arrivals on your MagicMirror.

## Screenshot
![Example: WMATA Schedule](MMM-WMATA-screenshot.png)

## How it Works

After you installed MMM-WMATA you just configure it with the train and bus stations that you'd like to monitor.  You'll need to generate a developer key at [WMATA's website](https://developer.wmata.com/).

For more information see the [Configuration](#configuration) section.

## Installation

Just clone `MMM-WMATA` into the modules folder of your MagicMirror² installation:

```bash
cd ~/MagicMirror/modules
git clone https://github.com/btoconnor/MMM-WMATA
cd MMM-WMATA
npm install
```

## Update

Go to the `MMM-WMATA` folder inside MagicMirror² modules folder and pull the latest version from GitHub:

```bash
cd ~/MagicMirror/modules/MMM-WMATA
git pull
```

Restart MagicMirror² after updating.

## Configuration

In order to use this module, you need to provide your `apiKey` and at least one of `trainStations` or `busStops` to monitor.

These are the possible options:

<!-- prettier-ignore-start -->
| Option                          | Description    |
|---------------------------------|----------------|
| `apiKey`                        | <p>An API key generated from WMATA's developer portal.</p><p>**REQUIRED** **Type:** `string`<br>**Example:** `"eyhJbcG..."`<br>**Default value:** none</p>|
| `trainStations`                 | <p>A list of train station IDs to fetch times for.  See [here](https://gist.github.com/emma-k-alexandra/72d2a19e3ebd280e9640f4414f063d6b) for a list of codes.</p>|
| `trainUpdateInterval`           | <p>The time in seconds between rail time updates.</p><p>**Type:** `integer`<br>**Example:** `60` (The train times will be refreshed every 60 seconds (1 minute).)<br>**Default value:** `60` (1 minute)<br>**Unit:** `seconds`</p>|
| `showTrainIncidents`            | <p>Whether to fetch and show train incident information.</p><p>**Type:** `boolean`<br>**Default value**: `true`</p>|
| `trainIncidentUpdateInterval`   | <p>The time in seconds between train incident updates.</p><p>**Type:** `integer`<br>**Example:** `60` (The train incidents will be refreshed every 60 seconds (1 minute).)<br>**Default value:** `300` (5 minute)<br>**Unit:** `seconds`</p>|
| `trainFilterFn`                 | <p>A custom function to filter which trains are displayed.</p><p>**Type:** `function`<br>**Default value:** All trains are displayed.<br>**Note**: See below for information on providing a custom function.</p>|
| `busStops`                      | <p>A list of bus stop IDs to fetch times for. Use a GTFS `stop_id` or `stop_code` from WMATA's current bus GTFS feed. Existing WMATA API stop IDs are supported when they match a current GTFS `stop_code`.</p><p>**Type:** `array`<br>**Example:** `['1001195', '1001196']`<br>**Default value:** `[]`</p>|
| `busUpdateInterval`             | <p>The time in seconds between bus stop updates.</p><p>**Type:** `integer`<br>**Example:** `60` (The bus times will be refreshed every 60 seconds (1 minute).)<br>**Default value:** `60` (1 minute)<br>**Unit:** `seconds`</p>|
| `showEmptyBusStops`             | <p>Whether to show bus stops that don't have expected arrivals.</p><p>**Type:** `boolean`<br>**Example:** `true` (Bus stops will be shown even if there are no currently predicted buses.)<br>**Default value:** `true`</p>|
| `busStopFilterFn`               | <p>A custom function to filter which bus stops are fetched at a given time.</p><p>**Type:** `function`<br>See notes below.<br>**Default value:** All specified buses are fetched at the given interval.<br>**Note**: See below for information on providing a custom function.</p>|
| `busRouteIncidentFilterFn`      | <p>A custom function to filter displaying notifications for a given route.</p><p>**Type:** `function`<br>See notes below. <br>**Default value:** All bus incidents will be shown.</p>|
| `showBusIncidents`              | <p>Whether to fetch and show bus incident information.</p><p>**Type:** `boolean`<br>**Default value**: `true`</p>|
| `busIncidentUpdateInterval`     | <p>The time in seconds between bus incident updates.</p><p>**Type:** `integer`<br>**Example:** `60` (The bus incidents will be refreshed every 60 seconds (1 minute).)<br>**Default value:** `300` (5 minute)<br>**Unit:** `seconds`</p>|
| `hideEmptyTrains`               | <p>Whether to hide the trains section entirely when there are no active train predictions or incidents.</p><p>**Type:** `boolean`<br>**Default value:** `true`</p>|
| `hideEmptyBuses`                | <p>Whether to hide the buses section entirely when there are no active bus predictions or incidents.</p><p>**Type:** `boolean`<br>**Default value:** `true`</p>|
<!-- prettier-ignore-end -->

Here is an example of an entry in `config.js`:

```javascript
{
    module: "MMM-WMATA",
    header: "WMATA",
    position: "top_left",
    config: {
        apiKey: "eyhJbcG...",
        trainStations: ['C02'],
        busStops: ['1001195'],
    }
},
```

## Train Filter Function
You can provide a custom function to filter which trains are displayed. The function receives a train object and must return a boolean — `true` to display the train, `false` to hide it.

Train objects contain properties such as `Line`, `Destination`, `DestinationName`, `DestinationCode`, `Min`, `MinNumber` (numeric minutes until arrival), and `LocationName`.

### Example

To only show Silver line trains:

```js
trainFilterFn: (train) => train.Line === 'SV',
```

To hide trains arriving in more than 15 minutes:

```js
trainFilterFn: (train) => train.MinNumber <= 15,
```

To hide trains arriving in less than 5 minutes:

```js
trainFilterFn: (train) => train.MinNumber >= 5,
```

## Bus Stop Filter Functions
Bus predictions are read from WMATA's GTFS-realtime Trip Updates feed, so one feed request provides arrivals for all configured stops. Bus stops often have separate IDs for each direction, and many only operate for a few hours a day.

You can provide a function in your configuration file to limit which configured stops are included in the module's results outside of their expected operating hours. Stops with active predictions continue to be included. The default function includes all configured stops at each `busUpdateInterval`.

### Example

Let's say a fictional bus line, the "SCHOOL" line, only operates Monday - Friday from 7am to 9am at a given stop "CORNER".  Refreshing the stop "CORNER" would be useless outside of those hours.

The filter function is provided the current time, and the stationCode, and must return a boolean determining whether we should fetch bus arrivals for this station.

A potential filter function would be the following:

```js
function(now_datetime, stationCode) {
  const day = now_datetime.getDay();
  const hours = now_datetime.getHours();

  const isWeekend = day == 0 || day == 6;
  const isWeekday = !isWeekend;

  if (stationCode == 'CORNER') {
      // CORNER is only used M-F in the morning
      return (isWeekday && (hours > 6) && (hours < 10));
  } else {
      // It is recommended to return true by default if a bus stop isn't
      // explicitly handled.
      return true;
  }
}
```

## Bus Route Incident Filter Functions
Similarly to bus stop filter functions, we can filter incidents for a given route to the ones we're interested in.

### Example:
```javascript
busRouteIncidentFilterFn: (_incidentType, route) => route == 'D33',
````

This function would limit displaying incidents unless the incident affected the "D33" line.


## Special Thanks

I originally attempted to use [MMM-DCMetroTimes](https://github.com/kyle-kelly/MMM-DCMetroTimes), but had some issues with bus times on lines that didn't run throughout the day.  While I ultimately rewrote this plugin from scratch, I referenced the code of this repository during development.
