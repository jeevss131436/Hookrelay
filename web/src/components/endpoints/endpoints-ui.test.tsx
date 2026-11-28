// @vitest-environment jsdom
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const actions = {
  revealSecretAction: vi.fn(),
  createEndpointAction: vi.fn(),
  updateEndpointAction: vi.fn(),
  deleteEndpointAction: vi.fn(),
  setEndpointEnabledAction: vi.fn(),
};
const push = vi.fn();
vi.mock("@/app/(dashboard)/endpoints/actions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { RevealSecretButton, DeleteEndpointButton, EnableToggle } = await import("./endpoint-controls");
const { EndpointFormDialog } = await import("./endpoint-form-dialog");
const { SecretDisplay, SECRET_VISIBLE_SECONDS } = await import("./secret-display");

const EP = "03b5e05c-f9f7-4ecf-a61c-65130ab8dfe9";

beforeEach(() => {
  for (const f of Object.values(actions)) f.mockReset();
  push.mockReset();
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe("signing secret handling", () => {
  it("asks before revealing, shows the secret only after confirmation, and forgets it on close", async () => {
    const user = userEvent.setup();
    actions.revealSecretAction.mockResolvedValue({ ok: true, data: { secret: "whsec_TOPSECRET" } });
    render(<RevealSecretButton endpointId={EP} />);

    await user.click(screen.getByRole("button", { name: /signing secret/i }));
    expect(actions.revealSecretAction).not.toHaveBeenCalled();
    expect(screen.queryByText("whsec_TOPSECRET")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Reveal secret" }));
    expect(await screen.findByTestId("signing-secret")).toHaveTextContent("whsec_TOPSECRET");
    expect(actions.revealSecretAction).toHaveBeenCalledWith(EP);

    await user.click(screen.getByRole("button", { name: "Hide and close" }));
    await waitFor(() => expect(screen.queryByText("whsec_TOPSECRET")).toBeNull());
    // Nothing persisted in the browser.
    expect(localStorage.length + sessionStorage.length).toBe(0);
    expect(document.cookie).not.toContain("whsec");
    expect(window.location.href).not.toContain("whsec");

    // Re-opening needs a fresh, explicit reveal.
    await user.click(screen.getByRole("button", { name: /signing secret/i }));
    expect(screen.queryByText("whsec_TOPSECRET")).toBeNull();
  });

  it(`hides the secret automatically after ${SECRET_VISIBLE_SECONDS} s`, () => {
    vi.useFakeTimers();
    const onExpire = vi.fn();
    render(<SecretDisplay secret="whsec_x" onExpire={onExpire} />);
    act(() => vi.advanceTimersByTime((SECRET_VISIBLE_SECONDS - 1) * 1000));
    expect(onExpire).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1000));
    expect(onExpire).toHaveBeenCalled();
  });

  it("shows the secret of a newly created endpoint once, then navigates to it", async () => {
    const user = userEvent.setup();
    actions.createEndpointAction.mockResolvedValue({
      ok: true,
      data: { id: EP, url: "https://example.com/h", secret: "whsec_NEW", event_types: [], enabled: true },
    });
    render(<EndpointFormDialog mode="create" />);
    await user.click(screen.getByRole("button", { name: /new endpoint/i }));
    await user.type(screen.getByLabelText("URL"), "https://example.com/h");
    await user.click(screen.getByRole("button", { name: "Create endpoint" }));

    expect(await screen.findByTestId("signing-secret")).toHaveTextContent("whsec_NEW");
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(push).toHaveBeenCalledWith(`/endpoints/${EP}`);
    await waitFor(() => expect(screen.queryByText("whsec_NEW")).toBeNull());
  });
});

describe("endpoint form", () => {
  it("shows the API's field errors next to the fields", async () => {
    const user = userEvent.setup();
    actions.createEndpointAction.mockResolvedValue({
      ok: false,
      error: { status: 422, code: "validation_failed", message: "invalid", details: { url: "url points to a private or reserved address" } },
    });
    render(<EndpointFormDialog mode="create" />);
    await user.click(screen.getByRole("button", { name: /new endpoint/i }));
    await user.type(screen.getByLabelText("URL"), "http://10.0.0.1/");
    await user.click(screen.getByRole("button", { name: "Create endpoint" }));
    expect(await screen.findByText("url points to a private or reserved address")).toBeInTheDocument();
    expect(screen.getByLabelText("URL")).toHaveAttribute("aria-invalid", "true");
  });

  it("pre-fills the edit form and sends the changes", async () => {
    const user = userEvent.setup();
    actions.updateEndpointAction.mockResolvedValue({ ok: true, data: {} });
    const endpoint = {
      id: EP,
      url: "https://a.example.com/h",
      description: "old",
      event_types: ["a.b", "c.d"],
      enabled: true,
      created_at: "",
      updated_at: "",
    };
    render(<EndpointFormDialog mode="edit" endpoint={endpoint} />);
    await user.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByLabelText(/event types/i)).toHaveValue("a.b, c.d");
    const desc = screen.getByLabelText(/description/i);
    await user.clear(desc);
    await user.type(desc, "new");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(actions.updateEndpointAction).toHaveBeenCalledWith(EP, {
      url: "https://a.example.com/h",
      description: "new",
      eventTypes: "a.b, c.d",
      enabled: true,
    });
  });
});

describe("destructive endpoint actions", () => {
  it("only deletes after confirmation, then returns to the list", async () => {
    const user = userEvent.setup();
    actions.deleteEndpointAction.mockResolvedValue({ ok: true, data: undefined });
    render(<DeleteEndpointButton endpointId={EP} url="https://example.com/h" />);
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(actions.deleteEndpointAction).not.toHaveBeenCalled();
    expect(screen.getByText(/cannot be undone/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete endpoint" }));
    await waitFor(() => expect(actions.deleteEndpointAction).toHaveBeenCalledWith(EP));
    expect(push).toHaveBeenCalledWith("/endpoints");
  });

  it("confirms before disabling, but enables directly", async () => {
    const user = userEvent.setup();
    actions.setEndpointEnabledAction.mockResolvedValue({ ok: true, data: {} });
    const { rerender } = render(<EnableToggle endpointId={EP} enabled />);
    await user.click(screen.getByRole("switch"));
    expect(actions.setEndpointEnabledAction).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Disable endpoint" }));
    await waitFor(() => expect(actions.setEndpointEnabledAction).toHaveBeenCalledWith(EP, false));

    rerender(<EnableToggle endpointId={EP} enabled={false} />);
    await user.click(screen.getByRole("switch"));
    await waitFor(() => expect(actions.setEndpointEnabledAction).toHaveBeenLastCalledWith(EP, true));
  });
});
