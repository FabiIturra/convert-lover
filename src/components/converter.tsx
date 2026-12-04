"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { OUTPUT_FORMATS, type OutputFormat } from "@/lib/formats";
import { formatBytes, uniqueOutputName } from "@/lib/files";
import { createZipParts } from "@/lib/zip";
import { detectEncodableFormats, ImageConverter, inspectFile, rasterizeSvg } from "@/lib/image-converter";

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
  const [available, setAvailable] = useState<OutputFormat[]>(["png", "jpeg", "webp"]);
  const [dragging, setDragging] = useState(false);
  const [running, setRunning] = useState(false);
  const [announce, setAnnounce] = useState("");

  const converterRef = useRef<ImageConverter | null>(null);
  const urlsRef = useRef(new Set<string>());
  const inputRef = useRef<HTMLInputElement>(null);
  const ids = { format: useId(), quality: useId(), size: useId(), input: useId() };

  const spec = OUTPUT_FORMATS[format];

  // Formats this browser can encode (AVIF varies)
  useEffect(() => {
    let alive = true;
    detectEncodableFormats().then((formats) => {
      if (!alive || formats.length === 0) return;
      setAvailable(formats);
      // Safari, for example, does not encode WebP: fall back to the first available format
      setFormat((current) => (formats.includes(current) ? current : (formats[0] ?? "png")));
    });
    return () => {
      alive = false;
    };
  }, []);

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
          const source = info.format === "svg" ? await rasterizeSvg(it.file) : it.file;
          const result = await converter.convert(source, options).catch((e: Error) => {
            if (info.format === "heic") {
              throw new Error("Este navegador aún no lee HEIC. Prueba en Safari: el soporte para Chrome y Firefox llega pronto.");
            }
            throw e;
          });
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
        className={`relative grid min-h-56 place-items-center rounded-[2rem] border-2 border-dashed p-10 text-center transition-colors ${
          dragging ? "border-lover bg-lover-soft/60" : "border-ink/30 bg-white/40 hover:border-ink/60"
        }`}
      >
        <div className="flex flex-col items-center gap-3">
          <span className="rounded-full bg-ink px-3 py-1 font-mono text-xs text-paper">
            PNG · JPG · WEBP · AVIF · GIF · BMP · SVG · HEIC
          </span>
          <p className="font-display text-3xl sm:text-4xl">{dragging ? "Suéltalos" : "Suelta tus imágenes aquí"}</p>
          <p className="text-sm text-muted">
            o{" "}
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="font-medium text-ink underline decoration-lover decoration-2 underline-offset-4 hover:text-lover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lover"
            >
              elígelas desde tu equipo
            </button>{" "}
            · también puedes pegar con Ctrl/⌘ + V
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
            onChange={(e) => {
              if (e.target.files) addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      {/* Options */}
      <div className="grid gap-4 rounded-3xl border border-line bg-white/50 p-5 sm:grid-cols-3">
        <div className="flex flex-col gap-2">
          <label htmlFor={ids.format} className="font-mono text-xs uppercase tracking-widest text-muted">
            Formato de salida
          </label>
          <select
            id={ids.format}
            value={format}
            onChange={(e) => setFormat(e.target.value as OutputFormat)}
            className="rounded-xl border border-line bg-paper px-3 py-2 font-medium"
          >
            {available.map((f) => (
              <option key={f} value={f}>
                {OUTPUT_FORMATS[f].label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor={ids.quality} className="font-mono text-xs uppercase tracking-widest text-muted">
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
            className="accent-lover disabled:opacity-40"
          />
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor={ids.size} className="font-mono text-xs uppercase tracking-widest text-muted">
            Tamaño máximo
          </label>
          <select
            id={ids.size}
            value={maxSide ?? ""}
            onChange={(e) => setMaxSide(e.target.value ? Number(e.target.value) : null)}
            className="rounded-xl border border-line bg-paper px-3 py-2 font-medium"
          >
            {SIZE_PRESETS.map((p) => (
              <option key={p.label} value={p.value ?? ""}>
                {p.label}
              </option>
            ))}
          </select>
        </div>

        <p className="text-xs text-muted sm:col-span-3">
          {spec.transparency ? "" : "JPG no admite transparencia: las zonas transparentes quedan en blanco. "}
          Los metadatos (EXIF, ubicación GPS, modelo de cámara) se eliminan siempre al convertir.
        </p>
      </div>

      {/* Actions */}
      {hasItems && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={convertAll}
            disabled={running}
            className="rounded-full bg-lover px-6 py-3 font-medium text-white transition hover:brightness-110 disabled:opacity-60"
          >
            {running
              ? "Convirtiendo…"
              : `Convertir ${items.length} ${items.length === 1 ? "imagen" : "imágenes"} a ${spec.label}`}
          </button>
          {doneCount > 1 && (
            <button
              type="button"
              onClick={downloadZip}
              className="rounded-full border border-ink px-6 py-3 font-medium hover:bg-ink hover:text-paper"
            >
              Descargar todo (ZIP)
            </button>
          )}
          <button type="button" onClick={clearAll} disabled={running} className="ml-auto text-sm text-muted underline-offset-4 hover:underline">
            Vaciar lista
          </button>
        </div>
      )}

      {/* File list */}
      {hasItems && (
        <ul className="divide-y divide-line rounded-3xl border border-line bg-white/50" aria-label="Archivos">
          {items.map((it) => (
            <li key={it.id} className="flex items-center gap-4 p-4" data-testid="file-item" data-status={it.status}>
              <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-paper">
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
                <p className="truncate font-medium">{it.result?.name ?? it.file.name}</p>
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
                  className="rounded-full bg-ink px-4 py-2 text-sm text-paper hover:bg-lover"
                >
                  Descargar
                </a>
              )}
              <button
                type="button"
                onClick={() => remove(it.id)}
                disabled={it.status === "working"}
                aria-label={`Quitar ${it.file.name}`}
                className="grid size-9 place-items-center rounded-full text-muted hover:bg-paper hover:text-ink disabled:opacity-30"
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
