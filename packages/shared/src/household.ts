import { z } from "zod";

/**
 * Einladungscodes: 8 Zeichen aus einem Alphabet ohne leicht verwechselbare
 * Zeichen (kein 0/O, 1/I/L). Angezeigt als "ABCD-EFGH".
 */
export const INVITE_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const INVITE_CODE_LENGTH = 8;

/** Normalisiert Benutzereingaben: Großbuchstaben, ohne Bindestriche/Leerzeichen. */
export function normalizeInviteCode(input: string): string {
  return input.toUpperCase().replace(/[\s-]/g, "");
}

/** Formatiert einen gespeicherten Code zur Anzeige: "ABCDEFGH" -> "ABCD-EFGH". */
export function formatInviteCode(code: string): string {
  const half = Math.ceil(code.length / 2);
  return `${code.slice(0, half)}-${code.slice(half)}`;
}

export const householdNameSchema = z
  .string()
  .trim()
  .min(1, { error: "Bitte einen Namen für den Haushalt eingeben." })
  .max(60, { error: "Der Name darf höchstens 60 Zeichen haben." });

export const createHouseholdRequestSchema = z.object({
  name: householdNameSchema,
});
export type CreateHouseholdRequest = z.infer<typeof createHouseholdRequestSchema>;

const inviteCodePattern = new RegExp(
  `^[${INVITE_CODE_ALPHABET}]{${INVITE_CODE_LENGTH}}$`,
);

export const joinHouseholdRequestSchema = z.object({
  inviteCode: z
    .string()
    .transform(normalizeInviteCode)
    .pipe(
      z.string().regex(inviteCodePattern, {
        error: "Der Einladungscode hat 8 Zeichen, z. B. ABCD-EFGH.",
      }),
    ),
});
export type JoinHouseholdRequest = z.infer<typeof joinHouseholdRequestSchema>;

export const householdRoleSchema = z.enum(["owner", "member"]);
export type HouseholdRole = z.infer<typeof householdRoleSchema>;
