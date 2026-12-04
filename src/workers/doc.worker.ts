/**
 * Document conversion worker: Word, Excel/CSV, Markdown and PDF operations (merge, images → PDF).
 * Runs off the main thread so a large Excel file does not freeze the page.
 * Each library loads only when needed:
 * - mammoth and SheetJS from /vendor (not bundled; see scripts/copy-vendor.mjs)
 * - marked and pdf-lib bundled by Next (pure JS)
 */
import type { DocRequest, DocResponse, OutFile } from "@/lib/doc-protocol";
import { PAGE_SIZES } from "@/lib/doc-formats";
import { baseName } from "@/lib/files";
import { escapeHtml, safeUrl, wrapHtml } from "@/lib/html-doc";

const MIME = {
  html: "text/html;charset=utf-8",
  txt: "text/plain;charset=utf-8",
  csv: "text/csv;charset=utf-8",
  json: "application/json",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
};
const BOM = "﻿"; // so Excel opens CSV/TXT files with accents correctly

// ---------- Word ----------
interface Mammoth {
  convertToHtml(input: { arrayBuffer: ArrayBuffer }): Promise<{ value: string; messages: unknown[] }>;
  extractRawText(input: { arrayBuffer: ArrayBuffer }): Promise<{ value: string }>;
}
async function loadMammoth(): Promise<Mammoth> {
  const g = self as unknown as { mammoth?: Mammoth };
  if (!g.mammoth) {
    const url = "/vendor/mammoth.browser.min.js";
    await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url); // UMD: registers self.mammoth
  }
  if (!g.mammoth) throw new Error("No se pudo cargar el lector de Word.");
  return g.mammoth;
}

async function docx(file: Blob, output: "docx-html" | "docx-txt", name: string): Promise<OutFile[]> {
  const mammoth = await loadMammoth();
  const arrayBuffer = await file.arrayBuffer();
  if (output === "docx-txt") {
    const { value } = await mammoth.extractRawText({ arrayBuffer });
    return [{ name: `${name}.txt`, blob: new Blob([BOM, value], { type: MIME.txt }) }];
  }
  const { value } = await mammoth.convertToHtml({ arrayBuffer });
  return [{ name: `${name}.html`, blob: new Blob([wrapHtml(name, value)], { type: MIME.html }) }];
}

// ---------- Excel / CSV ----------
type XLSXModule = typeof import("xlsx");
let xlsxPromise: Promise<XLSXModule> | null = null;
function loadXlsx(): Promise<XLSXModule> {
  const url = "/vendor/xlsx.mjs";
  xlsxPromise ??= import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url) as Promise<XLSXModule>;
  return xlsxPromise;
}

async function sheet(file: Blob, source: "xlsx" | "xls" | "ods" | "csv", output: "sheet-csv" | "sheet-json" | "sheet-xlsx", name: string): Promise<OutFile[]> {
  const XLSX = await loadXlsx();
  // raw: true on CSV → do not guess types ("1-2" stays text, does not become a date)
  const wb =
    source === "csv"
      ? XLSX.read(await file.text(), { type: "string", raw: true, dense: true })
      : XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: "array", dense: true, cellFormula: false, cellHTML: false, cellStyles: false });

  if (wb.SheetNames.length === 0) throw new Error("El libro no tiene hojas.");

  if (output === "sheet-xlsx") {
    const out = XLSX.write(wb, { bookType: "xlsx", type: "array", compression: true }) as ArrayBuffer;
    return [{ name: `${name}.xlsx`, blob: new Blob([out], { type: MIME.xlsx }) }];
  }
  if (output === "sheet-json") {
    const data = Object.fromEntries(
      wb.SheetNames.map((s) => [s, XLSX.utils.sheet_to_json(wb.Sheets[s]!, { defval: null })]),
    );
    const json = JSON.stringify(wb.SheetNames.length === 1 ? data[wb.SheetNames[0]!] : data, null, 2);
    return [{ name: `${name}.json`, blob: new Blob([json], { type: MIME.json }) }];
  }
  // CSV: one file per sheet
  return wb.SheetNames.map((s) => ({
    name: wb.SheetNames.length === 1 ? `${name}.csv` : `${name} - ${baseName(s)}.csv`,
    blob: new Blob([BOM, XLSX.utils.sheet_to_csv(wb.Sheets[s]!)], { type: MIME.csv }),
  }));
}

// ---------- Markdown ----------
async function md(file: Blob, name: string): Promise<OutFile[]> {
  const { Marked } = await import("marked");
  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      // Raw HTML in the Markdown is shown as text: the resulting file never runs scripts
      html: (token) => escapeHtml(token.text),
      link(token) {
        const title = token.title ? ` title="${escapeHtml(token.title)}"` : "";
        return `<a href="${escapeHtml(safeUrl(token.href))}"${title}>${this.parser.parseInline(token.tokens)}</a>`;
      },
      image(token) {
        return `<img src="${escapeHtml(safeUrl(token.href, true))}" alt="${escapeHtml(token.text)}">`;
      },
    },
  });
  const body = await marked.parse(await file.text());
  return [{ name: `${name}.html`, blob: new Blob([wrapHtml(name, body)], { type: MIME.html }) }];
}

// ---------- PDF (pdf-lib) ----------
function pdfLoadError(e: unknown, fileName: string): Error {
  const msg = e instanceof Error ? e.message : String(e);
  if (/encrypt/i.test(msg)) return new Error(`“${fileName}” está protegido con contraseña: quítasela antes de unirlo.`);
  return new Error(`“${fileName}” no es un PDF válido o está dañado.`);
}

async function mergePdf(files: Blob[], names: string[], outName: string): Promise<OutFile[]> {
  const { PDFDocument } = await import("pdf-lib");
  const out = await PDFDocument.create();
  for (let i = 0; i < files.length; i++) {
    let src;
    try {
      src = await PDFDocument.load(await files[i]!.arrayBuffer());
    } catch (e) {
      throw pdfLoadError(e, names[i] ?? `archivo ${i + 1}`);
    }
    const pages = await out.copyPages(src, src.getPageIndices());
    for (const p of pages) out.addPage(p);
  }
  out.setProducer("Convert Lover");
  out.setCreator("Convert Lover");
  const bytes = await out.save({ useObjectStreams: true });
  return [{ name: outName, blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: MIME.pdf }) }];
}

async function imagesPdf(images: Extract<DocRequest, { op: "images-pdf" }>["images"], pageSize: "fit" | "a4" | "letter", outName: string): Promise<OutFile[]> {
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const PX_TO_PT = 72 / 96; // CSS pixel → PDF point
  const MARGIN = 36; // 0.5 inch
  for (const img of images) {
    const embedded = img.type === "jpg" ? await doc.embedJpg(img.bytes) : await doc.embedPng(img.bytes);
    if (pageSize === "fit") {
      const w = img.width * PX_TO_PT, h = img.height * PX_TO_PT;
      doc.addPage([w, h]).drawImage(embedded, { x: 0, y: 0, width: w, height: h });
    } else {
      const base = PAGE_SIZES[pageSize];
      // Landscape image → landscape page
      const [pw, ph] = img.width > img.height ? [base[1], base[0]] : base;
      const scale = Math.min((pw - 2 * MARGIN) / img.width, (ph - 2 * MARGIN) / img.height);
      const w = img.width * scale, h = img.height * scale;
      doc.addPage([pw, ph]).drawImage(embedded, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
    }
  }
  doc.setProducer("Convert Lover");
  doc.setCreator("Convert Lover");
  const bytes = await doc.save({ useObjectStreams: true });
  return [{ name: outName, blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: MIME.pdf }) }];
}

// ---------- Dispatcher ----------
async function run(req: DocRequest): Promise<OutFile[]> {
  switch (req.op) {
    case "docx": return docx(req.file, req.output, req.baseName);
    case "sheet": return sheet(req.file, req.source, req.output, req.baseName);
    case "md": return md(req.file, req.baseName);
    case "merge-pdf": return mergePdf(req.files, req.names, req.outName);
    case "images-pdf": return imagesPdf(req.images, req.pageSize, req.outName);
  }
}

self.addEventListener("message", async (event: MessageEvent<DocRequest>) => {
  const { id } = event.data;
  let response: DocResponse;
  try {
    response = { id, ok: true, files: await run(event.data) };
  } catch (e) {
    response = { id, ok: false, error: e instanceof Error ? e.message : "Error desconocido al convertir el documento." };
  }
  self.postMessage(response);
});
