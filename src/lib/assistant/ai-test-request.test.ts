import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { testConnection } from "./ai-test-request";

const KEY = "test-not-a-key";
const ORIGIN = "https://garden.example";

function stubFetch(status: number) {
  return vi.fn<typeof fetch>(async () => new Response("{}", { status }));
}

describe("testConnection", () => {
  it("sends one chat request to the provider with the key only in the Authorization header", async () => {
    const f = stubFetch(200);
    const res = await testConnection(
      { router: "https://api.otari.ai/api/v1", model: "m", key: KEY },
      { fetch: f as unknown as typeof fetch, ownOrigin: ORIGIN },
    );
    expect(res).toEqual({ ok: true });
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.otari.ai/api/v1/chat/completions");
    expect(url).not.toContain(KEY);
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`);
    expect(String(init.body)).not.toContain(KEY);
    expect(init.credentials).toBe("omit");
    expect(init.referrerPolicy).toBe("no-referrer");
  });

  it("adds the browser-access header for Anthropic only", async () => {
    const a = stubFetch(200);
    await testConnection(
      { router: "https://api.anthropic.com/v1", model: "m", key: KEY },
      { fetch: a as unknown as typeof fetch, ownOrigin: ORIGIN },
    );
    expect(
      (a.mock.calls[0][1]!.headers as Record<string, string>)[
        "anthropic-dangerous-direct-browser-access"
      ],
    ).toBe("true");
    const b = stubFetch(200);
    await testConnection(
      { router: "https://api.openai.com/v1", model: "m", key: KEY },
      { fetch: b as unknown as typeof fetch, ownOrigin: ORIGIN },
    );
    expect(
      (b.mock.calls[0][1]!.headers as Record<string, string>)[
        "anthropic-dangerous-direct-browser-access"
      ],
    ).toBeUndefined();
  });

  it("refuses to send the key to our own origin, and makes no request", async () => {
    const f = stubFetch(200);
    const res = await testConnection(
      { router: `${ORIGIN}/api/ai`, model: "m", key: KEY },
      { fetch: f as unknown as typeof fetch, ownOrigin: ORIGIN },
    );
    expect(res).toEqual({ ok: false, reason: "ownOrigin" });
    expect(f).not.toHaveBeenCalled();
  });

  it("makes no request for an address that is not https or loopback", async () => {
    const f = stubFetch(200);
    const res = await testConnection(
      { router: "http://api.example.com/v1", model: "m", key: KEY },
      { fetch: f as unknown as typeof fetch, ownOrigin: ORIGIN },
    );
    expect(res).toEqual({ ok: false, reason: "invalidUrl" });
    expect(f).not.toHaveBeenCalled();
  });

  it.each([
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "notFound"],
    [421, "wrongRegion"],
    [429, "rateLimited"],
    [500, "serverError"],
    [503, "serverError"],
    [400, "unexpected"],
  ])("maps HTTP %i to %s without exposing the provider's body", async (status, reason) => {
    const f = vi.fn(async () => new Response(`bad key ${KEY}`, { status }));
    const res = await testConnection(
      { router: "https://x.example/v1", model: "m", key: KEY },
      { fetch: f as unknown as typeof fetch, ownOrigin: ORIGIN },
    );
    expect(res).toEqual({ ok: false, reason, status });
    expect(JSON.stringify(res)).not.toContain(KEY);
  });

  it("reports a network failure and a timeout", async () => {
    const down = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(
      await testConnection(
        { router: "https://x.example/v1", model: "m", key: KEY },
        { fetch: down as unknown as typeof fetch, ownOrigin: ORIGIN },
      ),
    ).toEqual({ ok: false, reason: "network" });
    const slow = vi.fn(async () => {
      throw Object.assign(new Error("t"), { name: "TimeoutError" });
    });
    expect(
      await testConnection(
        { router: "https://x.example/v1", model: "m", key: KEY },
        { fetch: slow as unknown as typeof fetch, ownOrigin: ORIGIN },
      ),
    ).toEqual({ ok: false, reason: "timeout" });
  });

  it("never writes the key to the console", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => {}),
    );
    const down = vi.fn(async () => {
      throw new Error(`boom ${KEY}`);
    });
    await testConnection(
      { router: "https://x.example/v1", model: "m", key: KEY },
      { fetch: down as unknown as typeof fetch, ownOrigin: ORIGIN },
    );
    for (const s of spies) expect(s).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});

describe("against a local stub on loopback (nothing leaves this machine)", () => {
  let server: Server | undefined;
  afterEach(() => new Promise<void>((done) => (server ? server.close(() => done()) : done())));

  async function start(status: number) {
    const seen: IncomingMessage[] = [];
    const bodies: string[] = [];
    server = createServer((req, res) => {
      seen.push(req);
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        bodies.push(body);
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end("{}");
      });
    });
    await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
    return { port: (server.address() as AddressInfo).port, seen, bodies };
  }

  it("a passing test request reaches only the stub, key only in the header", async () => {
    const { port, seen, bodies } = await start(200);
    const res = await testConnection(
      { router: `http://127.0.0.1:${port}/v1`, model: "stub-model", key: KEY },
      { ownOrigin: "https://garden.example" },
    );
    expect(res).toEqual({ ok: true });
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe("/v1/chat/completions");
    expect(seen[0].headers.authorization).toBe(`Bearer ${KEY}`);
    expect(seen[0].headers.cookie).toBeUndefined();
    expect(bodies[0]).not.toContain(KEY);
    expect(JSON.parse(bodies[0]).model).toBe("stub-model");
  });

  it("a 401 from the stub is reported as unauthorized", async () => {
    const { port } = await start(401);
    const res = await testConnection(
      { router: `http://127.0.0.1:${port}/v1`, model: "m", key: KEY },
      { ownOrigin: "https://garden.example" },
    );
    expect(res).toMatchObject({ ok: false, reason: "unauthorized", status: 401 });
  });
});
