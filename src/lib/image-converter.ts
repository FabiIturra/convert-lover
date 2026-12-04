import type { ConvertOptions, ConvertRequest, ConvertResponse } from "./convert-protocol";
import { detectFormat, HEADER_BYTES, IMAGE_FORMATS, type DetectedFormat } from "./detect-format";
import { readDimensions } from "./image-dimensions";
import { DIMENSIONS_PROBE_BYTES, MAX_FILE_BYTES, MAX_PIXELS } from "./formats";
import { formatBytes } from "./files";

export interface ConvertResult {
  blob: Blob;
  width: number;
  height: number;
}

interface Job {
  request: ConvertRequest;
  resolve: (r: ConvertResult) => void;
  reject: (e: Error) => void;
}

/**
 * Pool of Web Workers with a queue. Each worker handles one image at a time;
 * the pool size depends on the device's cores (max 4, to keep memory in check).
 */
export class ImageConverter {
  private readonly size: number;
  private readonly idle: Worker[] = [];
  private readonly busy = new Map<Worker, Job>();
  private readonly queue: Job[] = [];
  private created = 0;

  constructor(size?: number) {
    const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 2 : 2;
    this.size = size ?? Math.min(4, Math.max(1, cores - 1));
  }

  convert(source: Blob | ImageBitmap, options: ConvertOptions): Promise<ConvertResult> {
    return new Promise((resolve, reject) => {
      this.queue.push({ request: { id: crypto.randomUUID(), source, options }, resolve, reject });
      this.pump();
    });
  }

  dispose() {
    for (const w of [...this.idle, ...this.busy.keys()]) w.terminate();
    for (const job of [...this.busy.values(), ...this.queue]) job.reject(new Error("Conversión cancelada."));
    this.idle.length = 0;
    this.busy.clear();
    this.queue.length = 0;
    this.created = 0;
  }

  private spawn(): Worker {
    const worker = new Worker(new URL("../workers/image.worker.ts", import.meta.url), { type: "module" });
    worker.addEventListener("message", (e: MessageEvent<ConvertResponse>) => this.finish(worker, e.data));
    worker.addEventListener("error", (e) => {
      e.preventDefault();
      this.crash(worker, "El proceso de conversión falló inesperadamente.");
    });
    this.created++;
    return worker;
  }

  private pump() {
    while (this.queue.length > 0) {
      const worker = this.idle.pop() ?? (this.created < this.size ? this.spawn() : null);
      if (!worker) return;
      const job = this.queue.shift();
      if (!job) {
        this.idle.push(worker);
        return;
      }
      this.busy.set(worker, job);
      const transfer = job.request.source instanceof ImageBitmap ? [job.request.source] : [];
      worker.postMessage(job.request, transfer);
    }
  }

  private finish(worker: Worker, res: ConvertResponse) {
    const job = this.busy.get(worker);
    this.busy.delete(worker);
    this.idle.push(worker);
    if (job) {
      if (res.ok) job.resolve({ blob: res.blob, width: res.width, height: res.height });
      else job.reject(new Error(res.error));
    }
    this.pump();
  }

  /** A worker that crashed (e.g. out of memory) is replaced with a fresh one. */
  private crash(worker: Worker, message: string) {
    const job = this.busy.get(worker);
    this.busy.delete(worker);
    worker.terminate();
    this.created--;
    job?.reject(new Error(message));
    this.pump();
  }
}

export interface InspectedFile {
  format: DetectedFormat;
  width: number | null;
  height: number | null;
}

/** Validates a file BEFORE decoding it: size, real format (magic bytes) and dimensions. */
export async function inspectFile(file: File): Promise<InspectedFile> {
  if (file.size === 0) throw new Error("El archivo está vacío.");
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(`Pesa ${formatBytes(file.size)}; el máximo es ${formatBytes(MAX_FILE_BYTES)}.`);
  }
  const probe = new Uint8Array(await file.slice(0, DIMENSIONS_PROBE_BYTES).arrayBuffer());
  const format = detectFormat(probe.subarray(0, HEADER_BYTES));
  if (!IMAGE_FORMATS.has(format)) {
    throw new Error(
      format === "unknown"
        ? "No es una imagen compatible (no se reconoce el contenido del archivo)."
        : `No es una imagen: el contenido es ${format.toUpperCase()}.`,
    );
  }
  const dims = readDimensions(probe, format);
  if (dims && dims.width * dims.height > MAX_PIXELS) {
    const mp = Math.round((dims.width * dims.height) / 1e6);
    throw new Error(`La imagen tiene ${mp} MP; el máximo es ${MAX_PIXELS / 1e6} MP.`);
  }
  return { format, width: dims?.width ?? null, height: dims?.height ?? null };
}

const SVG_MIN_LONG_SIDE = 1024;
const SVG_DEFAULT_SIZE = 1024;

/**
 * SVG goes through an <img>: in that mode the browser runs NO scripts and loads
 * NO external resources, so a malicious SVG cannot execute code.
 * Small SVGs (icons) are rasterized at ≥1024 px so they don't come out blurry.
 */
export async function rasterizeSvg(file: File): Promise<ImageBitmap> {
  const url = URL.createObjectURL(new Blob([await file.arrayBuffer()], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    let w = img.naturalWidth || SVG_DEFAULT_SIZE;
    let h = img.naturalHeight || SVG_DEFAULT_SIZE;
    const long = Math.max(w, h);
    if (long < SVG_MIN_LONG_SIDE) {
      const scale = SVG_MIN_LONG_SIDE / long;
      w = Math.round(w * scale);
      h = Math.round(h * scale);
    }
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No se pudo crear el lienzo de dibujo.");
    ctx.drawImage(img, 0, 0, w, h);
    return await createImageBitmap(canvas);
  } catch (e) {
    throw new Error(e instanceof Error && e.message.startsWith("No se") ? e.message : "El SVG no es válido o no se pudo dibujar.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * HEIC/HEIF (iPhone photos) → ImageBitmap with libheif (WASM), via heic-to.
 * - "csp" build: compiled without eval, so it respects our CSP (no 'unsafe-eval').
 * - Decodes inside its own embedded worker: the UI does not freeze.
 * - libheif applies the HEIC rotation/crop (irot/clap), so the image comes out upright.
 * - Lazy load: the ~1–2 MB of libheif only download if someone converts a HEIC.
 */
type HeicToModule = typeof import("heic-to/csp");
const HEIC_TO_URL = "/vendor/heic-to.js";

export async function decodeHeic(file: File): Promise<ImageBitmap> {
  // Loaded from /public/vendor (copied before the build) and NOT bundled:
  // libheif is a very large file and minifying it again stalls the build.
  const url = HEIC_TO_URL;
  const { heicTo } = ({ heicTo: async () => { throw new Error("debug " + url); } } as unknown) as HeicToModule;
  try {
    return await heicTo({ blob: file, type: "bitmap" });
  } catch (e) {
    const detail = typeof e === "string" ? e : e instanceof Error ? e.message : "";
    throw new Error(`No se pudo leer el HEIC${detail ? ` (${detail})` : ""}. Puede estar dañado o usar una variante no compatible.`);
  }
}
