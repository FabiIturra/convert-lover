import { test, expect } from "@playwright/test";
import { FIXTURES } from "../../src/lib/test-fixtures";
import { fixture, optionValues, pick, pickerValues } from "./helpers";

const jpg = (name = "foto.jpg") => ({ name, mimeType: "image/jpeg", buffer: Buffer.from(FIXTURES.jpeg_64x48, "base64") });

test.describe("One converter for every file", () => {
  test("choosing the type leaves only the formats it can become", async ({ page }) => {
    await page.goto("/");
    await pick(page, "convert-from", "audio:wav");
    expect(await pickerValues(page, "convert-to")).toEqual(["mp3", "m4a", "ogg", "flac"]);
    await pick(page, "convert-from", "document:docx");
    expect(await pickerValues(page, "convert-to")).toEqual(["docx-html", "docx-txt"]);
    await pick(page, "convert-from", "image:heic");
    await expect(page.getByTestId("convert-to")).toHaveAttribute("data-value", "jpeg");
    expect(await pickerValues(page, "convert-to")).not.toContain("mp4");
  });

  // The native menu of macOS was a column of 30+ formats that covered the page and ran off the window
  for (const [name, width, height] of [["side pane of the Claude app", 419, 600], ["small window", 620, 780], ["laptop", 1440, 900], ["short window", 1100, 620]] as const) {
    test(`the format panel fits the ${name}, without scrolling inside`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto("/");
      await page.getByTestId("convert-from").click();
      const panel = page.getByTestId("convert-from-panel");
      await expect(panel).toBeInViewport({ ratio: 1 });
      const { inner, visible } = await panel.evaluate((el) => ({ inner: el.scrollHeight, visible: el.clientHeight }));
      expect(inner).toBeLessThanOrEqual(visible);
      await page.mouse.click(5, 5); // clicking outside closes it
      await expect(panel).toHaveCount(0);
    });
  }

  test("the picker works with the keyboard", async ({ page }) => {
    await page.goto("/");
    const from = page.getByTestId("convert-from");
    await from.focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("w"); // WebP
    await page.keyboard.press("ArrowRight"); // AVIF
    await page.keyboard.press("Enter");
    await expect(from).toHaveAttribute("data-value", "image:avif");
    await expect(from).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("convert-from-panel")).toHaveCount(0);
    await expect(from).toBeFocused();
  });

  test("a mixed list: each file offers its own valid formats, and all convert together", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("file-input").setInputFiles([jpg(), fixture("docs/tres-paginas.pdf"), fixture("docs/notas.md"), fixture("media/tono.wav")]);
    const items = page.getByTestId("file-item");
    await expect(page.locator('[data-testid="file-item"][data-status="ready"]')).toHaveCount(4, { timeout: 20_000 });
    expect(await optionValues(items.nth(1).getByTestId("file-output"))).toEqual(["pdf-png", "pdf-jpg", "pdf-txt", "join-pdf"]);
    expect(await optionValues(items.nth(3).getByTestId("file-output"))).toEqual(["mp3", "m4a", "ogg", "flac"]);

    // "PNG" reaches the photo and the PDF; the others cannot become PNG and stay as they were
    await pick(page, "convert-to", "png");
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
    await pick(page, "convert-to", "avif");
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
