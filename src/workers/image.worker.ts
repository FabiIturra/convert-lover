/**
 * Image conversion worker. Runs off the main thread, so the UI never freezes.
 * Decode: createImageBitmap (applies the EXIF orientation).
 * Encode: native OffscreenCanvas.convertToBlob; if the browser does not support the
 * format (AVIF in Chrome/Firefox, WebP in Safari), it falls back to jSquash (WASM).
 * GIF, BMP and SVG use our own encoders (custom-encoders.ts).
 * Re-encoding drops all metadata (EXIF, GPS, camera…).
 */
import type { ConvertRequest, ConvertResponse } from "@/lib/convert-protocol";
import { OUTPUT_FORMATS } from "@/lib/formats";
import { fitWithin } from "@/lib/files";
import { encodeWithWasm, WASM_ENCODABLE } from "@/lib/wasm-encoders";
import { encodeCustom } from "@/lib/custom-encoders";

async function convert({ source, options }: ConvertRequest) {
  const bitmap =
    source instanceof Blob ? await createImageBitmap(source, { imageOrientation: "from-image" }) : source;

  try {
    const spec = OUTPUT_FORMATS[options.format];
    const { width, height } = fitWithin(bitmap.width, bitmap.height, options.maxSide);
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No se pudo crear el lienzo de dibujo.");

    if (!spec.transparency) {
      ctx.fillStyle = options.background;
      ctx.fillRect(0, 0, width, height);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, width, height);

    // GIF, BMP and SVG: our own encoders (the browser cannot generate them)
    if (spec.encoder === "custom") {
      return { blob: await encodeCustom(options.format, ctx, width, height), width, height };
    }

    let blob = await canvas.convertToBlob({
      type: spec.mime,
      quality: spec.lossy ? options.quality : undefined,
    });
    // If the browser does not support the format, it silently returns PNG: fall back to WASM.
    if (blob.type !== spec.mime) {
      if (!WASM_ENCODABLE.has(options.format)) throw new Error(`Este navegador no puede generar ${spec.label}.`);
      blob = await encodeWithWasm(options.format, ctx.getImageData(0, 0, width, height), options.quality);
    }
    return { blob, width, height };
  } finally {
    bitmap.close();
  }
}

function errorMessage(e: unknown): string {
  if (e instanceof DOMException && (e.name === "InvalidStateError" || e.name === "EncodingError")) {
    return "No se pudo leer la imagen: el archivo está dañado o el navegador no admite ese formato.";
  }
  if (e instanceof RangeError || (e instanceof DOMException && e.name === "IndexSizeError")) {
    return "La imagen es demasiado grande para este navegador. Prueba reduciendo el tamaño máximo.";
  }
  if (e instanceof WebAssembly.RuntimeError) {
    return "El codificador se quedó sin memoria. Prueba reduciendo el tamaño máximo.";
  }
  return e instanceof Error ? e.message : "Error desconocido al convertir.";
}

self.addEventListener("message", async (event: MessageEvent<ConvertRequest>) => {
  const { id } = event.data;
  let response: ConvertResponse;
  try {
    const result = await convert(event.data);
    response = { id, ok: true, ...result };
  } catch (e) {
    response = { id, ok: false, error: errorMessage(e) };
  }
  self.postMessage(response);
});
