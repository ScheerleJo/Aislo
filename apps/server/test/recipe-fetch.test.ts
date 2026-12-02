import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { extractRecipe } from "../src/recipes/extract.js";
import { assertPublicUrl, fetchPage, isPrivateAddress, safeLookup } from "../src/recipes/fetch.js";
import { startFixtureServer } from "./fixture-server.js";

const fixture = (name: string) =>
  readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", name), "utf8");

describe("extractRecipe", () => {
  it("liest echte Emmi-Rezepte (JSON-LD im @graph)", () => {
    const r = extractRecipe(fixture("emmi-rosenkohlsuppe.html"), "https://emmikochteinfach.de/rosenkohlsuppe/");
    expect(r).toMatchObject({
      title: "Rosenkohlsuppe – schnell und einfach",
      servings: 6,
      imageUrl: "https://emmikochteinfach.de/wp-content/uploads/2025/10/Rosenkohlsuppe-Rezept-oes-2.jpg",
    });
    expect(r!.ingredients).toHaveLength(11);
    expect(r!.ingredients[0]).toBe("1 Liter Gemüsebrühe");

    const kuchen = extractRecipe(fixture("emmi-apfelkuchen.html"), "https://emmikochteinfach.de/x/");
    expect(kuchen).toMatchObject({ servings: 12 });
    expect(kuchen!.ingredients).toHaveLength(15);
  });

  it("fällt auf Microdata zurück und entschlüsselt HTML", () => {
    const r = extractRecipe(fixture("microdata.html"), "https://example.org/linsen");
    expect(r).toEqual({
      title: "Linsensuppe & Würstchen",
      imageUrl: "https://example.org/bilder/linsensuppe.jpg",
      servings: 4,
      ingredients: ["250 g Linsen", "4 Wiener Würstchen", "1 Bund Suppengrün"],
    });
  });

  it("liefert null für Seiten ohne Rezept oder mit kaputtem JSON", () => {
    expect(extractRecipe(fixture("no-recipe.html"), "https://example.org/")).toBeNull();
    expect(extractRecipe('<script type="application/ld+json">{kaputt</script>', "https://example.org/")).toBeNull();
  });
});

describe("Schutz vor internen Adressen", () => {
  it.each([
    "127.0.0.1", "10.0.0.5", "192.168.178.1", "172.16.4.2", "169.254.169.254", "100.64.0.1",
    "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:192.168.0.10",
  ])("%s ist intern", (ip) => {
    expect(isPrivateAddress(ip)).toBe(true);
  });

  it.each(["8.8.8.8", "185.199.108.153", "2a00:1450:4001:82b::200e"])("%s ist öffentlich", (ip) => {
    expect(isPrivateAddress(ip)).toBe(false);
  });

  it.each([
    "http://localhost/rezept",
    "http://127.0.0.1/",
    "http://192.168.178.20/",
    "https://[::1]/",
    "http://proxmox.local/",
    "http://nas.fritz.box.lan/",
    "http://router/",
    "https://pve.example.org:8006/",
    "ftp://example.org/rezept",
    "https://user:pass@example.org/",
  ])("%s wird abgelehnt", (url) => {
    expect(() => assertPublicUrl(url)).toThrow();
  });

  it("erlaubt normale Rezeptseiten", () => {
    expect(assertPublicUrl("https://emmikochteinfach.de/rosenkohlsuppe/").hostname).toBe("emmikochteinfach.de");
  });

  it("verweigert bei der DNS-Auflösung Namen, die auf interne Adressen zeigen", async () => {
    // So landet z. B. "rezepte.meine-domain.de -> 192.168.x.x" nie im Heimnetz.
    const error = await new Promise<NodeJS.ErrnoException | null>((resolve) =>
      safeLookup("localhost", {}, (err) => resolve(err)),
    );
    expect(error?.code).toBe("EBLOCKED");
  });

  it("ruft interne Adressen auch nicht ab", async () => {
    await expect(fetchPage("http://127.0.0.1:80/")).rejects.toThrow(/Interne Adressen/);
  });
});

describe("fetchPage", () => {
  let server: Awaited<ReturnType<typeof startFixtureServer>>;
  beforeAll(async () => {
    server = await startFixtureServer();
  });
  afterAll(async () => {
    await server.close();
  });
  const opts = { allowPrivate: true };

  it("folgt Weiterleitungen und meldet die Ziel-URL", async () => {
    const page = await fetchPage(`${server.url}/weiter`, opts);
    expect(page.url).toBe(`${server.url}/rezept/emmi-rosenkohlsuppe`);
    expect(page.html).toContain("Rosenkohlsuppe");
  });

  it("bricht Weiterleitungsschleifen ab", async () => {
    await expect(fetchPage(`${server.url}/schleife`, opts)).rejects.toThrow("Zu viele Weiterleitungen");
  });

  it("meldet Fehlerseiten, Nicht-HTML, zu große und zu langsame Seiten", async () => {
    await expect(fetchPage(`${server.url}/gibts-nicht`, opts)).rejects.toThrow("Fehler 404");
    await expect(fetchPage(`${server.url}/bild.jpg`, opts)).rejects.toThrow("keine Webseite");
    await expect(fetchPage(`${server.url}/riesig`, { ...opts, maxBytes: 100_000 })).rejects.toThrow("zu groß");
    await expect(fetchPage(`${server.url}/langsam`, { ...opts, timeoutMs: 300 })).rejects.toThrow("zu lange");
  });
});
