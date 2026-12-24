import { detectFormat, HEADER_BYTES, IMAGE_FORMATS } from "./detect-format";
import { assertSafeZip, listZipEntries, type ZipEntry } from "./zip-inspect";
import { DOC_LIMITS, type DocKind } from "./doc-formats";
import { formatBytes } from "./files";

const CFB_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]; // old Office (XLS, DOC, PPT)

const ext = (name: string) => name.split(".").pop()?.toLowerCase() ?? "";

/** OOXML / ODF type from the files inside the ZIP. */
export function kindFromZipEntries(entries: ZipEntry[], firstEntryData?: string): DocKind | "pptx" | "odt" | null {
  const names = new Set(entries.map((e) => e.name));
  if (names.has("word/document.xml")) return "docx";
  if (names.has("xl/workbook.xml")) return "xlsx";
  if (names.has("ppt/presentation.xml")) return "pptx";
  // ODF: the first entry is "mimetype", stored uncompressed, with the MIME type as text
  if (names.has("mimetype") && names.has("content.xml")) {
    if (firstEntryData?.includes("opendocument.spreadsheet")) return "ods";
    if (firstEntryData?.includes("opendocument.text")) return "odt";
  }
  return null;
}

/** Text with no NUL bytes and valid UTF-8 → it is not a disguised binary. */
export function looksLikeText(sample: Uint8Array): boolean {
  if (sample.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(sample);
    return true;
  } catch {
    // A partial cut can split a multibyte character at the end: retry without the last 3 bytes
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(sample.subarray(0, Math.max(0, sample.length - 3)));
      return true;
    } catch {
      return false;
    }
  }
}

export interface DocInfo {
  kind: DocKind;
}

const readRange = (file: Blob) => async (start: number, end: number) =>
  new Uint8Array(await file.slice(start, end).arrayBuffer());

/**
 * Identifies a document by its CONTENT (the extension is only used to tell text formats apart,
 * which have no signature). Applies the size and zip bomb limits.
 */
export async function inspectDocument(file: File): Promise<DocInfo> {
  if (file.size === 0) throw new Error("El archivo está vacío.");
  if (file.size > DOC_LIMITS.maxFileBytes) {
    throw new Error(`Pesa ${formatBytes(file.size)}; el máximo para documentos es ${formatBytes(DOC_LIMITS.maxFileBytes)}.`);
  }
  const head = new Uint8Array(await file.slice(0, HEADER_BYTES).arrayBuffer());
  const isTextName = ["csv", "md", "markdown", "txt"].includes(ext(file.name));
  // Text has no signature, but its first letters can look like one ("BM…" in a CSV of BMWs)
  const format = isTextName && looksLikeText(head) ? "unknown" : detectFormat(head);

  if (format === "pdf") return { kind: "pdf" };
  if (IMAGE_FORMATS.has(format)) return { kind: "image" };

  if (CFB_MAGIC.every((b, i) => head[i] === b)) {
    if (ext(file.name) === "xls") return { kind: "xls" };
    throw new Error("Formato de Office antiguo (DOC/PPT) no compatible. Guárdalo como DOCX o PDF.");
  }

  if (format === "zip") {
    const entries = await listZipEntries(file.size, readRange(file));
    assertSafeZip(entries);
    const mimetype = new TextDecoder().decode(head.subarray(30, 120)); // ODF: "mimetype" + its content
    const kind = kindFromZipEntries(entries, mimetype);
    if (kind === "pptx") throw new Error("Las presentaciones (PPTX) aún no son compatibles.");
    if (kind === "odt") throw new Error("Los documentos ODT aún no son compatibles. Guárdalo como DOCX o PDF.");
    if (kind) return { kind };
    throw new Error("Es un ZIP, pero no un documento compatible (DOCX, XLSX u ODS).");
  }

  if (format === "unknown") {
    const e = ext(file.name);
    if (["csv", "md", "markdown", "txt"].includes(e)) {
      if (file.size > DOC_LIMITS.maxTextBytes) {
        throw new Error(`Los archivos de texto pueden pesar hasta ${formatBytes(DOC_LIMITS.maxTextBytes)}.`);
      }
      const sample = new Uint8Array(await file.slice(0, 64 * 1024).arrayBuffer());
      if (!looksLikeText(sample)) throw new Error("Dice ser texto, pero el contenido es binario.");
      if (e === "csv") return { kind: "csv" };
      if (e === "md" || e === "markdown") return { kind: "md" };
      throw new Error("Los .txt no tienen conversión todavía (prueba renombrarlo a .md si es Markdown).");
    }
  }
  throw new Error("No es un documento compatible (PDF, DOCX, XLSX, XLS, ODS, CSV o Markdown).");
}
