import type { WrappedReport } from "./api";
import { hourPersona, plural, yearOverYear } from "./wrapped";

// Renders a share image for a Wrapped report, as a 4:5 feed post or a 9:16 story.

export const IMAGE_WIDTH = 1080;
export const CREDIT = "Data presented by www.vinyl-spins.com";

const FONT = `system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
const PAD = 90;

type Ctx = CanvasRenderingContext2D;
type Cover = CanvasImageSource | null;

/** Greedy word wrap into at most maxLines lines, ellipsizing the last one. */
export function wrapLines(text: string, maxWidth: number, maxLines: number, measure: (s: string) => number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (let i = 0; i < words.length; i++) {
    const next = cur ? `${cur} ${words[i]}` : words[i];
    if (measure(next) <= maxWidth || !cur) {
      cur = next;
      continue;
    }
    lines.push(cur);
    cur = words[i];
    if (lines.length === maxLines - 1) {
      cur = words.slice(i).join(" ");
      break;
    }
  }
  if (cur) lines.push(cur);
  const last = lines.length - 1;
  if (last >= 0) lines[last] = ellipsize(lines[last], maxWidth, measure);
  return lines;
}

export function ellipsize(text: string, maxWidth: number, measure: (s: string) => number): string {
  if (measure(text) <= maxWidth) return text;
  let t = text;
  while (t.length > 1 && measure(`${t}…`) > maxWidth) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

function font(ctx: Ctx, weight: number, size: number, spacing = 0) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  // letterSpacing is newer canvas API; ignore where unsupported.
  (ctx as Ctx & { letterSpacing?: string }).letterSpacing = `${spacing}px`;
}

function text(ctx: Ctx, s: string, x: number, y: number, weight: number, size: number, color: string, spacing = 0) {
  font(ctx, weight, size, spacing);
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function pill(ctx: Ctx, s: string, x: number, y: number, size: number) {
  font(ctx, 700, size);
  const w = ctx.measureText(s).width + size * 1.4;
  const h = size * 1.8;
  roundRect(ctx, x, y - h * 0.68, w, h, h / 2);
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.fillText(s, x + size * 0.7, y);
  return w;
}

function vinyl(ctx: Ctx, cx: number, cy: number, r: number, labelText?: string) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = "#0b0b0c";
  ctx.fill();
  // Sheen
  const sheen = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  sheen.addColorStop(0.35, "rgba(255,255,255,0)");
  sheen.addColorStop(0.5, "rgba(255,255,255,0.10)");
  sheen.addColorStop(0.65, "rgba(255,255,255,0)");
  ctx.fillStyle = sheen;
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.07)";
  ctx.lineWidth = Math.max(1, r / 220);
  for (let g = r * 0.96; g > r * 0.4; g -= r * 0.035) {
    ctx.beginPath();
    ctx.arc(cx, cy, g, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.34, 0, Math.PI * 2);
  ctx.fillStyle = "#e63946";
  ctx.fill();
  if (labelText) {
    font(ctx, 900, r * 0.13);
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.textAlign = "center";
    ctx.fillText(labelText, cx, cy - r * 0.11);
    ctx.textAlign = "left";
  }
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.035, 0, Math.PI * 2);
  ctx.fillStyle = "#0b0b0c";
  ctx.fill();
  ctx.restore();
}

function cover(ctx: Ctx, img: Cover, x: number, y: number, size: number, radius: number) {
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.45)";
  ctx.shadowBlur = size * 0.12;
  ctx.shadowOffsetY = size * 0.04;
  roundRect(ctx, x, y, size, size, radius);
  ctx.fillStyle = "#111";
  ctx.fill();
  ctx.restore();
  ctx.save();
  roundRect(ctx, x, y, size, size, radius);
  ctx.clip();
  if (img) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, x, y, size, size);
  } else {
    vinyl(ctx, x + size / 2, y + size / 2, size * 0.42);
  }
  ctx.restore();
}

function decadeLabel(d: WrappedReport): string | null {
  if (!d.by_decade.length) return null;
  const top = d.by_decade.reduce((a, b) => (b.spin_count > a.spin_count ? b : a));
  return `Living in the ${String(top.decade).slice(2)}s`;
}

function argmax(xs: number[]): number {
  return xs.reduce((best, x, i) => (x > xs[best] ? i : best), 0);
}

type Layout = {
  height: number;
  record: { cy: number; r: number };
  header: { kickerY: number; kickerSize: number; titleY: number; titleSize: number };
  total: { y: number; maxSize: number; labelY: number; labelSize: number };
  tags: { y: number; size: number };
  top: { y: number; cover: number; kicker: number; titleY: number; titleSize: number; lineHeight: number; artistSize: number; pillGap: number; pillSize: number };
  lists: { gap: number; kickerSize: number; rows: number; artistFirst: number; artistStep: number; artistSize: number; recordFirst: number; recordStep: number; recordCover: number; recordTitle: number; recordArtist: number };
  stats: { dividerY: number; y: number; valueSize: number; labelSize: number };
  credit: { size: number; fromBottom: number };
};

/** 9:16, for stories (Instagram, TikTok, Snapchat). */
const STORY: Layout = {
  height: 1920,
  record: { cy: 300, r: 400 },
  header: { kickerY: 150, kickerSize: 30, titleY: 232, titleSize: 76 },
  total: { y: 580, maxSize: 280, labelY: 650, labelSize: 46 },
  tags: { y: 728, size: 30 },
  top: { y: 810, cover: 300, kicker: 44, titleY: 118, titleSize: 58, lineHeight: 64, artistSize: 38, pillGap: 80, pillSize: 30 },
  lists: { gap: 90, kickerSize: 28, rows: 5, artistFirst: 74, artistStep: 66, artistSize: 40, recordFirst: 34, recordStep: 82, recordCover: 64, recordTitle: 32, recordArtist: 26 },
  stats: { dividerY: 1570, y: 1690, valueSize: 80, labelSize: 30 },
  credit: { size: 30, fromBottom: 68 },
};

/** 4:5, the tallest image Instagram shows uncropped in the feed. */
const POST: Layout = {
  height: 1350,
  record: { cy: 200, r: 290 },
  header: { kickerY: 100, kickerSize: 26, titleY: 170, titleSize: 62 },
  total: { y: 375, maxSize: 200, labelY: 432, labelSize: 40 },
  tags: { y: 497, size: 26 },
  top: { y: 560, cover: 240, kicker: 36, titleY: 92, titleSize: 46, lineHeight: 52, artistSize: 32, pillGap: 62, pillSize: 26 },
  lists: { gap: 90, kickerSize: 24, rows: 4, artistFirst: 62, artistStep: 54, artistSize: 34, recordFirst: 26, recordStep: 70, recordCover: 54, recordTitle: 28, recordArtist: 22 },
  stats: { dividerY: 1160, y: 1225, valueSize: 60, labelSize: 26 },
  credit: { size: 26, fromBottom: 34 },
};

export type ImageFormat = "post" | "story";
export const IMAGE_FORMATS: Record<ImageFormat, { width: number; height: number; label: string }> = {
  post: { width: IMAGE_WIDTH, height: POST.height, label: "Feed post (4:5)" },
  story: { width: IMAGE_WIDTH, height: STORY.height, label: "Story (9:16)" },
};
const LAYOUTS: Record<ImageFormat, Layout> = { post: POST, story: STORY };

/** Draws the image. `covers` holds art for top_records by index (null = placeholder). */
export function drawWrappedImage(ctx: Ctx, d: WrappedReport, covers: Cover[], format: ImageFormat = "story") {
  const L = LAYOUTS[format];
  const W = IMAGE_WIDTH;
  const H = L.height;
  const white = "#fff";
  const soft = "rgba(255,255,255,0.78)";
  const faint = "rgba(255,255,255,0.58)";
  const fit = (s: string, w: number) => ellipsize(s, w, (t) => ctx.measureText(t).width);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  // Background: warm gradient fading to near-black, with a glow behind the record.
  const bg = ctx.createLinearGradient(0, 0, W * 0.4, H);
  bg.addColorStop(0, "#e11d48");
  bg.addColorStop(0.38, "#c2410c");
  bg.addColorStop(0.72, "#3b0a1e");
  bg.addColorStop(1, "#0c0a09");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W - 120, L.record.cy, 40, W - 120, L.record.cy, L.record.r * 1.9);
  glow.addColorStop(0, "rgba(251,146,60,0.55)");
  glow.addColorStop(1, "rgba(251,146,60,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  vinyl(ctx, W - 70, L.record.cy, L.record.r);

  // Header
  const hd = L.header;
  text(ctx, "VINYL SPINS", PAD, hd.kickerY, 800, hd.kickerSize, soft, hd.kickerSize * 0.27);
  text(ctx, `${d.year} Wrapped`, PAD, hd.titleY, 900, hd.titleSize, white, -1);

  // Total spins
  const tt = L.total;
  const total = d.total_spins.toLocaleString();
  font(ctx, 900, tt.maxSize, -8);
  const totalSize = Math.min(tt.maxSize, (tt.maxSize * (W - PAD * 2 - 120)) / ctx.measureText(total).width);
  text(ctx, total, PAD - 8, tt.y, 900, totalSize, white, -tt.maxSize / 35);
  text(ctx, d.total_spins === 1 ? "spin this year" : "spins this year", PAD, tt.labelY, 700, tt.labelSize, white);
  const yoy = yearOverYear(d.total_spins, d.previous_year_spins, d.year - 1);
  let tagX = PAD;
  if (yoy) tagX += pill(ctx, yoy, tagX, L.tags.y, L.tags.size) + 16;
  const persona = [hourPersona(argmax(d.by_hour)), decadeLabel(d)].filter(Boolean).join(" · ");
  font(ctx, 600, L.tags.size + 2);
  text(ctx, fit(persona, W - PAD - tagX), tagX, L.tags.y, 600, L.tags.size + 2, soft);

  // #1 record
  const tp = L.top;
  const top = d.top_records[0];
  if (top) {
    cover(ctx, covers[0] ?? null, PAD, tp.y, tp.cover, 18);
    const tx = PAD + tp.cover + 48;
    const tw = W - PAD - tx;
    text(ctx, "#1 RECORD", tx, tp.y + tp.kicker, 800, L.lists.kickerSize, faint, L.lists.kickerSize * 0.22);
    font(ctx, 900, tp.titleSize, -1);
    const lines = wrapLines(top.title, tw, format === "post" ? 2 : 3, (s) => ctx.measureText(s).width);
    let y = tp.y + tp.titleY;
    for (const l of lines) {
      text(ctx, l, tx, y, 900, tp.titleSize, white, -1);
      y += tp.lineHeight;
    }
    font(ctx, 500, tp.artistSize);
    text(ctx, fit(top.artist, tw), tx, y + 2, 500, tp.artistSize, soft);
    pill(ctx, plural(top.spin_count, "spin"), tx, y + tp.pillGap, tp.pillSize);
  }

  // Lists: top artists (left) and the next records (right)
  const ls = L.lists;
  const listY = tp.y + tp.cover + ls.gap;
  const colW = (W - PAD * 2 - 60) / 2;
  const rightX = PAD + colW + 60;
  text(ctx, "TOP ARTISTS", PAD, listY, 800, ls.kickerSize, faint, ls.kickerSize * 0.22);
  text(ctx, "TOP RECORDS", rightX, listY, 800, ls.kickerSize, faint, ls.kickerSize * 0.22);
  d.top_artists.slice(0, ls.rows).forEach((a, i) => {
    const y = listY + ls.artistFirst + i * ls.artistStep;
    text(ctx, String(i + 1), PAD, y, 900, ls.artistSize, faint);
    font(ctx, 700, ls.artistSize);
    text(ctx, fit(a.artist, colW - ls.artistSize * 1.5), PAD + ls.artistSize * 1.3, y, 700, ls.artistSize, white);
  });
  d.top_records.slice(1, ls.rows).forEach((r, i) => {
    const y = listY + ls.recordFirst + i * ls.recordStep;
    const s = ls.recordCover;
    cover(ctx, covers[i + 1] ?? null, rightX, y, s, 8);
    const tx = rightX + s + 22;
    const tw = colW - s - 22;
    font(ctx, 700, ls.recordTitle);
    text(ctx, fit(r.title, tw), tx, y + s * 0.44, 700, ls.recordTitle, white);
    font(ctx, 500, ls.recordArtist);
    text(ctx, fit(r.artist, tw), tx, y + s * 0.94, 500, ls.recordArtist, soft);
  });

  // Stat strip
  const st = L.stats;
  ctx.fillStyle = "rgba(255,255,255,0.14)";
  ctx.fillRect(PAD, st.dividerY, W - PAD * 2, 2);
  const stats: Array<[string, string]> = [
    [d.unique_records.toLocaleString(), d.unique_records === 1 ? "record" : "records"],
    [d.unique_artists.toLocaleString(), d.unique_artists === 1 ? "artist" : "artists"],
    [d.longest_streak_days.toLocaleString(), "day streak"],
  ];
  const statW = (W - PAD * 2) / stats.length;
  stats.forEach(([v, l], i) => {
    const x = PAD + i * statW;
    text(ctx, v, x, st.y, 900, st.valueSize, white, -2);
    text(ctx, l, x, st.y + st.labelSize * 1.5, 600, st.labelSize, soft);
  });

  // Credit
  const cr = L.credit;
  font(ctx, 600, cr.size);
  const creditW = ctx.measureText(CREDIT).width;
  const iconR = cr.size * 0.53;
  const startX = (W - (creditW + iconR * 2 + 16)) / 2;
  vinyl(ctx, startX + iconR, H - cr.fromBottom - cr.size * 0.37, iconR);
  text(ctx, CREDIT, startX + iconR * 2 + 16, H - cr.fromBottom, 600, cr.size, faint);
}

async function loadCover(blob: Blob | null): Promise<Cover> {
  if (!blob) return null;
  try {
    return await createImageBitmap(blob);
  } catch {
    return null;
  }
}

/** Renders the share image to a PNG blob, fetching cover art for the top records. */
export async function renderWrappedImage(
  d: WrappedReport,
  fetchCover: (id: string) => Promise<Blob | null>,
  format: ImageFormat = "post",
): Promise<Blob> {
  const covers = await Promise.all(
    d.top_records.slice(0, 5).map((r) => (r.thumb_url ? fetchCover(r.id).catch(() => null).then(loadCover) : null)),
  );
  if (document.fonts?.ready) await document.fonts.ready;
  const canvas = document.createElement("canvas");
  canvas.width = IMAGE_FORMATS[format].width;
  canvas.height = IMAGE_FORMATS[format].height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas isn't supported in this browser");
  drawWrappedImage(ctx, d, covers, format);
  return await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't create image"))), "image/png"),
  );
}
