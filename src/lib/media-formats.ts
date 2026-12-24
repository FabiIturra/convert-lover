/**
 * Video and audio: containers the app recognizes, outputs and options.
 * Pure logic (no browser APIs) so it can be unit-tested.
 */

import type { HdrTransfer } from "./hdr";

/** Container detected from the magic bytes. */
export type MediaContainer =
  | "mp4" | "mov" | "m4a" | "3gp" | "webm" | "mkv" | "avi" | "ts" | "asf" | "flv"
  | "wav" | "mp3" | "ogg" | "flac" | "aac";

export type MediaKind = "video" | "audio";

export type MediaOutput = "mp4" | "webm" | "mov" | "mkv" | "mp3" | "wav" | "ogg" | "flac" | "m4a";

export type Resolution = "original" | 1080 | 720 | 480;
export type MediaQuality = "alta" | "media" | "baja";
export interface MediaOptions {
  resolution: Resolution;
  quality: MediaQuality;
}

export interface MediaOutputSpec {
  label: string;
  short: string;
  ext: string;
  mime: string;
  /** "video" = keeps the image; "audio" = audio only (on a video input, it extracts the audio). */
  kind: MediaKind;
  note?: string;
}

export const MEDIA_OUTPUTS: Record<MediaOutput, MediaOutputSpec> = {
  mp4: { label: "MP4 (H.264 / AAC)", short: "MP4", ext: "mp4", mime: "video/mp4", kind: "video", note: "MP4 es el formato que se reproduce en todos lados." },
  webm: { label: "WebM", short: "WebM", ext: "webm", mime: "video/webm", kind: "video" },
  mov: { label: "MOV (QuickTime)", short: "MOV", ext: "mov", mime: "video/quicktime", kind: "video" },
  mkv: { label: "MKV (Matroska)", short: "MKV", ext: "mkv", mime: "video/x-matroska", kind: "video", note: "MKV conserva el códec original cuando puede, así que es la conversión más rápida." },
  mp3: { label: "MP3", short: "MP3", ext: "mp3", mime: "audio/mpeg", kind: "audio" },
  m4a: { label: "M4A (AAC)", short: "M4A", ext: "m4a", mime: "audio/mp4", kind: "audio" },
  wav: { label: "WAV (sin compresión)", short: "WAV", ext: "wav", mime: "audio/wav", kind: "audio", note: "WAV no comprime: el archivo queda mucho más grande." },
  ogg: { label: "OGG", short: "OGG", ext: "ogg", mime: "audio/ogg", kind: "audio" },
  flac: { label: "FLAC (sin pérdida)", short: "FLAC", ext: "flac", mime: "audio/flac", kind: "audio", note: "FLAC no pierde calidad, pero no recupera la que el original ya había perdido." },
};

export const VIDEO_OUTPUTS: MediaOutput[] = ["mp4", "webm", "mov", "mkv"];
export const AUDIO_OUTPUTS: MediaOutput[] = ["mp3", "m4a", "wav", "ogg", "flac"];

/** A video can become video or audio (extract); an audio file only audio. The first is the default. */
export function outputsFor(kind: MediaKind): MediaOutput[] {
  return kind === "video" ? [...VIDEO_OUTPUTS, ...AUDIO_OUTPUTS] : AUDIO_OUTPUTS;
}

export const CONTAINER_LABEL: Record<MediaContainer, string> = {
  mp4: "MP4", mov: "MOV", m4a: "M4A", "3gp": "3GP", webm: "WebM", mkv: "MKV", avi: "AVI", ts: "MPEG-TS",
  asf: "WMV", flv: "FLV", wav: "WAV", mp3: "MP3", ogg: "OGG", flac: "FLAC", aac: "AAC",
};

/** Containers Mediabunny cannot read: they go straight to ffmpeg.wasm. */
export const FFMPEG_ONLY: ReadonlySet<MediaContainer> = new Set(["asf", "flv", "3gp"]);

/** Kind when the container settles it; null = it can hold either (look at the tracks). */
export function kindFromContainer(c: MediaContainer): MediaKind | null {
  if (c === "wav" || c === "mp3" || c === "flac" || c === "aac" || c === "m4a") return "audio";
  if (c === "avi" || c === "flv" || c === "mov" || c === "3gp") return "video";
  return null; // mp4, webm, mkv, ogg, ts, asf (WMV or WMA)
}

export const MEDIA_LIMITS = {
  /** Mediabunny reads the input in pieces; the output stays in memory. */
  maxBytes: 2 * 1024 ** 3, // 2 GB
  /** ffmpeg.wasm (32-bit WASM): the output lives inside its memory. */
  maxFallbackBytes: 1024 ** 3, // 1 GB
};

/** Target height, never above the original (null = keep it). */
export function targetHeight(resolution: Resolution, sourceHeight: number | null): number | null {
  if (resolution === "original") return null;
  if (sourceHeight !== null && sourceHeight <= resolution) return null;
  return resolution;
}

// ---------- ffmpeg.wasm (compatibility engine) ----------

const CRF_X264: Record<MediaQuality, number> = { alta: 20, media: 24, baja: 30 };
const CRF_VP9: Record<MediaQuality, number> = { alta: 31, media: 36, baja: 42 };
const VP8_MAX_BITRATE: Record<MediaQuality, string> = { alta: "8M", media: "4M", baja: "1500k" };
const AUDIO_KBPS: Record<MediaQuality, number> = { alta: 192, media: 128, baja: 96 };
const MP3_VBR: Record<MediaQuality, number> = { alta: 2, media: 4, baja: 6 }; // LAME -q:a (0 = best)

/**
 * HDR → SDR: to linear light with reference white at 203 nits, to the BT.709 gamut, and tone mapping.
 * "mobius" leaves normal tones as they are and only compresses the highlights.
 */
const toneMapFilter = (hdr: HdrTransfer) =>
  `zscale=tin=${hdr === "hlg" ? "arib-std-b67" : "smpte2084"}:pin=bt2020:min=bt2020nc:rin=tv:t=linear:npl=203,format=gbrpf32le,` +
  "zscale=p=bt709,tonemap=tonemap=mobius:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p";

/**
 * ffmpeg arguments for each output. Fast presets: in WASM without SIMD-heavy
 * paths every frame counts. safeCodecs: VP8/Vorbis instead of VP9/Opus, whose WASM build crashes with some files.
 * Scaling never enlarges (min(height, ih)) and keeps even sizes (-2).
 */
export function ffmpegArgs(input: string, output: string, out: MediaOutput, opts: MediaOptions, hdr: HdrTransfer | null = null, safeCodecs = false): string[] {
  const args = ["-hide_banner", "-nostdin", "-i", input, "-map_metadata", "-1"];
  const spec = MEDIA_OUTPUTS[out];
  const kbps = `${AUDIO_KBPS[opts.quality]}k`;

  if (spec.kind === "video") {
    args.push("-map", "0:v:0", "-map", "0:a:0?");
    // Scale first: tone mapping is the expensive step
    const filters: string[] = [];
    if (opts.resolution !== "original") filters.push(`scale=-2:'min(${opts.resolution},ih)'`);
    if (hdr) filters.push(toneMapFilter(hdr));
    if (filters.length > 0) args.push("-vf", filters.join(","));
    if (hdr) args.push("-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709");
    if (out === "webm" && safeCodecs) {
      args.push(
        "-c:v", "libvpx", "-b:v", VP8_MAX_BITRATE[opts.quality], "-crf", "10", "-deadline", "realtime", "-cpu-used", "5",
        "-c:a", "libvorbis", "-b:a", kbps,
      );
    } else if (out === "webm") {
      args.push(
        "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", String(CRF_VP9[opts.quality]),
        "-deadline", "realtime", "-cpu-used", "8", "-row-mt", "1",
        "-c:a", "libopus", "-b:a", kbps,
      );
    } else {
      args.push(
        "-c:v", "libx264", "-preset", "veryfast", "-crf", String(CRF_X264[opts.quality]), "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", kbps,
      );
      if (out === "mp4" || out === "mov") args.push("-movflags", "+faststart");
    }
  } else {
    args.push("-vn", "-map", "0:a:0");
    switch (out) {
      case "mp3": args.push("-c:a", "libmp3lame", "-q:a", String(MP3_VBR[opts.quality])); break;
      case "m4a": args.push("-c:a", "aac", "-b:a", kbps, "-movflags", "+faststart"); break;
      case "wav": args.push("-c:a", "pcm_s16le"); break;
      case "ogg": args.push("-c:a", safeCodecs ? "libvorbis" : "libopus", "-b:a", kbps); break;
      case "flac": args.push("-c:a", "flac"); break;
    }
  }
  args.push("-y", output);
  return args;
}
