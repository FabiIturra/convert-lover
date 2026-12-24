import type { NextConfig } from "next";
import { buildCsp } from "./src/lib/csp";

const isDev = process.env.NODE_ENV !== "production";
const onVercel = process.env.VERCEL === "1"; // always HTTPS

const securityHeaders = [
  // COOP + COEP = cross-origin isolation, so SharedArrayBuffer works (multithreaded ffmpeg.wasm)
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
];

// Pages get theirs in src/proxy.ts, with a nonce. Workers obey the CSP of their own file, so static files need one too.
const staticCsp = [{ key: "Content-Security-Policy", value: buildCsp({ dev: isDev, https: onVercel }) }];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/_next/static/:path*", headers: staticCsp },
      { source: "/vendor/:path*", headers: staticCsp },
    ];
  },
};

export default nextConfig;
