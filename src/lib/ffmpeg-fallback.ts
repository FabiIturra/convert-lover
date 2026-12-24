/**
 * Compatibility engine: ffmpeg.wasm (single-thread core). Converts what the browser cannot
 * (WMV, FLV, codecs without WebCodecs support), at the cost of downloading ~31 MB once and
 * being slower (software only). Loaded from /vendor (scripts/copy-vendor.mjs), never from a CDN.
 *
 * The input is mounted with WORKERFS: ffmpeg reads the File in pieces, without copying it into
 * the WASM memory. Only the output lives in that memory.
 */
import type { HdrTransfer } from "./hdr";
import { MEDIA_OUTPUTS, ffmpegArgs, type MediaOptions, type MediaOutput } from "./media-formats";

// Minimal types for what we use (the library loads by URL, not as a typed module)
interface FFmpegLike {
  loaded: boolean;
  load(config: { classWorkerURL: string; coreURL: string; wasmURL: string }): Promise<boolean>;
  exec(args: string[], timeout?: number): Promise<number>;
  readFile(path: string): Promise<Uint8Array | string>;
  deleteFile(path: string): Promise<boolean>;
  createDir(path: string): Promise<boolean>;
  mount(fsType: string, options: { files: File[] }, mountPoint: string): Promise<boolean>;
  unmount(mountPoint: string): Promise<boolean>;
  on(event: "progress", cb: (e: { progress: number; time: number }) => void): void;
  on(event: "log", cb: (e: { type: string; message: string }) => void): void;
  terminate(): void;
}

const BASE = "/vendor/ffmpeg/";
const CORE = "/vendor/ffmpeg-core/";

let instance: Promise<FFmpegLike> | null = null;
let jobs = 0;
let onProgress: ((p: number) => void) | null = null;
const logTail: string[] = [];

function getFFmpeg(): Promise<FFmpegLike> {
  instance ??= (async () => {
    const url = `${BASE}index.js`;
    const mod = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url)) as { FFmpeg: new () => FFmpegLike };
    const ff = new mod.FFmpeg();
    ff.on("progress", ({ progress }) => onProgress?.(Math.min(1, Math.max(0, progress))));
    ff.on("log", ({ message }) => {
      logTail.push(message);
      if (logTail.length > 30) logTail.shift();
    });
    await ff.load({ classWorkerURL: `${BASE}worker.js`, coreURL: `${CORE}ffmpeg-core.js`, wasmURL: `${CORE}ffmpeg-core.wasm` });
    return ff;
  })();
  // If loading fails (network, memory), try again from scratch next time
  instance.catch(() => (instance = null));
  return instance;
}

/** Already downloaded and ready (to tell the user whether it will download ~31 MB). */
export const ffmpegReady = () => instance !== null;

/** Last useful line of the log, to explain a failure. */
function lastError(): string {
  const line = [...logTail].reverse().find((l) => /error|invalid|not supported|unknown|could not/i.test(l));
  return line ? line.trim().slice(0, 160) : "ffmpeg no pudo procesar el archivo.";
}

/** The WASM core itself crashed: that instance cannot be used again. */
class CoreCrash extends Error {}

export async function convertWithFFmpeg(
  file: File,
  out: MediaOutput,
  options: MediaOptions,
  hdr: HdrTransfer | null,
  progress?: (p: number) => void,
): Promise<Blob> {
  try {
    return await runFFmpeg(file, out, options, hdr, false, progress);
  } catch (e) {
    // VP9 and Opus crash with some files in this build: one more try with the older codecs
    if (e instanceof CoreCrash && (out === "webm" || out === "ogg")) return runFFmpeg(file, out, options, hdr, true, progress);
    throw e;
  }
}

async function runFFmpeg(
  file: File,
  out: MediaOutput,
  options: MediaOptions,
  hdr: HdrTransfer | null,
  safeCodecs: boolean,
  progress: ((p: number) => void) | undefined,
): Promise<Blob> {
  const current = getFFmpeg();
  const ff = await current;
  const dir = `/in${++jobs}`;
  const outName = `/salida${jobs}.${MEDIA_OUTPUTS[out].ext}`;
  // Simple name inside the virtual FS: the user's name may have characters that confuse the CLI
  const safe = new File([file], `entrada${file.name.match(/\.[a-z0-9]{1,5}$/i)?.[0] ?? ""}`, { type: file.type });
  logTail.length = 0;
  onProgress = progress ?? null;
  await ff.createDir(dir);
  await ff.mount("WORKERFS", { files: [safe] }, dir);
  try {
    const code = await ff.exec(ffmpegArgs(`${dir}/${safe.name}`, outName, out, options, hdr, safeCodecs));
    if (code !== 0) throw new Error(lastError());
    const data = await ff.readFile(outName);
    if (typeof data === "string" || data.byteLength === 0) throw new Error("ffmpeg no generó el archivo de salida.");
    return new Blob([data as Uint8Array<ArrayBuffer>], { type: MEDIA_OUTPUTS[out].mime });
  } catch (e) {
    if (e instanceof Error || instance !== current) throw e; // a normal failure, or it was canceled
    // A crash of the core rejects with plain text: start fresh next time
    console.warn("ffmpeg.wasm:", e, "\n", logTail.join("\n"));
    stopFFmpeg();
    throw new CoreCrash("El motor de compatibilidad no pudo con este archivo. Prueba con otro formato de salida.");
  } finally {
    onProgress = null;
    await ff.unmount(dir).catch(() => undefined);
    await ff.deleteFile(outName).catch(() => undefined);
  }
}

/** Stops whatever it is doing (cancel). The next conversion loads it again. */
export function stopFFmpeg() {
  const pending = instance;
  instance = null;
  void pending?.then((ff) => ff.terminate()).catch(() => undefined);
}
