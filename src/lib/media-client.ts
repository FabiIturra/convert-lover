import { formatBytes } from "./files";
import { MEDIA_LIMITS, MEDIA_OUTPUTS, type MediaOptions, type MediaOutput } from "./media-formats";
import type { MediaInfo } from "./media-detect";
import type { MediaRequest, MediaResponse, ProbeResult } from "./media-protocol";

export type Engine = "navegador" | "compatibilidad";

export interface ConvertCallbacks {
  onProgress?: (p: number) => void;
  /** It switched to ffmpeg.wasm (willDownload = it still has to download ~31 MB). */
  onFallback?: (reason: string, willDownload: boolean) => void;
}

export class CanceledError extends Error {
  constructor() {
    super("Conversión cancelada.");
  }
}

type Waiter = { resolve: (r: MediaResponse) => void; reject: (e: Error) => void; progress?: (p: number) => void };

/**
 * Orchestrates the two engines: first Mediabunny/WebCodecs (fast, in a worker); if this browser
 * cannot, ffmpeg.wasm. One conversion at a time: video uses a lot of memory and CPU.
 */
export class MediaClient {
  private worker: Worker | null = null;
  private waiting = new Map<string, Waiter>();
  private currentId: string | null = null;
  private usingFFmpeg = false;
  private canceled = false;

  private ensure(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(new URL("../workers/media.worker.ts", import.meta.url), { type: "module" });
    w.addEventListener("message", (e: MessageEvent<MediaResponse>) => {
      const waiter = this.waiting.get(e.data.id);
      if (!waiter) return;
      if (e.data.type === "progress") return waiter.progress?.(e.data.value);
      this.waiting.delete(e.data.id);
      waiter.resolve(e.data);
    });
    w.addEventListener("error", (e) => {
      e.preventDefault();
      // The worker died (usually out of memory): fail what is pending and start over next time
      for (const p of this.waiting.values()) p.reject(new Error("El proceso de conversión falló (¿archivo demasiado grande para la memoria disponible?)."));
      this.waiting.clear();
      w.terminate();
      this.worker = null;
    });
    this.worker = w;
    return w;
  }

  private send(req: MediaRequest, progress?: (p: number) => void): Promise<MediaResponse> {
    return new Promise((resolve, reject) => {
      this.waiting.set(req.id, { resolve, reject, progress });
      this.ensure().postMessage(req);
    });
  }

  async probe(file: File): Promise<ProbeResult> {
    const r = await this.send({ id: crypto.randomUUID(), op: "probe", file });
    if (r.type === "probe") return r.result;
    throw new Error(r.type === "error" ? r.error : "No se pudo leer el archivo.");
  }

  async convert(
    file: File,
    info: MediaInfo,
    output: MediaOutput,
    options: MediaOptions,
    sourceHeight: number | null,
    cb: ConvertCallbacks = {},
  ): Promise<{ blob: Blob; engine: Engine }> {
    this.canceled = false;
    const sameContainer = info.container === output; // MP4 → MP4: the user wants to re-encode/compress

    if (!info.ffmpegOnly) {
      const id = crypto.randomUUID();
      this.currentId = id;
      try {
        const r = await this.send({ id, op: "convert", file, output, options, sourceHeight, sameContainer }, cb.onProgress);
        if (r.type === "done") return { blob: new Blob([r.buffer], { type: r.mime || MEDIA_OUTPUTS[output].mime }), engine: "navegador" };
        if (r.type === "canceled") throw new CanceledError();
        if (r.type === "error") throw new Error(r.error);
        if (r.type === "fallback") return await this.viaFFmpeg(file, output, options, cb, r.reason);
        throw new Error("Respuesta inesperada del conversor.");
      } finally {
        this.currentId = null;
      }
    }
    return this.viaFFmpeg(file, output, options, cb, "formato que el navegador no lee");
  }

  private async viaFFmpeg(file: File, output: MediaOutput, options: MediaOptions, cb: ConvertCallbacks, reason: string) {
    if (this.canceled) throw new CanceledError();
    if (file.size > MEDIA_LIMITS.maxFallbackBytes) {
      throw new Error(
        `Tu navegador no puede convertir este archivo (${reason}) y pesa demasiado para el motor de compatibilidad (máximo ${formatBytes(MEDIA_LIMITS.maxFallbackBytes)}).`,
      );
    }
    const { convertWithFFmpeg, ffmpegReady } = await import("./ffmpeg-fallback");
    cb.onFallback?.(reason, !ffmpegReady());
    this.usingFFmpeg = true;
    try {
      const blob = await convertWithFFmpeg(file, output, options, cb.onProgress);
      return { blob, engine: "compatibilidad" as const };
    } catch (e) {
      if (this.canceled) throw new CanceledError();
      throw e;
    } finally {
      this.usingFFmpeg = false;
    }
  }

  /** Cancels the conversion in progress (in whichever engine it is). */
  async cancel() {
    this.canceled = true;
    if (this.usingFFmpeg) {
      const { stopFFmpeg } = await import("./ffmpeg-fallback");
      stopFFmpeg();
    } else if (this.currentId && this.worker) {
      this.worker.postMessage({ id: this.currentId, op: "cancel" } satisfies MediaRequest);
    }
  }

  dispose() {
    this.worker?.terminate();
    this.worker = null;
    for (const p of this.waiting.values()) p.reject(new CanceledError());
    this.waiting.clear();
    if (this.usingFFmpeg) void import("./ffmpeg-fallback").then((m) => m.stopFFmpeg());
  }
}
