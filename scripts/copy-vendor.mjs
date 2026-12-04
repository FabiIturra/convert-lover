/**
 * Copies pre-built libraries to public/vendor/ so they do NOT go through the bundler.
 * heic-to (dist/csp) is a single ~3.2 MB JS file with libheif (WASM) embedded;
 * minifying it again stalls Turbopack's build. It is served as-is, from our own domain
 * (same CSP: 'self'). Runs automatically before `npm run build` and `npm run dev`.
 */
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const outDir = join(root, "public", "vendor");

// heic-to has an "exports" map without "./package.json": resolve the exported entry
// (heic-to/csp → dist/csp/heic-to.js) and walk up to the package root from there.
const entry = require.resolve("heic-to/csp");
const pkgDir = dirname(dirname(dirname(entry)));
const { version } = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));

mkdirSync(outDir, { recursive: true });
copyFileSync(entry, join(outDir, "heic-to.js"));
console.log(`vendor: heic-to ${version} (csp) → public/vendor/heic-to.js`);
