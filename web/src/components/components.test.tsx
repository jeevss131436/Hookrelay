// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/deliveries/123", useRouter: () => ({ refresh: vi.fn() }) }));

const { StatusBadge, HttpStatus } = await import("./status-badge");
const { NavLinks, isActive } = await import("./shell/nav");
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

describe("navigation", () => {
  it("marks the current section active, including detail pages", () => {
    render(<NavLinks />);
    expect(screen.getByRole("link", { name: "Deliveries" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Overview" })).not.toHaveAttribute("aria-current");
  });

  it("only treats / as Overview exactly", () => {
    expect(isActive("/", "/")).toBe(true);
    expect(isActive("/events", "/")).toBe(false);
    expect(isActive("/endpoints-old", "/endpoints")).toBe(false);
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
