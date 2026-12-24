import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { detectContainer, inspectMedia } from "./media-detect";

// Real files generated with ffmpeg (tests/fixtures/media)
const dir = fileURLToPath(new URL("../../tests/fixtures/media/", import.meta.url));
const bytes = (name: string) => new Uint8Array(readFileSync(dir + name));
const fixture = (name: string, as = name) => new File([readFileSync(dir + name)], as);

describe("detectContainer (real files)", () => {
  it.each([
    ["clip.mp4", "mp4"],
    ["clip.mov", "mov"],
    ["clip.webm", "webm"],
    ["clip.mkv", "mkv"],
    ["clip.wmv", "asf"],
    ["clip.flv", "flv"],
    ["tono.wav", "wav"],
    ["tono.mp3", "mp3"],
    ["tono-sin-id3.mp3", "mp3"],
    ["tono.ogg", "ogg"],
    ["tono.flac", "flac"],
    ["tono.m4a", "m4a"],
    ["tono.aac", "aac"],
  ])("%s → %s", (name, container) => {
    expect(detectContainer(bytes(name))).toBe(container);
  });

  it("rejects text, empty files and random bytes", () => {
    expect(detectContainer(bytes("falso.mp4"))).toBeNull();
    expect(detectContainer(new Uint8Array(0))).toBeNull();
    expect(detectContainer(new Uint8Array(64).fill(0x41))).toBeNull();
  });

  it("does not take a RIFF that is neither WAV nor AVI (e.g. WebP)", () => {
    const webp = new TextEncoder().encode("RIFF\u0000\u0000\u0000\u0000WEBPVP8 ");
    expect(detectContainer(webp)).toBeNull();
  });

  it("detects MPEG-TS by the sync byte of two consecutive packets", () => {
    const ts = new Uint8Array(376);
    ts[0] = ts[188] = 0x47;
    expect(detectContainer(ts)).toBe("ts");
  });
});

describe("inspectMedia", () => {
  it("identifies by content: an MP3 renamed .mp4 is still MP3 (audio)", async () => {
    expect(await inspectMedia(fixture("tono.mp3", "cancion.mp4"))).toEqual({ container: "mp3", kind: "audio", ffmpegOnly: false });
  });

  it("leaves the kind open where the container can hold video or audio", async () => {
    expect((await inspectMedia(fixture("clip.mp4"))).kind).toBeNull();
    expect((await inspectMedia(fixture("clip.webm"))).kind).toBeNull();
  });

  it("sends WMV and FLV to the compatibility engine", async () => {
    expect(await inspectMedia(fixture("clip.wmv"))).toEqual({ container: "asf", kind: "video", ffmpegOnly: true });
    expect((await inspectMedia(fixture("clip.flv"))).ffmpegOnly).toBe(true);
  });

  it("treats ASF named .wma as audio", async () => {
    expect((await inspectMedia(fixture("clip.wmv", "tema.wma"))).kind).toBe("audio");
  });

  it("rejects a text file renamed .mp4", async () => {
    await expect(inspectMedia(fixture("falso.mp4"))).rejects.toThrow(/no es un archivo de video o audio/i);
  });

  it("rejects files above the limit before reading them", async () => {
    const huge = new File([bytes("clip.mp4")], "enorme.mp4");
    Object.defineProperty(huge, "size", { value: 3 * 1024 ** 3 });
    await expect(inspectMedia(huge)).rejects.toThrow(/máximo/);
  });
});
