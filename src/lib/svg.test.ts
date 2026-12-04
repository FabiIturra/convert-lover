import { describe, it, expect } from "vitest";
import { bytesToBase64, embeddedSvg, resizeTracedSvg } from "./svg";

describe("bytesToBase64", () => {
  it("matches the standard encoding", () => {
    expect(bytesToBase64(new TextEncoder().encode("Convert Lover ñ"))).toBe(btoa(unescape(encodeURIComponent("Convert Lover ñ"))));
  });
  it("handles large buffers without overflowing the stack", () => {
    const big = new Uint8Array(3 * 1024 * 1024).fill(65);
    expect(bytesToBase64(big)).toHaveLength(4 * 1024 * 1024);
  });
});

describe("embeddedSvg", () => {
  const svg = embeddedSvg(640, 480, "image/png", "iVBORw0KGgo=");
  it("valid SVG with the image as a data: URI (href and xlink:href)", () => {
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('viewBox="0 0 640 480"');
    expect(svg).toContain('href="data:image/png;base64,iVBORw0KGgo="');
    expect(svg).toContain('xlink:href="data:image/png;base64,iVBORw0KGgo="');
  });
});

describe("resizeTracedSvg", () => {
  it("uses the real size and keeps the traced viewBox and the rest of the attributes", () => {
    const traced = '<svg viewBox="0 0 800 600" version="1.1" xmlns="http://www.w3.org/2000/svg" desc="x"><path d="M0 0"/></svg>';
    const out = resizeTracedSvg(traced, 800, 600, 4000, 3000);
    expect(out).toContain('<svg width="4000" height="3000" viewBox="0 0 800 600" version="1.1" xmlns="http://www.w3.org/2000/svg" desc="x">');
    expect(out).toContain('<path d="M0 0"/>');
    expect(out.match(/viewBox/g)).toHaveLength(1);
  });
  it("replaces width/height if the tracer had already set them", () => {
    const traced = '<svg width="800" height="600" xmlns="http://www.w3.org/2000/svg"></svg>';
    expect(resizeTracedSvg(traced, 800, 600, 1600, 1200)).toBe(
      '<svg width="1600" height="1200" viewBox="0 0 800 600" xmlns="http://www.w3.org/2000/svg"></svg>',
    );
  });
});
