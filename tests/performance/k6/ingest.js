// A. Event ingestion load test: POST /v1/events.
//
// Mix (configurable): mostly new events, some idempotent replays, some
// invalid requests. Every request is tagged with its kind, so the summary
// reports latency and status per kind. Load shape:
//   MODE=arrival (default): ramping arrival rate, STAGES="rps:duration,..."
//   MODE=vus: ramping virtual users (closed loop), STAGES="vus:duration,..."
//
// After the run, compare the ingest_accepted_202 counter with the events
// actually committed (teardown prints the query): a 202 must always mean a
// committed event.
import { check } from "k6";
import { Counter } from "k6/metrics";

import { RUN_ID, ingest, num, parseStages, payload } from "./lib.js";

const MODE = __ENV.MODE || "arrival";
const REPLAY_RATIO = num("REPLAY_RATIO", 0.05);
const INVALID_RATIO = num("INVALID_RATIO", 0.03);
const PAYLOAD_BYTES = num("PAYLOAD_BYTES", 200);
const EVENT_TYPE = `bench.ingest.${RUN_ID}`;

const accepted = new Counter("ingest_accepted_202");
const replayed = new Counter("ingest_replayed_200");
const rejected = new Counter("ingest_rejected_4xx");
const failed = new Counter("ingest_failed_5xx_or_network");

const arrivalStages = parseStages(__ENV.STAGES, [
  { target: 100, duration: "20s" },
  { target: 100, duration: "40s" },
  { target: 300, duration: "20s" },
  { target: 300, duration: "40s" },
  { target: 600, duration: "20s" },
  { target: 600, duration: "40s" },
]);

export const options = {
  discardResponseBodies: false,
  scenarios: {
    ingest:
      MODE === "vus"
        ? { executor: "ramping-vus", startVUs: 1, stages: parseStages(__ENV.STAGES, [{ target: 50, duration: "1m" }]) }
        : {
            executor: "ramping-arrival-rate",
            startRate: arrivalStages[0].target,
            timeUnit: "1s",
            preAllocatedVUs: num("VUS", 200),
            maxVUs: num("VUS", 200) * 4,
            stages: arrivalStages,
          },
  },
  thresholds: {
    // Informational: the run fails loudly if errors appear, never on latency.
    "checks{kind:new}": ["rate>0.999"],
    // Always-pass thresholds so the summary shows latency per request kind.
    "http_req_duration{kind:new}": ["max>=0"],
    "http_req_duration{kind:replay}": ["max>=0"],
    "http_req_duration{kind:invalid}": ["max>=0"],
  },
};

export default function () {
  const r = Math.random();
  const i = __VU * 1e7 + __ITER;

  if (r < INVALID_RATIO) {
    // Invalid event type: must be 422, never 202.
    const res = ingest("not a valid type!", payload(i, 50), {}, { kind: "invalid" });
    if (res.status >= 400 && res.status < 500) rejected.add(1);
    else if (res.status >= 500 || res.status === 0) failed.add(1);
    check(res, { "invalid -> 422": (x) => x.status === 422 }, { kind: "invalid" });
    return;
  }

  if (r < INVALID_RATIO + REPLAY_RATIO) {
    // Idempotent replay: the same key twice -> 202 then 200 with the same id.
    const key = `bench-${RUN_ID}-${i}`;
    const body = payload(i, PAYLOAD_BYTES);
    const first = ingest(EVENT_TYPE, body, { "Idempotency-Key": key }, { kind: "replay_first" });
    const second = ingest(EVENT_TYPE, body, { "Idempotency-Key": key }, { kind: "replay" });
    if (first.status === 202) accepted.add(1);
    if (second.status === 200) replayed.add(1);
    if (first.status >= 500 || first.status === 0 || second.status >= 500 || second.status === 0) failed.add(1);
    check(
      second,
      {
        "replay -> 200 + Idempotent-Replayed": (x) => x.status === 200 && x.headers["Idempotent-Replayed"] === "true",
        "replay returns the original id": (x) => first.status === 202 && x.json("id") === first.json("id"),
      },
      { kind: "replay" },
    );
    return;
  }

  const res = ingest(EVENT_TYPE, payload(i, PAYLOAD_BYTES), {}, { kind: "new" });
  if (res.status === 202) accepted.add(1);
  else if (res.status >= 500 || res.status === 0) failed.add(1);
  check(res, { "new -> 202": (x) => x.status === 202 }, { kind: "new" });
}

// The default end-of-test summary lists the ingest_* counters. A 202 must
// always mean a committed event, so ingest_accepted_202 has to equal:
//   SELECT count(*) FROM events WHERE event_type = 'bench.ingest.<RUN_ID>';
export function teardown() {
  console.log(`verify: SELECT count(*) FROM events WHERE event_type = '${EVENT_TYPE}';  -- must equal ingest_accepted_202`);
}
