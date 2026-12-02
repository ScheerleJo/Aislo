import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { normalizeInviteCode } from "@aislo/shared";
import { registerUser, setup } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => {
  ctx = await setup();
});
afterEach(async () => {
  await ctx.close();
});

const post = (url: string, cookie: string, payload?: object) =>
  ctx.app.inject({ method: "POST", url, headers: { cookie }, payload });

describe("Haushalt", () => {
  it("legt einen Haushalt an, die anlegende Person ist owner", async () => {
    const josia = await registerUser(ctx.app, { displayName: "Josia" });
    const res = await post("/api/households", josia.cookie, { name: " Familie Scheerle " });
    expect(res.statusCode).toBe(201);
    const household = res.json();
    expect(household.name).toBe("Familie Scheerle");
    expect(household.role).toBe("owner");
    expect(household.inviteCode).toMatch(/^[2-9A-Z]{4}-[2-9A-Z]{4}$/);
    expect(household.members).toHaveLength(1);

    const me = await ctx.app.inject({ method: "GET", url: "/api/me", headers: { cookie: josia.cookie } });
    expect(me.json().household.id).toBe(household.id);
  });

  it("lässt eine zweite Person per Einladungscode beitreten", async () => {
    const josia = await registerUser(ctx.app, { displayName: "Josia" });
    const partnerin = await registerUser(ctx.app, { displayName: "Partnerin" });
    const { inviteCode } = (await post("/api/households", josia.cookie, { name: "Zuhause" })).json();

    // Eingabe klein geschrieben, ohne Bindestrich, mit Leerzeichen.
    const sloppy = ` ${normalizeInviteCode(inviteCode).toLowerCase()} `;
    const join = await post("/api/households/join", partnerin.cookie, { inviteCode: sloppy });
    expect(join.statusCode).toBe(200);
    const household = join.json();
    expect(household.role).toBe("member");
    expect(household.members.map((m: { displayName: string }) => m.displayName)).toEqual([
      "Josia",
      "Partnerin",
    ]);
  });

  it("lehnt unbekannte und ungültige Codes ab", async () => {
    const user = await registerUser(ctx.app);
    const unknown = await post("/api/households/join", user.cookie, { inviteCode: "ZZZZ-ZZZZ" });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json().error.code).toBe("invalid_invite_code");

    const malformed = await post("/api/households/join", user.cookie, { inviteCode: "OOO0-1111" });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json().error.fields.inviteCode).toBeDefined();
  });

  it("erlaubt im MVP nur einen Haushalt pro Person", async () => {
    const a = await registerUser(ctx.app);
    const b = await registerUser(ctx.app);
    const { inviteCode } = (await post("/api/households", a.cookie, { name: "A" })).json();
    await post("/api/households", b.cookie, { name: "B" });

    const second = await post("/api/households", a.cookie, { name: "Noch einer" });
    expect(second.statusCode).toBe(409);
    expect(second.json().error.code).toBe("already_in_household");

    const join = await post("/api/households/join", b.cookie, { inviteCode });
    expect(join.statusCode).toBe(409);
  });

  it("nur owner können den Einladungscode erneuern", async () => {
    const owner = await registerUser(ctx.app);
    const member = await registerUser(ctx.app);
    const { inviteCode } = (await post("/api/households", owner.cookie, { name: "H" })).json();
    await post("/api/households/join", member.cookie, { inviteCode });

    const denied = await post("/api/households/current/invite-code", member.cookie);
    expect(denied.statusCode).toBe(403);

    const renewed = await post("/api/households/current/invite-code", owner.cookie);
    expect(renewed.statusCode).toBe(200);
    expect(renewed.json().inviteCode).not.toBe(inviteCode);

    // Der alte Code funktioniert nicht mehr.
    const late = await registerUser(ctx.app);
    const old = await post("/api/households/join", late.cookie, { inviteCode });
    expect(old.statusCode).toBe(404);
  });

  it("zeigt Haushalte nur ihren Mitgliedern", async () => {
    const a = await registerUser(ctx.app);
    const outsider = await registerUser(ctx.app);
    await post("/api/households", a.cookie, { name: "Privat" });

    const res = await ctx.app.inject({
      method: "GET",
      url: "/api/households/current",
      headers: { cookie: outsider.cookie },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe("no_household");
  });
});

describe("Allgemein", () => {
  it("hat einen Health-Check", async () => {
    const res = await ctx.app.inject({ method: "GET", url: "/api/health" });
    expect(res.json()).toEqual({ ok: true });
  });

  it("antwortet mit JSON-404 für unbekannte API-Pfade", async () => {
    const res = await ctx.app.inject({ method: "GET", url: "/api/gibts-nicht" });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe("not_found");
  });
});

describe("Auslieferung der Web-App", () => {
  it("liefert index.html für App-Routen, aber 404 für fehlende Dateien", async () => {
    const { mkdtemp, writeFile } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const path = await import("node:path");
    const dir = await mkdtemp(path.join(tmpdir(), "aislo-web-"));
    await writeFile(path.join(dir, "index.html"), "<!doctype html><title>Aislo</title>");
    await writeFile(path.join(dir, "app.js"), "console.log(1)");
    const { mkdir } = await import("node:fs/promises");
    await mkdir(path.join(dir, "_expo/static/js/web"), { recursive: true });
    await writeFile(path.join(dir, "_expo/static/js/web/entry-abc.js"), "1");
    const web = await setup({ WEB_DIST: dir });
    try {
      const route = await web.app.inject({ method: "GET", url: "/haushalt?x=1" });
      expect(route.statusCode).toBe(200);
      expect(route.body).toContain("<title>Aislo</title>");

      expect(route.headers["cache-control"]).toBe("no-cache");
      expect(route.headers["x-frame-options"]).toBe("DENY");

      const asset = await web.app.inject({ method: "GET", url: "/app.js" });
      expect(asset.body).toBe("console.log(1)");
      expect(asset.headers["cache-control"]).toBe("no-cache");

      const hashed = await web.app.inject({ method: "GET", url: "/_expo/static/js/web/entry-abc.js" });
      expect(hashed.headers["cache-control"]).toBe("public, max-age=31536000, immutable");

      const apiRes = await web.app.inject({ method: "GET", url: "/api/health" });
      expect(apiRes.headers["cache-control"]).toBe("no-store");
      expect(apiRes.headers["x-content-type-options"]).toBe("nosniff");

      const missing = await web.app.inject({ method: "GET", url: "/_expo/static/js/web/alt.js" });
      expect(missing.statusCode).toBe(404);

      const api = await web.app.inject({ method: "GET", url: "/api/gibts-nicht" });
      expect(api.statusCode).toBe(404);
      expect(api.json().error.code).toBe("not_found");
    } finally {
      await web.close();
    }
  });
});
