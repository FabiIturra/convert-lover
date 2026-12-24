import type { HdrTransfer } from "./hdr";
import type { MediaOptions, MediaOutput } from "./media-formats";

/** What Mediabunny could read from the file. readable=false → only ffmpeg.wasm can try. */
export interface ProbeResult {
  readable: boolean;
  hasVideo: boolean;
  hasAudio: boolean;
  /** The browser can decode the track (WebCodecs). */
  canDecodeVideo: boolean;
  canDecodeAudio: boolean;
  duration: number | null;
  width: number | null;
  height: number | null;
  /** HDR transfer function of the video track (iPhones record HLG); null = normal SDR. */
  hdr: HdrTransfer | null;
}

export type MediaRequest =
  | { id: string; op: "probe"; file: File }
  | { id: string; op: "convert"; file: File; output: MediaOutput; options: MediaOptions; sourceHeight: number | null; sameContainer: boolean }
  | { id: string; op: "cancel" };

export type MediaResponse =
  | { id: string; type: "probe"; result: ProbeResult }
  | { id: string; type: "progress"; value: number }
  | { id: string; type: "done"; buffer: ArrayBuffer; mime: string; toneMapped: boolean }
  /** Mediabunny cannot do it in this browser: the client hands it to ffmpeg.wasm. */
  | { id: string; type: "fallback"; reason: string }
  | { id: string; type: "canceled" }
  | { id: string; type: "error"; error: string };
