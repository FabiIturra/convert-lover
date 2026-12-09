/**
 * PDF → images / text with pdf.js (Mozilla). It runs on the main thread, but pdf.js parses
 * the document in its own worker; here we only draw each page onto a canvas.
 * Everything loads from /vendor (scripts/copy-vendor.mjs), from our own domain.
 */
import { DOC_LIMITS, type PdfDpi } from "./doc-formats";
import type { OutFile } from "./doc-protocol";

// Minimal types for what we use from pdf.js (the library is loaded by URL, not as a typed module)
interface PdfViewport { width: number; height: number }
interface PdfPage {
  getViewport(o: { scale: number }): PdfViewport;
  render(o: { canvasContext: CanvasRenderingContext2D; viewport: PdfViewport; background?: string }): { promise: Promise<void> };
  getTextContent(): Promise<{ items: Array<{ str?: string; hasEOL?: boolean }> }>;
  cleanup(): void;
}
// pdf.js 6 removed PDFDocumentProxy.destroy(): resources are freed through the loading task
interface PdfDoc { numPages: number; getPage(n: number): Promise<PdfPage>; loadingTask: { destroy(): Promise<void> } }
interface PdfjsLib {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(src: Record<string, unknown>): { promise: Promise<PdfDoc> };
}

const BASE = "/vendor/pdfjs/";
let libPromise: Promise<PdfjsLib> | null = null;

function loadPdfjs(): Promise<PdfjsLib> {
  libPromise ??= (async () => {
    const url = `${BASE}pdf.min.mjs`;
    const lib = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url)) as PdfjsLib;
    lib.GlobalWorkerOptions.workerSrc = `${BASE}pdf.worker.min.mjs`;
    return lib;
  })();
  return libPromise;
}

async function openPdf(file: Blob): Promise<PdfDoc> {
  const lib = await loadPdfjs();
  try {
    return await lib.getDocument({
      data: new Uint8Array(await file.arrayBuffer()),
      cMapUrl: `${BASE}cmaps/`,
      cMapPacked: true,
      standardFontDataUrl: `${BASE}standard_fonts/`,
      wasmUrl: `${BASE}wasm/`,
      iccUrl: `${BASE}iccs/`,
      enableXfa: false, // XFA forms are not rendered (less attack surface)
      disableWorkerRendering: true, // render on our canvas, no extra renderer worker
    }).promise;
  } catch (e) {
    const name = (e as { name?: string })?.name;
    if (name === "PasswordException") throw new Error("El PDF está protegido con contraseña.");
    if (name === "InvalidPDFException") throw new Error("El PDF está dañado o no es válido.");
    throw e;
  }
}

/** Renders each page as an image. Caps resolution so it never exceeds maxPagePixels. */
export async function pdfToImages(
  file: Blob,
  baseName: string,
  format: "png" | "jpg",
  dpi: PdfDpi,
  onProgress?: (done: number, total: number) => void,
): Promise<OutFile[]> {
  const doc = await openPdf(file);
  try {
    if (doc.numPages > DOC_LIMITS.maxPdfPages) {
      throw new Error(`El PDF tiene ${doc.numPages} páginas; el máximo es ${DOC_LIMITS.maxPdfPages}.`);
    }
    const pad = String(doc.numPages).length;
    const out: OutFile[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      let scale = dpi / 72;
      const pixels = base.width * base.height * scale * scale;
      if (pixels > DOC_LIMITS.maxPagePixels) scale = Math.sqrt(DOC_LIMITS.maxPagePixels / (base.width * base.height));
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("No se pudo crear el lienzo de dibujo.");
      await page.render({ canvasContext: ctx, viewport, background: "#ffffff" }).promise;
      page.cleanup();

      const mime = format === "png" ? "image/png" : "image/jpeg";
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, mime, 0.92));
      canvas.width = canvas.height = 0; // free memory right away
      if (!blob) throw new Error(`No se pudo generar la imagen de la página ${n}.`);
      const suffix = doc.numPages === 1 ? "" : ` - página ${String(n).padStart(pad, "0")}`;
      out.push({ name: `${baseName}${suffix}.${format}`, blob });
      onProgress?.(n, doc.numPages);
    }
    return out;
  } finally {
    await doc.loadingTask.destroy();
  }
}

/** Extracts the text, page by page. */
export async function pdfToText(file: Blob, baseName: string): Promise<OutFile[]> {
  const doc = await openPdf(file);
  try {
    if (doc.numPages > DOC_LIMITS.maxPdfPages) {
      throw new Error(`El PDF tiene ${doc.numPages} páginas; el máximo es ${DOC_LIMITS.maxPdfPages}.`);
    }
    const parts: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const { items } = await page.getTextContent();
      const text = items.map((it) => (it.str ?? "") + (it.hasEOL ? "\n" : "")).join("").trim();
      parts.push(doc.numPages > 1 ? `— Página ${n} —\n\n${text}` : text);
      page.cleanup();
    }
    const body = parts.join("\n\n");
    if (!body.replace(/— Página \d+ —/g, "").trim()) {
      throw new Error("Este PDF no tiene texto extraíble (probablemente es un escaneo).");
    }
    return [{ name: `${baseName}.txt`, blob: new Blob(["﻿", body], { type: "text/plain;charset=utf-8" }) }];
  } finally {
    await doc.loadingTask.destroy();
  }
}
