import { test, expect } from "@playwright/test";
import { FIXTURES } from "../../src/lib/test-fixtures";

// iPhone 15/16-sized screen
test.use({ viewport: { width: 390, height: 844 } });

const jpg = () => Buffer.from(FIXTURES.jpeg_64x48, "base64");

test.describe("Mobile view", () => {
  test("no horizontal scroll", async ({ page }) => {
    await page.goto("/");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("format and size share one row; quality goes below", async ({ page }) => {
    await page.goto("/");
    const format = await page.getByLabel("Formato de salida").boundingBox();
    const size = await page.getByLabel("Tamaño máximo").boundingBox();
    const quality = await page.getByLabel(/Calidad/).boundingBox();
    expect(format && size && quality).toBeTruthy();
    expect(Math.abs(format!.y - size!.y)).toBeLessThan(4); // same row
    expect(quality!.y).toBeGreaterThan(format!.y + format!.height); // below
  });

  test("the Convertir button stays visible even with a long list", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("file-input").setInputFiles(
      Array.from({ length: 8 }, (_, i) => ({ name: `foto-${i + 1}.jpg`, mimeType: "image/jpeg", buffer: jpg() })),
    );
    await expect(page.getByTestId("file-item")).toHaveCount(8);
    // Scroll to the end of the list: the sticky bar must stay on screen
    await page.getByTestId("file-item").last().scrollIntoViewIfNeeded();
    await expect(page.getByRole("button", { name: /Convertir 8 imágenes/ })).toBeInViewport();
  });

  test("the copy is adapted for touch (no 'drag' or Ctrl+V)", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Elige tus imágenes")).toBeVisible();
    await expect(page.getByText("Suelta tus imágenes aquí")).toBeHidden();
    await expect(page.getByText(/Ctrl\/⌘ \+ V/)).toBeHidden();
  });
});
