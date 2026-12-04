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
| 1 | Imágenes: PNG, JPG, WebP, AVIF*, GIF, BMP, SVG, HEIC*; borrado de EXIF; descarga en ZIP | ✅ |
| 1b | HEIC en Chrome/Firefox y AVIF en todos los navegadores (WASM) | ⏳ |
| 2 | Documentos: PDF, DOCX→HTML, XLSX↔CSV, imágenes→PDF | ⏳ |
| 3 | Video y audio con ffmpeg.wasm | ⏳ |
| 4 | Endurecimiento: CSP con nonces, SRI, E2E completas | ⏳ |

\* AVIF y HEIC dependen del navegador hasta la Fase 1b.

## Flujo de trabajo
`feature/<nombre>` → PR → CI en verde + revisar el preview → merge a `main`.
Commits con Conventional Commits (`feat:`, `fix:`, `chore:`, `test:`).
