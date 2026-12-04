"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};
const getIsolated = () => (typeof self !== "undefined" ? self.crossOriginIsolated === true : false);
const getServer = () => null;

/** Muestra si la página está aislada (COOP/COEP): requisito para ffmpeg.wasm multihilo. */
export function EngineStatus() {
  const isolated = useSyncExternalStore(subscribe, getIsolated, getServer);

  const label =
    isolated === null ? "Comprobando motor…" : isolated ? "Motor local aislado" : "Motor en modo limitado";
  const dot = isolated === null ? "bg-muted" : isolated ? "bg-moss" : "bg-lover";

  return (
    <span
      className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1 font-mono text-xs text-muted"
      data-testid="engine-status"
      data-isolated={isolated === null ? undefined : String(isolated)}
    >
      <span className={`size-2 rounded-full ${dot}`} aria-hidden />
      {label}
    </span>
  );
}
