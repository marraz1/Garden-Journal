import { describe, expect, it } from "vitest";
import { resolveAppUrl } from "./app-url";

const prod = { NODE_ENV: "production" } as const;

describe("resolveAppUrl", () => {
  it("uses NEXT_PUBLIC_APP_URL and strips trailing slashes", () => {
    expect(resolveAppUrl({ ...prod, NEXT_PUBLIC_APP_URL: "https://garden.example.com/" })).toBe(
      "https://garden.example.com",
    );
    expect(resolveAppUrl({ ...prod, NEXT_PUBLIC_APP_URL: " https://garden.example.com// " })).toBe(
      "https://garden.example.com",
    );
  });

  it("prefers NEXT_PUBLIC_APP_URL over the Vercel production host", () => {
    expect(
      resolveAppUrl({
        ...prod,
        NEXT_PUBLIC_APP_URL: "https://a.example.com",
        VERCEL_PROJECT_PRODUCTION_URL: "b.vercel.app",
      }),
    ).toBe("https://a.example.com");
  });

  it("falls back to VERCEL_PROJECT_PRODUCTION_URL in production", () => {
    expect(resolveAppUrl({ ...prod, VERCEL_PROJECT_PRODUCTION_URL: "garden.vercel.app" })).toBe(
      "https://garden.vercel.app",
    );
  });

  it("treats a localhost value as invalid in production", () => {
    for (const bad of [
      "http://localhost:3000",
      "http://127.0.0.1:3000",
      "http://app.localhost",
      "http://[::1]:3000",
      "http://[::ffff:7f00:1]:3000",
      "http://[::ffff:127.0.0.1]",
      "http://[::ffff:0.0.0.0]",
      "http://[::]",
    ]) {
      expect(resolveAppUrl({ ...prod, NEXT_PUBLIC_APP_URL: bad })).toBeNull();
    }
    expect(
      resolveAppUrl({
        ...prod,
        NEXT_PUBLIC_APP_URL: "http://localhost:3000",
        VERCEL_PROJECT_PRODUCTION_URL: "garden.vercel.app",
      }),
    ).toBe("https://garden.vercel.app");
  });

  it("rejects malformed, non-http and credentialed values", () => {
    for (const bad of [
      "not a url",
      "javascript:alert(1)",
      "ftp://x.com",
      "https://u:p@x.com",
      "",
    ]) {
      expect(resolveAppUrl({ ...prod, NEXT_PUBLIC_APP_URL: bad })).toBeNull();
    }
  });

  it("rejects a Vercel host that carries a scheme, path or localhost", () => {
    for (const bad of [
      "https://garden.vercel.app",
      "garden.vercel.app/x",
      "localhost",
      "a@b.com",
    ]) {
      expect(resolveAppUrl({ ...prod, VERCEL_PROJECT_PRODUCTION_URL: bad })).toBeNull();
    }
  });

  it("returns null in production when nothing is configured", () => {
    expect(resolveAppUrl({ ...prod })).toBeNull();
  });

  it("defaults to localhost in development and test", () => {
    expect(resolveAppUrl({ NODE_ENV: "development" })).toBe("http://localhost:3000");
    expect(resolveAppUrl({})).toBe("http://localhost:3000");
  });

  it("allows a localhost value and ignores the Vercel host in development", () => {
    expect(
      resolveAppUrl({
        NODE_ENV: "development",
        NEXT_PUBLIC_APP_URL: "http://localhost:4000/",
        VERCEL_PROJECT_PRODUCTION_URL: "garden.vercel.app",
      }),
    ).toBe("http://localhost:4000");
    expect(resolveAppUrl({ NODE_ENV: "development", NEXT_PUBLIC_APP_URL: "nonsense" })).toBe(
      "http://localhost:3000",
    );
  });

  it("never reads the request Host header", () => {
    // The helper takes no request input; a poisoned header cannot influence it.
    expect(resolveAppUrl.length).toBeLessThanOrEqual(1);
    expect(resolveAppUrl({ ...prod, HOST: "evil.example", host: "evil.example" })).toBeNull();
  });
});
