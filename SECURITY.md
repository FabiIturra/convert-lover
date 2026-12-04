# Política de seguridad: Convert Lover

## Modelo de privacidad
Todas las conversiones se hacen **en el navegador del usuario** (WebAssembly + Web Workers).
- Ningún archivo se sube a un servidor ni se guarda.
- No hay cookies de seguimiento ni analítica de terceros.
- Los binarios WASM se sirven desde el mismo dominio (no hay CDN externo).

## Controles implementados
| Control | Dónde |
|---|---|
| CSP estricta (`default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`) | `next.config.ts` |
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

## Pendiente por fase
- Fase 4: CSP con nonces (quitar `'unsafe-inline'`) y SRI en los binarios WASM.

## Reportar una vulnerabilidad
Abre un *Security Advisory* privado en el repositorio de GitHub. No uses un issue público.
