import { describe, it, expect } from "vitest";
import { gainFor, measureGain, REFERENCE_LUMA } from "./hdr";

describe("HDR gain", () => {
  it("brings a dark reference white up without overshooting", () => {
    expect(182 * gainFor(182)).toBeCloseTo(240);
    expect(gainFor(240)).toBe(1);
  });
  it("never darkens and ignores absurd readings", () => {
    expect(gainFor(255)).toBe(1);
    expect(gainFor(0)).toBe(1);
    expect(gainFor(NaN)).toBe(1);
    expect(gainFor(100)).toBeLessThanOrEqual(1.45);
  });
  it("without VideoFrame (Node, old browsers) it stays neutral instead of failing", () => {
    expect(measureGain("hlg")).toBe(1);
  });
  it("reference white in 10-bit limited range", () => {
    expect(REFERENCE_LUMA.hlg).toBe(721);
  });
});
