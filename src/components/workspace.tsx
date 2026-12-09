"use client";

import { useSyncExternalStore, type KeyboardEvent } from "react";
import { Converter } from "./converter";
import { DocConverter } from "./doc-converter";
import { MediaConverter } from "./media-converter";

const TABS = [
  { id: "imagenes", label: "Imágenes" },
  { id: "documentos", label: "Documentos" },
  { id: "medios", label: "Video y audio" },
] as const;
type Tab = (typeof TABS)[number]["id"];

const fromHash = (): Tab => TABS.find((t) => `#${t.id}` === location.hash && t.id !== "imagenes")?.id ?? "imagenes";
const subscribe = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};

/**
 * Tabs Imágenes | Documentos | Video y audio (ARIA tabs pattern, keyboard navigation with arrows).
 * Both panels stay mounted: switching tabs does not lose the file lists.
 * The URL (#documentos, #medios) lets you share a link straight to a tab.
 */
export function Workspace() {
  // The URL is the source of truth (survives reloads and shared links); on the server it is always "imagenes"
  const tab = useSyncExternalStore(subscribe, fromHash, () => "imagenes" as Tab);

  function select(next: Tab) {
    history.replaceState(null, "", next === "imagenes" ? location.pathname : `#${next}`);
    window.dispatchEvent(new HashChangeEvent("hashchange")); // replaceState does not fire it on its own
  }

  function onKey(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const i = TABS.findIndex((t) => t.id === tab);
    const next = TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length]!;
    select(next.id);
    const el = document.getElementById(`tab-${next.id}`);
    el?.focus();
    el?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  return (
    <div className="flex flex-col gap-6">
      {/* On narrow phones the three tabs do not fit: the bar scrolls sideways instead of overflowing the page */}
      <div role="tablist" aria-label="Tipo de archivo" className="flex gap-5 overflow-x-auto border-b border-line [scrollbar-width:none] sm:gap-6 [&::-webkit-scrollbar]:hidden">
        {TABS.map((t) => (
          <button
            key={t.id}
            id={`tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => select(t.id)}
            onKeyDown={onKey}
            className={`min-h-11 shrink-0 whitespace-nowrap border-b-2 px-1 font-display text-2xl transition-colors sm:text-3xl ${
              tab === t.id ? "border-lover text-ink" : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div id="panel-imagenes" role="tabpanel" aria-labelledby="tab-imagenes" hidden={tab !== "imagenes"}>
        <Converter />
      </div>
      <div id="panel-documentos" role="tabpanel" aria-labelledby="tab-documentos" hidden={tab !== "documentos"}>
        <DocConverter />
      </div>
      <div id="panel-medios" role="tabpanel" aria-labelledby="tab-medios" hidden={tab !== "medios"}>
        <MediaConverter />
      </div>
    </div>
  );
}
