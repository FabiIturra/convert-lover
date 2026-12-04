/**
 * 24-bit BMP writer (BITMAPINFOHEADER, uncompressed). It is the most compatible variant:
 * Windows Paint, macOS Preview, Photoshop and any viewer open it.
 * BMP has no reliable transparency: the canvas already arrives with the background filled.
 */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array; // RGBA
}

export function encodeBmp({ width, height, data }: Pixels): Uint8Array<ArrayBuffer> {
  if (width <= 0 || height <= 0) throw new Error("Dimensiones inválidas para BMP.");
  const rowSize = Math.ceil((width * 3) / 4) * 4; // each row is padded to a multiple of 4 bytes
  const imageSize = rowSize * height;
  const fileSize = 14 + 40 + imageSize;
  const out = new Uint8Array(fileSize);
  const v = new DataView(out.buffer);

  // BITMAPFILEHEADER
  out[0] = 0x42; // B
  out[1] = 0x4d; // M
  v.setUint32(2, fileSize, true);
  v.setUint32(10, 14 + 40, true); // pixel data offset

  // BITMAPINFOHEADER
  v.setUint32(14, 40, true);
  v.setInt32(18, width, true);
  v.setInt32(22, height, true); // positive = rows stored bottom-up
  v.setUint16(26, 1, true); // planes
  v.setUint16(28, 24, true); // bits per pixel
  v.setUint32(30, 0, true); // BI_RGB (uncompressed)
  v.setUint32(34, imageSize, true);
  v.setInt32(38, 2835, true); // 72 DPI in pixels per meter
  v.setInt32(42, 2835, true);

  let o = 54;
  for (let y = height - 1; y >= 0; y--) {
    let i = y * width * 4;
    for (let x = 0; x < width; x++, i += 4) {
      out[o++] = data[i + 2] ?? 0; // B
      out[o++] = data[i + 1] ?? 0; // G
      out[o++] = data[i] ?? 0; // R
    }
    o += rowSize - width * 3; // padding (already zero)
  }
  return out;
}
