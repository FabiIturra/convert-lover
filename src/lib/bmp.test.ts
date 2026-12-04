import { describe, it, expect } from "vitest";
import { encodeBmp } from "./bmp";

/** 3×2 RGBA image (odd width → each row needs padding). */
const W = 3, H = 2;
const pixels = new Uint8ClampedArray([
  255, 0, 0, 255,   0, 255, 0, 255,   0, 0, 255, 255, // row 0: red, green, blue
  255, 255, 255, 255, 0, 0, 0, 255,   255, 74, 43, 255, // row 1: white, black, coral
]);

describe("encodeBmp", () => {
  const bmp = encodeBmp({ width: W, height: H, data: pixels });
  const v = new DataView(bmp.buffer);

  it("valid BM header and correct size", () => {
    expect(String.fromCharCode(bmp[0]!, bmp[1]!)).toBe("BM");
    const rowSize = 12; // 3 px × 3 bytes = 9 → padded to 12
    expect(v.getUint32(2, true)).toBe(54 + rowSize * H);
    expect(bmp.length).toBe(54 + rowSize * H);
    expect(v.getUint32(10, true)).toBe(54);
  });

  it("24-bit info header, uncompressed", () => {
    expect(v.getInt32(18, true)).toBe(W);
    expect(v.getInt32(22, true)).toBe(H);
    expect(v.getUint16(28, true)).toBe(24);
    expect(v.getUint32(30, true)).toBe(0);
  });

  it("pixels in BGR, rows bottom-up, with padding", () => {
    // The first stored row is the LAST of the image (white, black, coral)
    expect([...bmp.subarray(54, 54 + 9)]).toEqual([255, 255, 255, 0, 0, 0, 43, 74, 255]);
    expect([...bmp.subarray(63, 66)]).toEqual([0, 0, 0]); // padding
    // Then the first row (red, green, blue) in BGR
    expect([...bmp.subarray(66, 75)]).toEqual([0, 0, 255, 0, 255, 0, 255, 0, 0]);
  });

  it("rejects invalid dimensions", () => {
    expect(() => encodeBmp({ width: 0, height: 1, data: new Uint8Array() })).toThrow();
  });
});
