/**
 * Image conversion worker. Runs off the main thread, so the UI never freezes.
 * Decode: createImageBitmap (applies the EXIF orientation).
 * Encode: OffscreenCanvas.convertToBlob. Re-encoding drops all metadata (EXIF, GPS, camera…).
 */
import type { ConvertRequest, ConvertResponse } from "@/lib/convert-protocol";
import { OUTPUT_FORMATS } from "@/lib/formats";
import { fitWithin } from "@/lib/files";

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

    const blob = await canvas.convertToBlob({
      type: spec.mime,
      quality: spec.lossy ? options.quality : undefined,
    });
    // If the browser cannot encode the format, it silently falls back to PNG: detect that.
    if (blob.type !== spec.mime) throw new Error(`Este navegador no puede generar ${spec.label}.`);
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
