// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";

const router = { refresh: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ usePathname: () => "/deliveries/123", useRouter: () => router }));
vi.mock("@/lib/auth/actions", () => ({ logout: vi.fn() }));

beforeAll(() => {
  // jsdom lacks these browser APIs used by the shell.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  window.matchMedia ??= ((q: string) => ({
    matches: q.includes("reduce"),
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});

const { StatusBadge, HttpStatus } = await import("./status-badge");
const { isActive, paletteResults } = await import("@/lib/nav");
const { GlassShell } = await import("./ui/glassy-dashboard");
const { BrandLogo } = await import("./brand/brand-logo");
const { DELIVERY_STATUSES } = await import("@/lib/api/types");

describe("StatusBadge", () => {
  it.each(DELIVERY_STATUSES)("labels %s with text, not colour alone", (status) => {
    render(<StatusBadge status={status} />);
    const badge = document.querySelector(`[data-status="${status}"]`)!;
    expect(badge.textContent).toMatch(/\w/);
    expect(badge.getAttribute("title")).toBeTruthy();
  });

  it("uses one colour per meaning", () => {
    const { container } = render(
      <>
        <StatusBadge status="pending" />
        <StatusBadge status="scheduled" />
        <StatusBadge status="queued" />
        <StatusBadge status="in_flight" />
      </>,
    );
    const cls = [...container.querySelectorAll("[data-status]")].map((e) => e.className);
    expect(cls[0]).toContain("text-status-waiting");
    expect(cls[1]).toContain("text-status-waiting");
    expect(cls[2]).toContain("text-status-active");
    expect(cls[3]).toContain("text-status-active");
  });

  it("colours HTTP codes by class and shows a dash for no response", () => {
    render(
      <>
        <HttpStatus code={200} />
        <HttpStatus code={503} />
        <HttpStatus code={null} />
      </>,
    );
    expect(screen.getByText("200").className).toContain("text-status-succeeded");
    expect(screen.getByText("503").className).toContain("text-status-dead");
    expect(screen.getByText("—")).toBeInTheDocument();
  });
});

describe("glass shell", () => {
  const dead = [
    { id: "5f1ef97d-8709-4b68-b219-f34ae35de20a", event_type: "order.paid", last_status_code: 503, last_error: "HTTP 503", updated_at: new Date().toISOString() },
  ];
  const shell = (over: Partial<Parameters<typeof GlassShell>[0]> = {}) =>
    render(
      <GlassShell projectLabel="Acme" connection={{ state: "ok" }} apiHost="api.test" deadDeliveries={dead} theme="dark" {...over}>
        <p>page content</p>
      </GlassShell>,
    );

  it("marks the current section in both docks, including detail pages", () => {
    shell();
    const links = screen.getAllByRole("link", { name: "Deliveries" });
    expect(links).toHaveLength(2);
    for (const l of links) expect(l).toHaveAttribute("aria-current", "page");
    for (const l of screen.getAllByRole("link", { name: "Overview" })) expect(l).not.toHaveAttribute("aria-current");
    expect(screen.getByText("page content")).toBeInTheDocument();
    expect(screen.getByText("API connected")).toBeInTheDocument();
  });

  it("only treats / as Overview exactly", () => {
    expect(isActive("/", "/")).toBe(true);
    expect(isActive("/events", "/")).toBe(false);
    expect(isActive("/endpoints-old", "/endpoints")).toBe(false);
  });

  it("flags unread dead deliveries and lists them in notifications", async () => {
    const user = userEvent.setup();
    shell();
    const bell = screen.getByRole("button", { name: /notifications: 1 dead/i });
    await user.click(bell);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("link", { name: /order\.paid/ })).toHaveAttribute("href", `/deliveries/${dead[0].id}`);
  });

  it("switches theme on <html> and remembers it in the hr_theme cookie", async () => {
    const user = userEvent.setup();
    document.documentElement.classList.add("dark");
    shell();
    await user.click(screen.getByRole("button", { name: "Switch to light theme" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.cookie).toContain("hr_theme=light");
    expect(router.refresh).toHaveBeenCalled();
  });

  it("command palette matches sections and turns a pasted UUID into direct links", () => {
    expect(paletteResults("dead").map((r) => r.href)).toEqual(["/deliveries?status=dead"]);
    expect(paletteResults("").length).toBeGreaterThanOrEqual(5);
    const id = "5F1EF97D-8709-4B68-B219-F34AE35DE20A";
    expect(paletteResults(` ${id} `).map((r) => r.href)).toEqual([
      `/deliveries/${id.toLowerCase()}`,
      `/events/${id.toLowerCase()}`,
      `/endpoints/${id.toLowerCase()}`,
    ]);
    expect(paletteResults("<script>")).toEqual([]);
  });
});

describe("BrandLogo", () => {
  it("renders the original SVG file, cropped, with an accessible name", () => {
    render(<BrandLogo variant="icon" width={28} />);
    const el = screen.getByRole("img", { name: "HookRelay" });
    expect(el.style.backgroundImage).toContain("/brand/logo-icon.svg");
    expect(el.style.width).toBe("28px");
    expect(el.style.height).toBe("28px");
  });
});
