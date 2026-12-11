import type { WrappedReport } from "./api";

// ── Season helpers ──────────────────────────────────────────────────────────

/** Wrapped is promoted from December 1 through January 31. */
export function isWrappedSeason(now: Date = new Date()): boolean {
  const m = now.getMonth();
  return m === 11 || m === 0;
}

/** In December the current year is "the year"; any other time it's the last full year. */
export function defaultWrappedYear(now: Date = new Date()): number {
  return now.getMonth() === 11 ? now.getFullYear() : now.getFullYear() - 1;
}

/** Reads the year out of `/wrapped/2025`, falling back to the season default. */
export function wrappedYearFromPath(path: string, now: Date = new Date()): number {
  const m = /^\/wrapped\/(\d{4})$/.exec(path);
  return m ? Number(m[1]) : defaultWrappedYear(now);
}

export function plural(n: number, one: string, many = `${one}s`) {
  return `${n.toLocaleString()} ${n === 1 ? one : many}`;
}

/** e.g. "+42% vs 2024", or null when there's nothing to compare. */
export function yearOverYear(current: number, previous: number, prevYear: number): string | null {
  if (previous <= 0) return null;
  const pct = Math.round(((current - previous) / previous) * 100);
  if (pct === 0) return `Same as ${prevYear}`;
  return `${pct > 0 ? "+" : ""}${pct}% vs ${prevYear}`;
}

export function wrappedShareText(d: WrappedReport): string {
  const lines = [`My ${d.year} on vinyl 🎶`, `${plural(d.total_spins, "spin")} across ${plural(d.unique_records, "record")}.`];
  if (d.top_records[0]) lines.push(`Top record: ${d.top_records[0].artist} — ${d.top_records[0].title}`);
  if (d.top_artists[0]) lines.push(`Top artist: ${d.top_artists[0].artist}`);
  return lines.join("\n");
}

export function hourPersona(h: number): string {
  if (h >= 5 && h < 12) return "Morning spinner";
  if (h >= 12 && h < 17) return "Afternoon listener";
  if (h >= 17 && h < 22) return "Evening session regular";
  return "Late-night needle dropper";
}
