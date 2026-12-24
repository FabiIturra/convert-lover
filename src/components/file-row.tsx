import type { Inspected } from "@/lib/inspect-file";
import type { Engine as MediaEngine } from "@/lib/media-client";
import { formatBytes } from "@/lib/files";
import { sourceShort, targetGroups, type Target } from "@/lib/targets";
import { TargetOptions } from "./target-select";

export type Status = "checking" | "ready" | "working" | "done" | "error";

export interface Item {
  id: string;
  file: File;
  status: Status;
  /** Missing while checking, or if the file cannot be converted at all. */
  info?: Inspected;
  target?: Target;
  error?: string;
  phase?: string;
  progress?: number;
  result?: { name: string; url: string; size: number; detail?: string; isImage: boolean; mediaEngine?: MediaEngine };
}

const round = "grid size-11 shrink-0 place-items-center rounded-full text-muted hover:bg-paper hover:text-ink disabled:opacity-30";

function statusText(it: Item): string {
  switch (it.status) {
    case "checking": return "Revisando…";
    case "ready": return [formatBytes(it.file.size), it.info?.meta].filter(Boolean).join(" · ");
    case "working": return `${it.phase ?? "Convirtiendo…"}${it.progress ? ` ${Math.round(it.progress * 100)}%` : ""}`;
    case "error": return it.error ?? "Error al convertir.";
    case "done":
      return it.result
        ? ["Listo", `${formatBytes(it.file.size)} → ${formatBytes(it.result.size)}`, it.result.detail].filter(Boolean).join(" · ")
        : "Listo · dentro del PDF unido";
  }
}

export function FileRow({ item: it, busy, move, onTarget, onRemove }: {
  item: Item;
  busy: boolean;
  /** Only for files that will be joined into one PDF, where the order matters. */
  move?: { up?: () => void; down?: () => void };
  onTarget: (t: Target) => void;
  onRemove: () => void;
}) {
  return (
    <li
      className="flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap sm:gap-4 sm:p-4"
      data-testid="file-item"
      data-status={it.status}
      data-engine={it.result?.mediaEngine}
    >
      <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-paper font-mono text-[10px] uppercase text-muted sm:size-14">
        {it.result?.isImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={it.result.url} alt="" className="size-full object-cover" />
        ) : it.info ? sourceShort(it.info.source) : it.status === "checking" ? "…" : "?"}
      </span>

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium sm:text-base">{it.result?.name ?? it.file.name}</p>
        <p className={`text-xs ${it.status === "error" ? "text-lover" : "text-muted"}`}>{statusText(it)}</p>
        {it.status === "working" && it.progress !== undefined && (
          <div
            role="progressbar"
            aria-label={`Progreso de ${it.file.name}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(it.progress * 100)}
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-line"
          >
            <div className="h-full rounded-full bg-lover transition-[width]" style={{ width: `${Math.round(it.progress * 100)}%` }} />
          </div>
        )}
      </div>

      {it.info && (
        <label className="order-last flex w-full items-center gap-2 sm:order-none sm:w-64">
          <span aria-hidden className="font-mono text-sm text-lover">→</span>
          <span className="sr-only">Convertir {it.file.name} a</span>
          <select
            value={it.target}
            disabled={busy}
            onChange={(e) => onTarget(e.target.value as Target)}
            className="min-h-11 w-full min-w-0 rounded-xl border border-line bg-paper px-3 py-2 text-sm font-medium"
            data-testid="file-output"
          >
            <TargetOptions groups={targetGroups(it.info.source)} />
          </select>
        </label>
      )}

      {move && (
        <div className="flex shrink-0">
          <button type="button" aria-label={`Subir ${it.file.name}`} disabled={busy || !move.up} onClick={move.up} className={round}>↑</button>
          <button type="button" aria-label={`Bajar ${it.file.name}`} disabled={busy || !move.down} onClick={move.down} className={round}>↓</button>
        </div>
      )}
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
      <button type="button" onClick={onRemove} disabled={busy} aria-label={`Quitar ${it.file.name}`} className={round}>✕</button>
    </li>
  );
}
