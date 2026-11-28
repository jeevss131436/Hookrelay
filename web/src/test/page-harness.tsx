import { render } from "@testing-library/react";
import { vi } from "vitest";

/**
 * Helpers for rendering async Server Component pages in jsdom: await the page
 * function, then render the element it returns. The API client is replaced by
 * `client`; Next's navigation hooks are stubbed.
 */
export const client = {
  listEndpoints: vi.fn(),
  getEndpoint: vi.fn(),
  listEvents: vi.fn(),
  getEvent: vi.fn(),
  listDeliveries: vi.fn(),
  getDelivery: vi.fn(),
  listAttempts: vi.fn(),
  getStats: vi.fn(),
  readiness: vi.fn(),
};

export const navigation = {
  params: new URLSearchParams(),
  replace: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
};

export class NotFoundError extends Error {
  constructor() {
    super("NEXT_NOT_FOUND");
  }
}

export function resetHarness() {
  for (const f of Object.values(client)) f.mockReset();
  client.listEndpoints.mockResolvedValue({ data: [], next_cursor: null });
  navigation.params = new URLSearchParams();
  navigation.replace.mockReset();
  navigation.push.mockReset();
  navigation.refresh.mockReset();
}

export async function renderPage<P>(Page: (props: P) => Promise<React.ReactElement>, props: P) {
  return render(await Page(props));
}

export function page<P extends Record<string, string> = Record<string, never>>(
  params: P = {} as P,
  searchParams: Record<string, string> = {},
) {
  return { params: Promise.resolve(params), searchParams: Promise.resolve(searchParams) };
}
