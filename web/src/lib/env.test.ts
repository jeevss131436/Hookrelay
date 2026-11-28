import { describe, expect, it } from "vitest";

import { ConfigError, readServerConfig } from "./env";

const good = {
  HOOKRELAY_API_URL: "http://localhost:8080/",
  HOOKRELAY_API_KEY: "hr_" + "a".repeat(43),
  DASHBOARD_PASSWORD: "a long enough password",
  DASHBOARD_SESSION_SECRET: "x".repeat(32),
};

describe("readServerConfig", () => {
  it("accepts a complete configuration and trims the API URL", () => {
    const c = readServerConfig({ ...good, DASHBOARD_PROJECT_LABEL: "  Acme prod  " });
    expect(c.apiUrl).toBe("http://localhost:8080");
    expect(c.projectLabel).toBe("Acme prod");
  });

  it("reports every problem at once, naming variables but never echoing values", () => {
    const secretish = "hr_short";
    try {
      readServerConfig({ HOOKRELAY_API_URL: "ftp://user:pw@x", HOOKRELAY_API_KEY: secretish, DASHBOARD_PASSWORD: "short" });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ConfigError);
      const err = e as ConfigError;
      expect(err.problems).toHaveLength(5);
      expect(err.message).toContain("DASHBOARD_SESSION_SECRET is required");
      expect(err.message).not.toContain(secretish);
      expect(err.message).not.toContain("pw");
    }
  });
});
