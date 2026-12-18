const NodeHelper = require('node_helper');
const Log = require("logger");
const {
    buildPredictions,
    decodeRealtimeFeed,
    formatPredictions,
    parseStaticData,
} = require("./bus-predictions");

const BUS_STATIC_DATA_URL = "https://api.wmata.com/gtfs/bus-gtfs-static.zip";
const BUS_TRIP_UPDATES_URL = "https://api.wmata.com/gtfs/bus-gtfsrt-tripupdates.pb";
const BUS_STATIC_DATA_CACHE_MS = 6 * 60 * 60 * 1000;

module.exports = NodeHelper.create({
    start() {
        Log.info(`Starting module: ${this.name} with identifier: ${this.identifier}`);

        this.apiKey = null;

        this.outstandingTrainTimeRequest = false;
        this.outstandingBusTimeRequest = false;
        this.outstandingTrainIncidentRequest = false;
        this.outstandingBusIncidentRequest = false;

        this.busStaticData = null;
        this.busStaticDataLoadedAt = 0;
    },

    socketNotificationReceived(notification, payload) {
        switch (notification) {
            case "WMATA_INIT":
                this.apiKey = payload.apiKey;

                this.initComplete(payload);
                break;
            case "WMATA_TRAIN_TIMES_GET":
                this.getTrainTimes(payload);
                break;

            case "WMATA_BUS_TIMES_GET":
                this.getBusTimes(payload);
                break;

            case "WMATA_TRAIN_INCIDENTS_GET":
                this.getTrainIncidents(payload);
                break;

            case "WMATA_BUS_INCIDENTS_GET":
                this.getBusIncidents(payload);
                break;
        }

    },

    initComplete(payload) {
        this.sendSocketNotification("WMATA_INITIALIZED", {
            identifier: payload.identifier
        });
    },

    getTrainTimes(payload) {
        const trainQuery = payload.stations.join(",");

        const url = `https://api.wmata.com/StationPrediction.svc/json/GetPrediction/${trainQuery}`;

        fetch(url, {
            method: "GET",
            headers: {
                "api_key": this.apiKey,
            }
        })
            .then((response) => {
                if (!response.ok) {
                    throw new Error(`HTTP error! status: ${response.status}`);
                }
                return response.json();
            })
            .then((data) => {
                if (!data || !data['Trains']) {
                    Log.error(`Invalid train data received: ${JSON.stringify(data)}`);
                    return;
                }

                const trainDataRaw = data['Trains'];
                const trainDataFormatted = trainDataRaw.map((trainData) => this.formatTrainData(trainData));
                this.sendSocketNotification("WMATA_TRAIN_TIMES_DATA", {
                    identifier: payload.identifier,
                    trainData: trainDataFormatted,
                });
            })
            .catch((error) => {
                Log.error(`Error fetching train times: ${error}`);
            });
    },

    formatTrainData(data) {
        return {
            ...data,
            ...{'MinNumber': this.normalizeTrainMinutes(data['Min']) }
        };
    },

    normalizeTrainMinutes(value) {
        if (value === 'BRD' || value === 'ARR') {
            return 0;
        } else if (value === "---" || value === null) {
            return -1;
        } else {
            return parseInt(value);
        }
    },

    getBusTimes(payload) {
        Promise.all([
            this.getBusStaticData(),
            this.getBusTripUpdates(),
        ])
            .then(([staticData, feedBuffer]) => {
                const feed = decodeRealtimeFeed(feedBuffer);
                const now = Math.floor(Date.now() / 1000);
                const predictionsByStop = buildPredictions(feed, staticData, now);
                const busPredictions = formatPredictions(
                    payload.busStops,
                    staticData,
                    predictionsByStop,
                    (stopID) => Log.warn(`Bus stop ${stopID} was not found in WMATA's current GTFS data`)
                );

                this.sendSocketNotification("WMATA_BUS_TIMES_DATA", {
                    identifier: payload.identifier,
                    busPredictions
                });
            })
            .catch((error) => {
                Log.error(`Error fetching bus times: ${error}`);
            });
    },

    getBusStaticData() {
        if (this.busStaticData && Date.now() - this.busStaticDataLoadedAt < BUS_STATIC_DATA_CACHE_MS) {
            return Promise.resolve(this.busStaticData);
        }

        return fetch(BUS_STATIC_DATA_URL, {
            method: "GET",
            headers: { "api_key": this.apiKey },
        })
            .then((response) => {
                if (!response.ok) {
                    throw new Error(`HTTP error! status: ${response.status}`);
                }
                return response.arrayBuffer();
            })
            .then((data) => parseStaticData(Buffer.from(data)))
            .then((staticData) => {
                this.busStaticData = staticData;
                this.busStaticDataLoadedAt = Date.now();
                return staticData;
            });
    },

    getBusTripUpdates() {
        return fetch(BUS_TRIP_UPDATES_URL, {
            method: "GET",
            headers: {
                "api_key": this.apiKey,
            }
        })
            .then((response) => {
                if (!response.ok) {
                    throw new Error(`HTTP error! status: ${response.status}`);
                }
                return response.arrayBuffer();
            });
    },

    getTrainIncidents(payload) {
        const url = "https://api.wmata.com/Incidents.svc/json/Incidents";
        
        fetch(url, {
            method: "GET",
            headers: {
                "api_key": this.apiKey,
            }
        })
            .then((response) => {
                if (!response.ok) {
                    throw new Error(`HTTP error! status: ${response.status}`);
                }
                return response.json();
            })
            .then((data) => {
                const incidents = data['Incidents'];
                
                this.sendSocketNotification("WMATA_TRAIN_INCIDENTS_DATA", {
                    identifier: payload.identifier,
                    incidents: incidents,
                });
            })
            .catch((error) => {
                Log.error(`Error fetching train incidents: ${error}`);
            });
    },

    getBusIncidents(payload) {
        const url = "https://api.wmata.com/Incidents.svc/json/BusIncidents";
        
        fetch(url, {
            method: "GET",
            headers: {
                "api_key": this.apiKey,
            }
        })
            .then((response) => {
                if (!response.ok) {
                    throw new Error(`HTTP error! status: ${response.status}`);
                }
                return response.json();
            })
            .then((data) => {
                const incidents = data['Incidents'];
                
                this.sendSocketNotification("WMATA_BUS_INCIDENTS_DATA", {
                    identifier: payload.identifier,
                    incidents: incidents,
                });
            })
            .catch((error) => {
                Log.error(`Error fetching bus incidents: ${error}`);
            });
    }
});
