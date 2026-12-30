import { describe, expect, it } from "vitest";
import { GET } from "./route";

const call = (file: string) =>
  GET(new Request(`http://localhost/api/assistant/agent/${file}`), {
    params: Promise.resolve({ file }),
  });

describe("GET /api/assistant/agent/[file]", () => {
  it("serves the manifest and the network, uncached", async () => {
    for (const file of ["agent-manifest.json", "garden_journal.network.json"]) {
      const res = await call(file);
      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      expect(await res.json()).toBeTypeOf("object");
    }
  });

  it("404s for anything else, including prototype names and the demo's files", async () => {
    for (const file of ["links.json", "garden_care.network.json", "constructor", "__proto__"]) {
      expect((await call(file)).status, file).toBe(404);
    }
  });
});
