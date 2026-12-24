import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { formatDuration, inspectAny } from "./inspect-file";
import type { ProbeResult } from "./media-protocol";
import { FIXTURES } from "./test-fixtures";

const root = fileURLToPath(new URL("../../tests/fixtures/", import.meta.url));
const fixture = (path: string, as = path.split("/").pop()!) => new File([readFileSync(root + path)], as);
const video: ProbeResult = {
  readable: true, hasVideo: true, hasAudio: true, canDecodeVideo: true, canDecodeAudio: true, duration: 42, width: 1920, height: 1080, hdr: "hlg",
};
const probe = async () => video;

describe("inspectAny: one entry point for every file", () => {
  it.each([
    ["docs/tres-paginas.pdf", "document", "pdf"],
    ["docs/informe.docx", "document", "docx"],
    ["docs/libro.xls", "document", "xls"],
    ["docs/libro.ods", "document", "ods"],
    ["docs/datos.csv", "document", "csv"],
    ["docs/notas.md", "document", "md"],
    ["media/clip.mov", "video", "mov"],
    ["media/clip.wmv", "video", "asf"],
  ])("%s → %s:%s", async (path, family, format) => {
    expect((await inspectAny(fixture(path), probe)).source).toEqual({ family, format });
  });

  it("identifies images by content even with another extension", async () => {
    const png = new File([Buffer.from(FIXTURES.png_37x21, "base64")], "foto.mp4");
    expect(await inspectAny(png, probe)).toMatchObject({ source: { family: "image", format: "png" }, meta: "37×21" });
  });

  it("an MP4 without a video track is audio", async () => {
    const r = await inspectAny(fixture("media/clip.mp4"), async () => ({ ...video, hasVideo: false, width: null, height: null, hdr: null }));
    expect(r.source).toEqual({ family: "audio", format: "mp4" });
  });

  it("reports duration, size and HDR", async () => {
    const r = await inspectAny(fixture("media/clip.mov"), probe);
    expect(r.meta).toBe("0:42 · 1920×1080 · HDR");
    expect(r.media?.hdr).toBe("hlg");
  });

  it("a CSV that starts with BM is not a BMP", async () => {
    const csv = new File(["BMW,modelo\nX1,2024\n"], "autos.csv");
    expect((await inspectAny(csv, probe)).source).toEqual({ family: "document", format: "csv" });
  });

  it("rejects disguised, unsupported and empty files with a clear message", async () => {
    await expect(inspectAny(fixture("media/falso.mp4"), probe)).rejects.toThrow(/No reconocemos/);
    await expect(inspectAny(new File([new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0])], "foto.png"), probe)).rejects.toThrow(/No reconocemos/);
    await expect(inspectAny(fixture("docs/bomba.docx"), probe)).rejects.toThrow(/zip bomb/i);
    await expect(inspectAny(fixture("docs/presentacion.pptx"), probe)).rejects.toThrow(/PPTX/);
    await expect(inspectAny(new File([], "nada.png"), probe)).rejects.toThrow(/vacío/);
  });
});

describe("formatDuration", () => {
  it("formats minutes and hours", () => {
    expect(formatDuration(42)).toBe("0:42");
    expect(formatDuration(3725)).toBe("1:02:05");
    expect(formatDuration(null)).toBeNull();
  });
});
