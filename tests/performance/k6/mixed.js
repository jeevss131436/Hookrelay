// C. Mixed workload: ingestion (and therefore delivery) at INGEST_RATE while
// dashboard-style reads run at READ_RATE. Every request is tagged with its
// operation, so the summary shows each one's latency; compare the "ingest"
// numbers with an ingest-only run at the same rate to see the read impact.
//
//   INGEST_RATE=100 READ_RATE=50 DURATION=2m bench.sh k6 mixed.js
import http from "k6/http";
import { check } from "k6";

import { BASE_URL, RUN_ID, authHeaders, ingest, num, payload } from "./lib.js";

const EVENT_TYPE = `bench.mixed.${RUN_ID}`;
const DURATION = __ENV.DURATION || "2m";

const pick = (xs) => xs[Math.floor(Math.random() * xs.length)];

// Weighted like a dashboard: lists and details dominate, stats are rarer.
const OPS = [
  ["events_list", 20, () => "/v1/events?limit=25"],
  ["events_filtered", 5, () => "/v1/events?limit=25&event_type=order.paid"],
  ["deliveries_list", 20, () => "/v1/deliveries?limit=25"],
  ["deliveries_dead", 10, () => "/v1/deliveries?limit=25&status=dead"],
  ["deliveries_by_endpoint", 10, (d) => `/v1/deliveries?limit=25&endpoint_id=${pick(d.endpoints)}`],
  ["delivery_detail", 15, (d) => `/v1/deliveries/${pick(d.deliveries)}`],
  ["delivery_attempts", 10, (d) => `/v1/deliveries/${pick(d.deliveries)}/attempts?limit=100`],
  ["stats_24h", 5, () => "/v1/stats"],
  ["stats_30d", 5, () => `/v1/stats?from=${new Date(Date.now() - 30 * 864e5).toISOString()}`],
];
const TOTAL = OPS.reduce((s, o) => s + o[1], 0);

// k6 reports per-tag latency only for metrics that have a threshold; these
// always pass and exist only to put every operation in the summary.
const perOp = Object.fromEntries(
  ["ingest", ...OPS.map((o) => o[0])].map((op) => [`http_req_duration{op:${op}}`, ["max>=0"]]),
);

export const options = {
  thresholds: perOp,
  scenarios: {
    ingest: {
      executor: "constant-arrival-rate",
      exec: "ingestOne",
      rate: num("INGEST_RATE", 100),
      timeUnit: "1s",
      duration: DURATION,
      preAllocatedVUs: 100,
      maxVUs: 400,
    },
    reads: {
      executor: "constant-arrival-rate",
      exec: "readOne",
      rate: num("READ_RATE", 50),
      timeUnit: "1s",
      duration: DURATION,
      preAllocatedVUs: 50,
      maxVUs: 200,
    },
  },
};

// IDs to read, sampled from the existing data (seeded or earlier runs).
export function setup() {
  const get = (path) => http.get(`${BASE_URL}${path}`, { headers: authHeaders }).json("data") || [];
  const deliveries = get("/v1/deliveries?limit=100").map((d) => d.id);
  const dead = get("/v1/deliveries?status=dead&limit=100").map((d) => d.id);
  const events = get("/v1/events?limit=100").map((e) => e.id);
  const endpoints = get("/v1/endpoints?limit=100").map((e) => e.id);
  return { deliveries: deliveries.concat(dead), events, endpoints };
}

export function ingestOne() {
  const res = ingest(EVENT_TYPE, payload(__VU * 1e7 + __ITER, 200), {}, { op: "ingest" });
  check(res, { "ingest -> 202": (r) => r.status === 202 });
}



export function readOne(data) {
  let r = Math.random() * TOTAL;
  const op = OPS.find((o) => (r -= o[1]) < 0) || OPS[0];
  const path = op[2](data);
  if (path.includes("undefined")) return; // nothing seeded for this op
  const res = http.get(`${BASE_URL}${path}`, { headers: authHeaders, tags: { op: op[0] } });
  check(res, { "read -> 200": (x) => x.status === 200 }, { op: op[0] });
}

export function teardown() {
  console.log(`[mixed ${RUN_ID}] pipeline timings: tests/performance/bench.sh report ${RUN_ID}`);
}
