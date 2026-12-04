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

const pkgDir = dirname(require.resolve("heic-to/package.json"));
const { version } = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));

mkdirSync(outDir, { recursive: true });
copyFileSync(join(pkgDir, "dist", "csp", "heic-to.js"), join(outDir, "heic-to.js"));
console.log(`vendor: heic-to ${version} (csp) → public/vendor/heic-to.js`);
