/**
 * Identifies ANY file by its content and says what it is (image, document, video or audio),
 * so the user does not have to choose a category first. Applies each family's limits.
 */
import { detectFormat, HEADER_BYTES, IMAGE_FORMATS } from "./detect-format";
import { inspectDocument } from "./doc-detect";
import { inspectFile } from "./image-converter";
import { detectContainer, inspectMedia, MEDIA_HEADER_BYTES, type MediaInfo } from "./media-detect";
import type { ProbeResult } from "./media-protocol";
import type { ImageSource, Source } from "./targets";

export interface Inspected {
  source: Source;
  /** Short facts for the list: "0:42 · 1920×1080 · HDR". */
  meta?: string;
  media?: { info: MediaInfo; height: number | null; hdr: ProbeResult["hdr"] };
}

const TEXT_DOC = /\.(csv|md|markdown|txt)$/i;

export function formatDuration(s: number | null): string | null {
  if (s === null || !Number.isFinite(s)) return null;
  const t = Math.round(s);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

export async function inspectAny(file: File, probe: (file: File) => Promise<ProbeResult>): Promise<Inspected> {
  if (file.size === 0) throw new Error("El archivo está vacío.");
  const head = new Uint8Array(await file.slice(0, MEDIA_HEADER_BYTES).arrayBuffer());
  const format = detectFormat(head.subarray(0, HEADER_BYTES));

  // Text formats have no signature, and their first letters can look like one ("BM…" in a CSV of BMWs)
  if (!TEXT_DOC.test(file.name)) {
    if (IMAGE_FORMATS.has(format)) {
      const info = await inspectFile(file);
      return {
        source: { family: "image", format: info.format as ImageSource },
        meta: info.width && info.height ? `${info.width}×${info.height}` : undefined,
      };
    }
    if (format !== "pdf" && format !== "zip" && detectContainer(head)) return inspectMediaFile(file, probe);
  }

  const isDocument = format === "pdf" || format === "zip" || TEXT_DOC.test(file.name) || head[0] === 0xd0; // 0xD0CF: old Office
  if (!isDocument) {
    throw new Error("No reconocemos este archivo: su contenido no es una imagen, un documento, un video ni un audio compatible.");
  }
  const { kind } = await inspectDocument(file);
  if (kind === "image") throw new Error("Es una imagen con extensión de texto: cámbiale el nombre y vuelve a agregarla.");
  return { source: { family: "document", format: kind } };
}

async function inspectMediaFile(file: File, probe: (file: File) => Promise<ProbeResult>): Promise<Inspected> {
  let info = await inspectMedia(file);
  let kind = info.kind;
  let height: number | null = null;
  let hdr: ProbeResult["hdr"] = null;
  let meta: string | undefined;
  if (!info.ffmpegOnly) {
    const p = await probe(file);
    if (p.readable) {
      if (!p.hasVideo && !p.hasAudio) throw new Error("El archivo no tiene pistas de video ni de audio.");
      kind = p.hasVideo ? "video" : "audio";
      height = p.height;
      hdr = p.hdr;
      meta = [formatDuration(p.duration), p.width && p.height ? `${p.width}×${p.height}` : null, hdr ? "HDR" : null].filter(Boolean).join(" · ") || undefined;
    } else {
      // Mediabunny cannot read it, but it looked like media: ffmpeg.wasm will take it
      info = { ...info, ffmpegOnly: true };
    }
  }
  return { source: { family: kind ?? "video", format: info.container }, meta, media: { info, height, hdr } };
}
