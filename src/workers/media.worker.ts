/// <reference lib="webworker" />
/**
 * Main engine for video/audio: Mediabunny (containers) + WebCodecs (codecs, hardware accelerated).
 * Reads the input in pieces (BlobSource), so it does not load the whole file into memory.
 * When the browser lacks a codec, it answers "fallback" and the client uses ffmpeg.wasm.
 */
import {
  ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Output,
  FlacOutputFormat, MkvOutputFormat, MovOutputFormat, Mp3OutputFormat, Mp4OutputFormat,
  OggOutputFormat, WavOutputFormat, WebMOutputFormat,
  QUALITY_HIGH, QUALITY_LOW, QUALITY_MEDIUM,
  canEncodeAudio, getFirstEncodableAudioCodec, getFirstEncodableVideoCodec,
  type AudioCodec, type InputVideoTrack, type VideoCodec,
} from "mediabunny";
import { toneMapper, type HdrTransfer } from "../lib/hdr";
import { targetHeight, type MediaOutput, type MediaQuality } from "../lib/media-formats";
import type { MediaRequest, MediaResponse, ProbeResult } from "../lib/media-protocol";

const post = (msg: MediaResponse, transfer: Transferable[] = []) => (self as DedicatedWorkerGlobalScope).postMessage(msg, transfer);

const QUALITY: Record<MediaQuality, typeof QUALITY_MEDIUM> = { alta: QUALITY_HIGH, media: QUALITY_MEDIUM, baja: QUALITY_LOW };

/** Preferred codecs per output, in order. undefined = let Mediabunny decide (copy if possible). */
const VIDEO_CODECS: Partial<Record<MediaOutput, VideoCodec[]>> = {
  mp4: ["avc", "hevc", "av1", "vp9"],
  mov: ["avc", "hevc"],
  webm: ["vp9", "vp8", "av1"],
};
const AUDIO_CODECS: Partial<Record<MediaOutput, AudioCodec[]>> = {
  mp4: ["aac", "opus"],
  mov: ["aac"],
  webm: ["opus", "vorbis"],
  mp3: ["mp3"],
  m4a: ["aac"],
  wav: ["pcm-s16"],
  ogg: ["opus", "vorbis"],
  flac: ["flac"],
};

function makeFormat(out: MediaOutput) {
  switch (out) {
    case "mp4": case "m4a": return new Mp4OutputFormat({ fastStart: "in-memory" });
    case "mov": return new MovOutputFormat({ fastStart: "in-memory" });
    case "webm": return new WebMOutputFormat();
    case "mkv": return new MkvOutputFormat();
    case "mp3": return new Mp3OutputFormat();
    case "wav": return new WavOutputFormat();
    case "ogg": return new OggOutputFormat();
    case "flac": return new FlacOutputFormat();
  }
}

/**
 * Browsers do not encode MP3 or FLAC, and some (Firefox, Chromium on Linux) not AAC either.
 * Mediabunny's official WASM encoders cover them; they are loaded only if missing.
 */
const registered = new Set<string>();
async function ensureEncoder(codec: AudioCodec) {
  if (registered.has(codec) || (codec !== "mp3" && codec !== "aac" && codec !== "flac")) return;
  registered.add(codec);
  if (await canEncodeAudio(codec)) return;
  if (codec === "mp3") (await import("@mediabunny/mp3-encoder")).registerMp3Encoder();
  else if (codec === "aac") (await import("@mediabunny/aac-encoder")).registerAacEncoder();
  else (await import("@mediabunny/flac-encoder")).registerFlacEncoder();
}

/** HLG or PQ when the track is HDR; null for normal video. */
async function hdrOf(track: InputVideoTrack | null): Promise<HdrTransfer | null> {
  if (!track) return null;
  const { transfer } = await track.getColorSpace().catch(() => ({ transfer: undefined }));
  // The DOM types do not list the HDR transfers in every version
  const t = transfer as string | null | undefined;
  return t === "hlg" || t === "pq" ? t : null;
}

const openInput = (file: File) => new Input({ source: new BlobSource(file), formats: ALL_FORMATS });

async function probe(file: File): Promise<ProbeResult> {
  const input = openInput(file);
  try {
    await input.getFormat();
    const video = await input.getPrimaryVideoTrack();
    const audio = await input.getPrimaryAudioTrack();
    return {
      readable: true,
      hasVideo: !!video,
      hasAudio: !!audio,
      canDecodeVideo: video ? await video.canDecode() : false,
      canDecodeAudio: audio ? await audio.canDecode() : false,
      duration: await input.computeDuration().catch(() => null),
      width: video ? await video.getDisplayWidth() : null,
      height: video ? await video.getDisplayHeight() : null,
      hdr: await hdrOf(video),
    };
  } catch {
    return { readable: false, hasVideo: false, hasAudio: false, canDecodeVideo: false, canDecodeAudio: false, duration: null, width: null, height: null, hdr: null };
  } finally {
    input.dispose();
  }
}

/** Reasons a track was dropped that mean "this browser cannot", not "there was no room". */
const CODEC_REASONS = new Set(["unknown_source_codec", "undecodable_source_codec", "no_encodable_target_codec"]);

let current: { id: string; conversion: Conversion; canceled: boolean } | null = null;

async function convert(req: Extract<MediaRequest, { op: "convert" }>) {
  const { id, file, output: out, options, sourceHeight, sameContainer } = req;
  const isAudioOut = out === "mp3" || out === "m4a" || out === "wav" || out === "ogg" || out === "flac";
  const quality = QUALITY[options.quality];
  // Same container (MP4 → MP4) or "baja" = the user wants to re-encode/compress, not copy
  const forceTranscode = sameContainer || options.quality === "baja";

  const input = openInput(file);
  try {
    const video = isAudioOut ? null : await input.getPrimaryVideoTrack().catch(() => null);
    const height = video ? targetHeight(options.resolution, sourceHeight) : null;

    // HDR → SDR whenever the frames are re-encoded. Only MKV can copy the track untouched, HDR included.
    const hdr = await hdrOf(video);
    const tone = hdr && (VIDEO_CODECS[out] || forceTranscode || height) ? hdr : null;

    // Audio codec: register the WASM encoder if needed, then the first one this browser can encode
    let audioCodec: AudioCodec | undefined;
    const audioPrefs = AUDIO_CODECS[out];
    if (audioPrefs) {
      for (const c of audioPrefs) await ensureEncoder(c);
      const found = await getFirstEncodableAudioCodec(audioPrefs);
      if (!found) return post({ id, type: "fallback", reason: `este navegador no codifica audio para ${out.toUpperCase()}` });
      audioCodec = found;
    }

    // Video codec, checked with the real output size
    let videoCodec: VideoCodec | undefined;
    const videoPrefs = VIDEO_CODECS[out];
    if (video && videoPrefs) {
      const w = await video.getDisplayWidth();
      const h = await video.getDisplayHeight();
      const outH = height ?? h;
      const outW = Math.round((w * outH) / h / 2) * 2;
      const found = await getFirstEncodableVideoCodec(videoPrefs, { width: outW, height: outH });
      if (!found) return post({ id, type: "fallback", reason: `este navegador no codifica video para ${out.toUpperCase()}` });
      videoCodec = found;
    }

    const output = new Output({ format: makeFormat(out), target: new BufferTarget() });
    const conversion = await Conversion.init({
      input,
      output,
      video: isAudioOut
        ? { discard: true }
        : {
            codec: videoCodec, bitrate: quality, forceTranscode,
            ...(height ? { height } : {}),
            // The canvas bakes in the rotation, so it must not also travel as metadata (it would turn twice)
            ...(tone ? { process: toneMapper(tone), allowTransformationMetadata: false } : {}),
          },
      audio: { codec: audioCodec, bitrate: quality, forceTranscode },
      // No metadata from the original (title, author, GPS from phones/cameras): same policy as EXIF on images
      tags: {},
    });

    const blocked = conversion.discardedTracks.filter((d) => CODEC_REASONS.has(d.reason));
    if (!conversion.isValid || blocked.length > 0) {
      const reason = blocked[0]?.reason ?? conversion.discardedTracks[0]?.reason ?? "conversión no válida";
      return post({ id, type: "fallback", reason });
    }

    current = { id, conversion, canceled: false };
    conversion.onProgress = (p) => post({ id, type: "progress", value: p });
    try {
      await conversion.execute();
    } catch (e) {
      if (current?.canceled) return post({ id, type: "canceled" });
      return post({ id, type: "fallback", reason: e instanceof Error ? e.message : "error al convertir" });
    }

    const buffer = (output.target as BufferTarget).buffer;
    if (!buffer) throw new Error("La conversión no produjo datos.");
    post({ id, type: "done", buffer, mime: output.format.mimeType, toneMapped: tone !== null }, [buffer]);
  } catch (e) {
    // The input could not even be opened/read: maybe ffmpeg.wasm can
    post({ id, type: "fallback", reason: e instanceof Error ? e.message : "no se pudo leer el archivo" });
  } finally {
    current = null;
    input.dispose();
  }
}

self.addEventListener("message", async (e: MessageEvent<MediaRequest>) => {
  const req = e.data;
  try {
    if (req.op === "probe") post({ id: req.id, type: "probe", result: await probe(req.file) });
    else if (req.op === "convert") await convert(req);
    else if (req.op === "cancel" && current?.id === req.id) {
      current.canceled = true;
      await current.conversion.cancel();
    }
  } catch (err) {
    post({ id: req.id, type: "error", error: err instanceof Error ? err.message : "Error inesperado." });
  }
});

