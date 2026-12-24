import { NextResponse, type NextRequest } from "next/server";
import { buildCsp } from "@/lib/csp";

/** A fresh nonce for every page view. Next.js reads it from the request's CSP and puts it on its own scripts. */
export function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const csp = buildCsp({
    nonce,
    dev: process.env.NODE_ENV === "development",
    https: request.nextUrl.protocol === "https:",
  });

  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

// Static files get their CSP (without a nonce) from next.config.ts
export const config = { matcher: ["/((?!_next/static|_next/image|vendor/).*)"] };
