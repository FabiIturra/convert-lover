import { expect, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Playwright compiles specs as CommonJS (no "type": "module"), so import.meta is unavailable;
// it always runs from the repo root, where playwright.config.ts lives.
export const fixture = (path: string) => ({
  name: path.split("/").pop()!,
  mimeType: "application/octet-stream",
  buffer: readFileSync(join(process.cwd(), "tests", "fixtures", path)),
});

/** Reads the generated file straight from its blob: URL (it does not depend on the download event). */
export async function resultBytes(page: Page, scope: Locator): Promise<Buffer> {
  const href = await scope.getByRole("link", { name: "Descargar" }).getAttribute("href");
  expect(href).toMatch(/^blob:/);
  const arr = await page.evaluate(async (u) => Array.from(new Uint8Array(await (await fetch(u)).arrayBuffer())), href!);
  return Buffer.from(arr);
}

export const optionValues = (select: Locator) =>
  select.locator("option").evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value));

/** Opens one of the two main pickers ("De" / "A") and chooses a format. */
export async function pick(page: Page, picker: "convert-from" | "convert-to", value: string) {
  await page.getByTestId(picker).click();
  await page.getByTestId(`${picker}-panel`).locator(`[role=option][data-value="${value}"]`).click();
  await expect(page.getByTestId(`${picker}-panel`)).toHaveCount(0);
}

/** What a main picker offers right now. */
export async function pickerValues(page: Page, picker: "convert-from" | "convert-to"): Promise<string[]> {
  await page.getByTestId(picker).click();
  const values = await page.getByTestId(`${picker}-panel`).getByRole("option").evaluateAll((o) => o.map((x) => (x as HTMLElement).dataset.value!));
  await page.keyboard.press("Escape");
  return values;
}

/** Adds one file, picks its output and converts. If it fails, shows the app's message and the console. */
export async function convertOne(page: Page, path: string, output?: string, timeout = 30_000): Promise<Locator> {
  const consoleErrors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
  page.on("pageerror", (e) => consoleErrors.push(String(e)));
  await page.goto("/");
  await page.getByTestId("file-input").setInputFiles(fixture(path));
  const item = page.getByTestId("file-item");
  await expect(item).toHaveAttribute("data-status", "ready", { timeout: 20_000 });
  if (output) await item.getByTestId("file-output").selectOption(output);
  await page.getByRole("button", { name: /^Convertir 1 archivo/ }).click();
  await expect(item).toHaveAttribute("data-status", /^(done|error)$/, { timeout });
  if ((await item.getAttribute("data-status")) === "error") {
    throw new Error(`Conversion failed: ${await item.innerText()}\nConsole: ${consoleErrors.join(" | ") || "(none)"}`);
  }
  return item;
}
