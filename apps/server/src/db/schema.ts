import { sql } from "drizzle-orm";
import {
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
