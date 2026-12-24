/** Characters not allowed in file names on Windows/macOS/Linux, plus control characters. */
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[\\/:*?"<>|\u0000-\u001f]/g;
const MAX_BASE = 120;

/** Name without the extension, sanitized. "../../vacaciones 2026.HEIC" → "vacaciones 2026". */
export function baseName(original: string): string {
  const last = original.split(/[\\/]/).pop() ?? "";
  const dot = last.lastIndexOf(".");
  const stem = dot > 0 ? last.slice(0, dot) : last;
  const clean = stem.replace(FORBIDDEN, "_").replace(/^[.\s]+|[.\s]+$/g, "").slice(0, MAX_BASE);
  return clean || "imagen";
}

/**
 * Output name with the new extension, never repeated within the same batch:
 * foto.png, foto (2).png, foto (3).png… Comparison is case-insensitive, as on Windows and macOS.
 */
export function uniqueOutputName(original: string, ext: string, taken: Set<string>): string {
  const base = baseName(original);
  let candidate = `${base}.${ext}`;
  for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = `${base} (${n}).${ext}`;
  taken.add(candidate.toLowerCase());
  return candidate;
}

/** Name for a converted file. If the extension does not change, it says so instead of looking like the original. */
export function convertedName(original: string, ext: string, taken: Set<string>): string {
  const same = original.toLowerCase().endsWith(`.${ext}`);
  return uniqueOutputName(same ? `${baseName(original)} (convertido).${ext}` : original, ext, taken);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value.toLocaleString("es-CL", { maximumFractionDigits: value < 10 ? 1 : 0 })} ${units[i]}`;
}

/** Size scaled so the long side does not exceed maxSide. Never upscales. */
export function fitWithin(width: number, height: number, maxSide: number | null): { width: number; height: number } {
  if (!maxSide || (width <= maxSide && height <= maxSide)) return { width, height };
  const scale = maxSide / Math.max(width, height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
