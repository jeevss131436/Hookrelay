// B. End-to-end delivery test: ingest -> Postgres -> dispatcher -> Redis/Asynq
// -> worker -> mock receiver -> result recorded in Postgres.
//
// k6 measures ingestion; the pipeline timings come from Postgres afterwards
// (`bench.sh report RUN_ID`), all on the database clock. teardown() waits
// until the run's deliveries have left pending/queued/in_flight, then prints
// the mock receiver's counters (requests, unique webhook-ids, duplicates).
//
//   RATE=200 DURATION=60s bench.sh k6 e2e.js
import http from "k6/http";
import { check, sleep } from "k6";

import { BASE_URL, MOCK_URL, RUN_ID, authHeaders, ingest, num, payload } from "./lib.js";

const EVENT_TYPE = `bench.e2e.${RUN_ID}`;

export const options = {
  scenarios: {
    e2e: {
      executor: "constant-arrival-rate",
      rate: num("RATE", 100),
      timeUnit: "1s",
      duration: __ENV.DURATION || "60s",
      preAllocatedVUs: num("VUS", 100),
      maxVUs: num("VUS", 100) * 4,
    },
  },
  // teardown waits for the pipeline to drain.
  teardownTimeout: `${num("DRAIN_TIMEOUT", 300) + 30}s`,
};

export function setup() {
  http.post(`${MOCK_URL}/_reset`);
}

export default function () {
  const res = ingest(EVENT_TYPE, payload(__VU * 1e7 + __ITER, num("PAYLOAD_BYTES", 200)), {}, { kind: "e2e" });
  check(res, { "ingest -> 202": (r) => r.status === 202 });
}

export function teardown() {
  const deadline = Date.now() + num("DRAIN_TIMEOUT", 300) * 1000;
  const url = `${BASE_URL}/v1/deliveries?event_type=${EVENT_TYPE}&status=pending,queued,in_flight&limit=1`;
  let drained = false;
  while (Date.now() < deadline) {
    const r = http.get(url, { headers: authHeaders, tags: { kind: "drain_poll" } });
    if (r.status === 200 && r.json("data").length === 0) {
      drained = true;
      break;
    }
    sleep(1);
  }
  const stats = http.get(`${MOCK_URL}/_stats`).json();
  console.log(
    `[e2e ${RUN_ID}] drained=${drained} receiver: requests=${stats.requests} unique=${stats.unique_webhook_ids} ` +
      `duplicates=${stats.duplicates} by_status=${JSON.stringify(stats.by_status)}`,
  );
  console.log(`next: tests/performance/bench.sh report ${RUN_ID}`);
}
