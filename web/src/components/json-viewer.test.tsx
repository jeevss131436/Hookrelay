// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

const { JsonViewer } = await import("./json-viewer");
const { isoToUtcInput, utcInputToIso } = await import("./filters/filters");

// Payloads are attacker-controllable: anyone with the API key can ingest one.
const HOSTILE = JSON.stringify({
  html: "<img src=x onerror=\"window.__xss = 1\">",
  script: "</code></pre><script>window.__xss = 2</script>",
  link: "javascript:alert(1)",
  "<b>key</b>": "<svg onload=alert(1)>",
});

describe("JsonViewer XSS safety", () => {
  it("renders hostile payloads as inert text in both views", async () => {
    const user = userEvent.setup();
    const { container } = render(<JsonViewer raw={HOSTILE} />);

    // Formatted view (default)
    expect(container.querySelector("img, script, svg[onload], a, b, iframe")).toBeNull();
    expect(screen.getByTestId("json-formatted").textContent).toContain('"<img src=x onerror=\\"window.__xss = 1\\">"');

    // Raw view
    await user.click(screen.getByRole("tab", { name: "Raw" }));
    expect(screen.getByTestId("json-raw").textContent).toBe(HOSTILE);
    expect(container.querySelector("img, script, a, b, iframe")).toBeNull();
    expect((window as unknown as { __xss?: number }).__xss).toBeUndefined();
  });

  it("shows the raw bytes exactly and formats without changing literals", async () => {
    const user = userEvent.setup();
    const raw = '{"n": 12345678901234567890,  "s":"\\u003c"}';
    render(<JsonViewer raw={raw} />);
    expect(screen.getByTestId("json-formatted").textContent).toBe('{\n  "n": 12345678901234567890,\n  "s": "\\u003c"\n}');
    await user.click(screen.getByRole("tab", { name: "Raw" }));
    expect(screen.getByTestId("json-raw").textContent).toBe(raw);
  });

  it("falls back to the raw view when the text is not JSON", () => {
    render(<JsonViewer raw="<not json>" />);
    expect(screen.queryByTestId("json-formatted")).toBeNull();
    expect(screen.getByTestId("json-raw").textContent).toBe("<not json>");
  });
});

describe("UTC date inputs", () => {
  it("round-trips between datetime-local values and RFC 3339 UTC", () => {
    expect(isoToUtcInput("2026-11-28T16:38:54.702Z")).toBe("2026-11-28T16:38");
    expect(utcInputToIso("2026-11-28T16:38")).toBe("2026-11-28T16:38:00.000Z");
    expect(utcInputToIso("")).toBeNull();
    expect(isoToUtcInput("garbage")).toBe("");
  });
});
