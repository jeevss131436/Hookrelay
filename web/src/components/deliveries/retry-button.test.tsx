// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const retryAction = vi.fn();
const refresh = vi.fn();
const toast = { success: vi.fn(), error: vi.fn() };
vi.mock("@/app/(dashboard)/deliveries/actions", () => ({ retryDeliveryAction: (id: string) => retryAction(id) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("sonner", () => ({ toast }));

const { RetryButton, retryErrorMessage } = await import("./retry-button");

const DL = "5f1ef97d-8709-4b68-b219-f34ae35de20a";
const navigation = { refresh };

beforeEach(() => {
  retryAction.mockReset();
  refresh.mockReset();
  toast.success.mockReset();
  toast.error.mockReset();
});

describe("RetryButton", () => {
  it("confirms before retrying, then reports success", async () => {
    const user = userEvent.setup();
    retryAction.mockResolvedValue({ ok: true, data: { id: DL, status: "pending" } });
    render(<RetryButton deliveryId={DL} attemptCount={3} />);
    await user.click(screen.getByRole("button", { name: /retry delivery/i }));
    expect(retryAction).not.toHaveBeenCalled();
    expect(screen.getByText(/attempt 4/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry now" }));
    await waitFor(() => expect(retryAction).toHaveBeenCalledWith(DL));
    expect(toast.success).toHaveBeenCalled();
  });

  it("explains a 409 and refreshes to show the current state", async () => {
    const user = userEvent.setup();
    retryAction.mockResolvedValue({ ok: false, error: { status: 409, code: "delivery_not_retryable", message: "x" } });
    render(<RetryButton deliveryId={DL} attemptCount={3} />);
    await user.click(screen.getByRole("button", { name: /retry delivery/i }));
    await user.click(screen.getByRole("button", { name: "Retry now" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/no longer be retried/)));
    expect(navigation.refresh).toHaveBeenCalled();
  });

  it("has operator wording for every retry refusal", () => {
    expect(retryErrorMessage({ status: 409, code: "endpoint_inactive", message: "" })).toMatch(/Re-enable/);
    expect(retryErrorMessage({ status: 409, code: "conflict", message: "" })).toMatch(/changed/);
    expect(retryErrorMessage({ status: 0, code: "api_unreachable", message: "" })).toMatch(/Could not reach/);
  });
});
