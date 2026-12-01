import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerUser, setup } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
let cookie: string;

type App = typeof ctx.app;

async function household(app: App) {
  const owner = await registerUser(app);
  const res = await app.inject({ method: "POST", url: "/api/households", headers: { cookie: owner.cookie }, payload: { name: "H" } });
  return { owner, inviteCode: res.json().inviteCode as string };
}

beforeEach(async () => {
  ctx = await setup();
  cookie = (await household(ctx.app)).owner.cookie;
});
afterEach(async () => {
  await ctx.close();
});

const add = (text: string, c = cookie, extra: object = {}) =>
  ctx.app.inject({ method: "POST", url: "/api/list/items", headers: { cookie: c }, payload: { text, ...extra } });
const list = async (c = cookie) =>
  (await ctx.app.inject({ method: "GET", url: "/api/list", headers: { cookie: c } })).json().items as {
    id: string; name: string; quantity: number | null; unit: string | null; categoryId: string; checked: boolean; checkedBy: string | null; note: string | null;
  }[];
const patch = (id: string, payload: object, c = cookie) =>
  ctx.app.inject({ method: "PATCH", url: `/api/list/items/${id}`, headers: { cookie: c }, payload });

describe("Einträge hinzufügen", () => {
  it("erkennt Menge, Einheit und Kategorie", async () => {
    const res = await add("500g Hackfleisch");
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      merged: false,
      item: { name: "Hackfleisch", quantity: 500, unit: "g", categoryId: "fleisch-fisch", checked: false },
    });
  });

  it("fasst gleiche Produkte zusammen, auch Singular/Plural", async () => {
    await add("2 Zwiebeln");
    const res = await add("zwiebel");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ merged: true, item: { name: "Zwiebeln", quantity: 3 } });
    expect(await list()).toHaveLength(1);
  });

  it("rechnet Gewichte zusammen und lässt unpassende Einheiten getrennt", async () => {
    await add("500 g Hackfleisch");
    await add("1 kg Hackfleisch");
    await add("Milch");
    await add("Milch");
    await add("Tomaten");
    await add("2 Dosen Tomaten");
    const items = await list();
    const byName = Object.fromEntries(items.map((i) => [`${i.name}|${i.unit}`, i]));
    expect(byName["Hackfleisch|g"]?.quantity).toBe(1500);
    expect(byName["Milch|null"]?.quantity).toBe(2);
    expect(byName["Tomaten|Dose"]?.categoryId).toBe("konserven");
    expect(byName["Tomaten|null"]?.categoryId).toBe("obst-gemuese");
    expect(items).toHaveLength(4);
  });

  it("verwendet einen abgehakten Eintrag wieder, statt einen neuen anzulegen", async () => {
    const first = (await add("3 Äpfel")).json().item;
    await patch(first.id, { checked: true });
    const again = (await add("Äpfel")).json().item;
    expect(again.id).toBe(first.id);
    expect(again).toMatchObject({ checked: false, quantity: null });
    expect(await list()).toHaveLength(1);
  });

  it("legt mit Client-ID idempotent an (Wiederholung nach Verbindungsabbruch)", async () => {
    const id = randomUUID();
    const a = await add("Butter", cookie, { id });
    const b = await add("Butter", cookie, { id });
    expect(a.json().item.id).toBe(id);
    expect(b.json().item).toMatchObject({ id, quantity: null });
    expect(await list()).toHaveLength(1);
  });

  it("lehnt leere Eingaben ab", async () => {
    const res = await add("   ");
    expect(res.statusCode).toBe(400);
    expect(res.json().error.fields.text).toBeDefined();
  });

  it("fasst gleichzeitige Einträge desselben Produkts korrekt zusammen", async () => {
    await Promise.all(Array.from({ length: 5 }, () => add("Milch")));
    const items = await list();
    expect(items).toHaveLength(1);
    expect(items[0]!.quantity).toBe(5);
  });
});

describe("Einträge ändern", () => {
  it("hakt ab und wieder auf, mit Name der Person", async () => {
    const item = (await add("Butter")).json().item;
    const checked = (await patch(item.id, { checked: true })).json();
    expect(checked.checked).toBe(true);
    expect(checked.checkedBy).toMatch(/^Person/);
    const unchecked = (await patch(item.id, { checked: false })).json();
    expect(unchecked).toMatchObject({ checked: false, checkedBy: null });
  });

  it("ändert Menge und Produkt über den Text", async () => {
    const item = (await add("Hackfleisch")).json().item;
    const res = await patch(item.id, { text: "750 g Hähnchenbrust" });
    expect(res.json()).toMatchObject({ name: "Hähnchenbrust", quantity: 750, unit: "g", categoryId: "fleisch-fisch" });
    // Synonyme landen beim selben Produkt ("Rinderhack" = Hackfleisch).
    const synonym = await patch(item.id, { text: "Rinderhack" });
    expect(synonym.json().name).toBe("Hackfleisch");
  });

  it("korrigiert die Kategorie für den ganzen Haushalt, auch für spätere Einträge", async () => {
    const item = (await add("Katzenstreu")).json().item;
    expect(item.categoryId).toBe("sonstiges");
    await patch(item.id, { categoryId: "drogerie" });
    await ctx.app.inject({ method: "DELETE", url: `/api/list/items/${item.id}`, headers: { cookie } });
    const again = (await add("katzenstreu")).json().item;
    expect(again.categoryId).toBe("drogerie");
  });

  it("lehnt unbekannte Kategorien und leere Änderungen ab", async () => {
    const item = (await add("Butter")).json().item;
    expect((await patch(item.id, { categoryId: "gibts-nicht" })).statusCode).toBe(400);
    expect((await patch(item.id, {})).statusCode).toBe(400);
  });

  it("löscht einzelne und alle abgehakten Einträge", async () => {
    const a = (await add("Butter")).json().item;
    const b = (await add("Milch")).json().item;
    await add("Brot");
    const del = await ctx.app.inject({ method: "DELETE", url: `/api/list/items/${a.id}`, headers: { cookie } });
    expect(del.statusCode).toBe(204);
    await patch(b.id, { checked: true });
    const cleared = await ctx.app.inject({ method: "POST", url: "/api/list/clear-checked", headers: { cookie } });
    expect(cleared.json()).toEqual({ removed: 1 });
    expect((await list()).map((i) => i.name)).toEqual(["Brot"]);
  });
});

describe("Trennung zwischen Haushalten", () => {
  it("andere Haushalte sehen und ändern die Liste nicht", async () => {
    const item = (await add("Geheimes Produkt")).json().item;
    const other = (await household(ctx.app)).owner.cookie;
    expect(await list(other)).toEqual([]);
    expect((await patch(item.id, { checked: true }, other)).statusCode).toBe(404);
    const del = await ctx.app.inject({ method: "DELETE", url: `/api/list/items/${item.id}`, headers: { cookie: other } });
    expect(del.statusCode).toBe(404);
    // Fremde Client-ID wird nicht übernommen.
    const steal = await add("x", other, { id: item.id });
    expect(steal.statusCode).toBe(409);
  });

  it("verlangt einen Haushalt", async () => {
    const lonely = await registerUser(ctx.app);
    const res = await add("Milch", lonely.cookie);
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe("no_household");
  });

  it("teilt Produkte innerhalb des Haushalts für die Autovervollständigung", async () => {
    const { owner, inviteCode } = await household(ctx.app);
    const partner = await registerUser(ctx.app);
    await ctx.app.inject({ method: "POST", url: "/api/households/join", headers: { cookie: partner.cookie }, payload: { inviteCode } });
    await add("Milch", owner.cookie);
    await add("Milch", owner.cookie);
    await add("Butter", partner.cookie);
    const res = await ctx.app.inject({ method: "GET", url: "/api/products", headers: { cookie: partner.cookie } });
    expect(res.json().map((p: { name: string }) => p.name)).toEqual(["Milch", "Butter"]);
  });
});
