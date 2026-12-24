"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

export interface PickerGroup {
  label: string;
  options: { value: string; label: string; /** Longer name, on hover. */ hint?: string }[];
}

/**
 * Format selector with its own panel. The native menu of macOS is a single column: with 30+ formats it covered
 * the page and ran off the window. Here every format is a small button, grouped by type, all in view at once.
 * The panel hangs from the nearest positioned ancestor, so "De" and "A" share the full width of the converter.
 */
export function FormatPicker({ label, text, value, groups, onChange, disabled, testId }: {
  label: string;
  /** What is shown: the label of the chosen option. */
  text: string;
  value: string;
  groups: PickerGroup[];
  onChange: (value: string) => void;
  disabled: boolean;
  testId: string;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const options = () => Array.from(panelRef.current?.querySelectorAll<HTMLElement>("[role=option]") ?? []) as HTMLElement[];

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    panel?.scrollIntoView({ block: "nearest" });
    const chosen = panel?.querySelector<HTMLElement>("[aria-selected=true]") ?? panel?.querySelector<HTMLElement>("[role=option]");
    chosen?.focus({ preventScroll: true });

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!panel?.contains(target) && !triggerRef.current?.contains(target)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function close() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  function onKeyDown(e: KeyboardEvent) {
    const list = options();
    const i = list.indexOf(document.activeElement as HTMLElement);
    let next: HTMLElement | undefined;
    if (e.key === "Escape") return close();
    if (e.key === "Tab") return setOpen(false);
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = list[(i + 1) % list.length];
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = list[(i - 1 + list.length) % list.length];
    else if (e.key === "Home") next = list[0];
    else if (e.key === "End") next = list.at(-1);
    else if (/^[a-z0-9]$/i.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
      // Typing a letter jumps to the next format that starts with it, like a native menu
      next = [...list.slice(i + 1), ...list.slice(0, i + 1)].find((o) => o.textContent?.toLowerCase().startsWith(e.key.toLowerCase()));
    } else return;
    e.preventDefault();
    next?.focus();
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <span id={`${id}-label`} className="font-mono text-[10px] uppercase tracking-widest text-muted sm:text-xs">{label}</span>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        aria-labelledby={`${id}-label ${id}-text`}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          e.preventDefault();
          setOpen(true);
        }}
        data-testid={testId}
        data-value={value}
        className={`flex min-h-12 w-full min-w-0 cursor-pointer items-center gap-3 rounded-2xl border bg-paper px-4 text-left transition-colors hover:border-ink/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lover disabled:cursor-default disabled:opacity-60 ${
          open ? "border-ink" : "border-line"
        }`}
      >
        <span id={`${id}-text`} className="min-w-0 flex-1 truncate font-display text-2xl">{text}</span>
        <svg aria-hidden viewBox="0 0 12 8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`w-3 shrink-0 text-lover transition-transform ${open ? "rotate-180" : ""}`}>
          <path d="m1 1.5 5 5 5-5" />
        </svg>
      </button>

      {open && (
        <div
          ref={panelRef}
          id={`${id}-panel`}
          role="listbox"
          aria-labelledby={`${id}-label`}
          onKeyDown={onKeyDown}
          data-testid={`${testId}-panel`}
          className="absolute inset-x-0 top-full z-30 mt-2 flex max-h-[min(28rem,80dvh)] scroll-my-3 flex-col gap-2.5 overflow-y-auto overscroll-contain rounded-2xl border border-ink bg-paper p-3 shadow-xl shadow-ink/15 sm:p-4"
        >
          {groups.map((g) => (
            <div key={g.label} role="group" aria-label={g.label || undefined} className="grid gap-1.5 sm:grid-cols-[7rem_1fr] sm:items-baseline sm:gap-3">
              {g.label && <span aria-hidden className="font-mono text-[10px] uppercase tracking-widest text-muted">{g.label}</span>}
              <div className={`flex flex-wrap gap-1.5 ${g.label ? "" : "sm:col-span-2"}`}>
                {g.options.map((o) => (
                  <button
                    key={o.value}
                    type="button"
                    role="option"
                    aria-selected={o.value === value}
                    tabIndex={-1}
                    data-value={o.value}
                    title={o.hint}
                    onClick={() => {
                      onChange(o.value);
                      close();
                    }}
                    className="min-h-7 cursor-pointer rounded-full border border-line bg-white/60 px-2.5 text-xs font-medium hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-lover aria-selected:border-ink aria-selected:bg-ink aria-selected:text-paper pointer-coarse:min-h-11 pointer-coarse:px-4 pointer-coarse:text-sm"
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
