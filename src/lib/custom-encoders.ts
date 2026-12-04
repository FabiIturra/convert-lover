/**
 * Encoders for formats the browser cannot generate: GIF, BMP and SVG (vectorized / embedded).
 * They run inside the conversion worker. GIF and the tracer are imported dynamically:
 * they only download the first time they are used.
 */
import { encodeBmp } from "./bmp";
import { OUTPUT_FORMATS, TRACE_MAX_SIDE, type OutputFormat } from "./formats";
import { bytesToBase64, embeddedSvg, resizeTracedSvg } from "./svg";
import { fitWithin } from "./files";

type Ctx = OffscreenCanvasRenderingContext2D;

async function encodeGif(image: ImageData): Promise<Uint8Array<ArrayBuffer>> {
  const { GIFEncoder, quantize, applyPalette } = await import("gifenc");
  const { data, width, height } = image;

  let hasAlpha = false;
  for (let i = 3; i < data.length; i += 4) {
    if ((data[i] ?? 255) < 255) {
      hasAlpha = true;
      break;
    }
  }
  // With transparency: 4-bit-per-channel palette + 1-bit alpha (GIF only supports full or no transparency)
  const format = hasAlpha ? "rgba4444" : "rgb565";
  const palette = quantize(data, 256, hasAlpha ? { format, oneBitAlpha: true } : { format });
  const index = applyPalette(data, palette, format);
  const transparentIndex = hasAlpha ? palette.findIndex((c) => c[3] === 0) : -1;

  const gif = GIFEncoder();
  gif.writeFrame(index, width, height, {
    palette,
    transparent: transparentIndex >= 0,
    transparentIndex: Math.max(0, transparentIndex),
  });
  gif.finish();
  return new Uint8Array(gif.bytes());
}

async function traceSvg(ctx: Ctx, width: number, height: number): Promise<string> {
  // Scaled down before tracing: tracing is O(pixels × colors) and a large photo would freeze the worker
  const small = fitWithin(width, height, TRACE_MAX_SIDE);
  let source: ImageData;
  if (small.width !== width || small.height !== height) {
    const c = new OffscreenCanvas(small.width, small.height);
    const sctx = c.getContext("2d");
    if (!sctx) throw new Error("No se pudo crear el lienzo de dibujo.");
    sctx.imageSmoothingQuality = "high";
    sctx.drawImage(ctx.canvas, 0, 0, small.width, small.height);
    source = sctx.getImageData(0, 0, small.width, small.height);
  } else {
    source = ctx.getImageData(0, 0, width, height);
  }
  const { default: ImageTracer } = await import("imagetracerjs");
  const svg = ImageTracer.imagedataToSVG(source, {
    numberofcolors: 16,
    colorsampling: 2, // deterministic: same image → same SVG
    pathomit: 8,
    ltres: 1,
    qtres: 1,
    roundcoords: 1,
    viewbox: true,
    strokewidth: 0, // no outlines: avoids thin lines between shapes
  });
  return resizeTracedSvg(svg, small.width, small.height, width, height);
}

export async function encodeCustom(format: OutputFormat, ctx: Ctx, width: number, height: number): Promise<Blob> {
  const { mime } = OUTPUT_FORMATS[format];
  switch (format) {
    case "bmp":
      return new Blob([encodeBmp(ctx.getImageData(0, 0, width, height))], { type: mime });
    case "gif":
      return new Blob([await encodeGif(ctx.getImageData(0, 0, width, height))], { type: mime });
    case "svg-embed": {
      const png = new Uint8Array(await (await ctx.canvas.convertToBlob({ type: "image/png" })).arrayBuffer());
      return new Blob([embeddedSvg(width, height, "image/png", bytesToBase64(png))], { type: mime });
    }
    case "svg-trace":
      return new Blob([await traceSvg(ctx, width, height)], { type: mime });
    default:
      throw new Error(`No hay codificador para ${format}.`);
  }
}
