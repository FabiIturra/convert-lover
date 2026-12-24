"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ConversionEngine, DEFAULT_SETTINGS, zip, type Job, type Settings } from "@/lib/conversion-engine";
import { formatBytes } from "@/lib/files";
import { inspectAny } from "@/lib/inspect-file";
import {
  FAMILY_LABEL, SOURCE_GROUPS, commonTarget, defaultTarget, engineOf, matchTarget, mergeTargetGroups, sourceFromId, sourceId,
  sourceLabel, targetNote, targetShort, type Engine, type Source, type Target,
} from "@/lib/targets";
import { FileRow, type Item } from "./file-row";
import { SettingsPanel } from "./settings-panel";
import { TargetOptions } from "./target-select";

const ALL_SOURCES = SOURCE_GROUPS.flatMap((g) => g.sources);
/** The ZIP is built in memory: with big videos it is better to download one by one. */
const MAX_ZIP_BYTES = 1024 ** 3;

/** Which conversions each setting changes: those have to be done again. */
const AFFECTS: Record<keyof Settings, Engine[]> = {
  imageQuality: ["image"], maxSide: ["image"], dpi: ["document"], pageSize: ["to-pdf", "join-pdf"], mediaQuality: ["media"], resolution: ["media"],
};

const bigSelect =
  "select-big min-h-14 w-full min-w-0 cursor-pointer truncate rounded-2xl border border-line bg-paper pr-12 pl-4 font-display text-2xl hover:border-ink/60 sm:min-h-16 sm:text-3xl";
const caption = "font-mono text-[10px] uppercase tracking-widest text-muted sm:text-xs";

interface Joined { name: string; url: string; size: number }

const plural = (n: number) => `${n} ${n === 1 ? "archivo" : "archivos"}`;

function saveAs(url: string, name: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
}

/**
 * One converter for everything. "De → A" sets what to do with the files; each file is identified by its
 * content and its own selector offers only the formats it can really become (see lib/targets.ts).
 */
export function Converter() {
  const [items, setItems] = useState<Item[]>([]);
  const [from, setFrom] = useState<Source | null>(null); // null = any file
  const [wanted, setWanted] = useState<Target | null>(null); // null = suggested format for each file
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [joined, setJoined] = useState<Joined | null>(null);
  const [running, setRunning] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [announce, setAnnounce] = useState("");

  // Latest list, readable from handlers: files are identified in the background, so the list of the last
  // render can already be old, and saving it back would undo what just finished
  const itemsRef = useRef<Item[]>([]);
  const engineRef = useRef<ConversionEngine | null>(null);
  const urlsRef = useRef(new Set<string>());
  const wantedRef = useRef<Target | null>(null); // latest choice, for files still being identified
  const inputRef = useRef<HTMLInputElement>(null);
  const ids = { from: useId(), to: useId(), input: useId() };

  // Cleanup: stop the workers and free memory when leaving the page
  useEffect(() => {
    const urls = urlsRef.current;
    return () => {
      engineRef.current?.dispose();
      engineRef.current = null;
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.clear();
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

  const commit = useCallback((next: Item[]) => {
    itemsRef.current = next;
    setItems(next);
  }, []);
  const patch = useCallback((id: string, changes: Partial<Item>) => {
    commit(itemsRef.current.map((it) => (it.id === id ? { ...it, ...changes } : it)));
  }, [commit]);

  const addFiles = useCallback((files: Iterable<File>) => {
    const added = Array.from(files).map<Item>((file) => ({ id: crypto.randomUUID(), file, status: "checking" }));
    if (added.length === 0) return;
    commit([...itemsRef.current, ...added]);
    setAnnounce(`${plural(added.length)} en la lista`);
    engineRef.current ??= new ConversionEngine();
    const { probe } = engineRef.current;
    for (const { id, file } of added) {
      inspectAny(file, probe).then(
        (info) => {
          const choice = wantedRef.current;
          patch(id, { status: "ready", info, target: (choice && matchTarget(info.source, choice)) ?? defaultTarget(info.source) });
        },
        (e: unknown) => patch(id, { status: "error", error: e instanceof Error ? e.message : "No se pudo leer el archivo." }),
      );
    }
  }, [commit, patch]);

  // Paste with Ctrl/Cmd+V (screenshots, etc.)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = e.clipboardData?.files;
      if (files && files.length > 0 && !running) addFiles(files);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [addFiles, running]);

  /** Back to "ready": its result no longer matches what is selected. */
  function reset(it: Item): Item {
    if (!it.info) return it;
    revoke(it.result?.url);
    return { ...it, status: "ready", result: undefined, error: undefined, progress: undefined, phase: undefined };
  }
  /** The joined PDF depends on all its files: any change to one of them undoes it. */
  function dropJoined(list: Item[]): Item[] {
    revoke(joined?.url);
    setJoined(null);
    return list.map((it) => (it.target === "join-pdf" && it.status === "done" ? reset(it) : it));
  }
  /** Applies a change to the list, undoing the joined PDF if the change touches it. */
  function update(next: Item[], touchesJoin: boolean) {
    commit(touchesJoin ? dropJoined(next) : next);
  }

  function choose(t: Target | null) {
    wantedRef.current = t;
    setWanted(t);
  }

  function changeFrom(id: string) {
    const next = sourceFromId(id);
    setFrom(next);
    choose(next ? defaultTarget(next) : null);
  }

  /** "A": applies to every file (of the chosen type, if any) that can become that. */
  function changeTo(t: Target | null) {
    choose(t);
    const before = itemsRef.current;
    const next = before.map((it) => {
      if (!it.info || (from && sourceId(from) !== sourceId(it.info.source))) return it;
      const target = t ? matchTarget(it.info.source, t) : defaultTarget(it.info.source);
      return !target || target === it.target ? it : { ...reset(it), target };
    });
    update(next, next.some((it, i) => it !== before[i] && (it.target === "join-pdf" || before[i]!.target === "join-pdf")));
  }

  function changeTarget(item: Item, target: Target) {
    update(itemsRef.current.map((it) => (it.id === item.id ? { ...reset(it), target } : it)), target === "join-pdf" || item.target === "join-pdf");
  }

  function changeSettings(changes: Partial<Settings>) {
    setSettings((s) => ({ ...s, ...changes }));
    const engines = (Object.keys(changes) as (keyof Settings)[]).flatMap((k) => AFFECTS[k]);
    const hit = (it: Item) => it.status === "done" && it.target !== undefined && engines.includes(engineOf(it.target));
    update(itemsRef.current.map((it) => (hit(it) ? reset(it) : it)), engines.includes("join-pdf"));
  }

  function remove(item: Item) {
    revoke(item.result?.url);
    update(itemsRef.current.filter((it) => it.id !== item.id), item.target === "join-pdf");
  }

  function swap(a: Item, b: Item) {
    update(itemsRef.current.map((it) => (it.id === a.id ? b : it.id === b.id ? a : it)), true);
  }

  function clearAll() {
    items.forEach((it) => revoke(it.result?.url));
    revoke(joined?.url);
    setJoined(null);
    commit([]);
    setAnnounce("Lista vaciada");
  }

  // ---------- What there is to do ----------
  const known = items.filter((it) => it.info && it.target);
  const joinable = known.filter((it) => it.target === "join-pdf");
  const alone = joinable.length === 1; // nothing to join it with
  const doable = known.filter((it) => !(alone && it.target === "join-pdf"));
  const pending = doable.filter((it) => it.status !== "done");
  // Joining always takes all its files, even if only one changed
  const batch = pending.length > 0 ? doable.filter((it) => it.status !== "done" || (it.target === "join-pdf" && pending.some((p) => p.target === "join-pdf"))) : doable;
  const checking = items.some((it) => it.status === "checking");
  const canRun = !running && !checking && batch.length > 0;

  async function convertAll() {
    if (!canRun) return;
    setRunning(true);
    engineRef.current ??= new ConversionEngine();
    const engine = engineRef.current;
    const inBatch = new Set(batch.map((it) => it.id));
    const jobs = batch.map<Job>((it) => ({ id: it.id, file: it.file, info: it.info!, target: it.target! }));
    if (jobs.some((j) => j.target === "join-pdf")) {
      revoke(joined?.url);
      setJoined(null);
    }
    commit(itemsRef.current.map((it) => (inBatch.has(it.id) ? { ...reset(it), status: "working", phase: "En espera…" } : it)));

    const idle = { phase: undefined, progress: undefined };
    const result = await engine.run(jobs, settings, {
      onStart: (id) => patch(id, { phase: "Convirtiendo…" }),
      onProgress: (id, phase, progress) => patch(id, { phase, progress }),
      onError: (id, error) => patch(id, { ...idle, status: "error", error }),
      onCanceled: (id) => patch(id, { ...idle, status: "ready" }),
      onDone: (id, r) => patch(id, {
        ...idle,
        status: "done",
        result: r ? { name: r.name, url: makeUrl(r.blob), size: r.blob.size, detail: r.detail, isImage: r.isImage, mediaEngine: r.mediaEngine } : undefined,
      }),
    });
    if (result.joined) setJoined({ name: result.joined.name, url: makeUrl(result.joined.blob), size: result.joined.blob.size });
    setAnnounce(result.canceled ? "Conversión cancelada." : `Conversión terminada: ${result.ok} de ${jobs.length} listos.`);
    setRunning(false);
  }

  const downloads: Joined[] = [...items.flatMap((it) => (it.result ? [it.result] : [])), ...(joined ? [joined] : [])];
  const canZip = !running && downloads.length > 1 && downloads.reduce((n, d) => n + d.size, 0) <= MAX_ZIP_BYTES;

  async function downloadZip() {
    const files = await Promise.all(downloads.map(async (d) => ({ name: d.name, blob: await (await fetch(d.url)).blob() })));
    const url = URL.createObjectURL(await zip(files));
    saveAs(url, `convert-lover-${new Date().toISOString().slice(0, 10)}.zip`);
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  // ---------- The "A" selector: only valid formats for "De", or for the files in the list ----------
  const scope = from ? known.filter((it) => sourceId(it.info!.source) === sourceId(from)) : known;
  const groups = mergeTargetGroups(from ? [from] : scope.length > 0 ? scope.map((it) => it.info!.source) : ALL_SOURCES);
  const offered = groups.flatMap((g) => g.targets);
  const current = scope.length > 0 ? commonTarget(scope.map((it) => it.target!)) : wanted;
  // An equivalent may be the one on the list ("PNG" for photos and for PDF pages)
  const toValue = current ? offered.find((t) => commonTarget([t, current])) ?? "" : "";

  const targets = known.length > 0 ? [...new Set(known.map((it) => it.target!))] : wanted ? [wanted] : [];
  const hasImagesToPdf = known.length > 0
    ? known.some((it) => it.info!.source.family === "image" && (it.target === "to-pdf" || it.target === "join-pdf"))
    : wanted === "to-pdf" || (wanted === "join-pdf" && from?.family === "image");
  const notes = [...new Set(targets.map(targetNote).filter(Boolean))];

  const common = commonTarget(batch.map((it) => it.target!));
  const again = pending.length === 0 && batch.length > 0;
  const verb = again ? "Convertir otra vez" : "Convertir";
  const actionLabel = again ? verb : `${verb} ${plural(batch.length)}${common ? ` a ${targetShort(common)}` : ""}`;

  return (
    <section aria-labelledby="converter-title" className="flex flex-col gap-6">
      <h2 id="converter-title" className="sr-only">Conversor de archivos</h2>

      <div className="rounded-[1.75rem] border border-ink bg-white/50 p-3 sm:rounded-[2rem] sm:p-5">
        {/* De → A */}
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_auto_1fr] sm:gap-4">
          <div className="flex min-w-0 flex-col gap-2">
            <label htmlFor={ids.from} className={caption}>Convertir de</label>
            <select id={ids.from} value={from ? sourceId(from) : ""} disabled={running} onChange={(e) => changeFrom(e.target.value)} className={bigSelect} data-testid="convert-from">
              <option value="">Cualquier archivo</option>
              {SOURCE_GROUPS.map((g) => (
                <optgroup key={g.family} label={FAMILY_LABEL[g.family]}>
                  {g.sources.map((s) => <option key={sourceId(s)} value={sourceId(s)}>{sourceLabel(s)}</option>)}
                </optgroup>
              ))}
            </select>
          </div>
          <span aria-hidden className="hidden place-items-center self-end rounded-full bg-lover text-white sm:mb-2 sm:grid sm:size-12 sm:text-xl">→</span>
          <div className="flex min-w-0 flex-col gap-2">
            <label htmlFor={ids.to} className={caption}>A</label>
            <select id={ids.to} value={toValue} disabled={running} onChange={(e) => changeTo((e.target.value || null) as Target | null)} className={bigSelect} data-testid="convert-to">
              {(!from || toValue === "") && <option value="">{scope.length > 1 && !current ? "Varios formatos" : "Formato sugerido"}</option>}
              <TargetOptions groups={groups} />
            </select>
          </div>
        </div>

        {/* Dropzone: on a phone you cannot drag, so the whole zone opens the file picker */}
        <div
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (!running) addFiles(e.dataTransfer.files);
          }}
          onClick={() => { if (!running) inputRef.current?.click(); }}
          className={`mt-3 grid cursor-pointer place-items-center rounded-[1.25rem] border-2 border-dashed p-6 text-center transition-colors sm:mt-5 sm:rounded-3xl [@media(max-height:500px)]:min-h-0 [@media(max-height:500px)]:p-5 ${
            items.length > 0 ? "min-h-28" : "min-h-40 sm:min-h-52"
          } ${dragging ? "border-lover bg-lover-soft/60" : "border-ink/30 hover:border-ink/60"}`}
        >
          <div className="flex flex-col items-center gap-2">
            <p className="font-display text-3xl sm:text-4xl">
              {dragging ? "Suéltalos" : (
                <>
                  <span className="hidden pointer-coarse:inline">Elige tus archivos</span>
                  <span className="pointer-coarse:hidden">Suelta tus archivos aquí</span>
                </>
              )}
            </p>
            <p className="text-sm text-muted">
              <span className="hidden pointer-coarse:inline">Fotos, documentos, videos o audios, todos juntos si quieres</span>
              <span className="pointer-coarse:hidden">o </span>
              <button
                type="button"
                disabled={running}
                onClick={(e) => {
                  e.stopPropagation(); // avoid opening the picker twice (the zone also listens)
                  inputRef.current?.click();
                }}
                className="font-medium text-ink underline decoration-lover decoration-2 underline-offset-4 hover:text-lover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lover pointer-coarse:hidden"
              >
                elígelos desde tu equipo
              </button>
              <span className="pointer-coarse:hidden"> · también puedes pegar con Ctrl/⌘ + V</span>
            </p>
            <label htmlFor={ids.input} className="sr-only">Elegir archivos</label>
            <input
              ref={inputRef}
              id={ids.input}
              type="file"
              multiple
              disabled={running}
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
      </div>

      <SettingsPanel targets={targets} hasImagesToPdf={hasImagesToPdf} settings={settings} onChange={changeSettings} disabled={running} />

      {items.length > 0 && (
        <div
          className="sticky bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-20 order-last flex flex-wrap items-center gap-2 rounded-[1.75rem] border border-line bg-paper/90 p-2 shadow-lg shadow-ink/10 backdrop-blur-md sm:static sm:order-none sm:gap-3 sm:border-0 sm:bg-transparent sm:p-0 sm:shadow-none sm:backdrop-blur-none"
          data-testid="actions"
        >
          {running ? (
            <button type="button" onClick={() => void engineRef.current?.cancel()} className="min-h-12 flex-1 whitespace-nowrap rounded-full bg-ink px-5 py-3 font-medium text-paper transition hover:brightness-125 sm:flex-none sm:px-6">
              Cancelar
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void convertAll()}
              disabled={!canRun}
              aria-label={actionLabel}
              className="min-h-12 flex-1 whitespace-nowrap rounded-full bg-lover px-5 py-3 font-medium text-white transition hover:brightness-110 disabled:opacity-50 sm:flex-none sm:px-6"
            >
              {/* Short text on mobile so it does not wrap next to the ZIP button */}
              <span aria-hidden className="sm:hidden">{again ? verb : `Convertir ${batch.length}${common ? ` → ${common === "join-pdf" ? "PDF" : targetShort(common)}` : ""}`}</span>
              <span aria-hidden className="hidden sm:inline">{actionLabel}</span>
            </button>
          )}
          {canZip && (
            <button type="button" onClick={() => void downloadZip()} className="min-h-12 rounded-full border border-ink px-4 py-3 font-medium hover:bg-ink hover:text-paper sm:px-6">
              <span className="sm:hidden">ZIP</span>
              <span className="hidden sm:inline">Descargar todo (ZIP)</span>
            </button>
          )}
          <button type="button" onClick={clearAll} disabled={running} className="min-h-11 min-w-11 px-3 text-sm text-muted underline-offset-4 hover:underline disabled:opacity-40 sm:ml-auto">
            <span className="sm:hidden">Vaciar</span>
            <span className="hidden sm:inline">Vaciar lista</span>
          </button>
        </div>
      )}

      {joined && (
        <div className="flex flex-wrap items-center gap-3 rounded-3xl bg-ink p-4 text-paper" data-testid="joined-result">
          <p className="min-w-0 flex-1 truncate font-medium">{joined.name} · {formatBytes(joined.size)}</p>
          <a href={joined.url} download={joined.name} className="inline-flex min-h-11 items-center rounded-full bg-lover px-5 text-sm font-medium text-white">
            Descargar
          </a>
        </div>
      )}

      {items.length > 0 && (
        <ul className="divide-y divide-line rounded-3xl border border-line bg-white/50" aria-label="Archivos">
          {items.map((it) => {
            const i = joinable.indexOf(it);
            const up = joinable[i - 1], down = joinable[i + 1];
            return (
              <FileRow
                key={it.id}
                item={it}
                busy={running}
                move={i >= 0 && !alone ? { up: up && (() => swap(it, up)), down: down && (() => swap(it, down)) } : undefined}
                onTarget={(t) => changeTarget(it, t)}
                onRemove={() => remove(it)}
              />
            );
          })}
        </ul>
      )}

      <div className="flex flex-col gap-1 text-xs leading-snug text-muted">
        {alone && <p className="font-medium text-ink">Para crear un solo PDF, agrega al menos otro PDF o imagen con esa misma opción.</p>}
        {notes.map((n) => <p key={n}>{n}</p>)}
        {known.length > 0 && <p>Los metadatos de fotos, videos y audios (ubicación GPS, cámara, autor) no se copian al archivo convertido.</p>}
      </div>
      <p aria-live="polite" className="sr-only">{announce}</p>
    </section>
  );
}
