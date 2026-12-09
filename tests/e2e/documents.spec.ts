import { test, expect, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { listZipEntries } from "../../src/lib/zip-inspect";
import { FIXTURES } from "../../src/lib/test-fixtures";

// Real files: python-docx, openpyxl, reportlab and LibreOffice (see tests/fixtures/docs)
// Playwright compiles specs as CommonJS (no "type": "module"), so import.meta is unavailable;
// it always runs from the repo root, where playwright.config.ts lives.
const dir = join(process.cwd(), "tests", "fixtures", "docs");
const fixture = (name: string) => ({ name, mimeType: "application/octet-stream", buffer: readFileSync(join(dir, name)) });

/** Reads the generated file straight from its blob: URL (it does not depend on the download event). */
async function resultBytes(page: Page, scope: Locator): Promise<Buffer> {
  const href = await scope.getByRole("link", { name: "Descargar" }).getAttribute("href");
  expect(href).toMatch(/^blob:/);
  const arr = await page.evaluate(async (u) => Array.from(new Uint8Array(await (await fetch(u)).arrayBuffer())), href!);
  return Buffer.from(arr);
}
const zipNames = async (buf: Buffer) =>
  (await listZipEntries(buf.length, async (a, b) => new Uint8Array(buf.subarray(a, b)))).map((e) => e.name);
const pdfPages = async (buf: Buffer) => (await PDFDocument.load(buf)).getPageCount();

async function convertOne(page: Page, file: string, output?: string) {
  // If the conversion fails, show the app's message and the console errors instead of a bare timeout
  const consoleErrors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
  page.on("pageerror", (e) => consoleErrors.push(String(e)));
  await page.goto("/#documentos");
  await page.getByTestId("doc-input").setInputFiles(fixture(file));
  const item = page.getByTestId("doc-item");
  await expect(item).toHaveAttribute("data-status", "ready");
  if (output) await item.getByTestId("doc-output").selectOption(output);
  await page.getByRole("button", { name: /^Convertir 1 archivo/ }).click();
  await expect(item).toHaveAttribute("data-status", /^(done|error)$/, { timeout: 30_000 });
  if ((await item.getAttribute("data-status")) === "error") {
    throw new Error(`Conversion failed: ${await item.innerText()}\nConsole: ${consoleErrors.join(" | ") || "(none)"}`);
  }
  return item;
}

test.describe("Documents", () => {
  test("Word → HTML keeps heading, bold and accents", async ({ page }) => {
    const item = await convertOne(page, "informe.docx", "docx-html");
    const html = (await resultBytes(page, item)).toString("utf8");
    expect(html).toContain("<h1>Informe de prueba</h1>");
    expect(html).toContain("<strong>negrita</strong>");
    expect(html).toContain("ñandú");
    expect(html).toContain("<table>");
  });

  test("Word → TXT", async ({ page }) => {
    const item = await convertOne(page, "informe.docx", "docx-txt");
    expect((await resultBytes(page, item)).toString("utf8")).toContain("Informe de prueba");
  });

  test("Excel with 2 sheets → CSV generates a ZIP with one CSV per sheet", async ({ page }) => {
    const item = await convertOne(page, "libro.xlsx", "sheet-csv");
    const names = await zipNames(await resultBytes(page, item));
    expect(names.sort()).toEqual(["libro - Clientes.csv", "libro - Ventas.csv"]);
  });

  test("Old Excel (XLS) → XLSX", async ({ page }) => {
    const item = await convertOne(page, "libro.xls", "sheet-xlsx");
    expect(await zipNames(await resultBytes(page, item))).toContain("xl/workbook.xml");
  });

  test("OpenDocument (ODS) → JSON keeps values and accents", async ({ page }) => {
    const item = await convertOne(page, "libro.ods", "sheet-json");
    const json = JSON.parse((await resultBytes(page, item)).toString("utf8"));
    expect(json.Ventas[0]).toMatchObject({ Producto: "Café", Cantidad: 3, Precio: 2500 });
    expect(json.Clientes[0]).toMatchObject({ Nombre: "Fabián", Comuna: "Quilicura" });
  });

  test("CSV → JSON respects quoted fields with commas", async ({ page }) => {
    const item = await convertOne(page, "datos.csv", "sheet-json");
    const rows = JSON.parse((await resultBytes(page, item)).toString("utf8"));
    expect(rows[1]).toMatchObject({ nombre: "Pérez, Ana", ciudad: "Santiago" });
  });

  test("CSV → Excel", async ({ page }) => {
    const item = await convertOne(page, "datos.csv", "sheet-xlsx");
    expect(await zipNames(await resultBytes(page, item))).toContain("xl/workbook.xml");
  });

  test("Markdown → HTML escapes embedded scripts", async ({ page }) => {
    const item = await convertOne(page, "notas.md");
    const html = (await resultBytes(page, item)).toString("utf8");
    expect(html).toContain("<strong>negrita</strong>");
    expect(html).toContain('<a href="https://example.com">un link</a>');
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>alert");
  });

  test("3-page PDF → PNG: a ZIP with 3 images", async ({ page }) => {
    const item = await convertOne(page, "tres-paginas.pdf", "pdf-png");
    const names = await zipNames(await resultBytes(page, item));
    expect(names).toEqual(["tres-paginas - página 1.png", "tres-paginas - página 2.png", "tres-paginas - página 3.png"]);
  });

  test("PDF → text, page by page", async ({ page }) => {
    const item = await convertOne(page, "tres-paginas.pdf", "pdf-txt");
    const txt = (await resultBytes(page, item)).toString("utf8");
    expect(txt).toContain("Pagina 2 de 3");
    expect(txt).toContain("— Página 3 —");
  });

  test("merges 2 PDFs (3 + 1 pages) in the list order", async ({ page }) => {
    await page.goto("/#documentos");
    await page.getByRole("radio", { name: /Unir PDFs/ }).click();
    await page.getByTestId("doc-input").setInputFiles([fixture("tres-paginas.pdf"), fixture("una-pagina.pdf")]);
    await expect(page.locator('[data-testid="doc-item"][data-status="ready"]')).toHaveCount(2);
    await page.getByRole("button", { name: /^Unir 2 PDF/ }).click();
    const result = page.getByTestId("combined-result");
    await expect(result).toContainText("unidos.pdf", { timeout: 30_000 });
    expect(await pdfPages(await resultBytes(page, result))).toBe(4);
  });

  test("images → PDF: one page per image", async ({ page }) => {
    await page.goto("/#documentos");
    await page.getByRole("radio", { name: /Imágenes a PDF/ }).click();
    await page.getByTestId("doc-input").setInputFiles([
      { name: "a.png", mimeType: "image/png", buffer: Buffer.from(FIXTURES.png_37x21, "base64") },
      { name: "b.jpg", mimeType: "image/jpeg", buffer: Buffer.from(FIXTURES.jpeg_64x48, "base64") },
    ]);
    await expect(page.locator('[data-testid="doc-item"][data-status="ready"]')).toHaveCount(2);
    await page.getByRole("button", { name: /^Crear PDF con 2 imágenes/ }).click();
    const result = page.getByTestId("combined-result");
    await expect(result).toContainText("imagenes.pdf", { timeout: 30_000 });
    expect(await pdfPages(await resultBytes(page, result))).toBe(2);
  });

  test("rejects a zip bomb and unsupported formats with a clear message", async ({ page }) => {
    await page.goto("/#documentos");
    await page.getByTestId("doc-input").setInputFiles([fixture("bomba.docx"), fixture("presentacion.pptx")]);
    const items = page.getByTestId("doc-item");
    await expect(items.nth(0)).toHaveAttribute("data-status", "error");
    await expect(items.nth(0)).toContainText("zip bomb");
    await expect(items.nth(1)).toContainText("PPTX");
  });

  test("the tabs work with the keyboard and the URL", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("tab", { name: "Imágenes" })).toHaveAttribute("aria-selected", "true");
    await page.getByRole("tab", { name: "Imágenes" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Documentos" })).toHaveAttribute("aria-selected", "true");
    await expect(page).toHaveURL(/#documentos$/);
  });
});
