import type { ReactNode } from "react";

/**
 * Large selector whose menu keeps a normal size. macOS draws the native menu with the font size of the
 * <select>, so a big one opens a giant list. Here the big text is only decoration, and the real <select>
 * (16 px, transparent) sits on top: same keyboard, screen reader and native picker on phones.
 */
export function BigSelect({ id, label, text, value, onChange, disabled, testId, children }: {
  id: string;
  label: string;
  /** What is shown: the label of the chosen option. */
  text: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  testId: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <label htmlFor={id} className="font-mono text-[10px] uppercase tracking-widest text-muted sm:text-xs">{label}</label>
      <div className="relative rounded-2xl border border-line bg-paper transition-colors hover:border-ink/60 has-[:focus-visible]:border-lover has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-lover/40 has-[:disabled]:opacity-60">
        <div aria-hidden className="flex min-h-12 items-center gap-3 px-4 sm:min-h-14">
          <span className="min-w-0 flex-1 truncate font-display text-2xl">{text}</span>
          <svg viewBox="0 0 12 8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3 shrink-0 text-lover">
            <path d="m1 1.5 5 5 5-5" />
          </svg>
        </div>
        <select
          id={id}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          className="absolute inset-0 size-full cursor-pointer appearance-none text-base opacity-0 disabled:cursor-default"
          data-testid={testId}
        >
          {children}
        </select>
      </div>
    </div>
  );
}
