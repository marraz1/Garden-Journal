import { describe, expect, it, vi } from "vitest";
import { finishConnect, hasPendingConnect, startConnect, type ConnectDeps } from "./ai-connect";
import {
  DEMO_STORAGE_KEYS,
  OPENROUTER_PENDING_KEY,
  OTARI_PENDING_KEY,
  type AiSetup,
} from "./ai-storage";

const ORIGIN = "https://garden.example";
const CODE = "one-time-code";

function session(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

function makeDeps(over: Partial<ConnectDeps> & { search?: string; pathname?: string } = {}) {
  const store = (over.session ?? session()) as ReturnType<typeof session>;
  const assigned: string[] = [];
  const addresses: string[] = [];
  const saved: AiSetup[] = [];
  const deps: ConnectDeps = {
    session: store,
    page: {
      origin: ORIGIN,
      pathname: over.pathname ?? "/en/plan",
      search: over.search ?? "",
      hash: "",
    },
    assign: (u) => void assigned.push(u),
    replaceAddress: (a) => void addresses.push(a),
    fetch:
      over.fetch ??
      (vi.fn(async () => new Response("{}", { status: 500 })) as unknown as typeof fetch),
    crypto: globalThis.crypto,
    now: over.now ?? (() => 1_000_000),
    save: (s) => (saved.push(s), true),
    available: true,
    ...("save" in over ? { save: over.save } : {}),
  };
  return { deps, store, assigned, addresses, saved };
}

describe("startConnect", () => {
  it("sends Otari a PKCE request for this origin and keeps the verifier out of the URL", async () => {
    const { deps, store, assigned } = makeDeps();
    expect(await startConnect("otari-us", "alibaba/qwen3.8-flash", deps)).toEqual({ ok: true });
    const url = new URL(assigned[0]);
    expect(url.origin + url.pathname).toBe("https://api.otari.ai/api/v1/oauth/apps/authorize");
    expect(url.searchParams.get("client_id")).toBe(ORIGIN);
    expect(url.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/en/plan`);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    const pending = JSON.parse(store.data.get(OTARI_PENDING_KEY)!);
    expect(assigned[0]).not.toContain(pending.verifier);
    expect(url.searchParams.get("state")).toBe(pending.state);
  });

  it("uses the EU host for an EU account and OpenRouter's own page for OpenRouter", async () => {
    const eu = makeDeps();
    await startConnect("otari-eu", "m", eu.deps);
    expect(new URL(eu.assigned[0]).host).toBe("eu.api.otari.ai");
    const or = makeDeps();
    await startConnect("openrouter", "m", or.deps);
    const url = new URL(or.assigned[0]);
    expect(url.origin + url.pathname).toBe("https://openrouter.ai/auth");
    expect(url.searchParams.get("callback_url")).toBe(`${ORIGIN}/en/plan`);
    expect(or.store.data.has(OPENROUTER_PENDING_KEY)).toBe(true);
  });

  it("does nothing where the sign-in cannot run, or storage is blocked", async () => {
    const a = makeDeps();
    a.deps.available = false;
    expect(await startConnect("otari-us", "m", a.deps)).toEqual({
      ok: false,
      reason: "unavailable",
    });
    expect(a.assigned).toHaveLength(0);
    const b = makeDeps({
      session: {
        getItem: () => null,
        removeItem: () => {},
        setItem: () => {
          throw new Error("blocked");
        },
      },
    });
    expect(await startConnect("otari-us", "m", b.deps)).toEqual({ ok: false, reason: "storage" });
    expect(b.assigned).toHaveLength(0);
  });
});

/** Run start, then come back as the provider would: same tab storage, new search. */
async function roundTrip(kind: "otari-us" | "otari-eu" | "openrouter", model = "chosen/model") {
  const store = session();
  const first = makeDeps({ session: store });
  await startConnect(kind, model, first.deps);
  const sent = new URL(first.assigned[0]);
  return { store, state: sent.searchParams.get("state")!, kind };
}

describe("finishConnect", () => {
  it("returns null when this tab started no sign-in, and leaves a page's own code parameter alone", async () => {
    const f = vi.fn();
    const { deps, addresses } = makeDeps({
      search: "?code=abc",
      fetch: f as unknown as typeof fetch,
    });
    expect(hasPendingConnect(deps.session)).toBe(false);
    expect(await finishConnect(deps)).toBeNull();
    expect(f).not.toHaveBeenCalled();
    expect(addresses).toHaveLength(0);
  });

  it("Otari: swaps the code, saves the key as the app's setup and removes the code from the address", async () => {
    const { store, state } = await roundTrip("otari-us");
    const f = vi.fn<typeof fetch>(async () => Response.json({ access_token: "test-not-a-key" }));
    const { deps, addresses, saved } = makeDeps({
      session: store,
      search: `?code=${CODE}&state=${state}&iss=${encodeURIComponent("https://api.otari.ai")}`,
      fetch: f as unknown as typeof fetch,
    });
    const result = await finishConnect(deps);
    expect(result).toMatchObject({ status: "connected" });
    expect(saved).toEqual([
      {
        providerId: "otari",
        providerName: "Otari",
        router: "https://api.otari.ai/api/v1",
        model: "chosen/model",
        key: "test-not-a-key",
      },
    ]);
    expect(addresses).toEqual(["/en/plan"]); // the code is gone from the address
    expect(store.data.size).toBe(0); // the pending sign-in is used once
    const [url, init] = f.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.otari.ai/api/v1/oauth/apps/token");
    expect(String(init.body)).toContain(`code=${CODE}`);
    expect(String(init.body)).not.toContain("test-not-a-key");
    expect(init.credentials).toBe("omit");
  });

  it("OpenRouter: swaps the code and saves under OpenRouter", async () => {
    const { store, state } = await roundTrip("openrouter");
    const f = vi.fn(async () => Response.json({ key: "test-not-a-key" }));
    const { deps, saved } = makeDeps({
      session: store,
      search: `?code=${CODE}&state=${state}`,
      fetch: f as unknown as typeof fetch,
    });
    expect(await finishConnect(deps)).toMatchObject({ status: "connected" });
    expect(saved[0]).toMatchObject({
      providerId: "openrouter",
      router: "https://openrouter.ai/api/v1",
      key: "test-not-a-key",
    });
    expect((f.mock.calls[0] as unknown as [string])[0]).toBe(
      "https://openrouter.ai/api/v1/auth/keys",
    );
  });

  it("fails on a state that does not match, and on a wrong issuer, without any request", async () => {
    const f = vi.fn();
    const a = await roundTrip("otari-us");
    const d1 = makeDeps({
      session: a.store,
      search: `?code=${CODE}&state=other&iss=https://api.otari.ai`,
      fetch: f as unknown as typeof fetch,
    });
    expect(await finishConnect(d1.deps)).toMatchObject({
      status: "failed",
      reason: "stateMismatch",
    });
    const b = await roundTrip("otari-us");
    const d2 = makeDeps({
      session: b.store,
      search: `?code=${CODE}&state=${b.state}&iss=https://evil.example`,
      fetch: f as unknown as typeof fetch,
    });
    expect(await finishConnect(d2.deps)).toMatchObject({ status: "failed", reason: "wrongIssuer" });
    const c = await roundTrip("otari-eu");
    const d3 = makeDeps({
      session: c.store,
      search: `?code=${CODE}&state=${c.state}&iss=https://api.otari.ai`,
      fetch: f as unknown as typeof fetch,
    });
    expect(await finishConnect(d3.deps)).toMatchObject({ status: "failed", reason: "wrongIssuer" });
    expect(f).not.toHaveBeenCalled();
    expect(d1.saved.length + d2.saved.length + d3.saved.length).toBe(0);
  });

  it("reports a cancelled sign-in and keeps nothing", async () => {
    const { store } = await roundTrip("openrouter");
    const { deps, saved, addresses } = makeDeps({ session: store, search: "" });
    expect(await finishConnect(deps)).toMatchObject({ status: "cancelled" });
    expect(saved).toHaveLength(0);
    expect(addresses).toEqual(["/en/plan"]);
  });

  it("reports a refused exchange, a missing key and a network failure; nothing is saved", async () => {
    for (const [fetchImpl, reason] of [
      [vi.fn(async () => new Response("{}", { status: 400 })), "refused"],
      [vi.fn(async () => Response.json({})), "noKey"],
      [
        vi.fn(async () => {
          throw new TypeError("offline");
        }),
        "network",
      ],
    ] as const) {
      const { store, state } = await roundTrip("otari-us");
      const { deps, saved } = makeDeps({
        session: store,
        search: `?code=${CODE}&state=${state}&iss=https://api.otari.ai`,
        fetch: fetchImpl as unknown as typeof fetch,
      });
      expect(await finishConnect(deps)).toMatchObject({ status: "failed", reason });
      expect(saved).toHaveLength(0);
    }
  });

  it("fails as expired when the sign-in took too long", async () => {
    const { store, state } = await roundTrip("otari-us");
    const { deps } = makeDeps({
      session: store,
      search: `?code=${CODE}&state=${state}&iss=https://api.otari.ai`,
      now: () => 1_000_000 + 31 * 60 * 1000,
    });
    expect(await finishConnect(deps)).toMatchObject({ status: "failed", reason: "expired" });
  });

  it("reports storage failure when the key cannot be saved", async () => {
    const { store, state } = await roundTrip("otari-us");
    const { deps } = makeDeps({
      session: store,
      search: `?code=${CODE}&state=${state}&iss=https://api.otari.ai`,
      fetch: (async () =>
        Response.json({ access_token: "test-not-a-key" })) as unknown as typeof fetch,
      save: () => false,
    });
    expect(await finishConnect(deps)).toMatchObject({ status: "failed", reason: "storage" });
  });

  it("uses only its own session names, never the demo's", async () => {
    const demo = Object.fromEntries(DEMO_STORAGE_KEYS.map((k) => [k, `demo:${k}`]));
    const store = session(demo);
    const start = makeDeps({ session: store });
    await startConnect("otari-us", "m", start.deps);
    const state = new URL(start.assigned[0]).searchParams.get("state")!;
    const end = makeDeps({
      session: store,
      search: `?code=${CODE}&state=${state}&iss=https://api.otari.ai`,
      fetch: (async () =>
        Response.json({ access_token: "test-not-a-key" })) as unknown as typeof fetch,
    });
    await finishConnect(end.deps);
    for (const [k, v] of Object.entries(demo)) expect(store.data.get(k)).toBe(v);
  });
});
