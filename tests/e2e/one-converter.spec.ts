import { test, expect } from "@playwright/test";
import { FIXTURES } from "../../src/lib/test-fixtures";
import { fixture, optionValues } from "./helpers";

const jpg = (name = "foto.jpg") => ({ name, mimeType: "image/jpeg", buffer: Buffer.from(FIXTURES.jpeg_64x48, "base64") });

test.describe("One converter for every file", () => {
  test("choosing the type leaves only the formats it can become", async ({ page }) => {
    await page.goto("/");
    const from = page.getByTestId("convert-from"), to = page.getByTestId("convert-to");
    await from.selectOption("audio:wav");
    expect(await optionValues(to)).toEqual(["mp3", "m4a", "ogg", "flac"]);
    await from.selectOption("document:docx");
    expect(await optionValues(to)).toEqual(["docx-html", "docx-txt"]);
    await from.selectOption("image:heic");
    await expect(to).toHaveValue("jpeg");
    expect(await optionValues(to)).not.toContain("mp4");
  });

  // macOS draws the native menu with the font size of the <select>: a big one opens a giant list
  test("the menus open at a normal size, and the chosen option is shown", async ({ page }) => {
    await page.goto("/");
    for (const id of ["convert-from", "convert-to"]) {
      expect(await page.getByTestId(id).evaluate((el) => getComputedStyle(el).fontSize)).toBe("16px");
    }
    await page.getByTestId("convert-from").selectOption("image:heic");
    await expect(page.locator("span.font-display", { hasText: "HEIC (iPhone)" })).toBeVisible();
    await expect(page.locator("span.font-display", { hasText: /^JPG$/ })).toBeVisible();
  });

  test("a mixed list: each file offers its own valid formats, and all convert together", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("file-input").setInputFiles([jpg(), fixture("docs/tres-paginas.pdf"), fixture("docs/notas.md"), fixture("media/tono.wav")]);
    const items = page.getByTestId("file-item");
    await expect(page.locator('[data-testid="file-item"][data-status="ready"]')).toHaveCount(4, { timeout: 20_000 });
    expect(await optionValues(items.nth(1).getByTestId("file-output"))).toEqual(["pdf-png", "pdf-jpg", "pdf-txt", "join-pdf"]);
    expect(await optionValues(items.nth(3).getByTestId("file-output"))).toEqual(["mp3", "m4a", "ogg", "flac"]);

    // "PNG" reaches the photo and the PDF; the others cannot become PNG and stay as they were
    await page.getByTestId("convert-to").selectOption("png");
    await expect(items.nth(0).getByTestId("file-output")).toHaveValue("png");
    await expect(items.nth(1).getByTestId("file-output")).toHaveValue("pdf-png");
    await expect(items.nth(2).getByTestId("file-output")).toHaveValue("md-html");
    await expect(items.nth(3).getByTestId("file-output")).toHaveValue("mp3");

    await page.getByRole("button", { name: /^Convertir 4 archivos/ }).click();
    await expect(page.locator('[data-testid="file-item"][data-status="done"]')).toHaveCount(4, { timeout: 60_000 });
    await expect(page.getByRole("button", { name: /Descargar todo|ZIP/ })).toBeVisible();
  });

  test("the chosen format applies to files added later", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("convert-to").selectOption("avif");
    await page.getByTestId("file-input").setInputFiles(jpg());
    await expect(page.getByTestId("file-output")).toHaveValue("avif");
  });

  test("changing the format after converting asks to convert only that file again", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("file-input").setInputFiles([jpg("a.jpg"), jpg("b.jpg")]);
    await page.getByRole("button", { name: /^Convertir 2 archivos/ }).click();
    const items = page.getByTestId("file-item");
    await expect(items.nth(1)).toHaveAttribute("data-status", "done", { timeout: 30_000 });
    await expect(items.nth(0)).toHaveAttribute("data-status", "done", { timeout: 30_000 });
    await items.nth(1).getByTestId("file-output").selectOption("png");
    await expect(items.nth(0)).toHaveAttribute("data-status", "done");
    await page.getByRole("button", { name: /^Convertir 1 archivo a PNG/ }).click();
    await expect(items.nth(1)).toContainText("b.png");
  });
});
