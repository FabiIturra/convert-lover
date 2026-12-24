import { test, expect, type Page } from "@playwright/test";
import { detectContainer } from "../../src/lib/media-detect";
import { convertOne as convert, fixture as file, resultBytes } from "./helpers";

// Real files generated with ffmpeg (tests/fixtures/media)
const fixture = (name: string) => file(`media/${name}`);

/**
 * The browser engine is used when it can; if the browser lacks a codec (e.g. WebKit on Linux in CI), the
 * compatibility engine kicks in, which is slower: hence the generous timeout. Either way the output must be valid.
 */
const convertOne = (page: Page, name: string, output: string) => convert(page, `media/${name}`, output, 150_000);

/** Plays the video on a canvas and reads the center of its three color patches. */
const patchColors = (page: Page, bytes: Buffer): Promise<number[][]> =>
  page.evaluate(async (data) => {
    const video = document.createElement("video");
    video.muted = true;
    video.src = URL.createObjectURL(new Blob([new Uint8Array(data)], { type: "video/webm" }));
    // "loadeddata" can fire before there is a frame to draw: wait until one is really on screen
    await new Promise<void>((ok, fail) => {
      video.requestVideoFrameCallback(() => ok());
      video.onerror = () => fail(new Error("the video does not load"));
      void video.play();
    });
    const ctx = Object.assign(document.createElement("canvas"), { width: 240, height: 120 }).getContext("2d")!;
    ctx.drawImage(video, 0, 0, 240, 120);
    return [40, 120, 200].map((x) => Array.from(ctx.getImageData(x, 60, 1, 1).data).slice(0, 3));
  }, Array.from(bytes));

/** ISO BMFF with a video track: a "hdlr" box whose handler type is "vide". */
function hasVideoTrack(b: Uint8Array): boolean {
  const s = Buffer.from(b).toString("latin1");
  for (let i = s.indexOf("hdlr"); i !== -1; i = s.indexOf("hdlr", i + 4)) if (s.slice(i + 12, i + 16) === "vide") return true;
  return false;
}

test.describe("Video y audio", () => {
  test.describe.configure({ timeout: 180_000 });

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

  // iPhones record HDR (HLG). Copying those pixels as if they were normal video washes the colors out:
  // the red patch, meant to be (200,60,40), would read (159,79,48).
  test("HDR video comes out with normal colors", async ({ page, browserName }) => {
    const item = await convertOne(page, "hdr-hlg.webm", "webm");
    await expect(item).toContainText("HDR ajustado a color normal");
    const bytes = await resultBytes(page, item);
    expect(detectContainer(bytes)).toBe("webm");
    test.skip(browserName !== "chromium", "reading pixels back from the video is only reliable in Chromium");
    const [red, gray, blue] = await patchColors(page, bytes);
    expect(red![0]! - red![1]!, `red ${red}`).toBeGreaterThan(110);
    expect(gray![1]!, `gray ${gray}`).toBeGreaterThan(95);
    expect(gray![1]!, `gray ${gray}`).toBeLessThan(150);
    expect(blue![2]! - blue![0]!, `blue ${blue}`).toBeGreaterThan(110);
  });

  test("iPhone MOV (HEVC, HDR, rotated) → MP4 keeps the video upright", async ({ page }) => {
    const item = await convertOne(page, "hdr-iphone.mov", "mp4");
    await expect(item).toContainText("HDR ajustado a color normal");
    expect(detectContainer(await resultBytes(page, item))).toBe("mp4");
    // The original is stored 240×120 with a 90° turn: re-adding the result must read it as 120×240
    const buffer = await resultBytes(page, item);
    await page.getByRole("button", { name: /^Vaciar/ }).click();
    await page.getByTestId("file-input").setInputFiles({ name: "resultado.mp4", mimeType: "video/mp4", buffer });
    await expect(page.getByTestId("file-item")).toContainText("120×240", { timeout: 20_000 });
    await expect(page.getByTestId("file-item")).not.toContainText("HDR");
  });

  test("the resolution setting only appears when something keeps the video", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("file-input").setInputFiles(fixture("clip.mp4"));
    const item = page.getByTestId("file-item");
    await expect(item).toHaveAttribute("data-status", "ready", { timeout: 20_000 });
    await item.getByTestId("file-output").selectOption("webm");
    await expect(page.getByLabel("Resolución")).toBeVisible();
    await item.getByTestId("file-output").selectOption("mp3");
    await expect(page.getByLabel("Resolución")).toHaveCount(0);
  });

  test("rejects a text file disguised as .mp4", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("file-input").setInputFiles(fixture("falso.mp4"));
    const item = page.getByTestId("file-item");
    await expect(item).toHaveAttribute("data-status", "error");
    await expect(item).toContainText("No reconocemos este archivo");
  });
});
