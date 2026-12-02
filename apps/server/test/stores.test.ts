import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { plausibleTime } from "../src/stores.js";
import { registerUser, setup } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
let cookie: string;

async function householdCookie() {
  const user = await registerUser(ctx.app);
  await ctx.app.inject({ method: "POST", url: "/api/households", headers: { cookie: user.cookie }, payload: { name: "H" } });
  return user.cookie;
}
beforeEach(async () => {
  ctx = await setup();
  cookie = await householdCookie();
});
afterEach(async () => {
  await ctx.close();
});

const req = (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: object, c = cookie) =>
  ctx.app.inject({ method, url, headers: { cookie: c }, payload });

async function addItems(texts: string[]) {
  await req("POST", "/api/list/items/bulk", { texts });
  const items = (await req("GET", "/api/list")).json().items as { id: string; name: string; productId: string }[];
  return Object.fromEntries(items.map((i) => [i.name, i]));
}

/** Simuliert einen Einkauf: Artikel in dieser Reihenfolge abhaken, mit Gerätezeit. */
async function shop(storeId: string, order: string[], items: Record<string, { id: string }>) {
  const tripId = randomUUID();
  await req("POST", "/api/trips", { id: tripId, storeId });
  const start = Date.now() - 60_000;
  for (const [i, name] of order.entries()) {
    await req("PATCH", `/api/list/items/${items[name]!.id}`, {
      checked: true,
      tripId,
      checkedAt: new Date(start + i * 5000).toISOString(),
    });
  }
  const finished = (await req("POST", `/api/trips/${tripId}/finish`, {})).json();
  // Abgehaktes zurück auf "offen", damit der nächste Einkauf dieselben Einträge nutzt.
  for (const name of order) await req("PATCH", `/api/list/items/${items[name]!.id}`, { checked: false });
  return finished;
}

describe("Filialen", () => {
  it("legen mit Ketten-Vorlage an, ändern Reihenfolge und Namen, kopieren", async () => {
    const res = await req("POST", "/api/stores", { name: "Rewe Hauptstraße", chain: "rewe" });
    expect(res.statusCode).toBe(201);
    const rewe = res.json();
    expect(rewe.categories[0]).toEqual({ id: "obst-gemuese", hidden: false });

    const reordered = [...rewe.categories].reverse();
    const patched = (await req("PATCH", `/api/stores/${rewe.id}`, { name: "Rewe Bahnhof", categories: reordered })).json();
    expect(patched.name).toBe("Rewe Bahnhof");
    expect(patched.categories[0].id).toBe(reordered[0].id);

    const copy = (await req("POST", "/api/stores", { name: "Rewe Kopie", chain: "rewe", copyFrom: rewe.id })).json();
    expect(copy.categories).toEqual(patched.categories);

    const dm = (await req("POST", "/api/stores", { name: "dm", chain: "dm" })).json();
    expect(dm.categories.find((c: { id: string }) => c.id === "obst-gemuese").hidden).toBe(true);
    expect((await req("GET", "/api/stores")).json()).toHaveLength(3);
  });

  it("lehnt unvollständige Reihenfolgen ab", async () => {
    const store = (await req("POST", "/api/stores", { name: "Penny", chain: "penny" })).json();
    const res = await req("PATCH", `/api/stores/${store.id}`, { categories: store.categories.slice(1) });
    expect(res.statusCode).toBe(400);
  });

  it("trennen Haushalte", async () => {
    const store = (await req("POST", "/api/stores", { name: "Penny", chain: "penny" })).json();
    const other = await householdCookie();
    expect((await req("GET", "/api/stores", undefined, other)).json()).toEqual([]);
    expect((await req("GET", `/api/stores/${store.id}/layout`, undefined, other)).statusCode).toBe(404);
    expect((await req("POST", "/api/trips", { id: randomUUID(), storeId: store.id }, other)).statusCode).toBe(404);
    expect((await req("DELETE", `/api/stores/${store.id}`, undefined, other)).statusCode).toBe(404);
  });
});

describe("Einkauf und Lernen", () => {
  const route = ["Äpfel", "Brot", "Milch", "Butter", "Mehl", "Kaffee"];

  it("lernt die Reihenfolge aus dem Abhaken", async () => {
    const store = (await req("POST", "/api/stores", { name: "Rewe", chain: "rewe" })).json();
    const items = await addItems(route);
    const result = await shop(store.id, route, items);
    expect(result.learned).toBe(6);
    expect(result.trip.finishedAt).not.toBeNull();

    const layout = (await req("GET", `/api/stores/${store.id}/layout`)).json();
    const rankOf = (name: string) => layout.ranks.find((r: { productId: string }) => r.productId === items[name]!.productId);
    expect(rankOf("Äpfel")).toMatchObject({ avgRank: 0, samples: 1, categoryId: "obst-gemuese" });
    expect(rankOf("Kaffee")).toMatchObject({ avgRank: 1, samples: 1 });
    expect(rankOf("Milch").avgRank).toBeCloseTo(0.4);

    // Zweiter Einkauf in anderer Reihenfolge: gleitender Mittelwert
    await shop(store.id, [...route].reverse(), items);
    const after = (await req("GET", `/api/stores/${store.id}/layout`)).json();
    const apples = after.ranks.find((r: { productId: string }) => r.productId === items["Äpfel"]!.productId);
    expect(apples.samples).toBe(2);
    expect(apples.avgRank).toBeCloseTo(0.3);
  });

  it("lernt nur pro Filiale und nicht aus kurzen Einkäufen", async () => {
    const rewe = (await req("POST", "/api/stores", { name: "Rewe", chain: "rewe" })).json();
    const penny = (await req("POST", "/api/stores", { name: "Penny", chain: "penny" })).json();
    const items = await addItems(route);
    expect((await shop(penny.id, ["Milch", "Brot"], items)).learned).toBe(0);
    await shop(rewe.id, route, items);
    expect((await req("GET", `/api/stores/${penny.id}/layout`)).json().ranks).toEqual([]);
    expect((await req("GET", `/api/stores/${rewe.id}/layout`)).json().ranks).toHaveLength(6);
  });

  it("ist idempotent bei wiederholtem Senden (Offline-Warteschlange)", async () => {
    const store = (await req("POST", "/api/stores", { name: "Rewe", chain: "rewe" })).json();
    const items = await addItems(route);
    const tripId = randomUUID();
    const a = await req("POST", "/api/trips", { id: tripId, storeId: store.id });
    const b = await req("POST", "/api/trips", { id: tripId, storeId: store.id });
    expect(b.json()).toEqual(a.json());
    for (const name of route) await req("PATCH", `/api/list/items/${items[name]!.id}`, { checked: true, tripId });
    const first = (await req("POST", `/api/trips/${tripId}/finish`, {})).json();
    const second = (await req("POST", `/api/trips/${tripId}/finish`, {})).json();
    expect(first.learned).toBe(6);
    expect(second.learned).toBe(0);
    const layout = (await req("GET", `/api/stores/${store.id}/layout`)).json();
    expect(layout.ranks.every((r: { samples: number }) => r.samples === 1)).toBe(true);
  });

  it("übernimmt die Gerätezeit beim Abhaken (offline), aber keine unplausible", async () => {
    const items = await addItems(["Milch", "Brot"]);
    const earlier = new Date(Date.now() - 10 * 60_000).toISOString();
    const ok = (await req("PATCH", `/api/list/items/${items["Milch"]!.id}`, { checked: true, checkedAt: earlier })).json();
    expect(ok.checkedAt).toBe(earlier);
    const future = new Date(Date.now() + 3600_000).toISOString();
    const clamped = (await req("PATCH", `/api/list/items/${items["Brot"]!.id}`, { checked: true, checkedAt: future })).json();
    expect(new Date(clamped.checkedAt).getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("startet die Filiale als zuletzt genutzt", async () => {
    const a = (await req("POST", "/api/stores", { name: "A", chain: "rewe" })).json();
    const b = (await req("POST", "/api/stores", { name: "B", chain: "penny" })).json();
    await req("POST", "/api/trips", { id: randomUUID(), storeId: b.id });
    const list = (await req("GET", "/api/stores")).json();
    expect(list.map((s: { id: string }) => s.id)).toEqual([b.id, a.id]);
  });
});

describe("plausibleTime", () => {
  const now = new Date("2026-12-02T12:00:00Z");
  it.each([
    [undefined, now],
    ["2026-12-02T11:55:00Z", new Date("2026-12-02T11:55:00Z")],
    ["2026-12-02T13:00:00Z", now],
    ["2026-11-01T12:00:00Z", now],
    ["kaputt", now],
  ])("%s", (input, expected) => {
    expect(plausibleTime(input, now)).toEqual(expected);
  });
});
