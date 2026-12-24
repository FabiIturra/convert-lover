/**
 * Content-Security-Policy, shared by the pages (src/proxy.ts, with a nonce) and the static files (next.config.ts).
 * - nonce: Next.js needs inline scripts; only the ones carrying this request's nonce run. No 'unsafe-inline'.
 * - 'wasm-unsafe-eval': lets the browser compile WASM (ffmpeg.wasm, jSquash, libheif) without allowing eval() for JS.
 * - blob: in worker/img/media/connect: converted files and workers live as blob: URLs in memory.
 * - 'unsafe-eval' in dev only: React needs it for its debugging tools.
 * - No 'strict-dynamic': every script comes from our own domain, and 'self' also covers the codecs in /vendor.
 */
export function buildCsp({ nonce, dev, https }: { nonce?: string; dev: boolean; https: boolean }): string {
  return [
    "default-src 'self'",
    `script-src 'self'${nonce ? ` 'nonce-${nonce}'` : ""} 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "media-src 'self' blob:",
    "font-src 'self'",
    "worker-src 'self' blob:",
    `connect-src 'self' blob:${dev ? " ws:" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    // Only over HTTPS: WebKit also applies it to http://localhost, upgrades scripts to https:// and breaks the page
    ...(https ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}
