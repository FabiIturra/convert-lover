import { describe, it, expect } from "vitest";
import { detectFormat } from "./detect-format";

const bytes = (...v: number[]) => new Uint8Array(v);
const text = (s: string) => new TextEncoder().encode(s);
const ftyp = (brand: string) =>
  new Uint8Array([0, 0, 0, 0x20, ...text("ftyp"), ...text(brand), 0, 0, 0, 0]);

describe("detectFormat (magic bytes)", () => {
  it.each([
    ["png", bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0)],
    ["jpeg", bytes(0xff, 0xd8, 0xff, 0xe0)],
    ["gif", text("GIF89a......")],
    ["webp", new Uint8Array([...text("RIFF"), 0, 0, 0, 0, ...text("WEBP")])],
    ["pdf", text("%PDF-1.7")],
    ["zip", bytes(0x50, 0x4b, 0x03, 0x04)],
    ["webm", bytes(0x1a, 0x45, 0xdf, 0xa3)],
    ["tiff", bytes(0x49, 0x49, 0x2a, 0x00)],
    ["tiff", bytes(0x4d, 0x4d, 0x00, 0x2a)],
    ["ico", bytes(0x00, 0x00, 0x01, 0x00)],
    ["bmp", text("BM....")],
    ["avif", ftyp("avif")],
    ["heic", ftyp("heic")],
    ["mov", ftyp("qt  ")],
    ["mp4", ftyp("isom")],
    ["svg", text('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>')],
    ["svg", text("﻿  <svg viewBox='0 0 1 1'></svg>")],
  ])("detects %s", (expected, input) => {
    expect(detectFormat(input)).toBe(expected);
  });

  it("ignores the extension: an executable renamed .png is unknown", () => {
    expect(detectFormat(bytes(0x4d, 0x5a, 0x90, 0x00))).toBe("unknown"); // MZ (Windows .exe)
  });

  it("does not treat arbitrary XML as SVG", () => {
    expect(detectFormat(text('<?xml version="1.0"?><note></note>'))).toBe("unknown");
  });

  it("handles empty or truncated files", () => {
    expect(detectFormat(new Uint8Array())).toBe("unknown");
    expect(detectFormat(bytes(0x89, 0x50))).toBe("unknown");
  });
});
