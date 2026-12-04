import type { DocOutput, PageSize } from "./doc-formats";

export interface OutFile {
  name: string;
  blob: Blob;
}

export interface PdfImage {
  bytes: ArrayBuffer;
  type: "png" | "jpg";
  width: number;
  height: number;
}

export type DocJob =
  | { op: "docx"; file: Blob; output: Extract<DocOutput, "docx-html" | "docx-txt">; baseName: string }
  | { op: "sheet"; file: Blob; source: "xlsx" | "xls" | "ods" | "csv"; output: Extract<DocOutput, "sheet-csv" | "sheet-json" | "sheet-xlsx">; baseName: string }
  | { op: "md"; file: Blob; baseName: string }
  | { op: "merge-pdf"; files: Blob[]; names: string[]; outName: string }
  | { op: "images-pdf"; images: PdfImage[]; pageSize: PageSize; outName: string };

export type DocRequest = DocJob & { id: string };

export type DocResponse = { id: string; ok: true; files: OutFile[] } | { id: string; ok: false; error: string };
