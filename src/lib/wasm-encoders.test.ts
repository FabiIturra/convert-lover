import { describe, it, expect } from "vitest";
import { toCodecQuality, WASM_ENCODABLE } from "./wasm-encoders";

describe("toCodecQuality", () => {
  it.each([
    [0.85, 85],
    [0.4, 40],
    [1, 100],
    [1.5, 100],
    [-0.2, 0],
  ])("%d → %i", (input, expected) => {
    expect(toCodecQuality(input)).toBe(expected);
  });
});

describe("WASM_ENCODABLE", () => {
  it("only covers the formats some browsers cannot encode natively", () => {
    expect([...WASM_ENCODABLE].sort()).toEqual(["avif", "webp"]);
  });
});
