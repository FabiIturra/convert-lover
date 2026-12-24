/**
 * Copies WASM codecs to public/vendor/ so they do NOT go through the bundler.
 *
 * - heic-to (dist/csp): a single ~3.2 MB JS file with libheif embedded; minifying it again stalls the build.
 * - @jsquash/avif and @jsquash/webp: Turbopack hangs while processing them (Emscripten +
 *   nested workers for the multithreaded mode). Served as-is, they work exactly as their
 *   author designed them, multithreading included (we have COOP/COEP).
 *
 * - pdfjs-dist: build + cmaps, standard fonts, ICC profiles and WASM decoders (JPEG 2000, JBIG2).
 *   It needs them as fetchable URLs, not as bundled modules.
 * - mammoth: its browser build (UMD, ~400 KB); the npm entry point depends on Node modules.
 * - ffmpeg.wasm (compatibility engine for video/audio): the @ffmpeg/ffmpeg class + its worker, and the
 *   single-thread core (~31 MB of WASM). It is only downloaded when Mediabunny/WebCodecs cannot do a job.
 * - SheetJS (xlsx): the fixed versions are only published on cdn.sheetjs.com, outside npm.
 *   npm does not verify them, so HERE we check the SHA-512 of the file against a hash pinned in the repo:
 *   if it does not match, the build fails instead of shipping altered code.
 *
 * Everything is served from our own domain (CSP 'self'). Runs before `npm run dev` and `npm run build`.
 */
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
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

// 4) pdf.js: library, worker and the resources it downloads on its own (same origin)
{
  const src = packageDir("pdfjs-dist");
  const dest = join(outDir, "pdfjs");
  mkdirSync(dest, { recursive: true });
  for (const f of ["pdf.min.mjs", "pdf.worker.min.mjs"]) copyFileSync(join(src, "build", f), join(dest, f));
  for (const dir of ["cmaps", "standard_fonts", "wasm", "iccs"]) {
    if (existsSync(join(src, dir))) cpSync(join(src, dir), join(dest, dir), { recursive: true });
  }
  console.log(`vendor: pdfjs-dist ${versionOf(src)} → /vendor/pdfjs/`);
}

// 5) mammoth (Word → HTML/text), browser build
{
  const src = packageDir("mammoth");
  copyFileSync(join(src, "mammoth.browser.min.js"), join(outDir, "mammoth.browser.min.js"));
  console.log(`vendor: mammoth ${versionOf(src)} → /vendor/mammoth.browser.min.js`);
}

// 6) SheetJS with integrity check
{
  // SHA-512 of xlsx.mjs 0.20.3, computed from https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs
  const PINNED = {
    version: "0.20.3",
    sha512: "sha512-JWSJtOCvsi2SntoiA7IjQpOGKo0pa/qk7AMDqIFGatZxl3FLEumdrFboAC309HvKvf3K1ey/FTce9c0k1O+S8A==",
  };
  // Its "exports" does not expose ./package.json: resolve the main entry and walk up to the root
  const src = packageDir("xlsx");
  const version = versionOf(src);
  const file = readFileSync(join(src, "xlsx.mjs"));
  const actual = "sha512-" + createHash("sha512").update(file).digest("base64");
  if (version !== PINNED.version || actual !== PINNED.sha512) {
    throw new Error(
      `SheetJS no coincide con la versión fijada.\n  esperado: ${PINNED.version} ${PINNED.sha512}\n  obtenido: ${version} ${actual}\n` +
        "Si actualizaste SheetJS a propósito, calcula el hash nuevo desde cdn.sheetjs.com y actualiza PINNED.",
    );
  }
  writeFileSync(join(outDir, "xlsx.mjs"), file);
  console.log(`vendor: SheetJS ${version} (SHA-512 verificado) → /vendor/xlsx.mjs`);
}

// 7) ffmpeg.wasm: the FFmpeg class creates its own module worker (classWorkerURL) and that worker
//    loads the core by URL. All of it served as is, from our domain, outside the bundler (decision 9).
{
  const src = packageDir("@ffmpeg/ffmpeg");
  const dest = join(outDir, "ffmpeg");
  mkdirSync(dest, { recursive: true });
  for (const f of readdirSync(join(src, "dist", "esm"))) {
    if (!/\.js$/.test(f)) continue; // without .d.ts or maps
    const code = readFileSync(join(src, "dist", "esm", f), "utf8");
    const bare = code.match(/(?:\bfrom\s+|^\s*import\s+)(['"])(?![./])([^'"]+)\1/m);
    if (bare) throw new Error(`@ffmpeg/ffmpeg/${f} importa "${bare[2]}": el navegador no puede resolverlo.`);
    writeFileSync(join(dest, f), code);
  }
  for (const f of ["index.js", "classes.js", "worker.js"]) {
    if (!existsSync(join(dest, f))) throw new Error(`Falta @ffmpeg/ffmpeg/dist/esm/${f} (¿cambió la estructura del paquete?).`);
  }
  console.log(`vendor: @ffmpeg/ffmpeg ${versionOf(src)} → /vendor/ffmpeg/`);

  // Single-thread core: no SharedArrayBuffer or pthread workers; it is the fallback, so reliability > speed
  const core = packageDir("@ffmpeg/core");
  const coreDest = join(outDir, "ffmpeg-core");
  mkdirSync(coreDest, { recursive: true });
  for (const f of ["ffmpeg-core.js", "ffmpeg-core.wasm"]) copyFileSync(join(core, "dist", "esm", f), join(coreDest, f));
  const mb = (statSync(join(coreDest, "ffmpeg-core.wasm")).size / 1024 / 1024).toFixed(1);
  console.log(`vendor: @ffmpeg/core ${versionOf(core)} (${mb} MB de WASM) → /vendor/ffmpeg-core/`);
}
