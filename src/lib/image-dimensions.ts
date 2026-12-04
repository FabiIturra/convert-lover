import type { DetectedFormat } from "./detect-format";

export interface Dimensions {
  width: number;
  height: number;
}

/** Safe read: an out-of-range index returns 0 instead of undefined. */
const at = (b: Uint8Array, i: number): number => b[i] ?? 0;
const be16 = (b: Uint8Array, i: number) => (at(b, i) << 8) | at(b, i + 1);
const le16 = (b: Uint8Array, i: number) => at(b, i) | (at(b, i + 1) << 8);
const be32 = (b: Uint8Array, i: number) => ((at(b, i) << 24) | (at(b, i + 1) << 16) | (at(b, i + 2) << 8) | at(b, i + 3)) >>> 0;
const le32s = (b: Uint8Array, i: number) => at(b, i) | (at(b, i + 1) << 8) | (at(b, i + 2) << 16) | (at(b, i + 3) << 24);
const le24 = (b: Uint8Array, i: number) => at(b, i) | (at(b, i + 1) << 8) | (at(b, i + 2) << 16);
const tag = (b: Uint8Array, i: number) => String.fromCharCode(at(b, i), at(b, i + 1), at(b, i + 2), at(b, i + 3));

function png(b: Uint8Array): Dimensions | null {
  if (b.length < 24 || tag(b, 12) !== "IHDR") return null;
  return { width: be32(b, 16), height: be32(b, 20) };
}

function gif(b: Uint8Array): Dimensions | null {
  if (b.length < 10) return null;
  return { width: le16(b, 6), height: le16(b, 8) };
}

function bmp(b: Uint8Array): Dimensions | null {
  if (b.length < 26) return null;
  return { width: Math.abs(le32s(b, 18)), height: Math.abs(le32s(b, 22)) };
}

function webp(b: Uint8Array): Dimensions | null {
  if (b.length < 30) return null;
  const chunk = tag(b, 12);
  if (chunk === "VP8 ") {
    return { width: le16(b, 26) & 0x3fff, height: le16(b, 28) & 0x3fff };
  }
  if (chunk === "VP8L") {
    if (at(b, 20) !== 0x2f) return null;
    const b1 = at(b, 21), b2 = at(b, 22), b3 = at(b, 23), b4 = at(b, 24);
    return {
      width: 1 + (((b2 & 0x3f) << 8) | b1),
      height: 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6)),
    };
  }
  if (chunk === "VP8X") {
    return { width: 1 + le24(b, 24), height: 1 + le24(b, 27) };
  }
  return null;
}

/** Start-of-frame markers: baseline, progressive, lossless, arithmetic… (not DHT C4, JPG C8 or DAC CC). */
const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

function jpeg(b: Uint8Array): Dimensions | null {
  let i = 2;
  while (i + 9 < b.length) {
    if (at(b, i) !== 0xff) return null;
    let marker = at(b, i + 1);
    while (marker === 0xff && i + 2 < b.length) {
      i++; // fill bytes
      marker = at(b, i + 1);
    }
    if (SOF.has(marker)) {
      return { height: be16(b, i + 5), width: be16(b, i + 7) };
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2; // markers with no payload
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null; // EOI / SOS before any SOF
    i += 2 + be16(b, i + 2);
  }
  return null;
}

/**
 * Reads width and height from the file header without decoding the image.
 * Returns null if the format has no reader here or the header is incomplete.
 */
export function readDimensions(header: Uint8Array, format: DetectedFormat): Dimensions | null {
  switch (format) {
    case "png": return png(header);
    case "gif": return gif(header);
    case "bmp": return bmp(header);
    case "webp": return webp(header);
    case "jpeg": return jpeg(header);
    default: return null;
  }
}
