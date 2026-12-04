"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { FORMAT_GROUPS, OUTPUT_FORMATS, type OutputFormat } from "@/lib/formats";
import { formatBytes, uniqueOutputName } from "@/lib/files";
import { createZipParts } from "@/lib/zip";
import { decodeHeic, ImageConverter, inspectFile, rasterizeSvg } from "@/lib/image-converter";

type Status = "ready" | "working" | "done" | "error";

interface Item {
  id: string;
  file: File;
  status: Status;
  error?: string;
  result?: { url: string; name: string; size: number; width: number; height: number };
}

const SIZE_PRESETS: { label: string; value: number | null }[] = [
  { label: "Original", value: null },
  { label: "4K · 3840 px", value: 3840 },
  { label: "Full HD · 1920 px", value: 1920 },
  { label: "Web · 1280 px", value: 1280 },
  { label: "Miniatura · 512 px", value: 512 },
];

const ACCEPT = "image/*,.heic,.heif,.avif,.svg";


export function Converter() {
  const [items, setItems] = useState<Item[]>([]);
  const [format, setFormat] = useState<OutputFormat>("webp");
  const [quality, setQuality] = useState(0.85);
  const [maxSide, setMaxSide] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [running, setRunning] = useState(false);
  const [announce, setAnnounce] = useState("");

  const converterRef = useRef<ImageConverter | null>(null);
  const urlsRef = useRef(new Set<string>());
  const inputRef = useRef<HTMLInputElement>(null);
  const ids = { format: useId(), quality: useId(), size: useId(), input: useId() };

  const spec = OUTPUT_FORMATS[format];

  // Cleanup: stop the workers and free memory when leaving the page
  useEffect(() => {
    const urls = urlsRef.current;
    return () => {
      converterRef.current?.dispose();
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.clear();
    };
  }, []);

  const revoke = (url?: string) => {
    if (!url) return;
    URL.revokeObjectURL(url);
    urlsRef.current.delete(url);
  };

  const addFiles = useCallback((files: Iterable<File>) => {
    const next = Array.from(files).map<Item>((file) => ({ id: crypto.randomUUID(), file, status: "ready" }));
    if (next.length === 0) return;
    setItems((prev) => [...prev, ...next]);
    setAnnounce(`${next.length} ${next.length === 1 ? "archivo agregado" : "archivos agregados"}`);
  }, []);

  // Paste with Ctrl/Cmd+V (screenshots, etc.)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = e.clipboardData?.files;
      if (files && files.length > 0) addFiles(files);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [addFiles]);

  const patch = (id: string, changes: Partial<Item>) =>
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...changes } : it)));

  async function convertAll() {
    if (running || items.length === 0) return;
    setRunning(true);
    converterRef.current ??= new ImageConverter();
    const converter = converterRef.current;
    const options = { format, quality, maxSide, background: "#ffffff" };
    const taken = new Set<string>();
    const batch = items.map((it) => ({ ...it, name: uniqueOutputName(it.file.name, spec.ext, taken) }));

    setItems((prev) =>
      prev.map((it) => {
        revoke(it.result?.url);
        return { ...it, status: "working", error: undefined, result: undefined };
      }),
    );

    let ok = 0;
    await Promise.all(
      batch.map(async (it) => {
        try {
          const info = await inspectFile(it.file);
          const source =
            info.format === "svg" ? await rasterizeSvg(it.file)
            : info.format === "heic" ? await decodeHeic(it.file)
            : it.file;
          const result = await converter.convert(source, options);
          const url = URL.createObjectURL(result.blob);
          urlsRef.current.add(url);
          patch(it.id, {
            status: "done",
            result: { url, name: it.name, size: result.blob.size, width: result.width, height: result.height },
          });
          ok++;
        } catch (e) {
          patch(it.id, { status: "error", error: e instanceof Error ? e.message : "Error desconocido." });
        }
      }),
    );

    setRunning(false);
    setAnnounce(`Conversión terminada: ${ok} de ${batch.length} listos.`);
  }

  async function downloadZip() {
    const done = items.filter((it) => it.result);
    if (done.length === 0) return;
    const entries = await Promise.all(
      done.map(async (it) => {
        const res = await fetch(it.result!.url);
        return { name: it.result!.name, data: new Uint8Array(await res.arrayBuffer()) };
      }),
    );
    const url = URL.createObjectURL(new Blob(createZipParts(entries), { type: "application/zip" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `convert-lover-${new Date().toISOString().slice(0, 10)}.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  function remove(id: string) {
    setItems((prev) => {
      revoke(prev.find((it) => it.id === id)?.result?.url);
      return prev.filter((it) => it.id !== id);
    });
  }

  function clearAll() {
    items.forEach((it) => revoke(it.result?.url));
    setItems([]);
    setAnnounce("Lista vaciada");
  }

  const doneCount = items.filter((it) => it.status === "done").length;
  const convertLabel = `Convertir ${items.length} ${items.length === 1 ? "imagen" : "imágenes"} a ${spec.label}`;
  const hasItems = items.length > 0;

  return (
    <section aria-labelledby="converter-title" className="flex flex-col gap-6">
      <h2 id="converter-title" className="sr-only">
        Conversor de imágenes
      </h2>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          addFiles(e.dataTransfer.files);
        }}
        // On a phone you cannot drag: the whole zone opens the file picker
        onClick={() => inputRef.current?.click()}
        className={`relative grid min-h-40 cursor-pointer place-items-center rounded-[1.75rem] border-2 border-dashed p-6 text-center transition-colors sm:min-h-56 sm:rounded-[2rem] sm:p-10 [@media(max-height:500px)]:min-h-0 [@media(max-height:500px)]:p-5 ${
          dragging ? "border-lover bg-lover-soft/60" : "border-ink/30 bg-white/40 hover:border-ink/60"
        }`}
      >
        <div className="flex flex-col items-center gap-3">
          <span className="rounded-full bg-ink px-3 py-1 font-mono text-[10px] text-paper sm:text-xs">
            PNG · JPG · WEBP · AVIF · GIF · BMP · SVG · HEIC
          </span>
          <p className="font-display text-3xl sm:text-4xl">
            {dragging ? "Suéltalos" : (
              <>
                <span className="hidden pointer-coarse:inline">Elige tus imágenes</span>
                <span className="pointer-coarse:hidden">Suelta tus imágenes aquí</span>
              </>
            )}
          </p>
          <p className="text-sm text-muted">
            <span className="hidden pointer-coarse:inline">Toca aquí para abrir tus fotos o archivos</span>
            <span className="pointer-coarse:hidden">o </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation(); // avoid opening the picker twice (the zone also listens)
                inputRef.current?.click();
              }}
              className="font-medium text-ink underline decoration-lover decoration-2 underline-offset-4 hover:text-lover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lover pointer-coarse:hidden"
            >
              elígelas desde tu equipo
            </button>
            <span className="pointer-coarse:hidden"> · también puedes pegar con Ctrl/⌘ + V</span>
          </p>
          <label htmlFor={ids.input} className="sr-only">
            Elegir imágenes
          </label>
          <input
            ref={inputRef}
            id={ids.input}
            type="file"
            multiple
            accept={ACCEPT}
            className="sr-only"
            data-testid="file-input"
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => {
              if (e.target.files) addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      {/* Options */}
      <div className="grid grid-cols-1 gap-x-3 gap-y-4 rounded-3xl border border-line bg-white/50 p-4 min-[360px]:grid-cols-2 sm:grid-cols-3 sm:gap-4 sm:p-5">
        <div className="flex flex-col gap-2">
          <label htmlFor={ids.format} className="font-mono text-[10px] uppercase tracking-widest text-muted sm:text-xs">
            <span aria-hidden className="sm:hidden">Formato</span>
            <span className="max-sm:sr-only">Formato de salida</span>
          </label>
          <select
            id={ids.format}
            value={format}
            onChange={(e) => setFormat(e.target.value as OutputFormat)}
            className="min-h-11 w-full min-w-0 rounded-xl border border-line bg-paper px-3 py-2 font-medium"
          >
            {FORMAT_GROUPS.map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.formats.map((f) => (
                  <option key={f} value={f}>
                    {OUTPUT_FORMATS[f].label}
                  </option>
                ))}
              </optgroup>
            ))}
            {/* HEIC cannot be generated in the browser (HEVC encoder covered by patents): we point to AVIF */}
            <optgroup label="No disponible">
              <option value="heic" disabled>
                HEIC → usa AVIF
              </option>
            </optgroup>
          </select>
        </div>

        <div className="order-last col-span-full flex flex-col gap-2 sm:order-none sm:col-span-1">
          <label htmlFor={ids.quality} className="font-mono text-[10px] uppercase tracking-widest text-muted sm:text-xs">
            Calidad {spec.lossy ? `· ${Math.round(quality * 100)}%` : "· sin pérdida"}
          </label>
          <input
            id={ids.quality}
            type="range"
            min={0.4}
            max={1}
            step={0.01}
            value={quality}
            disabled={!spec.lossy}
            onChange={(e) => setQuality(Number(e.target.value))}
            className="h-11 accent-lover disabled:opacity-40"
          />
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor={ids.size} className="font-mono text-[10px] uppercase tracking-widest text-muted sm:text-xs">
            <span aria-hidden className="sm:hidden">Tamaño</span>
            <span className="max-sm:sr-only">Tamaño máximo</span>
          </label>
          <select
            id={ids.size}
            value={maxSide ?? ""}
            onChange={(e) => setMaxSide(e.target.value ? Number(e.target.value) : null)}
            className="min-h-11 w-full min-w-0 rounded-xl border border-line bg-paper px-3 py-2 font-medium"
          >
            {SIZE_PRESETS.map((p) => (
              <option key={p.label} value={p.value ?? ""}>
                {p.label}
              </option>
            ))}
          </select>
        </div>

        <p className="order-last col-span-full text-[11px] leading-snug text-muted sm:text-xs">
          {spec.note ? `${spec.note} ` : ""}
          {format === "avif" ? "¿Buscabas HEIC? AVIF usa la misma compresión moderna, sin patentes. " : ""}
          Los metadatos (EXIF, ubicación GPS, modelo de cámara) se eliminan siempre al convertir.
        </p>
      </div>

      {/* Actions */}
      {hasItems && (
        <div
          className="sticky bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-20 order-last flex flex-wrap items-center gap-2 rounded-[1.75rem] border border-line bg-paper/90 p-2 shadow-lg shadow-ink/10 backdrop-blur-md sm:static sm:order-none sm:gap-3 sm:border-0 sm:bg-transparent sm:p-0 sm:shadow-none sm:backdrop-blur-none"
          data-testid="actions"
        >
          <button
            type="button"
            onClick={convertAll}
            disabled={running}
            aria-label={running ? "Convirtiendo…" : convertLabel}
            className="flex-1 whitespace-nowrap rounded-full bg-lover px-5 py-3 font-medium text-white transition hover:brightness-110 disabled:opacity-60 sm:flex-none sm:px-6"
          >
            {running ? (
              "Convirtiendo…"
            ) : (
              <>
                {/* Short text on mobile so it does not wrap next to the ZIP button */}
                <span aria-hidden className="sm:hidden">Convertir {items.length} → {spec.label}</span>
                <span aria-hidden className="hidden sm:inline">{convertLabel}</span>
              </>
            )}
          </button>
          {doneCount > 1 && (
            <button
              type="button"
              onClick={downloadZip}
              className="rounded-full border border-ink px-4 py-3 font-medium hover:bg-ink hover:text-paper sm:px-6"
            >
              <span className="sm:hidden">ZIP</span>
              <span className="hidden sm:inline">Descargar todo (ZIP)</span>
            </button>
          )}
          <button type="button" onClick={clearAll} disabled={running} className="min-h-11 px-3 text-sm text-muted underline-offset-4 hover:underline sm:ml-auto">
            <span className="sm:hidden">Vaciar</span>
            <span className="hidden sm:inline">Vaciar lista</span>
          </button>
        </div>
      )}

      {/* File list */}
      {hasItems && (
        <ul className="divide-y divide-line rounded-3xl border border-line bg-white/50" aria-label="Archivos">
          {items.map((it) => (
            <li key={it.id} className="flex items-center gap-3 p-3 sm:gap-4 sm:p-4" data-testid="file-item" data-status={it.status}>
              <div className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-paper sm:size-14">
                {it.result ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={it.result.url} alt="" className="size-full object-cover" />
                ) : (
                  <span className="font-mono text-[10px] uppercase text-muted">
                    {it.file.name.split(".").pop()?.slice(0, 4) ?? "?"}
                  </span>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium sm:text-base">{it.result?.name ?? it.file.name}</p>
                <p className={`text-xs ${it.status === "error" ? "text-lover" : "text-muted"}`}>
                  {it.status === "ready" && formatBytes(it.file.size)}
                  {it.status === "working" && "Convirtiendo…"}
                  {it.status === "error" && it.error}
                  {it.status === "done" && it.result && (
                    <>
                      Listo · {it.result.width}×{it.result.height} · {formatBytes(it.file.size)} → {formatBytes(it.result.size)}
                    </>
                  )}
                </p>
              </div>

              {it.result && (
                <a
                  href={it.result.url}
                  download={it.result.name}
                  aria-label="Descargar"
                  className="grid size-11 shrink-0 place-items-center rounded-full bg-ink text-paper hover:bg-lover sm:flex sm:size-auto sm:min-h-11 sm:items-center sm:px-5 sm:text-sm"
                >
                  <span aria-hidden className="sm:hidden">↓</span>
                  <span aria-hidden className="hidden sm:inline">Descargar</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => remove(it.id)}
                disabled={it.status === "working"}
                aria-label={`Quitar ${it.file.name}`}
                className="grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-paper hover:text-ink disabled:opacity-30"
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}

      <p aria-live="polite" className="sr-only">
        {announce}
      </p>
    </section>
  );
}
