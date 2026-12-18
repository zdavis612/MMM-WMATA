const assert = require("node:assert/strict");
const test = require("node:test");

const {
    buildPredictions,
    decodeRealtimeFeed,
    formatPredictions,
} = require("../bus-predictions");
const transitRealtime = require("gtfs-realtime-bindings").transit_realtime;

const staticData = {
    stops: new Map([
        ["gtfs-stop", { name: "Current GTFS Stop", code: "legacy-stop" }],
    ]),
    stopIdsByCode: new Map([["legacy-stop", ["gtfs-stop"]]]),
    trips: new Map([
        ["trip-1", { routeID: "route-1", headsign: "Downtown" }],
    ]),
    routes: new Map([["route-1", "A1"]]),
};

test("builds ordered bus predictions from GTFS Trip Updates", () => {
    const now = 1_700_000_000;
    const feed = {
        entity: [{
            id: "entity-1",
            tripUpdate: {
                trip: { tripId: "trip-1", routeId: "fallback-route" },
                stopTimeUpdate: [
                    { stopId: "gtfs-stop", arrival: { time: now + 300 } },
                    { stopId: "gtfs-stop", arrival: { time: now + 60 } },
                    { stopId: "past-stop", arrival: { time: now - 60 } },
                    { stopId: "skipped-stop", scheduleRelationship: 1, arrival: { time: now + 60 } },
                ],
            },
        }],
    };

    const predictions = buildPredictions(feed, staticData, now);

    assert.deepEqual(
        predictions.get("gtfs-stop").map(({ RouteID, DirectionText, Minutes }) => ({
            RouteID,
            DirectionText,
            Minutes,
        })),
        [
            { RouteID: "A1", DirectionText: "Downtown", Minutes: 1 },
            { RouteID: "A1", DirectionText: "Downtown", Minutes: 5 },
        ]
    );
    assert.equal(predictions.has("past-stop"), false);
    assert.equal(predictions.has("skipped-stop"), false);
});

test("formats predictions for GTFS stop IDs and legacy stop codes", () => {
    const predictions = new Map([
        ["gtfs-stop", [{ RouteID: "A1", ArrivalEpoch: 1_700_000_060 }]],
    ]);
    const warnings = [];

    const formatted = formatPredictions(
        ["gtfs-stop", "legacy-stop", "unknown-stop"],
        staticData,
        predictions,
        (stopID) => warnings.push(stopID)
    );

    assert.equal(formatted["gtfs-stop"].locationName, "Current GTFS Stop");
    assert.equal(formatted["legacy-stop"].locationName, "Current GTFS Stop");
    assert.equal(formatted["legacy-stop"].predictions.length, 1);
    assert.equal(formatted["unknown-stop"].locationName, "unknown-stop");
    assert.deepEqual(warnings, ["unknown-stop"]);
});

test("rejects malformed realtime feeds", () => {
    assert.throws(() => buildPredictions({}, staticData), /invalid GTFS-realtime bus feed/);
});

test("decodes the GTFS-realtime protobuf response", () => {
    const now = 1_700_000_000;
    const encoded = transitRealtime.FeedMessage.encode({
        header: {
            gtfsRealtimeVersion: "2.0",
            timestamp: now,
        },
        entity: [{
            id: "entity-1",
            tripUpdate: {
                trip: { tripId: "trip-1", routeId: "fallback-route" },
                stopTimeUpdate: [{
                    stopId: "gtfs-stop",
                    arrival: { time: now + 60 },
                }],
            },
        }],
    }).finish();

    const feed = decodeRealtimeFeed(encoded.buffer.slice(
        encoded.byteOffset,
        encoded.byteOffset + encoded.byteLength
    ));
    const predictions = buildPredictions(feed, staticData, now);

    assert.equal(predictions.get("gtfs-stop")[0].RouteID, "A1");
    assert.equal(predictions.get("gtfs-stop")[0].DirectionText, "Downtown");
});
