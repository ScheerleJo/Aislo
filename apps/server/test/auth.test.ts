import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerUser, setup } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => {
  ctx = await setup();
});
afterEach(async () => {
  await ctx.close();
});

describe("Registrierung", () => {
  it("legt einen Account an und meldet direkt an", async () => {
    const res = await ctx.app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "  Josia@Example.COM ", displayName: "Josia", password: "ein-sicheres-passwort" },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.user).toMatchObject({ email: "josia@example.com", displayName: "Josia" });
    expect(body.household).toBeNull();
    expect(typeof body.token).toBe("string");

    const cookie = res.cookies.find((c) => c.name === "aislo_session");
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/" });

    const me = await ctx.app.inject({
      method: "GET",
      url: "/api/me",
      headers: { cookie: `aislo_session=${cookie!.value}` },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.email).toBe("josia@example.com");
  });

  it("lehnt doppelte E-Mail-Adressen ab, unabhängig von Groß-/Kleinschreibung", async () => {
    await registerUser(ctx.app, { email: "doppelt@example.com" });
    const res = await ctx.app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "DOPPELT@example.com", displayName: "X", password: "ein-sicheres-passwort" },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("email_taken");
  });

  it("meldet Validierungsfehler pro Feld", async () => {
    const res = await ctx.app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "keine-mail", displayName: "", password: "kurz" },
    });
    expect(res.statusCode).toBe(400);
    const { error } = res.json();
    expect(error.code).toBe("validation_failed");
    expect(Object.keys(error.fields).sort()).toEqual(["displayName", "email", "password"]);
  });

  it("kann per Konfiguration abgeschaltet werden", async () => {
    const locked = await setup({ ALLOW_REGISTRATION: "false" });
    try {
      const res = await locked.app.inject({
        method: "POST",
        url: "/api/auth/register",
        payload: { email: "a@example.com", displayName: "A", password: "ein-sicheres-passwort" },
      });
      expect(res.statusCode).toBe(403);
      expect(res.json().error.code).toBe("registration_disabled");
    } finally {
      await locked.close();
    }
  });
});

describe("Login und Logout", () => {
  it("meldet mit richtigem Passwort an und mit falschem nicht", async () => {
    await registerUser(ctx.app, { email: "login@example.com", password: "richtiges-passwort" });

    const wrong = await ctx.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "login@example.com", password: "falsches-passwort" },
    });
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json().error.code).toBe("invalid_credentials");

    const unknown = await ctx.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "gibts-nicht@example.com", password: "richtiges-passwort" },
    });
    expect(unknown.statusCode).toBe(401);
    expect(unknown.json().error.code).toBe("invalid_credentials");

    const ok = await ctx.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "LOGIN@example.com", password: "richtiges-passwort" },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().user.email).toBe("login@example.com");
  });

  it("akzeptiert das Token auch als Bearer-Header (für native Apps)", async () => {
    const user = await registerUser(ctx.app);
    const me = await ctx.app.inject({
      method: "GET",
      url: "/api/me",
      headers: { authorization: `Bearer ${user.body.token}` },
    });
    expect(me.statusCode).toBe(200);
  });

  it("macht die Session beim Logout ungültig", async () => {
    const user = await registerUser(ctx.app);
    const logout = await ctx.app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { cookie: user.cookie },
    });
    expect(logout.statusCode).toBe(204);

    const me = await ctx.app.inject({ method: "GET", url: "/api/me", headers: { cookie: user.cookie } });
    expect(me.statusCode).toBe(401);
  });

  it("verlangt für /api/me eine Anmeldung", async () => {
    const res = await ctx.app.inject({ method: "GET", url: "/api/me" });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe("unauthorized");
  });

  it("begrenzt Login-Versuche", async () => {
    let last = 0;
    for (let i = 0; i < 11; i++) {
      const res = await ctx.app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { email: "x@example.com", password: "irgendwas" },
      });
      last = res.statusCode;
    }
    expect(last).toBe(429);
  });
});

describe("Rate-Limit", () => {
  it("zählt angemeldete Anfragen pro Person, nicht pro IP", async () => {
    const limited = await setup({ RATE_LIMIT_PER_MINUTE: "5" });
    try {
      const a = await registerUser(limited.app);
      const b = await registerUser(limited.app);
      const me = (cookie: string) => limited.app.inject({ method: "GET", url: "/api/me", headers: { cookie } });
      for (let i = 0; i < 5; i++) expect((await me(a.cookie)).statusCode).toBe(200);
      expect((await me(a.cookie)).statusCode).toBe(429);
      // Gleiche IP (inject), andere Person: eigenes Kontingent
      expect((await me(b.cookie)).statusCode).toBe(200);
    } finally {
      await limited.close();
    }
  });
});
