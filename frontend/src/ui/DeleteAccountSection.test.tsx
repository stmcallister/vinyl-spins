import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { api } from "../utils/api";
import { DeleteAccountSection } from "./App";

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={qc}>
      <DeleteAccountSection discogsUsername="crate_digger" />
    </QueryClientProvider>,
  );
  return { qc, user };
}

async function openPanel(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Delete my account" }));
  return {
    input: screen.getByLabelText(/to confirm/),
    deleteButton: screen.getByRole("button", { name: "Delete account" }),
  };
}

describe("DeleteAccountSection", () => {
  it("starts collapsed as a single link", () => {
    setup();
    expect(screen.getByRole("button", { name: "Delete my account" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete account" })).not.toBeInTheDocument();
  });

  it("only enables deletion once the exact username is typed", async () => {
    const { user } = setup();
    const { input, deleteButton } = await openPanel(user);

    expect(deleteButton).toBeDisabled();
    await user.type(input, "crate_digge");
    expect(deleteButton).toBeDisabled();
    await user.type(input, "rr");
    expect(deleteButton).toBeDisabled();
    await user.clear(input);
    await user.type(input, "crate_digger");
    expect(deleteButton).toBeEnabled();
  });

  it("does not call the API when Enter is pressed before confirming", async () => {
    const deleteMe = vi.spyOn(api, "deleteMe").mockResolvedValue();
    const { user } = setup();
    const { input } = await openPanel(user);

    await user.type(input, "wrong{Enter}");
    expect(deleteMe).not.toHaveBeenCalled();
  });

  it("cancel closes the panel and clears what was typed", async () => {
    const { user } = setup();
    const { input } = await openPanel(user);
    await user.type(input, "crate_digger");

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText(/to confirm/)).not.toBeInTheDocument();

    const reopened = await openPanel(user);
    expect(reopened.input).toHaveValue("");
    expect(reopened.deleteButton).toBeDisabled();
  });

  it("deletes the account, drops cached data, and returns to the home route", async () => {
    const deleteMe = vi.spyOn(api, "deleteMe").mockResolvedValue();
    const { qc, user } = setup();
    qc.setQueryData(["albums"], [{ id: "a1" }]);
    qc.setQueryData(["spins"], [{ id: "s1" }]);
    qc.setQueryData(["me"], { user_id: "u1" });
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    window.location.hash = "#/reports";

    const { input, deleteButton } = await openPanel(user);
    await user.type(input, "crate_digger");
    await user.click(deleteButton);

    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["me"] }));
    expect(deleteMe).toHaveBeenCalledTimes(1);
    expect(qc.getQueryData(["albums"])).toBeUndefined();
    expect(qc.getQueryData(["spins"])).toBeUndefined();
    expect(window.location.hash).toBe("#/");
  });

  it("shows the error and keeps the panel open when deletion fails", async () => {
    vi.spyOn(api, "deleteMe").mockRejectedValue(new Error("/api/me failed: 500"));
    const { user } = setup();
    const { input, deleteButton } = await openPanel(user);

    await user.type(input, "crate_digger");
    await user.click(deleteButton);

    expect(await screen.findByText(/\/api\/me failed: 500/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete account" })).toBeEnabled();
  });
});
