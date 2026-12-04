import { test, expect, devices, type Page } from "@playwright/test";
import { FIXTURES } from "../../src/lib/test-fixtures";

const jpg = () => Buffer.from(FIXTURES.jpeg_64x48, "base64");

/** Representative screens, from the narrowest phone to a large desktop. */
const VIEWPORTS = [
  { name: "Galaxy Fold", width: 280, height: 653 },
  { name: "iPhone SE", width: 320, height: 568 },
  { name: "iPhone 15", width: 390, height: 844 },
  { name: "iPhone Pro Max", width: 430, height: 932 },
  { name: "phone landscape", width: 844, height: 390 },
  { name: "iPad mini", width: 744, height: 1133 },
  { name: "iPad landscape", width: 1024, height: 768 },
  { name: "laptop", width: 1440, height: 900 },
  { name: "Full HD", width: 1920, height: 1080 },
] as const;

const MIN_TARGET = 44; // px, Apple HIG / WCAG 2.5.5

async function addFiles(page: Page, n: number) {
  await page.getByTestId("file-input").setInputFiles(
    Array.from({ length: n }, (_, i) => ({ name: `IMG_20261204_${i + 1}.jpg`, mimeType: "image/jpeg", buffer: jpg() })),
  );
  await expect(page.getByTestId("file-item")).toHaveCount(n);
}

for (const vp of VIEWPORTS) {
  test.describe(`${vp.name} (${vp.width}×${vp.height})`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test("no horizontal scroll and 44 px touch targets", async ({ page }) => {
      await page.goto("/");
      await addFiles(page, 3);
      await page.getByRole("button", { name: /^Convertir 3 imágenes/ }).click();
      await expect(page.locator('[data-testid="file-item"][data-status="done"]')).toHaveCount(3);

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, "horizontal scroll").toBeLessThanOrEqual(0);

      // Every visible control in the converter (inline links inside a paragraph are left out)
      const small = await page.evaluate((min) => {
        const out: string[] = [];
        for (const el of document.querySelectorAll<HTMLElement>("main section button, main section a, main section select")) {
          if (el.closest("p")) continue;
          const r = el.getBoundingClientRect();
          if (!r.width || getComputedStyle(el).visibility === "hidden") continue;
          if (Math.min(r.width, r.height) < min) out.push(`${el.getAttribute("aria-label") ?? el.textContent?.trim()} ${Math.round(r.width)}×${Math.round(r.height)}`);
        }
        return out;
      }, MIN_TARGET);
      expect(small, "controls under 44 px").toEqual([]);
    });

    test("options layout fits the width", async ({ page }) => {
      await page.goto("/");
      const format = (await page.getByLabel("Formato de salida").boundingBox())!;
      const size = (await page.getByLabel("Tamaño máximo").boundingBox())!;
      if (vp.width < 360) {
        expect(size.y, "stacked on very narrow screens").toBeGreaterThan(format.y + format.height);
      } else {
        expect(Math.abs(format.y - size.y), "format and size on the same row").toBeLessThan(4);
      }
    });

    if (vp.width < 640) {
      test("the Convertir button stays visible with a long list", async ({ page }) => {
        await page.goto("/");
        await addFiles(page, 8);
        await page.getByTestId("file-item").last().scrollIntoViewIfNeeded();
        await expect(page.getByRole("button", { name: /^Convertir 8 imágenes/ })).toBeInViewport();
      });
    }
  });
}

// The copy depends on the POINTER TYPE (finger or mouse), not the width: a touch iPad
// should say "Elige", and a laptop with a mouse "Suelta… Ctrl/⌘+V".
// Only Chromium emulates `pointer: coarse` faithfully with hasTouch.
test.describe("Copy by pointer type", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "pointer:coarse emulation only in Chromium");

  test.describe("touch device (iPad)", () => {
    // iPad Mini profile without changing the browser (defaultBrowserType cannot be set inside a describe)
    test.use({ viewport: devices["iPad Mini"].viewport, userAgent: devices["iPad Mini"].userAgent, hasTouch: true, isMobile: true });
    test("shows the touch copy", async ({ page }) => {
      await page.goto("/");
      await expect(page.getByText("Elige tus imágenes")).toBeVisible();
      await expect(page.getByText("Suelta tus imágenes aquí")).toBeHidden();
      await expect(page.getByText(/Ctrl\/⌘ \+ V/)).toBeHidden();
    });
  });

  test.describe("mouse (laptop)", () => {
    test.use({ viewport: { width: 1440, height: 900 }, hasTouch: false });
    test("shows the drag and paste copy", async ({ page }) => {
      await page.goto("/");
      await expect(page.getByText("Suelta tus imágenes aquí")).toBeVisible();
      await expect(page.getByText(/Ctrl\/⌘ \+ V/)).toBeVisible();
    });
  });
});
