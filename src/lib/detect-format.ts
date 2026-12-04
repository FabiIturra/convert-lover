/**
 * Detects a file's real format from its first bytes (magic bytes), ignoring the extension.
 * A file named "photo.png" that is really an executable is detected as "unknown" and rejected.
 */

export type DetectedFormat =
  | "png" | "jpeg" | "gif" | "webp" | "bmp" | "tiff" | "ico"
  | "avif" | "heic" | "svg"
  | "pdf" | "zip" | "mp4" | "mov" | "webm"
  | "unknown";

/** How many bytes to read from the start of the file; enough for every signature below. */
export const HEADER_BYTES = 512;

const ascii = (b: Uint8Array, start: number, end: number) =>
  String.fromCharCode(...b.subarray(start, end));

const startsWith = (b: Uint8Array, sig: number[], offset = 0) =>
  b.length >= offset + sig.length && sig.every((v, i) => b[offset + i] === v);

/** Brands of the ISO-BMFF "ftyp" box (AVIF, HEIC, MP4, MOV). */
function detectFtyp(b: Uint8Array): DetectedFormat | null {
  if (b.length < 12 || ascii(b, 4, 8) !== "ftyp") return null;
  const brand = ascii(b, 8, 12);
  if (brand === "avif" || brand === "avis") return "avif";
  if (["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].includes(brand)) return "heic";
  if (brand === "qt  ") return "mov";
  return "mp4"; // isom, iso2, mp41, mp42, M4V, dash…
}

function detectSvg(b: Uint8Array): boolean {
  // SVG is text: drop the BOM and leading whitespace, then look for the <svg tag
  const text = new TextDecoder("utf-8", { fatal: false })
    .decode(b)
    .replace(/^﻿/, "")
    .trimStart()
    .toLowerCase();
  return (text.startsWith("<?xml") || text.startsWith("<svg") || text.startsWith("<!--")) &&
    text.includes("<svg");
}

export function detectFormat(header: Uint8Array): DetectedFormat {
  const b = header;
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  if (startsWith(b, [0xff, 0xd8, 0xff])) return "jpeg";
  if (b.length >= 6 && (ascii(b, 0, 6) === "GIF87a" || ascii(b, 0, 6) === "GIF89a")) return "gif";
  if (b.length >= 12 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP") return "webp";
  if (startsWith(b, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "pdf"; // %PDF-
  if (startsWith(b, [0x50, 0x4b, 0x03, 0x04])) return "zip"; // also DOCX/XLSX/PPTX
  if (startsWith(b, [0x1a, 0x45, 0xdf, 0xa3])) return "webm"; // EBML (WebM/MKV)
  if (startsWith(b, [0x49, 0x49, 0x2a, 0x00]) || startsWith(b, [0x4d, 0x4d, 0x00, 0x2a])) return "tiff";
  if (startsWith(b, [0x00, 0x00, 0x01, 0x00])) return "ico";
  if (startsWith(b, [0x42, 0x4d])) return "bmp"; // BM
  const ftyp = detectFtyp(b);
  if (ftyp) return ftyp;
  if (detectSvg(b)) return "svg";
  return "unknown";
}

/** Reads only the header (not the whole file) and detects the format. */
export async function detectFileFormat(file: Blob): Promise<DetectedFormat> {
  const buf = await file.slice(0, HEADER_BYTES).arrayBuffer();
  return detectFormat(new Uint8Array(buf));
}

export const IMAGE_FORMATS: ReadonlySet<DetectedFormat> = new Set([
  "png", "jpeg", "gif", "webp", "bmp", "tiff", "ico", "avif", "heic", "svg",
]);
