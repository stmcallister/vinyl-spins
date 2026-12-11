import type { WrappedReport } from "./api";
import { hourPersona, plural, yearOverYear } from "./wrapped";

// Renders a 1080×1920 (9:16 story-sized) share image for a Wrapped report.

export const IMAGE_WIDTH = 1080;
export const IMAGE_HEIGHT = 1920;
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

/** Draws the image. `covers` holds art for top_records by index (null = placeholder). */
export function drawWrappedImage(ctx: Ctx, d: WrappedReport, covers: Cover[]) {
  const W = IMAGE_WIDTH;
  const H = IMAGE_HEIGHT;
  const white = "#fff";
  const soft = "rgba(255,255,255,0.78)";
  const faint = "rgba(255,255,255,0.58)";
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
  const glow = ctx.createRadialGradient(W - 120, 300, 40, W - 120, 300, 760);
  glow.addColorStop(0, "rgba(251,146,60,0.55)");
  glow.addColorStop(1, "rgba(251,146,60,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  vinyl(ctx, W - 70, 300, 400);

  // Header
  text(ctx, "VINYL SPINS", PAD, 150, 800, 30, soft, 8);
  text(ctx, `${d.year} Wrapped`, PAD, 232, 900, 76, white, -1);

  // Total spins
  const total = d.total_spins.toLocaleString();
  font(ctx, 900, 280, -8);
  const totalSize = Math.min(280, (280 * (W - PAD * 2 - 120)) / ctx.measureText(total).width);
  text(ctx, total, PAD - 8, 580, 900, totalSize, white, -8);
  text(ctx, d.total_spins === 1 ? "spin this year" : "spins this year", PAD, 650, 700, 46, white);
  const yoy = yearOverYear(d.total_spins, d.previous_year_spins, d.year - 1);
  let tagX = PAD;
  if (yoy) tagX += pill(ctx, yoy, tagX, 728, 30) + 16;
  const decade = decadeLabel(d);
  font(ctx, 600, 32);
  const persona = [hourPersona(argmax(d.by_hour)), decade].filter(Boolean).join(" · ");
  text(ctx, ellipsize(persona, W - PAD - tagX, (s) => ctx.measureText(s).width), tagX, 728, 600, 32, soft);

  // #1 record
  const top = d.top_records[0];
  const blockY = 810;
  if (top) {
    const size = 300;
    cover(ctx, covers[0] ?? null, PAD, blockY, size, 18);
    const tx = PAD + size + 48;
    const tw = W - PAD - tx;
    text(ctx, "#1 RECORD", tx, blockY + 44, 800, 28, faint, 6);
    font(ctx, 900, 58, -1);
    const lines = wrapLines(top.title, tw, 3, (s) => ctx.measureText(s).width);
    let y = blockY + 118;
    for (const l of lines) {
      text(ctx, l, tx, y, 900, 58, white, -1);
      y += 64;
    }
    font(ctx, 500, 38);
    text(ctx, ellipsize(top.artist, tw, (s) => ctx.measureText(s).width), tx, y + 2, 500, 38, soft);
    pill(ctx, plural(top.spin_count, "spin"), tx, y + 82, 30);
  }

  // Lists: top artists (left) and records 2–5 (right)
  const listY = blockY + 300 + 90;
  const colW = (W - PAD * 2 - 60) / 2;
  const rightX = PAD + colW + 60;
  text(ctx, "TOP ARTISTS", PAD, listY, 800, 28, faint, 6);
  text(ctx, "TOP RECORDS", rightX, listY, 800, 28, faint, 6);
  d.top_artists.slice(0, 5).forEach((a, i) => {
    const y = listY + 74 + i * 66;
    text(ctx, String(i + 1), PAD, y, 900, 40, faint);
    font(ctx, 700, 40);
    text(ctx, ellipsize(a.artist, colW - 60, (s) => ctx.measureText(s).width), PAD + 52, y, 700, 40, white);
  });
  d.top_records.slice(1, 5).forEach((r, i) => {
    const y = listY + 34 + i * 82;
    const s = 64;
    cover(ctx, covers[i + 1] ?? null, rightX, y, s, 8);
    const tx = rightX + s + 22;
    const tw = colW - s - 22;
    font(ctx, 700, 32);
    text(ctx, ellipsize(r.title, tw, (t) => ctx.measureText(t).width), tx, y + 28, 700, 32, white);
    font(ctx, 500, 26);
    text(ctx, ellipsize(r.artist, tw, (t) => ctx.measureText(t).width), tx, y + 60, 500, 26, soft);
  });

  // Stat strip
  const statsY = 1690;
  // Lists end around y=1530; the divider sits between them and the stats.
  ctx.fillStyle = "rgba(255,255,255,0.14)";
  ctx.fillRect(PAD, statsY - 120, W - PAD * 2, 2);
  const stats: Array<[string, string]> = [
    [d.unique_records.toLocaleString(), d.unique_records === 1 ? "record" : "records"],
    [d.unique_artists.toLocaleString(), d.unique_artists === 1 ? "artist" : "artists"],
    [d.longest_streak_days.toLocaleString(), "day streak"],
  ];
  const statW = (W - PAD * 2) / stats.length;
  stats.forEach(([v, l], i) => {
    const x = PAD + i * statW;
    text(ctx, v, x, statsY, 900, 80, white, -2);
    text(ctx, l, x, statsY + 46, 600, 30, soft);
  });

  // Credit
  font(ctx, 600, 30);
  const creditW = ctx.measureText(CREDIT).width;
  const iconR = 16;
  const startX = (W - (creditW + iconR * 2 + 16)) / 2;
  vinyl(ctx, startX + iconR, H - 79, iconR);
  text(ctx, CREDIT, startX + iconR * 2 + 16, H - 68, 600, 30, faint);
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
export async function renderWrappedImage(d: WrappedReport, fetchCover: (id: string) => Promise<Blob | null>): Promise<Blob> {
  const covers = await Promise.all(
    d.top_records.slice(0, 5).map((r) => (r.thumb_url ? fetchCover(r.id).catch(() => null).then(loadCover) : null)),
  );
  if (document.fonts?.ready) await document.fonts.ready;
  const canvas = document.createElement("canvas");
  canvas.width = IMAGE_WIDTH;
  canvas.height = IMAGE_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas isn't supported in this browser");
  drawWrappedImage(ctx, d, covers);
  return await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't create image"))), "image/png"),
  );
}
