"use client";

import { useEffect, useId, useRef, useState } from "react";
import { DocClient } from "@/lib/doc-client";
import { inspectDocument } from "@/lib/doc-detect";
import {
  DOC_OUTPUTS, KIND_LABEL, OUTPUTS_BY_KIND,
  type DocKind, type DocOutput, type PageSize, type PdfDpi,
} from "@/lib/doc-formats";
import type { OutFile, PdfImage } from "@/lib/doc-protocol";
import { baseName, formatBytes } from "@/lib/files";
import { createZipParts } from "@/lib/zip";
import { decodeHeic, ImageConverter, inspectFile, rasterizeSvg } from "@/lib/image-converter";

type Mode = "convert" | "merge" | "images";
type Status = "checking" | "ready" | "working" | "done" | "error";

interface Download { name: string; url: string; size: number }
interface Item {
  id: string;
  file: File;
  kind?: DocKind;
  output?: DocOutput;
  status: Status;
  error?: string;
  progress?: string;
  result?: Download; // a single file, or a ZIP if there were several
  count?: number;
}

const MODES: { id: Mode; label: string; short: string; hint: string; accept: string }[] = [
  { id: "convert", label: "Convertir archivos", short: "Convertir", hint: "PDF, Word, Excel, CSV o Markdown", accept: ".pdf,.docx,.xlsx,.xls,.ods,.csv,.md,.markdown" },
  { id: "merge", label: "Unir PDFs", short: "Unir PDFs", hint: "Varios PDF en uno, en el orden de la lista", accept: ".pdf,application/pdf" },
  { id: "images", label: "Imágenes a PDF", short: "Imágenes → PDF", hint: "Una imagen por página, en el orden de la lista", accept: "image/*,.heic,.heif,.avif,.svg" },
];

const btn44 = "min-h-11";

export function DocConverter() {
  const [mode, setMode] = useState<Mode>("convert");
  const [items, setItems] = useState<Item[]>([]);
  const [dpi, setDpi] = useState<PdfDpi>(150);
  const [pageSize, setPageSize] = useState<PageSize>("a4");
  const [running, setRunning] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [combined, setCombined] = useState<Download | null>(null);
  const [combinedError, setCombinedError] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");

  const clientRef = useRef<DocClient | null>(null);
  const imageConvRef = useRef<ImageConverter | null>(null);
  const urlsRef = useRef(new Set<string>());
  const inputRef = useRef<HTMLInputElement>(null);
  const ids = { input: useId(), dpi: useId(), page: useId() };
  const modeSpec = MODES.find((m) => m.id === mode)!;

  useEffect(() => {
    const urls = urlsRef.current;
    return () => {
      clientRef.current?.dispose();
      imageConvRef.current?.dispose();
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const makeUrl = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    urlsRef.current.add(url);
    return url;
  };
  const revoke = (url?: string) => {
    if (!url) return;
    URL.revokeObjectURL(url);
    urlsRef.current.delete(url);
  };
  const patch = (id: string, changes: Partial<Item>) =>
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...changes } : it)));

  function resetCombined() {
    revoke(combined?.url);
    setCombined(null);
    setCombinedError(null);
  }

  function switchMode(next: Mode) {
    if (next === mode || running) return;
    items.forEach((it) => revoke(it.result?.url));
    setItems([]);
    resetCombined();
    setMode(next);
  }

  async function addFiles(files: Iterable<File>) {
    const list = Array.from(files);
    if (list.length === 0) return;
    resetCombined();
    const added: Item[] = list.map((file) => ({ id: crypto.randomUUID(), file, status: "checking" }));
    setItems((prev) => [...prev, ...added]);
    setAnnounce(`${added.length} ${added.length === 1 ? "archivo agregado" : "archivos agregados"}`);

    for (const it of added) {
      try {
        const { kind } = await inspectDocument(it.file).catch(async (e) => {
          // In "images" mode, use the image validator (it accepts HEIC/SVG and checks dimensions)
          if (mode === "images") {
            await inspectFile(it.file);
            return { kind: "image" as const };
          }
          throw e;
        });
        if (mode === "convert" && kind === "image") throw new Error("Es una imagen: usa la pestaña Imágenes, o el modo “Imágenes a PDF”.");
        if (mode === "merge" && kind !== "pdf") throw new Error(`Es ${KIND_LABEL[kind]}, no un PDF.`);
        if (mode === "images" && kind !== "image") throw new Error(`Es ${KIND_LABEL[kind]}, no una imagen.`);
        patch(it.id, { kind, output: OUTPUTS_BY_KIND[kind][0], status: "ready" });
      } catch (e) {
        patch(it.id, { status: "error", error: e instanceof Error ? e.message : "No se pudo leer el archivo." });
      }
    }
  }

  /** One file → direct download; several (PDF pages, Excel sheets) → a ZIP. */
  async function asDownload(files: OutFile[], zipBase: string): Promise<Download> {
    if (files.length === 1) {
      const f = files[0]!;
      return { name: f.name, url: makeUrl(f.blob), size: f.blob.size };
    }
    const entries = await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.blob.arrayBuffer()) })));
    const blob = new Blob(createZipParts(entries), { type: "application/zip" });
    return { name: `${zipBase}.zip`, url: makeUrl(blob), size: blob.size };
  }

  // ---------- Mode: convert ----------
  async function convertAll() {
    clientRef.current ??= new DocClient();
    const client = clientRef.current;
    const todo = items.filter((it) => it.kind && it.output && it.status !== "error");
    let ok = 0;
    for (const it of todo) {
      revoke(it.result?.url);
      patch(it.id, { status: "working", error: undefined, result: undefined, progress: undefined });
      const name = baseName(it.file.name);
      try {
        let files: OutFile[];
        const out = it.output!;
        if (out === "pdf-png" || out === "pdf-jpg") {
          const { pdfToImages } = await import("@/lib/pdf-tools");
          files = await pdfToImages(it.file, name, out === "pdf-png" ? "png" : "jpg", dpi, (d, t) =>
            patch(it.id, { progress: `Página ${d} de ${t}…` }),
          );
        } else if (out === "pdf-txt") {
          const { pdfToText } = await import("@/lib/pdf-tools");
          files = await pdfToText(it.file, name);
        } else if (out === "docx-html" || out === "docx-txt") {
          files = await client.run({ op: "docx", file: it.file, output: out, baseName: name });
        } else if (out === "md-html") {
          files = await client.run({ op: "md", file: it.file, baseName: name });
        } else {
          files = await client.run({ op: "sheet", file: it.file, source: it.kind as "xlsx" | "xls" | "ods" | "csv", output: out, baseName: name });
        }
        patch(it.id, { status: "done", progress: undefined, result: await asDownload(files, name), count: files.length });
        ok++;
      } catch (e) {
        patch(it.id, { status: "error", progress: undefined, error: e instanceof Error ? e.message : "Error al convertir." });
      }
    }
    setAnnounce(`Conversión terminada: ${ok} de ${todo.length} listos.`);
  }

  // ---------- Mode: merge PDFs ----------
  async function mergeAll() {
    clientRef.current ??= new DocClient();
    const pdfs = items.filter((it) => it.status !== "error" && it.kind === "pdf");
    if (pdfs.length < 2) throw new Error("Agrega al menos 2 PDF para unir.");
    const files = await clientRef.current.run({
      op: "merge-pdf",
      files: pdfs.map((p) => p.file),
      names: pdfs.map((p) => p.file.name),
      outName: "unidos.pdf",
    });
    setCombined(await asDownload(files, "unidos"));
    setAnnounce(`Listo: ${pdfs.length} PDF unidos.`);
  }

  // ---------- Mode: images to PDF ----------
  async function imagesToPdf() {
    clientRef.current ??= new DocClient();
    imageConvRef.current ??= new ImageConverter();
    const conv = imageConvRef.current;
    const imgs = items.filter((it) => it.status !== "error" && it.kind === "image");
    if (imgs.length === 0) throw new Error("Agrega al menos una imagen.");
    const prepared: PdfImage[] = [];
    for (const it of imgs) {
      patch(it.id, { status: "working" });
      const info = await inspectFile(it.file);
      const source =
        info.format === "svg" ? await rasterizeSvg(it.file) : info.format === "heic" ? await decodeHeic(it.file) : it.file;
      // JPG for photos; PNG for formats that may have transparency
      const keepAlpha = ["png", "gif", "webp", "avif", "svg", "ico"].includes(info.format);
      const r = await conv.convert(source, { format: keepAlpha ? "png" : "jpeg", quality: 0.92, maxSide: 3000, background: "#ffffff" });
      prepared.push({ bytes: await r.blob.arrayBuffer(), type: keepAlpha ? "png" : "jpg", width: r.width, height: r.height });
      patch(it.id, { status: "done" });
    }
    const files = await clientRef.current.run({ op: "images-pdf", images: prepared, pageSize, outName: "imagenes.pdf" });
    setCombined(await asDownload(files, "imagenes"));
    setAnnounce(`Listo: PDF de ${prepared.length} páginas.`);
  }

  async function runMode() {
    if (running) return;
    setRunning(true);
    resetCombined();
    try {
      if (mode === "convert") await convertAll();
      else if (mode === "merge") await mergeAll();
      else await imagesToPdf();
    } catch (e) {
      setCombinedError(e instanceof Error ? e.message : "Error al procesar.");
      setItems((prev) => prev.map((it) => (it.status === "working" ? { ...it, status: "ready" } : it)));
    } finally {
      setRunning(false);
    }
  }

  function move(id: string, delta: -1 | 1) {
    resetCombined();
    setItems((prev) => {
      const i = prev.findIndex((it) => it.id === id);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });
  }

  function remove(id: string) {
    resetCombined();
    setItems((prev) => {
      revoke(prev.find((it) => it.id === id)?.result?.url);
      return prev.filter((it) => it.id !== id);
    });
  }

  function clearAll() {
    items.forEach((it) => revoke(it.result?.url));
    setItems([]);
    resetCombined();
  }

  const valid = items.filter((it) => it.status !== "error" && it.status !== "checking");
  const showDpi = mode === "convert" && items.some((it) => it.output === "pdf-png" || it.output === "pdf-jpg");
  const canRun =
    !running && !items.some((it) => it.status === "checking") &&
    (mode === "merge" ? valid.length >= 2 : valid.length >= 1);
  const actionLabel =
    mode === "convert" ? `Convertir ${valid.length} ${valid.length === 1 ? "archivo" : "archivos"}`
    : mode === "merge" ? `Unir ${valid.length} PDF`
    : `Crear PDF con ${valid.length} ${valid.length === 1 ? "imagen" : "imágenes"}`;
  const notes = mode === "convert"
    ? [...new Set(items.map((it) => (it.output ? DOC_OUTPUTS[it.output].note : undefined)).filter(Boolean))]
    : [];

  return (
    <section aria-labelledby="docs-title" className="flex flex-col gap-6">
      <h2 id="docs-title" className="sr-only">Conversor de documentos</h2>

      {/* Mode */}
      <div role="radiogroup" aria-label="Qué quieres hacer" className="grid grid-cols-3 gap-1 rounded-full border border-line bg-white/50 p-1">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={mode === m.id}
            onClick={() => switchMode(m.id)}
            disabled={running}
            className={`${btn44} rounded-full px-2 text-xs font-medium transition sm:text-sm ${
              mode === m.id ? "bg-ink text-paper" : "text-muted hover:text-ink"
            }`}
          >
            <span className="sm:hidden">{m.short}</span>
            <span className="hidden sm:inline">{m.label}</span>
          </button>
        ))}
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); void addFiles(e.dataTransfer.files); }}
        onClick={() => inputRef.current?.click()}
        className={`grid min-h-40 cursor-pointer place-items-center rounded-[1.75rem] border-2 border-dashed p-6 text-center transition-colors sm:min-h-48 sm:rounded-[2rem] sm:p-10 [@media(max-height:500px)]:min-h-0 [@media(max-height:500px)]:p-5 ${
          dragging ? "border-lover bg-lover-soft/60" : "border-ink/30 bg-white/40 hover:border-ink/60"
        }`}
      >
        <div className="flex flex-col items-center gap-2">
          <p className="font-display text-3xl sm:text-4xl">
            <span className="hidden pointer-coarse:inline">Elige tus archivos</span>
            <span className="pointer-coarse:hidden">Suelta tus archivos aquí</span>
          </p>
          <p className="text-sm text-muted">{modeSpec.hint}</p>
          <label htmlFor={ids.input} className="sr-only">Elegir archivos</label>
          <input
            ref={inputRef}
            id={ids.input}
            type="file"
            multiple
            accept={modeSpec.accept}
            className="sr-only"
            data-testid="doc-input"
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => {
              if (e.target.files) void addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      {/* Mode options */}
      {(showDpi || mode === "images") && (
        <div className="grid gap-4 rounded-3xl border border-line bg-white/50 p-4 sm:grid-cols-3 sm:p-5">
          {showDpi && (
            <div className="flex flex-col gap-2">
              <label htmlFor={ids.dpi} className="font-mono text-[10px] uppercase tracking-widest text-muted sm:text-xs">Resolución de las páginas</label>
              <select id={ids.dpi} value={dpi} onChange={(e) => setDpi(Number(e.target.value) as PdfDpi)} className="min-h-11 w-full rounded-xl border border-line bg-paper px-3 py-2 font-medium">
                <option value={72}>Pantalla · 72 ppp</option>
                <option value={150}>Estándar · 150 ppp</option>
                <option value={300}>Impresión · 300 ppp</option>
              </select>
            </div>
          )}
          {mode === "images" && (
            <div className="flex flex-col gap-2">
              <label htmlFor={ids.page} className="font-mono text-[10px] uppercase tracking-widest text-muted sm:text-xs">Tamaño de página</label>
              <select id={ids.page} value={pageSize} onChange={(e) => { setPageSize(e.target.value as PageSize); resetCombined(); }} className="min-h-11 w-full rounded-xl border border-line bg-paper px-3 py-2 font-medium">
                <option value="a4">A4</option>
                <option value="letter">Carta</option>
                <option value="fit">Ajustada a cada imagen</option>
              </select>
            </div>
          )}
        </div>
      )}

      {/* Actions */}
      {items.length > 0 && (
        <div className="sticky bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-20 order-last flex flex-wrap items-center gap-2 rounded-[1.75rem] border border-line bg-paper/90 p-2 shadow-lg shadow-ink/10 backdrop-blur-md sm:static sm:order-none sm:gap-3 sm:border-0 sm:bg-transparent sm:p-0 sm:shadow-none sm:backdrop-blur-none">
          <button
            type="button"
            onClick={runMode}
            disabled={!canRun}
            aria-label={running ? "Procesando…" : actionLabel}
            className="min-h-12 flex-1 whitespace-nowrap rounded-full bg-lover px-5 py-3 font-medium text-white transition hover:brightness-110 disabled:opacity-50 sm:flex-none sm:px-6"
          >
            {running ? "Procesando…" : actionLabel}
          </button>
          <button type="button" onClick={clearAll} disabled={running} className={`${btn44} px-3 text-sm text-muted underline-offset-4 hover:underline sm:ml-auto`}>
            Vaciar
          </button>
        </div>
      )}

      {/* Combined result (merge / images) */}
      {(combined || combinedError) && (
        <div role="status" className={`flex flex-wrap items-center gap-3 rounded-3xl p-4 ${combinedError ? "bg-lover-soft text-lover" : "bg-ink text-paper"}`} data-testid="combined-result">
          {combinedError ? (
            <p className="text-sm">{combinedError}</p>
          ) : combined && (
            <>
              <p className="min-w-0 flex-1 truncate font-medium">{combined.name} · {formatBytes(combined.size)}</p>
              <a href={combined.url} download={combined.name} className={`${btn44} inline-flex items-center rounded-full bg-lover px-5 text-sm font-medium text-white`}>
                Descargar
              </a>
            </>
          )}
        </div>
      )}

      {/* List */}
      {items.length > 0 && (
        <ul className="divide-y divide-line rounded-3xl border border-line bg-white/50" aria-label="Archivos">
          {items.map((it, i) => (
            <li key={it.id} className="flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap sm:gap-4 sm:p-4" data-testid="doc-item" data-status={it.status}>
              <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-paper font-mono text-[10px] uppercase text-muted sm:size-14">
                {it.kind ? KIND_LABEL[it.kind].split(" ")[0] : "…"}
              </span>

              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium sm:text-base">{it.result?.name ?? it.file.name}</p>
                <p className={`text-xs ${it.status === "error" ? "text-lover" : "text-muted"}`}>
                  {it.status === "checking" && "Revisando…"}
                  {it.status === "ready" && formatBytes(it.file.size)}
                  {it.status === "working" && (it.progress ?? "Procesando…")}
                  {it.status === "error" && it.error}
                  {it.status === "done" && (it.result
                    ? `Listo · ${it.count && it.count > 1 ? `${it.count} archivos en ZIP · ` : ""}${formatBytes(it.result.size)}`
                    : "Listo")}
                </p>
              </div>

              {mode === "convert" && it.kind && it.status !== "error" && (
                <label className="order-last w-full sm:order-none sm:w-56">
                  <span className="sr-only">Convertir {it.file.name} a</span>
                  <select
                    value={it.output}
                    disabled={running}
                    onChange={(e) => patch(it.id, { output: e.target.value as DocOutput, status: "ready", result: undefined })}
                    className="min-h-11 w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm font-medium"
                    data-testid="doc-output"
                  >
                    {OUTPUTS_BY_KIND[it.kind].map((o) => (
                      <option key={o} value={o}>{DOC_OUTPUTS[o].label}</option>
                    ))}
                  </select>
                </label>
              )}

              {mode !== "convert" && (
                <div className="flex shrink-0 gap-1">
                  <button type="button" aria-label={`Subir ${it.file.name}`} disabled={running || i === 0} onClick={() => move(it.id, -1)} className="grid size-11 place-items-center rounded-full text-muted hover:bg-paper hover:text-ink disabled:opacity-30">↑</button>
                  <button type="button" aria-label={`Bajar ${it.file.name}`} disabled={running || i === items.length - 1} onClick={() => move(it.id, 1)} className="grid size-11 place-items-center rounded-full text-muted hover:bg-paper hover:text-ink disabled:opacity-30">↓</button>
                </div>
              )}

              {it.result && (
                <a href={it.result.url} download={it.result.name} aria-label="Descargar" className="grid size-11 shrink-0 place-items-center rounded-full bg-ink text-paper hover:bg-lover sm:flex sm:size-auto sm:min-h-11 sm:items-center sm:px-5 sm:text-sm">
                  <span aria-hidden className="sm:hidden">↓</span>
                  <span aria-hidden className="hidden sm:inline">Descargar</span>
                </a>
              )}
              <button type="button" onClick={() => remove(it.id)} disabled={it.status === "working"} aria-label={`Quitar ${it.file.name}`} className="grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-paper hover:text-ink disabled:opacity-30">✕</button>
            </li>
          ))}
        </ul>
      )}

      {notes.length > 0 && <p className="text-xs text-muted">{notes.join(" ")}</p>}
      <p aria-live="polite" className="sr-only">{announce}</p>
    </section>
  );
}
