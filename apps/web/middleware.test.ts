import { NextRequest } from "next/server";
import { it, expect } from "vitest";
import { middleware } from "./middleware";
it("assigns fresh nonces to the boot script and Next's script policy", () => {
  const make = () =>
    middleware(
      new NextRequest("https://example.test/dashboard", {
        headers: { "x-nonce": "untrusted" },
      }),
    );
  const response = make();
  const nonce = response.headers.get("x-middleware-request-x-nonce");
  expect(nonce).toBeTruthy();
  expect(nonce).not.toBe("untrusted");
  const csp = response.headers.get("content-security-policy");
  expect(csp).toContain("'nonce-" + nonce + "'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).not.toContain("unsafe-eval");
  expect(
    response.headers.get("x-middleware-request-content-security-policy"),
  ).toBe(csp);
  expect(make().headers.get("content-security-policy")).not.toBe(csp);
});
