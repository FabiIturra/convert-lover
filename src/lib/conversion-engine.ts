/**
 * Runs a mixed list of conversions, whatever they are, picking the right engine for each file.
 * Everything happens in this browser. No React here: it reports through callbacks.
 */
import { DocClient } from "./doc-client";
import type { PageSize, PdfDpi } from "./doc-formats";
import type { OutFile, PdfImage } from "./doc-protocol";
import { baseName, convertedName, uniqueOutputName } from "./files";
import { OUTPUT_FORMATS, type OutputFormat } from "./formats";
import { decodeHeic, ImageConverter, rasterizeSvg } from "./image-converter";
import type { Inspected } from "./inspect-file";
import { CanceledError, MediaClient, type Engine as MediaEngine } from "./media-client";
import { MEDIA_OUTPUTS, type MediaOutput, type MediaQuality, type Resolution } from "./media-formats";
import { engineOf, type ImageSource, type Target } from "./targets";
import { createZipParts } from "./zip";

export interface Settings {
  imageQuality: number;
  maxSide: number | null;
  dpi: PdfDpi;
  pageSize: PageSize;
  mediaQuality: MediaQuality;
  resolution: Resolution;
}

export const DEFAULT_SETTINGS: Settings = {
  imageQuality: 0.85, maxSide: null, dpi: 150, pageSize: "a4", mediaQuality: "media", resolution: "original",
};

export interface Job {
  id: string;
  file: File;
  info: Inspected;
  target: Target;
}

export interface JobResult {
  name: string;
  blob: Blob;
  /** "1920×1080", "3 archivos en un ZIP", "HDR ajustado a color normal"… */
  detail?: string;
  /** The result can be shown as a thumbnail. */
  isImage: boolean;
  mediaEngine?: MediaEngine;
}

export interface EngineCallbacks {
  onStart(id: string): void;
  onProgress(id: string, phase: string, value?: number): void;
  onDone(id: string, result: JobResult | null): void;
  onError(id: string, message: string): void;
  onCanceled(id: string): void;
}

export interface BatchResult {
  ok: number;
  canceled: boolean;
  /** The single PDF made from every "join-pdf" file. */
  joined?: { name: string; blob: Blob };
}

const WHITE = "#ffffff";
/** Formats that may be transparent go into the PDF as PNG; the rest as JPG, which is lighter. */
const MAY_BE_TRANSPARENT: ReadonlySet<ImageSource> = new Set(["png", "gif", "webp", "avif", "svg", "ico"]);

export class ConversionEngine {
  private images: ImageConverter | null = null;
  private docs: DocClient | null = null;
  private media: MediaClient | null = null;
  private canceled = false;

  private getDocs = () => (this.docs ??= new DocClient());
  private getImages = () => (this.images ??= new ImageConverter());
  private getMedia = () => (this.media ??= new MediaClient());

  /** Reads a video/audio file's tracks (used while identifying files). */
  probe = (file: File) => this.getMedia().probe(file);

  async run(jobs: Job[], settings: Settings, cb: EngineCallbacks): Promise<BatchResult> {
    this.canceled = false;
    const taken = new Set<string>();
    let ok = 0;

    const attempt = async (job: Job, work: () => Promise<JobResult>) => {
      if (this.canceled) return cb.onCanceled(job.id);
      cb.onStart(job.id);
      try {
        const result = await work();
        if (this.canceled) return cb.onCanceled(job.id);
        ok++;
        cb.onDone(job.id, result);
      } catch (e) {
        if (this.canceled || e instanceof CanceledError) cb.onCanceled(job.id);
        else cb.onError(job.id, e instanceof Error ? e.message : "Error al convertir.");
      }
    };
    const by = (engine: ReturnType<typeof engineOf>) => jobs.filter((j) => engineOf(j.target) === engine);

    // Images go in parallel (worker pool); documents one at a time. Both are light enough to overlap
    await Promise.all([
      Promise.all(by("image").map((job) => {
        const name = convertedName(job.file.name, OUTPUT_FORMATS[job.target as OutputFormat].ext, taken);
        return attempt(job, () => this.convertImage(job, name, settings));
      })),
      (async () => {
        for (const job of by("document")) await attempt(job, () => this.convertDocument(job, settings, taken, cb));
        for (const job of by("to-pdf")) {
          await attempt(job, async () => {
            const name = uniqueOutputName(job.file.name, "pdf", taken);
            const [out] = await this.getDocs().run({ op: "images-pdf", images: [await this.imageForPdf(job)], pageSize: settings.pageSize, outName: name });
            return { name, blob: out!.blob, isImage: false };
          });
        }
      })(),
    ]);

    // Video last and alone: it uses all the memory and CPU it can get
    for (const job of by("media")) await attempt(job, () => this.convertMedia(job, settings, taken, cb));

    let joined: BatchResult["joined"];
    const toJoin = by("join-pdf");
    if (toJoin.length > 1) {
      joined = await this.join(toJoin, settings, taken, cb);
      if (joined) ok += toJoin.length;
    }
    return { ok, canceled: this.canceled, joined };
  }

  private async bitmapSource(job: Job): Promise<Blob | ImageBitmap> {
    const { format } = job.info.source;
    return format === "svg" ? rasterizeSvg(job.file) : format === "heic" ? decodeHeic(job.file) : job.file;
  }

  private async convertImage(job: Job, name: string, s: Settings): Promise<JobResult> {
    const source = await this.bitmapSource(job);
    if (this.canceled) throw new CanceledError();
    const format = job.target as OutputFormat;
    const r = await this.getImages().convert(source, { format, quality: s.imageQuality, maxSide: s.maxSide, background: WHITE });
    return { name, blob: r.blob, detail: `${r.width}×${r.height}`, isImage: true };
  }

  private async convertDocument(job: Job, s: Settings, taken: Set<string>, cb: EngineCallbacks): Promise<JobResult> {
    const { file, target } = job;
    const name = baseName(file.name);
    const { format } = job.info.source;
    let files: OutFile[];
    switch (target) {
      case "pdf-png": case "pdf-jpg": {
        const { pdfToImages } = await import("./pdf-tools");
        files = await pdfToImages(file, name, target === "pdf-png" ? "png" : "jpg", s.dpi, (done, total) => {
          if (this.canceled) throw new CanceledError();
          cb.onProgress(job.id, `Página ${done} de ${total}…`, done / total);
        });
        break;
      }
      case "pdf-txt": files = await (await import("./pdf-tools")).pdfToText(file, name); break;
      case "docx-html": case "docx-txt": files = await this.getDocs().run({ op: "docx", file, output: target, baseName: name }); break;
      case "md-html": files = await this.getDocs().run({ op: "md", file, baseName: name }); break;
      case "sheet-csv": case "sheet-json": case "sheet-xlsx":
        files = await this.getDocs().run({ op: "sheet", file, source: format as "xlsx" | "xls" | "ods" | "csv", output: target, baseName: name });
        break;
      default: throw new Error("Conversión no disponible para este documento.");
    }
    if (files.length === 1) {
      const [f] = files;
      return { name: uniqueOutputName(f!.name, f!.name.split(".").pop()!, taken), blob: f!.blob, isImage: target === "pdf-png" || target === "pdf-jpg" };
    }
    // PDF pages, Excel sheets: several files travel together
    return { name: uniqueOutputName(file.name, "zip", taken), blob: await zip(files), detail: `${files.length} archivos en un ZIP`, isImage: false };
  }

  private async convertMedia(job: Job, s: Settings, taken: Set<string>, cb: EngineCallbacks): Promise<JobResult> {
    const { media } = job.info;
    if (!media) throw new Error("No se pudo leer el archivo.");
    const target = job.target as MediaOutput;
    const name = convertedName(job.file.name, MEDIA_OUTPUTS[target].ext, taken);
    let phase = "Convirtiendo…";
    const r = await this.getMedia().convert(job.file, media.info, target, { resolution: s.resolution, quality: s.mediaQuality }, media, {
      onProgress: (p) => cb.onProgress(job.id, phase, p),
      onFallback: (_reason, willDownload) => {
        phase = "Convirtiendo con el motor de compatibilidad…";
        cb.onProgress(
          job.id,
          willDownload ? "Tu navegador no puede con este archivo: descargando el motor de compatibilidad (~31 MB, una sola vez)…" : phase,
          0,
        );
      },
    });
    const detail = [r.toneMapped ? "HDR ajustado a color normal" : null, r.engine === "compatibilidad" ? "motor de compatibilidad" : null];
    return { name, blob: r.blob, detail: detail.filter(Boolean).join(" · ") || undefined, isImage: false, mediaEngine: r.engine };
  }

  private async imageForPdf(job: Job): Promise<PdfImage> {
    const png = MAY_BE_TRANSPARENT.has(job.info.source.format as ImageSource);
    const source = await this.bitmapSource(job);
    if (this.canceled) throw new CanceledError();
    const r = await this.getImages().convert(source, { format: png ? "png" : "jpeg", quality: 0.92, maxSide: 3000, background: WHITE });
    return { bytes: await r.blob.arrayBuffer(), type: png ? "png" : "jpg", width: r.width, height: r.height };
  }

  /** PDFs and images, in list order, into one PDF. If one file fails there is no half-made result. */
  private async join(jobs: Job[], s: Settings, taken: Set<string>, cb: EngineCallbacks): Promise<BatchResult["joined"]> {
    let current = jobs[0]!;
    try {
      const parts: Blob[] = [];
      for (const job of jobs) {
        current = job;
        if (this.canceled) throw new CanceledError();
        cb.onStart(job.id);
        if (job.info.source.family !== "image") parts.push(job.file);
        else {
          const [page] = await this.getDocs().run({ op: "images-pdf", images: [await this.imageForPdf(job)], pageSize: s.pageSize, outName: "pagina.pdf" });
          parts.push(page!.blob);
        }
      }
      const [out] = await this.getDocs().run({ op: "merge-pdf", files: parts, names: jobs.map((j) => j.file.name), outName: "unidos.pdf" });
      if (this.canceled) throw new CanceledError();
      jobs.forEach((j) => cb.onDone(j.id, null));
      return { name: uniqueOutputName("unidos.pdf", "pdf", taken), blob: out!.blob };
    } catch (e) {
      const canceled = this.canceled || e instanceof CanceledError;
      const message = e instanceof Error ? e.message : "No se pudo unir.";
      // The merge step names the broken file in its message; show it on that row
      const guilty = jobs.find((j) => message.includes(`“${j.file.name}”`)) ?? current;
      for (const j of jobs) {
        if (!canceled && j === guilty) cb.onError(j.id, message);
        else cb.onCanceled(j.id);
      }
      return undefined;
    }
  }

  async cancel() {
    this.canceled = true;
    this.images?.dispose();
    this.docs?.dispose();
    await this.media?.cancel();
  }

  dispose() {
    this.canceled = true;
    this.images?.dispose();
    this.docs?.dispose();
    this.media?.dispose();
    this.images = this.docs = this.media = null;
  }
}

export async function zip(files: OutFile[]): Promise<Blob> {
  const entries = await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.blob.arrayBuffer()) })));
  return new Blob(createZipParts(entries), { type: "application/zip" });
}
