import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { GET as getActionsManifest } from "@/app/actions.json/route";
import { GET as getAudit } from "@/app/api/audit/route";
import {
  OPTIONS as optionsBlink,
  POST as postBlink,
} from "@/app/api/actions/unwind/route";

describe("API routes & Solana Actions v2.2.1 Blink contract", () => {
  it("rejects invalid Solana wallet addresses on /api/audit with HTTP 400", async () => {
    const req = new NextRequest("http://localhost:3000/api/audit?wallet=not-a-wallet");
    const res = await getAudit(req);
    expect(res.status).toBe(400);
    const json = (await res.json()) as { error?: string };
    expect(json.error).toContain("Invalid Solana wallet");
  });

  it("serves valid /actions.json manifest with Solana Actions v2.2.1 CORS headers", async () => {
    const res = await getActionsManifest();
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(res.headers.get("X-Action-Version")).toBe("2.2.1");
    const json = (await res.json()) as { rules: Array<{ apiPath: string }> };
    expect(json.rules.some((r) => r.apiPath.includes("/api/actions/unwind"))).toBe(true);
  });

  it("handles Blink OPTIONS preflight and POST v0 transaction envelope construction", async () => {
    const pre = await optionsBlink();
    expect(pre.status).toBe(204);
    expect(pre.headers.get("X-Action-Version")).toBe("2.2.1");

    const req = new NextRequest(
      "http://localhost:3000/api/actions/unwind?symbol=ZEREBRO&mint=8x5VqbHA8D7NkD52uNuS5nnt3PwA8pLD34ymskeSo2Wn&pct=50",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          account: "4GQeEya6ZTwvXre4Br6ZfDyfe2WQMkcDz2QbkJZazVqS",
        }),
      }
    );
    const res = await postBlink(req);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { transaction?: string; message?: string };
    expect(typeof json.transaction).toBe("string");
    expect((json.transaction ?? "").length).toBeGreaterThan(40);
    expect(json.message).toContain("50%");
  });
});
