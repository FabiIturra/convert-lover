import { test, expect } from "@playwright/test";

test.describe("Security headers", () => {
  test("the home page sends COOP/COEP and a strict CSP", async ({ request }) => {
    const res = await request.get("/");
    expect(res.ok()).toBeTruthy();
    const h = res.headers();

    expect(h["cross-origin-opener-policy"]).toBe("same-origin");
    expect(h["cross-origin-embedder-policy"]).toBe("require-corp");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["referrer-policy"]).toBe("no-referrer");
    expect(h["x-powered-by"]).toBeUndefined();

    const csp = h["content-security-policy"];
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain("'unsafe-eval'"); // only allowed in dev
  });

  test("the page is cross-origin isolated (SharedArrayBuffer available)", async ({ page }) => {
    await page.goto("/");
    const isolated = await page.evaluate(() => self.crossOriginIsolated);
    expect(isolated).toBe(true);
  });
});
