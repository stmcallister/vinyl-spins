import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { api, type WrappedReport } from "../utils/api";
import { defaultWrappedYear, isWrappedSeason, wrappedYearFromPath, yearOverYear } from "../utils/wrapped";
import { WrappedBanner, WrappedPage } from "./WrappedPage";

function report(over: Partial<WrappedReport> = {}): WrappedReport {
  const by_hour = Array(24).fill(0);
  by_hour[21] = 5;
  const by_weekday = [0, 0, 0, 0, 0, 0, 6];
  const by_month = Array(12).fill(0);
  by_month[2] = 4;
  by_month[10] = 3;
  return {
    year: 2026,
    timezone: "America/Los_Angeles",
    available_years: [2026, 2025],
    total_spins: 7,
    previous_year_spins: 5,
    unique_records: 3,
    unique_artists: 2,
    collection_size: 10,
    coverage_pct: 30,
    active_days: 4,
    longest_streak_days: 2,
    new_to_rotation: 1,
    busiest_day: { date: "2026-03-12", spin_count: 3 },
    first_spin: {
      spun_at: "2026-01-02T20:00:00Z",
      record: { id: "r2", title: "Court and Spark", artist: "Joni Mitchell", spin_count: 0 },
    },
    top_records: [
      { id: "r1", title: "Blue", artist: "Joni Mitchell", spin_count: 4 },
      { id: "r2", title: "Court and Spark", artist: "Joni Mitchell", spin_count: 2 },
      { id: "r3", title: "Kind of Blue", artist: "Miles Davis", spin_count: 1 },
    ],
    top_artists: [
      { artist: "Joni Mitchell", spin_count: 6, record_count: 2 },
      { artist: "Miles Davis", spin_count: 1, record_count: 1 },
    ],
    top_labels: [{ label: "Reprise", spin_count: 4 }],
    by_decade: [
      { decade: 1950, spin_count: 1 },
      { decade: 1970, spin_count: 6 },
    ],
    by_month,
    by_weekday,
    by_hour,
    ...over,
  };
}

function renderPage(year = 2026) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <WrappedPage year={year} />
    </QueryClientProvider>,
  );
}

describe("wrapped season helpers", () => {
  it("is in season in December and January only", () => {
    expect(isWrappedSeason(new Date(2026, 11, 1))).toBe(true);
    expect(isWrappedSeason(new Date(2027, 0, 31))).toBe(true);
    expect(isWrappedSeason(new Date(2026, 10, 30))).toBe(false);
    expect(isWrappedSeason(new Date(2027, 1, 1))).toBe(false);
  });

  it("defaults to the current year in December and the last full year otherwise", () => {
    expect(defaultWrappedYear(new Date(2026, 11, 11))).toBe(2026);
    expect(defaultWrappedYear(new Date(2027, 0, 5))).toBe(2026);
    expect(defaultWrappedYear(new Date(2027, 6, 5))).toBe(2026);
  });

  it("reads the year from the route", () => {
    expect(wrappedYearFromPath("/wrapped/2023")).toBe(2023);
    expect(wrappedYearFromPath("/wrapped", new Date(2026, 11, 11))).toBe(2026);
    expect(wrappedYearFromPath("/wrapped/nope", new Date(2026, 11, 11))).toBe(2026);
  });

  it("describes the year-over-year change", () => {
    expect(yearOverYear(7, 5, 2025)).toBe("+40% vs 2025");
    expect(yearOverYear(5, 10, 2025)).toBe("-50% vs 2025");
    expect(yearOverYear(5, 5, 2025)).toBe("Same as 2025");
    expect(yearOverYear(5, 0, 2025)).toBeNull();
  });
});

describe("WrappedPage", () => {
  it("requests the year in the browser's time zone and shows the highlights", async () => {
    const spy = vi.spyOn(api, "wrapped").mockResolvedValue(report());
    renderPage(2026);

    const intro = await screen.findByRole("region", { name: "Total spins" });
    expect(within(intro).getByText("7")).toBeInTheDocument();
    expect(within(intro).getByText("+40% vs 2025")).toBeInTheDocument();
    expect(spy).toHaveBeenCalledWith(2026, Intl.DateTimeFormat().resolvedOptions().timeZone);

    const top = screen.getByRole("region", { name: "Top records" });
    expect(within(top).getByText("Blue")).toBeInTheDocument();
    expect(within(top).getByText("4 spins")).toBeInTheDocument();

    const artists = screen.getByRole("region", { name: "Top artists" });
    expect(within(artists).getByText("Joni Mitchell")).toBeInTheDocument();

    const rhythm = screen.getByRole("region", { name: "Listening rhythm" });
    expect(within(rhythm).getByText("Evening session regular")).toBeInTheDocument();
    expect(within(rhythm).getByText("Saturdays")).toBeInTheDocument();

    expect(screen.getByRole("region", { name: "Decades" })).toHaveTextContent("The 70s");
    expect(screen.getByRole("region", { name: "Moments" })).toHaveTextContent("Reprise");
  });

  it("switches years from the picker", async () => {
    vi.spyOn(api, "wrapped").mockResolvedValue(report());
    renderPage(2026);

    await userEvent.click(await screen.findByRole("button", { name: "2025" }));
    expect(window.location.hash).toBe("#/wrapped/2025");
  });

  it("shows an empty state for a year without spins", async () => {
    vi.spyOn(api, "wrapped").mockResolvedValue(
      report({ total_spins: 0, top_records: [], top_artists: [], by_decade: [], available_years: [2025] }),
    );
    renderPage(2026);

    expect(await screen.findByText("No spins logged in 2026")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Total spins" })).not.toBeInTheDocument();
  });

  it("copies a summary when the Web Share API isn't available", async () => {
    vi.spyOn(api, "wrapped").mockResolvedValue(report());
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    renderPage(2026);

    await user.click(await screen.findByRole("button", { name: "Share my year" }));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("Top record: Joni Mitchell — Blue"));
    expect(await screen.findByText("Copied to clipboard")).toBeInTheDocument();
  });
});

describe("WrappedBanner", () => {
  it("links to the year's Wrapped in season", async () => {
    render(<WrappedBanner now={new Date(2026, 11, 11)} />);
    await userEvent.click(screen.getByRole("button", { name: /Your 2026 Wrapped is here/ }));
    expect(window.location.hash).toBe("#/wrapped/2026");
  });

  it("stays hidden out of season", () => {
    const { container } = render(<WrappedBanner now={new Date(2026, 5, 1)} />);
    expect(container).toBeEmptyDOMElement();
  });
});
