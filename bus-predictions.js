const { parse } = require("csv-parse/sync");
const GtfsRealtimeBindings = require("gtfs-realtime-bindings");
const unzipper = require("unzipper");

const TRIP_CANCELED = 3;
const STOP_SKIPPED = 1;
const STOP_NO_DATA = 2;

function parseCsv(buffer) {
    return parse(buffer, {
        columns: true,
        skip_empty_lines: true,
        bom: true,
    });
}

async function parseStaticData(buffer) {
    const archive = await unzipper.Open.buffer(buffer);
    const requiredFiles = new Map(["stops.txt", "trips.txt", "routes.txt"].map((name) => [name, null]));

    await Promise.all(archive.files.map(async (file) => {
        const name = file.path.split("/").pop();
        if (requiredFiles.has(name)) {
            requiredFiles.set(name, await file.buffer());
        }
    }));

    for (const [name, contents] of requiredFiles) {
        if (!contents) {
            throw new Error(`WMATA static GTFS is missing ${name}`);
        }
    }

    const stops = new Map();
    const stopIdsByCode = new Map();
    for (const stop of parseCsv(requiredFiles.get("stops.txt"))) {
        if (!stop.stop_id) {
            continue;
        }

        const stopID = String(stop.stop_id);
        stops.set(stopID, {
            name: stop.stop_name || stopID,
            code: String(stop.stop_code || ""),
        });

        if (stop.stop_code) {
            const code = String(stop.stop_code);
            const mappedStopIDs = stopIdsByCode.get(code) || [];
            mappedStopIDs.push(stopID);
            stopIdsByCode.set(code, mappedStopIDs);
        }
    }

    const trips = new Map();
    for (const trip of parseCsv(requiredFiles.get("trips.txt"))) {
        if (trip.trip_id) {
            trips.set(String(trip.trip_id), {
                routeID: String(trip.route_id || ""),
                headsign: String(trip.trip_headsign || ""),
            });
        }
    }

    const routes = new Map();
    for (const route of parseCsv(requiredFiles.get("routes.txt"))) {
        if (route.route_id) {
            routes.set(String(route.route_id), String(route.route_short_name || route.route_id));
        }
    }

    return { stops, stopIdsByCode, trips, routes };
}

function toEpochSeconds(value) {
    if (value === undefined || value === null) {
        return 0;
    }

    return Number(value.toString());
}

function buildPredictions(feed, staticData, now = Math.floor(Date.now() / 1000)) {
    if (!feed || !Array.isArray(feed.entity)) {
        throw new Error("WMATA returned an invalid GTFS-realtime bus feed");
    }

    const predictionsByStop = new Map();

    for (const entity of feed.entity) {
        const update = entity.tripUpdate;
        const tripDescriptor = update && update.trip;

        if (!update || !tripDescriptor || entity.isDeleted || tripDescriptor.scheduleRelationship === TRIP_CANCELED) {
            continue;
        }

        const trip = staticData.trips.get(String(tripDescriptor.tripId)) || {};
        const routeID = trip.routeID || String(tripDescriptor.routeId || "");
        const route = staticData.routes.get(routeID) || routeID;
        const direction = trip.headsign || "";

        for (const stopUpdate of update.stopTimeUpdate || []) {
            if (
                !stopUpdate.stopId ||
                stopUpdate.scheduleRelationship === STOP_SKIPPED ||
                stopUpdate.scheduleRelationship === STOP_NO_DATA
            ) {
                continue;
            }

            const arrival = toEpochSeconds(stopUpdate.arrival && stopUpdate.arrival.time) ||
                toEpochSeconds(stopUpdate.departure && stopUpdate.departure.time);
            if (!arrival || arrival < now - 30) {
                continue;
            }

            const stopID = String(stopUpdate.stopId);
            const predictions = predictionsByStop.get(stopID) || [];
            predictions.push({
                RouteID: route,
                DirectionText: direction,
                Minutes: Math.max(0, Math.round((arrival - now) / 60)),
                ArrivalEpoch: arrival,
                TripID: String(tripDescriptor.tripId || ""),
            });
            predictionsByStop.set(stopID, predictions);
        }
    }

    for (const predictions of predictionsByStop.values()) {
        predictions.sort((a, b) => a.ArrivalEpoch - b.ArrivalEpoch);
    }

    return predictionsByStop;
}

function formatPredictions(stopIDs, staticData, predictionsByStop, onUnknownStop = () => {}) {
    const busPredictions = {};

    for (const requestedID of stopIDs) {
        const stopID = String(requestedID);
        const resolvedIDs = staticData.stops.has(stopID)
            ? [stopID]
            : (staticData.stopIdsByCode.get(stopID) || []);

        if (resolvedIDs.length === 0) {
            onUnknownStop(stopID);
            busPredictions[stopID] = {
                stopID,
                predictions: [],
                locationName: stopID,
            };
            continue;
        }

        const predictions = resolvedIDs.flatMap((resolvedID) => predictionsByStop.get(resolvedID) || []);
        predictions.sort((a, b) => a.ArrivalEpoch - b.ArrivalEpoch);

        const firstResolvedID = resolvedIDs[0];
        busPredictions[stopID] = {
            stopID,
            predictions,
            locationName: staticData.stops.get(firstResolvedID).name,
        };
    }

    return busPredictions;
}

function decodeRealtimeFeed(buffer) {
    const bytes = buffer instanceof ArrayBuffer ? Buffer.from(buffer) : buffer;
    return GtfsRealtimeBindings.transit_realtime.FeedMessage.decode(bytes);
}

module.exports = {
    buildPredictions,
    decodeRealtimeFeed,
    formatPredictions,
    parseStaticData,
};
