import { z } from "zod";

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: "Bitte eine gültige E-Mail-Adresse eingeben." }));

export const passwordSchema = z
  .string()
  .min(10, { error: "Das Passwort muss mindestens 10 Zeichen haben." })
  .max(200, { error: "Das Passwort darf höchstens 200 Zeichen haben." });

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, { error: "Bitte einen Namen eingeben." })
  .max(60, { error: "Der Name darf höchstens 60 Zeichen haben." });

export const registerRequestSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  displayName: displayNameSchema,
});
export type RegisterRequest = z.infer<typeof registerRequestSchema>;

export const loginRequestSchema = z.object({
  email: emailSchema,
  // Beim Login keine Längenregeln verraten, nur "nicht leer" prüfen.
  password: z.string().min(1).max(200),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;
