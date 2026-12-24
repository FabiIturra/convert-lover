# convert lover

Convierte imágenes, documentos y video **directamente en el navegador**. Tus archivos nunca salen de tu equipo.

- **Stack:** Next.js (App Router) · TypeScript · Tailwind CSS · WebAssembly + Web Workers
- **Deploy:** Vercel. `main` va a producción; cada rama o PR genera un Preview Deployment.
- **Seguridad:** ver [SECURITY.md](./SECURITY.md)

## Desarrollo
```bash
npm install
npm run dev          # http://localhost:3000
npm test             # unitarias (Vitest)
npm run build && npm run test:e2e   # E2E (Playwright: Chromium, Firefox, WebKit)
```

## Roadmap
| Fase | Alcance | Estado |
|---|---|---|
| 0 | Base, headers de seguridad, CI y pruebas | ✅ |
| 1 | Imágenes: PNG, JPG, WebP, AVIF, GIF, BMP, SVG, HEIC; borrado de EXIF; descarga en ZIP | ✅ |
| 1b | HEIC en todos los navegadores y AVIF/WebP universal (WASM, carga diferida) | ✅ |
| 1c | Diseño responsive + salida GIF, BMP, SVG vectorizado y SVG con imagen | ✅ |
| 2 | Documentos: PDF→imágenes/texto, unir PDFs, imágenes→PDF, Word→HTML/TXT, Excel/ODS/XLS↔CSV/JSON/XLSX, Markdown→HTML | ✅ |
| 3 | Video y audio: MP4/WebM/MOV/MKV, MP3/M4A/WAV/OGG/FLAC y extraer audio; Mediabunny + WebCodecs, con ffmpeg.wasm de respaldo | ✅ |
| 3b | Un solo conversor para todo: detecta cada archivo y ofrece solo sus formatos válidos; video HDR (iPhone) con colores correctos | ✅ |
| 4 | Endurecimiento: CSP con nonces, sin `unsafe-inline` en scripts | ✅ |

## Agregar una conversión
`src/lib/targets.ts` define qué se puede convertir en qué. La interfaz solo muestra lo que sale de ahí, y `src/lib/conversion-engine.ts` elige el motor.

## Flujo de trabajo
`feature/<nombre>` → PR → CI en verde + revisar el preview → merge a `main`.
Commits con Conventional Commits (`feat:`, `fix:`, `chore:`, `test:`).

## Licencias de terceros
| Paquete | Uso | Licencia |
|---|---|---|
| [heic-to](https://github.com/hoppergee/heic-to) (libheif) | Decodificar HEIC/HEIF | LGPL-3.0 |
| [@jsquash/avif](https://github.com/jamsinclair/jsquash), [@jsquash/webp](https://github.com/jamsinclair/jsquash) | Codificar AVIF/WebP cuando el navegador no puede | Apache-2.0 |
| [gifenc](https://github.com/mattdesl/gifenc) | Codificar GIF | MIT |
| [imagetracerjs](https://github.com/jankovicsandras/imagetracerjs) | Vectorizar a SVG | Unlicense (dominio público) |
| [pdf.js](https://github.com/mozilla/pdf.js) (pdfjs-dist) | Leer y renderizar PDF | Apache-2.0 |
| [pdf-lib](https://github.com/Hopding/pdf-lib) | Unir PDFs, imágenes a PDF | MIT |
| [mammoth](https://github.com/mwilliamson/mammoth.js) | Word (DOCX) a HTML/texto | BSD-2-Clause |
| [SheetJS CE](https://sheetjs.com) 0.20.3 | Excel/ODS/CSV | Apache-2.0 |
| [marked](https://github.com/markedjs/marked) | Markdown a HTML | MIT |
| [Mediabunny](https://github.com/Vanilagy/mediabunny) | Leer/escribir contenedores de video y audio (WebCodecs) | MPL-2.0 |
| [@mediabunny/mp3-encoder](https://github.com/Vanilagy/mediabunny) ([LAME](https://lame.sourceforge.io)) | Codificar MP3 | MPL-2.0 (LAME: LGPL) |
| [@mediabunny/aac-encoder](https://github.com/Vanilagy/mediabunny), [@mediabunny/flac-encoder](https://github.com/Vanilagy/mediabunny) | Codificar AAC/FLAC cuando el navegador no puede | MPL-2.0 |
| [ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm) (@ffmpeg/ffmpeg) | Motor de compatibilidad de video/audio | MIT |
| [@ffmpeg/core](https://github.com/ffmpegwasm/ffmpeg.wasm) ([FFmpeg](https://ffmpeg.org), x264, libvpx, LAME, Opus…) | Núcleo WASM del motor de compatibilidad | GPL-2.0-or-later |

> **ffmpeg.wasm** se sirve sin modificar como archivo aparte (`/vendor/ffmpeg-core/`) y solo se descarga cuando el navegador no puede convertir un archivo con sus propios códecs. Su núcleo es GPL-2.0-or-later: el código fuente está en [github.com/ffmpegwasm/ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm) (versión 0.12.10) y en [ffmpeg.org](https://ffmpeg.org).

> **SheetJS** se instala desde su sitio oficial (cdn.sheetjs.com), porque las versiones corregidas (CVE-2023-30533 y ReDoS) no están en npm. Como npm no verifica ese origen, `scripts/copy-vendor.mjs` comprueba el **SHA-512** del archivo contra un hash fijado en el repo, y el build falla si no coincide.

libheif se carga como un módulo independiente y sin modificar, y solo cuando se convierte un HEIC.
