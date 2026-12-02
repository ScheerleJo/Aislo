/**
 * Kleiner, synchroner Speicher für Zustand, der einen Neustart überleben
 * muss. Im Browser localStorage; ohne localStorage (native App, privater
 * Modus) nur im Speicher.
 */
const memory = new Map<string, string>();

function local(): Storage | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export const storage = {
  get<T>(key: string, fallback: T): T {
    try {
      const raw = local()?.getItem(key) ?? memory.get(key);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  },
  set(key: string, value: unknown) {
    const raw = JSON.stringify(value);
    memory.set(key, raw);
    try {
      local()?.setItem(key, raw);
    } catch {
      /* Speicher voll oder gesperrt: im Speicher bleibt es trotzdem */
    }
  },
  remove(key: string) {
    memory.delete(key);
    try {
      local()?.removeItem(key);
    } catch {
      /* egal */
    }
  },
};
