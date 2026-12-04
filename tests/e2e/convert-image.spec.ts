import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { FIXTURES } from "../../src/lib/test-fixtures";

const png = (key: keyof typeof FIXTURES) => Buffer.from(FIXTURES[key], "base64");

test.describe("Image conversion", () => {
  test("converts PNG → JPG in the browser and downloads it with the right name", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("file-input").setInputFiles({
      name: "prueba transparente.png",
      mimeType: "image/png",
      buffer: png("png_8x6_alpha"),
    });

    await page.getByLabel("Formato de salida").selectOption("jpeg");
    await page.getByRole("button", { name: /Convertir 1 imagen a JPG/ }).click();

    const item = page.getByTestId("file-item");
    await expect(item).toHaveAttribute("data-status", "done");
    await expect(item).toContainText("8×6");

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      item.getByRole("link", { name: "Descargar" }).click(),
    ]);
    // Playwright+WebKit turns spaces into "_" in the suggested name (real Safari keeps them)
    expect(download.suggestedFilename()).toMatch(/^prueba[ _]transparente\.jpg$/);
    const bytes = await readFile(await download.path());
    expect([...bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]); // real JPEG
  });

  test("never upscales images already under the maximum size", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("file-input").setInputFiles({
      name: "grande.jpg",
      mimeType: "image/jpeg",
      buffer: png("jpeg_prog_300x200"),
    });
    await page.getByLabel("Formato de salida").selectOption("png");
    await page.getByLabel("Tamaño máximo").selectOption({ label: "Miniatura · 512 px" });
    await page.getByRole("button", { name: /Convertir/ }).click();
    // 300×200 is under 512: never upscaled
    await expect(page.getByTestId("file-item")).toContainText("300×200");
  });

  // Chrome and Firefox do not encode AVIF natively, and Safari does not encode WebP:
  // these two tests exercise the jSquash (WASM) path in whichever browser lacks support.
  // GIF, BMP and SVG use our own encoders (custom-encoders.ts).
  for (const [format, label, brand] of [
    ["avif", "AVIF", "ftyp"],
    ["webp", "WebP", "RIFF"],
    ["gif", "GIF", "GIF89a"],
    ["bmp", "BMP", "BM"],
    ["svg-trace", "SVG vectorizado", "<svg"],
    ["svg-embed", "SVG con imagen", "data:image/png;base64,"],
  ] as const) {
    test(`generates real ${label} in every browser`, async ({ page }) => {
      await page.goto("/");
      await page.getByTestId("file-input").setInputFiles({
        name: "foto.jpg",
        mimeType: "image/jpeg",
        buffer: png("jpeg_64x48"),
      });
      await page.getByLabel("Formato de salida").selectOption(format);
      await page.getByRole("button", { name: new RegExp(`Convertir 1 imagen a ${label}`) }).click();
      const item = page.getByTestId("file-item");
      await expect(item).toHaveAttribute("data-status", "done", { timeout: 30_000 });

      // We read the generated file straight from the page (its blob: URL) instead of the download
      // event: Firefox's test profile does not fire it for AVIF/WebP. This validates exactly what the converter produced.
      const href = await item.getByRole("link", { name: "Descargar" }).getAttribute("href");
      expect(href).toMatch(/^blob:/);
      const head = await page.evaluate(async (url) => {
        const buf = await (await fetch(url)).arrayBuffer();
        return Array.from(new Uint8Array(buf).slice(0, 400)); // enough for the start of an SVG
      }, href!);
      const header = Buffer.from(head).toString("latin1");
      expect(header).toContain(brand);
      if (format === "avif") expect(header).toContain("avif");
      if (format === "webp") expect(header).toContain("WEBP");
      if (format.startsWith("svg")) expect(await item.textContent()).toContain(".svg");
    });
  }

  test("HEIC appears as unavailable and points to AVIF", async ({ page }) => {
    await page.goto("/");
    const heic = page.getByRole("option", { name: "HEIC → usa AVIF" });
    await expect(heic).toBeDisabled();
    await page.getByLabel("Formato de salida").selectOption("avif");
    await expect(page.getByText(/¿Buscabas HEIC\? AVIF/)).toBeVisible();
  });

  test("rejects a renamed executable even though it is called .png", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("file-input").setInputFiles({
      name: "foto.png",
      mimeType: "image/png",
      buffer: Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]),
    });
    await page.getByRole("button", { name: /Convertir/ }).click();
    const item = page.getByTestId("file-item");
    await expect(item).toHaveAttribute("data-status", "error");
    await expect(item).toContainText("No es una imagen compatible");
  });
});
