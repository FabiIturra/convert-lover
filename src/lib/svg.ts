/** Base64 in chunks: String.fromCharCode(...bytes) breaks the call stack with large images. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

/**
 * SVG containing the image as-is (data: URI). Uses href (SVG 2) and xlink:href (SVG 1.1)
 * so it opens both in modern browsers and in older editors (Illustrator, Inkscape).
 */
export function embeddedSvg(width: number, height: number, mime: string, base64: string): string {
  const uri = `data:${mime};base64,${base64}`;
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<image width="${width}" height="${height}" href="${uri}" xlink:href="${uri}"/>` +
    `</svg>\n`
  );
}

/**
 * Adjusts the SVG produced by the tracer so it scales to the original size: it was traced at
 * a smaller size (TRACE_MAX_SIDE) to be fast, but it must show at the image's real size.
 */
export function resizeTracedSvg(svg: string, tracedW: number, tracedH: number, outW: number, outH: number): string {
  return svg.replace(/<svg\b[^>]*>/, (tag) => {
    const rest = tag
      .replace(/\s(width|height|viewBox|viewbox)="[^"]*"/g, "")
      .replace(/^<svg\b/, "")
      .replace(/>$/, "");
    return `<svg width="${outW}" height="${outH}" viewBox="0 0 ${tracedW} ${tracedH}"${rest}>`;
  });
}
