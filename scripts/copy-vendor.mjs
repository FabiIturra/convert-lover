/**
 * Copies WASM codecs to public/vendor/ so they do NOT go through the bundler.
 *
 * - heic-to (dist/csp): a single ~3.2 MB JS file with libheif embedded; minifying it again stalls the build.
 * - @jsquash/avif and @jsquash/webp: Turbopack hangs while processing them (Emscripten +
 *   nested workers for the multithreaded mode). Served as-is, they work exactly as their
 *   author designed them, multithreading included (we have COOP/COEP).
 *
 * Everything is served from our own domain (CSP 'self'). Runs before `npm run dev` and `npm run build`.
 */
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const outDir = join(root, "public", "vendor");

/** Package root, even when "exports" does not expose package.json. */
function packageDir(name, entry = name) {
  let dir = dirname(require.resolve(entry));
  while (!existsSync(join(dir, "package.json")) || JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).name !== name) {
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`No se encontró la raíz del paquete ${name}`);
    dir = parent;
  }
  return dir;
}
const versionOf = (dir) => JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).version;

function jsFiles(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return jsFiles(p);
    return /\.(m?js)$/.test(f) ? [p] : [];
  });
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

// 1) heic-to: its "exports" has no ./package.json → resolve the exported entry
const heicDir = packageDir("heic-to", "heic-to/csp");
copyFileSync(join(heicDir, "dist", "csp", "heic-to.js"), join(outDir, "heic-to.js"));
console.log(`vendor: heic-to ${versionOf(heicDir)} (csp) → /vendor/heic-to.js`);

// 2) wasm-feature-detect (jSquash dependency), ESM build
const wfdDir = packageDir("wasm-feature-detect");
copyFileSync(join(wfdDir, "dist", "esm", "index.js"), join(outDir, "wasm-feature-detect.js"));
console.log(`vendor: wasm-feature-detect ${versionOf(wfdDir)} → /vendor/wasm-feature-detect.js`);

// 3) jSquash: copy the package and rewrite the bare import to a relative path
for (const codec of ["avif", "webp"]) {
  const name = `@jsquash/${codec}`;
  const src = packageDir(name, `${name}/package.json`);
  const dest = join(outDir, `jsquash-${codec}`);
  cpSync(src, dest, { recursive: true, filter: (p) => { const rel = p.slice(src.length); return !/\.(d\.ts|md)$/.test(rel) && !rel.includes("node_modules"); } });

  for (const file of jsFiles(dest)) {
    const rel = file.slice(dest.length + 1);
    const depth = rel.split("/").length - 1;
    const toVendor = "../".repeat(depth + 1);
    let code = readFileSync(file, "utf8");
    code = code.replace(/from\s+(['"])wasm-feature-detect\1/g, `from '${toVendor}wasm-feature-detect.js'`);
    // Guard: a browser cannot resolve STATIC bare package imports.
    // (Emscripten's dynamic import("node:…") only runs under Node, never in the browser.)
    const bare = code.match(/(?:\bfrom\s+|^\s*import\s+)(['"])(?![./])([^'"]+)\1/m);
    if (bare) throw new Error(`${name}/${rel} todavía importa "${bare[2]}": el navegador no puede resolverlo.`);
    writeFileSync(file, code);
  }
  console.log(`vendor: ${name} ${versionOf(src)} → /vendor/jsquash-${codec}/`);
}
