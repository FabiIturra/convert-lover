export const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Only safe link schemes: blocks javascript:, vbscript:, data:text/html, etc. */
export function safeUrl(href: string, allowDataImages = false): string {
  const h = href.trim();
  if (/^(https?:|mailto:|tel:|#|\/(?!\/)|\.\.?\/)/i.test(h)) return h;
  if (allowDataImages && /^data:image\/(png|jpe?g|gif|webp|avif|svg\+xml);/i.test(h)) return h;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(h)) return h; // relative path without a scheme
  return "#";
}

/** Complete HTML document (UTF-8, readable on screen and when printed) around a fragment. */
export function wrapHtml(title: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Convert Lover">
<title>${escapeHtml(title)}</title>
<style>
  body { font: 16px/1.6 system-ui, sans-serif; max-width: 48rem; margin: 2rem auto; padding: 0 1rem; color: #16130f; }
  img { max-width: 100%; height: auto; }
  table { border-collapse: collapse; margin: 1rem 0; }
  td, th { border: 1px solid #d9d0c1; padding: .4rem .6rem; vertical-align: top; }
  pre, code { font-family: ui-monospace, monospace; background: #f4efe6; }
  pre { padding: 1rem; overflow-x: auto; }
</style>
</head>
<body>
${body}
</body>
</html>
`;
}
