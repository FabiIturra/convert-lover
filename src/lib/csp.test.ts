import { describe, it, expect } from "vitest";
import { buildCsp } from "./csp";

const directive = (csp: string, name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";

describe("buildCsp", () => {
  it("in production scripts need our domain or the nonce: no inline, no eval", () => {
    const script = directive(buildCsp({ nonce: "abc", dev: false, https: true }), "script-src");
    expect(script).toContain("'nonce-abc'");
    expect(script).not.toContain("'unsafe-inline'");
    expect(script).not.toContain("'unsafe-eval'");
  });
  it("static files carry no nonce", () => {
    expect(buildCsp({ dev: false, https: true })).not.toContain("nonce");
  });
  it("only upgrades to HTTPS when the page is served over HTTPS", () => {
    expect(buildCsp({ dev: false, https: true })).toContain("upgrade-insecure-requests");
    expect(buildCsp({ dev: false, https: false })).not.toContain("upgrade-insecure-requests");
  });
});
