import { randomInt } from "node:crypto";
import {
  INVITE_CODE_ALPHABET,
  INVITE_CODE_LENGTH,
  formatInviteCode,
  type HouseholdDto,
} from "@aislo/shared";
import { asc, eq } from "drizzle-orm";
import type { Db } from "./db/index.js";
import { householdMembers, households, users } from "./db/schema.js";
import { ApiError } from "./errors.js";

export function generateInviteCode(): string {
  let code = "";
  for (let i = 0; i < INVITE_CODE_LENGTH; i++) {
    code += INVITE_CODE_ALPHABET[randomInt(INVITE_CODE_ALPHABET.length)];
  }
  return code;
}

/** Postgres-Fehlercode für "unique_violation" (auch bei PGlite). */
function isUniqueViolation(err: unknown, constraint?: string): boolean {
  const e = err as { code?: string; constraint?: string; cause?: unknown };
  if (e?.code === "23505") {
    return !constraint || e.constraint === constraint || !e.constraint;
  }
  return e?.cause ? isUniqueViolation(e.cause, constraint) : false;
}

export async function getHouseholdForUser(db: Db, userId: string): Promise<HouseholdDto | null> {
  const [membership] = await db
    .select({
      id: households.id,
      name: households.name,
      inviteCode: households.inviteCode,
      role: householdMembers.role,
    })
    .from(householdMembers)
    .innerJoin(households, eq(households.id, householdMembers.householdId))
    .where(eq(householdMembers.userId, userId))
    .limit(1);
  if (!membership) return null;

  const members = await db
    .select({
      userId: users.id,
      displayName: users.displayName,
      role: householdMembers.role,
      joinedAt: householdMembers.joinedAt,
    })
    .from(householdMembers)
    .innerJoin(users, eq(users.id, householdMembers.userId))
    .where(eq(householdMembers.householdId, membership.id))
    .orderBy(asc(householdMembers.joinedAt));

  return {
    id: membership.id,
    name: membership.name,
    inviteCode: formatInviteCode(membership.inviteCode),
    role: membership.role,
    members: members.map((m) => ({ ...m, joinedAt: m.joinedAt.toISOString() })),
  };
}

async function assertNoHousehold(db: Db, userId: string) {
  const [existing] = await db
    .select({ id: householdMembers.householdId })
    .from(householdMembers)
    .where(eq(householdMembers.userId, userId))
    .limit(1);
  if (existing) {
    throw new ApiError(409, "already_in_household", "Du bist bereits Mitglied eines Haushalts.");
  }
}

/** Fängt die Race-Condition ab, falls zwei Anfragen gleichzeitig beitreten. */
function mapMembershipConflict(err: unknown): never {
  if (isUniqueViolation(err)) {
    throw new ApiError(409, "already_in_household", "Du bist bereits Mitglied eines Haushalts.");
  }
  throw err;
}

export async function createHousehold(db: Db, userId: string, name: string) {
  await assertNoHousehold(db, userId);
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await db.transaction(async (tx) => {
        const [household] = await tx
          .insert(households)
          .values({ name, inviteCode: generateInviteCode() })
          .returning({ id: households.id });
        await tx
          .insert(householdMembers)
          .values({ householdId: household!.id, userId, role: "owner" })
          .catch(mapMembershipConflict);
      });
      return;
    } catch (err) {
      // Extrem seltene Kollision des Einladungscodes: neu würfeln.
      if (err instanceof ApiError || !isUniqueViolation(err)) throw err;
    }
  }
  throw new Error("Konnte keinen eindeutigen Einladungscode erzeugen.");
}

export async function joinHousehold(db: Db, userId: string, inviteCode: string) {
  await assertNoHousehold(db, userId);
  const [household] = await db
    .select({ id: households.id })
    .from(households)
    .where(eq(households.inviteCode, inviteCode))
    .limit(1);
  if (!household) {
    throw new ApiError(404, "invalid_invite_code", "Diesen Einladungscode gibt es nicht.");
  }
  await db
    .insert(householdMembers)
    .values({ householdId: household.id, userId, role: "member" })
    .catch(mapMembershipConflict);
}

export async function regenerateInviteCode(db: Db, userId: string) {
  const household = await getHouseholdForUser(db, userId);
  if (!household) {
    throw new ApiError(404, "no_household", "Du bist noch in keinem Haushalt.");
  }
  if (household.role !== "owner") {
    throw new ApiError(403, "forbidden", "Nur die Person, die den Haushalt angelegt hat, kann den Code erneuern.");
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      await db
        .update(households)
        .set({ inviteCode: generateInviteCode() })
        .where(eq(households.id, household.id));
      return;
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
    }
  }
  throw new Error("Konnte keinen eindeutigen Einladungscode erzeugen.");
}

/** Haushalt der angemeldeten Person; 404, solange sie in keinem ist. */
export async function requireHouseholdId(db: Db, userId: string): Promise<string> {
  const [row] = await db
    .select({ id: householdMembers.householdId })
    .from(householdMembers)
    .where(eq(householdMembers.userId, userId))
    .limit(1);
  if (!row) throw new ApiError(404, "no_household", "Du bist noch in keinem Haushalt.");
  return row.id;
}
