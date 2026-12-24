import { formatBytes } from "./files";
import { FFMPEG_ONLY, kindFromContainer, MEDIA_LIMITS, type MediaContainer, type MediaKind } from "./media-formats";

const ascii = (b: Uint8Array, start: number, len: number) =>
  String.fromCharCode(...b.subarray(start, start + len));

const ASF_GUID = [0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11];

/** Bytes needed to identify any of the containers (MPEG-TS needs 2 packets of 188). */
export const MEDIA_HEADER_BYTES = 4096;

/**
 * Container from the first bytes of the file, never from the extension
 * (a renamed .exe is not a video). null = not a format we recognize.
 */
export function detectContainer(b: Uint8Array): MediaContainer | null {
  if (b.length < 12) return null;

  // ISO BMFF: "ftyp" at offset 4, then the major brand
  if (ascii(b, 4, 4) === "ftyp") {
    const brand = ascii(b, 8, 4);
    if (brand === "qt  ") return "mov";
    if (brand === "M4A " || brand === "M4B " || brand === "M4P ") return "m4a";
    if (brand.startsWith("3g")) return "3gp";
    return "mp4";
  }
  // EBML (Matroska / WebM): the DocType says which one
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) {
    return ascii(b, 0, Math.min(b.length, 64)).includes("webm") ? "webm" : "mkv";
  }
  if (ascii(b, 0, 4) === "RIFF") {
    const form = ascii(b, 8, 4);
    if (form === "WAVE") return "wav";
    if (form === "AVI ") return "avi";
    return null;
  }
  if (ascii(b, 0, 4) === "OggS") return "ogg";
  if (ascii(b, 0, 4) === "fLaC") return "flac";
  if (ascii(b, 0, 3) === "FLV") return "flv";
  if (ASF_GUID.every((v, i) => b[i] === v)) return "asf";
  if (ascii(b, 0, 3) === "ID3") return "mp3"; // ID3v2 tag in front of the frames
  if (b.length >= 189 && b[0] === 0x47 && b[188] === 0x47) return "ts";
  // MPEG audio frame sync: 11 bits set. Layer 00 = ADTS (AAC); 01/10/11 = MP3/MP2/MP1
  if (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0) {
    const layer = (b[1]! >> 1) & 0b11;
    if (layer === 0 && (b[1]! & 0xf0) === 0xf0) return "aac";
    if (layer !== 0) return "mp3";
  }
  return null;
}

export interface MediaInfo {
  container: MediaContainer;
  /** Known only from the container; null = look at the tracks (mp4, webm, mkv, ogg…). */
  kind: MediaKind | null;
  /** Mediabunny cannot read it: straight to ffmpeg.wasm. */
  ffmpegOnly: boolean;
}

/** Validates content and size. Throws an error with a message for the user. */
export async function inspectMedia(file: File): Promise<MediaInfo> {
  const head = new Uint8Array(await file.slice(0, MEDIA_HEADER_BYTES).arrayBuffer());
  const container = detectContainer(head);
  if (!container) throw new Error("No es un archivo de video o audio compatible.");

  const ffmpegOnly = FFMPEG_ONLY.has(container);
  const limit = ffmpegOnly ? MEDIA_LIMITS.maxFallbackBytes : MEDIA_LIMITS.maxBytes;
  if (file.size > limit) {
    throw new Error(`El archivo pesa ${formatBytes(file.size)}; el máximo para este formato es ${formatBytes(limit)}.`);
  }

  let kind = kindFromContainer(container);
  // ASF is both WMV and WMA: here the extension only breaks the tie between two valid readings
  if (container === "asf") kind = /\.wma$/i.test(file.name) ? "audio" : "video";
  return { container, kind, ffmpegOnly };
}
