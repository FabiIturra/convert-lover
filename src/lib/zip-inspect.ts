/**
 * Reads the CENTRAL DIRECTORY of a ZIP without decompressing anything. It is used to:
 * 1) identify DOCX / XLSX / ODS (all ZIP inside) by their internal files;
 * 2) stop "zip bombs" before handing the file to mammoth or SheetJS: those decompress
 *    everything in memory, and a 50 KB file can blow up into gigabytes.
 */

export interface ZipEntry {
  name: string;
  compressedSize: number;
  uncompressedSize: number;
}

const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const ZIP64_EOCD_LOCATOR_SIG = 0x07064b50;
/** The EOCD record is at the end: 22 bytes + a comment of up to 65,535. */
export const ZIP_TAIL_BYTES = 22 + 0xffff;

function findEocd(view: DataView): number {
  for (let i = view.byteLength - 22; i >= 0; i--) {
    if (view.getUint32(i, true) === EOCD_SIG) return i;
  }
  return -1;
}

/**
 * Parses the central directory. `tail` = the last bytes of the file (at least ZIP_TAIL_BYTES),
 * `readRange` reads [start, end) of the full file (the directory may be outside the tail).
 */
export async function listZipEntries(
  fileSize: number,
  readRange: (start: number, end: number) => Promise<Uint8Array>,
): Promise<ZipEntry[]> {
  const tailStart = Math.max(0, fileSize - ZIP_TAIL_BYTES);
  const tail = await readRange(tailStart, fileSize);
  const tv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  const eocd = findEocd(tv);
  if (eocd < 0) throw new Error("ZIP dañado: no se encontró el índice del archivo.");
  if (eocd >= 20 && tv.getUint32(eocd - 20, true) === ZIP64_EOCD_LOCATOR_SIG) {
    throw new Error("Documento demasiado grande (ZIP64): no compatible.");
  }

  const total = tv.getUint16(eocd + 10, true);
  const cdSize = tv.getUint32(eocd + 12, true);
  const cdOffset = tv.getUint32(eocd + 16, true);
  if (cdOffset + cdSize > fileSize) throw new Error("ZIP dañado: índice fuera de rango.");

  const cd = await readRange(cdOffset, cdOffset + cdSize);
  const v = new DataView(cd.buffer, cd.byteOffset, cd.byteLength);
  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  let p = 0;
  for (let i = 0; i < total; i++) {
    if (p + 46 > cd.length || v.getUint32(p, true) !== CD_SIG) throw new Error("ZIP dañado: entrada inválida.");
    const compressedSize = v.getUint32(p + 20, true);
    const uncompressedSize = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const name = decoder.decode(cd.subarray(p + 46, p + 46 + nameLen));
    entries.push({ name, compressedSize, uncompressedSize });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

export const ZIP_LIMITS = {
  /** Total uncompressed size allowed (a 500-page DOCX with images weighs far less). */
  maxUncompressed: 512 * 1024 * 1024,
  /** Uncompressed/compressed ratio per entry; legitimate XML compresses ~10–30×, bombs >1000×. */
  maxRatio: 200,
  maxEntries: 10_000,
};

/** Throws a clear error if the ZIP looks like a bomb. */
export function assertSafeZip(entries: ZipEntry[], limits = ZIP_LIMITS): void {
  if (entries.length > limits.maxEntries) throw new Error("El documento tiene demasiados archivos internos.");
  let total = 0;
  for (const e of entries) {
    total += e.uncompressedSize;
    if (e.compressedSize > 0 && e.uncompressedSize / e.compressedSize > limits.maxRatio && e.uncompressedSize > 10 * 1024 * 1024) {
      throw new Error("El documento tiene una compresión sospechosa (posible “zip bomb”) y no se procesará.");
    }
  }
  if (total > limits.maxUncompressed) {
    throw new Error(`El documento descomprimido ocuparía ${Math.round(total / 1024 / 1024)} MB; el máximo es ${limits.maxUncompressed / 1024 / 1024} MB.`);
  }
}
