import type { HouseholdDto, MeResponse } from "@aislo/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "./api";
import { resetOutbox } from "./outbox";
import { abandonShopping } from "./stores";

export const meKey = ["me"] as const;

/**
 * Aktueller Nutzer. `data === null` heißt: nicht angemeldet.
 * Netzwerkfehler werden als Fehler gemeldet, nicht als "abgemeldet".
 */
export function useMe() {
  return useQuery({
    queryKey: meKey,
    queryFn: async (): Promise<MeResponse | null> => {
      try {
        return await api.me();
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
  });
}

/** Mutation, die bei Erfolg den gecachten /me-Stand aktualisiert. */
export function useSessionMutation<TInput, TResult extends MeResponse | HouseholdDto | void>(
  fn: (input: TInput) => Promise<TResult>,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (result) => {
      if (result && "user" in result) {
        const me: MeResponse = { user: result.user, household: result.household };
        client.setQueryData(meKey, me);
      } else if (result && "members" in result) {
        client.setQueryData<MeResponse | null>(meKey, (prev) =>
          prev ? { ...prev, household: result } : prev,
        );
      } else {
        // Abgemeldet: alles Lokale löschen (gespeicherte Liste, Postausgang, Einkauf).
        client.setQueryData(meKey, null);
        client.removeQueries({ predicate: (q) => q.queryKey[0] !== meKey[0] });
        resetOutbox();
        abandonShopping();
      }
    },
  });
}
