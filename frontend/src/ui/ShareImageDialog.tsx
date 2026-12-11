import { useEffect, useState } from "react";
import { api, type WrappedReport } from "../utils/api";
import { IMAGE_FORMATS, renderWrappedImage, type ImageFormat } from "../utils/wrappedImage";

type State = { status: "rendering" } | { status: "ready"; file: File; url: string } | { status: "error"; message: string };

/** Preview of the Wrapped share image, with Share (where the browser can share files) and Download. */
export function ShareImageDialog(props: { report: WrappedReport; onClose: () => void }) {
  const { report, onClose } = props;
  const [format, setFormat] = useState<ImageFormat>("post");
  const [state, setState] = useState<State>({ status: "rendering" });
  const [shareError, setShareError] = useState<string | null>(null);

  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    setState({ status: "rendering" });
    renderWrappedImage(report, (id) => api.recordCover(id), format)
      .then((blob) => {
        if (cancelled) return;
        const file = new File([blob], `vinyl-spins-wrapped-${report.year}-${format}.png`, { type: "image/png" });
        url = URL.createObjectURL(file);
        setState({ status: "ready", file, url });
      })
      .catch((err: unknown) => {
        if (!cancelled) setState({ status: "error", message: err instanceof Error ? err.message : String(err) });
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [report, format]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const canShareFile =
    state.status === "ready" && typeof navigator.canShare === "function" && navigator.canShare({ files: [state.file] });

  async function share() {
    if (state.status !== "ready") return;
    setShareError(null);
    try {
      await navigator.share({ files: [state.file], title: `My ${report.year} on vinyl` });
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") setShareError("Couldn't share. Try downloading instead.");
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Share image"
        className="flex max-h-full w-full max-w-sm flex-col items-center gap-4 rounded-2xl bg-zinc-900 p-5 text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex w-full items-center justify-between">
          <div className="font-semibold">Your {report.year} share image</div>
          <button type="button" className="rounded-md px-2 py-1 text-zinc-400 hover:bg-white/10 hover:text-white" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="flex w-full rounded-full bg-white/10 p-1 text-sm" role="group" aria-label="Image size">
          {(Object.keys(IMAGE_FORMATS) as ImageFormat[]).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={f === format}
              className={`flex-1 rounded-full px-3 py-1.5 font-medium transition-colors ${
                f === format ? "bg-white text-zinc-900" : "text-zinc-300 hover:text-white"
              }`}
              onClick={() => setFormat(f)}
            >
              {IMAGE_FORMATS[f].label}
            </button>
          ))}
        </div>

        <div
          className="flex max-h-[60vh] w-full items-center justify-center overflow-hidden rounded-xl bg-black/40"
          style={{ aspectRatio: `${IMAGE_FORMATS[format].width} / ${IMAGE_FORMATS[format].height}` }}
        >
          {state.status === "ready" ? (
            <img src={state.url} alt={`${report.year} Wrapped share image`} className="h-full w-full object-contain" />
          ) : state.status === "error" ? (
            <div className="p-4 text-center text-sm text-red-300">{state.message}</div>
          ) : (
            <div className="animate-pulse text-sm text-zinc-400">Pressing your image…</div>
          )}
        </div>

        <div className="flex w-full gap-2">
          {canShareFile ? (
            <button
              type="button"
              className="flex-1 rounded-full bg-white px-4 py-2 text-sm font-bold text-zinc-900 hover:bg-zinc-100"
              onClick={share}
            >
              Share
            </button>
          ) : null}
          {state.status === "ready" ? (
            <a
              href={state.url}
              download={state.file.name}
              className={`flex-1 rounded-full px-4 py-2 text-center text-sm font-bold ${
                canShareFile ? "border border-white/25 text-white hover:bg-white/10" : "bg-white text-zinc-900 hover:bg-zinc-100"
              }`}
            >
              Download
            </a>
          ) : null}
        </div>
        {shareError ? <div className="text-sm text-red-300">{shareError}</div> : null}
        <div className="text-center text-xs text-zinc-400">
          {format === "post"
            ? "1080×1350: fits Instagram and Facebook feeds without cropping."
            : "1080×1920: full screen for Instagram, TikTok and Snapchat stories."}
        </div>
      </div>
    </div>
  );
}
