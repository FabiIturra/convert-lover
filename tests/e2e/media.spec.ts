import { test, expect, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { detectContainer } from "../../src/lib/media-detect";

// Real files generated with ffmpeg (tests/fixtures/media). Playwright compiles specs as CommonJS:
// no import.meta, and it always runs from the repo root.
const dir = join(process.cwd(), "tests", "fixtures", "media");
const fixture = (name: string) => ({ name, mimeType: "application/octet-stream", buffer: readFileSync(join(dir, name)) });

/** ISO BMFF with a video track: a "hdlr" box whose handler type is "vide". */
function hasVideoTrack(b: Uint8Array): boolean {
  const s = Buffer.from(b).toString("latin1");
  for (let i = s.indexOf("hdlr"); i !== -1; i = s.indexOf("hdlr", i + 4)) if (s.slice(i + 12, i + 16) === "vide") return true;
  return false;
}

/** Reads the generated file straight from its blob: URL (it does not depend on the download event). */
async function resultBytes(page: Page, scope: Locator): Promise<Uint8Array> {
  const href = await scope.getByRole("link", { name: "Descargar" }).getAttribute("href");
  expect(href).toMatch(/^blob:/);
  const arr = await page.evaluate(async (u) => Array.from(new Uint8Array(await (await fetch(u)).arrayBuffer())), href!);
  return new Uint8Array(arr);
}

/**
 * Converts one file and returns the result item. The browser engine is used when it can; if the
 * browser lacks a codec (e.g. WebKit on Linux in CI), the compatibility engine kicks in, which is
 * slower: hence the generous timeouts. Either way the output must be valid.
 */
async function convertOne(page: Page, file: string, output: string) {
  const consoleErrors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
  page.on("pageerror", (e) => consoleErrors.push(String(e)));
  await page.goto("/#medios");
  await page.getByTestId("media-input").setInputFiles(fixture(file));
  const item = page.getByTestId("media-item");
  await expect(item).toHaveAttribute("data-status", "ready", { timeout: 20_000 });
  await item.getByTestId("media-output").selectOption(output);
  await page.getByRole("button", { name: /^Convertir 1 archivo/ }).click();
  await expect(item).toHaveAttribute("data-status", /^(done|error)$/, { timeout: 150_000 });
  if ((await item.getAttribute("data-status")) === "error") {
    throw new Error(`Conversion failed: ${await item.innerText()}\nConsole: ${consoleErrors.join(" | ") || "(none)"}`);
  }
  return item;
}

test.describe("Video y audio", () => {
  test.describe.configure({ timeout: 180_000 });

  test("the #medios tab opens the media converter", async ({ page }) => {
    await page.goto("/#medios");
    await expect(page.getByRole("tab", { name: "Video y audio" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("media-input")).toBeAttached();
  });

  // [input, output, expected container of the result]
  for (const [input, output, container] of [
    ["clip.mp4", "webm", "webm"],
    ["clip.webm", "mp4", "mp4"],
    ["clip.mov", "mkv", "mkv"],
    ["clip.mp4", "mp3", "mp3"], // extract audio
    ["clip.mkv", "wav", "wav"], // extract audio
    ["tono.wav", "flac", "flac"],
    ["tono.mp3", "ogg", "ogg"],
    ["tono.flac", "m4a", "m4a"],
  ] as const) {
    test(`${input} → ${output.toUpperCase()}`, async ({ page }) => {
      const item = await convertOne(page, input, output);
      const bytes = await resultBytes(page, item);
      expect(bytes.length).toBeGreaterThan(1000);
      if (container === "m4a") {
        // An .m4a is AAC inside MP4: the major brand may be "M4A " or the generic "isom" (Mediabunny,
        // ffmpeg's mp4 muxer); what matters is that it is ISO BMFF with audio and no video track
        expect(["m4a", "mp4"]).toContain(detectContainer(bytes));
        expect(hasVideoTrack(bytes)).toBe(false);
      } else {
        expect(detectContainer(bytes)).toBe(container);
      }
      await expect(item).toContainText(`.${output}`);
    });
  }

  test("WMV (which the browser cannot read) goes through the compatibility engine to MP4", async ({ page }) => {
    const item = await convertOne(page, "clip.wmv", "mp4");
    await expect(item).toHaveAttribute("data-engine", "compatibilidad");
    await expect(item).toContainText("motor de compatibilidad");
    expect(detectContainer(await resultBytes(page, item))).toBe("mp4");
  });

  test("a video offers video and audio outputs; an audio file only audio", async ({ page }) => {
    await page.goto("/#medios");
    await page.getByTestId("media-input").setInputFiles([fixture("clip.mp4"), fixture("tono.mp3")]);
    const items = page.getByTestId("media-item");
    await expect(items.nth(0)).toHaveAttribute("data-status", "ready", { timeout: 20_000 });
    await expect(items.nth(1)).toHaveAttribute("data-status", "ready", { timeout: 20_000 });
    const videoOpts = await items.nth(0).getByTestId("media-output").locator("option").evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value));
    const audioOpts = await items.nth(1).getByTestId("media-output").locator("option").evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value));
    expect(videoOpts).toEqual(["mp4", "webm", "mov", "mkv", "mp3", "m4a", "wav", "ogg", "flac"]);
    expect(audioOpts).toEqual(["mp3", "m4a", "wav", "ogg", "flac"]);
    // The resolution option only makes sense when something keeps the video
    await expect(page.getByLabel(/Resolución/)).toBeVisible();
    await items.nth(0).getByTestId("media-output").selectOption("mp3");
    await expect(page.getByLabel(/Resolución/)).toHaveCount(0);
  });

  test("rejects a text file disguised as .mp4", async ({ page }) => {
    await page.goto("/#medios");
    await page.getByTestId("media-input").setInputFiles(fixture("falso.mp4"));
    const item = page.getByTestId("media-item");
    await expect(item).toHaveAttribute("data-status", "error");
    await expect(item).toContainText("No es un archivo de video o audio");
  });
});
