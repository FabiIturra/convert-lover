import { describe, it, expect } from "vitest";
import { ffmpegArgs, kindFromContainer, outputsFor, targetHeight, MEDIA_OUTPUTS } from "./media-formats";

describe("outputsFor", () => {
  it("video: the 4 video formats first (MP4 by default), then the audio ones to extract audio", () => {
    expect(outputsFor("video")).toEqual(["mp4", "webm", "mov", "mkv", "mp3", "m4a", "wav", "ogg", "flac"]);
  });
  it("audio: audio formats only", () => {
    expect(outputsFor("audio").every((o) => MEDIA_OUTPUTS[o].kind === "audio")).toBe(true);
  });
});

describe("kindFromContainer", () => {
  it("settles the kind only when the container leaves no doubt", () => {
    expect(kindFromContainer("wav")).toBe("audio");
    expect(kindFromContainer("m4a")).toBe("audio");
    expect(kindFromContainer("mov")).toBe("video");
    expect(kindFromContainer("mp4")).toBeNull();
    expect(kindFromContainer("ogg")).toBeNull();
  });
});

describe("targetHeight", () => {
  it("never upscales", () => {
    expect(targetHeight(720, 480)).toBeNull();
    expect(targetHeight(720, 720)).toBeNull();
    expect(targetHeight(720, 1080)).toBe(720);
    expect(targetHeight("original", 2160)).toBeNull();
  });
  it("without a known height, applies the target", () => {
    expect(targetHeight(480, null)).toBe(480);
  });
});

describe("ffmpegArgs", () => {
  const opts = { resolution: "original" as const, quality: "media" as const };

  it("MP4: H.264 + AAC, fast start, without the original metadata", () => {
    const a = ffmpegArgs("/in/a.wmv", "out.mp4", "mp4", opts);
    expect(a).toEqual(expect.arrayContaining(["libx264", "aac", "+faststart", "yuv420p"]));
    expect(a.slice(a.indexOf("-map_metadata"), a.indexOf("-map_metadata") + 2)).toEqual(["-map_metadata", "-1"]);
    expect(a.at(-1)).toBe("out.mp4");
  });

  it("WebM: VP9 + Opus", () => {
    expect(ffmpegArgs("i", "o.webm", "webm", opts)).toEqual(expect.arrayContaining(["libvpx-vp9", "libopus"]));
  });

  it("scaling never enlarges and keeps even sizes", () => {
    const a = ffmpegArgs("i", "o.mp4", "mp4", { resolution: 720, quality: "alta" });
    expect(a[a.indexOf("-vf") + 1]).toBe("scale=-2:'min(720,ih)'");
  });

  it("audio outputs drop the video (extract audio)", () => {
    for (const out of ["mp3", "m4a", "wav", "ogg", "flac"] as const) {
      const a = ffmpegArgs("i", `o.${out}`, out, opts);
      expect(a).toContain("-vn");
      expect(a).not.toContain("-vf");
    }
    expect(ffmpegArgs("i", "o.mp3", "mp3", opts)).toContain("libmp3lame");
    expect(ffmpegArgs("i", "o.wav", "wav", opts)).toContain("pcm_s16le");
  });

  it("a video without audio does not fail: the audio map is optional", () => {
    expect(ffmpegArgs("i", "o.mp4", "mp4", opts)).toContain("0:a:0?");
  });

  it("HDR is tone mapped to BT.709, after scaling; audio outputs ignore it", () => {
    const a = ffmpegArgs("i", "o.mp4", "mp4", { resolution: 720, quality: "media" }, "hlg");
    const vf = a[a.indexOf("-vf") + 1]!;
    expect(vf).toMatch(/^scale=.*zscale=tin=arib-std-b67.*tonemap=tonemap=mobius/);
    expect(a[a.indexOf("-color_trc") + 1]).toBe("bt709");
    expect(ffmpegArgs("i", "o.webm", "webm", opts, "pq").join(" ")).toContain("tin=smpte2084");
    expect(ffmpegArgs("i", "o.mp3", "mp3", opts, "hlg")).not.toContain("-vf");
    expect(ffmpegArgs("i", "o.mp4", "mp4", opts)).not.toContain("-vf");
  });

  it("safe codecs only change the outputs that use VP9 or Opus", () => {
    expect(ffmpegArgs("i", "o.webm", "webm", opts, null, true)).toEqual(expect.arrayContaining(["libvpx", "libvorbis"]));
    expect(ffmpegArgs("i", "o.ogg", "ogg", opts, null, true)).toContain("libvorbis");
    expect(ffmpegArgs("i", "o.mp4", "mp4", opts, null, true)).toEqual(ffmpegArgs("i", "o.mp4", "mp4", opts));
  });

  it("quality changes the CRF", () => {
    const crf = (q: "alta" | "baja") => {
      const a = ffmpegArgs("i", "o.mp4", "mp4", { resolution: "original", quality: q });
      return Number(a[a.indexOf("-crf") + 1]);
    };
    expect(crf("alta")).toBeLessThan(crf("baja"));
  });
});
