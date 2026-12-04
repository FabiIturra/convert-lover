import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";
// Vercel always serves over HTTPS (plus HSTS). Outside Vercel (CI, `next start` on localhost) it is
// omitted: WebKit also applies it to http://localhost, upgrades scripts to https:// and breaks the page.
const onVercel = process.env.VERCEL === "1";

/**
 * Content-Security-Policy
 * - 'wasm-unsafe-eval': lets the browser compile WASM (ffmpeg.wasm, jSquash, libheif) without allowing eval() for JS.
 * - blob: in worker/img/media/connect: converted files and workers live as blob: URLs in memory.
 * - 'unsafe-inline' in script-src: Next.js App Router injects inline scripts. Phase 4 swaps this for nonces.
 * - 'unsafe-eval' in dev only: React Fast Refresh needs it.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "media-src 'self' blob:",
  "font-src 'self'",
  "worker-src 'self' blob:",
  `connect-src 'self' blob:${isDev ? " ws:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(onVercel ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  // COOP + COEP = cross-origin isolation, so SharedArrayBuffer works (multithreaded ffmpeg.wasm)
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
