import { test, expect } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { listZipEntries } from "../../src/lib/zip-inspect";
import { FIXTURES } from "../../src/lib/test-fixtures";
import { convertOne as convert, fixture as file, resultBytes } from "./helpers";
import type { Page } from "@playwright/test";

// Real files: python-docx, openpyxl, reportlab and LibreOffice (see tests/fixtures/docs)
const fixture = (name: string) => file(`docs/${name}`);
const convertOne = (page: Page, name: string, output?: string) => convert(page, `docs/${name}`, output);
const zipNames = async (buf: Buffer) =>
  (await listZipEntries(buf.length, async (a, b) => new Uint8Array(buf.subarray(a, b)))).map((e) => e.name);
const pdfPages = async (buf: Buffer) => (await PDFDocument.load(buf)).getPageCount();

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

  test("PDFs and images into one PDF, in the list order", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("file-input").setInputFiles([
      fixture("tres-paginas.pdf"),
      fixture("una-pagina.pdf"),
      { name: "a.png", mimeType: "image/png", buffer: Buffer.from(FIXTURES.png_37x21, "base64") },
    ]);
    await expect(page.locator('[data-testid="file-item"][data-status="ready"]')).toHaveCount(3);
    await page.getByTestId("convert-to").selectOption("join-pdf");
    await page.getByLabel("Hoja del PDF").selectOption("letter");
    await page.getByRole("button", { name: "Subir a.png" }).click();
    await page.getByRole("button", { name: "Subir a.png" }).click();
    await page.getByRole("button", { name: /^Convertir 3 archivos a un solo PDF/ }).click();
    const result = page.getByTestId("joined-result");
    await expect(result).toContainText("unidos.pdf", { timeout: 30_000 });
    const doc = await PDFDocument.load(await resultBytes(page, result));
    expect(doc.getPageCount()).toBe(5);
    // The image was moved to the first place: a landscape Letter page (792 pt wide)
    expect(Math.round(doc.getPage(0).getWidth())).toBe(792);

    // Changing one file undoes the joined PDF: it would no longer match the list
    await page.getByRole("button", { name: "Quitar a.png" }).click();
    await expect(result).toHaveCount(0);
  });

  test("a single file cannot be joined: it says what is missing", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("file-input").setInputFiles(fixture("una-pagina.pdf"));
    await page.getByTestId("file-output").selectOption("join-pdf");
    await expect(page.getByText(/agrega al menos otro PDF o imagen/)).toBeVisible();
    await expect(page.getByRole("button", { name: /^Convertir/ })).toBeDisabled();
  });

  test("image → its own PDF", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("file-input").setInputFiles({ name: "b.jpg", mimeType: "image/jpeg", buffer: Buffer.from(FIXTURES.jpeg_64x48, "base64") });
    const item = page.getByTestId("file-item");
    await item.getByTestId("file-output").selectOption("to-pdf");
    await page.getByRole("button", { name: /^Convertir 1 archivo a PDF/ }).click();
    await expect(item).toHaveAttribute("data-status", "done", { timeout: 30_000 });
    await expect(item).toContainText("b.pdf");
    expect(await pdfPages(await resultBytes(page, item))).toBe(1);
  });

  test("rejects a zip bomb and unsupported formats with a clear message", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("file-input").setInputFiles([fixture("bomba.docx"), fixture("presentacion.pptx")]);
    const items = page.getByTestId("file-item");
    await expect(items.nth(0)).toHaveAttribute("data-status", "error");
    await expect(items.nth(0)).toContainText("zip bomb");
    await expect(items.nth(1)).toContainText("PPTX");
  });
});
