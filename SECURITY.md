# Política de seguridad: Convert Lover

## Modelo de privacidad
Todas las conversiones se hacen **en el navegador del usuario** (WebAssembly + Web Workers).
- Ningún archivo se sube a un servidor ni se guarda.
- No hay cookies de seguimiento ni analítica de terceros.
- Los binarios WASM se sirven desde el mismo dominio (no hay CDN externo).

## Controles implementados
| Control | Dónde |
|---|---|
| CSP estricta (`default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`) | `src/lib/csp.ts` |
| Scripts: solo de nuestro dominio o con el **nonce** de esa visita; sin `'unsafe-inline'` ni `'unsafe-eval'` | `src/proxy.ts` (páginas), `next.config.ts` (archivos estáticos y workers) |
| Aislamiento cross-origin (COOP/COEP/CORP) | `next.config.ts` |
| Validación del formato real por magic bytes, sin confiar en la extensión | `src/lib/detect-format.ts` |
| Límites por archivo (200 MB, 50 MP), revisados leyendo el header **antes** de decodificar | `src/lib/image-converter.ts` → `inspectFile` |
| Conversión en Web Workers aislados; si uno se cae, se reemplaza | `src/workers/image.worker.ts`, `ImageConverter` |
| SVG rasterizado vía `<img>`: en ese modo el navegador no ejecuta scripts ni carga recursos externos | `rasterizeSvg` |
| Borrado de metadatos (EXIF, GPS, cámara): toda imagen se re-codifica desde píxeles | worker |
| Códecs WASM (libheif, jSquash) servidos desde el mismo dominio, en su versión compilada **sin `eval`** (el CSP sigue sin `unsafe-eval`) | `decodeHeic`, `wasm-encoders.ts` |
| `nosniff`, `no-referrer`, Permissions-Policy, HSTS | `next.config.ts` |
| Auditoría de dependencias (`npm audit`) y Dependabot | CI y `.github/dependabot.yml` |
| Análisis estático de código (CodeQL) | GitHub → Code security |

## Documentos
| Control | Dónde |
|---|---|
| Tipo de documento por contenido (magic bytes + índice del ZIP), no por extensión | `src/lib/doc-detect.ts` |
| Anti zip-bomb: se lee el índice del ZIP **antes** de descomprimir (≤512 MB descomprimido, ratio ≤200×) | `src/lib/zip-inspect.ts` |
| Límites: 100 MB por documento, 300 páginas por PDF, 40 MP por página renderizada | `src/lib/doc-formats.ts` |
| SheetJS 0.20.3 (corrige CVE-2023-30533 y ReDoS) con verificación SHA-512 en el build | `scripts/copy-vendor.mjs` |
| pdf.js sin formularios XFA; los PDF con contraseña se rechazan con un mensaje claro | `src/lib/pdf-tools.ts` |
| Markdown → HTML: el HTML crudo se escapa, y los links `javascript:` se neutralizan | `src/workers/doc.worker.ts`, `src/lib/html-doc.ts` |
| Conversión en un worker separado; si se cae por falta de memoria, se recrea | `src/lib/doc-client.ts` |

## Video y audio
| Control | Dónde |
|---|---|
| Contenedor detectado por magic bytes (MP4/MOV, WebM/MKV, AVI, WAV, MP3, OGG, FLAC, AAC, WMV, FLV, MPEG-TS), no por extensión | `src/lib/media-detect.ts` |
| Límites: 2 GB con el motor del navegador (lee el archivo por partes) y 1 GB con el de compatibilidad (la salida vive en la memoria WASM de 32 bits) | `src/lib/media-formats.ts` |
| Conversión en un worker separado (Mediabunny + WebCodecs); si se cae por memoria, se recrea | `src/lib/media-client.ts`, `src/workers/media.worker.ts` |
| ffmpeg.wasm servido desde el mismo dominio, sin CDN, y descargado solo si hace falta; la entrada se monta con WORKERFS (no se copia a la memoria WASM) | `scripts/copy-vendor.mjs`, `src/lib/ffmpeg-fallback.ts` |
| Los metadatos del original (título, autor, GPS de cámaras y teléfonos) no se copian, en ninguno de los dos motores (`tags: {}` / `-map_metadata -1`) | `src/workers/media.worker.ts`, `src/lib/media-formats.ts` |
| Cancelar detiene de verdad el trabajo: cancela la conversión de Mediabunny o termina el worker de ffmpeg | `src/lib/media-client.ts` |

## Decisiones
- **Sin SRI en los binarios WASM:** se sirven desde el mismo dominio y en el mismo despliegue que el código que los carga; quien pudiera alterar uno podría alterar también su hash. Lo que viene de fuera de npm (SheetJS) sí se verifica con SHA-512 en el build.
- `style-src` mantiene `'unsafe-inline'`: las barras de progreso usan estilos en línea, y no permite ejecutar código.

## Reportar una vulnerabilidad
Abre un *Security Advisory* privado en el repositorio de GitHub. No uses un issue público.
