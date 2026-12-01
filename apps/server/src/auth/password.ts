import { hash, verify } from "@node-rs/argon2";

// Argon2id mit den Standardparametern von @node-rs/argon2
// (19 MiB Speicher, 2 Iterationen) – OWASP-Empfehlung.
export function hashPassword(password: string): Promise<string> {
  return hash(password);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | undefined;

/**
 * Für unbekannte E-Mail-Adressen trotzdem einen Hash prüfen, damit die
 * Antwortzeit nicht verrät, ob ein Account existiert.
 */
export async function verifyAgainstDummy(password: string): Promise<false> {
  dummyHash ??= hash("aislo-dummy-password-for-timing");
  await verifyPassword(await dummyHash, password);
  return false;
}
