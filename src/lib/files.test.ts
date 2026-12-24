import { describe, it, expect } from "vitest";
import { baseName, convertedName, uniqueOutputName, formatBytes, fitWithin } from "./files";

describe("baseName", () => {
  it.each([
    ["foto.png", "foto"],
    ["vacaciones 2026.HEIC", "vacaciones 2026"],
    ["../../etc/passwd", "passwd"],
    ["C:\\Users\\fabi\\scan.final.jpg", "scan.final"],
    ['mal:nombre*?"<>|.webp', "mal_nombre______"],
    [".oculto", "oculto"],
    ["...", "imagen"],
    ["", "imagen"],
  ])("%s → %s", (input, expected) => {
    expect(baseName(input)).toBe(expected);
  });

  it("caps very long names", () => {
    expect(baseName("a".repeat(300) + ".png")).toHaveLength(120);
  });
});

describe("convertedName", () => {
  it("changes the extension", () => {
    expect(convertedName("vacaciones.MOV", "mp4", new Set())).toBe("vacaciones.mp4");
  });
  it("does not look like the original when the format is the same, and stays unique", () => {
    const taken = new Set<string>();
    expect(convertedName("clip.MP4", "mp4", taken)).toBe("clip (convertido).mp4");
    expect(convertedName("clip.mp4", "mp4", taken)).toBe("clip (convertido) (2).mp4");
  });
});

describe("uniqueOutputName", () => {
  it("does not repeat names within the batch (case-insensitive)", () => {
    const taken = new Set<string>();
    expect(uniqueOutputName("foto.png", "jpg", taken)).toBe("foto.jpg");
    expect(uniqueOutputName("FOTO.webp", "jpg", taken)).toBe("FOTO (2).jpg");
    expect(uniqueOutputName("foto.heic", "jpg", taken)).toBe("foto (3).jpg");
    expect(uniqueOutputName("foto.png", "png", taken)).toBe("foto.png");
  });
});

describe("formatBytes", () => {
  it.each([
    [0, "0 B"],
    [512, "512 B"],
    [1536, "1,5 KB"],
    [5 * 1024 * 1024, "5 MB"],
    [-1, "—"],
  ])("%i → %s", (n, expected) => {
    expect(formatBytes(n)).toBe(expected);
  });
});

describe("fitWithin", () => {
  it("scales down while keeping the aspect ratio", () => {
    expect(fitWithin(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500 });
    expect(fitWithin(1000, 4000, 1000)).toEqual({ width: 250, height: 1000 });
  });
  it("never upscales and ignores null", () => {
    expect(fitWithin(800, 600, 2000)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(8000, 6000, null)).toEqual({ width: 8000, height: 6000 });
  });
});
