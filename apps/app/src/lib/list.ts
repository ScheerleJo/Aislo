import {
  displayName,
  guessCategory,
  parseItemText,
  type ListItemDto,
  type ListResponse,
  type ServerEvent,
  type UpdateItemRequest,
} from "@aislo/shared";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api, websocketUrl } from "./api";
import { flush } from "./outbox";
import { uuid } from "./uuid";

export const listKey = ["list"] as const;
export const productsKey = ["products"] as const;

export function useList() {
  return useQuery({ queryKey: listKey, queryFn: api.list });
}

export function useProducts() {
  return useQuery({ queryKey: productsKey, queryFn: api.products, staleTime: 60_000 });
}

/** Optimistisches Update: Liste sofort ändern, bei Fehler zurückrollen. */
function optimistic<T>(client: QueryClient, apply: (items: ListItemDto[], input: T) => ListItemDto[]) {
  return {
    onMutate: async (input: T) => {
      await client.cancelQueries({ queryKey: listKey });
      const previous = client.getQueryData<ListResponse>(listKey);
      if (previous) client.setQueryData<ListResponse>(listKey, { items: apply(previous.items, input) });
      return { previous };
    },
    onError: (_err: unknown, _input: T, context: { previous?: ListResponse } | undefined) => {
      if (context?.previous) client.setQueryData(listKey, context.previous);
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: listKey });
      void client.invalidateQueries({ queryKey: productsKey });
    },
  };
}

/** Vorläufiger Eintrag, bis der Server antwortet (zeigt sofort Menge und Kategorie). */
function previewItem(id: string, text: string): ListItemDto {
  const parsed = parseItemText(text);
  const now = new Date().toISOString();
  return {
    id,
    productId: "",
    name: displayName(parsed.name, parsed.quantity, parsed.unit),
    categoryId: guessCategory(parsed.name, parsed.unit),
    quantity: parsed.quantity,
    unit: parsed.unit,
    note: parsed.note,
    checked: false,
    checkedAt: null,
    checkedBy: null,
    createdAt: now,
    updatedAt: now,
    sources: [],
  };
}

export function useAddItem() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (text: string) => api.addItem({ id: uuid(), text }),
    ...optimistic<string>(client, (items, text) => [...items, previewItem(`pending-${uuid()}`, text)]),
  });
}

export function useUpdateItem() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, update }: { id: string; update: UpdateItemRequest }) => api.updateItem(id, update),
    ...optimistic<{ id: string; update: UpdateItemRequest }>(client, (items, { id, update }) =>
      items.map((item) => {
        if (item.id !== id) return item;
        const next = { ...item };
        if (update.checked !== undefined) {
          next.checked = update.checked;
          next.checkedAt = update.checked ? new Date().toISOString() : null;
        }
        if (update.categoryId) next.categoryId = update.categoryId;
        if (update.note !== undefined) next.note = update.note;
        if (update.text) {
          const preview = previewItem(id, update.text);
          Object.assign(next, { name: preview.name, quantity: preview.quantity, unit: preview.unit });
        }
        return next;
      }),
    ),
  });
}

export function useDeleteItem() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteItem(id),
    ...optimistic<string>(client, (items, id) => items.filter((i) => i.id !== id)),
  });
}

export function useClearChecked() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api.clearChecked(),
    ...optimistic<void>(client, (items) => items.filter((i) => !i.checked)),
  });
}

export type SyncStatus = "connecting" | "live" | "offline";

/**
 * Hält einen WebSocket offen und lädt die Liste neu, sobald jemand im
 * Haushalt etwas ändert. Verbindet sich nach Abbrüchen mit wachsendem
 * Abstand neu (1 s, 2 s, 4 s … max. 30 s) und sofort, wenn der Tab
 * wieder sichtbar wird.
 */
export function useLiveSync(enabled: boolean): SyncStatus {
  const client = useQueryClient();
  const [status, setStatus] = useState<SyncStatus>("connecting");

  useEffect(() => {
    if (!enabled) return;
    let socket: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let stopped = false;

    const refresh = () => {
      // Laufende eigene Änderungen laden ohnehin neu, wenn sie fertig sind.
      if (client.isMutating() > 0) return;
      void client.invalidateQueries({ queryKey: listKey });
      void client.invalidateQueries({ queryKey: productsKey });
    };

    const connect = () => {
      clearTimeout(timer);
      setStatus((s) => (s === "live" ? s : "connecting"));
      socket = new WebSocket(websocketUrl());
      socket.onopen = () => {
        attempt = 0;
        setStatus("live");
        // Verbindung wieder da: Wartendes senden und Verpasstes nachholen.
        void flush();
        refresh();
      };
      socket.onmessage = (event) => {
        const message = JSON.parse(String(event.data)) as ServerEvent;
        if (message.type === "list.changed") refresh();
      };
      socket.onclose = () => {
        socket = null;
        if (stopped) return;
        setStatus("offline");
        timer = setTimeout(connect, Math.min(30_000, 1000 * 2 ** attempt++));
      };
    };

    const onVisible = () => {
      if (document.visibilityState === "visible" && !socket) {
        attempt = 0;
        connect();
      }
    };
    // Eine offene WebSocket-Verbindung merkt ein Funkloch erst spät; das
    // offline-Ereignis des Browsers ist schneller.
    const onOffline = () => {
      setStatus("offline");
      socket?.close();
    };
    const onOnline = () => {
      attempt = 0;
      if (!socket) connect();
    };
    const hasWindow = typeof window !== "undefined" && typeof window.addEventListener === "function";
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisible);
    if (hasWindow) {
      window.addEventListener("offline", onOffline);
      window.addEventListener("online", onOnline);
    }
    connect();

    return () => {
      stopped = true;
      clearTimeout(timer);
      socket?.close();
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisible);
      if (hasWindow) {
        window.removeEventListener("offline", onOffline);
        window.removeEventListener("online", onOnline);
      }
    };
  }, [enabled, client]);

  return status;
}
