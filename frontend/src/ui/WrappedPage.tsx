import { useCallback, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, type WrappedRecord, type WrappedReport } from "../utils/api";
import { ShareImageDialog } from "./ShareImageDialog";
import { defaultWrappedYear, hourPersona, isWrappedSeason, plural, wrappedShareText, yearOverYear } from "../utils/wrapped";

function navigate(to: string) {
  window.location.hash = to.startsWith("#") ? to : `#${to}`;
}

function localTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

// ── Formatting ──────────────────────────────────────────────────────────────

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function argmax(xs: number[]): number {
  let best = 0;
  xs.forEach((x, i) => {
    if (x > xs[best]) best = i;
  });
  return best;
}

function formatHour(h: number): string {
  const suffix = h < 12 ? "am" : "pm";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${suffix}`;
}

function formatDay(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
}


// ── Building blocks ─────────────────────────────────────────────────────────

function Card(props: { gradient: string; children: ReactNode; label?: string }) {
  return (
    <section
      aria-label={props.label}
      className={`relative overflow-hidden rounded-2xl bg-gradient-to-br p-6 text-white shadow-lg shadow-black/20 sm:p-10 ${props.gradient}`}
    >
      {props.children}
    </section>
  );
}

function Kicker(props: { children: ReactNode }) {
  return <div className="text-xs font-semibold uppercase tracking-[0.2em] text-white/70">{props.children}</div>;
}

function Art(props: { record: WrappedRecord; className: string }) {
  return props.record.thumb_url ? (
    <img src={props.record.thumb_url} alt="" className={`${props.className} rounded-md object-cover shadow-lg shadow-black/30`} />
  ) : (
    <div className={`${props.className} rounded-md bg-black/25`} />
  );
}

function Bars(props: { values: number[]; labels: string[]; highlight: number; height?: number; labelEvery?: number; title: string }) {
  const max = Math.max(...props.values, 1);
  const every = props.labelEvery ?? 1;
  return (
    <div role="img" aria-label={props.title}>
      <div className="flex items-end gap-1" style={{ height: props.height ?? 120 }}>
        {props.values.map((v, i) => (
          <div key={i} className="group relative h-full flex-1">
            <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded bg-black/80 px-2 py-0.5 text-xs group-hover:block">
              {props.labels[i]}: {v}
            </div>
            <div
              className={`absolute bottom-0 left-0 right-0 rounded-t ${i === props.highlight ? "bg-white" : "bg-white/35"}`}
              style={{ height: `${v > 0 ? Math.max((v / max) * 100, 3) : 0}%` }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-1">
        {props.labels.map((l, i) => (
          <div key={i} className="min-w-0 flex-1 truncate text-center text-[10px] text-white/70">
            {i % every === 0 ? l : ""}
          </div>
        ))}
      </div>
    </div>
  );
}

function BigStat(props: { value: string; label: string }) {
  return (
    <div>
      <div className="text-4xl font-black tracking-tight sm:text-5xl">{props.value}</div>
      <div className="mt-1 text-sm text-white/80">{props.label}</div>
    </div>
  );
}

// ── Cards ───────────────────────────────────────────────────────────────────

function IntroCard({ d }: { d: WrappedReport }) {
  const yoy = yearOverYear(d.total_spins, d.previous_year_spins, d.year - 1);
  return (
    <Card gradient="from-rose-600 via-red-600 to-orange-500" label="Total spins">
      <svg
        aria-hidden
        viewBox="0 0 100 100"
        className="absolute -right-16 -top-16 h-64 w-64 animate-[spin_8s_linear_infinite] opacity-25 sm:h-80 sm:w-80"
      >
        <circle cx="50" cy="50" r="49" fill="black" />
        {[44, 38, 32].map((r) => (
          <circle key={r} cx="50" cy="50" r={r} fill="none" stroke="white" strokeOpacity="0.25" strokeWidth="0.6" />
        ))}
        <circle cx="50" cy="50" r="18" fill="white" fillOpacity="0.9" />
        <circle cx="50" cy="50" r="3" fill="black" />
      </svg>
      <Kicker>Your {d.year} in wax</Kicker>
      <div className="relative mt-8 text-7xl font-black tracking-tight sm:text-8xl">{d.total_spins.toLocaleString()}</div>
      <div className="relative mt-2 text-xl font-semibold">times you dropped the needle</div>
      {yoy ? (
        <div className="relative mt-4 inline-block rounded-full bg-black/20 px-3 py-1 text-sm font-medium">{yoy}</div>
      ) : null}
    </Card>
  );
}

function ReachCard({ d }: { d: WrappedReport }) {
  return (
    <Card gradient="from-indigo-700 via-violet-700 to-fuchsia-600" label="Records and artists">
      <Kicker>How far you dug</Kicker>
      <div className="mt-6 grid grid-cols-2 gap-6">
        <BigStat value={d.unique_records.toLocaleString()} label="different records" />
        <BigStat value={d.unique_artists.toLocaleString()} label="different artists" />
        <BigStat value={`${Math.round(d.coverage_pct)}%`} label={`of your ${plural(d.collection_size, "record")} got played`} />
        <BigStat value={d.new_to_rotation.toLocaleString()} label="records spun for the very first time" />
      </div>
      <div className="mt-6 h-2 w-full overflow-hidden rounded-full bg-black/25">
        <div className="h-full rounded-full bg-white" style={{ width: `${Math.min(d.coverage_pct, 100)}%` }} />
      </div>
    </Card>
  );
}

function TopRecordCard({ d }: { d: WrappedReport }) {
  const [top, ...rest] = d.top_records;
  if (!top) return null;
  return (
    <Card gradient="from-emerald-600 via-teal-700 to-cyan-900" label="Top records">
      <Kicker>Your record of the year</Kicker>
      <button
        type="button"
        className="mt-6 flex w-full flex-col items-start gap-5 text-left sm:flex-row sm:items-end"
        onClick={() => navigate(`/records/${top.id}`)}
      >
        <Art record={top} className="h-40 w-40 shrink-0 sm:h-48 sm:w-48" />
        <div className="min-w-0">
          <div className="text-3xl font-black leading-tight sm:text-4xl">{top.title}</div>
          <div className="mt-1 text-lg text-white/85">{top.artist}</div>
          <div className="mt-3 inline-block rounded-full bg-black/25 px-3 py-1 text-sm font-semibold">
            {plural(top.spin_count, "spin")}
          </div>
        </div>
      </button>
      {rest.length ? (
        <ol className="mt-8 space-y-2" start={2}>
          {rest.map((r, i) => (
            <li key={r.id}>
              <button
                type="button"
                className="flex w-full items-center gap-3 rounded-md p-1 text-left hover:bg-white/10"
                onClick={() => navigate(`/records/${r.id}`)}
              >
                <span className="w-6 shrink-0 text-right text-lg font-black text-white/60">{i + 2}</span>
                <Art record={r} className="h-10 w-10 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{r.title}</span>
                  <span className="block truncate text-sm text-white/75">{r.artist}</span>
                </span>
                <span className="shrink-0 text-sm text-white/80">{r.spin_count}</span>
              </button>
            </li>
          ))}
        </ol>
      ) : null}
    </Card>
  );
}

function TopArtistsCard({ d }: { d: WrappedReport }) {
  const [top, ...rest] = d.top_artists;
  if (!top) return null;
  const max = top.spin_count;
  return (
    <Card gradient="from-amber-400 via-orange-500 to-pink-600" label="Top artists">
      <Kicker>Your top artist</Kicker>
      <div className="mt-6 text-5xl font-black leading-none tracking-tight sm:text-6xl">{top.artist}</div>
      <div className="mt-3 text-lg text-white/90">
        {plural(top.spin_count, "spin")} across {plural(top.record_count, "record")}
      </div>
      {rest.length ? (
        <ol className="mt-8 space-y-3">
          {rest.map((a, i) => (
            <li key={a.artist} className="flex items-center gap-3">
              <span className="w-6 shrink-0 text-right text-lg font-black text-white/70">{i + 2}</span>
              <div className="min-w-0 flex-1">
                <div className="flex justify-between gap-2 text-sm">
                  <span className="truncate font-semibold">{a.artist}</span>
                  <span className="shrink-0 text-white/85">{a.spin_count}</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-black/20">
                  <div className="h-full rounded-full bg-white" style={{ width: `${(a.spin_count / max) * 100}%` }} />
                </div>
              </div>
            </li>
          ))}
        </ol>
      ) : null}
    </Card>
  );
}

function RhythmCard({ d }: { d: WrappedReport }) {
  const peakMonth = argmax(d.by_month);
  const peakDay = argmax(d.by_weekday);
  const peakHour = argmax(d.by_hour);
  return (
    <Card gradient="from-sky-600 via-blue-700 to-indigo-900" label="Listening rhythm">
      <Kicker>Your listening rhythm</Kicker>
      <div className="mt-6 text-3xl font-black sm:text-4xl">{hourPersona(peakHour)}</div>
      <div className="mt-2 text-white/85">
        Most spins around <strong>{formatHour(peakHour)}</strong>, on <strong>{WEEKDAYS[peakDay]}s</strong>, and in{" "}
        <strong>{new Date(2000, peakMonth, 1).toLocaleDateString(undefined, { month: "long" })}</strong>.
      </div>

      <div className="mt-8 grid gap-8 sm:grid-cols-2">
        <div>
          <div className="mb-2 text-sm font-semibold text-white/80">By month</div>
          <Bars title="Spins by month" values={d.by_month} labels={MONTHS} highlight={peakMonth} labelEvery={2} />
        </div>
        <div>
          <div className="mb-2 text-sm font-semibold text-white/80">By day of week</div>
          <Bars title="Spins by day of week" values={d.by_weekday} labels={WEEKDAYS.map((w) => w.slice(0, 3))} highlight={peakDay} />
        </div>
      </div>
      <div className="mt-8">
        <div className="mb-2 text-sm font-semibold text-white/80">By hour of day</div>
        <Bars
          title="Spins by hour of day"
          values={d.by_hour}
          labels={d.by_hour.map((_, h) => formatHour(h))}
          highlight={peakHour}
          height={80}
          labelEvery={6}
        />
      </div>
    </Card>
  );
}

function DecadesCard({ d }: { d: WrappedReport }) {
  if (!d.by_decade.length) return null;
  const total = d.by_decade.reduce((s, x) => s + x.spin_count, 0);
  const top = d.by_decade.reduce((a, b) => (b.spin_count > a.spin_count ? b : a));
  return (
    <Card gradient="from-fuchsia-700 via-purple-800 to-slate-900" label="Decades">
      <Kicker>Where your ears lived</Kicker>
      <div className="mt-6 text-6xl font-black sm:text-7xl">The {String(top.decade).slice(2)}s</div>
      <div className="mt-2 text-white/85">
        {Math.round((top.spin_count / total) * 100)}% of your spins were music from the {top.decade}s.
      </div>
      <ul className="mt-8 space-y-2">
        {d.by_decade.map((x) => (
          <li key={x.decade} className="flex items-center gap-3 text-sm">
            <span className="w-12 shrink-0 font-semibold">{x.decade}s</span>
            <div className="h-3 flex-1 overflow-hidden rounded-full bg-black/25">
              <div
                className={`h-full rounded-full ${x.decade === top.decade ? "bg-white" : "bg-white/50"}`}
                style={{ width: `${(x.spin_count / top.spin_count) * 100}%` }}
              />
            </div>
            <span className="w-10 shrink-0 text-right text-white/80">{x.spin_count}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function MomentsCard({ d }: { d: WrappedReport }) {
  return (
    <Card gradient="from-zinc-800 via-zinc-900 to-black" label="Moments">
      <Kicker>Moments</Kicker>
      <div className="mt-6 grid gap-6 sm:grid-cols-2">
        <BigStat value={plural(d.active_days, "day")} label="with at least one spin" />
        <BigStat value={plural(d.longest_streak_days, "day")} label="longest listening streak" />
        {d.busiest_day ? (
          <BigStat value={plural(d.busiest_day.spin_count, "spin")} label={`on your biggest day, ${formatDay(d.busiest_day.date)}`} />
        ) : null}
        {d.top_labels[0] ? <BigStat value={d.top_labels[0].label} label="label you spun the most" /> : null}
      </div>
      {d.first_spin ? (
        <button
          type="button"
          className="mt-8 flex w-full items-center gap-4 rounded-lg bg-white/5 p-3 text-left hover:bg-white/10"
          onClick={() => navigate(`/records/${d.first_spin!.record.id}`)}
        >
          <Art record={d.first_spin.record} className="h-14 w-14 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs uppercase tracking-wider text-white/60">
              First spin of {d.year} · {new Date(d.first_spin.spun_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
            </div>
            <div className="truncate font-semibold">{d.first_spin.record.title}</div>
            <div className="truncate text-sm text-white/70">{d.first_spin.record.artist}</div>
          </div>
        </button>
      ) : null}
    </Card>
  );
}

function OutroCard({ d, onCreateImage }: { d: WrappedReport; onCreateImage: () => void }) {
  const [status, setStatus] = useState<string | null>(null);
  async function share() {
    const text = wrappedShareText(d);
    try {
      if (navigator.share) {
        await navigator.share({ title: `My ${d.year} on vinyl`, text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setStatus("Copied to clipboard");
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") setStatus("Couldn't share");
    }
  }
  return (
    <Card gradient="from-red-600 via-rose-700 to-zinc-900" label="Share">
      <div className="text-3xl font-black sm:text-4xl">That's a wrap on {d.year}.</div>
      <div className="mt-2 text-white/85">Thanks for keeping the turntable warm. Here's to more spins next year.</div>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="rounded-full bg-white px-5 py-2 text-sm font-bold text-zinc-900 hover:bg-zinc-100"
          onClick={onCreateImage}
        >
          Share image
        </button>
        <button
          type="button"
          className="rounded-full border border-white/40 px-5 py-2 text-sm font-semibold text-white hover:bg-white/10"
          onClick={share}
        >
          Share as text
        </button>
        {status ? <span className="text-sm text-white/80">{status}</span> : null}
      </div>
    </Card>
  );
}

// ── Page ────────────────────────────────────────────────────────────────────

function YearPicker(props: { year: number; years: number[] }) {
  const years = Array.from(new Set([...props.years, props.year])).sort((a, b) => b - a);
  if (years.length < 2) return null;
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label="Year">
      {years.map((y) => (
        <button
          key={y}
          type="button"
          aria-pressed={y === props.year}
          className={`rounded-full px-3 py-1 text-sm font-medium transition-colors ${
            y === props.year
              ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900"
              : "text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/[0.06]"
          }`}
          onClick={() => navigate(`/wrapped/${y}`)}
        >
          {y}
        </button>
      ))}
    </div>
  );
}

export function WrappedPage(props: { year: number }) {
  const tz = localTimeZone();
  const q = useQuery({
    queryKey: ["wrapped", props.year, tz],
    queryFn: () => api.wrapped(props.year, tz),
  });
  const d = q.data;
  const [imageOpen, setImageOpen] = useState(false);
  const closeImage = useCallback(() => setImageOpen(false), []);
  const hasSpins = !!d && d.total_spins > 0;

  return (
    <div className="mt-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{props.year} Wrapped</h1>
        <div className="flex flex-wrap items-center gap-3">
          {d ? <YearPicker year={props.year} years={d.available_years} /> : null}
          {hasSpins ? (
            <button
              type="button"
              className="rounded-full bg-red-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-red-500"
              onClick={() => setImageOpen(true)}
            >
              Share image
            </button>
          ) : null}
        </div>
      </div>

      {q.isLoading ? (
        <div className="space-y-5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-64 animate-pulse rounded-2xl bg-zinc-100 dark:bg-white/[0.04]" />
          ))}
        </div>
      ) : q.isError ? (
        <div className="text-sm text-red-400">{String(q.error)}</div>
      ) : d && d.total_spins === 0 ? (
        <div className="rounded-2xl border border-zinc-200 p-8 text-center dark:border-white/10">
          <div className="text-lg font-semibold">No spins logged in {d.year}</div>
          <div className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            {d.available_years.length
              ? "Pick another year above, or log some spins and check back."
              : "Log a spin from any record page and your year in review will start filling in."}
          </div>
        </div>
      ) : d ? (
        <>
          <IntroCard d={d} />
          <ReachCard d={d} />
          <TopRecordCard d={d} />
          <TopArtistsCard d={d} />
          <RhythmCard d={d} />
          <DecadesCard d={d} />
          <MomentsCard d={d} />
          <OutroCard d={d} onCreateImage={() => setImageOpen(true)} />
        </>
      ) : null}
      {imageOpen && d ? <ShareImageDialog report={d} onClose={closeImage} /> : null}
    </div>
  );
}

/** Seasonal promo shown on the records page in December and January. */
export function WrappedBanner(props: { now?: Date }) {
  const now = props.now ?? new Date();
  if (!isWrappedSeason(now)) return null;
  const year = defaultWrappedYear(now);
  return (
    <button
      type="button"
      className="mt-6 flex w-full items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-rose-600 via-red-600 to-orange-500 px-5 py-4 text-left text-white shadow-lg shadow-black/20 hover:brightness-110"
      onClick={() => navigate(`/wrapped/${year}`)}
    >
      <div>
        <div className="text-xs font-semibold uppercase tracking-[0.2em] text-white/75">Year in review</div>
        <div className="text-lg font-bold">Your {year} Wrapped is here</div>
      </div>
      <span className="shrink-0 rounded-full bg-white px-4 py-1.5 text-sm font-bold text-zinc-900">See it →</span>
    </button>
  );
}
