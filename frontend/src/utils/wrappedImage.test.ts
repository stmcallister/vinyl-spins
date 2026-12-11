import { describe, expect, it } from "vitest";
import { ellipsize, wrapLines } from "./wrappedImage";

// 10px per character keeps the expectations readable.
const measure = (s: string) => s.length * 10;

describe("ellipsize", () => {
  it("leaves text that fits alone", () => {
    expect(ellipsize("Blue", 100, measure)).toBe("Blue");
  });

  it("trims text to fit with an ellipsis", () => {
    const out = ellipsize("Songs in the Key of Life", 100, measure);
    expect(out.endsWith("…")).toBe(true);
    expect(measure(out)).toBeLessThanOrEqual(100);
  });
});

describe("wrapLines", () => {
  it("wraps on word boundaries", () => {
    expect(wrapLines("The Rise and Fall of Ziggy Stardust", 160, 3, measure)).toEqual([
      "The Rise and",
      "Fall of Ziggy",
      "Stardust",
    ]);
  });

  it("caps the line count and ellipsizes the overflow", () => {
    const lines = wrapLines("one two three four five six seven eight", 100, 2, measure);
    expect(lines).toHaveLength(2);
    expect(lines[1].endsWith("…")).toBe(true);
    expect(measure(lines[1])).toBeLessThanOrEqual(100);
  });

  it("ellipsizes a single word that's too long", () => {
    expect(wrapLines("Supercalifragilistic", 100, 3, measure)).toEqual([ellipsize("Supercalifragilistic", 100, measure)]);
  });
});
