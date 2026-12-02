import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  index,
} from "drizzle-orm/pg-core";

const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Immer klein geschrieben gespeichert. */
    email: text("email").notNull(),
    displayName: text("display_name").notNull(),
    /**
     * Null für Accounts, die sich nur per SSO anmelden (Authentik/OIDC,
     * siehe user_identities). Im MVP hat jeder Account ein Passwort.
     */
    passwordHash: text("password_hash"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("users_email_unique").on(t.email)],
);

/**
 * Externe Identitäten (z. B. provider = "authentik", subject = OIDC "sub").
 * Im MVP noch ungenutzt; vorbereitet für SSO aus dem Backlog.
 */
export const userIdentities = pgTable(
  "user_identities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    subject: text("subject").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("user_identities_provider_subject_unique").on(
      t.provider,
      t.subject,
    ),
    index("user_identities_user_idx").on(t.userId),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    /** SHA-256 des Session-Tokens (hex). Das Token selbst wird nie gespeichert. */
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const households = pgTable(
  "households",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    inviteCode: text("invite_code").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("households_invite_code_unique").on(t.inviteCode)],
);

export const householdRole = pgEnum("household_role", ["owner", "member"]);

export const householdMembers = pgTable(
  "household_members",
  {
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: householdRole("role").notNull().default("member"),
    joinedAt: timestamp("joined_at", { withTimezone: true })
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    primaryKey({ columns: [t.householdId, t.userId] }),
    // MVP: ein Haushalt pro Person. Für "mehrere Haushalte pro Person"
    // (Backlog) wird dieser Index durch einen normalen ersetzt.
    uniqueIndex("household_members_user_unique").on(t.userId),
  ],
);

/**
 * Bekannte Produkte eines Haushalts. Entstehen beim ersten Eintrag und
 * merken sich Kategorie-Korrekturen und Häufigkeit (für die Autovervollständigung).
 */
export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    /** Normalisierter Schlüssel, z. B. "zwiebel" für "Zwiebeln". */
    key: text("key").notNull(),
    /** Schreibweise beim ersten Eintrag. */
    name: text("name").notNull(),
    categoryId: text("category_id").notNull(),
    /** true, wenn jemand die Kategorie von Hand korrigiert hat. */
    categoryOverridden: boolean("category_overridden").notNull().default(false),
    useCount: integer("use_count").notNull().default(0),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("products_household_key_unique").on(t.householdId, t.key)],
);

export const listItems = pgTable(
  "list_items",
  {
    /** Darf vom Client vergeben werden (Offline-Sync). */
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    /** In g/ml bzw. Stück; null = ohne Mengenangabe. */
    quantity: doublePrecision("quantity"),
    unit: text("unit"),
    note: text("note"),
    checkedAt: timestamp("checked_at", { withTimezone: true }),
    checkedBy: uuid("checked_by").references(() => users.id, { onDelete: "set null" }),
    /** Einkauf, in dem abgehakt wurde (Grundlage fürs Lernen der Reihenfolge). */
    checkedTripId: uuid("checked_trip_id"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("list_items_household_idx").on(t.householdId),
    index("list_items_product_idx").on(t.productId),
  ],
);

export const recipes = pgTable(
  "recipes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    sourceUrl: text("source_url"),
    imageUrl: text("image_url"),
    servings: integer("servings"),
    /** Foto, aus dem das Rezept erkannt wurde. */
    uploadId: uuid("upload_id").references((): AnyPgColumn => uploads.id, { onDelete: "set null" }),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    /** false = nur einmal zur Liste hinzugefügt, nicht in der Sammlung. */
    saved: boolean("saved").notNull().default(true),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("recipes_household_idx").on(t.householdId)],
);

export const recipeIngredients = pgTable(
  "recipe_ingredients",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    recipeId: uuid("recipe_id")
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    /** Originalzeile aus dem Rezept, bleibt für spätere Verbesserungen erhalten. */
    raw: text("raw").notNull(),
    name: text("name").notNull(),
    quantity: doublePrecision("quantity"),
    unit: text("unit"),
    note: text("note"),
  },
  (t) => [index("recipe_ingredients_recipe_idx").on(t.recipeId)],
);

/** Welcher Anteil eines Listeneintrags aus welchem Rezept stammt. */
export const itemSources = pgTable(
  "item_sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    listItemId: uuid("list_item_id")
      .notNull()
      .references(() => listItems.id, { onDelete: "cascade" }),
    recipeId: uuid("recipe_id")
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    quantity: doublePrecision("quantity"),
    unit: text("unit"),
    /** Notiz, die mit diesem Anteil an den Eintrag kam (wird beim Entfernen wieder abgezogen). */
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [
    index("item_sources_item_idx").on(t.listItemId),
    index("item_sources_recipe_idx").on(t.recipeId),
  ],
);

/** Hochgeladene Fotos (Rezepte, Einkaufszettel) mit erkanntem Text. */
export const uploads = pgTable(
  "uploads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    /** Dateiname im Upload-Verzeichnis (nie ein Pfad aus der Anfrage). */
    fileName: text("file_name").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    ocrText: text("ocr_text").notNull(),
    ocrEngine: text("ocr_engine").notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("uploads_household_idx").on(t.householdId)],
);

/** Konkrete Filiale, z. B. "Rewe Hauptstraße". */
export const stores = pgTable(
  "stores",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    chain: text("chain").notNull(),
    /** Kategorien in Laufweg-Reihenfolge: [{ id, hidden }]. */
    categories: jsonb("categories").$type<{ id: string; hidden: boolean }[]>().notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("stores_household_idx").on(t.householdId)],
);

/** Gelernte Position eines Produkts in einer Filiale (0 = vorne, 1 = hinten). */
export const storeProductRanks = pgTable(
  "store_product_ranks",
  {
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    avgRank: doublePrecision("avg_rank").notNull(),
    samples: integer("samples").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.productId] })],
);

export const shoppingTrips = pgTable(
  "shopping_trips",
  {
    /** Vom Gerät vergeben, damit ein Einkauf auch offline beginnen kann. */
    id: uuid("id").primaryKey(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    startedBy: uuid("started_by").references(() => users.id, { onDelete: "set null" }),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("shopping_trips_household_idx").on(t.householdId)],
);
