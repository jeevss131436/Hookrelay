import { DELIVERY_STATUSES, type DeliveryStatus } from "@/lib/api/types";

/**
 * The one place that maps delivery statuses to labels and colours
 * (docs/UI.md §2). Colour classes are complete literals so Tailwind sees them.
 */
export type StatusTone = "succeeded" | "waiting" | "active" | "dead" | "cancelled";

export const STATUS_META: Record<DeliveryStatus, { label: string; tone: StatusTone; description: string }> = {
  pending: { label: "Pending", tone: "waiting", description: "Waiting for the dispatcher" },
  queued: { label: "Queued", tone: "active", description: "Handed to the delivery queue" },
  in_flight: { label: "In flight", tone: "active", description: "A worker is sending it" },
  scheduled: { label: "Scheduled", tone: "waiting", description: "Waiting for its next retry" },
  succeeded: { label: "Succeeded", tone: "succeeded", description: "The endpoint answered 2xx" },
  dead: { label: "Dead", tone: "dead", description: "Gave up after the last attempt" },
  cancelled: { label: "Cancelled", tone: "cancelled", description: "Endpoint disabled or deleted" },
};

export const TONE_CLASSES: Record<StatusTone, { text: string; dot: string; badge: string; fill: string }> = {
  succeeded: {
    text: "text-status-succeeded",
    dot: "bg-status-succeeded",
    badge: "text-status-succeeded bg-status-succeeded/10 border-status-succeeded/20",
    fill: "var(--hr-status-succeeded)",
  },
  waiting: {
    text: "text-status-waiting",
    dot: "bg-status-waiting",
    badge: "text-status-waiting bg-status-waiting/10 border-status-waiting/20",
    fill: "var(--hr-status-waiting)",
  },
  active: {
    text: "text-status-active",
    dot: "bg-status-active",
    badge: "text-status-active bg-status-active/10 border-status-active/20",
    fill: "var(--hr-status-active)",
  },
  dead: {
    text: "text-status-dead",
    dot: "bg-status-dead",
    badge: "text-status-dead bg-status-dead/10 border-status-dead/20",
    fill: "var(--hr-status-dead)",
  },
  cancelled: {
    text: "text-status-cancelled",
    dot: "bg-status-cancelled",
    badge: "text-status-cancelled bg-status-cancelled/10 border-status-cancelled/20",
    fill: "var(--hr-status-cancelled)",
  },
};

export function isDeliveryStatus(s: string): s is DeliveryStatus {
  return (DELIVERY_STATUSES as readonly string[]).includes(s);
}

/** Terminal statuses never change again (except dead, by manual retry). */
export function isTerminal(s: DeliveryStatus): boolean {
  return s === "succeeded" || s === "dead" || s === "cancelled";
}

/** Tone for an HTTP response status code. */
export function httpStatusTone(code: number | null | undefined): StatusTone | null {
  if (code === null || code === undefined) return null;
  return code >= 200 && code < 300 ? "succeeded" : "dead";
}
