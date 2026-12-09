"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CanceledError, MediaClient, type Engine } from "@/lib/media-client";
import { inspectMedia, type MediaInfo } from "@/lib/media-detect";
import {
  AUDIO_OUTPUTS, CONTAINER_LABEL, MEDIA_OUTPUTS, VIDEO_OUTPUTS, mediaOutputName, outputsFor,
  type MediaKind, type MediaOutput, type MediaQuality, type Resolution,
} from "@/lib/media-formats";
import { baseName, formatBytes } from "@/lib/files";

type Status = "checking" | "ready" | "working" | "done" | "error";

interface Item {
  id: string;
  file: File;
  info?: MediaInfo;
  kind?: MediaKind;
  height?: number | null;
  meta?: string; // "0:42 · 1920×1080"
  output?: MediaOutput;
  status: Status;
  error?: string;
  progress?: number;
  phase?: string;
  result?: { name: string; url: string; size: number };
  engine?: Engine;
}

const ACCEPT = "video/*,audio/*,.mkv,.webm,.mov,.m4a,.flac,.ogg,.opus,.wmv,.wma,.flv,.ts,.3gp,.avi";
const btn44 = "min-h-11";

function duration(s: number | null): string | null {
  if (s === null || !Number.isFinite(s)) return null;
  const t = Math.round(s);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

export function MediaConverter() {
  const [items, setItems] = useState<Item[]>([]);
  const [resolution, setResolution] = useState<Resolution>("original");
  const [quality, setQuality] = useState<MediaQuality>("media");
  const [running, setRunning] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [announce, setAnnounce] = useState("");

  const clientRef = useRef<MediaClient | null>(null);
  const cancelRef = useRef(false);
  const urlsRef = useRef(new Set<string>());
  const inputRef = useRef<HTMLInputElement>(null);
  const ids = { input: useId(), res: useId(), quality: useId() };

  const client = () => (clientRef.current ??= new MediaClient());

  useEffect(() => {
    const urls = urlsRef.current;
    return () => {
      clientRef.current?.dispose();
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const revoke = (url?: string) => {
    if (!url) return;
    URL.revokeObjectURL(url);
    urlsRef.current.delete(url);
  };
  const patch = (id: string, changes: Partial<Item>) =>
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...changes } : it)));

  async function addFiles(files: Iterable<File>) {
    const list = Array.from(files);
    if (list.length === 0) return;
    const added: Item[] = list.map((file) => ({ id: crypto.randomUUID(), file, status: "checking" }));
    setItems((prev) => [...prev, ...added]);
    setAnnounce(`${added.length} ${added.length === 1 ? "archivo agregado" : "archivos agregados"}`);

    for (const it of added) {
      try {
        let info = await inspectMedia(it.file);
        let kind = info.kind;
        let height: number | null = null;
        let meta: string | undefined;
        if (!info.ffmpegOnly) {
          const p = await client().probe(it.file);
          if (p.readable) {
            if (!p.hasVideo && !p.hasAudio) throw new Error("El archivo no tiene pistas de video ni de audio.");
            kind = p.hasVideo ? "video" : "audio";
            height = p.height;
            meta = [duration(p.duration), p.width && p.height ? `${p.width}×${p.height}` : null].filter(Boolean).join(" · ") || undefined;
          } else {
            // Mediabunny cannot read it, but it looked like media: ffmpeg.wasm will take it
            info = { ...info, ffmpegOnly: true };
          }
        }
        kind ??= "video";
        patch(it.id, { info, kind, height, meta, output: outputsFor(kind)[0], status: "ready" });
      } catch (e) {
        patch(it.id, { status: "error", error: e instanceof Error ? e.message : "No se pudo leer el archivo." });
      }
    }
  }

  async function convertAll() {
    if (running) return;
    setRunning(true);
    cancelRef.current = false;
    const todo = items.filter((it) => it.status !== "error" && it.status !== "checking" && it.info && it.output);
    let ok = 0;
    for (const it of todo) {
      if (cancelRef.current) break;
      revoke(it.result?.url);
      patch(it.id, { status: "working", error: undefined, result: undefined, engine: undefined, progress: 0, phase: "Convirtiendo…" });
      try {
        const { blob, engine } = await client().convert(it.file, it.info!, it.output!, { resolution, quality }, it.height ?? null, {
          onProgress: (p) => patch(it.id, { progress: p }),
          onFallback: (_reason, willDownload) =>
            patch(it.id, {
              progress: 0,
              phase: willDownload
                ? "Tu navegador no puede con este archivo: descargando el motor de compatibilidad (~31 MB, una sola vez)…"
                : "Convirtiendo con el motor de compatibilidad…",
            }),
        });
        const ext = it.file.name.split(".").pop() ?? "";
        const name = mediaOutputName(baseName(it.file.name), it.output!, ext);
        const url = URL.createObjectURL(blob);
        urlsRef.current.add(url);
        patch(it.id, { status: "done", progress: undefined, phase: undefined, engine, result: { name, url, size: blob.size } });
        ok++;
      } catch (e) {
        const canceled = e instanceof CanceledError;
        patch(it.id, {
          status: canceled ? "ready" : "error",
          progress: undefined,
          phase: undefined,
          error: canceled ? undefined : e instanceof Error ? e.message : "Error al convertir.",
        });
        if (canceled) break;
      }
    }
    setAnnounce(cancelRef.current ? "Conversión cancelada." : `Conversión terminada: ${ok} de ${todo.length} listos.`);
    setRunning(false);
  }

  async function cancel() {
    cancelRef.current = true;
    await clientRef.current?.cancel();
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
  }

  const valid = items.filter((it) => it.status !== "error" && it.status !== "checking");
  const anyVideoOut = items.some((it) => it.output && MEDIA_OUTPUTS[it.output].kind === "video");
  const canRun = !running && valid.length > 0 && !items.some((it) => it.status === "checking");
  const actionLabel = `Convertir ${valid.length} ${valid.length === 1 ? "archivo" : "archivos"}`;
  const notes = [...new Set(items.map((it) => (it.output ? MEDIA_OUTPUTS[it.output].note : undefined)).filter(Boolean))];

  return (
    <section aria-labelledby="media-title" className="flex flex-col gap-6">
      <h2 id="media-title" className="sr-only">Conversor de video y audio</h2>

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
            <span className="hidden pointer-coarse:inline">Elige tus videos o audios</span>
            <span className="pointer-coarse:hidden">Suelta tus videos o audios aquí</span>
          </p>
          <p className="text-sm text-muted">MP4, MOV, WebM, MKV, AVI, WMV, MP3, WAV, M4A, OGG, FLAC… hasta 2 GB</p>
          <label htmlFor={ids.input} className="sr-only">Elegir videos o audios</label>
          <input
            ref={inputRef}
            id={ids.input}
            type="file"
            multiple
            accept={ACCEPT}
            className="sr-only"
            data-testid="media-input"
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => {
              if (e.target.files) void addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      {/* Options */}
      {items.length > 0 && (
        <div className="grid grid-cols-1 gap-4 rounded-3xl border border-line bg-white/50 p-4 min-[360px]:grid-cols-2 sm:p-5">
          <div className="flex flex-col gap-2">
            <label htmlFor={ids.quality} className="font-mono text-[10px] uppercase tracking-widest text-muted sm:text-xs">Calidad</label>
            <select id={ids.quality} value={quality} disabled={running} onChange={(e) => setQuality(e.target.value as MediaQuality)} className="min-h-11 w-full rounded-xl border border-line bg-paper px-3 py-2 font-medium">
              <option value="alta">Alta</option>
              <option value="media">Media (recomendada)</option>
              <option value="baja">Baja · archivo liviano</option>
            </select>
          </div>
          {anyVideoOut && (
            <div className="flex flex-col gap-2">
              <label htmlFor={ids.res} className="font-mono text-[10px] uppercase tracking-widest text-muted sm:text-xs">
                <span className="sm:hidden">Resolución</span>
                <span className="hidden sm:inline">Resolución del video</span>
              </label>
              <select
                id={ids.res}
                value={String(resolution)}
                disabled={running}
                onChange={(e) => setResolution(e.target.value === "original" ? "original" : (Number(e.target.value) as Resolution))}
                className="min-h-11 w-full rounded-xl border border-line bg-paper px-3 py-2 font-medium"
              >
                <option value="original">Original</option>
                <option value="1080">Hasta 1080p</option>
                <option value="720">Hasta 720p</option>
                <option value="480">Hasta 480p</option>
              </select>
            </div>
          )}
        </div>
      )}

      {/* Actions */}
      {items.length > 0 && (
        <div data-testid="media-actions" className="sticky bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-20 order-last flex flex-wrap items-center gap-2 rounded-[1.75rem] border border-line bg-paper/90 p-2 shadow-lg shadow-ink/10 backdrop-blur-md sm:static sm:order-none sm:gap-3 sm:border-0 sm:bg-transparent sm:p-0 sm:shadow-none sm:backdrop-blur-none">
          {running ? (
            <button type="button" onClick={cancel} className="min-h-12 flex-1 whitespace-nowrap rounded-full bg-ink px-5 py-3 font-medium text-paper transition hover:brightness-125 sm:flex-none sm:px-6">
              Cancelar
            </button>
          ) : (
            <button
              type="button"
              onClick={convertAll}
              disabled={!canRun}
              aria-label={actionLabel}
              className="min-h-12 flex-1 whitespace-nowrap rounded-full bg-lover px-5 py-3 font-medium text-white transition hover:brightness-110 disabled:opacity-50 sm:flex-none sm:px-6"
            >
              {actionLabel}
            </button>
          )}
          <button type="button" onClick={clearAll} disabled={running} className={`${btn44} px-3 text-sm text-muted underline-offset-4 hover:underline sm:ml-auto`}>
            Vaciar
          </button>
        </div>
      )}

      {/* List */}
      {items.length > 0 && (
        <ul className="divide-y divide-line rounded-3xl border border-line bg-white/50" aria-label="Archivos">
          {items.map((it) => (
            <li key={it.id} className="flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap sm:gap-4 sm:p-4" data-testid="media-item" data-status={it.status} data-engine={it.engine}>
              <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-paper font-mono text-[10px] uppercase text-muted sm:size-14">
                {it.info ? CONTAINER_LABEL[it.info.container] : "…"}
              </span>

              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium sm:text-base">{it.result?.name ?? it.file.name}</p>
                <p className={`text-xs ${it.status === "error" ? "text-lover" : "text-muted"}`}>
                  {it.status === "checking" && "Revisando…"}
                  {it.status === "ready" && [formatBytes(it.file.size), it.meta].filter(Boolean).join(" · ")}
                  {it.status === "working" && `${it.phase ?? "Convirtiendo…"}${it.progress ? ` ${Math.round(it.progress * 100)}%` : ""}`}
                  {it.status === "error" && it.error}
                  {it.status === "done" && it.result &&
                    `Listo · ${formatBytes(it.result.size)}${it.engine === "compatibilidad" ? " · motor de compatibilidad" : ""}`}
                </p>
                {it.status === "working" && (
                  <div
                    role="progressbar"
                    aria-label={`Progreso de ${it.file.name}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round((it.progress ?? 0) * 100)}
                    className="mt-2 h-1.5 overflow-hidden rounded-full bg-line"
                  >
                    <div className="h-full rounded-full bg-lover transition-[width]" style={{ width: `${Math.round((it.progress ?? 0) * 100)}%` }} />
                  </div>
                )}
              </div>

              {it.kind && it.status !== "error" && (
                <label className="order-last w-full sm:order-none sm:w-56">
                  <span className="sr-only">Convertir {it.file.name} a</span>
                  <select
                    value={it.output}
                    disabled={running}
                    onChange={(e) => patch(it.id, { output: e.target.value as MediaOutput, status: "ready", result: undefined, engine: undefined })}
                    className="min-h-11 w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm font-medium"
                    data-testid="media-output"
                  >
                    {it.kind === "video" && (
                      <optgroup label="Video">
                        {VIDEO_OUTPUTS.map((o) => <option key={o} value={o}>{MEDIA_OUTPUTS[o].label}</option>)}
                      </optgroup>
                    )}
                    <optgroup label={it.kind === "video" ? "Solo el audio" : "Audio"}>
                      {AUDIO_OUTPUTS.map((o) => <option key={o} value={o}>{MEDIA_OUTPUTS[o].label}</option>)}
                    </optgroup>
                  </select>
                </label>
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
      <p className="text-xs text-muted">
        Se usa el códec de tu navegador (rápido, con aceleración por hardware). Si tu navegador no puede con un archivo, se usa un
        motor de compatibilidad más lento, que se descarga una sola vez. Nada sale de tu dispositivo.
      </p>
      <p aria-live="polite" className="sr-only">{announce}</p>
    </section>
  );
}
