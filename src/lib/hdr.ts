/**
 * HDR (HLG/PQ, what iPhones record) → SDR. Without this the converted video looks washed out in
 * most players: the pixels stay encoded for HDR but the file is read as a normal video.
 *
 * Drawing the frame on a 2D canvas makes the browser do the tone mapping. Chrome's result has the
 * right hue but comes out dark (reference white lands at ~182 of 255), and each browser differs.
 * So the gain is measured once: draw a synthetic frame of reference white and see where it lands.
 */
export type HdrTransfer = "hlg" | "pq";

/** Where reference white (203 nits) should land: under 255, to leave some room for highlights. */
const TARGET_WHITE = 240;
const MAX_GAIN = 1.45;

/** 10-bit luma of reference white (ITU-R BT.2408): 75% signal in HLG, 58% in PQ. */
export const REFERENCE_LUMA: Record<HdrTransfer, number> = { hlg: Math.round((0.75 * 219 + 16) * 4), pq: Math.round((0.58 * 219 + 16) * 4) };

/** Never darkens, and does not trust absurd readings. */
export function gainFor(measuredWhite: number): number {
  if (!(measuredWhite > 60)) return 1;
  return Math.min(MAX_GAIN, Math.max(1, TARGET_WHITE / measuredWhite));
}

function referenceFrame(transfer: HdrTransfer): VideoFrame {
  const size = 16;
  const y = size * size, c = (size / 2) * (size / 2);
  const data = new Uint16Array(y + 2 * c);
  data.fill(REFERENCE_LUMA[transfer], 0, y);
  data.fill(512, y); // neutral chroma
  return new VideoFrame(data, {
    // I420P10 is not in every version of the DOM types
    format: "I420P10" as VideoPixelFormat,
    codedWidth: size,
    codedHeight: size,
    timestamp: 0,
    colorSpace: { primaries: "bt2020", transfer, matrix: "bt2020-ncl", fullRange: false } as unknown as VideoColorSpaceInit,
  });
}

const gains = new Map<HdrTransfer, number>();

/** Brightness correction for this browser; 1 where it cannot be measured. */
export function measureGain(transfer: HdrTransfer): number {
  const known = gains.get(transfer);
  if (known !== undefined) return known;
  let gain = 1;
  try {
    const frame = referenceFrame(transfer);
    try {
      const ctx = new OffscreenCanvas(16, 16).getContext("2d", { willReadFrequently: true })!;
      ctx.drawImage(frame, 0, 0);
      gain = gainFor(ctx.getImageData(8, 8, 1, 1).data[1]!);
    } finally {
      frame.close();
    }
  } catch {
    // No 10-bit frames here: keep the browser's own tone mapping
  }
  gains.set(transfer, gain);
  return gain;
}

interface DrawableSample {
  displayWidth: number;
  displayHeight: number;
  draw(ctx: OffscreenCanvasRenderingContext2D, dx: number, dy: number): void;
}

/** Per-frame function for Mediabunny's `process`: reuses one canvas for the whole video. */
export function toneMapper(transfer: HdrTransfer) {
  let ctx: OffscreenCanvasRenderingContext2D | null = null;
  return (sample: DrawableSample): OffscreenCanvas => {
    if (!ctx) {
      ctx = new OffscreenCanvas(sample.displayWidth, sample.displayHeight).getContext("2d", { alpha: false });
      if (!ctx) throw new Error("No se pudo crear el lienzo para ajustar el HDR.");
      const gain = measureGain(transfer);
      if (gain > 1 && "filter" in ctx) ctx.filter = `brightness(${gain.toFixed(3)})`;
    }
    sample.draw(ctx, 0, 0);
    return ctx.canvas;
  };
}
