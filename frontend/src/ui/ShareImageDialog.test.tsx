import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WrappedReport } from "../utils/api";
import { renderWrappedImage } from "../utils/wrappedImage";
import { ShareImageDialog } from "./ShareImageDialog";

vi.mock("../utils/wrappedImage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../utils/wrappedImage")>()),
  renderWrappedImage: vi.fn(),
}));

const report = { year: 2026, top_records: [] } as unknown as WrappedReport;

describe("ShareImageDialog", () => {
  beforeEach(() => {
    vi.mocked(renderWrappedImage).mockResolvedValue(new Blob(["png"], { type: "image/png" }));
    URL.createObjectURL = vi.fn(() => "blob:wrapped");
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => {
    // jsdom has neither by default; remove what each test added.
    delete (navigator as { canShare?: unknown }).canShare;
    delete (navigator as { share?: unknown }).share;
  });

  it("previews the image and offers a download", async () => {
    render(<ShareImageDialog report={report} onClose={() => {}} />);

    const img = await screen.findByRole("img", { name: "2026 Wrapped share image" });
    expect(img).toHaveAttribute("src", "blob:wrapped");
    const download = screen.getByRole("link", { name: "Download" });
    expect(download).toHaveAttribute("download", "vinyl-spins-wrapped-2026-post.png");
    expect(screen.queryByRole("button", { name: "Share" })).not.toBeInTheDocument();
  });

  it("shares the PNG file where the browser supports it", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { canShare: () => true, share });
    render(<ShareImageDialog report={report} onClose={() => {}} />);

    await userEvent.click(await screen.findByRole("button", { name: "Share" }));
    const files = share.mock.calls[0][0].files as File[];
    expect(files).toHaveLength(1);
    expect(files[0].type).toBe("image/png");
    expect(files[0].name).toBe("vinyl-spins-wrapped-2026-post.png");
  });

  it("defaults to a 4:5 feed post and switches to a story", async () => {
    render(<ShareImageDialog report={report} onClose={() => {}} />);
    await screen.findByRole("img", { name: "2026 Wrapped share image" });
    expect(vi.mocked(renderWrappedImage)).toHaveBeenLastCalledWith(report, expect.any(Function), "post");
    expect(screen.getByRole("button", { name: "Feed post (4:5)" })).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(screen.getByRole("button", { name: "Story (9:16)" }));
    expect(vi.mocked(renderWrappedImage)).toHaveBeenLastCalledWith(report, expect.any(Function), "story");
    expect(await screen.findByRole("link", { name: "Download" })).toHaveAttribute("download", "vinyl-spins-wrapped-2026-story.png");
  });

  it("shows an error if the image can't be made", async () => {
    vi.mocked(renderWrappedImage).mockRejectedValue(new Error("Canvas isn't supported in this browser"));
    render(<ShareImageDialog report={report} onClose={() => {}} />);
    expect(await screen.findByText("Canvas isn't supported in this browser")).toBeInTheDocument();
  });

  it("closes on Escape and on the close button", async () => {
    const onClose = vi.fn();
    render(<ShareImageDialog report={report} onClose={onClose} />);
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
