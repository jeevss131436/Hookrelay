import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// "server-only" throws when imported outside a React Server environment;
// tests import server modules directly.
vi.mock("server-only", () => ({}));

afterEach(() => {
  if (typeof document !== "undefined") cleanup();
});
