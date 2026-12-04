import { describe, it, expect } from "vitest";
import { readDimensions } from "./image-dimensions";
import { detectFormat } from "./detect-format";
import { FIXTURES, fromBase64 } from "./test-fixtures";

describe("readDimensions (real images)", () => {
  it.each([
    ["png_37x21", "png", 37, 21],
    ["png_8x6_alpha", "png", 8, 6],
    ["gif_40x30", "gif", 40, 30],
    ["bmp_12x7", "bmp", 12, 7],
    ["jpeg_64x48", "jpeg", 64, 48],
    ["jpeg_prog_300x200", "jpeg", 300, 200],
    ["jpeg_exif_64x48", "jpeg", 64, 48],
    ["webp_lossy_50x25", "webp", 50, 25],
    ["webp_lossless_33x17", "webp", 33, 17],
    ["webp_alpha_70x45", "webp", 70, 45],
  ] as const)("%s → %s %i×%i", (key, format, width, height) => {
    const bytes = fromBase64(FIXTURES[key]);
    expect(detectFormat(bytes)).toBe(format);
    expect(readDimensions(bytes, format)).toEqual({ width, height });
  });

  it("returns null for truncated headers", () => {
    const png = fromBase64(FIXTURES.png_37x21).subarray(0, 18);
    expect(readDimensions(png, "png")).toBeNull();
    const jpg = fromBase64(FIXTURES.jpeg_exif_64x48).subarray(0, 600); // cut inside the EXIF block
    expect(readDimensions(jpg, "jpeg")).toBeNull();
  });

  it("returns null for formats without a reader", () => {
    expect(readDimensions(new Uint8Array(64), "svg")).toBeNull();
  });
});
