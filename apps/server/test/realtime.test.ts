import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { registerUser, setup } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
let baseUrl: string;
beforeEach(async () => {
  ctx = await setup({ CORS_ORIGINS: "http://localhost:8081" });
  const address = await ctx.app.listen({ host: "127.0.0.1", port: 0 });
  baseUrl = address.replace(/^http/, "ws");
});
afterEach(async () => {
  await ctx.close();
});

async function nextMessage(ws: WebSocket): Promise<unknown> {
  const buffered = (ws as WebSocket & { buffered: unknown[] }).buffered;
  const deadline = Date.now() + 2000;
  while (buffered.length === 0) {
    if (Date.now() > deadline) throw new Error("keine Nachricht");
    await new Promise((r) => setTimeout(r, 10));
  }
  return buffered.shift();
}

/** Echte Verbindung über TCP, wie aus dem Browser oder hinter Nginx. */
function connect(cookie?: string, origin?: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${baseUrl}/api/ws`, {
      headers: { ...(cookie ? { cookie } : {}), ...(origin ? { origin } : {}) },
    });
    // Die "hello"-Nachricht kann vor "open" beim Client ankommen: puffern.
    const buffered: unknown[] = [];
    ws.on("message", (d) => buffered.push(JSON.parse(d.toString())));
    (ws as WebSocket & { buffered: unknown[] }).buffered = buffered;
    ws.once("open", () => resolve(ws));
    ws.once("unexpected-response", (_req, res) => reject(new Error(`HTTP ${res.statusCode}`)));
    ws.once("error", reject);
  });
}

describe("Live-Sync per WebSocket", () => {
  it("benachrichtigt alle Geräte des Haushalts, aber keine anderen", async () => {
    const josia = await registerUser(ctx.app);
    const partnerin = await registerUser(ctx.app);
    const fremd = await registerUser(ctx.app);
    const { inviteCode } = (
      await ctx.app.inject({ method: "POST", url: "/api/households", headers: { cookie: josia.cookie }, payload: { name: "H" } })
    ).json();
    await ctx.app.inject({ method: "POST", url: "/api/households/join", headers: { cookie: partnerin.cookie }, payload: { inviteCode } });
    await ctx.app.inject({ method: "POST", url: "/api/households", headers: { cookie: fremd.cookie }, payload: { name: "F" } });

    const wsPartnerin = await connect(partnerin.cookie);
    const hello = await nextMessage(wsPartnerin);
    expect(hello).toEqual({ type: "hello" });
    const wsFremd = await connect(fremd.cookie);
    await nextMessage(wsFremd);

    const changed = nextMessage(wsPartnerin);
    await ctx.app.inject({ method: "POST", url: "/api/list/items", headers: { cookie: josia.cookie }, payload: { text: "Milch" } });
    expect(await changed).toEqual({ type: "list.changed", by: josia.body.user.id });

    await new Promise((r) => setTimeout(r, 50));
    expect((wsFremd as WebSocket & { buffered: unknown[] }).buffered).toEqual([]);
    wsPartnerin.terminate();
    wsFremd.terminate();
  });

  it("lehnt Verbindungen ohne Anmeldung oder von fremden Seiten ab", async () => {
    await expect(connect()).rejects.toThrow("HTTP 401");

    const user = await registerUser(ctx.app);
    await ctx.app.inject({ method: "POST", url: "/api/households", headers: { cookie: user.cookie }, payload: { name: "H" } });
    await expect(connect(user.cookie, "https://boese-seite.example")).rejects.toThrow("HTTP 403");
    const allowed = await connect(user.cookie, "http://localhost:8081");
    expect(await nextMessage(allowed)).toEqual({ type: "hello" });
    allowed.terminate();
  });
});
