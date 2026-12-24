/**
 * Single source of truth for "what can become what", across images, documents, video and audio.
 * The UI never lists a format on its own: it always asks here, so an invalid conversion cannot be chosen.
 * Pure logic (no browser APIs) so it can be unit-tested.
 */
import { DOC_OUTPUTS, OUTPUTS_BY_KIND, type DocKind, type DocOutput } from "./doc-formats";
import { OUTPUT_FORMATS, type OutputFormat } from "./formats";
import { MEDIA_OUTPUTS, AUDIO_OUTPUTS, VIDEO_OUTPUTS, type MediaContainer, type MediaKind, type MediaOutput } from "./media-formats";
import type { DetectedFormat } from "./detect-format";

export type ImageSource = Extract<DetectedFormat, "png" | "jpeg" | "gif" | "webp" | "bmp" | "tiff" | "ico" | "avif" | "heic" | "svg">;
export type DocSource = Exclude<DocKind, "image">;
export type Family = "image" | "document" | "video" | "audio";

/** What a file is. The same container (e.g. WebM, OGG) can be video or audio: hence the family. */
export type Source =
  | { family: "image"; format: ImageSource }
  | { family: "document"; format: DocSource }
  | { family: MediaKind; format: MediaContainer };

/** "to-pdf": one PDF per image. "join-pdf": every file with this target ends up in ONE PDF, in list order. */
export type Target = OutputFormat | DocOutput | MediaOutput | "to-pdf" | "join-pdf";
export type Engine = "image" | "document" | "media" | "to-pdf" | "join-pdf";

export interface TargetGroup {
  label: string;
  targets: Target[];
}

const IMAGE_SOURCES: Record<ImageSource, { label: string; first: OutputFormat }> = {
  heic: { label: "HEIC (iPhone)", first: "jpeg" },
  jpeg: { label: "JPG", first: "webp" },
  png: { label: "PNG", first: "webp" },
  webp: { label: "WebP", first: "jpeg" },
  avif: { label: "AVIF", first: "jpeg" },
  svg: { label: "SVG", first: "png" },
  gif: { label: "GIF", first: "webp" },
  bmp: { label: "BMP", first: "png" },
  ico: { label: "ICO", first: "png" },
  tiff: { label: "TIFF", first: "png" },
};

const DOC_SOURCES: Record<DocSource, string> = {
  pdf: "PDF",
  docx: "Word (DOCX)",
  xlsx: "Excel (XLSX)",
  xls: "Excel antiguo (XLS)",
  ods: "OpenDocument (ODS)",
  csv: "CSV",
  md: "Markdown (MD)",
};

const VIDEO_SOURCES: Partial<Record<MediaContainer, string>> = {
  mp4: "MP4", mov: "MOV (iPhone)", webm: "WebM", mkv: "MKV", avi: "AVI", asf: "WMV", flv: "FLV", "3gp": "3GP", ts: "MPEG-TS",
};
const AUDIO_SOURCES: Partial<Record<MediaContainer, string>> = {
  mp3: "MP3", wav: "WAV", m4a: "M4A", ogg: "OGG", flac: "FLAC", aac: "AAC", asf: "WMA",
  mp4: "MP4 (solo audio)", webm: "WebM (solo audio)", mkv: "MKV (solo audio)", ts: "MPEG-TS (solo audio)",
};

export const FAMILY_LABEL: Record<Family, string> = {
  image: "Imágenes", document: "Documentos", video: "Video", audio: "Audio",
};

const keys = <K extends string>(o: Partial<Record<K, unknown>>) => Object.keys(o) as K[];

/** Every source the "De" selector offers, grouped. Rare "audio only" containers are detected, not listed. */
export const SOURCE_GROUPS: { family: Family; sources: Source[] }[] = [
  // TIFF is left out: only Safari decodes it. If one arrives it is still tried.
  { family: "image", sources: keys(IMAGE_SOURCES).filter((f) => f !== "tiff").map((format) => ({ family: "image", format })) },
  { family: "document", sources: keys(DOC_SOURCES).map((format) => ({ family: "document", format })) },
  { family: "video", sources: keys(VIDEO_SOURCES).map((format) => ({ family: "video", format })) },
  { family: "audio", sources: (["mp3", "wav", "m4a", "ogg", "flac", "aac", "asf"] as const).map((format) => ({ family: "audio", format })) },
];

export const sourceId = (s: Source): string => `${s.family}:${s.format}`;

export function sourceFromId(id: string): Source | null {
  return SOURCE_GROUPS.flatMap((g) => g.sources).find((s) => sourceId(s) === id) ?? null;
}

export function sourceLabel(s: Source): string {
  if (s.family === "image") return IMAGE_SOURCES[s.format].label;
  if (s.family === "document") return DOC_SOURCES[s.format];
  return (s.family === "video" ? VIDEO_SOURCES : AUDIO_SOURCES)[s.format] ?? s.format.toUpperCase();
}

/** Same thing without the clarification in brackets, for the small badge of each file. */
export const sourceShort = (s: Source): string =>
  s.family === "document" && s.format !== "pdf" ? s.format.toUpperCase() : sourceLabel(s).replace(/\s*\(.*\)$/, "");

const SAME_FORMAT = "Mismo formato, más liviano";

/**
 * The input's own format, when converting to it is still useful (compress, shrink).
 * Lossless audio, GIF and BMP are left out: the result would be the same file or a worse one.
 */
function sameFormat(s: Source): Target | null {
  if (s.family === "image") return s.format === "jpeg" || s.format === "png" || s.format === "webp" || s.format === "avif" ? s.format : null;
  if (s.family === "video") return VIDEO_OUTPUTS.find((o) => o === s.format) ?? null;
  if (s.family === "audio") return s.format === "mp3" || s.format === "m4a" || s.format === "ogg" ? s.format : null;
  return null;
}

/** Outputs that would only rewrite the same thing. */
function isPointless(s: Source, t: Target): boolean {
  if (s.family === "image") {
    if (s.format === "svg") return t === "svg-trace" || t === "svg-embed";
    return t === s.format;
  }
  return t === s.format;
}

/** The ONLY valid targets for a source, grouped. The first target of the first group is the default. */
export function targetGroups(s: Source): TargetGroup[] {
  const useful = (list: readonly Target[]) => list.filter((t) => !isPointless(s, t));
  const same = sameFormat(s);
  const groups: TargetGroup[] = [];

  if (s.family === "image") {
    const { first } = IMAGE_SOURCES[s.format];
    const common: OutputFormat[] = ["jpeg", "png", "webp", "avif"];
    groups.push(
      { label: "Imagen", targets: useful([first, ...common.filter((f) => f !== first), "gif", "bmp"]) },
      { label: "Vectorial", targets: useful(["svg-trace", "svg-embed"]) },
      { label: "Documento", targets: ["to-pdf", "join-pdf"] },
    );
  } else if (s.family === "document") {
    groups.push({ label: s.format === "pdf" ? "Páginas y texto" : "Documento", targets: OUTPUTS_BY_KIND[s.format] });
    if (s.format === "pdf") groups.push({ label: "Unir", targets: ["join-pdf"] });
  } else if (s.family === "video") {
    groups.push(
      { label: "Video", targets: useful(VIDEO_OUTPUTS) },
      { label: "Solo el audio", targets: AUDIO_OUTPUTS },
    );
  } else {
    groups.push({ label: "Audio", targets: useful(AUDIO_OUTPUTS) });
  }
  if (same) groups.push({ label: SAME_FORMAT, targets: [same] });
  return groups.filter((g) => g.targets.length > 0);
}

export const targetsFor = (s: Source): Target[] => targetGroups(s).flatMap((g) => g.targets);
export const isValidTarget = (s: Source, t: Target): boolean => targetsFor(s).includes(t);
export const defaultTarget = (s: Source): Target => targetsFor(s)[0]!;

/** Targets that mean the same to the user but depend on the source: "PNG" from a photo or from a PDF. */
const EQUIVALENT: Partial<Record<Target, Target>> = {
  "pdf-png": "png", "pdf-jpg": "jpeg", "docx-txt": "pdf-txt", "md-html": "docx-html",
};
const meaning = (t: Target): Target => EQUIVALENT[t] ?? t;

/** The target of `s` that matches what the user asked for, or null if that file cannot become that. */
export function matchTarget(s: Source, wanted: Target): Target | null {
  const valid = targetsFor(s);
  return valid.includes(wanted) ? wanted : valid.find((t) => meaning(t) === meaning(wanted)) ?? null;
}

/** The target all of them share (counting equivalents), or null if they differ. */
export function commonTarget(targets: Target[]): Target | null {
  const [first] = targets;
  return first !== undefined && targets.every((t) => meaning(t) === meaning(first)) ? first : null;
}

/** Union of the valid targets of several sources: what the "A" selector offers for a mixed list. */
export function mergeTargetGroups(sources: Source[]): TargetGroup[] {
  const seen = new Set<Target>();
  const out: TargetGroup[] = [];
  // "Same format" goes last: in a mixed list, JPG belongs with the other images
  const all = sources.flatMap(targetGroups);
  for (const g of [...all.filter((x) => x.label !== SAME_FORMAT), ...all.filter((x) => x.label === SAME_FORMAT)]) {
    const fresh = g.targets.filter((t) => !seen.has(meaning(t)));
    fresh.forEach((t) => seen.add(meaning(t)));
    const existing = out.find((x) => x.label === g.label);
    if (existing) existing.targets.push(...fresh);
    else if (fresh.length > 0) out.push({ label: g.label, targets: fresh });
  }
  return out;
}

export function engineOf(t: Target): Engine {
  if (t === "to-pdf" || t === "join-pdf") return t;
  if (t in OUTPUT_FORMATS) return "image";
  if (t in MEDIA_OUTPUTS) return "media";
  return "document";
}

export function targetLabel(t: Target): string {
  if (t === "to-pdf") return "PDF";
  if (t === "join-pdf") return "Un solo PDF con todos";
  if (t in OUTPUT_FORMATS) return OUTPUT_FORMATS[t as OutputFormat].label;
  if (t in MEDIA_OUTPUTS) return MEDIA_OUTPUTS[t as MediaOutput].label;
  return DOC_OUTPUTS[t as DocOutput].label;
}

/** Label without clarifications, for buttons: "MP4 (H.264 / AAC)" → "MP4". */
export const targetShort = (t: Target): string => (t === "join-pdf" ? "un solo PDF" : targetLabel(t).replace(/\s*\(.*\)$/, ""));

export function targetNote(t: Target): string | undefined {
  if (t === "to-pdf") return "Cada imagen queda en su propio PDF.";
  if (t === "join-pdf") return "Los PDF y las imágenes con esta opción quedan en un solo PDF, en el orden de la lista (cámbialo con las flechas).";
  if (t in OUTPUT_FORMATS) return OUTPUT_FORMATS[t as OutputFormat].note;
  if (t in MEDIA_OUTPUTS) return MEDIA_OUTPUTS[t as MediaOutput].note;
  return DOC_OUTPUTS[t as DocOutput].note;
}
