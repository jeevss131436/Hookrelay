// Shared helpers for the HookRelay k6 scenarios. Configuration comes from
// environment variables (set by bench.sh); see tests/performance/README.md.
import http from "k6/http";

export const BASE_URL = __ENV.BASE_URL || "http://host.docker.internal:18080";
export const MOCK_URL = __ENV.MOCK_URL || "http://host.docker.internal:19000";
export const API_KEY = __ENV.API_KEY;
// RUN_ID scopes this run's data (event types are "bench.<scenario>.<RUN_ID>").
export const RUN_ID = (__ENV.RUN_ID || `${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, "");

if (!API_KEY) throw new Error("API_KEY is required (bench.sh sets it)");

export const authHeaders = { Authorization: `Bearer ${API_KEY}` };
export const jsonHeaders = { ...authHeaders, "Content-Type": "application/json" };

/** "50:30s,200:1m" -> [{ target: 50, duration: "30s" }, ...] */
export function parseStages(spec, fallback) {
  if (!spec) return fallback;
  return spec.split(",").map((s) => {
    const [target, duration] = s.split(":");
    return { target: Number(target), duration };
  });
}

export function num(name, fallback) {
  const v = __ENV[name];
  return v === undefined || v === "" ? fallback : Number(v);
}

/** A JSON payload of roughly `bytes` bytes (default ~200). */
export function payload(i, bytes) {
  const base = { order_id: i, amount: (i * 1250) % 100000, currency: "usd", run: RUN_ID, sent_at: Date.now() };
  const s = JSON.stringify(base);
  if (!bytes || bytes <= s.length) return s;
  return JSON.stringify({ ...base, pad: "x".repeat(bytes - s.length - 10) });
}

export function ingest(eventType, body, extraHeaders = {}, tags = {}) {
  return http.post(`${BASE_URL}/v1/events`, JSON.stringify({ event_type: eventType, payload: JSON.parse(body) }), {
    headers: { ...jsonHeaders, ...extraHeaders },
    tags,
  });
}
