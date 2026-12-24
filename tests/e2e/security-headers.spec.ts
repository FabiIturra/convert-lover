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

    const csp = h["content-security-policy"]!;
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain("'unsafe-eval'"); // only allowed in dev
    expect(csp.split("; ").find((d) => d.startsWith("script-src"))).not.toContain("'unsafe-inline'");
  });

  test("each visit gets its own nonce, and the page works without breaking the CSP", async ({ page }) => {
    const violations: string[] = [];
    page.on("console", (m) => { if (/Content Security Policy|Content-Security-Policy/i.test(m.text())) violations.push(m.text()); });
    const nonces = new Set<string>();
    for (let i = 0; i < 2; i++) {
      const res = (await page.goto("/"))!;
      nonces.add(res.headers()["content-security-policy"]!.match(/'nonce-([^']+)'/)![1]!);
      await expect(page.getByTestId("engine-status")).toHaveAttribute("data-isolated", "true"); // hydrated
    }
    expect(nonces.size).toBe(2);
    expect(violations).toEqual([]);
  });

  test("workers and codecs also carry a CSP", async ({ request }) => {
    const csp = (await request.get("/vendor/heic-to.js")).headers()["content-security-policy"];
    expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(csp).not.toContain("unsafe-inline' 'wasm");
  });

  test("the page is cross-origin isolated (SharedArrayBuffer available)", async ({ page }) => {
    await page.goto("/");
    const isolated = await page.evaluate(() => self.crossOriginIsolated);
    expect(isolated).toBe(true);
  });
});
