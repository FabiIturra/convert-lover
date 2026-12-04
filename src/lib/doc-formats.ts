/** Document types the app recognizes, and what each one can be converted into. */
export type DocKind = "pdf" | "docx" | "xlsx" | "xls" | "ods" | "csv" | "md" | "image";

export type DocOutput =
  | "pdf-png" | "pdf-jpg" | "pdf-txt"
  | "docx-html" | "docx-txt"
  | "sheet-csv" | "sheet-json" | "sheet-xlsx"
  | "md-html";

export interface DocOutputSpec {
  label: string;
  note?: string;
}

export const DOC_OUTPUTS: Record<DocOutput, DocOutputSpec> = {
  "pdf-png": { label: "Imágenes PNG (una por página)" },
  "pdf-jpg": { label: "Imágenes JPG (una por página)" },
  "pdf-txt": { label: "Texto (TXT)", note: "Solo extrae texto real: un PDF escaneado (foto de papel) no tiene texto que extraer." },
  "docx-html": { label: "HTML", note: "Conserva títulos, listas, tablas, links e imágenes; no el diseño exacto de la página." },
  "docx-txt": { label: "Texto (TXT)" },
  "sheet-csv": { label: "CSV (un archivo por hoja)", note: "CSV guarda solo valores: se pierden fórmulas, formatos y colores." },
  "sheet-json": { label: "JSON" },
  "sheet-xlsx": { label: "Excel (XLSX)" },
  "md-html": { label: "HTML" },
};

export const KIND_LABEL: Record<DocKind, string> = {
  pdf: "PDF", docx: "Word", xlsx: "Excel", xls: "Excel 97-2003", ods: "OpenDocument", csv: "CSV", md: "Markdown", image: "Imagen",
};

/** Outputs available for each type (the first is the default). */
export const OUTPUTS_BY_KIND: Record<DocKind, DocOutput[]> = {
  pdf: ["pdf-png", "pdf-jpg", "pdf-txt"],
  docx: ["docx-html", "docx-txt"],
  xlsx: ["sheet-csv", "sheet-json"],
  xls: ["sheet-xlsx", "sheet-csv", "sheet-json"],
  ods: ["sheet-xlsx", "sheet-csv", "sheet-json"],
  csv: ["sheet-xlsx", "sheet-json"],
  md: ["md-html"],
  image: [], // images become PDF via the "Imágenes a PDF" mode
};

export const DOC_LIMITS = {
  maxFileBytes: 100 * 1024 * 1024, // 100 MB
  maxPdfPages: 300,
  /** Pixels per rendered page (300 DPI on A4 ≈ 8.7 MP). */
  maxPagePixels: 40_000_000,
  maxTextBytes: 50 * 1024 * 1024, // CSV/MD
};

export type PdfDpi = 72 | 150 | 300;
export type PageSize = "fit" | "a4" | "letter";

/** PDF points (1/72 in). */
export const PAGE_SIZES: Record<Exclude<PageSize, "fit">, [number, number]> = {
  a4: [595.28, 841.89],
  letter: [612, 792],
};
