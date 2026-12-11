import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "../utils/api";
import { App, LandingPage } from "./App";

describe("LandingPage", () => {
  it("links both connect buttons to the Discogs OAuth start URL", () => {
    render(<LandingPage discogsStartHref="/auth/discogs/start" />);

    const links = screen.getAllByRole("link", { name: "Connect with Discogs" });
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).toHaveAttribute("href", "/auth/discogs/start");
    }
  });

  it("explains what is and isn't done with Discogs data", () => {
    render(<LandingPage discogsStartHref="/auth/discogs/start" />);

    const weDo = screen.getByText("What we do with your Discogs data").parentElement!;
    expect(within(weDo).getAllByRole("listitem").length).toBeGreaterThan(0);
    expect(within(weDo).getByText(/Delete my account/)).toBeInTheDocument();

    const weDont = screen.getByText("What we don't do").parentElement!;
    expect(within(weDont).getByText(/Change anything in your Discogs account/)).toBeInTheDocument();
    expect(within(weDont).getByText(/See your Discogs password/)).toBeInTheDocument();
  });
});

describe("App when not connected", () => {
  it("shows the landing page instead of the records view", async () => {
    vi.spyOn(api, "me").mockRejectedValue(new Error("/api/me failed: 401"));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={qc}>
        <App />
      </QueryClientProvider>,
    );

    expect(
      await screen.findByRole("heading", { name: /Keep track of the records you actually play/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Delete my account")).not.toBeInTheDocument();
  });
});
