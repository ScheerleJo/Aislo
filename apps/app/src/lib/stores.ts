import type { ChainId, StoreCategory } from "@aislo/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { api } from "./api";
import { enqueue } from "./outbox";
import { storage } from "./storage";
import { uuid } from "./uuid";

export const storesKey = ["stores"] as const;
export const layoutKey = (id: string) => ["layout", id] as const;

export function useStores() {
  // Bei jedem Öffnen im Hintergrund neu laden (z. B. Filiale vom anderen Gerät);
  // ohne Netz bleibt die gespeicherte Version nutzbar.
  return useQuery({ queryKey: storesKey, queryFn: api.stores, staleTime: 0 });
}

export function useStoreLayout(id: string | undefined) {
  return useQuery({
    queryKey: layoutKey(id ?? ""),
    queryFn: () => api.storeLayout(id!),
    enabled: Boolean(id),
    // Immer im Hintergrund neu laden: nach jedem Einkauf lernt der Server dazu.
    // Ohne Netz bleibt die gespeicherte Version nutzbar.
    staleTime: 0,
  });
}

export function useCreateStore() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; chain: ChainId; copyFrom?: string }) => api.createStore(input),
    onSuccess: () => client.invalidateQueries({ queryKey: storesKey }),
  });
}

export function useUpdateStore() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...update }: { id: string; name?: string; categories?: StoreCategory[] }) =>
      api.updateStore(id, update),
    onSuccess: (store) => {
      void client.invalidateQueries({ queryKey: storesKey });
      void client.invalidateQueries({ queryKey: layoutKey(store.id) });
    },
  });
}

export function useDeleteStore() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteStore(id),
    onSuccess: () => client.invalidateQueries({ queryKey: storesKey }),
  });
}

/** Laufender Einkauf auf diesem Gerät (überlebt Neuladen und Funklöcher). */
export interface ActiveTrip {
  tripId: string;
  storeId: string;
  startedAt: string;
}

const TRIP_KEY = "aislo.trip.v1";
let trip: ActiveTrip | null = storage.get<ActiveTrip | null>(TRIP_KEY, null);
const listeners = new Set<() => void>();
const setTrip = (next: ActiveTrip | null) => {
  trip = next;
  if (next) storage.set(TRIP_KEY, next);
  else storage.remove(TRIP_KEY);
  for (const l of listeners) l();
};

export function useActiveTrip(): ActiveTrip | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => trip,
    () => trip,
  );
}

export function startShopping(storeId: string): ActiveTrip {
  const next = { tripId: uuid(), storeId, startedAt: new Date().toISOString() };
  enqueue({ kind: "start", tripId: next.tripId, storeId });
  setTrip(next);
  return next;
}

export function finishShopping(clearChecked: boolean) {
  if (!trip) return;
  enqueue({ kind: "finish", tripId: trip.tripId });
  // Erst lernen, dann aufräumen: die Reihenfolge im Postausgang stellt das sicher.
  if (clearChecked) enqueue({ kind: "clear" });
  setTrip(null);
}

export function abandonShopping() {
  setTrip(null);
}
