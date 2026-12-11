import { useCallback, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../utils/api";
import { ReportsPage } from "./ReportsPage";
import { WrappedBanner, WrappedPage } from "./WrappedPage";
import { wrappedYearFromPath } from "../utils/wrapped";

function useDarkMode(): [boolean, () => void] {
  const [dark, setDark] = useState<boolean>(() => {
    const stored = localStorage.getItem("vs-theme");
    return stored ? stored === "dark" : true;
  });

  useEffect(() => {
    if (dark) {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
    localStorage.setItem("vs-theme", dark ? "dark" : "light");
  }, [dark]);

  const toggle = useCallback(() => setDark((d) => !d), []);
  return [dark, toggle];
}

function VinylIcon(props: { className?: string }) {
  return (
    <svg className={props.className} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
      {/* Dark mode flips the record to a light silver so it stands out against the dark background. */}
      <circle cx="12" cy="12" r="11" className="fill-zinc-900 dark:fill-zinc-300" />
      <circle cx="12" cy="12" r="10" fill="none" className="stroke-zinc-800 dark:stroke-zinc-400" strokeWidth="0.6" />
      <circle cx="12" cy="12" r="8.5" fill="none" className="stroke-zinc-800 dark:stroke-zinc-400" strokeWidth="0.6" />
      <circle cx="12" cy="12" r="7" fill="none" className="stroke-zinc-800 dark:stroke-zinc-400" strokeWidth="0.6" />
      <circle cx="12" cy="12" r="5.5" fill="#e63946" />
      <circle cx="12" cy="12" r="1.5" className="fill-zinc-900 dark:fill-zinc-950" />
    </svg>
  );
}

function useHashPath(): string {
  const [path, setPath] = useState(() => window.location.hash.replace(/^#/, "") || "/");
  useEffect(() => {
    const onChange = () => setPath(window.location.hash.replace(/^#/, "") || "/");
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return path;
}

function navigate(to: string) {
  window.location.hash = to.startsWith("#") ? to : `#${to}`;
}

function NavLink(props: { active: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      className={`underline decoration-white/25 underline-offset-2 hover:text-white dark:hover:text-white ${
        props.active
          ? "text-zinc-900 dark:text-white font-medium"
          : "text-zinc-500 dark:text-zinc-200"
      }`}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

function ApiHealthPage(props: { apiUrl: string }) {
  const health = useQuery({
    queryKey: ["healthz"],
    queryFn: api.healthz,
    retry: false,
  });

  const badge =
    health.isLoading
      ? { label: "Checking…", cls: "border-amber-500/30 bg-amber-500/10 text-amber-200" }
      : health.isError
        ? { label: "Error", cls: "border-red-500/30 bg-red-500/10 text-red-200" }
        : { label: "OK", cls: "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" };

  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.04] p-4 shadow-sm shadow-black/20">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-medium">API health</div>
          <div className="mt-1 text-xs text-zinc-400">
            Checking <span className="font-mono">{props.apiUrl}</span>
          </div>
        </div>
        <div className={`shrink-0 rounded-full border px-2 py-1 text-xs font-medium ${badge.cls}`}>{badge.label}</div>
      </div>

      <div className="mt-3 rounded-md border border-white/10 bg-black/20 p-3 text-sm text-zinc-200">
        {health.isLoading ? "checking…" : health.isError ? "error" : health.data}
      </div>

      {health.isError ? (
        <div className="mt-3 text-sm text-red-200">
          Make sure the Go API is running on <span className="font-medium">{props.apiUrl}</span>.
        </div>
      ) : null}
    </div>
  );
}

export function App() {
  const qc = useQueryClient();
  const path = useHashPath();
  const [isDark, toggleDark] = useDarkMode();

  const tagApi = api as typeof api & {
    updateTag: (tagID: string, input: { name: string }) => Promise<{ id: string; name: string }>;
    deleteTag: (tagID: string) => Promise<void>;
  };

  const apiUrl =
    (import.meta.env.VITE_API_URL as string | undefined) ??
    (import.meta.env.PROD ? "" : "http://localhost:8080");
  const discogsStartHref = import.meta.env.PROD ? "/auth/discogs/start" : `${apiUrl}/auth/discogs/start`;

  const me = useQuery({
    queryKey: ["me"],
    queryFn: api.me,
    retry: false,
  });

  const tags = useQuery({
    queryKey: ["tags"],
    queryFn: api.tags,
    enabled: me.isSuccess,
  });

  const syncRecords = useMutation({
    mutationFn: api.syncRecords,
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ["records"] })]);
    },
  });

  const createTag = useMutation({
    mutationFn: api.createTag,
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ["tags"] })]);
    },
  });

  const updateTag = useMutation({
    mutationFn: async (input: { tagID: string; name: string }) => {
      return await tagApi.updateTag(input.tagID, { name: input.name });
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["tags"] }),
        qc.invalidateQueries({ queryKey: ["records"] }),
        qc.invalidateQueries({ queryKey: ["recordDetail"] }),
      ]);
    },
  });

  const deleteTag = useMutation({
    mutationFn: async (tagID: string) => {
      await tagApi.deleteTag(tagID);
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["tags"] }),
        qc.invalidateQueries({ queryKey: ["records"] }),
        qc.invalidateQueries({ queryKey: ["recordDetail"] }),
      ]);
    },
  });

  const addRecordTag = useMutation({
    mutationFn: async (input: { recordID: string; tag_id?: string; name?: string }) => {
      await api.addRecordTag(input.recordID, { tag_id: input.tag_id, name: input.name });
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["records"] }),
        qc.invalidateQueries({ queryKey: ["tags"] }),
      ]);
    },
  });

  const removeRecordTag = useMutation({
    mutationFn: async (input: { recordID: string; tagID: string }) => {
      await api.removeRecordTag(input.recordID, input.tagID);
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["records"] }),
        qc.invalidateQueries({ queryKey: ["tags"] }),
      ]);
    },
  });

  const createSpin = useMutation({
    mutationFn: api.createSpin,
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["spins"] }),
        qc.invalidateQueries({ queryKey: ["records"] }),
        qc.invalidateQueries({ queryKey: ["recordDetail"] }),
      ]);
    },
  });

  const deleteSpin = useMutation({
    mutationFn: api.deleteSpin,
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["spins"] }),
        qc.invalidateQueries({ queryKey: ["records"] }),
        qc.invalidateQueries({ queryKey: ["recordDetail"] }),
      ]);
    },
  });

  const logout = useMutation({
    mutationFn: api.logout,
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["me"] }),
        qc.invalidateQueries({ queryKey: ["albums"] }),
        qc.invalidateQueries({ queryKey: ["tags"] }),
        qc.invalidateQueries({ queryKey: ["spins"] }),
      ]);
    },
  });

  const pickTop = useMutation({
    mutationFn: () => api.pickRecord(),
    onSuccess: (a) => navigate(`/records/${a.id}`),
  });

  const nav = (
    <nav className="mt-2 flex flex-wrap items-center gap-3 text-sm">
      <NavLink active={path === "/"} onClick={() => navigate("/")}>
        Records
      </NavLink>
      <NavLink active={path === "/spins"} onClick={() => navigate("/spins")}>
        Spins
      </NavLink>
      <NavLink active={path === "/tags"} onClick={() => navigate("/tags")}>
        Tags
      </NavLink>
      <NavLink active={path === "/reports"} onClick={() => navigate("/reports")}>
        Reports
      </NavLink>
      <NavLink active={path === "/wrapped" || path.startsWith("/wrapped/")} onClick={() => navigate("/wrapped")}>
        Wrapped
      </NavLink>
      <NavLink active={path === "/import"} onClick={() => navigate("/import")}>
        Import
      </NavLink>
      <NavLink active={path === "/api-health"} onClick={() => navigate("/api-health")}>
        API Health
      </NavLink>
      {me.data?.is_admin ? (
        <NavLink active={path === "/admin"} onClick={() => navigate("/admin")}>
          Admin
        </NavLink>
      ) : null}
      <button
        type="button"
        className="ml-1 rounded-md border border-sky-200 bg-sky-50 px-3 py-1.5 text-sm font-medium text-sky-700 hover:bg-sky-100 disabled:opacity-50 dark:border-white/10 dark:bg-sky-500/10 dark:text-sky-100 dark:hover:bg-sky-500/15"
        onClick={() => pickTop.mutate()}
        disabled={pickTop.isPending}
        title="Pick a weighted random record"
      >
        {pickTop.isPending ? "Picking…" : "Pick random"}
      </button>
    </nav>
  );

  const tagOptions = useMemo(() => tags.data ?? [], [tags.data]);

  return (
    <div className="min-h-dvh bg-gradient-to-b from-zinc-50 to-white text-zinc-900 dark:from-zinc-950 dark:via-slate-950 dark:to-slate-900 dark:text-zinc-50">
      <header className="border-b border-zinc-200 bg-white/90 backdrop-blur-sm dark:border-white/10 dark:bg-black/20">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-4">
          <div>
            <div className="flex items-center gap-2">
              <VinylIcon className="h-7 w-7 shrink-0" />
              <div className="text-lg font-semibold">Vinyl Spins</div>
            </div>
            <div className="mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">
              {me.isSuccess
                ? `Connected as ${me.data.discogs_username}`
                : "Connect Discogs to start syncing records"}
            </div>
            {me.isSuccess ? nav : null}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="rounded-md border border-zinc-200 bg-transparent px-2 py-2 text-zinc-500 hover:bg-zinc-100 dark:border-white/10 dark:text-zinc-400 dark:hover:bg-white/[0.06]"
              onClick={toggleDark}
              title={isDark ? "Switch to light mode" : "Switch to dark mode"}
            >
              {isDark ? (
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="5" />
                  <line x1="12" y1="1" x2="12" y2="3" />
                  <line x1="12" y1="21" x2="12" y2="23" />
                  <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                  <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                  <line x1="1" y1="12" x2="3" y2="12" />
                  <line x1="21" y1="12" x2="23" y2="12" />
                  <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
                  <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
                </svg>
              ) : (
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              )}
            </button>
            {me.isSuccess ? (
              <>
                <button
                  className="rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 dark:border-white/10 dark:bg-white/[0.03] dark:text-zinc-100 dark:hover:bg-white/[0.06]"
                  onClick={() => syncRecords.mutate()}
                  disabled={syncRecords.isPending}
                >
                  {syncRecords.isPending ? "Syncing…" : "Sync records"}
                </button>
                <button
                  className="rounded-md bg-zinc-800 px-3 py-2 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
                  onClick={() => logout.mutate()}
                  disabled={logout.isPending}
                >
                  Logout
                </button>
              </>
            ) : (
              <a
                className="rounded-md bg-zinc-800 px-3 py-2 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
                href={discogsStartHref}
              >
                Connect Discogs
              </a>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-6">
        {path === "/api-health" ? (
          <ApiHealthPage apiUrl={apiUrl} />
        ) : me.isSuccess ? (
          <>
            {path === "/" ? <WrappedBanner /> : null}
            <AppAuthed
              path={path}
              currentUserID={me.data.user_id}
              isAdmin={me.data.is_admin}
              tagOptions={tagOptions}
              createTag={createTag}
              updateTag={updateTag}
              deleteTag={deleteTag}
              addRecordTag={addRecordTag}
              removeRecordTag={removeRecordTag}
              createSpin={createSpin}
              deleteSpin={deleteSpin}
            />
            <DeleteAccountSection discogsUsername={me.data.discogs_username} />
          </>
        ) : me.isError ? (
          <LandingPage discogsStartHref={discogsStartHref} />
        ) : (
          <div className="mt-6 rounded-lg border border-zinc-200 bg-white p-4 text-sm text-zinc-600 shadow-sm dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-200">
            Loading session…
          </div>
        )}
      </main>
    </div>
  );
}

const landingFeatures = [
  {
    title: "Log every spin",
    body: "Record when you played an album, with an optional note about the pressing, the mood, or who you were listening with.",
  },
  {
    title: "Find what to play next",
    body: "A weighted random pick that leans toward records you haven't played in a while, so the whole shelf gets some love.",
  },
  {
    title: "Rediscover neglected records",
    body: "See the albums that have gone the longest without a spin, or that you've never played since adding them.",
  },
  {
    title: "Reports and tags",
    body: "Listening stats over time, plus your own tags for grouping records however you think about them.",
  },
];

const landingWeDo = [
  "Read your Discogs username so we know who you are and can sign you in.",
  "Read the releases in your Discogs collection: title, artist, label, year, format, and cover art.",
  "Keep a copy of that collection info so pages load quickly. It refreshes when you connect and whenever you click Sync records.",
  "Store your Discogs access token encrypted (AES-GCM), so syncing works without asking you to approve access again.",
  "Delete all of it, along with your spins and tags, whenever you choose Delete my account.",
];

const landingWeDont = [
  "Change anything in your Discogs account. We never add or remove records, edit folders, ratings, or notes, or touch your wantlist.",
  "See your Discogs password. You sign in on discogs.com and Discogs hands us a token.",
  "Use your marketplace orders, messages, inventory, or payment details.",
  "Sell, share, or advertise with your data.",
];

function LandingCheck(props: { ok: boolean }) {
  return props.ok ? (
    <svg className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  ) : (
    <svg className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

export function LandingPage(props: { discogsStartHref: string }) {
  const card = "rounded-lg border border-zinc-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-white/[0.04]";
  return (
    <div className="space-y-10 pb-8">
      <section className="pt-6 text-center sm:pt-10">
        <VinylIcon className="mx-auto h-16 w-16" />
        <h1 className="mt-5 text-3xl font-semibold tracking-tight sm:text-4xl">Keep track of the records you actually play.</h1>
        <p className="mx-auto mt-4 max-w-2xl text-base text-zinc-600 dark:text-zinc-300">
          Vinyl Spins is a listening log for your record collection. Bring in your collection from Discogs, log each spin, and
          rediscover the albums that have been sitting on the shelf too long.
        </p>
        <div className="mt-6 flex flex-col items-center gap-2">
          <a
            className="rounded-md bg-zinc-800 px-5 py-2.5 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
            href={props.discogsStartHref}
          >
            Connect with Discogs
          </a>
          <div className="text-xs text-zinc-500 dark:text-zinc-400">Read-only. We never change anything in your Discogs account.</div>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2">
        {landingFeatures.map((f) => (
          <div key={f.title} className={card}>
            <div className="font-medium">{f.title}</div>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">{f.body}</p>
          </div>
        ))}
      </section>

      <section>
        <h2 className="text-xl font-semibold">Why connect to Discogs?</h2>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">
          Your Discogs collection already lists what's on your shelf. Instead of making you type it all in again, Vinyl Spins
          reads it from Discogs, and the spins, notes, and tags you add are stored in Vinyl Spins. Here is exactly what that
          connection is used for.
        </p>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <div className={card}>
            <div className="font-medium">What we do with your Discogs data</div>
            <ul className="mt-3 space-y-2.5 text-sm text-zinc-700 dark:text-zinc-200">
              {landingWeDo.map((item) => (
                <li key={item} className="flex gap-2">
                  <LandingCheck ok />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className={card}>
            <div className="font-medium">What we don't do</div>
            <ul className="mt-3 space-y-2.5 text-sm text-zinc-700 dark:text-zinc-200">
              {landingWeDont.map((item) => (
                <li key={item} className="flex gap-2">
                  <LandingCheck ok={false} />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">
          A heads-up about the Discogs approval screen: Discogs doesn't let apps request narrower permissions, so the screen
          describes access to your account in general terms. Vinyl Spins only ever sends Discogs read requests for your
          identity, your collection, and public release details. You can revoke access at any time from your Discogs account
          settings.
        </p>
      </section>

      <section>
        <h2 className="text-xl font-semibold">How it works</h2>
        <ol className="mt-4 grid gap-3 sm:grid-cols-3">
          {[
            ["Connect", "You'll be sent to discogs.com to sign in and approve Vinyl Spins."],
            ["Sync", "We import your collection. Large collections can take a few minutes."],
            ["Spin", "Drop the needle, log the spin, and watch your listening history grow."],
          ].map(([title, body], i) => (
            <li key={title} className={card}>
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-800 text-xs font-semibold text-white dark:bg-zinc-100 dark:text-zinc-900">
                  {i + 1}
                </span>
                <span className="font-medium">{title}</span>
              </div>
              <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">{body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="text-center">
        <a
          className="inline-block rounded-md bg-zinc-800 px-5 py-2.5 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
          href={props.discogsStartHref}
        >
          Connect with Discogs
        </a>
        <p className="mt-6 text-xs text-zinc-500 dark:text-zinc-400">
          Vinyl Spins uses the Discogs API but is not affiliated with, sponsored, or endorsed by Discogs. Discogs is a trademark
          of Zink Media, LLC.
        </p>
      </section>
    </div>
  );
}

export function DeleteAccountSection(props: { discogsUsername: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");

  const deleteMe = useMutation({
    mutationFn: api.deleteMe,
    onSuccess: async () => {
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
      navigate("/");
      await qc.invalidateQueries({ queryKey: ["me"] });
    },
  });

  if (!open) {
    return (
      <div className="mt-10 border-t border-zinc-200 pt-4 text-right dark:border-white/10">
        <button
          type="button"
          className="text-xs text-zinc-500 underline decoration-zinc-300 underline-offset-2 hover:text-rose-600 dark:text-zinc-400 dark:decoration-zinc-600 dark:hover:text-rose-400"
          onClick={() => setOpen(true)}
        >
          Delete my account
        </button>
      </div>
    );
  }

  const confirmed = confirmText.trim() === props.discogsUsername;

  return (
    <div className="mt-10 rounded-lg border border-rose-300 bg-rose-50 p-4 shadow-sm dark:border-rose-500/30 dark:bg-rose-500/5">
      <div className="font-medium text-rose-800 dark:text-rose-200">Delete your Vinyl Spins account</div>
      <p className="mt-2 text-sm text-zinc-700 dark:text-zinc-300">
        This permanently deletes your Vinyl Spins account, including every spin, note, and tag, your synced collection
        data, and your stored Discogs access token. Your spins are also removed from our backups. It can't be
        undone. Nothing in your Discogs account is changed.
      </p>
      <p className="mt-2 text-sm text-zinc-700 dark:text-zinc-300">
        To also revoke Vinyl Spins' access on the Discogs side, remove it from your Discogs account settings.
      </p>
      <form
        className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center"
        onSubmit={(e) => {
          e.preventDefault();
          if (confirmed) deleteMe.mutate();
        }}
      >
        <label className="text-sm text-zinc-700 dark:text-zinc-300" htmlFor="delete-confirm">
          Type <span className="font-mono font-medium">{props.discogsUsername}</span> to confirm:
        </label>
        <input
          id="delete-confirm"
          className="rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-sm dark:border-white/15 dark:bg-black/20"
          value={confirmText}
          onChange={(e) => setConfirmText(e.target.value)}
          autoComplete="off"
          autoFocus
        />
        <div className="flex gap-2">
          <button
            type="submit"
            className="rounded-md bg-rose-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-50"
            disabled={!confirmed || deleteMe.isPending}
          >
            {deleteMe.isPending ? "Deleting…" : "Delete account"}
          </button>
          <button
            type="button"
            className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-100 dark:border-white/15 dark:text-zinc-200 dark:hover:bg-white/[0.06]"
            onClick={() => {
              setOpen(false);
              setConfirmText("");
            }}
            disabled={deleteMe.isPending}
          >
            Cancel
          </button>
        </div>
      </form>
      {deleteMe.isError ? <div className="mt-2 text-sm text-rose-700 dark:text-rose-300">{String(deleteMe.error)}</div> : null}
    </div>
  );
}

function AdminPage(props: { currentUserID: string }) {
  const qc = useQueryClient();

  const users = useQuery({
    queryKey: ["adminUsers"],
    queryFn: api.adminUsers,
  });

  const setStatus = useMutation({
    mutationFn: (input: { userID: string; status: "active" | "suspended" }) =>
      api.adminSetUserStatus(input.userID, input.status),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["adminUsers"] }),
  });

  const setAdmin = useMutation({
    mutationFn: (input: { userID: string; isAdmin: boolean }) =>
      api.adminSetUserAdmin(input.userID, input.isAdmin),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["adminUsers"] }),
  });

  return (
    <div className="mt-6 rounded-lg border border-red-500/20 bg-red-500/5 p-4 shadow-sm shadow-black/20">
      <div className="flex items-center justify-between gap-2">
        <div className="font-medium">Admin — Users</div>
        <div className="text-xs text-zinc-400">{users.data?.length ?? 0} users</div>
      </div>

      {users.isError ? <div className="mt-3 text-sm text-red-300">{String(users.error)}</div> : null}
      {users.isLoading ? <div className="mt-3 text-sm text-zinc-400">Loading…</div> : null}

      {setStatus.isError ? <div className="mt-2 text-sm text-red-300">{String(setStatus.error)}</div> : null}
      {setAdmin.isError ? <div className="mt-2 text-sm text-red-300">{String(setAdmin.error)}</div> : null}

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-white/10 text-left text-xs text-zinc-500">
              <th className="pb-2 pr-4 font-medium">Username</th>
              <th className="pb-2 pr-4 font-medium">Status</th>
              <th className="pb-2 pr-4 font-medium">Admin</th>
              <th className="pb-2 pr-4 font-medium">Records</th>
              <th className="pb-2 pr-4 font-medium">Spins</th>
              <th className="pb-2 pr-4 font-medium">Joined</th>
              <th className="pb-2 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {(users.data ?? []).map((u) => {
              const isSelf = u.id === props.currentUserID;
              return (
                <tr key={u.id} className="border-b border-white/5 last:border-0">
                  <td className="py-2 pr-4">
                    <span className="font-medium text-zinc-100">{u.discogs_username}</span>
                    {isSelf ? <span className="ml-1.5 text-xs text-zinc-500">(you)</span> : null}
                  </td>
                  <td className="py-2 pr-4">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        u.status === "active"
                          ? "bg-emerald-500/10 text-emerald-300"
                          : "bg-red-500/10 text-red-300"
                      }`}
                    >
                      {u.status}
                    </span>
                  </td>
                  <td className="py-2 pr-4 text-xs text-zinc-400">
                    {u.is_admin ? <span className="text-amber-300">Admin</span> : "—"}
                  </td>
                  <td className="py-2 pr-4 text-xs text-zinc-400">{u.record_count}</td>
                  <td className="py-2 pr-4 text-xs text-zinc-400">{u.spin_count}</td>
                  <td className="py-2 pr-4 text-xs text-zinc-500">
                    {new Date(u.created_at).toLocaleDateString()}
                  </td>
                  <td className="py-2">
                    <div className="flex flex-wrap gap-2">
                      {!isSelf && (
                        <button
                          type="button"
                          className="text-xs text-zinc-300 underline decoration-zinc-600 underline-offset-2 hover:text-white disabled:opacity-50"
                          disabled={setStatus.isPending}
                          onClick={() =>
                            setStatus.mutate({
                              userID: u.id,
                              status: u.status === "active" ? "suspended" : "active",
                            })
                          }
                        >
                          {u.status === "active" ? "Suspend" : "Unsuspend"}
                        </button>
                      )}
                      {!isSelf && (
                        <button
                          type="button"
                          className="text-xs text-zinc-300 underline decoration-zinc-600 underline-offset-2 hover:text-white disabled:opacity-50"
                          disabled={setAdmin.isPending}
                          onClick={() =>
                            setAdmin.mutate({ userID: u.id, isAdmin: !u.is_admin })
                          }
                        >
                          {u.is_admin ? "Remove admin" : "Make admin"}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AppAuthed(props: {
  path: string;
  currentUserID: string;
  isAdmin: boolean;
  tagOptions: Array<{ id: string; name: string; record_count: number }>;
  createTag: ReturnType<typeof useMutation<{ id: string; name: string }, Error, { name: string }, unknown>>;
  updateTag: ReturnType<typeof useMutation<{ id: string; name: string }, Error, { tagID: string; name: string }, unknown>>;
  deleteTag: ReturnType<typeof useMutation<void, Error, string, unknown>>;
  addRecordTag: ReturnType<typeof useMutation<void, Error, { recordID: string; tag_id?: string; name?: string }, unknown>>;
  removeRecordTag: ReturnType<typeof useMutation<void, Error, { recordID: string; tagID: string }, unknown>>;
  createSpin: ReturnType<typeof useMutation<{ id: string }, Error, { record_id: string; spun_at?: string; note?: string }, unknown>>;
  deleteSpin: ReturnType<typeof useMutation<void, Error, string, unknown>>;
}) {
  const qc = useQueryClient();

  const [search, setSearch] = useState("");
  const [artistFilter, setArtistFilter] = useState("");
  const [tagFilterIDs, setTagFilterIDs] = useState<string[]>([]);
  const [sort, setSort] = useState<"artist" | "title" | "spin_count" | "last_spun_at">("artist");
  const [order, setOrder] = useState<"asc" | "desc">("asc");

  const records = useQuery({
    queryKey: ["records", { search, artistFilter, tagFilterIDs, sort, order }],
    queryFn: () =>
      api.records({
        q: search || undefined,
        artist: artistFilter || undefined,
        tag_ids: tagFilterIDs.length ? tagFilterIDs.join(",") : undefined,
        sort,
        order,
      }),
  });

  const spins = useQuery({
    queryKey: ["spins"],
    queryFn: api.spins,
    enabled: props.path === "/spins",
  });

  const recordIDFromPath = props.path.startsWith("/records/") ? props.path.split("/")[2] : "";
  const recordDetail = useQuery({
    queryKey: ["recordDetail", recordIDFromPath],
    queryFn: () => api.recordDetail(recordIDFromPath),
    enabled: !!recordIDFromPath,
  });

  const [oggerFile, setOggerFile] = useState<File | null>(null);
  const [oggerTZ, setOggerTZ] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "");
  const oggerImport = useMutation({
    mutationFn: async () => {
      if (!oggerFile) throw new Error("Select a CSV first.");
      return await api.importOggerPlaylog(oggerFile, { tz: oggerTZ || undefined });
    },
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ["spins"] }), qc.invalidateQueries({ queryKey: ["records"] })]);
    },
  });

  const [spunAtLocal, setSpunAtLocal] = useState("");
  const [note, setNote] = useState("");
  const [selectedRecordID, setSelectedRecordID] = useState("");
  const [newTagName, setNewTagName] = useState("");
  const [editingTagID, setEditingTagID] = useState("");
  const [editingTagName, setEditingTagName] = useState("");

  const recordOptions = useMemo(() => {
    if (!records.data) return [];
    return records.data.map((a) => ({
      id: a.id,
      label: `${a.artist} — ${a.title}${a.year ? ` (${a.year})` : ""}`,
    }));
  }, [records.data]);

  const artistOptions = useMemo(() => {
    const set = new Set<string>();
    for (const a of records.data ?? []) set.add(a.artist);
    return Array.from(set).sort((x, y) => x.localeCompare(y));
  }, [records.data]);

  if (props.path === "/reports") {
    return <ReportsPage />;
  }

  if (props.path === "/wrapped" || props.path.startsWith("/wrapped/")) {
    return <WrappedPage year={wrappedYearFromPath(props.path)} />;
  }

  if (props.path === "/tags") {
    return (
      <div className="mt-6 rounded-lg border border-amber-500/20 bg-amber-500/5 p-4 shadow-sm shadow-black/20">
        <div className="flex items-center justify-between gap-2">
          <div className="font-medium">Tags</div>
          <div className="text-xs text-zinc-400">{props.tagOptions.length} tags</div>
        </div>

        <div className="mt-3">
          <div className="text-sm font-medium">Create tag</div>
          <form
            className="mt-2 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const name = newTagName.trim();
              if (!name) return;
              props.createTag.mutate({ name });
              setNewTagName("");
            }}
          >
            <input
              className="flex-1 rounded-md border border-white/10 bg-black/20 px-3 py-2 text-sm"
              placeholder="e.g. Jazz, Christmas…"
              value={newTagName}
              onChange={(e) => setNewTagName(e.target.value)}
            />
            <button
              className="rounded-md bg-zinc-100 px-3 py-2 text-sm font-medium text-zinc-900 hover:bg-white disabled:opacity-50"
              disabled={!newTagName.trim() || props.createTag.isPending}
              type="submit"
            >
              {props.createTag.isPending ? "Adding…" : "Add"}
            </button>
          </form>
          {props.createTag.isError ? <div className="mt-2 text-sm text-red-300">{String(props.createTag.error)}</div> : null}
        </div>

        <div className="mt-6 border-t border-white/10 pt-4">
          <div className="text-sm font-medium">All tags</div>
          <div className="mt-2 max-h-[640px] overflow-auto">
            <ul className="space-y-2">
              {props.tagOptions.map((t) => {
                const editing = editingTagID === t.id;
                return (
                  <li key={t.id} className="rounded-md border border-white/10 bg-black/15 p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        {editing ? (
                          <input
                            className="w-full rounded-md border border-white/10 bg-black/20 px-3 py-2 text-sm"
                            value={editingTagName}
                            onChange={(e) => setEditingTagName(e.target.value)}
                            autoFocus
                          />
                        ) : (
                          <div className="truncate text-sm font-medium text-zinc-100">{t.name}</div>
                        )}
                        <div className="mt-1 text-xs text-zinc-500">{t.record_count} records</div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {editing ? (
                          <>
                            <button
                              type="button"
                              className="rounded-md bg-zinc-100 px-2 py-1.5 text-xs font-medium text-zinc-900 hover:bg-white disabled:opacity-50"
                              disabled={!editingTagName.trim() || props.updateTag.isPending}
                              onClick={() => {
                                const name = editingTagName.trim();
                                if (!name) return;
                                props.updateTag.mutate({ tagID: t.id, name });
                                setEditingTagID("");
                                setEditingTagName("");
                              }}
                            >
                              {props.updateTag.isPending ? "Saving…" : "Save"}
                            </button>
                            <button
                              type="button"
                              className="rounded-md border border-white/10 bg-white/[0.03] px-2 py-1.5 text-xs font-medium text-zinc-100 hover:bg-white/[0.06]"
                              onClick={() => {
                                setEditingTagID("");
                                setEditingTagName("");
                              }}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="text-xs text-zinc-300 underline decoration-zinc-600 underline-offset-2 hover:text-white"
                              onClick={() => {
                                setEditingTagID(t.id);
                                setEditingTagName(t.name);
                              }}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="text-xs text-zinc-300 underline decoration-zinc-600 underline-offset-2 hover:text-white disabled:opacity-50"
                              disabled={props.deleteTag.isPending}
                              onClick={() => {
                                if (!window.confirm(`Delete tag “${t.name}”? This removes it from all records.`)) return;
                                props.deleteTag.mutate(t.id);
                              }}
                            >
                              Delete
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          {props.updateTag.isError ? <div className="mt-2 text-sm text-red-300">{String(props.updateTag.error)}</div> : null}
          {props.deleteTag.isError ? <div className="mt-2 text-sm text-red-300">{String(props.deleteTag.error)}</div> : null}
        </div>
      </div>
    );
  }

  if (props.path === "/import") {
    return (
      <div className="mt-6 rounded-lg border border-white/10 bg-white/[0.04] p-4 shadow-sm shadow-black/20">
        <div className="font-medium">Import play history (The Ogger Club)</div>
        <div className="mt-2 space-y-2">
          <input
            className="block w-full text-sm text-zinc-300 file:mr-3 file:rounded-md file:border-0 file:bg-zinc-100 file:px-3 file:py-2 file:text-sm file:font-medium file:text-zinc-900 hover:file:bg-white"
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => setOggerFile(e.target.files?.[0] ?? null)}
          />
          <input
            className="w-full rounded-md border border-white/10 bg-black/20 px-3 py-2 text-sm"
            placeholder="Timezone (e.g. America/Los_Angeles)"
            value={oggerTZ}
            onChange={(e) => setOggerTZ(e.target.value)}
          />
          <button
            type="button"
            className="w-full rounded-md bg-zinc-100 px-3 py-2 text-sm font-medium text-zinc-900 hover:bg-white disabled:opacity-50"
            disabled={!oggerFile || oggerImport.isPending}
            onClick={() => oggerImport.mutate()}
          >
            {oggerImport.isPending ? "Importing…" : "Import CSV"}
          </button>
          {oggerImport.isError ? <div className="text-sm text-red-300">{String(oggerImport.error)}</div> : null}
          {oggerImport.data ? (
            <div className="text-xs text-zinc-400">
              Inserted {oggerImport.data.inserted_spins}, skipped {oggerImport.data.already_existed}, unmatched{" "}
              {oggerImport.data.unmatched_rows}, parse errors {oggerImport.data.parse_errors}.
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  if (props.path === "/spins") {
    return (
      <div className="mt-6 rounded-lg border border-violet-500/20 bg-violet-500/5 p-4 shadow-sm shadow-black/20">
          <div className="font-medium">Spins</div>
          <form
            className="mt-3 space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!selectedRecordID) return;
              const spunAt = spunAtLocal ? new Date(spunAtLocal).toISOString() : undefined;
              props.createSpin.mutate({
                record_id: selectedRecordID,
                spun_at: spunAt,
                note: note.trim() ? note.trim() : undefined,
              });
              setNote("");
              setSpunAtLocal("");
              qc.invalidateQueries({ queryKey: ["spins"] });
            }}
          >
            <select
              className="w-full rounded-md border border-white/10 bg-black/20 px-3 py-2 text-sm"
              value={selectedRecordID}
              onChange={(e) => setSelectedRecordID(e.target.value)}
            >
              <option value="">Select a record…</option>
              {recordOptions.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
            <input
              className="w-full rounded-md border border-white/10 bg-black/20 px-3 py-2 text-sm"
              type="datetime-local"
              value={spunAtLocal}
              onChange={(e) => setSpunAtLocal(e.target.value)}
            />
            <input
              className="w-full rounded-md border border-white/10 bg-black/20 px-3 py-2 text-sm"
              placeholder="Note (optional)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <button
              className="w-full rounded-md bg-zinc-100 px-3 py-2 text-sm font-medium text-zinc-900 hover:bg-white disabled:opacity-50"
              disabled={!selectedRecordID || props.createSpin.isPending}
              type="submit"
            >
              {props.createSpin.isPending ? "Saving…" : "Add spin"}
            </button>
            {props.createSpin.isError ? (
              <div className="text-sm text-red-300">{String(props.createSpin.error)}</div>
            ) : null}
          </form>

          <div className="mt-4">
            {spins.isError ? <div className="text-sm text-red-300">{String(spins.error)}</div> : null}
            <div className="max-h-[520px] overflow-auto">
              <ul className="space-y-2">
                {(spins.data ?? []).map((s) => (
                  <li key={s.id} className="rounded-md border border-white/10 bg-black/15 p-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{s.record_artist}</div>
                        <button
                          type="button"
                          className="truncate text-left text-sm text-zinc-300 underline decoration-zinc-700 underline-offset-2 hover:text-white"
                          onClick={() => navigate(`/records/${s.record_id}`)}
                        >
                          {s.record_title}
                        </button>
                        <div className="mt-1 text-xs text-zinc-500">
                          {new Date(s.spun_at).toLocaleString()}
                          {s.note ? ` • ${s.note}` : ""}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="text-xs text-zinc-300 underline decoration-zinc-600 underline-offset-2 hover:text-white disabled:opacity-50"
                        onClick={() => props.deleteSpin.mutate(s.id)}
                        disabled={props.deleteSpin.isPending}
                      >
                        Delete
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
      </div>
    );
  }

  if (recordIDFromPath) {
    const a = recordDetail.data;
    return (
      <div className="mt-6 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-4 shadow-sm shadow-black/20">
        <div className="flex items-start justify-between gap-3">
          <div className="h-24 w-24 shrink-0 overflow-hidden rounded-md border border-white/10 bg-black/20">
            {a?.thumb_url ? (
              <img src={a.thumb_url} alt="" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-xs text-zinc-500">No cover</div>
            )}
          </div>
          <div className="min-w-0">
            <div className="truncate text-lg font-semibold">{a?.artist ?? "Record"}</div>
            <div className="truncate text-zinc-300">{a?.title ?? ""}</div>
            <div className="mt-1 text-sm text-zinc-400">
              {a?.year ? `Collection year: ${a.year}` : null}
              {a?.discogs?.year ? ` • Release year: ${a.discogs.year}` : null}
              {a?.discogs?.original_year ? ` • Original year: ${a.discogs.original_year}` : null}
            </div>
            <div className="mt-1 text-xs text-zinc-500">
              Spins: {a?.spin_count ?? 0}
              {a?.last_spun_at ? ` • Last: ${new Date(a.last_spun_at).toLocaleString()}` : ""}
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-2">
            <button
              type="button"
              className="rounded-md bg-zinc-800 px-3 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
              onClick={() => {
                if (!recordIDFromPath) return;
                props.createSpin.mutate({ record_id: recordIDFromPath });
              }}
              disabled={props.createSpin.isPending}
              title="Log a spin right now"
            >
              {props.createSpin.isPending ? "Saving…" : "Spin now"}
            </button>
            {a?.resource_url ? (
              <a
                className="text-xs text-zinc-300 underline decoration-zinc-600 underline-offset-2 hover:text-white"
                href={a.resource_url}
                target="_blank"
                rel="noreferrer"
              >
                Discogs
              </a>
            ) : null}
          </div>
        </div>

        {recordDetail.isError ? (
          <div className="mt-3 text-sm text-red-300">{String(recordDetail.error)}</div>
        ) : recordDetail.isLoading ? (
          <div className="mt-3 text-sm text-zinc-400">Loading…</div>
        ) : null}

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="rounded-md border border-white/10 bg-black/15 p-3">
            <div className="text-sm font-medium">Formats</div>
            <ul className="mt-2 space-y-1 text-sm text-zinc-300">
              {(a?.discogs?.formats ?? []).length ? (
                (a?.discogs?.formats ?? []).map((f, i) => (
                  <li key={i}>
                    {f.name}
                    {f.descriptions?.length ? ` — ${f.descriptions.join(", ")}` : ""}
                  </li>
                ))
              ) : (
                <li className="text-zinc-500">No Discogs formats loaded.</li>
              )}
            </ul>
          </div>

          <div className="rounded-md border border-white/10 bg-black/15 p-3">
            <div className="text-sm font-medium">Spins</div>
            <div className="mt-2 max-h-[360px] overflow-auto">
              <ul className="space-y-2">
                {(a?.spins ?? []).map((s) => (
                  <li key={s.id} className="rounded-md border border-white/10 bg-black/20 p-2">
                    <div className="text-sm text-zinc-200">{new Date(s.spun_at).toLocaleString()}</div>
                    {s.note ? <div className="mt-0.5 text-xs text-zinc-500">{s.note}</div> : null}
                  </li>
                ))}
                {(a?.spins ?? []).length === 0 ? <li className="text-sm text-zinc-500">No spins yet.</li> : null}
              </ul>
            </div>
          </div>
        </div>

        <div className="mt-4 rounded-md border border-white/10 bg-black/15 p-3">
          <div className="text-sm font-medium">Tags</div>
          <div className="mt-2 flex flex-wrap gap-1">
            {(a?.tags ?? []).map((t) => (
              <button
                key={t.id}
                className="rounded-full border border-zinc-700 px-2 py-0.5 text-xs text-zinc-200 hover:bg-zinc-900"
                title="Remove tag"
                onClick={() => {
                  if (!recordIDFromPath) return;
                  props.removeRecordTag.mutate({ recordID: recordIDFromPath, tagID: t.id });
                  qc.invalidateQueries({ queryKey: ["recordDetail", recordIDFromPath] });
                }}
                type="button"
              >
                {t.name} ×
              </button>
            ))}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <select
              className="flex-1 rounded-md border border-white/10 bg-black/20 px-2 py-1 text-xs"
              defaultValue=""
              onChange={(e) => {
                const id = e.target.value;
                if (!id || !recordIDFromPath) return;
                props.addRecordTag.mutate({ recordID: recordIDFromPath, tag_id: id });
                qc.invalidateQueries({ queryKey: ["recordDetail", recordIDFromPath] });
                e.currentTarget.value = "";
              }}
            >
              <option value="">Add existing tag…</option>
              {props.tagOptions.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <button
              className="rounded-md border border-zinc-700 px-2 py-1 text-xs text-zinc-200 hover:bg-zinc-900"
              onClick={() => {
                if (!recordIDFromPath) return;
                const name = window.prompt("New tag name?");
                if (!name) return;
                props.addRecordTag.mutate({ recordID: recordIDFromPath, name });
                qc.invalidateQueries({ queryKey: ["recordDetail", recordIDFromPath] });
                qc.invalidateQueries({ queryKey: ["tags"] });
              }}
              type="button"
            >
              New…
            </button>
          </div>
        </div>

        <div className="mt-4 rounded-md border border-white/10 bg-black/15 p-3">
          <div className="text-sm font-medium">Add spin with details</div>
          <form
            className="mt-2 space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!recordIDFromPath) return;
              const spunAt = spunAtLocal ? new Date(spunAtLocal).toISOString() : undefined;
              props.createSpin.mutate({
                record_id: recordIDFromPath,
                spun_at: spunAt,
                note: note.trim() ? note.trim() : undefined,
              });
              setNote("");
              setSpunAtLocal("");
              qc.invalidateQueries({ queryKey: ["recordDetail", recordIDFromPath] });
            }}
          >
            <input
              className="w-full rounded-md border border-white/10 bg-black/20 px-3 py-2 text-sm"
              type="datetime-local"
              value={spunAtLocal}
              onChange={(e) => setSpunAtLocal(e.target.value)}
            />
            <input
              className="w-full rounded-md border border-white/10 bg-black/20 px-3 py-2 text-sm"
              placeholder="Note (optional)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <button
              className="w-full rounded-md bg-zinc-100 px-3 py-2 text-sm font-medium text-zinc-900 hover:bg-white disabled:opacity-50"
              disabled={props.createSpin.isPending}
              type="submit"
            >
              {props.createSpin.isPending ? "Saving…" : "Save spin"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (props.path === "/admin") {
    return <AdminPage currentUserID={props.currentUserID} />;
  }

  // Default: records page
  return (
    <div className="mt-6 rounded-lg border border-sky-500/20 bg-sky-500/5 p-4 shadow-sm shadow-black/20">
      <div className="flex items-center justify-between gap-2">
        <div className="font-medium">Records</div>
        <div className="flex items-center gap-2">
          <div className="text-xs text-zinc-400">
            {records.isLoading ? "Loading…" : `${records.data?.length ?? 0} records`}
          </div>
        </div>
      </div>

      <div className="mt-3 grid gap-2">
        <input
          className="w-full rounded-md border border-white/10 bg-black/20 px-3 py-2 text-sm"
          placeholder="Search by record or artist…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <div className="grid gap-2 md:grid-cols-2">
          <select
            className="w-full rounded-md border border-white/10 bg-black/20 px-3 py-2 text-sm"
            value={artistFilter}
            onChange={(e) => setArtistFilter(e.target.value)}
          >
            <option value="">All artists</option>
            {artistOptions.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>

          <select
            className="w-full rounded-md border border-white/10 bg-black/20 px-3 py-2 text-sm"
            value={`${sort}:${order}`}
            onChange={(e) => {
              const [s, o] = e.target.value.split(":") as [
                "artist" | "title" | "spin_count" | "last_spun_at",
                "asc" | "desc",
              ];
              setSort(s);
              setOrder(o);
            }}
          >
            <option value="artist:asc">Sort: Artist (A→Z)</option>
            <option value="artist:desc">Sort: Artist (Z→A)</option>
            <option value="title:asc">Sort: Title (A→Z)</option>
            <option value="title:desc">Sort: Title (Z→A)</option>
            <option value="spin_count:desc">Sort: Spins (high→low)</option>
            <option value="spin_count:asc">Sort: Spins (low→high)</option>
            <option value="last_spun_at:desc">Sort: Last spun (new→old)</option>
            <option value="last_spun_at:asc">Sort: Last spun (old→new)</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="text-xs text-zinc-400">Filter tags:</div>
          {props.tagOptions.map((t) => {
            const active = tagFilterIDs.includes(t.id);
            return (
              <button
                key={t.id}
                className={`rounded-full border px-2 py-1 text-xs ${
                  active
                    ? "border-zinc-300 bg-zinc-100 text-zinc-900"
                    : "border-zinc-700 text-zinc-200 hover:bg-zinc-900"
                }`}
                onClick={() =>
                  setTagFilterIDs((prev) =>
                    prev.includes(t.id) ? prev.filter((x) => x !== t.id) : [...prev, t.id],
                  )
                }
                type="button"
              >
                {t.name}
              </button>
            );
          })}
        </div>
      </div>

      {records.isError ? <div className="mt-2 text-sm text-red-300">{String(records.error)}</div> : null}

      <div className="mt-3 max-h-[640px] overflow-auto">
        <ul className="space-y-2">
          {(records.data ?? []).map((a) => (
            <li key={a.id} className="rounded-md border border-white/10 bg-black/15 p-2">
              <div className="flex items-start gap-3">
                <div className="h-10 w-10 shrink-0 overflow-hidden rounded bg-zinc-800">
                  {a.thumb_url ? <img src={a.thumb_url} alt="" className="h-full w-full object-cover" /> : null}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{a.artist}</div>
                  <button
                    type="button"
                    className="truncate text-left text-sm text-zinc-300 underline decoration-zinc-700 underline-offset-2 hover:text-white"
                    onClick={() => navigate(`/records/${a.id}`)}
                    title="Open record detail"
                  >
                    {a.title}
                  </button>
                  <div className="mt-1 text-xs text-zinc-500">
                    Spins: {a.spin_count}
                    {a.last_spun_at ? ` • Last: ${new Date(a.last_spun_at).toLocaleString()}` : ""}
                  </div>
                  {(a.tags ?? []).length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {(a.tags ?? []).map((t) => (
                        <span
                          key={t.id}
                          className="rounded-full border border-zinc-700 px-2 py-0.5 text-xs text-zinc-400"
                        >
                          {t.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="shrink-0">
                  <button
                    type="button"
                    className="rounded-md bg-zinc-100 px-2 py-1 text-xs font-medium text-zinc-900 hover:bg-white disabled:opacity-50"
                    disabled={props.createSpin.isPending}
                    onClick={() => props.createSpin.mutate({ record_id: a.id })}
                  >
                    Spin this Record
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

