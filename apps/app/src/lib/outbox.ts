import type { ListItemDto, ListResponse } from "@aislo/shared";
import type { QueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { api, ApiError } from "./api";
import { storage } from "./storage";
import { uuid } from "./uuid";

/**
 * Postausgang für alles, was im Laden ohne Netz funktionieren muss.
 * Änderungen werden sofort lokal angezeigt und gespeichert und dann der
 * Reihe nach an den Server geschickt. Der Server verarbeitet sie
 * idempotent, doppeltes Senden nach einem Abbruch schadet also nicht.
 */
export type OutboxOp =
  | { id: string; kind: "check"; itemId: string; checked: boolean; at: string; tripId: string | null }
  | { id: string; kind: "start"; tripId: string; storeId: string; at: string }
  | { id: string; kind: "finish"; tripId: string; at: string }
  | { id: string; kind: "clear"; at: string };

type NewOp = OutboxOp extends infer O ? (O extends OutboxOp ? Omit<O, "id" | "at"> : never) : never;

const KEY = "aislo.outbox.v1";
let ops: OutboxOp[] = storage.get<OutboxOp[]>(KEY, []);
const listeners = new Set<() => void>();
let flushing = false;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let attempt = 0;
let client: QueryClient | null = null;

function emit() {
  storage.set(KEY, ops);
  for (const l of listeners) l();
}

export function enqueue(op: NewOp) {
  ops = [...ops, { ...op, id: uuid(), at: new Date().toISOString() } as OutboxOp];
  emit();
  void flush();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useOutbox(): OutboxOp[] {
  return useSyncExternalStore(subscribe, () => ops, () => ops);
}

async function send(op: OutboxOp) {
  switch (op.kind) {
    case "check":
      return api.updateItem(op.itemId, {
        checked: op.checked,
        ...(op.checked ? { checkedAt: op.at, ...(op.tripId ? { tripId: op.tripId } : {}) } : {}),
      });
    case "start":
      return api.startTrip({ id: op.tripId, storeId: op.storeId, startedAt: op.at });
    case "finish":
      return api.finishTrip(op.tripId, op.at);
    case "clear":
      return api.clearChecked();
  }
}

/** Netzfehler und Serverfehler: später erneut. Fachliche Fehler (4xx): verwerfen. */
function isTemporary(err: unknown): boolean {
  if (!(err instanceof ApiError)) return true;
  return err.status === 0 || err.status === 401 || err.status === 429 || err.status >= 500;
}

export async function flush(): Promise<void> {
  if (flushing) return;
  flushing = true;
  clearTimeout(retryTimer);
  let sent = false;
  let finished = false;
  try {
    while (ops.length > 0) {
      const op = ops[0]!;
      try {
        await send(op);
      } catch (err) {
        if (isTemporary(err)) {
          // Mit wachsendem Abstand erneut versuchen (2 s, 4 s … höchstens 30 s).
          retryTimer = setTimeout(() => void flush(), Math.min(30_000, 2000 * 2 ** attempt++));
          return;
        }
      }
      attempt = 0;
      ops = ops.filter((o) => o.id !== op.id);
      sent = true;
      if (op.kind === "finish") finished = true;
      emit();
    }
  } finally {
    flushing = false;
    if (sent) void client?.invalidateQueries({ queryKey: ["list"] });
    // Ein abgeschlossener Einkauf hat den Laufweg verändert.
    if (finished) void client?.invalidateQueries({ queryKey: ["layout"] });
  }
}

/** Einmal beim Start aufrufen: Postausgang mit dem Query-Client verbinden. */
export function startOutbox(queryClient: QueryClient) {
  client = queryClient;
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("online", () => {
      attempt = 0;
      void flush();
    });
  }
  void flush();
}

/** Zeigt die Liste so, wie sie nach dem Senden des Postausgangs aussehen wird. */
export function applyOutbox(items: ListItemDto[], pending: OutboxOp[]): ListItemDto[] {
  let result = items;
  for (const op of pending) {
    if (op.kind === "check") {
      result = result.map((i) =>
        i.id === op.itemId
          ? { ...i, checked: op.checked, checkedAt: op.checked ? op.at : null, checkedBy: op.checked ? i.checkedBy : null }
          : i,
      );
    } else if (op.kind === "clear") {
      result = result.filter((i) => !i.checked);
    }
  }
  return result;
}

/** Beim Abmelden: nichts von der vorherigen Person übrig lassen. */
export function resetOutbox() {
  ops = [];
  clearTimeout(retryTimer);
  emit();
}

export type { ListResponse };
