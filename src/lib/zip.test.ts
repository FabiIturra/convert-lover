import { describe, it, expect } from "vitest";
import { crc32, createZipParts } from "./zip";

const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

describe("crc32", () => {
  it("matches the standard reference value", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });
});

describe("createZipParts", () => {
  const a = new TextEncoder().encode("hola");
  const b = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00]);
  const zip = concat(createZipParts([
    { name: "año ñandú.txt", data: a, date: new Date(2026, 11, 3, 23, 55, 10) },
    { name: "foto.jpg", data: b },
  ]));
  const view = new DataView(zip.buffer);

  it("starts with a local header and ends with the end-of-central-directory record", () => {
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    const eocd = zip.length - 22;
    expect(view.getUint32(eocd, true)).toBe(0x06054b50);
    expect(view.getUint16(eocd + 10, true)).toBe(2); // total entries
  });

  it("the central directory points to the right offsets", () => {
    const eocd = zip.length - 22;
    const cdOffset = view.getUint32(eocd + 16, true);
    expect(view.getUint32(cdOffset, true)).toBe(0x02014b50);
    expect(view.getUint32(cdOffset + 42, true)).toBe(0); // first file at 0
    expect(view.getUint32(cdOffset + 16, true)).toBe(crc32(a));
  });

  it("stores the data uncompressed, with UTF-8 names", () => {
    const nameLen = view.getUint16(26, true);
    const name = new TextDecoder().decode(zip.subarray(30, 30 + nameLen));
    expect(name).toBe("año ñandú.txt");
    expect(view.getUint16(6, true) & 0x0800).toBe(0x0800);
    expect(new TextDecoder().decode(zip.subarray(30 + nameLen, 30 + nameLen + a.length))).toBe("hola");
  });
});
