import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startFixtureServer } from "./fixture-server.js";
import { registerUser, setup } from "./helpers.js";

let server: Awaited<ReturnType<typeof startFixtureServer>>;
let ctx: Awaited<ReturnType<typeof setup>>;
let cookie: string;

beforeAll(async () => {
  server = await startFixtureServer();
});
afterAll(async () => {
  await server.close();
});
beforeEach(async () => {
  ctx = await setup({}, { fetchOptions: { allowPrivate: true } });
  cookie = await householdCookie();
});
afterEach(async () => {
  await ctx.close();
});

async function householdCookie() {
  const user = await registerUser(ctx.app);
  await ctx.app.inject({ method: "POST", url: "/api/households", headers: { cookie: user.cookie }, payload: { name: "H" } });
  return user.cookie;
}

const req = (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: object, c = cookie) =>
  ctx.app.inject({ method, url, headers: { cookie: c }, payload });

type Item = { id: string; name: string; quantity: number | null; unit: string | null; note: string | null; sources: { title: string }[] };
const list = async (c = cookie) => (await req("GET", "/api/list", undefined, c)).json().items as Item[];
const find = (items: Item[], name: string) => items.find((i) => i.name === name);

const rosenkohl = () => `${server.url}/rezept/emmi-rosenkohlsuppe`;

async function importRecipe(url: string, extra: object = {}) {
  const preview = (await req("POST", "/api/recipes/preview", { url })).json();
  return req("POST", "/api/recipes", {
    title: preview.title,
    sourceUrl: preview.sourceUrl,
    imageUrl: preview.imageUrl,
    servings: preview.servings,
    ingredients: preview.ingredients.map((i: { raw: string }) => i.raw),
    ...extra,
  });
}

describe("Vorschau", () => {
  it("liest Titel, Portionen und Zutaten und markiert Vorräte", async () => {
    const res = await req("POST", "/api/recipes/preview", { url: rosenkohl() });
    expect(res.statusCode).toBe(200);
    const preview = res.json();
    expect(preview).toMatchObject({ title: "Rosenkohlsuppe – schnell und einfach", servings: 6, existingId: null });
    const byName = Object.fromEntries(preview.ingredients.map((i: { name: string }) => [i.name, i]));
    expect(byName["Rosenkohl"]).toMatchObject({ quantity: 750, unit: "g", pantry: false, categoryId: "obst-gemuese" });
    expect(byName["Kartoffeln"]).toMatchObject({ quantity: 200, unit: "g", note: "mehligkochend" });
    expect(byName["Gemüsebrühe"]).toMatchObject({ quantity: 1000, unit: "ml" });
    expect(byName["Salz"]).toMatchObject({ pantry: true });
    expect(byName["schwarzer Pfeffer"]).toMatchObject({ pantry: true, unit: "Msp." });
  });

  it("meldet Seiten ohne Rezept verständlich", async () => {
    const res = await req("POST", "/api/recipes/preview", { url: `${server.url}/rezept/no-recipe` });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toMatchObject({ code: "no_recipe" });
    expect(res.json().error.message).toContain("kein Rezept");
  });

  it("lehnt ungültige Links ab", async () => {
    const res = await req("POST", "/api/recipes/preview", { url: "kein link" });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.fields.url).toBeDefined();
  });

  it("erkennt bereits gespeicherte Rezepte", async () => {
    const { recipe } = (await importRecipe(rosenkohl())).json();
    const preview = (await req("POST", "/api/recipes/preview", { url: rosenkohl() })).json();
    expect(preview.existingId).toBe(recipe.id);
  });
});

describe("Rezept zur Liste", () => {
  it("speichert und setzt gewählte Zutaten skaliert auf die Liste", async () => {
    const preview = (await req("POST", "/api/recipes/preview", { url: rosenkohl() })).json();
    const positions = preview.ingredients
      .filter((i: { pantry: boolean }) => !i.pantry)
      .map((i: { position: number }) => i.position);
    const res = await importRecipe(rosenkohl(), { addToList: { servings: 3, positions } });
    expect(res.statusCode).toBe(201);
    const { recipe, list: result } = res.json();
    expect(recipe).toMatchObject({ saved: true, servings: 6, onList: true });
    expect(result.added).toBe(positions.length);

    const items = await list();
    // 6 -> 3 Portionen: Hälfte, sinnvoll gerundet
    expect(find(items, "Rosenkohl")).toMatchObject({ quantity: 375, unit: "g" });
    expect(find(items, "Gemüsebrühe")).toMatchObject({ quantity: 500, unit: "ml" });
    expect(find(items, "Rosenkohl")!.sources).toEqual([{ recipeId: recipe.id, title: recipe.title }]);
    expect(find(items, "Salz")).toBeUndefined();
  });

  it("rechnet Zutaten mit vorhandenen Einträgen zusammen und nimmt sie wieder ab", async () => {
    await req("POST", "/api/list/items", { text: "500 g Kartoffeln" });
    await req("POST", "/api/list/items", { text: "Zwiebeln" });
    const { recipe } = (await importRecipe(rosenkohl())).json();

    const added = await req("POST", `/api/recipes/${recipe.id}/add-to-list`, {});
    expect(added.json().merged).toBeGreaterThanOrEqual(1);
    let items = await list();
    expect(find(items, "Kartoffeln")).toMatchObject({ quantity: 700, unit: "g" });
    // "Zwiebeln" ohne Menge + 100 g Zwiebeln -> 100 g
    expect(find(items, "Zwiebeln")).toMatchObject({ quantity: 100, unit: "g" });

    const removed = await req("POST", `/api/recipes/${recipe.id}/remove-from-list`);
    expect(removed.statusCode).toBe(200);
    items = await list();
    // Auch die Notiz aus dem Rezept ("mehligkochend") ist wieder weg.
    expect(find(items, "Kartoffeln")).toMatchObject({ quantity: 500, unit: "g", note: null, sources: [] });
    expect(find(items, "Rosenkohl")).toBeUndefined();
    expect(find(items, "Sahne")).toBeUndefined();
  });

  it("addiert zwei Rezepte und zieht nur den Anteil des entfernten ab", async () => {
    const suppe = (await importRecipe(rosenkohl())).json().recipe;
    const kuchen = (await importRecipe(`${server.url}/rezept/emmi-apfelkuchen`)).json().recipe;
    const hack = (await importRecipe(`${server.url}/rezept/emmi-hackbaellchen`)).json().recipe;
    await req("POST", `/api/recipes/${suppe.id}/add-to-list`, {});
    await req("POST", `/api/recipes/${hack.id}/add-to-list`, {});
    await req("POST", `/api/recipes/${kuchen.id}/add-to-list`, {});

    let sahne = find(await list(), "Sahne")!;
    expect(sahne).toMatchObject({ quantity: 400, unit: "g" });
    expect(sahne.sources.map((s) => s.title).sort()).toEqual([hack.title, suppe.title].sort());
    // Kuchen: 1 Ei + Hackbällchen: 1 Ei
    expect(find(await list(), "Eier")).toMatchObject({ quantity: 2, unit: null });

    await req("POST", `/api/recipes/${suppe.id}/remove-from-list`);
    sahne = find(await list(), "Sahne")!;
    expect(sahne).toMatchObject({ quantity: 200, sources: [{ title: hack.title }] });
  });

  it("verwendet Vorräte nur, wenn ausdrücklich gewählt", async () => {
    const { recipe } = (await importRecipe(rosenkohl())).json();
    const full = (await req("GET", `/api/recipes/${recipe.id}`)).json();
    const salz = full.ingredients.find((i: { name: string }) => i.name === "Salz");
    await req("POST", `/api/recipes/${recipe.id}/add-to-list`, { ingredientIds: [salz.id], servings: 12 });
    expect(await list()).toEqual([expect.objectContaining({ name: "Salz", quantity: 1, unit: "TL" })]);
  });

  it("legt Einmal-Rezepte nicht in der Sammlung ab und räumt sie auf", async () => {
    const res = await importRecipe(rosenkohl(), { saved: false, addToList: { servings: null, positions: [1] } });
    const { recipe } = res.json();
    expect(recipe.saved).toBe(false);
    expect((await req("GET", "/api/recipes")).json()).toEqual([]);
    await req("POST", `/api/recipes/${recipe.id}/remove-from-list`);
    expect((await req("GET", `/api/recipes/${recipe.id}`)).statusCode).toBe(404);
  });
  it("behält ein Einmal-Rezept, solange abgehakte Einträge noch darauf verweisen", async () => {
    const { recipe } = (await importRecipe(rosenkohl(), { saved: false, addToList: { servings: null, positions: [1, 2] } })).json();
    const rosenkohlItem = find(await list(), "Rosenkohl")!;
    await req("PATCH", `/api/list/items/${rosenkohlItem.id}`, { checked: true });
    await req("POST", `/api/recipes/${recipe.id}/remove-from-list`);
    const items = await list();
    expect(items.map((i) => i.name)).toEqual(["Rosenkohl"]);
    expect(items[0]!.sources).toEqual([{ recipeId: recipe.id, title: recipe.title }]);
    expect((await req("GET", `/api/recipes/${recipe.id}`)).statusCode).toBe(200);
  });
});

describe("Sammlung", () => {
  it("speichert von Hand angelegte Rezepte, sucht nach Titel und Tag", async () => {
    const manual = await req("POST", "/api/recipes", {
      title: "Omas Linsensuppe",
      servings: 4,
      ingredients: ["250 g Linsen", "1 Bund Suppengrün", "4 Wiener Würstchen"],
      tags: ["schnell", "Suppe"],
    });
    expect(manual.statusCode).toBe(201);
    await importRecipe(rosenkohl());

    const all = (await req("GET", "/api/recipes")).json();
    expect(all.map((r: { title: string }) => r.title)).toEqual(["Rosenkohlsuppe – schnell und einfach", "Omas Linsensuppe"]);
    expect(all[1]).toMatchObject({ ingredientCount: 3, onList: false, tags: ["schnell", "Suppe"] });

    const byTitle = (await req("GET", "/api/recipes?q=linsen")).json();
    expect(byTitle.map((r: { title: string }) => r.title)).toEqual(["Omas Linsensuppe"]);
    const byTag = (await req("GET", "/api/recipes?q=suppe")).json();
    expect(byTag).toHaveLength(2);
    const noInjection = (await req("GET", "/api/recipes?q=%25")).json();
    expect(noInjection).toEqual([]);
  });

  it("legt dieselbe Quelle nicht doppelt an", async () => {
    const a = (await importRecipe(rosenkohl())).json().recipe;
    const b = (await importRecipe(rosenkohl())).json().recipe;
    expect(b.id).toBe(a.id);
    expect((await req("GET", "/api/recipes")).json()).toHaveLength(1);
  });

  it("ändert Titel und Tags; Löschen lässt Listeneinträge stehen", async () => {
    const { recipe } = (await importRecipe(rosenkohl())).json();
    const patched = await req("PATCH", `/api/recipes/${recipe.id}`, { title: "Rosenkohlsuppe", tags: ["Winter"] });
    expect(patched.json()).toMatchObject({ title: "Rosenkohlsuppe", tags: ["Winter"] });

    await req("POST", `/api/recipes/${recipe.id}/add-to-list`, {});
    const del = await req("DELETE", `/api/recipes/${recipe.id}`);
    expect(del.statusCode).toBe(204);
    const items = await list();
    expect(find(items, "Rosenkohl")).toMatchObject({ quantity: 750, sources: [] });
  });

  it("trennt Haushalte", async () => {
    const { recipe } = (await importRecipe(rosenkohl())).json();
    const other = await householdCookie();
    expect((await req("GET", "/api/recipes", undefined, other)).json()).toEqual([]);
    expect((await req("GET", `/api/recipes/${recipe.id}`, undefined, other)).statusCode).toBe(404);
    expect((await req("POST", `/api/recipes/${recipe.id}/add-to-list`, {}, other)).statusCode).toBe(404);
    expect((await req("DELETE", `/api/recipes/${recipe.id}`, undefined, other)).statusCode).toBe(404);
  });
});
