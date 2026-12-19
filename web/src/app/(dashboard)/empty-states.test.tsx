import { type ReactElement, isValidElement } from "react";
import { describe, expect, it, vi } from "vitest";

import { EmptyState } from "@/components/states";
import { client, page } from "@/test/page-harness";

vi.mock("@/lib/api/client", () => ({ api: () => client }));

const pages = [
  ["events", (await import("./events/page")).default, client.listEvents],
  ["deliveries", (await import("./deliveries/page")).default, client.listDeliveries],
  ["endpoints", (await import("./endpoints/page")).default, client.listEndpoints],
] as const;

function findEmptyState(node: unknown): ReactElement<Record<string, unknown>> | undefined {
  if (Array.isArray(node)) return node.map(findEmptyState).find(Boolean);
  if (!isValidElement<Record<string, unknown>>(node)) return undefined;
  return node.type === EmptyState ? node : findEmptyState(node.props.children);
}

// EmptyState is a Client Component, so Server Components can't pass it functions.
// Rendering in jsdom doesn't enforce that boundary, so inspect the props directly.
describe("empty list pages", () => {
  it.each(pages)("%s passes no functions to EmptyState", async (_name, Page, list) => {
    for (const mock of [list, client.listEndpoints]) mock.mockResolvedValue({ data: [], next_cursor: null });
    const empty = findEmptyState(await (Page as (props: unknown) => Promise<unknown>)(page()));
    expect(empty).toBeDefined();
    for (const value of Object.values(empty!.props)) {
      expect(typeof value).not.toBe("function");
      expect(isValidElement(value) || typeof value !== "object" || value === null).toBe(true);
    }
  });
});
